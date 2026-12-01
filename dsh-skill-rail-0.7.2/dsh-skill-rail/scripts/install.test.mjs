/**
 * 安装器离线验收：在临时 profile 上真跑一遍 install / uninstall，
 * 不碰你的真实 profile。
 *
 * 用法：node scripts/install.test.mjs
 */
import { cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lstat, realpath } from "node:fs/promises";
import { installPlugin, uninstallPlugin, reloadProfile, detectProfileDir, PLUGIN_NAME, ROOT } from "./install.mjs";

let failures = 0;
let checks = 0;

function ok(condition, label, detail) {
	checks += 1;
	if (condition) {
		console.log(`  ✔ ${label}`);
		return true;
	}
	failures += 1;
	console.log(`  x ${label}${detail === undefined ? "" : ` → ${detail}`}`);
	return false;
}

const silent = () => {};

const work = await mkdtemp(join(tmpdir(), "dsh-skill-rail-install-"));
const profileDir = join(work, "profile");
await mkdir(join(profileDir, "node_modules"), { recursive: true });

const packageJsonPath = join(profileDir, "package.json");
const patchPath = join(profileDir, "cordis.patch.yml");
const originalPackage = JSON.stringify(
	{
		name: "dsh-profile-test",
		private: true,
		dependencies: { "existing-plugin": "1.0.0" },
		dsh: { profile: { bundles: ["@deepseek-ai/dsh-base"] } },
	},
	null,
	2,
) + "\n";
const originalPatch = "- insert:\n    - id: other\n      name: 'other-plugin'\n";
await writeFile(packageJsonPath, originalPackage, "utf8");
await writeFile(patchPath, originalPatch, "utf8");

