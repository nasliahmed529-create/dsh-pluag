/**
 * 「技能中心」的宿主半边。
 *
 * 浏览器读不到磁盘，所以清单、SKILL.md 全文与启停开关都走本插件自己的路由：
 *
 * - `POST /api/dsh-skill-rail/list` — { sessionId? } → 四个技能根 + 技能清单 + 诊断。
 *   `sessionId` 只用来定位「项目」技能根（会话的 header.cwd），拿不到就只列全局技能。
 * - `POST /api/dsh-skill-rail/read` — { sessionId?, source, name } → 单个 SKILL.md 全文 + 文件树。
 * - `POST /api/dsh-skill-rail/toggle` — { sessionId?, source, name, enabled, expectedMtimeMs? }
 *   → 把 frontmatter 的 `disable-model-invocation` 写成 true/false。写盘前先备份到
 *   `<DSH_HOME>/skill-backups/dsh-skill-rail/`，再用临时文件 + rename 原子替换；
 *   `expectedMtimeMs` 对不上返回 409，避免覆盖别处刚做的修改。
 * - `POST /api/dsh-skill-rail/uninstall` — { sessionId?, source, name }
 *   → 把整个技能目录移进 `<DSH_HOME>/skill-rail-trash/<时间戳>-<技能名>`（可原样移回）。
 *   不做真删除；技能根目录本身与根外路径一律拒绝，`name` 穿越不会搬走别的东西。
 * - `POST /api/dsh-skill-rail/upload` — { sessionId?, source?, name?, id?, fileName?, overwrite?, data(base64) }
 *   → 把 zip 压缩包解到 `<技能根>/<标识>`；中文名写进 frontmatter 的 `display-name`
 *   （宿主只认 ASCII 技能名，中文只作显示）。包内必须有 SKILL.md，可在根或唯一一层子目录。
 * - `POST /api/dsh-skill-rail/reveal` — { sessionId?, source, name }
 *   → 在系统文件管理器里打开该技能目录（explorer.exe / open / xdg-open，detached 启动）。
 *
 * 路由按 Web 传输自己的围栏校验（Connection 的 Host/Origin + 会话 Cookie），
 * Connection 不可达时退化为「Origin 必须是本服务器 origin」。
 * 技能名只允许落在对应根目录的子目录里，写路径因此被锁死在技能目录内。
 */
import { copyFile, mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { basename, dirname, join } from "node:path";

import { collectSkills, dshHomePath, installSkillArchive, parseFrontmatter, readSkill, setFrontmatterValue, skillRoots, trashSkillDirectory } from "./skills.js";

const LIST_ROUTE = "/api/dsh-skill-rail/list";
const READ_ROUTE = "/api/dsh-skill-rail/read";
const TOGGLE_ROUTE = "/api/dsh-skill-rail/toggle";
const UNINSTALL_ROUTE = "/api/dsh-skill-rail/uninstall";
const UPLOAD_ROUTE = "/api/dsh-skill-rail/upload";
const REVEAL_ROUTE = "/api/dsh-skill-rail/reveal";
const MAX_BODY_BYTES = 64 * 1024;
/** 上传走 base64，32 MB 的 zip 编码后约 43 MB，留点余量。 */
const MAX_UPLOAD_BODY_BYTES = 48 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 32 * 1024 * 1024;
const BACKUP_FOLDER = "dsh-skill-rail";
const MAX_BACKUPS = 40;
const PLUGIN_VERSION = "0.7.2";

/* ───────────────────────── 请求/响应 ───────────────────────── */

function send(res, status, payload) {
	const body = JSON.stringify(payload);
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store",
		"content-length": Buffer.byteLength(body),
	});
	res.end(body);
}

