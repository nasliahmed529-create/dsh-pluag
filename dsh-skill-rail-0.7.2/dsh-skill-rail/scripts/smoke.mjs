/**
 * 离线验收：不需要浏览器，也不需要 DSH 在跑。
 *
 *   1. 客户端 bundle：用 vm 载入 lib/client.js，假 window.__ModuleLoader__ 捕获工厂，
 *      假 ctx 记录槽位注册，确认 sidebar.panellist + main 成对、参数正确、图标能渲染。
 *   2. 宿主解析：parseFrontmatter 的边界、四根目录、同名去重、真实 ~/.dsh/skills。
 *   3. 宿主路由：假的 req/res 直接调 list / read handler，含同源围栏、405、404、路径穿越。
 *
 * 用法：node scripts/smoke.mjs
 */
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import vm from "node:vm";

import { apply as applyHost } from "../lib/index.js";
import { collectSkills, parseFrontmatter, parseBool, readSkill, setFrontmatterValue } from "../lib/skills.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const ORIGIN = "http://127.0.0.1:63131";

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

function equal(actual, expected, label) {
	return ok(actual === expected, label, `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
}

/* ───────────────────────── 1. 客户端 bundle ───────────────────────── */

console.log("\n[1] 客户端 bundle 与槽位注册");

const reactStub = {
	createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
	useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
	useEffect: () => {},
	useMemo: (factory) => factory(),
	useCallback: (callback) => callback,
	useRef: (value) => ({ current: value }),
	memo: (component) => component,
};

let captured;
const sandbox = { window: { __ModuleLoader__: { load: (entry) => { captured = entry; } } } };
vm.runInNewContext(readFileSync(join(root, "lib", "client.js"), "utf8"), sandbox, { filename: "client.js" });

ok(captured !== undefined, "bundle 调用了 window.__ModuleLoader__.load");
equal(captured?.id, "dsh-skill-rail", "bundle id 与包名一致");

const clientModule = captured.factory((name) => {
	if (name !== "react") throw new Error(`意外的外部依赖：${name}`);
	return reactStub;
});

const registrations = [];
const injections = [];
const fakeSlots = {
	inject: (slot, callback) => {
		injections.push(slot);
		return callback();
	},
	register: (declaration, component) => {
		registrations.push({ declaration, component });
		return () => {};
	},
};
const clientCtx = {
	get: (name) => (name === "slots" ? fakeSlots : undefined),
	effect: (factory) => {
		const disposer = factory();
		return typeof disposer === "function" ? disposer : () => {};
	},
	logger: { info: () => {}, warn: () => {} },
};

clientModule.apply(clientCtx);

const entry = registrations.find((item) => item.declaration.name === "sidebar.panellist");
const panel = registrations.find((item) => item.declaration.name === "main");

ok(entry !== undefined, "注册了 sidebar.panellist 左栏图标");
equal(entry?.declaration.id, "skill-rail", "入口 id = skill-rail");
equal(entry?.declaration.order, 30, "入口 order = 30");
equal(entry?.declaration.label, "技能中心", "入口 label = 技能中心");
ok(injections.includes("sidebar.panellist") && injections.includes("main"), "两个槽位都用了 slots.inject");

ok(panel !== undefined, "注册了 main 主面板");
equal(panel?.declaration.key, "skill-rail", "main 的 key 与入口 id 一致");
ok(typeof panel?.declaration.inject === "function", "main 声明了 inject（给面板注入 ctx）");
const panelProps = panel?.declaration.inject?.() ?? {};
ok(panelProps.ctx === clientCtx, "inject 结果里带上了 ctx");

const icon = entry?.component?.({ size: 16, active: false });
equal(icon?.type, "svg", "图标组件渲染成 svg");
equal(icon?.props?.width, 16, "图标尺寸跟随 size");

/* 卡片：胶囊（胶囊开关）左侧必须紧挨一个「⋮」按钮，菜单默认收起。 */
const sampleSkill = {
	name: "demo",
	description: "示例",
	scope: "global",
	source: "user-dsh",
	path: "C:/demo/SKILL.md",
	mtimeMs: Date.now(),
	modelInvocable: true,
	userInvocable: true,
	files: [],
	problems: [],
};
const card = clientModule.internals.SkillCard({
	skill: sampleSkill,
	busy: false,
	onOpen: () => {},
	onToggle: () => {},
	onUninstall: () => {},
});
const topRow = card?.children?.[0];
const glyph = topRow?.children?.[0];
const heading = topRow?.children?.[1];
const menuWrap = topRow?.children?.[2];
const toggle = topRow?.children?.[3];
ok(glyph?.props?.className === "dsr-card__glyph", "卡片首行第一格是字形方块");
ok(heading?.props?.className === "dsr-card__heading", "卡片首行第二格是名称/元信息");
ok(menuWrap?.props?.className === "dsr-menu-wrap", "胶囊左侧是三点菜单容器");
equal(menuWrap?.children?.[0]?.props?.className, "dsr-dots", "菜单容器里是三点按钮");
equal(menuWrap?.children?.[0]?.children?.[0], "⋮", "三点按钮显示「⋮」");
equal(menuWrap?.children?.[0]?.props?.["aria-haspopup"], "menu", "三点按钮声明为菜单触发器");
equal(menuWrap?.children?.[0]?.props?.["aria-expanded"], false, "菜单默认收起");
equal(menuWrap?.children?.[1] ?? null, null, "收起时不渲染菜单面板");
equal(menuWrap?.children?.[1], null, "收起时菜单面板为 null");
ok(toggle?.type === clientModule.internals.Toggle, "三点右侧紧挨胶囊开关");

/* 中文显示名：卡片标题用 display-name，标识退到 meta 里。 */
const zhCard = clientModule.internals.SkillCard({
	skill: { ...sampleSkill, name: "outage-boundary", displayName: "停电事件边界判定" },
	busy: false,
	onOpen: () => {},
	onToggle: () => {},
	onUninstall: () => {},
});
const zhHeading = zhCard?.children?.[0]?.children?.[1];
equal(zhHeading?.children?.[0]?.children?.[0], "停电事件边界判定", "卡片标题用 display-name（可中文）");
const zhMeta = zhHeading?.children?.[1];
ok(
	zhMeta.children.some((item) => item !== null && item.children && item.children[0] === "outage-boundary"),
	"标识在 meta 里仍可见",
);
equal(clientModule.internals.titleOf({ name: "x" }), "x", "没有 display-name 时退回标识");
equal(clientModule.internals.titleOf({ name: "x", displayName: "中文" }), "中文", "titleOf 优先 display-name");
equal(clientModule.internals.suggestSkillId("停电事件边界判定.zip"), "", "中文文件名猜不出标识 → 空串");
equal(clientModule.internals.suggestSkillId("Outage Boundary.zip"), "outage-boundary", "英文文件名能猜出标识");

/* 面板首行左侧：上传技能按钮。 */
const panelElement = panel.component(panel.declaration.inject?.() ?? {});
const panelToolbar = panelElement?.children?.[2];
const uploadButton = panelToolbar?.children?.[0];
equal(uploadButton?.children?.[0], "⬆ 上传技能", "面板工具栏最左侧是「上传技能」按钮");
ok(typeof uploadButton?.props?.onClick === "function", "上传按钮可点击打开弹层");
ok(typeof clientModule.internals.UploadDialog === "function", "导出上传弹层组件");

// 分组：全局 → 项目，空组也返回（面板要占位），被覆盖副本不丢
const groupRoots = [
	{ source: "user-dsh", label: "全局 ~/.dsh/skills", root: "C:/h/.dsh/skills", exists: true, skillCount: 2 },
	{ source: "user-agents", label: "全局 ~/.agents/skills", root: "C:/h/.agents/skills", exists: true, skillCount: 1 },
	{ source: "project-dsh", label: "项目 .dsh/skills", root: "C:/p/.dsh/skills", exists: false, skillCount: 0 },
];
const sampleSkills = [
	{ source: "user-dsh", name: "b" },
	{ source: "user-dsh", name: "a" },
	{ source: "user-agents", name: "c" },
];
const groups = clientModule.internals.groupSkills(sampleSkills, sampleSkills.slice(1), groupRoots);
equal(groups.map((group) => group.source).join(","), "user-dsh,user-agents,project-dsh", "分组顺序：~/.dsh → ~/.agents → 项目");
equal(groups[0].total, 2, "第一组总数按全部技能算");
equal(groups[0].shown, 1, "第一组筛选后数量");
equal(groups[2].total, 0, "空目录也返回一组（占位）");
equal(groups[2].exists, false, "空目录带 exists=false 标记");

/* ───────────────────────── 2. frontmatter 与扫描 ───────────────────────── */

console.log("\n[2] frontmatter 解析与目录扫描");

const sample = [
	"---",
	"name: demo-skill",
	"description: 第一行说明",
	"  第二行续写，应当拼在一起",
	"disable-model-invocation: true",
	"user-invocable: false",
	"pinned: yes",
	"---",
	"# 标题",
	"正文",
].join("\n");
const parsed = parseFrontmatter(sample);
equal(parsed.fields.name, "demo-skill", "解析 name");
equal(parsed.fields.description, "第一行说明 第二行续写，应当拼在一起", "缩进续行拼进 description");
equal(parseBool(parsed.fields["disable-model-invocation"]), true, "布尔 true");
equal(parseBool(parsed.fields.pinned), true, "布尔 yes");
equal(parseBool("maybe"), undefined, "非法布尔 → undefined");
ok(parsed.body.startsWith("# 标题"), "正文从结尾 --- 之后开始");
ok(parseFrontmatter("没有 frontmatter").problems.length > 0, "缺少 frontmatter 会报问题");
ok(parseFrontmatter("---\nname: x\n").problems.length > 0, "未闭合会报问题");

const updatedFlag = setFrontmatterValue("---\nname: x\ndisable-model-invocation: false\n---\n# body\n", "disable-model-invocation", "true");
ok(updatedFlag.ok === true && updatedFlag.changed === "updated", "setFrontmatterValue 替换已有键");
ok(updatedFlag.text.includes("disable-model-invocation: true"), "替换后的值为 true");
ok(updatedFlag.text.includes("# body"), "正文没有被动");

const addedFlag = setFrontmatterValue("---\nname: y\n---\n# body\n", "disable-model-invocation", "true");
ok(addedFlag.ok === true && addedFlag.changed === "added", "setFrontmatterValue 新增缺失键");
ok(addedFlag.text.startsWith("---\nname: y\ndisable-model-invocation: true\n---"), "新增键落在结尾 --- 之前");

const crlfFlag = setFrontmatterValue("---\r\nname: z\r\n---\r\n# body\r\n", "disable-model-invocation", "true");
ok(crlfFlag.ok === true && crlfFlag.text.includes("\r\n"), "CRLF 文件保持 CRLF");

const brokenFlag = setFrontmatterValue("# 没有 frontmatter\n", "disable-model-invocation", "true");
ok(brokenFlag.ok === false, "缺 frontmatter 时拒绝写入并说明原因");

const work = await mkdtemp(join(tmpdir(), "dsh-skill-rail-"));
try {
	const projectRoot = join(work, "project");
	const home = join(work, "home");
	const agents = join(work, "agents");
	const write = async (path, text) => {
		await mkdir(dirname(path), { recursive: true });
		await writeFile(path, text, "utf8");
	};

	await write(
		join(projectRoot, ".dsh", "skills", "shared", "SKILL.md"),
		"---\nname: shared\ndescription: 项目版\n---\n# 项目版\n",
	);
	await write(join(projectRoot, ".dsh", "skills", "shared", "scripts", "run.py"), "print(1)\n");
	await write(
		join(home, "skills", "shared", "SKILL.md"),
		"---\nname: shared\ndescription: 全局版\n---\n# 全局版\n",
	);
	await write(
		join(home, "skills", "only-global", "SKILL.md"),
		"---\nname: only-global\ndescription: 只有全局有\ndisable-model-invocation: true\n---\n# x\n",
	);
	await write(
		join(home, "skills", "zh-demo", "SKILL.md"),
		"---\nname: zh-demo\ndisplay-name: 中文技能\ndescription: 带中文显示名\n---\n# 正文\n",
	);
	await write(join(home, "skills", "broken"), "不是目录里的技能\n");

	const collection = await collectSkills({ projectRoot, dshHome: home, agentsHome: agents });
	const shared = collection.skills.find((skill) => skill.name === "shared");
	const onlyGlobal = collection.skills.find((skill) => skill.name === "only-global");
	equal(collection.roots.length, 4, "四个根目录都列出来");
	equal(shared?.scope, "project", "同名技能项目版胜出");
	equal(shared?.shadowed?.length, 1, "被覆盖的全局版记进 shadowed");
	const sharedCopies = collection.skills.filter((skill) => skill.name === "shared");
	equal(sharedCopies.length, 2, "同名副本两份都保留（分组展示用）");
	const sharedLoser = sharedCopies.find((skill) => skill.effective === false);
	equal(sharedLoser?.scope, "global", "被覆盖的是全局那份");
	equal(sharedLoser?.overriddenBy?.source, "project-dsh", "被覆盖副本标出生效来源");
	ok(sharedCopies.every((skill) => typeof skill.effective === "boolean"), "每份副本都有 effective 标记");
	ok(shared?.files?.some((file) => file.path === "scripts/run.py"), "附带文件树能列出子目录");
	equal(onlyGlobal?.modelInvocable, false, "disable-model-invocation: true → 模型不可调用");
	equal(onlyGlobal?.displayName, "", "没有 display-name 时为空串");
	const zhSkill = collection.skills.find((skill) => skill.name === "zh-demo");
	equal(zhSkill?.displayName, "中文技能", "display-name 里可以写中文");

	const read = await readSkill({ projectRoot, dshHome: home, agentsHome: agents, source: "project-dsh", name: "shared" });
	ok(read.ok === true && read.text.includes("项目版"), "readSkill 按 source+name 读到全文");
	const traversal = await readSkill({ projectRoot, dshHome: home, agentsHome: agents, source: "user-dsh", name: "../../etc/passwd" });
	equal(traversal.ok, false, "拒绝 ../ 路径穿越");
	const unknown = await readSkill({ projectRoot, dshHome: home, agentsHome: agents, source: "nope", name: "shared" });
	equal(unknown.ok, false, "未知 source 被拒绝");

	/* 真实用户目录（只读，不做任何写入） */
	const realHome = process.env.DSH_HOME;
	if (typeof realHome === "string" && realHome !== "") {
		await mkdir(join(work, "empty-project"), { recursive: true });
		const real = await collectSkills({ projectRoot: join(work, "empty-project"), dshHome: realHome, agentsHome: join(work, "agents") });
		ok(real.skills.length >= 5, `真实 ~/.dsh/skills 能扫出技能（${real.skills.length} 个）`);
		const target = real.skills.find((skill) => skill.name === "patent-26-3-response-20260819");
		ok(target !== undefined, "扫到了 patent-26-3-response-20260819");
		if (target !== undefined) equal(target.modelInvocable, false, "该技能 disable-model-invocation: true → 模型不可调用");
	}
} finally {
	await rm(work, { recursive: true, force: true });
}

/* ───────────────────────── 3. 宿主路由 ───────────────────────── */

console.log("\n[3] 宿主路由（假 req/res 直接调 handler）");

function makeRequest(body, options = {}) {
	const { method = "POST", origin = ORIGIN } = options;
	const stream = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body), "utf8")]);
	stream.method = method;
	stream.headers = origin === null ? {} : { origin };
	return stream;
}

function makeResponse() {
	return {
		statusCode: 0,
		headers: {},
		body: "",
		writeHead(status, headers) {
			this.statusCode = status;
			this.headers = headers ?? {};
		},
		end(chunk) {
			if (chunk !== undefined) this.body += chunk;
		},
	};
}

const routes = new Map();
const sessionsById = new Map();
const hostCtx = {
	get(name) {
		if (name === "sessions") {
			return { get: (id) => sessionsById.get(id) };
		}
		return undefined;
	},
	effect(factory) {
		const disposer = factory();
		return typeof disposer === "function" ? disposer : () => {};
	},
	webServer: {
		getOrigin: () => ORIGIN,
		register(route) {
			routes.set(route.path, route.handler);
			return () => routes.delete(route.path);
		},
	},
	logger: { info: () => {}, warn: () => {} },
};

applyHost(hostCtx);
ok(routes.has("/api/dsh-skill-rail/list"), "注册了 list 路由");
ok(routes.has("/api/dsh-skill-rail/read"), "注册了 read 路由");
ok(routes.has("/api/dsh-skill-rail/toggle"), "注册了 toggle 路由");
ok(routes.has("/api/dsh-skill-rail/uninstall"), "注册了 uninstall 路由");
ok(routes.has("/api/dsh-skill-rail/upload"), "注册了 upload 路由");

const call = async (path, body, options) => {
	const res = makeResponse();
	await routes.get(path)(makeRequest(body, options), res);
	return { status: res.statusCode, payload: res.body === "" ? undefined : JSON.parse(res.body) };
};

const home = process.env.DSH_HOME;
sessionsById.set("session-1", { header: { cwd: join(tmpdir(), "definitely-not-a-project") } });

const listed = await call("/api/dsh-skill-rail/list", { sessionId: "session-1" });
equal(listed.status, 200, "list 返回 200");
ok(listed.payload?.ok === true, "list payload ok");
ok(Array.isArray(listed.payload?.skills) && listed.payload.skills.length >= 5, `list 返回了技能（${listed.payload?.skills?.length} 个）`);
equal(listed.payload?.projectRoot, join(tmpdir(), "definitely-not-a-project"), "list 带回了项目根目录");
ok(listed.payload?.roots?.every((item) => typeof item.skillCount === "number"), "每个根目录都有 skillCount");

const crossSite = await call("/api/dsh-skill-rail/list", {}, { origin: "https://evil.example" });
equal(crossSite.status, 403, "跨源请求被拒（403）");

const withNoOrigin = await call("/api/dsh-skill-rail/list", {}, { origin: null });
equal(withNoOrigin.status, 403, "无 Origin 的请求被拒（403）");

const wrongMethod = await call("/api/dsh-skill-rail/list", undefined, { method: "GET" });
equal(wrongMethod.status, 405, "GET 被拒（405）");

if (typeof home === "string" && home !== "") {
	const read = await call("/api/dsh-skill-rail/read", { sessionId: "session-1", source: "user-dsh", name: "patent-26-3-response-20260819" });
	equal(read.status, 200, "read 返回 200");
	ok(typeof read.payload?.text === "string" && read.payload.text.startsWith("---"), "read 带回 SKILL.md 全文");
	ok(Array.isArray(read.payload?.skill?.files), "read 带回文件树");

	const missing = await call("/api/dsh-skill-rail/read", { sessionId: "session-1", source: "user-dsh", name: "no-such-skill" });
	equal(missing.status, 404, "不存在的技能 → 404");

	const traversal = await call("/api/dsh-skill-rail/read", { sessionId: "session-1", source: "user-dsh", name: "../../../Windows/win.ini" });
	equal(traversal.status, 404, "路径穿越 → 404");
}

/* ───────────────────────── 4. 启停开关（写盘） ───────────────────────── */

console.log("\n[4] 启停开关：写 SKILL.md + 备份 + 乐观锁");

const toggleHome = await mkdtemp(join(tmpdir(), "dsh-skill-rail-toggle-"));
const originalHome = process.env.DSH_HOME;
try {
	const skillDir = join(toggleHome, "skills", "toggle-demo");
	await mkdir(skillDir, { recursive: true });
	const skillFile = join(skillDir, "SKILL.md");
	await writeFile(skillFile, "---\nname: toggle-demo\ndescription: 开关测试\n---\n# demo\n", "utf8");
	process.env.DSH_HOME = toggleHome;
	sessionsById.set("session-toggle", { header: { cwd: join(toggleHome, "project") } });

	const off = await call("/api/dsh-skill-rail/toggle", { sessionId: "session-toggle", source: "user-dsh", name: "toggle-demo", enabled: false });
	equal(off.status, 200, "关闭开关返回 200");
	ok(readFileSync(skillFile, "utf8").includes("disable-model-invocation: true"), "SKILL.md 写入 disable-model-invocation: true");
	equal(off.payload?.skill?.modelInvocable, false, "返回的技能状态为不可调用");
	ok(typeof off.payload?.backup === "string" && off.payload.backup.includes("skill-backups"), "写盘前留下了备份");
	const backups = readdirSync(join(toggleHome, "skill-backups", "dsh-skill-rail"));
	ok(backups.length === 1 && backups[0].endsWith(".md"), "备份目录里有一份 .md");

	const on = await call("/api/dsh-skill-rail/toggle", { sessionId: "session-toggle", source: "user-dsh", name: "toggle-demo", enabled: true });
	equal(on.status, 200, "重新打开返回 200");
	ok(readFileSync(skillFile, "utf8").includes("disable-model-invocation: false"), "值改回 false");
	equal(on.payload?.skill?.modelInvocable, true, "返回状态恢复可调用");

	const stale = await call("/api/dsh-skill-rail/toggle", { sessionId: "session-toggle", source: "user-dsh", name: "toggle-demo", enabled: false, expectedMtimeMs: 1 });
	equal(stale.status, 409, "mtime 过期 → 409");

	const missing = await call("/api/dsh-skill-rail/toggle", { sessionId: "session-toggle", source: "user-dsh", name: "no-such", enabled: false });
	equal(missing.status, 404, "不存在的技能 → 404");

	const crossSiteToggle = await call("/api/dsh-skill-rail/toggle", { enabled: false }, { origin: "https://evil.example" });
	equal(crossSiteToggle.status, 403, "跨源 toggle 被拒");

	const badEnabled = await call("/api/dsh-skill-rail/toggle", { sessionId: "session-toggle", source: "user-dsh", name: "toggle-demo" });
	equal(badEnabled.status, 400, "缺 enabled → 400");
} finally {
	process.env.DSH_HOME = originalHome;
	await rm(toggleHome, { recursive: true, force: true });
}

/* ───────────────────────── 5. 卸载技能（移入回收目录） ───────────────────────── */

console.log("\n[5] 卸载：整目录移入回收目录 + 围栏");

const trashHome = await mkdtemp(join(tmpdir(), "dsh-skill-rail-trash-"));
const originalTrashHome = process.env.DSH_HOME;
try {
	const skillDir = join(trashHome, "skills", "uninstall-demo");
	await mkdir(join(skillDir, "references"), { recursive: true });
	await writeFile(join(skillDir, "SKILL.md"), "---\nname: uninstall-demo\ndescription: 卸载测试\n---\n# demo\n", "utf8");
	await writeFile(join(skillDir, "references", "note.md"), "附带文件\n", "utf8");
	process.env.DSH_HOME = trashHome;
	sessionsById.set("session-trash", { header: { cwd: join(trashHome, "project") } });

	const removed = await call("/api/dsh-skill-rail/uninstall", { sessionId: "session-trash", source: "user-dsh", name: "uninstall-demo" });
	equal(removed.status, 200, "卸载返回 200");
	equal(removed.payload?.name, "uninstall-demo", "返回被卸载的技能名");
	ok(typeof removed.payload?.trashed === "string" && removed.payload.trashed.includes("skill-rail-trash"), "落点指向回收目录");
	ok(!existsSync(skillDir), "技能目录已从 skills 根下消失");
	ok(existsSync(join(removed.payload.trashed, "SKILL.md")), "回收目录里保留 SKILL.md");
	ok(existsSync(join(removed.payload.trashed, "references", "note.md")), "回收目录里保留附带文件");

	const again = await call("/api/dsh-skill-rail/uninstall", { sessionId: "session-trash", source: "user-dsh", name: "uninstall-demo" });
	equal(again.status, 404, "重复卸载 → 404");

	const traversal = await call("/api/dsh-skill-rail/uninstall", { sessionId: "session-trash", source: "user-dsh", name: "../../skills/uninstall-demo" });
	equal(traversal.status, 404, "路径穿越 → 404，不搬别的东西");

	const rootItself = await call("/api/dsh-skill-rail/uninstall", { sessionId: "session-trash", source: "user-dsh", name: ".." });
	equal(rootItself.status, 404, "技能根本身 → 404");

	const crossSiteTrash = await call("/api/dsh-skill-rail/uninstall", { source: "user-dsh", name: "x" }, { origin: "https://evil.example" });
	equal(crossSiteTrash.status, 403, "跨源卸载被拒");

	const wrongMethodTrash = await call("/api/dsh-skill-rail/uninstall", undefined, { method: "GET" });
	equal(wrongMethodTrash.status, 405, "GET 卸载被拒（405）");
} finally {
	process.env.DSH_HOME = originalTrashHome;
	await rm(trashHome, { recursive: true, force: true });
}

/* ───────────────────────── 6. 上传技能压缩包 ───────────────────────── */

console.log("\n[6] 上传：zip → 技能目录 + 中文显示名");

function crc32(buffer) {
	let value = 0xffffffff;
	for (let index = 0; index < buffer.length; index += 1) {
		value ^= buffer[index];
		for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
	}
	return (value ^ 0xffffffff) >>> 0;
}

/** 手写一个 stored(0) 的 zip，够本插件自己的读取器用。 */
function makeZip(files) {
	const local = [];
	const central = [];
	let offset = 0;
	for (const [path, content] of Object.entries(files)) {
		const name = Buffer.from(path, "utf8");
		const data = Buffer.from(content, "utf8");
		const crc = crc32(data);

		const header = Buffer.alloc(30);
		header.writeUInt32LE(0x04034b50, 0);
		header.writeUInt16LE(20, 4);
		header.writeUInt16LE(0x800, 6);
		header.writeUInt16LE(0, 8);
		header.writeUInt32LE(crc, 14);
		header.writeUInt32LE(data.length, 18);
		header.writeUInt32LE(data.length, 22);
		header.writeUInt16LE(name.length, 26);
		header.writeUInt16LE(0, 28);
		local.push(header, name, data);

		const entry = Buffer.alloc(46);
		entry.writeUInt32LE(0x02014b50, 0);
		entry.writeUInt16LE(20, 4);
		entry.writeUInt16LE(20, 6);
		entry.writeUInt16LE(0x800, 8);
		entry.writeUInt16LE(0, 10);
		entry.writeUInt32LE(crc, 16);
		entry.writeUInt32LE(data.length, 20);
		entry.writeUInt32LE(data.length, 24);
		entry.writeUInt16LE(name.length, 28);
		entry.writeUInt32LE(offset, 42);
		central.push(entry, name);
		offset += 30 + name.length + data.length;
	}
	const centralStart = offset;
	const centralBuffer = Buffer.concat(central);
	const count = Object.keys(files).length;
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(count, 8);
	end.writeUInt16LE(count, 10);
	end.writeUInt32LE(centralBuffer.length, 12);
	end.writeUInt32LE(centralStart, 16);
	return Buffer.concat([...local, centralBuffer, end]);
}

const uploadHome = await mkdtemp(join(tmpdir(), "dsh-skill-rail-upload-"));
const originalUploadHome = process.env.DSH_HOME;
try {
	const projectRoot = join(uploadHome, "project");
	await mkdir(join(projectRoot, ".dsh", "skills"), { recursive: true });
	process.env.DSH_HOME = uploadHome;
	sessionsById.set("session-upload", { header: { cwd: projectRoot } });

	const zip = makeZip({
		"SKILL.md": "---\nname: old-name\ndescription: 上传测试\n---\n# 上传测试技能\n正文段落。\n",
		"references/note.md": "附带文件\n",
	});
	const request = {
		sessionId: "session-upload",
		source: "user-dsh",
		name: "中文上传技能",
		id: "zh-upload",
		fileName: "上传测试.zip",
		data: zip.toString("base64"),
	};

	const uploaded = await call("/api/dsh-skill-rail/upload", request);
	equal(uploaded.status, 200, "上传返回 200");
	equal(uploaded.payload?.id, "zh-upload", "返回安装后的标识");
	equal(uploaded.payload?.displayName, "中文上传技能", "返回中文显示名");
	const skillFile = join(uploadHome, "skills", "zh-upload", "SKILL.md");
	ok(existsSync(skillFile), "SKILL.md 落在 <技能根>/<标识>/ 下");
	const installed = existsSync(skillFile) ? readFileSync(skillFile, "utf8") : "";
	ok(installed.includes("name: zh-upload"), "frontmatter 的 name 改成 ASCII 标识");
	ok(installed.includes("display-name: 中文上传技能"), "中文名写进 display-name");
	ok(installed.includes("# 上传测试技能"), "正文原样保留");
	ok(existsSync(join(uploadHome, "skills", "zh-upload", "references", "note.md")), "附带文件一并解出");
	ok(!existsSync(join(uploadHome, "skills", ".zh-upload.upload-" + "x")), "临时目录不残留");

	const afterList = await call("/api/dsh-skill-rail/list", { sessionId: "session-upload" });
	const listedSkill = afterList.payload?.skills?.find((skill) => skill.name === "zh-upload");
	equal(listedSkill?.displayName, "中文上传技能", "列表里能读到中文显示名");

	equal((await call("/api/dsh-skill-rail/upload", request)).status, 409, "同名再传 → 409");
	equal((await call("/api/dsh-skill-rail/upload", { ...request, overwrite: true })).status, 200, "勾选覆盖后可以重装");

	const wrapped = makeZip({
		"pkg/": "",
		"pkg/SKILL.md": "---\nname: pkg\ndescription: 套一层目录\n---\n# x\n",
		"pkg/a.txt": "a\n",
	});
	const wrappedRes = await call("/api/dsh-skill-rail/upload", {
		sessionId: "session-upload", source: "user-dsh", name: "套壳技能", id: "wrapped", data: wrapped.toString("base64"),
	});
	equal(wrappedRes.status, 200, "套唯一一层目录的包也能装");
	ok(existsSync(join(uploadHome, "skills", "wrapped", "SKILL.md")), "套壳后 SKILL.md 在根上");
	ok(existsSync(join(uploadHome, "skills", "wrapped", "a.txt")), "套壳里的其他文件也在根上");

	const noSkill = makeZip({ "readme.md": "# 没有 SKILL.md\n" });
	const noSkillRes = await call("/api/dsh-skill-rail/upload", {
		sessionId: "session-upload", source: "user-dsh", name: "没技能", id: "nope", data: noSkill.toString("base64"),
	});
	equal(noSkillRes.status, 400, "没有 SKILL.md → 400");
	ok(String(noSkillRes.payload?.error).includes("SKILL.md"), "错误里说清缺 SKILL.md");

	const badId = await call("/api/dsh-skill-rail/upload", {
		sessionId: "session-upload", source: "user-dsh", name: "中文标识", id: "中文标识", data: zip.toString("base64"),
	});
	equal(badId.status, 400, "中文标识 → 400（宿主只认 ASCII）");

	const traversalZip = makeZip({ "SKILL.md": "---\nname: x\ndescription: y\n---\n", "../evil.txt": "x" });
	const traversalRes = await call("/api/dsh-skill-rail/upload", {
		sessionId: "session-upload", source: "user-dsh", name: "越界", id: "evil", data: traversalZip.toString("base64"),
	});
	equal(traversalRes.status, 400, "包内有 ../ 条目 → 400");
	ok(!existsSync(join(uploadHome, "evil.txt")), "越界文件没有写出去");

	const projectRes = await call("/api/dsh-skill-rail/upload", {
		sessionId: "session-upload", source: "project-dsh", name: "项目技能", id: "proj-demo", data: zip.toString("base64"),
	});
	equal(projectRes.status, 200, "可以装进项目技能根");
	ok(existsSync(join(projectRoot, ".dsh", "skills", "proj-demo", "SKILL.md")), "项目根下确实落了文件");

	equal((await call("/api/dsh-skill-rail/upload", { data: zip.toString("base64") }, { origin: "https://evil.example" })).status, 403, "跨源上传被拒");
	equal((await call("/api/dsh-skill-rail/upload", undefined, { method: "GET" })).status, 405, "GET 上传被拒（405）");
	equal((await call("/api/dsh-skill-rail/upload", { sessionId: "session-upload" })).status, 400, "缺 data → 400");
} finally {
	process.env.DSH_HOME = originalUploadHome;
	await rm(uploadHome, { recursive: true, force: true });
}

/* ───────────────────────── 7. 打开文件夹（dry-run，不真的弹窗） ───────────────────────── */

console.log("\n[7] 打开文件夹：reveal 路由 + 围栏");

const revealHome = await mkdtemp(join(tmpdir(), "dsh-skill-rail-reveal-"));
const originalRevealHome = process.env.DSH_HOME;
const originalDryOpen = process.env.DSH_SKILL_RAIL_DRY_OPEN;
try {
	const skillDir = join(revealHome, "skills", "reveal-demo");
	await mkdir(skillDir, { recursive: true });
	await writeFile(join(skillDir, "SKILL.md"), "---\nname: reveal-demo\ndescription: 打开文件夹测试\n---\n# demo\n", "utf8");
	process.env.DSH_HOME = revealHome;
	process.env.DSH_SKILL_RAIL_DRY_OPEN = "1";
	sessionsById.set("session-reveal", { header: { cwd: join(revealHome, "project") } });

	const shown = await call("/api/dsh-skill-rail/reveal", { sessionId: "session-reveal", source: "user-dsh", name: "reveal-demo" });
	equal(shown.status, 200, "reveal 返回 200");
	ok(typeof shown.payload?.path === "string" && shown.payload.path.replace(/\\/g, "/").endsWith("skills/reveal-demo"), "reveal 带回技能目录路径");
	ok(shown.payload?.name === "reveal-demo", "reveal 带回技能名");

	// 目录名与 frontmatter name 不同时，按 name 也能定位到目录。
	const mismatchDir = join(revealHome, "skills", "dir-mismatch");
	await mkdir(mismatchDir, { recursive: true });
	await writeFile(join(mismatchDir, "SKILL.md"), "---\nname: mismatch-name\ndescription: 目录名与 name 不一致\n---\n# demo\n", "utf8");
	const mismatch = await call("/api/dsh-skill-rail/reveal", { sessionId: "session-reveal", source: "user-dsh", name: "mismatch-name" });
	equal(mismatch.status, 200, "按 frontmatter name 也能打开（目录名不同）");
	ok(String(mismatch.payload?.path).replace(/\\/g, "/").endsWith("skills/dir-mismatch"), "打开的是 frontmatter name 对应的目录");

	const missing = await call("/api/dsh-skill-rail/reveal", { sessionId: "session-reveal", source: "user-dsh", name: "no-such-skill" });
	equal(missing.status, 404, "不存在的技能 → 404");

	const traversal = await call("/api/dsh-skill-rail/reveal", { sessionId: "session-reveal", source: "user-dsh", name: "../../../Windows" });
	equal(traversal.status, 404, "路径穿越 → 404");

	equal((await call("/api/dsh-skill-rail/reveal", { name: "reveal-demo" }, { origin: "https://evil.example" })).status, 403, "跨源 reveal 被拒");
	equal((await call("/api/dsh-skill-rail/reveal", undefined, { method: "GET" })).status, 405, "GET reveal 被拒（405）");
	equal((await call("/api/dsh-skill-rail/reveal", { sessionId: "session-reveal", source: "user-dsh" })).status, 404, "缺 name → 404");

	// 分组标题上的「打开」：root:true 打开技能根目录本身
	const rootReveal = await call("/api/dsh-skill-rail/reveal", { sessionId: "session-reveal", source: "user-dsh", root: true });
	equal(rootReveal.status, 200, "root:true 打开技能根目录");
	ok(String(rootReveal.payload?.path).replace(/\\/g, "/").endsWith("skills"), "root:true 返回的是根目录");
	const missingRoot = await call("/api/dsh-skill-rail/reveal", { sessionId: "session-reveal", source: "project-dsh", root: true });
	equal(missingRoot.status, 404, "根目录不存在 → 404");
	equal((await call("/api/dsh-skill-rail/reveal", { sessionId: "session-reveal", source: "nope", root: true })).status, 404, "未知来源的根 → 404");
} finally {
	process.env.DSH_HOME = originalRevealHome;
	if (originalDryOpen === undefined) delete process.env.DSH_SKILL_RAIL_DRY_OPEN;
	else process.env.DSH_SKILL_RAIL_DRY_OPEN = originalDryOpen;
	await rm(revealHome, { recursive: true, force: true });
}

/* ───────────────────────── 汇总 ───────────────────────── */

console.log(`\n${failures === 0 ? "全部通过" : "存在失败"}：${checks - failures}/${checks} 项检查通过`);
process.exit(failures === 0 ? 0 : 1);
