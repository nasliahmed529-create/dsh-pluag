# dsh-skill-rail ·「技能中心」

DSH Web GUI 左侧栏入口 + 中央主面板：把所有技能摊成**卡片矩阵**，每张卡片右上角一个
**胶囊开关**，点一下就把该技能启用/停用（写回 `SKILL.md` 的 `disable-model-invocation`）；
胶囊左侧一个**「⋮」三点按钮**，点开后只有一项「卸载技能」，再点一次确认即把整个技能目录
移进回收目录（可还原）。
面板工具栏最左侧「**⬆ 上传技能**」直接选一个 `.zip` 装进来，技能名可以写中文。
点卡片本体看详情：`SKILL.md` 预览、附带文件、以及一键按 `/技能名` 手势投用到会话。

## 它解决什么

- 技能散在四个目录里，名字还长（`patent-26-3-response-20260819`），不打开文件夹根本想不起来有什么、哪个被停用了。
- 想用某个技能，得先记住名字、再在输入框里敲 `/名字`；这里点一下就发出去。
- 想临时关掉某个技能，不必去改 frontmatter、也不必翻设置页——卡片右上角开关直接切。
- `@lovenndme/dsh-skill-panel` 在**设置页**做完整管理（编辑正文、新建、导入、删除）；本插件在**左侧栏**
  做「一眼扫完 + 开关 + 投用」，两者并存，职责不重叠。

## 界面

```
┌ 技能中心 ────────────────────────────── 16 / 16 ┐
│ [⬆ 上传技能] [搜索名称/描述] [全部|全局|项目] [↻] │
├──────────────────────────────────────────────────┤
│ ~/.dsh/skills · C:\Users\…\.dsh\skills   9   [打开] │  ← 随卡片一起滚
│ ┌──────────┐ ┌──────────┐ ┌──────────┐          │
│ │ 专利26.3 ⋮⬤│ │ 权利要求 ⋮⬤│ │ 审查报告 ⋮⬤│          │
│ └──────────┘ └──────────┘ └──────────┘          │
│ ~/.agents/skills · C:\Users\…\.agents\skills 7 [打开]│
│ ┌──────────┐ ┌──────────┐ …                     │
│ │ 同名副本 ⋮⬤│ │ …        │                       │
│ └──────────┘ └──────────┘                       │
│ 项目 .dsh/skills                                 │
│   （这个目录还没有技能。）                        │
└──────────────────────────────────────────────────┘
        ↓ 点「⋮」           ↓ 点卡片
┌──────────────────┐   ┌ 技能详情  [⬤] [×] ┐
│ 📁 打开文件夹     │   │ 徽章 / 说明 / 投用 … │
│ 🗑 卸载技能       │   └─────────────────────┘
└──────────────────┘
```

**四个目录分成四组**（全局在前）：

| 顺序 | 分组 | 来源 |
| --- | --- | --- |
| 1 | 全局 `~/.dsh/skills` | `DSH_HOME/skills` |
| 2 | 全局 `~/.agents/skills` | `DSH_AGENTS_HOME/skills` |
| 3 | 项目 `.dsh/skills` | `<会话 cwd>/.dsh/skills` |
| 4 | 项目 `.agents/skills` | `<会话 cwd>/.agents/skills` |

标题行显示真实路径 + `筛选后 / 总数`，与卡片一起滚动（不吸顶，不会浮在卡片上）；目录不存在或为空时**保留占位行**，
不会让某一组凭空消失。组标题右侧的「打开」直接定位到该目录。

卡片是"浮起的面"：字形方块（首字母，项目技能蓝色调）+ 绿色/灰色**状态点** + 名称（最多 2 行）
+ 一行 meta（范围 · 更新时间 · 置顶/已停用/覆盖 N）+ 描述（2 行截断）。右上角是 38×21 的胶囊开关，
胶囊**左侧紧挨**「⋮」三点按钮（22×21，透明底，悬停才出底色）。

### 同名技能

`~/.dsh` 与 `~/.agents` 里存在同名技能时，**两份都会显示**：

- 生效的那份（rank 小，项目 > 全局）带「覆盖 N」；
- 被覆盖的副本用**虚线边框 + 降低透明度**，标「被覆盖」，胶囊开关置灰不可点，
  详情里也会说明「宿主实际加载的是另一份」；
- 卸载/打开文件夹对副本仍然有效（删的是这一份文件）。

## 上传技能

工具栏最左侧「⬆ 上传技能」打开弹层：