try {
	console.log("\n[安装]");
	await installPlugin({ profileDir, log: silent });

	const target = join(profileDir, "local-plugins", PLUGIN_NAME);
	const junction = join(profileDir, "node_modules", PLUGIN_NAME);
	const files = await readdir(target);
	const lib = await readdir(join(target, "lib"));

	ok(files.includes("package.json") && files.includes("cordis.patch.yml"), "插件文件已复制到 local-plugins");
	ok(lib.includes("index.js") && lib.includes("client.js") && lib.includes("skills.js"), "lib 三件套都在");
	ok(!files.includes("node_modules"), "没有把 node_modules 复制进去");

	// Windows junction 在 lstat 里仍是目录，只有 realpath 能证明它指向插件目录。
	const linkTarget = await realpath(junction);
	const copyTarget = await realpath(target);
	ok(linkTarget === copyTarget, "node_modules 下是链接而不是拷贝");

	const packageText = await readFile(packageJsonPath, "utf8");
	const packageDocument = JSON.parse(packageText);
	ok(packageDocument.dependencies[PLUGIN_NAME] === `link:./local-plugins/${PLUGIN_NAME}`, "package.json 写入 link: 依赖");
	ok(packageDocument.dependencies["existing-plugin"] === "1.0.0", "原有依赖没被动");
	ok(packageDocument.dsh.profile.bundles.length === 1, "dsh.profile 段没被动");

	const patchText = await readFile(patchPath, "utf8");
	ok(patchText.includes("id: other"), "原有 roster 段还在");
	ok(patchText.includes("id: skill-rail"), "新 roster 段已追加");
	ok(patchText.includes("name: 'dsh-skill-rail'"), "roster 段的 name 正确");

	console.log("\n[幂等]");
	await installPlugin({ profileDir, log: silent });
	const packageAgain = await readFile(packageJsonPath, "utf8");
	const patchAgain = await readFile(patchPath, "utf8");
	ok((packageAgain.match(/"dsh-skill-rail":/g) || []).length === 1, "重复安装不会重复写依赖");
	ok((patchAgain.match(/id: skill-rail/g) || []).length === 1, "重复安装不会重复写 roster");

	console.log("\n[重载]");
	await reloadProfile({ profileDir, log: silent });
	await reloadProfile({ profileDir, log: silent });
	const patchReloaded = await readFile(patchPath, "utf8");
	ok((patchReloaded.match(/# dsh-skill-rail: reload/g) || []).length === 1, "重载注释只保留一条");
	ok(patchReloaded.includes("id: skill-rail"), "重载没有破坏本插件 roster");
	ok(patchReloaded.includes("id: other"), "重载没有破坏别的 roster");

	console.log("\n[卸载]");
	await uninstallPlugin({ profileDir, log: silent });

	ok(!(await readdir(join(profileDir, "local-plugins"))).includes(PLUGIN_NAME), "插件目录已删除");

	let junctionGone = false;
	try {
		await lstat(junction);
	} catch {
		junctionGone = true;
	}
	ok(junctionGone, "junction 已删除");

	const packageAfter = JSON.parse(await readFile(packageJsonPath, "utf8"));
	ok(packageAfter.dependencies[PLUGIN_NAME] === undefined, "依赖已移除");
	ok(packageAfter.dependencies["existing-plugin"] === "1.0.0", "原有依赖仍在");

	const patchAfter = await readFile(patchPath, "utf8");
	ok(!patchAfter.includes("dsh-skill-rail"), "roster 段已移除");
	ok(patchAfter.includes("id: other"), "别的插件 roster 没被误删");
	ok(patchAfter.trim() === originalPatch.trim(), "cordis.patch.yml 回到安装前的样子");

	console.log("\n[BOM 硬化]");
	const bomSource = join(work, "source-with-bom");
	await cp(ROOT, bomSource, {
		recursive: true,
		filter: (source) => !source.startsWith(join(ROOT, "node_modules")),
	});
	const sourcePackage = join(bomSource, "package.json");
	await writeFile(sourcePackage, `\uFEFF${await readFile(sourcePackage, "utf8")}`, "utf8");
	const bomProfile = join(work, "bom-profile");
	await mkdir(join(bomProfile, "node_modules"), { recursive: true });
	await writeFile(join(bomProfile, "package.json"), '{\n  "name": "p",\n  "dependencies": {}\n}\n', "utf8");
	await writeFile(join(bomProfile, "cordis.patch.yml"), "", "utf8");
	await installPlugin({ profileDir: bomProfile, sourceDir: bomSource, log: silent });
	const installedPackage = await readFile(join(bomProfile, "local-plugins", PLUGIN_NAME, "package.json"));
	ok(installedPackage[0] !== 0xef, "安装后 package.json 不再带 BOM");
	let parsed = false;
	try {
		JSON.parse(installedPackage.toString("utf8"));
		parsed = true;
	} catch {
		parsed = false;
	}
	ok(parsed, "安装后 package.json 能被 JSON.parse（加载器不会因此跳过插件）");

	console.log("\n[profile 自动探测]");
	ok(detectProfileDir(profileDir) === profileDir, "--profile 显式指定优先");
	const previousProfileEnv = process.env.DSH_PROFILE_DIR;
	process.env.DSH_PROFILE_DIR = profileDir;
	ok(detectProfileDir() === profileDir, "没给参数时读 $DSH_PROFILE_DIR");
	if (previousProfileEnv === undefined) delete process.env.DSH_PROFILE_DIR;
	else process.env.DSH_PROFILE_DIR = previousProfileEnv;
	ok(detectProfileDir(join(work, "nope")) === join(work, "nope"), "显式路径原样返回（不存在的目录交给 install 报错）");

	console.log("\n[异常路径]");
	let threw = false;
	try {
		await installPlugin({ profileDir: join(work, "nope"), log: silent });
	} catch {
		threw = true;
	}
	ok(threw, "profile 不存在时报错而不是瞎写");
} finally {
	await rm(work, { recursive: true, force: true });
}

console.log(`\n${failures === 0 ? "全部通过" : "存在失败"}：${checks - failures}/${checks} 项检查通过`);
process.exit(failures === 0 ? 0 : 1);
