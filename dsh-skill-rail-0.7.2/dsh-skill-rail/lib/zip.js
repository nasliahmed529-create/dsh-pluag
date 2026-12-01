/**
 * 极简 ZIP 读取器（只依赖 node:zlib，不引第三方包）。
 *
 * 支持：stored(0) / deflate(8)、UTF-8 文件名（通用标志位 11）与 GBK 回退
 * （Windows「压缩为 ZIP」对中文文件名常用本地代码页）、目录项、`__MACOSX/` 之类噪声过滤。
 * 不支持：ZIP64、加密、分卷（遇到就报错，不猜）。
 *
 * 路径在解析阶段就规范化：反斜杠转正斜杠、去掉 `./`、拒绝绝对路径与 `..`，
 * 越界条目直接让整包失败——技能目录是往里写的，宁可拒收也不留下半截。
 */
import { inflateRawSync } from "node:zlib";

const SIG_END = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

const MAX_ENTRIES = 2000;
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;

const NOISE = /(^|\/)(__macosx|\.ds_store|thumbs\.db)(\/|$)/i;

function u16(buffer, at) {
	return buffer.readUInt16LE(at);
}

function u32(buffer, at) {
	return buffer.readUInt32LE(at);
}

/** 从尾部往前找目录结尾记录（注释最长 65535 字节）。 */
function findEnd(buffer) {
	const lowest = Math.max(0, buffer.length - 65557);
	for (let at = buffer.length - 22; at >= lowest; at -= 1) {
		if (u32(buffer, at) === SIG_END) return at;
	}
	return -1;
}

/** 文件名解码：UTF-8 优先，坏字节退回 GBK（Node 自带 full-icu 时可用）。 */
function decodeName(bytes, utf8Flag) {
	const tryDecode = (encoding) => {
		try {
			return new TextDecoder(encoding, { fatal: true }).decode(bytes);
		} catch {
			return undefined;
		}
	};
	if (utf8Flag) return tryDecode("utf-8") ?? bytes.toString("utf8");
	return tryDecode("utf-8") ?? tryDecode("gbk") ?? bytes.toString("latin1");
}

/** 规范化条目路径；绝对路径与 `..` 一律拒绝。 */
function normalizePath(raw) {
	const path = String(raw).replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
	if (path === "") return "";
	if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) throw new Error(`压缩包里有绝对路径：${path}`);
	const parts = path.split("/").filter((part) => part !== "" && part !== ".");
	if (parts.some((part) => part === "..")) throw new Error(`压缩包里有越界路径：${path}`);
	return parts.join("/");
}

/**
 * 读一个 zip 的全部条目。
 * @param {Buffer} buffer
 * @returns {{path: string, dir: boolean, bytes: Buffer|null}[]}
 */
export function readZip(buffer) {
	if (!Buffer.isBuffer(buffer) || buffer.length < 22) throw new Error("不是有效的 ZIP 文件");
	const end = findEnd(buffer);
	if (end < 0) throw new Error("找不到 ZIP 目录结尾（文件可能不是 zip 或被截断）");

	const count = u16(buffer, end + 10);
	const centralOffset = u32(buffer, end + 16);
	if (count === 0) throw new Error("ZIP 里没有文件");
	if (count > MAX_ENTRIES) throw new Error(`ZIP 条目过多（${count} 个，上限 ${MAX_ENTRIES}）`);
	if (centralOffset >= buffer.length) throw new Error("ZIP 目录偏移越界");

	const entries = [];
	let total = 0;
	let at = centralOffset;

	for (let index = 0; index < count; index += 1) {
		if (at + 46 > buffer.length || u32(buffer, at) !== SIG_CENTRAL) throw new Error("ZIP 目录项损坏");

		const flags = u16(buffer, at + 8);
		const method = u16(buffer, at + 10);
		const compressedSize = u32(buffer, at + 20);
		const rawSize = u32(buffer, at + 24);
		const nameLength = u16(buffer, at + 28);
		const extraLength = u16(buffer, at + 30);
		const commentLength = u16(buffer, at + 32);
		const externalAttributes = u16(buffer, at + 38);
		const localOffset = u32(buffer, at + 42);
		const rawName = decodeName(buffer.subarray(at + 46, at + 46 + nameLength), (flags & 0x800) !== 0);
		at += 46 + nameLength + extraLength + commentLength;

		if (compressedSize === 0xffffffff || rawSize === 0xffffffff || localOffset === 0xffffffff) {
			throw new Error("暂不支持 ZIP64 压缩包，请用普通 zip 重新打包");
		}
		const path = normalizePath(rawName);
		if (path === "" || NOISE.test(path)) continue;

		// 目录项：名字以 / 或 \ 结尾，或解压后大小为 0 且外部属性里带目录位。
		const directory = /[\\/]$/.test(rawName) || (rawSize === 0 && (externalAttributes & 0x10) !== 0);
		if (directory) {
			entries.push({ path, dir: true, bytes: null });
			continue;
		}

		if (localOffset + 30 > buffer.length || u32(buffer, localOffset) !== SIG_LOCAL) throw new Error(`ZIP 本地头损坏：${path}`);
		const localNameLength = u16(buffer, localOffset + 26);
		const localExtraLength = u16(buffer, localOffset + 28);
		const start = localOffset + 30 + localNameLength + localExtraLength;
		if (start + compressedSize > buffer.length) throw new Error(`ZIP 数据越界：${path}`);
		if (rawSize > MAX_FILE_BYTES) throw new Error(`压缩包内单个文件超过上限：${path}`);
		total += rawSize;
		if (total > MAX_TOTAL_BYTES) throw new Error("解压后总大小超过上限");

		const payload = buffer.subarray(start, start + compressedSize);
		let bytes;
		if (method === 0) bytes = Buffer.from(payload);
		else if (method === 8) bytes = inflateRawSync(payload, { maxOutputLength: Math.max(rawSize, 1) });
		else throw new Error(`不支持的压缩方式（${method}）：${path}`);

		entries.push({ path, dir: false, bytes });
	}

	if (entries.length === 0) throw new Error("ZIP 里没有可用文件");
	return entries;
}

/**
 * 如果所有条目都套在同一个顶层目录里（`my-skill/SKILL.md` 这种），把这层剥掉。
 * SKILL.md 已经在根上的包原样返回；目录项（`pkg/`）不参与「根上是否有同名文件」的判断。
 */
export function stripWrapper(entries) {
	if (entries.length === 0) return entries;
	if (entries.some((entry) => entry.dir !== true && /^skill\.md$/i.test(entry.path))) return entries;
	const tops = new Set(entries.map((entry) => entry.path.split("/")[0]));
	if (tops.size !== 1) return entries;
	const [top] = [...tops];
	if (entries.some((entry) => entry.dir !== true && entry.path === top)) return entries;
	return entries
		.map((entry) => ({ ...entry, path: entry.path.slice(top.length + 1) }))
		.filter((entry) => entry.path !== "");
}