```
┌ 上传技能 ────────────────────────────── [×] ┐
│ 把技能目录打成 .zip 传上来                    │
│ ┌ 点击选择 .zip，或把文件拖到这里 ─────────┐ │
│ │ 单个压缩包最大 32 MB                     │ │
│ └──────────────────────────────────────────┘ │
│ 技能名称（中文，卡片上显示）  [停电事件边界判定] │
│ 技能标识（目录名与 /调用）    [outage-boundary] │
│    调用手势：/outage-boundary                  │
│ 安装到                       [全局 ~/.dsh/skills ▾] │
│ ☐ 覆盖同名技能                                │
│                          [上传并安装] [取消]  │
└──────────────────────────────────────────────┘
```

- 压缩包：必须是 `.zip`（不超过 32 MB），里面**要有 `SKILL.md`**——放根上，或整体套在唯一一层
  子目录里（`my-skill/SKILL.md`，Windows 右键「压缩为 ZIP」就是这个形状，会自动剥壳）。
- 中文文件名（GBK 编码）也能读：文件名先按 UTF-8 解，解不动再用 `TextDecoder("gbk")`。
- 装好后列表自动刷新，卡片标题就是中文名；`/调用` 手势用标识。
- 覆盖：目标标识已存在且没勾「覆盖同名技能」→ 409，页面提示；勾了就整个目录先删后写。
- 安全：绝对路径、`../`、根外路径的条目让整包失败（400），不会写出半截；解压先落临时目录
  （`.` 开头，扫描不到），再整体 `rename` 就位。

## 结构

| 文件 | 作用 |
| --- | --- |
| `lib/index.js` | 宿主半边：list / read / **toggle** / **uninstall** / **upload** 五条路由 + 同源围栏 + 备份与原子写 |
| `lib/skills.js` | 四根目录扫描、frontmatter 解析与写开关、卸载落点、压缩包安装（纯函数，可单测） |
| `lib/zip.js` | 极简 ZIP 读取：stored / deflate、UTF-8 与 GBK 文件名、目录项、越界路径拒绝（只依赖 `node:zlib`） |
| `lib/client-body.js` | 浏览器半边：左栏图标、卡片矩阵、胶囊开关、三点菜单、上传弹层、详情弹层（React，无 JSX） |
| `lib/client.js` | 由 `scripts/build-client.mjs` 生成的加载器 bundle，**勿手改** |
| `scripts/build-client.mjs` | `node scripts/build-client.mjs` |
| `scripts/smoke.mjs` | 离线验收：126 项检查，不需要浏览器 |
| `scripts/install.mjs` | 安装 / 卸载（复制 + junction + profile 两处配置） |
| `scripts/install.test.mjs` | 在临时 profile 上真跑安装/卸载：23 项检查 |

## 两个槽位（为什么点图标就能进面板）

```
sidebar.panellist  { id: "skill-rail", order: 30, label: "技能中心" }  → 图标组件 props { size, active }
main               { key: "skill-rail", inject }                      → 主面板
```

id 与 key 同名是宿主的约定：点图标时宿主自己切面板，插件不用调 `layout.selectPanel`。
和 `chat-in-dsh`（20）、`dsh-client-ui-priority-review`（20）并列，30 落在它们后面。

## 宿主路由

只接受 `POST`，只放行同源已认证请求（`connection.requestRejection`，退化时校验
`Origin` 必须是本服务器 origin）：

- `POST /api/dsh-skill-rail/list` — `{ sessionId? }` → `{ roots, skills, diagnostics, projectRoot }`
  `sessionId` 只用来定位「项目」技能根（会话的 `header.cwd`）；拿不到就只列全局技能。
- `POST /api/dsh-skill-rail/read` — `{ sessionId?, source, name }` → `{ skill, text }`
- `POST /api/dsh-skill-rail/toggle` — `{ sessionId?, source, name, enabled, expectedMtimeMs? }`
  → 把 `disable-model-invocation` 写成 `false`/`true`，返回新状态与备份路径。

- `POST /api/dsh-skill-rail/uninstall` — `{ sessionId?, source, name }`
  → 把整个技能目录移到 `<DSH_HOME>/skill-rail-trash/<时间戳>-<技能名>/`，返回落点 `trashed`。
  不做真删除（点错了原样移回即可）；技能根目录本身、根外路径一律拒绝，`name` 穿越搬不走别的东西。
  同盘 `rename`（原子、即时），跨盘退化为「复制 → 删除」。