function readBody(req, limit) {
	return new Promise((settle, fail) => {
		const chunks = [];
		let size = 0;
		req.on("data", (chunk) => {
			size += chunk.length;
			if (size > limit) {
				fail(new Error(`请求体超过 ${Math.round(limit / 1024)} KB 上限`));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => settle(Buffer.concat(chunks)));
		req.on("error", fail);
	});
}

/** 解析 JSON 请求体；空体当作 {}，坏 JSON 返回 undefined（由调用方回 400）。 */
async function readJson(req) {
	const raw = await readBody(req, MAX_BODY_BYTES);
	if (raw.length === 0) return {};
	try {
		const parsed = JSON.parse(raw.toString("utf8"));
		return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
	} catch {
		return undefined;
	}
}

/** 上传用的大请求体：base64 里的 zip 能到几十 MB。 */
async function readJsonLarge(req) {
	const raw = await readBody(req, MAX_UPLOAD_BODY_BYTES);
	if (raw.length === 0) return {};
	try {
		const parsed = JSON.parse(raw.toString("utf8"));
		return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

/* ───────────────────────── 安全围栏 ───────────────────────── */

/**
 * 这个请求不该被接受时的状态码，或 undefined 表示放行。
 * Connection 拥有 Host/Origin 围栏和浏览器会话 Cookie；拿不到时退化成同源检查。
 */
function rejectionOf(ctx, req) {
	try {
		const connection = ctx.get("connection");
		if (connection !== undefined && typeof connection.requestRejection === "function") {
			return connection.requestRejection(req);
		}
	} catch {
		/* 退化到同源检查 */
	}
	try {
		const origin = ctx.webServer.getOrigin();
		const claimed = req.headers.origin ?? req.headers.referer;
		if (typeof claimed === "string" && claimed.startsWith(origin)) return undefined;
	} catch {
		/* 读不到 origin 就不给它背书 */
	}
	return 403;
}

/** 会话的工作区根目录；读不到就是 undefined（只列全局技能）。 */
function sessionCwdOf(ctx, sessionId) {
	if (typeof sessionId !== "string" || sessionId === "") return undefined;
	try {
		const sessions = ctx.get("sessions");
		const session = sessions?.get?.(sessionId);
		const cwd = session?.header?.cwd;
		if (typeof cwd === "string" && cwd !== "") return cwd;
	} catch {
		/* 未知会话 → 只列全局 */
	}
	return undefined;
}

/* ───────────────────────── 开关备份 ───────────────────────── */

function backupDirectory() {
	return join(dshHomePath(), "skill-backups", BACKUP_FOLDER);
}

function timestamp() {
	const now = new Date();
	const pad = (value, width = 2) => String(value).padStart(width, "0");
	return [
		now.getFullYear(),
		pad(now.getMonth() + 1),
		pad(now.getDate()),
		"-",
		pad(now.getHours()),
		pad(now.getMinutes()),
		pad(now.getSeconds()),
		"-",
		pad(now.getMilliseconds(), 3),
	].join("");
}

function safeName(value) {
	return String(value ?? "skill").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80) || "skill";
}

/** 只保留最近 MAX_BACKUPS 份备份，避免目录无限长大。 */
async function pruneBackups(directory) {
	try {
		const entries = (await readdir(directory)).filter((name) => name.endsWith(".md")).sort();
		for (const name of entries.slice(0, Math.max(0, entries.length - MAX_BACKUPS))) {
			await unlink(join(directory, name)).catch(() => {});
		}
	} catch {
		/* 清理失败不影响本次操作 */
	}
}

/** 把当前 SKILL.md 原样备份一份，返回备份路径。 */
async function writeBackup(file, label) {
	const directory = backupDirectory();
	await mkdir(directory, { recursive: true });
	const stem = `${timestamp()}-${label}`;
	let destination = join(directory, `${stem}.md`);
	for (let index = 1; existsSync(destination); index += 1) {
		destination = join(directory, `${stem}-${index}.md`);
	}
	await copyFile(file, destination);
	await pruneBackups(directory);
	return destination;
}

/* ───────────────────────── 打开文件夹 ───────────────────────── */

/**
 * 在系统文件管理器里打开一个目录。
 *
 * Windows 用 `explorer.exe <dir>`（它常常 1 秒内退出且退出码非 0，所以不等待、不看退出码）；
 * macOS 用 `open`，其它平台用 `xdg-open`。全部 detached + unref，不占住宿主进程。
 *
 * `DSH_SKILL_RAIL_DRY_OPEN=1` 时只返回路径不真的弹窗——离线 smoke 测试用它，
 * 免得跑一次测试弹一堆资源管理器窗口。
 */
function openFolder(dir) {
	if (process.env.DSH_SKILL_RAIL_DRY_OPEN === "1") return Promise.resolve();
	const platform = process.platform;
	const [command, args] = platform === "win32"
		? ["explorer.exe", [dir]]
		: platform === "darwin"
			? ["open", [dir]]
			: ["xdg-open", [dir]];
	return new Promise((settle, fail) => {
		let child;
		try {
			child = spawn(command, args, { detached: true, stdio: "ignore" });
		} catch (error) {
			fail(error);
			return;
		}
		child.once("error", fail);
		child.once("spawn", () => {
			child.unref();
			settle();
		});
	});
}

/**
 * 只解析出技能目录，不读全文、不列文件树——打开文件夹用不到那些，
 * 省掉 readSkill 里按文件 stat 的那几毫秒。
 */
async function skillDirectoryOf({ projectRoot, source, name }) {
	const trimmed = String(name ?? "").trim();
	if (trimmed === "" || trimmed === "." || trimmed === ".." || /[\\/]/.test(trimmed)) return undefined;
	const root = skillRoots({ projectRoot }).find((candidate) => candidate.source === source);
	if (root === undefined) return undefined;

	const direct = join(root.root, trimmed);
	if (existsSync(join(direct, "SKILL.md"))) return direct;

	// 目录名和 frontmatter 的 name 不一致时，按 name 再扫一层。
	let entries;
	try {
		entries = await readdir(root.root, { withFileTypes: true });
	} catch {
		return undefined;
	}
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const candidate = join(root.root, entry.name);
		if (!existsSync(join(candidate, "SKILL.md"))) continue;
		if (entry.name === trimmed) return candidate;
		try {
			if (parseFrontmatter(await readFile(join(candidate, "SKILL.md"), "utf8")).fields.name === trimmed) return candidate;
		} catch {
			/* 读不到就跳过 */
		}
	}
	return undefined;
}

/* ───────────────────────── 插件体 ───────────────────────── */

export function apply(ctx) {
	const guarded = (req, res) => {
		const rejection = rejectionOf(ctx, req);
		if (rejection !== undefined) {
			send(res, 403, { ok: false, error: "同源/认证校验未通过：请从 DSH 页面内调用" });
			return false;
		}
		return true;
	};

	const fail = (res, error) => {
		send(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
	};

	const list = async (req, res) => {
		try {
			if (!guarded(req, res)) return;
			if (req.method !== "POST") return send(res, 405, { ok: false, error: "只接受 POST" });
			const payload = await readJson(req);
			if (payload === undefined) return send(res, 400, { ok: false, error: "请求体不是合法 JSON" });
			const projectRoot = sessionCwdOf(ctx, payload.sessionId);
			const collection = await collectSkills({ projectRoot });
			send(res, 200, {
				ok: true,
				version: PLUGIN_VERSION,
				generatedAt: Date.now(),
				...collection,
			});
		} catch (error) {
			fail(res, error);
		}
	};

	const read = async (req, res) => {
		try {
			if (!guarded(req, res)) return;
			if (req.method !== "POST") return send(res, 405, { ok: false, error: "只接受 POST" });
			const payload = await readJson(req);
			if (payload === undefined) return send(res, 400, { ok: false, error: "请求体不是合法 JSON" });
			const result = await readSkill({
				projectRoot: sessionCwdOf(ctx, payload.sessionId),
				source: payload.source,
				name: payload.name,
			});
			if (result.ok !== true) return send(res, 404, { ok: false, error: result.error });
			send(res, 200, { ok: true, version: PLUGIN_VERSION, skill: result.skill, text: result.text });
		} catch (error) {
			fail(res, error);
		}
	};

	const toggle = async (req, res) => {
		try {
			if (!guarded(req, res)) return;
			if (req.method !== "POST") return send(res, 405, { ok: false, error: "只接受 POST" });
			const payload = await readJson(req);
			if (payload === undefined) return send(res, 400, { ok: false, error: "请求体不是合法 JSON" });
			if (typeof payload.enabled !== "boolean") return send(res, 400, { ok: false, error: "enabled 必须是布尔值" });

			const projectRoot = sessionCwdOf(ctx, payload.sessionId);
			const found = await readSkill({ projectRoot, source: payload.source, name: payload.name });
			if (found.ok !== true) return send(res, 404, { ok: false, error: found.error });
			const skill = found.skill;

			// 乐观锁：面板读到之后文件被别人改过，就不要覆盖。
			if (typeof payload.expectedMtimeMs === "number" && Math.abs(skill.mtimeMs - payload.expectedMtimeMs) > 1.5) {
				return send(res, 409, { ok: false, error: "文件在面板打开后已被改动，请刷新后再切换" });
			}

			const edited = setFrontmatterValue(found.text, "disable-model-invocation", payload.enabled ? "false" : "true");
			if (edited.ok !== true) return send(res, 409, { ok: false, error: edited.error });

			let backup;
			if (edited.text !== found.text) {
				backup = await writeBackup(skill.path, safeName(skill.name));
				const temporary = join(dirname(skill.path), `.${basename(skill.path)}.dsh-skill-rail.tmp`);
				try {
					await writeFile(temporary, edited.text, "utf8");
					await rename(temporary, skill.path);
				} catch (error) {
					await unlink(temporary).catch(() => {});
					throw error;
				}
			}

			const after = await readSkill({ projectRoot, source: payload.source, name: payload.name });
			send(res, 200, {
				ok: true,
				version: PLUGIN_VERSION,
				changed: edited.text !== found.text,
				backup: backup ?? null,
				skill: after.ok === true ? after.skill : undefined,
			});
		} catch (error) {
			fail(res, error);
		}
	};

	/**
	 * 卸载技能：把整个技能目录移进 `<DSH_HOME>/skill-rail-trash/`（可原样移回）。
	 *
	 * 不做真删除——点错了还能从回收目录取回；技能根目录本身与根外路径一律拒绝，
	 * 所以即使 name 被伪造成 `..` 也搬不走别的东西。技能不存在时回 404，让页面刷新列表。
	 */
	const uninstall = async (req, res) => {
		try {
			if (!guarded(req, res)) return;
			if (req.method !== "POST") return send(res, 405, { ok: false, error: "只接受 POST" });
			const payload = await readJson(req);
			if (payload === undefined) return send(res, 400, { ok: false, error: "请求体不是合法 JSON" });

			const projectRoot = sessionCwdOf(ctx, payload.sessionId);
			const found = await readSkill({ projectRoot, source: payload.source, name: payload.name });
			if (found.ok !== true) return send(res, 404, { ok: false, error: found.error });

			const root = skillRoots({ projectRoot }).find((candidate) => candidate.source === payload.source);
			const trashed = await trashSkillDirectory({
				dir: found.skill.dir,
				root: root === undefined ? undefined : root.root,
				name: found.skill.name,
				dshHome: dshHomePath(),
			});
			send(res, 200, { ok: true, version: PLUGIN_VERSION, name: found.skill.name, source: payload.source, trashed });
		} catch (error) {
			fail(res, error);
		}
	};

	/** 上传技能压缩包：解到 `<技能根>/<标识>`，中文名写进 frontmatter 的 display-name。 */
	const upload = async (req, res) => {
		try {
			if (!guarded(req, res)) return;
			if (req.method !== "POST") return send(res, 405, { ok: false, error: "只接受 POST" });
			const payload = await readJsonLarge(req);
			if (payload === undefined) return send(res, 400, { ok: false, error: "请求体不是合法 JSON（或超过 48 MB）" });
			if (typeof payload.data !== "string" || payload.data === "") return send(res, 400, { ok: false, error: "缺少压缩包内容（data 需为 base64）" });

			const bytes = Buffer.from(payload.data, "base64");
			if (bytes.length === 0) return send(res, 400, { ok: false, error: "压缩包内容解不出来（base64 不合法？）" });
			if (bytes.length > MAX_ARCHIVE_BYTES) {
				return send(res, 413, { ok: false, error: `压缩包超过 ${Math.round(MAX_ARCHIVE_BYTES / 1024 / 1024)} MB 上限` });
			}

			const result = await installSkillArchive({
				bytes,
				fileName: payload.fileName,
				id: payload.id,
				displayName: payload.name,
				description: payload.description,
				source: typeof payload.source === "string" ? payload.source : "user-dsh",
				projectRoot: sessionCwdOf(ctx, payload.sessionId),
				dshHome: dshHomePath(),
				overwrite: payload.overwrite === true,
			});
			if (result.ok !== true) {
				return send(res, result.code === "exists" ? 409 : 400, { ok: false, error: result.error, code: result.code });
			}
			send(res, 200, { ok: true, version: PLUGIN_VERSION, ...result, bytes: bytes.length });
		} catch (error) {
			fail(res, error);
		}
	};

	const reveal = async (req, res) => {
		try {
			if (!guarded(req, res)) return;
			if (req.method !== "POST") return send(res, 405, { ok: false, error: "只接受 POST" });
			const payload = await readJson(req);
			if (payload === undefined) return send(res, 400, { ok: false, error: "请求体不是合法 JSON" });

			let directory;
			if (payload.root === true) {
				// 分组标题上的「打开」：直接开这个技能根目录本身。
				const root = skillRoots({ projectRoot: sessionCwdOf(ctx, payload.sessionId) })
					.find((candidate) => candidate.source === payload.source);
				if (root === undefined) return send(res, 404, { ok: false, error: `未知的技能来源：${payload.source ?? ""}` });
				if (!existsSync(root.root)) return send(res, 404, { ok: false, error: `目录还不存在：${root.root}` });
				directory = root.root;
			} else {
				directory = await skillDirectoryOf({
					projectRoot: sessionCwdOf(ctx, payload.sessionId),
					source: payload.source,
					name: payload.name,
				});
				if (directory === undefined) return send(res, 404, { ok: false, error: `技能不存在：${payload.name ?? ""}` });
			}

			// 先把响应发出去，下一拍再启动文件管理器：spawn 会占住事件循环十几毫秒，
			// 没必要让这次点击等它（等待正是"卡一下"的来源）。
			send(res, 200, { ok: true, version: PLUGIN_VERSION, path: directory, name: basename(directory), root: payload.root === true });
			setImmediate(() => {
				openFolder(directory).catch((error) => {
					ctx.logger?.warn?.("skill-rail: 打开文件夹失败：%s", error instanceof Error ? error.message : String(error));
				});
			});
		} catch (error) {
			fail(res, error);
		}
	};

	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: LIST_ROUTE, handler: list }), "skill-rail: list route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: READ_ROUTE, handler: read }), "skill-rail: read route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: TOGGLE_ROUTE, handler: toggle }), "skill-rail: toggle route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: UNINSTALL_ROUTE, handler: uninstall }), "skill-rail: uninstall route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: UPLOAD_ROUTE, handler: upload }), "skill-rail: upload route");
	ctx.effect(() => ctx.webServer.register({ kind: "exact", path: REVEAL_ROUTE, handler: reveal }), "skill-rail: reveal route");
	ctx.logger?.info?.("skill-rail %s: routes mounted", PLUGIN_VERSION);
}

export const inject = ["webServer"];

export default { apply, inject };
