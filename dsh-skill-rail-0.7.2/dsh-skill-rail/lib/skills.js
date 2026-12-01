/**
 * 技能发现与 frontmatter 解析（宿主半边，纯函数）。
 *
 * 只依赖 node:fs / node:path，不碰 Cordis 服务，所以离线 smoke 测试可以
 * 直接对着真实的 ~/.dsh/skills 跑一遍。
 *
 * 扫描根目录与官方约定一致（同 @deepseek-ai/dsh-skill-filesystem）：
 *   项目：<cwd>/.dsh/skills、<cwd>/.agents/skills
 *   全局：$DSH_HOME/skills、$DSH_AGENTS_HOME/skills
 *
 * 同名技能按 rank 小的优先（项目盖过全局），被盖住的记进 `shadowedBy`，
 * 面板里仍然可见，但会标出「被项目覆盖」。
 */
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";

import { readZip, stripWrapper } from "./zip.js";

const SKILL_FILE = "SKILL.md";
const MAX_FILES = 200;
const MAX_DEPTH = 2;
const MAX_SKILL_BYTES = 2 * 1024 * 1024;

/* ───────────────────────── frontmatter ───────────────────────── */

/** 把 YAML 里的布尔写法收敛成 true/false；不认识就是 undefined。 */
export function parseBool(value) {
	if (typeof value === "boolean") return value;
	if (typeof value !== "string") return undefined;
	const normalized = value.trim().toLowerCase();
	if (["true", "yes", "on", "1"].includes(normalized)) return true;
	if (["false", "no", "off", "0"].includes(normalized)) return false;
	return undefined;
}

function unquote(value) {
	const text = value.trim();
	if (text.length >= 2) {
		const first = text[0];
		const last = text[text.length - 1];
		if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
			const inner = text.slice(1, -1);
			return first === '"' ? inner.replace(/\\"/g, '"').replace(/\\n/g, "\n") : inner.replace(/''/g, "'");
		}
	}
	return text;
}

function textOf(value) {
	return typeof value === "string" ? value.trim() : "";
}

/**
 * 解析 `---` 包住的 YAML 子集：`key: value`、引号字符串、`>`/`|` 块标记与缩进续行。
 * 只取技能用得到的那几个字段，故意不实现完整 YAML。
 */