- `POST /api/dsh-skill-rail/upload` — `{ sessionId?, source?, name?, id?, fileName?, overwrite?, data }`
  （`data` 是 zip 的 base64）→ 解到 `<技能根>/<标识>/`，返回 `{ id, displayName, dir, files }`。
  包内必须有 `SKILL.md`（可在根上，或套在唯一一层子目录里）；有 frontmatter 时只补 `name`、
  `display-name`、缺省的 `description`。同名且未勾选覆盖 → 409；坏包、越界条目、无 SKILL.md → 400。

- `POST /api/dsh-skill-rail/reveal` — `{ sessionId?, source, name }` 或 `{ sessionId?, source, root: true }`
  → 前一种打开某个技能目录，后一种打开技能根目录本身（分组标题上的「打开」）。
  Windows `explorer.exe` / macOS `open` / Linux `xdg-open`，detached 启动。
  **先写响应、下一拍再 spawn**，点击不等进程创建；路径解析只做「目录 + SKILL.md 存在」的轻量判断。
  `DSH_SKILL_RAIL_DRY_OPEN=1` 时只返回路径、不弹窗（离线测试用）。

### 卡片上的「⋮」菜单

卡片右上角、胶囊开关左侧的 `⋮`：**打开文件夹**（在资源管理器里定位该技能目录）、
**卸载技能**（点两次确认，整目录移进 `<DSH_HOME>/skill-rail-trash/`，可原样移回）。
详情弹层里也有「打开文件夹」。`Esc` 或点空白处收起菜单。

打开文件夹的反馈是底部浮层 toast（2.2 秒自动消失，不挤动列表、不改变滚动位置），连点会被去重。

### 中文技能名怎么落地

DSH 宿主的技能目录**只认 ASCII 名**（实测给中文 `name` 会被判 `invalid skill name`，技能根本不加载），
所以本插件把名字拆成两半：

| 字段 | 位置 | 例子 | 用途 |
| --- | --- | --- | --- |
| 技能标识 `name` | 目录名 + frontmatter `name` | `outage-boundary` | `/调用` 手势、同名去重、`scope` 路由 |
| 显示名 `display-name` | frontmatter 自定义键 | `停电事件边界判定` | 卡片标题、详情标题、搜索 |

上传时「技能名称」可填中文（只作显示），「技能标识」留空则由压缩包文件名推 ASCII，推不出就用
`skill-YYYYMMDD-HHMM`。已存在的老技能没有 `display-name` 时，卡片照旧显示标识本身。

