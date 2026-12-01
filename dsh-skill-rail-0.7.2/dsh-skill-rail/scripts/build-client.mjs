/**
 * 把 lib/client-body.js 包成浏览器侧模块加载器 bundle（lib/client.js）。
 *
 * bundle 故意写成朴素的 CJS：`window.__ModuleLoader__.load` 注册工厂，工厂只在
 * 插件第一次被实例化时执行。唯一的外部依赖是 `react`，由平台的 seed 表提供，
 * 不需要在 package.json 里声明 external。
 *
 * 用法：node scripts/build-client.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const body = readFileSync(join(root, "lib", "client-body.js"), "utf8");

const bundle = `window.__ModuleLoader__.load({
	id: "dsh-skill-rail",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

${indent(body, 2)}
		return module.exports;
	},
});
`;

function indent(text, levels) {
	const pad = "\t".repeat(levels);
	return text
		.split("\n")
		.map((line) => (line.trim() === "" ? "" : `${pad}${line}`))
		.join("\n");
}

writeFileSync(join(root, "lib", "client.js"), bundle);
console.log(`lib/client.js written (${bundle.length} bytes)`);