export function parseFrontmatter(text) {
	const problems = [];
	const normalized = String(text ?? "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
	if (!normalized.startsWith("---")) {
		return { fields: {}, body: normalized, problems: ["缺少 frontmatter（首行应为 ---）"] };
	}
	const firstLineEnd = normalized.indexOf("\n");
	if (firstLineEnd === -1) {
		return { fields: {}, body: "", problems: ["frontmatter 之后没有内容"] };
	}
	const close = normalized.indexOf("\n---", firstLineEnd);
	if (close === -1) {
		return { fields: {}, body: normalized, problems: ["frontmatter 未闭合（缺少结尾 ---）"] };
	}
	const head = normalized.slice(firstLineEnd + 1, close);
	const bodyStart = normalized.indexOf("\n", close + 4);
	const body = bodyStart === -1 ? "" : normalized.slice(bodyStart + 1);

	const fields = {};
	let lastKey = null;
	for (const raw of head.split("\n")) {
		if (raw.trim() === "" || raw.trimStart().startsWith("#")) continue;
		const indent = raw.length - raw.trimStart().length;
		const line = raw.trim();
		if (indent > 0 && lastKey !== null) {
			fields[lastKey] = `${fields[lastKey]} ${line}`.trim();
			continue;
		}
		const colon = line.indexOf(":");
		if (colon <= 0) {
			problems.push(`无法解析的 frontmatter 行：${line.slice(0, 60)}`);
			continue;
		}
		const key = line.slice(0, colon).trim();
		let value = line.slice(colon + 1).trim();
		if (/^[>|][+-]?$/.test(value)) value = "";
		fields[key] = unquote(value);
		lastKey = key;
	}
	return { fields, body, problems };
}

/* ───────────────────────── 根目录 ───────────────────────── */

/** DSH 主目录：$DSH_HOME，退化到 %USERPROFILE%\.dsh。 */
export function dshHomePath() {
	return process.env.DSH_HOME || join(process.env.USERPROFILE || homedir(), ".dsh");
}

function escapeRegExp(value) {
	return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 在 SKILL.md 的 frontmatter 里设置或新增一个键，返回新文本。
 *
 * 只动那一行（没有就追加到结尾 `---` 之前），其余字节原样保留；行尾风格跟随原文。
 * 写盘前的备份和原子替换由调用方负责。
 */
export function setFrontmatterValue(text, key, value) {
	const source = String(text ?? "");
	const normalized = source.replace(/\r\n/g, "\n");
	const crlf = source.includes("\r\n");
	if (!normalized.startsWith("---")) {
		return { ok: false, error: "缺少 frontmatter（首行应为 ---），无法写入开关；请先在设置页里修复该技能" };
	}
	const firstLineEnd = normalized.indexOf("\n");
	if (firstLineEnd === -1) return { ok: false, error: "frontmatter 之后没有内容" };
	const close = normalized.indexOf("\n---", firstLineEnd);
	if (close === -1) return { ok: false, error: "frontmatter 未闭合（缺少结尾 ---）" };

	const head = normalized.slice(firstLineEnd + 1, close);
	const pattern = new RegExp(`^\\s*${escapeRegExp(key)}\\s*:`);
	let replaced = false;
	const nextLines = head.split("\n").map((line) => {
		if (replaced || !pattern.test(line)) return line;
		replaced = true;
		return `${key}: ${value}`;
	});
	if (!replaced) nextLines.push(`${key}: ${value}`);
	const updated = `${normalized.slice(0, firstLineEnd + 1)}${nextLines.join("\n")}${normalized.slice(close)}`;
	return { ok: true, text: crlf ? updated.replace(/\n/g, "\r\n") : updated, changed: replaced ? "updated" : "added" };
}

/** 四个技能根目录；projectRoot 缺省时只有全局两个。 */
export function skillRoots({ projectRoot, dshHome, agentsHome } = {}) {
	const home = dshHome || dshHomePath();
	const agents = agentsHome || process.env.DSH_AGENTS_HOME || join(process.env.USERPROFILE || homedir(), ".agents");
	const roots = [];
	if (typeof projectRoot === "string" && projectRoot !== "") {
		roots.push({ source: "project-dsh", scope: "project", rank: 100, label: "项目 .dsh/skills", root: join(projectRoot, ".dsh", "skills") });
		roots.push({ source: "project-agents", scope: "project", rank: 200, label: "项目 .agents/skills", root: join(projectRoot, ".agents", "skills") });
	}
	roots.push({ source: "user-dsh", scope: "global", rank: 400, label: "全局 ~/.dsh/skills", root: join(home, "skills") });
	roots.push({ source: "user-agents", scope: "global", rank: 500, label: "全局 ~/.agents/skills", root: join(agents, "skills") });
	return roots;
}

/* ───────────────────────── 单个技能 ───────────────────────── */

async function listFiles(dir, depth = 0, prefix = "", out = []) {
	if (out.length >= MAX_FILES) return out;
	let entries;
	try {
		entries = await readdir(dir, { withFileTypes: true });
	} catch {
		return out;
	}
	entries.sort((left, right) => left.name.localeCompare(right.name));
	for (const entry of entries) {
		if (entry.name === ".git" || entry.name === "node_modules" || entry.name === ".DS_Store") continue;
		const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
		if (entry.isDirectory()) {
			out.push({ path: `${rel}/`, kind: "dir" });
			if (depth < MAX_DEPTH) await listFiles(join(dir, entry.name), depth + 1, rel, out);
		} else if (entry.isFile()) {
			let bytes = 0;
			try {
				bytes = (await stat(join(dir, entry.name))).size;
			} catch {
				/* 大小读不到就留 0 */
			}
			out.push({ path: rel, kind: "file", bytes });
		}
		if (out.length >= MAX_FILES) break;
	}
	return out;
}

/**
 * 读一个技能目录。
 * @returns 技能摘要，或 undefined（目录里没有 SKILL.md）。
 */
export async function inspectSkill(root, directoryName) {
	const dir = join(root.root, directoryName);
	const file = join(dir, SKILL_FILE);
	let text;
	let info;
	try {
		info = await stat(file);
		if (info.size > MAX_SKILL_BYTES) return { tooLarge: true, dirName: directoryName, path: file, bytes: info.size };
		text = await readFile(file, "utf8");
	} catch {
		return undefined;
	}
	const parsed = parseFrontmatter(text);
	const fields = parsed.fields;
	const problems = parsed.problems.slice();
	const name = textOf(fields.name) || directoryName;
	if (textOf(fields.name) !== "" && name !== directoryName) {
		problems.push(`目录名与 name 不一致（目录 ${directoryName}，name ${name}）`);
	}
	const description = textOf(fields.description);
	if (description === "") problems.push("缺少 description");
	const disableModel = parseBool(fields["disable-model-invocation"]);
	const userInvocable = parseBool(fields["user-invocable"]);
	// 卡片上显示的名字：优先 display-name（可中文），没有就退回 name。
	const displayName = textOf(fields["display-name"]) || textOf(fields.displayName) || textOf(fields.title);
	if (fields["disable-model-invocation"] !== undefined && disableModel === undefined) {
		problems.push("disable-model-invocation 不是合法布尔值");
	}
	if (fields["user-invocable"] !== undefined && userInvocable === undefined) {
		problems.push("user-invocable 不是合法布尔值");
	}
	return {
		name,
		displayName,
		dirName: directoryName,
		description,
		whenToUse: textOf(fields.whenToUse) || textOf(fields["when-to-use"]),
		scope: root.scope,
		source: root.source,
		sourceLabel: root.label,
		rank: root.rank,
		path: file,
		dir,
		bytes: Buffer.byteLength(text, "utf8"),
		lines: text.split("\n").length,
		mtimeMs: info.mtimeMs,
		modelInvocable: disableModel !== true,
		userInvocable: userInvocable !== false,
		pinned: parseBool(fields.pinned) === true,
		agentCreated: parseBool(fields.agent_created) === true || parseBool(fields["agent-created"]) === true,
		files: await listFiles(dir),
		problems,
	};
}

/**
 * 扫一遍所有根目录。
 * @returns {{roots: object[], skills: object[], diagnostics: object[], projectRoot: string|null}}
 */
export async function collectSkills({ projectRoot, dshHome, agentsHome } = {}) {
	const roots = skillRoots({ projectRoot, dshHome, agentsHome });
	const diagnostics = [];
	const collected = [];

	for (const root of roots) {
		let entries = [];
		let exists = true;
		try {
			entries = await readdir(root.root, { withFileTypes: true });
		} catch (error) {
			exists = false;
			if (error && error.code !== "ENOENT") {
				diagnostics.push({ level: "warn", source: root.source, root: root.root, message: `读不到根目录：${error.message}` });
			}
		}
		const directories = entries
			.filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
			.map((entry) => entry.name)
			.sort((left, right) => left.localeCompare(right));
		let count = 0;
		for (const directory of directories) {
			const skill = await inspectSkill(root, directory);
			if (skill === undefined) continue;
			if (skill.tooLarge === true) {
				diagnostics.push({ level: "warn", source: root.source, root: root.root, message: `${directory}/SKILL.md 超过 ${MAX_SKILL_BYTES} 字节，已跳过` });
				continue;
			}
			count += 1;
			collected.push(skill);
		}
		root.exists = exists;
		root.skillCount = count;
	}

	// 同名技能不再丢弃：每份副本都保留（面板按目录分组展示），只标出谁生效、谁被覆盖。
	// 生效规则不变：rank 小的赢（项目盖过全局），与宿主加载技能的优先级一致。
	const best = new Map();
	for (const skill of collected) {
		const current = best.get(skill.name);
		if (current === undefined || skill.rank < current.rank) best.set(skill.name, skill);
	}
	for (const skill of collected) {
		const winner = best.get(skill.name);
		if (winner === skill) {
			skill.effective = true;
			continue;
		}
		skill.effective = false;
		skill.overriddenBy = { source: winner.source, label: winner.sourceLabel, name: winner.name };
		winner.shadowed = (winner.shadowed || []).concat([{ source: skill.source, path: skill.path }]);
	}

	const rootOrder = new Map(roots.map((root, index) => [root.source, index]));
	const skills = collected.sort((left, right) => {
		const leftOrder = rootOrder.get(left.source) ?? 99;
		const rightOrder = rootOrder.get(right.source) ?? 99;
		if (leftOrder !== rightOrder) return leftOrder - rightOrder;
		return left.name.localeCompare(right.name);
	});

	return {
		projectRoot: typeof projectRoot === "string" && projectRoot !== "" ? projectRoot : null,
		roots: roots.map((root) => ({
			source: root.source,
			scope: root.scope,
			label: root.label,
			root: root.root,
			exists: root.exists === true,
			skillCount: root.skillCount || 0,
		})),
		skills,
		diagnostics,
	};
}

/* ───────────────────────── 读全文 ───────────────────────── */

function inside(root, target) {
	const base = resolve(root);
	const full = resolve(target);
	return full === base || full.startsWith(base.endsWith(sep) ? base : base + sep);
}

/**
 * 按 (source, name) 读一个技能的 SKILL.md 全文。
 * 名字只允许落在对应根目录下的子目录里，杜绝 `../` 穿越。
 */
export async function readSkill({ projectRoot, dshHome, agentsHome, source, name } = {}) {
	const roots = skillRoots({ projectRoot, dshHome, agentsHome });
	const root = roots.find((candidate) => candidate.source === source);
	if (root === undefined) return { ok: false, error: `未知的技能来源：${source}` };
	if (typeof name !== "string" || name.trim() === "") return { ok: false, error: "缺少技能名" };
	const trimmed = name.trim();
	if (trimmed.includes("/") || trimmed.includes("\\") || trimmed === "." || trimmed === "..") {
		return { ok: false, error: "技能名不能包含路径分隔符" };
	}
	const dir = join(root.root, trimmed);
	if (!inside(root.root, dir)) return { ok: false, error: "拒绝越界的技能路径" };

	const skill = await inspectSkill(root, trimmed);
	if (skill !== undefined && skill.tooLarge !== true) {
		const text = await readFile(skill.path, "utf8");
		return { ok: true, skill, text };
	}

	// 目录名与 frontmatter name 不同时，按 name 再找一遍。
	let entries = [];
	try {
		entries = await readdir(root.root, { withFileTypes: true });
	} catch {
		return { ok: false, error: `技能不存在：${trimmed}` };
	}
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const candidate = await inspectSkill(root, entry.name);
		if (candidate === undefined || candidate.tooLarge === true) continue;
		if (candidate.name !== trimmed) continue;
		const text = await readFile(candidate.path, "utf8");
		return { ok: true, skill: candidate, text };
	}
	return { ok: false, error: `技能不存在：${trimmed}` };
}

/* ───────────────────────── 卸载：移入回收目录 ───────────────────────── */

/** 卸载后的落点根：$DSH_HOME/skill-rail-trash。写在这里的技能不会被当成技能扫描到。 */
export function trashRoot(dshHome) {
	return join(dshHome || dshHomePath(), "skill-rail-trash");
}

function trashStamp() {
	const now = new Date();
	const pad = (value, width = 2) => String(value).padStart(width, "0");
	return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${pad(now.getMilliseconds(), 3)}`;
}

function trashName(value) {
	return String(value ?? "skill").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80) || "skill";
}

/**
 * 把一个技能目录整体移到回收目录，返回落点路径（可原样移回）。
 *
 * - 只接受技能根目录下的子目录：根本身、根外路径一律拒绝，避免把整个技能根搬走。
 * - 同盘用 `rename`（原子、即时）；跨盘（项目技能在别的分区）退化为「复制 → 删除」，
 *   复制失败时源目录保持原样。
 * - 落点带时间戳，重名再追加序号，不覆盖旧的回收件。
 */
export async function trashSkillDirectory({ dir, root, name, dshHome } = {}) {
	if (typeof dir !== "string" || dir === "") throw new Error("缺少技能目录");
	if (typeof root === "string" && root !== "") {
		if (!inside(root, dir)) throw new Error("拒绝移动技能根目录之外的路径");
		if (resolve(dir) === resolve(root)) throw new Error("拒绝移动技能根目录本身");
	}
	const info = await stat(dir).catch(() => undefined);
	if (info === undefined || !info.isDirectory()) throw new Error(`技能目录不存在：${dir}`);

	const directory = trashRoot(dshHome);
	await mkdir(directory, { recursive: true });
	const stem = `${trashStamp()}-${trashName(name || dir.split(sep).pop())}`;
	let destination = join(directory, stem);
	for (let index = 1; existsSync(destination); index += 1) destination = join(directory, `${stem}-${index}`);

	try {
		await rename(dir, destination);
	} catch (error) {
		if (error?.code !== "EXDEV") throw error;
		await cp(dir, destination, { recursive: true, errorOnExist: true });
		await rm(dir, { recursive: true, force: true });
	}
	return destination;
}

/* ───────────────────────── 上传技能：压缩包 → 技能目录 ───────────────────────── */

/**
 * 技能标识：DSH 自己的技能目录只认 ASCII 小写名（中文名会被宿主判为 invalid skill name），
 * 所以标识用于目录名、frontmatter 的 `name` 与 `/标识` 手势；中文名放进 `display-name` 只作显示。
 */
export const SKILL_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,62}$/;

/** 从任意文本里挤出一个合法标识；挤不出来返回 ""。中文会整段被丢掉。 */
export function skillIdFromText(value) {
	return String(value ?? "")
		.toLowerCase()
		.replace(/\.zip$/i, "")
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/^[-._]+|[-._]+$/g, "")
		.replace(/-{2,}/g, "-")
		.slice(0, 48);
}

/** 上传时用的兜底标识：skill-20261129-2327。 */
export function stampSkillId(now = new Date()) {
	const pad = (value) => String(value).padStart(2, "0");
	return `skill-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/** YAML 标量：含特殊字符或首尾空格时加双引号，中文原样写。 */
function yamlScalar(value) {
	const text = String(value ?? "");
	if (text === "") return '""';
	if (/[:#\[\]{}&*!|>'"%@`,]/.test(text) || /^\s|\s$/.test(text) || /^[-?]/.test(text)) {
		return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
	}
	return text;
}

function replaceField(text, key, value) {
	const edited = setFrontmatterValue(text, key, value);
	if (edited.ok !== true) throw new Error(edited.error);
	return edited.text;
}

/** 取正文第一段有用的话，用作缺省 description。 */
function summaryOf(text) {
	const lines = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
	for (const line of lines) {
		const trimmed = line.trim();
		if (trimmed === "" || trimmed.startsWith("#") || trimmed.startsWith("---")) continue;
		return trimmed.replace(/^[-*+>]\s*/, "").slice(0, 120);
	}
	return "";
}

/**
 * 把一个技能压缩包装进某个技能根目录。
 *
 * 目标目录用 ASCII 标识命名（见 {@link SKILL_ID_PATTERN}），中文名写进 frontmatter 的
 * `display-name`，卡片上显示的就是中文。压缩包里的 SKILL.md 可以在根上，也可以套在
 * 唯一一层子目录里；缺 frontmatter 时按标识与描述补一份。
 *
 * @returns {Promise<{ok: true, id: string, displayName: string, dir: string, files: number}
 *   | {ok: false, error: string, code?: string}>}
 */
export async function installSkillArchive({
	bytes,
	fileName,
	id: wantedId,
	displayName: wantedName,
	description,
	source = "user-dsh",
	projectRoot,
	dshHome,
	agentsHome,
	overwrite = false,
} = {}) {
	if (!Buffer.isBuffer(bytes) || bytes.length === 0) return { ok: false, error: "没有收到压缩包内容" };

	const roots = skillRoots({ projectRoot, dshHome, agentsHome });
	const root = roots.find((candidate) => candidate.source === source)
		?? roots.find((candidate) => candidate.source === "user-dsh")
		?? roots[0];
	if (root === undefined) return { ok: false, error: `未知的技能来源：${source}` };

	let entries;
	try {
		entries = stripWrapper(readZip(bytes));
	} catch (error) {
		return { ok: false, error: error instanceof Error ? error.message : String(error) };
	}

	const skillEntry = entries.find((entry) => entry.dir !== true && /^skill\.md$/i.test(entry.path));
	if (skillEntry === undefined) {
		return { ok: false, error: "压缩包里没有 SKILL.md（放在根目录，或套在唯一一层子目录里都行）" };
	}

	const original = skillEntry.bytes.toString("utf8").replace(/^\uFEFF/, "");
	const parsed = parseFrontmatter(original);
	const fields = parsed.fields;
	const archiveBase = String(fileName ?? "").replace(/^.*[\\/]/, "").replace(/\.zip$/i, "").trim();
	const displayName = (textOf(wantedName) || textOf(fields["display-name"]) || textOf(fields.displayName) || textOf(fields.title) || archiveBase).slice(0, 60);
	const candidateId = textOf(wantedId) || textOf(fields.name);
	const id = SKILL_ID_PATTERN.test(candidateId)
		? candidateId
		: skillIdFromText(candidateId) || skillIdFromText(archiveBase) || skillIdFromText(displayName) || stampSkillId();
	if (textOf(wantedId) !== "" && !SKILL_ID_PATTERN.test(textOf(wantedId))) {
		return { ok: false, error: `技能标识「${wantedId}」不合法：只能用小写字母、数字和 . _ -，以字母或数字开头` };
	}

	const target = join(root.root, id);
	if (!inside(root.root, target)) return { ok: false, error: "拒绝越界的技能目录" };
	if (existsSync(target) && overwrite !== true) {
		return { ok: false, code: "exists", error: `技能标识「${id}」已存在；勾选「覆盖同名技能」再传一次` };
	}

	// SKILL.md：补/改 frontmatter 的 name、display-name、缺省的 description。
	let next = original;
	try {
		if (!original.startsWith("---")) {
			const summary = textOf(description) || summaryOf(parsed.body) || "上传的技能";
			next = [
				"---",
				`name: ${id}`,
				`description: ${yamlScalar(summary)}`,
				displayName === "" ? null : `display-name: ${yamlScalar(displayName)}`,
				"---",
				"",
			].filter((line) => line !== null).join("\n") + original;
		} else {
			next = replaceField(original, "name", yamlScalar(id));
			if (displayName !== "") next = replaceField(next, "display-name", yamlScalar(displayName));
			if (textOf(fields.description) === "") {
				next = replaceField(next, "description", yamlScalar(textOf(description) || summaryOf(parsed.body) || "上传的技能"));
			}
		}
	} catch (error) {
		return { ok: false, error: `SKILL.md 的 frontmatter 无法写入：${error instanceof Error ? error.message : String(error)}` };
	}

	const temporary = join(root.root, `.${id}.upload-${uploadStamp()}`);
	try {
		await mkdir(temporary, { recursive: true });
		for (const entry of entries) {
			const destination = join(temporary, entry.path);
			if (!inside(temporary, destination)) throw new Error(`拒绝越界条目：${entry.path}`);
			if (entry.dir === true) {
				await mkdir(destination, { recursive: true });
				continue;
			}
			await mkdir(dirname(destination), { recursive: true });
			await writeFile(destination, entry.bytes);
		}
		await writeFile(join(temporary, skillEntry.path), next, "utf8");
		await mkdir(root.root, { recursive: true });
		if (existsSync(target)) await rm(target, { recursive: true, force: true });
		await rename(temporary, target);
	} catch (error) {
		await rm(temporary, { recursive: true, force: true }).catch(() => {});
		throw error;
	}

	return {
		ok: true,
		id,
		displayName,
		source: root.source,
		root: root.root,
		dir: target,
		files: entries.filter((entry) => entry.dir !== true).length,
	};
}

function uploadStamp() {
	const now = new Date();
	const pad = (value, width = 2) => String(value).padStart(width, "0");
	return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${pad(now.getMilliseconds(), 3)}`;
}