技能名只允许落在对应根目录的子目录里（拒绝 `/`、`\`、`..`），写、删、解压的路径因此锁死在技能目录内。

### 开关的写盘规则

1. **先备份**：把当前 `SKILL.md` 原样复制到 `<DSH_HOME>/skill-backups/dsh-skill-rail/<时间戳>-<技能名>.md`
   （只保留最近 40 份）。
2. **再原子替换**：同目录临时文件 + `rename`，写到一半断电不会把技能写坏。
3. **乐观锁**：请求带上读到的 `mtimeMs`；文件在面板打开后被人改过 → `409`，页面提示刷新，不覆盖别人。
4. **只改一行**：替换或新增 `disable-model-invocation: <true|false>`，其余字节（含 CRLF/正文）原样保留。
   开启时写显式的 `false` 而不是删行，便于回溯。
5. 没有 frontmatter 的技能拒绝写开关并说明原因，不会替你猜结构。

## 移植到其他电脑

打包成 zip 拷过去即可，对方电脑不需要这台机器上的任何路径：

```powershell
# 在本机（插件目录的上一级）
#   dist/dsh-skill-rail-<版本>.zip
# 对方电脑解压后：
node scripts/install.mjs            # 自动找 profile（--profile 可指定）
# 重启 DSH
```

没有 Node 也能装（复制目录 + 建链接 + 改两行配置），步骤见随包的
[移植说明.md](移植说明.md)。卸载：`node scripts/install.mjs --uninstall`。

## 安装

```powershell
# 在插件目录里
node scripts/build-client.mjs      # 改了 client-body.js 之后要重跑
node scripts/smoke.mjs             # 离线自检（149 项）
node scripts/install.test.mjs      # 安装器自检（临时 profile，25 项）
node scripts/install.mjs           # 装进 $DSH_PROFILE_DIR（默认 desktop profile）
node scripts/install.mjs --reload  # 只改了宿主文件时：让加载器重载插件树
# 刷新 DSH 页面（Ctrl+R）
```

**迭代节奏**：只改 `lib/client-body.js`（界面）→ 构建 + 刷新页面即可；改了 `lib/index.js` / `lib/skills.js`
（宿主）→ 构建 + `node scripts/install.mjs --reload`（改写 `cordis.patch.yml` 会触发插件树重载，不必重启应用）+ 刷新页面。

安装脚本写三处，各自带 `.bak-时间戳` 备份：

1. `<profile>/local-plugins/dsh-skill-rail`（文件同步）
2. `<profile>/node_modules/dsh-skill-rail`（junction，让 `import 'dsh-skill-rail'` 能解析）
3. `<profile>/package.json` 的 `link:` 依赖 + `<profile>/cordis.patch.yml` 的 roster 行

卸载：`node scripts/install.mjs --uninstall`。

## 故障排查

| 现象 | 处理 |
| --- | --- |
| 左栏没有「技能中心」 | 页面刷新；仍没有则完全退出 DSH 再开（新 roster 行需要重新加载插件树） |
| 面板报「读不到技能清单 / HTTP 403」 | 路由没挂上或不是从 DSH 页面调用；确认 profile 的 `cordis.patch.yml` 有 `skill-rail` 行 |
| 开关点了没反应 / 报 404 | 宿主还是旧实例：`node scripts/install.mjs --reload` 后刷新页面 |
| 开关报 409 | 文件被别处改过：点「↻ 刷新」再切；或查看是否有进程正在写该技能 |
| 开关报「缺少 frontmatter」 | 该技能 `SKILL.md` 没有 `---` 头，先去设置页或手工补 frontmatter |
| 点「⋮」没有菜单 / 菜单里没有「卸载技能」 | 浏览器还在用旧 bundle：`node scripts/build-client.mjs` 后刷新页面 |
| 卸载报 404 | 宿主还是旧实例：`node scripts/install.mjs --reload` 后刷新页面 |
| 卸载报「拒绝移动技能根目录之外的路径」 | 技能目录不在该来源的根下（多为技能被手工挪过）；改用设置页的 skill-panel 处理 |
| 卸载后想找回 | 去 `<DSH_HOME>/skill-rail-trash/<时间戳>-<技能名>` 把整个目录移回原来的技能根 |
| 点「⬆ 上传技能」没反应 / 报 404 | 宿主还是旧实例：`node scripts/install.mjs --reload` 后刷新页面；界面没变则 `node scripts/build-client.mjs` |
| 上传报「压缩包里没有 SKILL.md」 | 包内没有 `SKILL.md`，或套了两层以上目录；把一个技能目录（直接含 `SKILL.md`）重新压一次 |
| 上传报「暂不支持 ZIP64」 | 用普通 zip 重新打包（Windows 资源管理器右键「压缩为 ZIP」即可） |
| 上传报 409 | 该标识已存在；换个标识，或勾选「覆盖同名技能」 |
| 上传后中文名不见了 | 看 `SKILL.md` 的 `display-name` 是否被清掉；标识别改成中文——宿主不收中文 `name` |
| 项目技能为 0 | 主面板打开时没有绑定会话，或该项目目录下没有 `.dsh/skills`；先点开一个会话再看 |
| 技能数量比文件夹少 | 同名技能被项目版覆盖；卡片上标「覆盖 N」 |
| 发送失败 | 技能设了 `user-invocable: false`；或会话服务不可用（先新建会话） |

## 边界

- 开关只写 `disable-model-invocation` 一个键，不编辑正文、不新建。
- 上传只认 `.zip`（≤ 32 MB，≤ 2000 个条目，解压后 ≤ 64 MB），包内必须有 `SKILL.md`；
  解压只写 `<技能根>/<标识>/` 之内，绝对路径与 `../` 让整包失败。
- 卸载（卡片上的「⋮」→「卸载技能」→ 再点一次确认）只搬目录：整个技能目录进
  `<DSH_HOME>/skill-rail-trash/<时间戳>-<技能名>`，编辑正文与新建仍留给设置页的 skill-panel。
  搬过去的技能不在四个技能根之下，所以不会再被扫到；要恢复就把它移回原根目录。
- 备份在 `<DSH_HOME>/skill-backups/dsh-skill-rail/`，可随时取回；开关本身可逆。
- 投用只发送 `/技能名` 文本（宿主按手势注入），不会绕过宿主去改会话上下文。
- 扫描深度 2 层、单目录最多 200 个条目、`SKILL.md` 上限 2 MB；超限会在「扫描提示」里说明。
- 开关改完宿主会热重载技能，下一轮对话即生效；上传/卸载后刷新列表（或点「↻ 刷新」）即反映到矩阵。
