/**
 * 把 dsh-skill-rail 装进（或从）一个 DSH profile。
 *
 *   node scripts/install.mjs                 # 安装到 $DSH_PROFILE_DIR（默认 desktop）
 *   node scripts/install.mjs --profile <dir> # 指定 profile
 *   node scripts/install.mjs --uninstall     # 卸载
 *   node scripts/install.mjs --reload        # 改了宿主文件后触发插件树重载
 *   node scripts/install.mjs --dry-run       # 只打印要做什么
 *
 * 安装做四件事，每一步都可回滚（配置改动带 .bak-时间戳 备份）：
 *   1. 同步插件目录到 <profile>/local-plugins/dsh-skill-rail
 *   2. 在 <profile>/node_modules 下建 junction，让 `import 'dsh-skill-rail'` 能解析
 *   3. package.json 的 dependencies 里加一行 link: 依赖（只做行级插入，不重新格式化）
 *   4. cordis.patch.yml 末尾追加一段 roster（只做行级追加）
 *
 * 不跑 pnpm：junction + 一行依赖足够让主机加载器找到这个包。
 * 逻辑导出成函数，scripts/install.test.mjs 可以在临时 profile 上真跑一遍。
 */
import { cp, lstat, mkdir, readFile, realpath, rmdir, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PLUGIN_NAME = "dsh-skill-rail";
export const PLUGIN_ID = "skill-rail";
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const DEPENDENCY_LINE = `    "${PLUGIN_NAME}": "link:./local-plugins/${PLUGIN_NAME}",`;
const ROSTER_BLOCK = `- insert:\n    - id: ${PLUGIN_ID}\n      name: '${PLUGIN_NAME}'\n`;
const TEXT_FILES = ["package.json", "cordis.patch.yml", "README.md", "移植说明.md", "lib/index.js", "lib/skills.js", "lib/zip.js", "lib/client.js", "lib/client-body.js"];

function stamp() {
	return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

/** 去掉文件开头的 UTF-8 BOM：JSON/YAML 解析器会因此直接失败。 */
async function stripBom(path, log) {
	if (!existsSync(path)) return;
	const text = await readFile(path, "utf8");
	if (text.charCodeAt(0) !== 0xfeff) return;
	await writeFile(path, text.slice(1), "utf8");
	log?.(`  · 去掉 BOM：${path}`);
}

function pathsOf(profileDir) {
	return {
		target: join(profileDir, "local-plugins", PLUGIN_NAME),
		junction: join(profileDir, "node_modules", PLUGIN_NAME),
		packageJson: join(profileDir, "package.json"),
		patch: join(profileDir, "cordis.patch.yml"),
	};
}

async function backup(path, log) {
	if (!existsSync(path)) return;
	const copy = `${path}.bak-${stamp()}`;
	await cp(path, copy);
	log(`  · 备份 ${copy}`);
}

/**
 * 判断路径是不是目录联接（junction）。
 *
 * Windows 的 junction 在 lstat 里仍是「目录」，readlink 也报 EINVAL，
 * 只有 realpath 能看出它指向别处——目标不存在时按联接处理（允许删除）。
 */
async function isLink(path) {
	try {
		const actual = await realpath(path);
		return resolve(actual) !== resolve(path);
	} catch (error) {
		return error?.code === "ENOENT";
	}
}

async function removeLink(path) {
	if (!existsSync(path)) return;
	if (!(await isLink(path))) throw new Error(`拒绝删除非链接目录：${path}`);
	const info = await lstat(path);
	// POSIX 的符号链接要 unlink；Windows 的 junction 只能用 rmdir 摘。
	if (info.isSymbolicLink() && process.platform !== "win32") {
		await rm(path, { force: true });
		return;
	}
	await rmdir(path);
}

/** 安装；失败时抛错，已做的改动保留（配置文件都有备份）。 */
export async function installPlugin({ profileDir, sourceDir = ROOT, dryRun = false, log = console.log } = {}) {	if (typeof profileDir !== "string" || profileDir === "") throw new Error("缺少 profileDir");
	if (!existsSync(profileDir)) throw new Error(`profile 目录不存在：${profileDir}`);
	for (const required of ["package.json", "cordis.patch.yml", "lib/index.js", "lib/client.js"]) {
		if (!existsSync(join(sourceDir, required))) {
			throw new Error(`插件目录缺少 ${required}；先在插件根目录跑 node scripts/build-client.mjs`);
		}
	}
	const { target, junction, packageJson, patch } = pathsOf(profileDir);

	log(`== 安装 ${PLUGIN_NAME} ==`);
	log(`  来源：${sourceDir}`);
	log(`  目标：${target}`);
	if (dryRun) {
		log("  (dry-run) 将同步文件、建 junction、改 package.json 与 cordis.patch.yml");
		return;
	}

	// 1. 同步文件
	await mkdir(dirname(target), { recursive: true });
	await rm(target, { recursive: true, force: true });
	await cp(sourceDir, target, {
		recursive: true,
		filter: (source) => !source.startsWith(join(sourceDir, "node_modules")) && !source.startsWith(join(sourceDir, ".git")),
	});
	log("  · 文件已同步");

	// 1b. 去 BOM：带 BOM 的 package.json 会让加载器的 JSON.parse 直接失败，
	//     roster 行还在，但插件不会被挂载（图标和路由一起消失）。PowerShell 5.1
	//     的 Set-Content / Out-File 很容易写出 BOM，所以这里统一清一遍。
	for (const relative of TEXT_FILES) {
		const full = join(target, relative);
		if (!existsSync(full)) continue;
		const text = await readFile(full, "utf8");
		if (text.charCodeAt(0) !== 0xfeff) continue;
		await writeFile(full, text.slice(1), "utf8");
		log(`  · 去掉 BOM：${relative}`);
	}

	// 2. node_modules junction
	await mkdir(dirname(junction), { recursive: true });
	await removeLink(junction);
	await symlink(target, junction, process.platform === "win32" ? "junction" : undefined);
	log(`  · node_modules/${PLUGIN_NAME} 联接已建立`);

	// 3. package.json 依赖行
	const packageText = await readFile(packageJson, "utf8");
	if (packageText.includes(DEPENDENCY_LINE)) {
		log("  · package.json 已有依赖，跳过");
	} else {
		const anchor = /"dependencies"\s*:\s*\{/.exec(packageText);
		if (anchor === null) throw new Error("package.json 里没有 dependencies 块，拒绝瞎改");
		await backup(packageJson, log);
		const at = anchor.index + anchor[0].length;
		await writeFile(packageJson, `${packageText.slice(0, at)}\n${DEPENDENCY_LINE}${packageText.slice(at)}`, "utf8");
		log("  · package.json 依赖已写入");
	}

	// 4. cordis.patch.yml roster
	const patchText = existsSync(patch) ? await readFile(patch, "utf8") : "";
	if (new RegExp(`^\\s*-\\s*id:\\s*${PLUGIN_ID}\\s*$`, "m").test(patchText)) {
		log(`  · cordis.patch.yml 已有 ${PLUGIN_ID}，跳过`);
	} else {
		await backup(patch, log);
		await writeFile(patch, `${patchText.replace(/\s+$/, "")}\n${ROSTER_BLOCK}`, "utf8");
		log("  · cordis.patch.yml 已插入 roster");
	}

	// profile 的两个配置文件可能本来就被 Windows 编辑器写成了带 BOM 的，
	// 顺手清掉——DSH 读 package.json 时会 JSON.parse，BOM 会让插件静默失载。
	await stripBom(packageJson, log);
	await stripBom(patch, log);

	log("\n装好了。刷新 DSH 页面（Ctrl+R）；左侧栏图标区应多出「技能中心」。");
	log("若没有出现，完全退出并重新打开 DeepSeek Harness 再试一次。");
}

/**
 * 让加载器重载 profile 的插件树（改了宿主文件之后用）。
 *
 * 宿主侧的插件实例不会因为页面刷新而重新 import；但加载器盯着
 * `cordis.patch.yml`，改写它就会重载 roster。这里只改一行注释，
 * 保留配置本体，并把旧的重载注释清掉，避免越攒越多。
 */
export async function reloadProfile({ profileDir, log = console.log } = {}) {
	const patch = join(profileDir, "cordis.patch.yml");
	if (!existsSync(patch)) throw new Error(`找不到 ${patch}`);
	const text = await readFile(patch, "utf8");
	const cleaned = text
		.split(/\r?\n/)
		.filter((line) => !/^#\s*(dsh-)?skill-rail:\s*reload\b/.test(line))
		.join("\n")
		.replace(/\s+$/, "");
	await writeFile(patch, `${cleaned}\n# dsh-skill-rail: reload ${new Date().toISOString()}\n`, "utf8");
	log("  · 已改写 cordis.patch.yml，触发宿主插件重载");
}

/** 卸载：反向撤销；匹配不到完整 roster 段时只提示、不瞎删。 */export async function uninstallPlugin({ profileDir, log = console.log } = {}) {
	if (!existsSync(profileDir)) throw new Error(`profile 目录不存在：${profileDir}`);
	const { target, junction, packageJson, patch } = pathsOf(profileDir);

	log(`== 卸载 ${PLUGIN_NAME} ==`);

	if (existsSync(patch)) {
		const text = await readFile(patch, "utf8");
		const pattern = new RegExp(
			`^\\s*-\\s*insert:\\s*\\r?\\n\\s+-\\s*id:\\s*${PLUGIN_ID}\\s*\\r?\\n\\s+name:\\s*'${PLUGIN_NAME}'\\s*\\r?\\n?`,
			"m",
		);
		if (!pattern.test(text)) {
			log(`  ! cordis.patch.yml 里没找到完整的 roster 段，请手动删掉 id: ${PLUGIN_ID} 那段`);
		} else {
			await backup(patch, log);
			const cleaned = text
				.replace(pattern, "")
				.split(/\r?\n/)
				.filter((line) => !/^#\s*(dsh-)?skill-rail:\s*reload\b/.test(line))
				.join("\n")
				.replace(/\s+$/, "");
			await writeFile(patch, `${cleaned}\n`, "utf8");
			log("  · cordis.patch.yml 已去掉 roster");
		}
	}

	if (existsSync(packageJson)) {
		const text = await readFile(packageJson, "utf8");
		if (text.includes(DEPENDENCY_LINE)) {
			await backup(packageJson, log);
			await writeFile(packageJson, text.replace(`${DEPENDENCY_LINE}\n`, "").replace(DEPENDENCY_LINE, ""), "utf8");
			log("  · package.json 已去掉依赖");
		}
	}

	if (existsSync(junction)) {
		await removeLink(junction);
		log("  · 已删除 node_modules 联接");
	}

	if (existsSync(target)) {
		await rm(target, { recursive: true, force: true });
		log(`  · 已删除 local-plugins/${PLUGIN_NAME}`);
	}

	log("\n卸载完成。刷新页面，「技能中心」入口应当消失。");
}

/* ───────────────────────── CLI ───────────────────────── */

/**
 * 找到要装的 profile：`--profile` → `$DSH_PROFILE_DIR` → `$DSH_PROFILE` →
 * `~/.dsh/profiles/desktop` → 唯一的那一个 profile。
 * 这样拷到别的电脑上不用改脚本。
 */
export function detectProfileDir(explicit) {
	if (typeof explicit === "string" && explicit !== "") return resolve(explicit);
	if (process.env.DSH_PROFILE_DIR) return resolve(process.env.DSH_PROFILE_DIR);

	const home = process.env.USERPROFILE || process.env.HOME || ".";
	const root = join(home, ".dsh", "profiles");
	const named = process.env.DSH_PROFILE;
	if (named) {
		const candidate = join(root, named);
		if (!existsSync(candidate)) throw new Error(`DSH_PROFILE=${named} 指向的 profile 不存在：${candidate}`);
		return resolve(candidate);
	}

	const desktop = join(root, "desktop");
	if (existsSync(join(desktop, "package.json"))) return resolve(desktop);

	let candidates = [];
	try {
		candidates = readdirSync(root, { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry) => join(root, entry.name))
			.filter((dir) => existsSync(join(dir, "package.json")) || existsSync(join(dir, "cordis.patch.yml")));
	} catch {
		/* 还没跑过 DSH：profiles 目录不存在 */
	}
	if (candidates.length === 1) return resolve(candidates[0]);
	if (candidates.length > 1) {
		throw new Error(`找到多个 profile，请用 --profile 指定其中一个：\n  ${candidates.join("\n  ")}`);
	}
	throw new Error(`没找到 DSH profile（${root}）。先启动一次 DSH，或用 --profile <profile 目录> 指定。`);
}

async function main() {
	const argv = process.argv.slice(2);
	const index = argv.indexOf("--profile");
	const profileDir = detectProfileDir(index >= 0 ? argv[index + 1] : undefined);
	try {
		if (argv.includes("--uninstall")) {
			await uninstallPlugin({ profileDir });
		} else if (argv.includes("--reload")) {
			await reloadProfile({ profileDir });
		} else {
			console.log(`profile：${profileDir}`);
			await installPlugin({ profileDir, dryRun: argv.includes("--dry-run") });
		}
	} catch (problem) {
		console.error(`\n失败：${problem instanceof Error ? problem.message : String(problem)}`);
		process.exitCode = 1;
	}
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	await main();
}
