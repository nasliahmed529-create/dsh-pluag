window.__ModuleLoader__.load({
	id: "dsh-skill-rail",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		/**
		 * 「技能中心」的浏览器半边：左侧栏图标 + 中央主面板（矩阵卡片）。
		 *
		 * 两个槽位必须成对注册，`main` 的 key 与 `sidebar.panellist` 的 id 相同，
		 * 点图标时宿主自己切面板（见 chat-in-dsh / dsh-client-ui-priority-review）：
		 *
		 *   sidebar.panellist  { id: "skill-rail", order: 30, label }  → 图标（props: { size, active }）
		 *   main               { key: "skill-rail", inject }           → 主面板
		 *
		 * 主视图是卡片矩阵，每张卡片右上角的胶囊开关写 frontmatter 的
		 * `disable-model-invocation`（开 = 模型可自动调用，关 = 停用）。
		 * 点卡片本体弹出详情：SKILL.md 预览、附带文件、投用到会话。
		 *
		 * 数据全部来自本插件的宿主路由（lib/index.js），浏览器不直接碰磁盘；
		 * 投用走官方同一条路：`sessions.using(id).session.prompt([{type:"text",text:"/技能名"}])`。
		 *
		 * 这个文件由 scripts/build-client.mjs 包进 `window.__ModuleLoader__.load`，
		 * 只允许 `require("react")`，不要引入其它依赖。
		 */
		const react = require("react");
		const h = react.createElement;

		const PANEL_ID = "skill-rail";
		const PANEL_ORDER = 30;
		const PANEL_LABEL = "技能中心";
		const ROUTE_LIST = "/api/dsh-skill-rail/list";
		const ROUTE_READ = "/api/dsh-skill-rail/read";
		const ROUTE_TOGGLE = "/api/dsh-skill-rail/toggle";
		const ROUTE_UNINSTALL = "/api/dsh-skill-rail/uninstall";
		const ROUTE_UPLOAD = "/api/dsh-skill-rail/upload";
		const ROUTE_REVEAL = "/api/dsh-skill-rail/reveal";
		/** 技能标识的宽松预检，真正的裁定在宿主（installSkillArchive）。 */
		const SKILL_ID_HINT = /^[a-z0-9][a-z0-9._-]{0,62}$/;

		/* ───────────────────────── 设计令牌 ───────────────────────── */

		const T = {
			border: "var(--dsw-alias-border-l1, rgba(128,128,128,0.22))",
			borderStrong: "var(--dsw-alias-border-l2, rgba(128,128,128,0.42))",
			layer1: "var(--dsw-alias-bg-layer-1, transparent)",
			layer2: "var(--dsw-alias-bg-layer-2, rgba(128,128,128,0.09))",
			overlay: "var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1, #ffffff))",
			label: "var(--dsw-alias-label-primary, inherit)",
			sub: "var(--dsw-alias-label-secondary, rgba(128,128,128,0.88))",
			accent: "var(--dsw-alias-brand-primary, #4b7bec)",
			error: "var(--dsw-alias-state-error-primary, #d05050)",
			ok: "var(--dsw-alias-state-success-primary, #3f9a52)",
			warn: "var(--dsw-alias-state-warn-primary, #c08a2e)",
			mono: 'ui-monospace, "Cascadia Mono", Consolas, "SF Mono", monospace',
		};

		/* ───────────────────────── 样式 ───────────────────────── */

		const S = {
			root: { position: "relative", height: "100%", minHeight: 0, display: "flex", flexDirection: "column", fontSize: 13, color: T.label, background: "transparent" },

			head: { flex: "none", padding: "14px 20px 9px", borderBottom: `0.5px solid ${T.border}` },
			headTop: { display: "flex", alignItems: "center", gap: 9, margin: 0, flexWrap: "wrap" },
			title: { fontSize: 16, fontWeight: 600, margin: 0, lineHeight: 1.3 },
			count: { fontSize: 11.5, padding: "1px 7px", borderRadius: 999, border: `0.5px solid ${T.borderStrong}`, color: T.sub },
			headSub: { margin: "5px 0 0", fontSize: 11.5, color: T.sub, lineHeight: 1.55 },

			toolbar: { flex: "none", display: "flex", gap: 6, alignItems: "center", padding: "9px 18px 10px", borderBottom: `0.5px solid ${T.border}`, flexWrap: "wrap" },
			search: {
				flex: 1, minWidth: 190, boxSizing: "border-box", padding: "5px 10px", fontSize: 12.5, fontFamily: "inherit",
				color: "inherit", background: "transparent", border: `0.5px solid ${T.borderStrong}`, borderRadius: 8, outline: "none",
			},
			segment: { display: "inline-flex", border: `0.5px solid ${T.borderStrong}`, borderRadius: 8, overflow: "hidden" },
			segmentButton: { border: 0, background: "transparent", color: T.sub, padding: "4px 9px", fontSize: 11.5, cursor: "pointer", fontFamily: "inherit" },
			segmentButtonOn: { border: 0, background: T.layer2, color: T.label, padding: "4px 9px", fontSize: 11.5, cursor: "pointer", fontFamily: "inherit", fontWeight: 600 },
			button: {
				border: `0.5px solid ${T.borderStrong}`, background: "transparent", color: "inherit", borderRadius: 8,
				padding: "4px 10px", fontSize: 12, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
			},
			buttonPrimary: {
				border: "0.5px solid transparent", background: T.accent, color: "#fff", borderRadius: 8,
				padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
			},
			buttonDisabled: {
				border: `0.5px solid ${T.border}`, background: "transparent", color: T.sub, borderRadius: 8,
				padding: "5px 12px", fontSize: 12, cursor: "not-allowed", fontFamily: "inherit", opacity: 0.65,
			},

			scroll: { flex: 1, minHeight: 0, overflow: "auto", padding: "16px 20px 48px" },
			grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(258px, 1fr))", gap: 14, alignItems: "stretch" },

			badge: { fontSize: 10.5, lineHeight: 1.5, padding: "0 5px", borderRadius: 5, border: "0.5px solid currentColor", whiteSpace: "nowrap" },

			overlay: {
				position: "absolute", inset: 0, zIndex: 20, display: "flex", alignItems: "center", justifyContent: "center",
				padding: 22, background: "rgba(0,0,0,0.34)",
			},
			dialog: {
				width: "min(880px, 100%)", maxHeight: "90%", overflow: "auto", boxSizing: "border-box",
				background: T.overlay, border: `0.5px solid ${T.borderStrong}`, borderRadius: 14,
				padding: "14px 20px 22px", color: T.label, boxShadow: "0 20px 52px rgba(0,0,0,0.32)",
			},
			dialogHead: { display: "flex", alignItems: "flex-start", gap: 10, position: "sticky", top: 0, background: T.overlay, paddingTop: 2, paddingBottom: 8, zIndex: 2, flexWrap: "wrap" },
			dialogTitle: { fontSize: 15.5, fontWeight: 600, margin: 0, lineHeight: 1.4, wordBreak: "break-word" },
			dialogName: { fontFamily: T.mono, fontSize: 11.5, color: T.sub, wordBreak: "break-all" },
			close: {
				marginLeft: "auto", flex: "none", width: 28, height: 28, lineHeight: "26px", textAlign: "center",
				borderRadius: 8, border: `0.5px solid ${T.border}`, background: "transparent", color: T.sub,
				cursor: "pointer", fontSize: 16, fontFamily: "inherit", padding: 0,
			},

			description: { fontSize: 12.5, lineHeight: 1.7, color: T.label, margin: "8px 0 0", whiteSpace: "pre-wrap", wordBreak: "break-word" },
			whenToUse: { fontSize: 12, lineHeight: 1.7, color: T.sub, margin: "6px 0 0", whiteSpace: "pre-wrap", wordBreak: "break-word" },
			dialogBadges: { display: "flex", gap: 5, flexWrap: "wrap", marginTop: 8 },
			actions: { display: "flex", gap: 6, flexWrap: "wrap", margin: "12px 0 2px" },

			sendBox: { border: `0.5px solid ${T.border}`, borderRadius: 10, padding: "10px 12px", margin: "14px 0 0", background: T.layer1 },
			sendLine: { display: "flex", alignItems: "center", gap: 8, fontSize: 11.5, color: T.sub, flexWrap: "wrap" },
			select: {
				fontFamily: "inherit", fontSize: 11.5, color: "inherit", background: "transparent",
				border: `0.5px solid ${T.borderStrong}`, borderRadius: 6, padding: "2px 4px", maxWidth: 240,
			},
			textarea: {
				width: "100%", boxSizing: "border-box", minHeight: 52, marginTop: 8, resize: "vertical", padding: "6px 8px",
				fontFamily: "inherit", fontSize: 12.5, lineHeight: 1.6, color: "inherit", background: "transparent",
				border: `0.5px solid ${T.border}`, borderRadius: 8, outline: "none",
			},

			meta: { display: "grid", gridTemplateColumns: "78px minmax(0, 1fr)", rowGap: 6, columnGap: 10, fontSize: 12, marginTop: 12 },
			metaLabel: { color: T.sub },
			metaValue: { minWidth: 0, wordBreak: "break-word" },
			code: { fontFamily: T.mono, fontSize: 11.5, padding: "1px 5px", borderRadius: 4, background: T.layer2, wordBreak: "break-all" },

			section: { marginTop: 18, borderTop: `0.5px solid ${T.border}`, paddingTop: 12 },
			sectionTitle: { fontSize: 11.5, fontWeight: 600, color: T.sub, letterSpacing: "0.04em", margin: "0 0 8px" },

			files: { display: "flex", flexDirection: "column", gap: 2 },
			fileRow: { display: "flex", gap: 10, alignItems: "baseline", fontSize: 11.5, fontFamily: T.mono },
			fileName: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
			fileSize: { flex: "none", color: T.sub, fontSize: 10.5 },

			doc: { fontSize: 12.8, lineHeight: 1.75, color: T.label },
			docHeading: { fontWeight: 600, margin: "16px 0 6px", lineHeight: 1.45 },
			docParagraph: { margin: "0 0 10px", whiteSpace: "pre-wrap", wordBreak: "break-word" },
			docCode: { margin: "0 0 12px", padding: "8px 10px", borderRadius: 8, background: T.layer2, border: `0.5px solid ${T.border}`, overflow: "auto", fontFamily: T.mono, fontSize: 11.8, lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "break-word" },
			docQuote: { margin: "0 0 10px", paddingLeft: 10, borderLeft: `2px solid ${T.accent}`, color: T.sub, whiteSpace: "pre-wrap" },
			docList: { margin: "0 0 10px", paddingLeft: 18 },
			docHr: { height: 0, borderTop: `0.5px solid ${T.border}`, margin: "14px 0" },
			docFade: { position: "relative" },

			tip: { margin: "10px 0 0", padding: "8px 10px", borderRadius: 8, fontSize: 11.5, lineHeight: 1.6, border: `0.5px dashed ${T.borderStrong}`, color: T.sub },
			errBox: { margin: "10px 0 0", padding: "9px 12px", borderRadius: 9, fontSize: 12, lineHeight: 1.6, border: `0.5px solid ${T.error}`, background: "rgba(208,80,80,0.08)", color: T.label, wordBreak: "break-word" },
			okBox: { margin: "10px 0 0", padding: "8px 12px", borderRadius: 9, fontSize: 12, lineHeight: 1.6, border: `0.5px solid ${T.ok}`, background: "rgba(63,154,82,0.08)", color: T.label },
			warnBox: { margin: "10px 0 0", padding: "8px 12px", borderRadius: 9, fontSize: 11.5, lineHeight: 1.6, border: `0.5px solid ${T.warn}`, background: "rgba(192,138,46,0.08)", color: T.label },
			empty: { margin: "18px 0", padding: "26px 18px", borderRadius: 10, border: `0.5px dashed ${T.borderStrong}`, color: T.sub, fontSize: 12.5, lineHeight: 1.7, textAlign: "center" },
			muted: { color: T.sub },
			mono: { fontFamily: T.mono },

			foot: { flex: "none", borderTop: `0.5px solid ${T.border}`, padding: "6px 14px", fontSize: 10.8, color: T.sub, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" },
			link: { color: T.accent, background: "transparent", border: 0, padding: 0, cursor: "pointer", font: "inherit", textDecoration: "underline" },
		};

		const GLOBAL_CSS = `
		@keyframes dsr-spin { to { transform: rotate(360deg); } }
		.dsr-spin {
		  width: 11px; height: 11px; border-radius: 999px; display: inline-block;
		  border: 1.4px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.42));
		  border-top-color: var(--dsw-alias-brand-primary, #4b7bec);
		  animation: dsr-spin .9s linear infinite;
		}

		/* ── 卡片 ───────────────────────────────────────────── */
		.dsr-card {
		  position: relative; display: flex; flex-direction: column; gap: 8px;
		  min-height: 118px; padding: 12px 13px; border-radius: 13px;
		  border: 0.5px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.2));
		  background: var(--dsw-alias-bg-layer-1, #fff);
		  box-shadow: 0 1px 2px rgba(0,0,0,0.045);
		  color: inherit; cursor: pointer; outline: none;
		  transition: border-color .16s ease, transform .16s ease, box-shadow .16s ease;
		}
		.dsr-card:hover {
		  border-color: var(--dsw-alias-border-l2, rgba(128,128,128,0.45));
		  transform: translateY(-2px);
		  box-shadow: 0 9px 24px rgba(0,0,0,0.12);
		}
		.dsr-card:focus-visible {
		  border-color: var(--dsw-alias-brand-primary, #4b7bec);
		  box-shadow: 0 0 0 2px rgba(75,123,236,0.28);
		}
		.dsr-card--off { opacity: .8; background: rgba(128,128,128,0.035); box-shadow: none; }
		.dsr-card__top { display: flex; align-items: flex-start; gap: 9px; }
		.dsr-card__glyph {
		  position: relative; flex: none; width: 28px; height: 28px; border-radius: 8px;
		  display: flex; align-items: center; justify-content: center;
		  background: rgba(128,128,128,0.11);
		  border: 0.5px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.2));
		  font-size: 12.5px; font-weight: 700; letter-spacing: .02em;
		  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.9));
		}
		.dsr-card--project .dsr-card__glyph {
		  background: rgba(63,118,224,0.11);
		  border-color: rgba(63,118,224,0.22);
		  color: var(--dsw-alias-brand-primary, #4b7bec);
		}
		.dsr-card__dot {
		  position: absolute; right: -2px; bottom: -2px; width: 8px; height: 8px; border-radius: 999px;
		  background: var(--dsw-alias-state-success-primary, #3f9a52);
		  box-shadow: 0 0 0 2px var(--dsw-alias-bg-layer-1, #fff);
		}
		.dsr-card__dot--off { background: var(--dsw-alias-state-idle-primary, rgba(128,128,128,0.65)); }
		.dsr-card__heading { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; padding-top: 1px; }
		.dsr-card__name {
		  font-size: 12.8px; font-weight: 600; line-height: 1.42; word-break: break-word;
		  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
		}
		.dsr-card__meta {
		  display: flex; gap: 5px; align-items: baseline; flex-wrap: wrap;
		  font-size: 10.4px; color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
		}
		.dsr-card__meta > * + *::before { content: "·"; opacity: .4; margin-right: 5px; }
		.dsr-card__scope { letter-spacing: .04em; }
		.dsr-card__scope--project { color: var(--dsw-alias-brand-primary, #4b7bec); }
		.dsr-card__desc {
		  font-size: 11.4px; line-height: 1.58; word-break: break-word;
		  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.92));
		  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
		}
		.dsr-card__warn { color: var(--dsw-alias-state-warn-primary, #c08a2e); }

		/* ── 按目录分组 ─────────────────────────────────────── */
		/* 分组标题随内容一起滚动（不吸顶）：不会浮在卡片上，也不会和卡片重叠。 */
		.dsr-group { margin: 0 0 24px; }
		.dsr-group:last-child { margin-bottom: 6px; }
		.dsr-group__head {
		  display: flex; align-items: baseline; gap: 8px;
		  padding: 4px 2px 7px; margin-bottom: 10px;
		  border-bottom: 0.5px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.2));
		}
		.dsr-group__title { font-size: 12.5px; font-weight: 600; white-space: nowrap; }
		.dsr-group__path {
		  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 10.3px;
		  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
		  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
		}
		.dsr-group__count {
		  margin-left: auto; font-size: 10.5px; white-space: nowrap;
		  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.85));
		}
		.dsr-group__open {
		  display: inline-flex; align-items: center; gap: 4px; flex: none;
		  border: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.4)); background: transparent; color: inherit;
		  border-radius: 6px; padding: 2px 7px; font: inherit; font-size: 10.8px; cursor: pointer;
		}
		.dsr-group__open:hover { background: rgba(128,128,128,0.12); }
		.dsr-group__open:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #4b7bec); outline-offset: 1px; }
		.dsr-group__empty {
		  border: 0.5px dashed var(--dsw-alias-border-l2, rgba(128,128,128,0.4)); border-radius: 12px;
		  padding: 14px 16px; font-size: 12px; line-height: 1.6;
		  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.9));
		}
		.dsr-card--shadowed { opacity: .68; border-style: dashed; }
		.dsr-switch--blocked { opacity: .45; cursor: not-allowed; }

		/* ── 胶囊开关 ───────────────────────────────────────── */
		.dsr-switch {
		  flex: none; position: relative; width: 38px; height: 21px; padding: 0;
		  border-radius: 999px; border: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.42));
		  background: rgba(128,128,128,0.20); cursor: pointer;
		  transition: background .18s ease, border-color .18s ease;
		}
		.dsr-switch::after {
		  content: ""; position: absolute; top: 2px; left: 2px; width: 15px; height: 15px;
		  border-radius: 999px; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.35);
		  transition: transform .18s cubic-bezier(.4, 0, .2, 1);
		}
		.dsr-switch--on { background: var(--dsw-alias-state-success-primary, #3f9a52); border-color: transparent; }
		.dsr-switch--on::after { transform: translateX(17px); }
		.dsr-switch:disabled { opacity: .55; cursor: progress; }
		.dsr-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #4b7bec); outline-offset: 2px; }

		/* ── 胶囊左侧的三点菜单 ─────────────────────────────── */
		.dsr-menu-wrap { position: relative; flex: none; display: flex; align-items: center; }
		.dsr-dots {
		  width: 22px; height: 21px; padding: 0; display: inline-flex; align-items: center; justify-content: center;
		  border: 0.5px solid transparent; border-radius: 6px; background: transparent;
		  color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.9));
		  cursor: pointer; font-family: inherit; font-size: 13px; line-height: 1; letter-spacing: .06em;
		}
		.dsr-dots:hover { background: rgba(128,128,128,0.14); border-color: var(--dsw-alias-border-l1, rgba(128,128,128,0.2)); }
		.dsr-dots:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #4b7bec); outline-offset: 1px; }
		.dsr-dots--on { background: rgba(128,128,128,0.16); color: var(--dsw-alias-label-primary, inherit); }
		.dsr-menu {
		  position: absolute; top: 25px; right: 0; z-index: 40; min-width: 122px; padding: 4px;
		  border: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.42)); border-radius: 9px;
		  background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1, #fff));
		  box-shadow: 0 10px 28px rgba(0,0,0,0.28);
		}
		.dsr-menu__item {
		  display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; border: 0; border-radius: 6px; background: transparent;
		  color: var(--dsw-alias-state-error-primary, #d05050);
		  font-family: inherit; font-size: 12px; line-height: 1.4; padding: 6px 9px; cursor: pointer; white-space: nowrap;
		}
		.dsr-menu__icon {
		  flex: none; width: 14px; height: 14px; display: inline-flex; align-items: center; justify-content: center; opacity: .9;
		}
		.dsr-menu__label { min-width: 0; }
		.dsr-menu__item:hover { background: rgba(208,80,80,0.12); }
		.dsr-menu__item:focus-visible { outline: 2px solid var(--dsw-alias-state-error-primary, #d05050); outline-offset: -2px; }
		.dsr-menu__item:disabled { cursor: progress; opacity: .6; }
		.dsr-menu__item--armed { background: rgba(208,80,80,0.16); font-weight: 600; }
		.dsr-menu__item--neutral { color: var(--dsw-alias-label-primary, inherit); }
		.dsr-menu__item--neutral:hover { background: rgba(128,128,128,0.12); }
		.dsr-menu__item--neutral:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #4b7bec); outline-offset: -2px; }
		.dsr-menu__sep { height: 0; margin: 4px 6px; border-top: 0.5px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.2)); }

		/* ── 轻量反馈浮层（不挤动列表） ─────────────────────── */
		.dsr-toast {
		  position: absolute; left: 50%; bottom: 46px; transform: translateX(-50%);
		  z-index: 60; max-width: min(560px, 80%); padding: 7px 14px; border-radius: 999px;
		  border: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.4));
		  background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1, #fff));
		  color: var(--dsw-alias-label-primary, inherit);
		  font-size: 12px; line-height: 1.5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
		  box-shadow: 0 8px 24px rgba(0,0,0,0.18); pointer-events: none;
		  animation: dsr-toast-in .16s ease-out;
		}
		.dsr-toast--err { border-color: var(--dsw-alias-state-error-primary, #d05050); color: var(--dsw-alias-state-error-primary, #d05050); }
		@keyframes dsr-toast-in { from { opacity: 0; transform: translate(-50%, 6px); } to { opacity: 1; transform: translate(-50%, 0); } }

		/* ── 上传技能弹层 ───────────────────────────────────── */
		.dsr-drop {
		  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px;
		  margin-top: 4px; padding: 20px 14px; border-radius: 11px; cursor: pointer; text-align: center;
		  border: 1px dashed var(--dsw-alias-border-l2, rgba(128,128,128,0.45));
		  background: rgba(128,128,128,0.045);
		  transition: border-color .16s ease, background .16s ease;
		}
		.dsr-drop:hover, .dsr-drop--over { border-color: var(--dsw-alias-brand-primary, #4b7bec); background: rgba(75,123,236,0.07); }
		.dsr-drop__main { font-size: 12.5px; font-weight: 600; }
		.dsr-drop__hint { font-size: 11px; line-height: 1.6; color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.9)); }
		.dsr-drop__file { font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; word-break: break-all; }
		.dsr-field { display: flex; flex-direction: column; gap: 4px; margin-top: 12px; }
		.dsr-field__label { font-size: 11.5px; color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.9)); }
		.dsr-field__row { display: flex; gap: 8px; align-items: center; }
		.dsr-field__input {
		  flex: 1; min-width: 0; box-sizing: border-box; padding: 6px 9px; font-family: inherit; font-size: 12.5px;
		  color: inherit; background: transparent; border: 0.5px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.42));
		  border-radius: 8px; outline: none;
		}
		.dsr-field__input:focus { border-color: var(--dsw-alias-brand-primary, #4b7bec); }
		.dsr-field__note { font-size: 10.8px; line-height: 1.55; color: var(--dsw-alias-label-secondary, rgba(128,128,128,0.9)); }
		.dsr-field__note--bad { color: var(--dsw-alias-state-error-primary, #d05050); }
		.dsr-check { display: flex; gap: 6px; align-items: center; margin-top: 12px; font-size: 12px; cursor: pointer; }
		.dsr-card__id { font-family: ui-monospace, Consolas, monospace; opacity: .8; }
		`;

		/* ───────────────────────── 小工具 ───────────────────────── */

		function isObject(value) {
			return typeof value === "object" && value !== null;
		}

		const identity = (value) => value;

		function formatBytes(bytes) {
			if (!Number.isFinite(bytes)) return "";
			if (bytes < 1024) return `${bytes} B`;
			if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
			return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
		}

		function formatTime(ms) {
			if (!Number.isFinite(ms)) return "";
			const date = new Date(ms);
			const pad = (value) => String(value).padStart(2, "0");
			return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
		}

		function shortId(id) {
			const text = String(id ?? "");
			return text.length <= 10 ? text : `${text.slice(0, 8)}…`;
		}

		/** 卡片上用的短时间：MM-DD HH:mm。 */
		function formatShortTime(ms) {
			if (!Number.isFinite(ms)) return "";
			const date = new Date(ms);
			const pad = (value) => String(value).padStart(2, "0");
			return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
		}

		function scopeLabel(scope) {
			return scope === "project" ? "项目" : "全局";
		}

		function gestureOf(name) {
			return `/${name}`;
		}

		/** 分组顺序：全局在前（~/.dsh → ~/.agents），再项目（.dsh → .agents）。 */
		const GROUP_SOURCES = ["user-dsh", "user-agents", "project-dsh", "project-agents"];

		/**
		 * 把技能按来源根目录分组。
		 *
		 * @param skills   全部技能（用来算每组总数）
		 * @param filtered 搜索/范围筛选后的技能
		 * @param roots    list 路由返回的根目录（带 label/root/exists）
		 * @returns [{ source, label, root, exists, total, shown, skills }]
		 */
		function groupSkills(skills, filtered, roots) {
			const all = Array.isArray(skills) ? skills : [];
			const visible = Array.isArray(filtered) ? filtered : [];
			const rootList = Array.isArray(roots) ? roots : [];
			const known = new Map(rootList.map((root) => [root.source, root]));

			const build = (source, root) => ({
				source,
				label: root?.label ?? source,
				root: root?.root ?? "",
				exists: root?.exists !== false,
				total: all.filter((skill) => skill.source === source).length,
				shown: visible.filter((skill) => skill.source === source).length,
				skills: visible.filter((skill) => skill.source === source),
			});

			const groups = [];
			const used = new Set();
			for (const source of GROUP_SOURCES) {
				const root = known.get(source);
				if (root === undefined) continue;
				used.add(source);
				groups.push(build(source, root));
			}
			// 以后新增的根（不在这份固定顺序里）也别丢：排在最后。
			for (const root of rootList) {
				if (used.has(root.source)) continue;
				groups.push(build(root.source, root));
			}
			return groups;
		}

		/** POST 一条 JSON；非 2xx 或 ok!==true 都抛成可读错误。 */
		async function postJson(url, body) {
			let response;
			try {
				response = await fetch(url, {
					method: "POST",
					headers: { "content-type": "application/json" },
					credentials: "same-origin",
					body: JSON.stringify(body || {}),
				});
			} catch (problem) {
				throw new Error(`无法连接宿主：${problem instanceof Error ? problem.message : String(problem)}`);
			}
			let payload;
			try {
				payload = await response.json();
			} catch {
				payload = undefined;
			}
			if (!response.ok) {
				const reason = isObject(payload) && typeof payload.error === "string" ? payload.error : `HTTP ${response.status}`;
				throw new Error(reason);
			}
			if (!isObject(payload) || payload.ok !== true) {
				throw new Error(isObject(payload) && typeof payload.error === "string" ? payload.error : "宿主返回了无法识别的结果");
			}
			return payload;
		}

		async function copyText(text) {
			try {
				if (navigator?.clipboard?.writeText) {
					await navigator.clipboard.writeText(text);
					return true;
				}
			} catch {
				/* 退化到 execCommand */
			}
			try {
				const area = document.createElement("textarea");
				area.value = text;
				area.setAttribute("readonly", "readonly");
				area.style.position = "fixed";
				area.style.top = "-1000px";
				area.style.opacity = "0";
				document.body.appendChild(area);
				area.select();
				const ok = document.execCommand("copy");
				area.remove();
				return ok === true;
			} catch {
				return false;
			}
		}

		/** 卡片/弹层上显示的名字：有 display-name（可中文）就用它，否则用技能标识。 */
		function titleOf(skill) {
			const display = typeof skill?.displayName === "string" ? skill.displayName.trim() : "";
			return display === "" ? String(skill?.name ?? "") : display;
		}

		/** File → base64（分块，避免超长参数把调用栈打爆）。 */
		async function fileToBase64(file) {
			const buffer = await file.arrayBuffer();
			const bytes = new Uint8Array(buffer);
			let binary = "";
			const chunk = 0x8000;
			for (let offset = 0; offset < bytes.length; offset += chunk) {
				binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + chunk));
			}
			return btoa(binary);
		}

		/** 从压缩包文件名猜一个合法标识；猜不出返回空串（宿主会兜底成 skill-时间戳）。 */
		function suggestSkillId(fileName) {
			return String(fileName ?? "")
				.replace(/\.zip$/i, "")
				.toLowerCase()
				.replace(/[^a-z0-9._-]+/g, "-")
				.replace(/^[-._]+|[-._]+$/g, "")
				.slice(0, 48);
		}

		/* ───────────────────────── 会话 ───────────────────────── */
		const EMPTY_LIST = { ids: [], byId: {}, current: undefined };
		const EMPTY_LIST_SOURCE = { getSnapshot: () => EMPTY_LIST, subscribe: () => () => {} };

		/** 取 `sessions.list` / `workspaces.list` 这类快照源，缺失时给空源。 */
		function listSource(service) {
			if (isObject(service) && isObject(service.list) && typeof service.list.getSnapshot === "function") return service.list;
			return EMPTY_LIST_SOURCE;
		}

		function useObservable(source, selector) {
			const [value, setValue] = react.useState(() => selector(source.getSnapshot()));
			react.useEffect(() => {
				let current = selector(source.getSnapshot());
				setValue(current);
				if (typeof source.subscribe !== "function") return undefined;
				return source.subscribe(() => {
					const next = selector(source.getSnapshot());
					if (next !== current) {
						current = next;
						setValue(next);
					}
				});
			}, [source, selector]);
			return value;
		}

		/** 当前会话 id：优先控制器自己的 `current`，退化为被 mainView 保留的那条。 */
		function mainSessionId(snapshot) {
			if (!isObject(snapshot)) return undefined;
			if (typeof snapshot.current === "string" && snapshot.current !== "") return snapshot.current;
			const byId = isObject(snapshot.byId) ? snapshot.byId : {};
			for (const session of Object.values(byId)) {
				if (isObject(session) && isObject(session.retainedBy) && (session.retainedBy.mainView || 0) > 0) return session.id;
			}
			return undefined;
		}

		/** 按最近更新时间倒序列出会话，供「投用目标」选择器使用。 */
		function recentSessions(snapshot, limit = 20) {
			if (!isObject(snapshot)) return [];
			const byId = isObject(snapshot.byId) ? snapshot.byId : {};
			const rows = [];
			for (const id of snapshot.ids || []) {
				const row = byId[id];
				if (!isObject(row)) continue;
				if (row.origin === "subagent") continue;
				rows.push({
					id: row.id,
					title: row.displayTitle || row.title || id,
					updatedAt: typeof row.updatedAt === "number" ? row.updatedAt : 0,
					running: row.running === true,
				});
			}
			rows.sort((left, right) => right.updatedAt - left.updatedAt);
			return rows.slice(0, limit);
		}

		/** 新会话落在哪个工作区：当前会话所属 → 最近有活动的工作区 → 第一个。 */
		function resolveWorkspaceId(snapshot, workspacesSnapshot) {
			const items = isObject(workspacesSnapshot) && Array.isArray(workspacesSnapshot.items) ? workspacesSnapshot.items : [];
			const current = mainSessionId(snapshot);
			if (current !== undefined) {
				const owner = items.find((workspace) => Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(current));
				if (owner !== undefined) return owner.workspaceId;
			}
			const byId = isObject(snapshot) && isObject(snapshot.byId) ? snapshot.byId : {};
			let picked;
			let pickedAt = Number.NEGATIVE_INFINITY;
			for (const workspace of items) {
				let latest = Number.NEGATIVE_INFINITY;
				for (const sessionId of workspace.sessionIds || []) {
					const session = byId[sessionId];
					if (isObject(session) && typeof session.updatedAt === "number") latest = Math.max(latest, session.updatedAt);
				}
				if (latest > pickedAt) {
					picked = workspace.workspaceId;
					pickedAt = latest;
				}
			}
			return picked;
		}

		async function createSession(sessions, workspaceId) {
			const created = await sessions.create({ workspaceId });
			const sessionId = typeof created === "string" ? created : created && (created.sessionId || created.id);
			if (typeof sessionId !== "string" || sessionId === "") throw new Error("新建会话失败：宿主没有返回会话 id。");
			return sessionId;
		}

		/**
		 * 把一条用户消息发进指定会话。
		 *
		 * 必须先 retain：`sessions.binding(id)` 只借阅已保留的绑定；发送走官方对话
		 * 外壳同一条路 `session.prompt([{type:"text",text}], "queue")`。
		 */
		async function sendToSession(sessions, sessionId, text) {
			const run = async (binding) => {
				const result = await binding.session.prompt([{ type: "text", text }], "queue");
				if (isObject(result) && result.ok === false) {
					const error = isObject(result.error) ? result.error : {};
					const code = typeof error.code === "string" ? `${error.code} ` : "";
					throw new Error(`发送被宿主拒绝：${code}${typeof error.message === "string" ? error.message : "未知原因"}`);
				}
				return result;
			};
			if (typeof sessions.using === "function") {
				return sessions.using(sessionId, { source: "controllerOperation" }, async (reference) => run(await reference.ready));
			}
			const reference = sessions.retain(sessionId, { source: "controllerOperation" });
			try {
				return run(await reference.ready);
			} finally {
				reference.release();
			}
		}

		/* ───────────────────────── Markdown 块（不碰 innerHTML） ───────────────────────── */

		/** 这一行是否该打断段落（标题/围栏/引用/表格/分隔线/列表项）。 */
		function isBlockStart(line) {
			return /^#{1,6}\s/.test(line)
				|| /^\s*```/.test(line)
				|| /^\s*>/.test(line)
				|| /^\s*\|.*\|\s*$/.test(line)
				|| /^\s*([-*_])\1{2,}\s*$/.test(line)
				|| /^\s*(\d+[.)]|[-*+])\s+/.test(line);
		}

		/** 把 SKILL.md 折成可渲染的块；不做内联格式，读起来够用且绝对安全。 */
		function parseBlocks(text) {
			const lines = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
			const blocks = [];
			let index = 0;
			while (index < lines.length) {
				const line = lines[index];
				if (line.trim() === "") {
					index += 1;
					continue;
				}
				const fence = /^\s*```(.*)$/.exec(line);
				if (fence !== null) {
					const lang = fence[1].trim();
					const body = [];
					index += 1;
					while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
						body.push(lines[index]);
						index += 1;
					}
					index += 1;
					blocks.push({ kind: "code", lang, text: body.join("\n") });
					continue;
				}
				const heading = /^(#{1,6})\s+(.*)$/.exec(line);
				if (heading !== null) {
					blocks.push({ kind: "heading", level: heading[1].length, text: heading[2].trim() });
					index += 1;
					continue;
				}
				if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
					blocks.push({ kind: "hr" });
					index += 1;
					continue;
				}
				if (/^\s*>/.test(line)) {
					const body = [];
					while (index < lines.length && /^\s*>/.test(lines[index])) {
						body.push(lines[index].replace(/^\s*>\s?/, ""));
						index += 1;
					}
					blocks.push({ kind: "quote", text: body.join("\n") });
					continue;
				}
				if (/^\s*(\d+[.)]|[-*+])\s+/.test(line)) {
					const items = [];
					while (index < lines.length && /^\s*(\d+[.)]|[-*+])\s+/.test(lines[index])) {
						const indent = lines[index].length - lines[index].trimStart().length;
						items.push({
							depth: Math.min(3, Math.floor(indent / 2)),
							text: lines[index].trim().replace(/^(\d+[.)]|[-*+])\s+/, ""),
						});
						index += 1;
					}
					blocks.push({ kind: "list", items });
					continue;
				}
				if (/^\s*\|.*\|\s*$/.test(line)) {
					const rows = [];
					while (index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index])) {
						rows.push(lines[index].trim());
						index += 1;
					}
					blocks.push({ kind: "table", rows });
					continue;
				}
				const paragraph = [];
				while (index < lines.length && lines[index].trim() !== "" && !isBlockStart(lines[index])) {
					paragraph.push(lines[index]);
					index += 1;
				}
				if (paragraph.length === 0) {
					// 兜底：吃掉这一行，避免死循环。
					paragraph.push(lines[index]);
					index += 1;
				}
				blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
			}
			return blocks;
		}

		/* ───────────────────────── 组件 ───────────────────────── */

		/** 菜单/按钮用的「文件夹」图标（14×14，跟随 currentColor）。 */
		function FolderIcon() {
			return h(
				"svg",
				{
					width: 14, height: 14, viewBox: "0 0 16 16", "aria-hidden": "true",
					fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round",
				},
				h("path", { d: "M1.9 4.3c0-.6.5-1.1 1.1-1.1h2.9l1.3 1.4h5.8c.6 0 1.1.5 1.1 1.1v6c0 .6-.5 1.1-1.1 1.1H3c-.6 0-1.1-.5-1.1-1.1z" }),
			);
		}

		/** 菜单/按钮用的「垃圾桶」图标。 */
		function TrashIcon() {
			return h(
				"svg",
				{
					width: 14, height: 14, viewBox: "0 0 16 16", "aria-hidden": "true",
					fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round",
				},
				h("path", { d: "M2.6 4.4h10.8" }),
				h("path", { d: "M6.2 4.4V3.2c0-.5.4-.9.9-.9h1.8c.5 0 .9.4.9.9v1.2" }),
				h("path", { d: "M4.3 4.4l.5 8.1c0 .5.4.9.9.9h4.6c.5 0 .9-.4.9-.9l.5-8.1" }),
				h("path", { d: "M6.8 6.7v4.4M9.2 6.7v4.4" }),
			);
		}

		/** 左栏图标；props 由 sidebar.panellist 槽位提供：{ size, active }。 */
		function SkillIcon(props) {
			const size = typeof props?.size === "number" ? props.size : 16;
			const active = props?.active === true;
			// 锤子 + 星星：24 网格画，按 size 缩放；描边跟随 currentColor，深/浅主题通用。
			return h(
				"svg",
				{
					width: size,
					height: size,
					viewBox: "0 0 24 24",
					"aria-hidden": "true",
					fill: "none",
					stroke: "currentColor",
					strokeWidth: active ? 2.05 : 1.8,
					strokeLinecap: "round",
					strokeLinejoin: "round",
				},
				h("path", { d: "m15 12-8.373 8.373a1 1 0 1 1-3-3L12 9" }),
				h("path", { d: "m18 15 4-4" }),
				h("path", { d: "m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172V7l-2.26-2.26a6 6 0 0 0-4.202-1.756L9 2.96l.92.82A6.18 6.18 0 0 1 12 8.4V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5" }),
				h("path", { d: "M20.3 16.9l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z", fill: "currentColor", stroke: "none" }),
			);
		}

		function Badge(props) {
			const tone = props?.tone ?? "muted";
			const color = tone === "ok" ? T.ok : tone === "warn" ? T.warn : tone === "accent" ? T.accent : T.sub;
			return h("span", { style: { ...S.badge, color } }, props?.children);
		}

		/** 胶囊开关：开 = 模型可自动调用，关 = 停用（写 disable-model-invocation）。样式在 GLOBAL_CSS。 */
		function Toggle(props) {
			const checked = props?.checked === true;
			const busy = props?.busy === true;
			const blocked = props?.disabled === true;
			const disabled = busy || blocked;
			return h("button", {
				type: "button",
				role: "switch",
				"aria-checked": checked,
				"aria-label": props?.label ?? "切换技能启用状态",
				title: blocked
					? props?.disabledReason ?? "这个副本不生效，切换不会影响实际加载的版本"
					: checked
						? "已启用：模型可自动调用 · 点击停用"
						: "已停用：模型不会自动调用 · 点击启用",
				disabled,
				className: `dsr-switch${checked ? " dsr-switch--on" : ""}${blocked ? " dsr-switch--blocked" : ""}`,
				onClick: (event) => {
					event.stopPropagation();
					if (!disabled) props.onChange(!checked);
				},
			});
		}

		function MetaRow(props) {
			return h("div", { style: { display: "contents" } }, h("span", { style: S.metaLabel }, props?.label), h("span", { style: S.metaValue }, props?.children));
		}

		function FileList(props) {
			const files = Array.isArray(props?.files) ? props.files : [];
			if (files.length === 0) return h("p", { style: { ...S.tip, margin: 0 } }, "只有 SKILL.md，没有附带文件。");
			return h(
				"div",
				{ style: S.files },
				...files.map((file) => h(
					"div",
					{ key: file.path, style: S.fileRow },
					h("span", { style: { ...S.fileName, opacity: file.kind === "dir" ? 0.7 : 1 } }, file.path),
					file.kind === "file" ? h("span", { style: S.fileSize }, formatBytes(file.bytes)) : null,
				)),
			);
		}

		function SkillDoc(props) {
			const text = typeof props?.text === "string" ? props.text : "";
			const blocks = react.useMemo(() => parseBlocks(text), [text]);
			if (blocks.length === 0) return h("p", { style: S.muted }, "SKILL.md 是空的。");
			return h(
				"div",
				{ style: S.doc },
				...blocks.map((block, order) => {
					const key = `${block.kind}-${order}`;
					if (block.kind === "heading") {
						const fontSize = block.level === 1 ? 16 : block.level === 2 ? 14.2 : 13;
						return h("div", { key, style: { ...S.docHeading, fontSize } }, block.text);
					}
					if (block.kind === "code") return h("pre", { key, style: S.docCode }, h("code", null, block.text));
					if (block.kind === "hr") return h("div", { key, style: S.docHr });
					if (block.kind === "quote") return h("blockquote", { key, style: S.docQuote }, block.text);
					if (block.kind === "list") {
						return h(
							"ul",
							{ key, style: S.docList },
							...block.items.map((item, itemIndex) => h(
								"li",
								{ key: itemIndex, style: { marginLeft: item.depth * 14, marginBottom: 2 } },
								item.text,
							)),
						);
					}
					if (block.kind === "table") return h("pre", { key, style: S.docCode }, block.rows.join("\n"));
					return h("p", { key, style: S.docParagraph }, block.text);
				}),
			);
		}

		/** 一组技能（对应一个技能根目录）：吸顶标题 + 卡片矩阵；空目录给占位说明。 */
		function SkillSection(props) {
			const group = props.group;
			const emptyText = group.exists === false
				? "目录还没创建：把技能文件夹放进去，刷新后这里会出现卡片。"
				: group.total === 0
					? "这个目录还没有技能。"
					: "没有匹配的技能。";
			return h(
				"section",
				{ className: "dsr-group" },
				h(
					"div",
					{ className: "dsr-group__head" },
					h("span", { className: "dsr-group__title" }, group.label),
					h("span", { className: "dsr-group__path", title: group.root }, group.root),
					h("span", { className: "dsr-group__count" }, group.total === 0 ? "0 个" : `${group.shown} / ${group.total}`),
					group.exists === true
						? h(
							"button",
							{
								type: "button",
								className: "dsr-group__open",
								title: `在文件管理器里打开 ${group.root}`,
								onClick: (event) => {
									event.stopPropagation();
									props.onOpenRoot(group);
								},
							},
							h(FolderIcon),
							"打开",
						)
						: null,
				),
				group.skills.length === 0
					? h("div", { className: "dsr-group__empty" }, emptyText)
					: h(
						"div",
						{ style: S.grid },
						...group.skills.map((skill) => h(SkillCard, {
							key: `${skill.source}:${skill.name}`,
							skill,
							busy: props.pending[`${skill.source}:${skill.name}`] === true,
							onOpen: props.onOpen,
							onToggle: props.onToggle,
							onUninstall: props.onUninstall,
							onReveal: props.onReveal,
						})),
					),
			);
		}

		/**
		 * 一张技能卡片：字形方块 + 名称/范围·时间 + 胶囊开关 + 描述。
		 *
		 * 胶囊左侧一个「⋮」：点开是「打开文件夹」与「卸载技能」两项。卸载要点两次确认
		 * （技能目录整目录移进 `<DSH_HOME>/skill-rail-trash/`，可原样移回，不是真删除）。
		 */
		function SkillCard(props) {
			const skill = props.skill;
			const on = skill.modelInvocable !== false;
			const effective = skill.effective !== false;
			const open = () => props.onOpen(skill);
			const glyph = String(skill.name ?? "?").trim().charAt(0).toUpperCase() || "?";
			const shadowed = Array.isArray(skill.shadowed) ? skill.shadowed.length : 0;
			const busy = props.busy === true;

			const [menuOpen, setMenuOpen] = react.useState(false);
			const [armed, setArmed] = react.useState(false);
			const wrapRef = react.useRef(null);

			// 点菜单外、按 Esc 收起；Esc 只收菜单，不关详情弹层（这里停掉冒泡前的手势）。
			react.useEffect(() => {
				if (!menuOpen) return undefined;
				const onPointer = (event) => {
					const node = wrapRef.current;
					if (node !== null && node.contains(event.target)) return;
					setMenuOpen(false);
					setArmed(false);
				};
				const onKey = (event) => {
					if (event.key !== "Escape") return;
					event.stopPropagation();
					setMenuOpen(false);
					setArmed(false);
				};
				document.addEventListener("mousedown", onPointer);
				window.addEventListener("keydown", onKey, true);
				return () => {
					document.removeEventListener("mousedown", onPointer);
					window.removeEventListener("keydown", onKey, true);
				};
			}, [menuOpen]);

			const meta = [
				h("span", { key: "scope", className: `dsr-card__scope${skill.scope === "project" ? " dsr-card__scope--project" : ""}` }, scopeLabel(skill.scope)),
				h("span", { key: "time" }, formatShortTime(skill.mtimeMs)),
			];
			if (skill.pinned === true) meta.push(h("span", { key: "pin" }, "置顶"));
			if (!on) meta.push(h("span", { key: "off", className: "dsr-card__warn" }, "已停用"));
			if (!effective) {
				meta.push(h("span", {
					key: "overridden",
					className: "dsr-card__warn",
					title: `同名技能以 ${skill.overriddenBy?.label ?? "更高优先级目录"} 的版本为准`,
				}, "被覆盖"));
			}
			if (shadowed > 0) meta.push(h("span", { key: "shadow", className: "dsr-card__warn" }, `覆盖 ${shadowed}`));
			const title = titleOf(skill);
			if (title !== skill.name) meta.push(h("span", { key: "id", className: "dsr-card__id" }, skill.name));

			return h(
				"div",
				{
					className: `dsr-card${skill.scope === "project" ? " dsr-card--project" : ""}${on ? "" : " dsr-card--off"}${effective ? "" : " dsr-card--shadowed"}`,
					role: "button",
					tabIndex: 0,
					title: effective ? skill.path : `${skill.path}\n（被 ${skill.overriddenBy?.label ?? "同名技能"} 覆盖）`,
					onClick: open,
					onKeyDown: (event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							open();
						}
					},
				},
				h(
					"div",
					{ className: "dsr-card__top" },
					h(
						"div",
						{ className: "dsr-card__glyph" },
						glyph,
						h("span", { className: `dsr-card__dot${on ? "" : " dsr-card__dot--off"}`, "aria-hidden": "true" }),
					),
					h(
						"div",
						{ className: "dsr-card__heading" },
						h("div", { className: "dsr-card__name" }, title),
						h("div", { className: "dsr-card__meta" }, ...meta),
					),
					h(
						"span",
						{ className: "dsr-menu-wrap", ref: wrapRef },
						h(
							"button",
							{
								type: "button",
								className: `dsr-dots${menuOpen ? " dsr-dots--on" : ""}`,
								"aria-haspopup": "menu",
								"aria-expanded": menuOpen,
								"aria-label": `${skill.name} 的更多操作`,
								title: "更多操作",
								onClick: (event) => {
									event.stopPropagation();
									setMenuOpen((value) => !value);
									setArmed(false);
								},
								onKeyDown: (event) => event.stopPropagation(),
							},
							"⋮",
						),
						menuOpen
							? h(
								"div",
								{
									className: "dsr-menu",
									role: "menu",
									"aria-label": `${skill.name} 的操作`,
									onClick: (event) => event.stopPropagation(),
									onKeyDown: (event) => event.stopPropagation(),
								},
								h(
									"button",
									{
										type: "button",
										role: "menuitem",
										className: "dsr-menu__item dsr-menu__item--neutral",
										title: "在系统文件管理器里打开这个技能的目录",
										onClick: (event) => {
											event.stopPropagation();
											setMenuOpen(false);
											setArmed(false);
											props.onReveal(skill);
										},
									},
									h("span", { className: "dsr-menu__icon" }, h(FolderIcon)),
									h("span", { className: "dsr-menu__label" }, "打开文件夹"),
								),
								h("div", { className: "dsr-menu__sep", role: "separator" }),
								h(
									"button",
									{
										type: "button",
										role: "menuitem",
										className: `dsr-menu__item${armed ? " dsr-menu__item--armed" : ""}`,
										disabled: busy,
										title: armed ? "再点一次就把整个技能目录移进回收目录" : "把这个技能移到回收目录（可还原）",
										onClick: (event) => {
											event.stopPropagation();
											if (busy) return;
											if (!armed) {
												setArmed(true);
												return;
											}
											setMenuOpen(false);
											setArmed(false);
											props.onUninstall(skill);
										},
									},
									h("span", { className: "dsr-menu__icon" }, h(TrashIcon)),
									h("span", { className: "dsr-menu__label" }, busy ? "卸载中…" : armed ? "再点一次确认卸载" : "卸载技能"),
								),
							)
							: null,
					),
					h(Toggle, {
						checked: on,
						busy,
						disabled: !effective,
						disabledReason: `被 ${skill.overriddenBy?.label ?? "同名技能"} 覆盖：切换这份副本不会改变实际加载的版本`,
						label: `${skill.name} 的模型调用开关`,
						onChange: (next) => props.onToggle(skill, next),
					}),
				),
				h("div", { className: "dsr-card__desc" }, skill.description === "" ? "（没有 description）" : skill.description),
			);
		}

		/** 卡片点开后的详情弹层。 */
		function SkillDialog(props) {
			const skill = props.skill;
			const doc = props.doc;
			const on = skill.modelInvocable !== false;
			const notice = props.notice;
			const problems = Array.isArray(skill.problems) ? skill.problems : [];
			const showRaw = props.showRaw;
			const expanded = props.expanded;

			const noticeBlock = notice === null
				? null
				: h(
					"div",
					{ style: notice.tone === "ok" ? S.okBox : S.errBox },
					h("div", null, notice.text),
					notice.sessionId === undefined
						? null
						: h("button", { type: "button", style: { ...S.link, marginTop: 4 }, onClick: () => props.onOpenSession(notice.sessionId) }, "打开这个会话 →"),
				);

			const problemBlock = problems.length === 0
				? null
				: h(
					"div",
					{ style: S.warnBox },
					h("div", { style: { fontWeight: 600, marginBottom: 4 } }, "frontmatter 提示"),
					...problems.map((problem, index) => h("div", { key: index }, `· ${problem}`)),
				);

			const sendBox = h(
				"div",
				{ style: S.sendBox },
				h(
					"div",
					{ style: S.sendLine },
					h("span", null, "投用到会话"),
					props.sessionRows.length === 0
						? h("span", null, "（当前没有会话，发送时会自动新建）")
						: h(
							"select",
							{
								style: S.select,
								value: props.targetId ?? "",
								onChange: (event) => props.onTargetChange(event.target.value === "" ? undefined : event.target.value),
								"aria-label": "投用目标会话",
							},
							h("option", { value: props.sessionId ?? "" }, props.sessionId === undefined ? "自动新建会话" : `当前会话（${shortId(props.sessionId)}）`),
							...props.sessionRows.map((row) => h("option", { key: row.id, value: row.id }, `${row.title} · ${shortId(row.id)}`)),
						),
				),
				h("div", { style: { ...S.muted, fontSize: 11, marginTop: 6, lineHeight: 1.6 } }, `将发送：${gestureOf(skill.name)}（/技能名 手势，宿主会注入技能说明）`),
				h("textarea", {
					style: S.textarea,
					value: props.extra,
					placeholder: "附加要求（可选）：会拼在这条消息后面，例如「按 26.3 答复格式输出」",
					onChange: (event) => props.onExtraChange(event.target.value),
				}),
				h(
					"div",
					{ style: { display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" } },
					h(
						"button",
						{
							type: "button",
							style: skill.userInvocable === false || props.sending ? S.buttonDisabled : S.buttonPrimary,
							disabled: skill.userInvocable === false || props.sending,
							onClick: props.onSend,
							title: skill.userInvocable === false ? "该技能设置了 user-invocable: false" : "发送 /技能名 到会话",
						},
						props.sending ? "发送中…" : "发送",
					),
					h("button", { type: "button", style: S.button, onClick: () => props.onCopy(gestureOf(skill.name), "调用手势") }, `复制 ${gestureOf(skill.name)}`),
				),
			);

			const docBody = doc.status === "error"
				? h("div", { style: S.errBox }, "读不到 SKILL.md：", doc.error)
				: doc.status !== "ready"
					? h("div", { style: { ...S.muted, padding: "10px 0" } }, "正在载入 SKILL.md…")
					: showRaw
						? h("pre", { style: S.docCode }, doc.text)
						: h(
							"div",
							{ style: { ...S.docFade, maxHeight: expanded ? undefined : 520, overflow: expanded ? "visible" : "hidden" } },
							h(SkillDoc, { text: doc.text }),
							expanded
								? null
								: h("div", {
									style: {
										position: "absolute", left: 0, right: 0, bottom: 0, height: 56,
										background: "linear-gradient(to bottom, rgba(0,0,0,0), var(--dsw-alias-bg-base, rgba(0,0,0,0.5)))",
										pointerEvents: "none",
									},
								}),
						);

			return h(
				"div",
				{ style: S.overlay, onClick: (event) => { if (event.target === event.currentTarget) props.onClose(); } },
				h(
					"div",
					{ style: S.dialog, role: "dialog", "aria-modal": "true", "aria-label": `${skill.name} 详情` },
					h(
						"div",
						{ style: S.dialogHead },
						h("div", { style: { flex: 1, minWidth: 200 } },
							h("h2", { style: S.dialogTitle }, titleOf(skill)),
							h("div", { style: S.dialogName }, gestureOf(skill.name)),
						),
						h(Toggle, {
							checked: on,
							busy: props.busy === true,
							disabled: skill.effective === false,
							disabledReason: `被 ${skill.overriddenBy?.label ?? "同名技能"} 覆盖：切换这份副本不会改变实际加载的版本`,
							label: `${skill.name} 的模型调用开关`,
							onChange: (next) => props.onToggle(skill, next),
						}),
						h("button", { type: "button", style: S.close, onClick: props.onClose, title: "关闭（Esc）", "aria-label": "关闭" }, "×"),
					),
					noticeBlock,
					problemBlock,
					skill.effective === false
						? h(
							"div",
							{ style: S.warnBox },
							`这个副本被「${skill.overriddenBy?.label ?? "同名技能"}」覆盖：宿主实际加载的是那一份，这里的开关与描述不会影响生效版本。`,
						)
						: null,
					h(
						"div",
						{ style: S.dialogBadges },
						h(Badge, { tone: skill.scope === "project" ? "accent" : "muted" }, scopeLabel(skill.scope)),
						h(Badge, { tone: on ? "ok" : "warn" }, on ? "模型可自动调用" : "模型不会自动调用"),
						h(Badge, { tone: skill.userInvocable === false ? "warn" : "ok" }, skill.userInvocable === false ? "用户不可调用" : "用户可调用"),
						skill.pinned === true ? h(Badge, { tone: "muted" }, "置顶") : null,
						skill.agentCreated === true ? h(Badge, { tone: "muted" }, "agent 创建") : null,
						Array.isArray(skill.shadowed) && skill.shadowed.length > 0 ? h(Badge, { tone: "warn" }, `被覆盖 ${skill.shadowed.length} 处`) : null,
					),
					skill.description === "" ? null : h("p", { style: S.description }, skill.description),
					skill.whenToUse === "" ? null : h("p", { style: S.whenToUse }, `触发：${skill.whenToUse}`),
					h(
						"div",
						{ style: S.meta },
						titleOf(skill) === skill.name ? null : h(MetaRow, { label: "显示名" }, titleOf(skill)),
						titleOf(skill) === skill.name ? null : h(MetaRow, { label: "标识" }, skill.name),
						h(MetaRow, { label: "来源" }, skill.sourceLabel),
						h(MetaRow, { label: "路径" }, h("code", { style: S.code }, skill.path)),
						h(MetaRow, { label: "更新时间" }, formatTime(skill.mtimeMs)),
						h(MetaRow, { label: "大小" }, `${formatBytes(skill.bytes)} · ${skill.lines ?? 0} 行`),
					),
					h(
						"div",
						{ style: S.actions },
						h("button", { type: "button", style: { ...S.button, display: "inline-flex", alignItems: "center", gap: 6 }, onClick: () => props.onReveal(skill) }, h(FolderIcon), "打开文件夹"),
						h("button", { type: "button", style: S.button, onClick: props.onReload }, "重新扫描"),
						h("button", { type: "button", style: S.button, onClick: () => props.onCopy(skill.path, "路径") }, "复制路径"),
						h("button", { type: "button", style: S.button, onClick: () => props.onCopy(skill.dir, "目录") }, "复制目录"),
					),
					sendBox,
					h("div", { style: S.section }, h("h3", { style: S.sectionTitle }, `附带文件（${Array.isArray(skill.files) ? skill.files.length : 0}）`), h(FileList, { files: skill.files })),
					h(
						"div",
						{ style: S.section },
						h(
							"div",
							{ style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" } },
							h("h3", { style: S.sectionTitle }, "SKILL.md"),
							h("button", { type: "button", style: { ...S.link, fontSize: 11 }, onClick: props.onToggleRaw }, showRaw ? "看渲染" : "看原文"),
							h("span", { style: { ...S.muted, fontSize: 10.5 } }, `${skill.lines ?? 0} 行 · ${formatBytes(skill.bytes)}`),
						),
						docBody,
						doc.status === "ready" && expanded === false && parseBlocks(doc.text).length > 20
							? h("button", { type: "button", style: { ...S.button, marginTop: 8 }, onClick: props.onExpand }, "展开全文")
							: null,
						expanded
							? h("button", { type: "button", style: { ...S.button, marginTop: 8 }, onClick: props.onCollapse }, "收起")
							: null,
					),
				),
			);
		}

		/* ───────────────────────── 上传技能 ───────────────────────── */

		/**
		 * 上传技能弹层：选一个 zip → 定中文名（卡片显示）与标识（目录名、`/调用`）→ 安装到技能根。
		 *
		 * 中文名不能当目录名：DSH 宿主只认 ASCII 技能名（实测传中文名会被判 invalid skill name），
		 * 所以中文写在 frontmatter 的 `display-name` 里由本插件显示，标识仍是 ASCII。
		 */
		function UploadDialog(props) {
			const choices = Array.isArray(props.roots) ? props.roots : [];
			const options = choices.length === 0 ? [{ source: "user-dsh", label: "全局 ~/.dsh/skills", root: "" }] : choices;
			const [source, setSource] = react.useState(props.defaultSource ?? options[0].source);
			const [file, setFile] = react.useState(null);
			const [over, setOver] = react.useState(false);
			const [name, setName] = react.useState("");
			const [id, setId] = react.useState("");
			const [overwrite, setOverwrite] = react.useState(false);
			const [local, setLocal] = react.useState(null);
			const inputRef = react.useRef(null);

			const pick = (picked) => {
				if (!picked) return;
				if (!/\.zip$/i.test(picked.name)) {
					setLocal("只支持 .zip 压缩包");
					return;
				}
				setLocal(null);
				setFile(picked);
				setName((current) => (current.trim() === "" ? picked.name.replace(/\.zip$/i, "") : current));
				setId((current) => (current.trim() === "" ? suggestSkillId(picked.name) : current));
			};

			// Esc 关弹层（上传中不关）。
			react.useEffect(() => {
				const onKey = (event) => {
					if (event.key !== "Escape" || props.busy === true) return;
					props.onClose();
				};
				window.addEventListener("keydown", onKey);
				return () => window.removeEventListener("keydown", onKey);
			}, [props.busy, props.onClose]);

			const submit = () => {
				if (file === null) {
					setLocal("先选一个 .zip 压缩包");
					return;
				}
				const trimmedId = id.trim();
				if (trimmedId !== "" && !SKILL_ID_HINT.test(trimmedId)) {
					setLocal("技能标识只能用 a-z 0-9 . _ -，且以字母或数字开头；留空则自动生成");
					return;
				}
				setLocal(null);
				props.onSubmit({ file, name: name.trim(), id: trimmedId, source, overwrite });
			};

			const idBad = id.trim() !== "" && !SKILL_ID_HINT.test(id.trim());

			return h(
				"div",
				{ style: S.overlay, onClick: (event) => { if (event.target === event.currentTarget && props.busy !== true) props.onClose(); } },
				h(
					"div",
					{ style: { ...S.dialog, width: "min(560px, 100%)" }, role: "dialog", "aria-modal": "true", "aria-label": "上传技能" },
					h(
						"div",
						{ style: S.dialogHead },
						h(
							"div",
							{ style: { flex: 1, minWidth: 180 } },
							h("h2", { style: S.dialogTitle }, "上传技能"),
							h("div", { style: S.dialogName }, "把技能目录打成 .zip 传上来"),
						),
						h("button", { type: "button", style: S.close, onClick: props.onClose, disabled: props.busy === true, title: "关闭（Esc）", "aria-label": "关闭" }, "×"),
					),
					h(
						"p",
						{ style: { ...S.whenToUse, marginTop: 2 } },
						"包内要有 SKILL.md（放根上，或套在唯一一层子目录里），其余文件原样保留；已有 frontmatter 只补 name / display-name / 缺省的 description。",
						h("br"),
						"「技能名称」可写中文，只用于卡片显示；「技能标识」才是目录名和 /调用 手势（宿主只认 ASCII）。",
					),
					h(
						"div",
						{
							className: `dsr-drop${over ? " dsr-drop--over" : ""}`,
							role: "button",
							tabIndex: 0,
							onClick: () => { if (props.busy !== true && inputRef.current !== null) inputRef.current.click(); },
							onKeyDown: (event) => {
								if (event.key !== "Enter" && event.key !== " ") return;
								event.preventDefault();
								if (props.busy !== true && inputRef.current !== null) inputRef.current.click();
							},
							onDragOver: (event) => { event.preventDefault(); setOver(true); },
							onDragLeave: () => setOver(false),
							onDrop: (event) => {
								event.preventDefault();
								setOver(false);
								pick(event.dataTransfer && event.dataTransfer.files ? event.dataTransfer.files[0] : undefined);
							},
						},
						file === null
							? h("div", null,
								h("div", { className: "dsr-drop__main" }, "点击选择 .zip，或把文件拖到这里"),
								h("div", { className: "dsr-drop__hint" }, "单个压缩包最大 32 MB"))
							: h("div", null,
								h("div", { className: "dsr-drop__file" }, file.name),
								h("div", { className: "dsr-drop__hint" }, `${formatBytes(file.size)} · 点这里换一个`)),
						h("input", {
							ref: inputRef,
							type: "file",
							accept: ".zip,application/zip",
							style: { display: "none" },
							onChange: (event) => pick(event.target.files ? event.target.files[0] : undefined),
						}),
					),
					h(
						"label",
						{ className: "dsr-field" },
						h("span", { className: "dsr-field__label" }, "技能名称（中文，卡片上显示）"),
						h("input", {
							className: "dsr-field__input",
							value: name,
							maxLength: 60,
							placeholder: "例如：停电事件边界判定",
							onChange: (event) => setName(event.target.value),
						}),
					),
					h(
						"label",
						{ className: "dsr-field" },
						h("span", { className: "dsr-field__label" }, "技能标识（目录名与 /调用）"),
						h("input", {
							className: "dsr-field__input",
							value: id,
							maxLength: 64,
							placeholder: "留空自动生成，如 skill-20261129-2327",
							onChange: (event) => setId(event.target.value),
						}),
						h(
							"span",
							{ className: `dsr-field__note${idBad ? " dsr-field__note--bad" : ""}` },
							id.trim() === ""
								? "留空则按压缩包文件名生成，生不出英文就用 skill-时间戳"
								: idBad
									? "只能用 a-z 0-9 . _ -，且以字母或数字开头"
									: `调用手势：/${id.trim()}`,
						),
					),
					h(
						"label",
						{ className: "dsr-field" },
						h("span", { className: "dsr-field__label" }, "安装到"),
						h(
							"select",
							{ className: "dsr-field__input", value: source, onChange: (event) => setSource(event.target.value) },
							...options.map((root) => h("option", { key: root.source, value: root.source }, `${root.label}（${root.root}）`)),
						),
					),
					h(
						"label",
						{ className: "dsr-check" },
						h("input", { type: "checkbox", checked: overwrite, onChange: (event) => setOverwrite(event.target.checked) }),
						"覆盖同名技能（已存在时先删掉再装）",
					),
					local === null ? null : h("div", { style: S.errBox }, local),
					props.error === null || props.error === undefined ? null : h("div", { style: S.errBox }, props.error),
					h(
						"div",
						{ style: { ...S.actions, marginTop: 16 } },
						h(
							"button",
							{ type: "button", style: props.busy === true ? S.buttonDisabled : S.buttonPrimary, disabled: props.busy === true, onClick: submit },
							props.busy === true ? "上传中…" : "上传并安装",
						),
						h("button", { type: "button", style: S.button, disabled: props.busy === true, onClick: props.onClose }, "取消"),
					),
				),
			);
		}

		/* ───────────────────────── 主面板 ───────────────────────── */

		function SkillRailPanel(props) {
			const ctx = props?.ctx;
			const serviceOf = (name) => (ctx && typeof ctx.get === "function" ? ctx.get(name) : undefined);
			const sessions = props?.sessions ?? serviceOf("sessions");
			const workspaces = props?.workspaces ?? serviceOf("workspaces");
			const uiWorkspace = props?.uiWorkspace ?? serviceOf("uiWorkspace");
			const layout = serviceOf("layout");

			const sessionList = listSource(sessions);
			const snapshot = useObservable(sessionList, identity);
			const sessionId = react.useMemo(() => mainSessionId(snapshot), [snapshot]);
			const sessionRows = react.useMemo(() => recentSessions(snapshot, 20), [snapshot]);

			const [data, setData] = react.useState(null);
			const [status, setStatus] = react.useState("loading");
			const [error, setError] = react.useState(null);
			const [tick, setTick] = react.useState(0);
			const [query, setQuery] = react.useState("");
			const [scope, setScope] = react.useState("all");
			const [selected, setSelected] = react.useState(null);
			const [doc, setDoc] = react.useState({ status: "idle", skill: null, text: "", error: null });
			const [pending, setPending] = react.useState({});
			const [notice, setNotice] = react.useState(null);
			const [extra, setExtra] = react.useState("");
			const [sending, setSending] = react.useState(false);
			const [expanded, setExpanded] = react.useState(false);
			const [showRaw, setShowRaw] = react.useState(false);
			const [targetId, setTargetId] = react.useState(undefined);
			const [uploadOpen, setUploadOpen] = react.useState(false);
			const [uploadBusy, setUploadBusy] = react.useState(false);
			const [uploadError, setUploadError] = react.useState(null);

			// 目标会话：默认跟随当前会话；用户在下拉里换过就按换的来。
			react.useEffect(() => {
				setTargetId((current) => (current === undefined ? sessionId : current));
			}, [sessionId]);

			const reload = () => setTick((value) => value + 1);

			react.useEffect(() => {
				let alive = true;
				setStatus("loading");
				setError(null);
				postJson(ROUTE_LIST, { sessionId })
					.then((payload) => {
						if (!alive) return;
						setData(payload);
						setStatus("ready");
						setSelected((current) => {
							if (current === null) return null;
							const skills = Array.isArray(payload.skills) ? payload.skills : [];
							const still = skills.find((skill) => skill.name === current.name && skill.source === current.source);
							return still === undefined ? null : { source: still.source, name: still.name };
						});
					})
					.catch((problem) => {
						if (!alive) return;
						setStatus("error");
						setError(problem instanceof Error ? problem.message : String(problem));
					});
				return () => {
					alive = false;
				};
			}, [sessionId, tick]);

			react.useEffect(() => {
				if (selected === null) {
					setDoc({ status: "idle", skill: null, text: "", error: null });
					return undefined;
				}
				let alive = true;
				setDoc({ status: "loading", skill: null, text: "", error: null });
				setShowRaw(false);
				setExpanded(false);
				postJson(ROUTE_READ, { sessionId, source: selected.source, name: selected.name })
					.then((payload) => {
						if (!alive) return;
						setDoc({ status: "ready", skill: payload.skill, text: payload.text, error: null });
					})
					.catch((problem) => {
						if (!alive) return;
						setDoc({ status: "error", skill: null, text: "", error: problem instanceof Error ? problem.message : String(problem) });
					});
				return () => {
					alive = false;
				};
			}, [selected, sessionId, tick]);

			// Esc 关闭详情弹层。
			react.useEffect(() => {
				if (selected === null) return undefined;
				const onKey = (event) => {
					if (event.key === "Escape") setSelected(null);
				};
				window.addEventListener("keydown", onKey);
				return () => window.removeEventListener("keydown", onKey);
			}, [selected]);

			const skills = Array.isArray(data?.skills) ? data.skills : [];
			const roots = Array.isArray(data?.roots) ? data.roots : [];
			const diagnostics = Array.isArray(data?.diagnostics) ? data.diagnostics : [];

			const filtered = react.useMemo(() => {
				const needle = query.trim().toLowerCase();
				return skills.filter((skill) => {
					if (scope !== "all" && skill.scope !== scope) return false;
					if (needle === "") return true;
					return [skill.name, skill.displayName, skill.description, skill.whenToUse].some(
						(field) => typeof field === "string" && field.toLowerCase().includes(needle),
					);
				});
			}, [skills, query, scope]);

			const busy = status === "loading";
			const detail = doc.status === "ready" && doc.skill !== null ? doc.skill : undefined;
			const openSkill = react.useMemo(() => {
				if (selected === null) return undefined;
				if (detail !== undefined && detail.name === selected.name) return detail;
				return skills.find((skill) => skill.name === selected.name && skill.source === selected.source);
			}, [detail, selected, skills]);

			const openSession = (id) => {
				try {
					uiWorkspace?.openSession?.(id);
				} catch {
					/* 打开失败不影响面板 */
				}
				try {
					layout?.selectPanel?.("conversation");
				} catch {
					/* 面板切换失败就留在原地 */
				}
			};

			const toggle = async (skill, next) => {
				const key = `${skill.source}:${skill.name}`;
				if (pending[key] === true) return;
				setPending((current) => ({ ...current, [key]: true }));
				setNotice(null);
				try {
					await postJson(ROUTE_TOGGLE, {
						sessionId,
						source: skill.source,
						name: skill.name,
						enabled: next,
						expectedMtimeMs: skill.mtimeMs,
					});
					setNotice({
						tone: "ok",
						text: next ? `已启用「${skill.name}」：模型可自动调用` : `已停用「${skill.name}」：模型不会自动调用`,
					});
					setTick((value) => value + 1);
				} catch (problem) {
					setNotice({ tone: "err", text: problem instanceof Error ? problem.message : String(problem) });
				} finally {
					setPending((current) => {
						const nextPending = { ...current };
						delete nextPending[key];
						return nextPending;
					});
				}
			};

			// 「打开文件夹」这类轻动作只用浮层 toast 反馈：不插在列表顶部，避免内容跳动。
			const [toast, setToast] = react.useState(null);
			const toastTimer = react.useRef(null);
			const showToast = (tone, text, ms = 2200) => {
				if (toastTimer.current !== null) clearTimeout(toastTimer.current);
				setToast({ tone, text });
				toastTimer.current = setTimeout(() => {
					toastTimer.current = null;
					setToast(null);
				}, ms);
			};
			react.useEffect(() => () => {
				if (toastTimer.current !== null) clearTimeout(toastTimer.current);
			}, []);

			const revealRef = react.useRef(null);
			const reveal = async (skill) => {
				if (revealRef.current === skill.name) return;
				revealRef.current = skill.name;
				try {
					await postJson(ROUTE_REVEAL, { sessionId, source: skill.source, name: skill.name });
					showToast("ok", `已打开「${titleOf(skill)}」的文件夹`);
				} catch (problem) {
					showToast("err", problem instanceof Error ? problem.message : String(problem), 3800);
				} finally {
					revealRef.current = null;
				}
			};

			/** 分组标题上的「打开」：打开技能根目录本身。 */
			const revealRoot = async (group) => {
				try {
					await postJson(ROUTE_REVEAL, { sessionId, source: group.source, root: true });
					showToast("ok", `已打开：${group.root}`);
				} catch (problem) {
					showToast("err", problem instanceof Error ? problem.message : String(problem), 3800);
				}
			};

			const uninstall = async (skill) => {
				const key = `${skill.source}:${skill.name}`;
				if (pending[key] === true) return;
				setPending((current) => ({ ...current, [key]: true }));
				setNotice(null);
				try {
					const payload = await postJson(ROUTE_UNINSTALL, { sessionId, source: skill.source, name: skill.name });
					setSelected((current) => (current !== null && current.name === skill.name && current.source === skill.source ? null : current));
					const where = typeof payload.trashed === "string" ? payload.trashed : "回收目录";
					setNotice({ tone: "ok", text: `已卸载「${skill.name}」：整个目录已移到 ${where}（可原样移回）` });
					setTick((value) => value + 1);
				} catch (problem) {
					setNotice({ tone: "err", text: problem instanceof Error ? problem.message : String(problem) });
				} finally {
					setPending((current) => {
						const nextPending = { ...current };
						delete nextPending[key];
						return nextPending;
					});
				}
			};

			const upload = async (draft) => {
				if (uploadBusy) return;
				setUploadBusy(true);
				setUploadError(null);
				setNotice(null);
				try {
					const base64 = await fileToBase64(draft.file);
					const payload = await postJson(ROUTE_UPLOAD, {
						sessionId,
						source: draft.source,
						name: draft.name,
						id: draft.id,
						fileName: draft.file.name,
						overwrite: draft.overwrite === true,
						data: base64,
					});
					setUploadOpen(false);
					setNotice({
						tone: "ok",
						text: `已安装「${payload.displayName || payload.id}」（标识 ${payload.id}，${payload.files} 个文件）→ ${payload.dir}；调用手势 /${payload.id}`,
					});
					setTick((value) => value + 1);
				} catch (problem) {
					setUploadError(problem instanceof Error ? problem.message : String(problem));
				} finally {
					setUploadBusy(false);
				}
			};

			const send = async () => {
				const skill = openSkill;
				if (sending || skill === undefined) return;
				if (skill.userInvocable === false) {
					setNotice({ tone: "err", text: "这个技能设置了 user-invocable: false，不能手动投用。" });
					return;
				}
				if (!isObject(sessions)) {
					setNotice({ tone: "err", text: "会话服务不可用，无法投用。" });
					return;
				}
				setSending(true);
				setNotice(null);
				try {
					let id = targetId ?? sessionId;
					if (id === undefined) {
						const workspaceId = resolveWorkspaceId(snapshot, listSource(workspaces).getSnapshot());
						if (workspaceId === undefined) throw new Error("没有可用的工作区：先在左侧栏新建一个会话，再回来投用。");
						id = await createSession(sessions, workspaceId);
						setTargetId(id);
					}
					const gesture = gestureOf(skill.name);
					const text = extra.trim() === "" ? gesture : `${gesture} ${extra.trim()}`;
					await sendToSession(sessions, id, text);
					setNotice({ tone: "ok", text: `已发送「${text}」到会话 ${shortId(id)}`, sessionId: id });
					setExtra("");
				} catch (problem) {
					setNotice({ tone: "err", text: problem instanceof Error ? problem.message : String(problem) });
				} finally {
					setSending(false);
				}
			};

			const copy = async (text, what) => {
				const ok = await copyText(text);
				setNotice(ok ? { tone: "ok", text: `已复制${what}：${text}` } : { tone: "err", text: `复制失败，请手动选择：${text}` });
			};

			const diagnosticsBlock = diagnostics.length === 0
				? null
				: h(
					"div",
					{ style: S.warnBox },
					h("div", { style: { fontWeight: 600, marginBottom: 4 } }, "扫描提示"),
					...diagnostics.map((item, index) => h("div", { key: index }, `· ${item.message}`)),
				);

			const groups = react.useMemo(() => groupSkills(skills, filtered, roots), [skills, filtered, roots]);

			const gridBlock = roots.length === 0
				? h(
					"div",
					{ style: S.empty },
					status === "loading"
						? "正在扫描技能…"
						: query.trim() === ""
							? "没有找到技能目录。"
							: "没有匹配的技能。",
				)
				: h(
					"div",
					null,
					...groups.map((group) => h(SkillSection, {
						key: group.source,
						group,
						pending,
						onOpen: (item) => setSelected({ source: item.source, name: item.name }),
						onToggle: toggle,
						onUninstall: uninstall,
						onReveal: reveal,
						onOpenRoot: revealRoot,
					})),
				);

			return h(
				"div",
				{ style: S.root },
				h("style", null, GLOBAL_CSS),
				h(
					"div",
					{ style: S.head },
					h(
						"div",
						{ style: S.headTop },
						h("h1", { style: S.title }, PANEL_LABEL),
						h("span", { style: S.count }, `${filtered.length} / ${skills.length}`),
					),
					h(
						"p",
						{ style: S.headSub },
						sessionId === undefined
							? "当前没有打开的会话：只列出全局技能。开关写回 SKILL.md 的 disable-model-invocation。"
							: "点卡片看详情；胶囊左侧「⋮」里是卸载技能；胶囊开关控制模型是否自动调用该技能（写回 SKILL.md）。",
					),
				),
				h(
					"div",
					{ style: S.toolbar },
					h(
						"button",
						{
							type: "button",
							style: S.buttonPrimary,
							onClick: () => { setUploadError(null); setUploadOpen(true); },
							title: "上传技能压缩包（.zip），技能名可以写中文",
						},
						"⬆ 上传技能",
					),
					h("input", {
						style: S.search,
						type: "search",
						value: query,
						placeholder: "搜索名称 / 描述 / 触发语",
						"aria-label": "搜索技能",
						onChange: (event) => setQuery(event.target.value),
					}),
					h(
						"div",
						{ style: S.segment, role: "group", "aria-label": "范围筛选" },
						...[["all", "全部"], ["global", "全局"], ["project", "项目"]].map(([value, label]) =>
							h(
								"button",
								{
									key: value,
									type: "button",
									style: value === scope ? S.segmentButtonOn : S.segmentButton,
									onClick: () => setScope(value),
								},
								label,
							),
						),
					),
					h(
						"button",
						{ type: "button", style: S.button, onClick: reload, disabled: busy, title: "重新扫描技能目录" },
						busy ? h("span", { className: "dsr-spin", "aria-hidden": "true" }) : "↻ 刷新",
					),
				),
				h(
					"div",
					{ style: S.scroll },
					status === "error"
						? h(
							"div",
							{ style: S.errBox },
							"读不到技能清单：",
							error,
							h("div", { style: { marginTop: 6, color: T.sub } }, "确认插件已装进当前 profile 并刷新页面；路由是 /api/dsh-skill-rail/list。"),
						)
						: null,
					notice === null ? null : h(
						"div",
						{ style: notice.tone === "ok" ? S.okBox : S.errBox },
						notice.text,
						notice.sessionId === undefined
							? null
							: h("button", { type: "button", style: { ...S.link, marginLeft: 8 }, onClick: () => openSession(notice.sessionId) }, "打开这个会话 →"),
					),
					diagnosticsBlock,
					gridBlock,
				),
				h(
					"div",
					{ style: S.foot },
					h("span", null, "dsh-skill-rail"),
					h("span", { style: { opacity: 0.6 } }, "·"),
					h(
						"span",
						{ style: { marginLeft: "auto", opacity: 0.85 } },
						roots.length === 0
							? ""
							: roots.map((root) => `${root.label} ${root.skillCount}`).join(" · "),
					),
				),
				selected !== null && openSkill !== undefined
					? h(SkillDialog, {
						skill: openSkill,
						doc,
						busy: pending[`${openSkill.source}:${openSkill.name}`] === true,
						notice,
						problems: openSkill.problems,
						showRaw,
						expanded,
						extra,
						sending,
						targetId,
						sessionId,
						sessionRows,
						onClose: () => setSelected(null),
						onToggle: toggle,
						onReveal: reveal,
						onReload: reload,
						onCopy: copy,
						onSend: send,
						onOpenSession: openSession,
						onExtraChange: setExtra,
						onTargetChange: setTargetId,
						onToggleRaw: () => setShowRaw((value) => !value),
						onExpand: () => setExpanded(true),
						onCollapse: () => setExpanded(false),
					})
					: null,
				uploadOpen
					? h(UploadDialog, {
						roots,
						defaultSource: "user-dsh",
						busy: uploadBusy,
						error: uploadError,
						onClose: () => {
							if (uploadBusy) return;
							setUploadOpen(false);
							setUploadError(null);
						},
						onSubmit: upload,
					})
					: null,
				toast === null
					? null
					: h("div", { className: `dsr-toast${toast.tone === "err" ? " dsr-toast--err" : ""}`, role: "status" }, toast.text),
			);
		}

		/* ───────────────────────── 注册 ───────────────────────── */

		const inject = ["slots", "sessions", "workspaces", "uiWorkspace"];

		function apply(ctx) {
			try {
				const slots = ctx.get("slots");
				if (slots === undefined) return;

				const panelProps = () => ({
					ctx,
					sessions: ctx.get("sessions"),
					workspaces: ctx.get("workspaces"),
					uiWorkspace: ctx.get("uiWorkspace"),
				});

				// 左栏图标行：id 与 main 槽位的 key 必须一致。
				ctx.effect(
					() => slots.inject("sidebar.panellist", () => slots.register(
						{ name: "sidebar.panellist", id: PANEL_ID, order: PANEL_ORDER, label: PANEL_LABEL },
						SkillIcon,
					)),
					"skill-rail: sidebar entry",
				);

				// 对应的中央面板。
				ctx.effect(
					() => slots.inject("main", () => slots.register(
						{ name: "main", key: PANEL_ID, inject: panelProps },
						SkillRailPanel,
					)),
					"skill-rail: main panel",
				);

				ctx.logger?.info?.("skill-rail: sidebar entry + main panel registered");
			} catch (problem) {
				ctx.logger?.warn?.("skill-rail: apply failed: %s", problem instanceof Error ? problem.message : String(problem));
			}
		}

		exports.apply = apply;
		exports.inject = inject;
		exports.PANEL_ID = PANEL_ID;
		exports.PANEL_ORDER = PANEL_ORDER;
		exports.PANEL_LABEL = PANEL_LABEL;
		exports.internals = {
			parseBlocks,
			groupSkills,
			GROUP_SOURCES,
			mainSessionId,
			recentSessions,
			resolveWorkspaceId,
			listSource,
			gestureOf,
			formatBytes,
			formatShortTime,
			titleOf,
			suggestSkillId,
			SkillIcon,
			Toggle,
			SkillCard,
			SkillSection,
			SkillDialog,
			UploadDialog,
			SkillRailPanel,
			SkillDoc,
		};

		return module.exports;
	},
});
