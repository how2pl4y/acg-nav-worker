import { AuthError, create1017Key } from "./1017k.js";
import { BRAND_SYMBOL_SVG, BRAND_EN_SVG, BRAND_ZH_SVG, SKY_SVG } from "./echo-art.js";

// 标准 admin 组在应用端拥有 links.manage；中心无需额外下发详细权限。
const ADMIN_ACCESS = { role: "admin" };

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;

    // 认证路由优先交给 SDK，避免落入首页。
    if (path === "/auth" || path.startsWith("/auth/")) {
      let response;
      try {
        const key = create1017Key(env);
        response = (await key.handle(request)) || jsonResponse({ error: "Not found" }, 404);
      } catch (error) {
        response = authErrorResponse(error);
      }
      // 浏览器登录/回调错误以应用页面提示，API 保留 SDK 的 JSON 协议。
      if (response.status >= 400 &&
          request.headers.get("Sec-Fetch-Mode") === "navigate" &&
          ["/auth/login", "/auth/callback"].includes(path)) {
        return adminAuthFailure(response, request, "/admin");
      }
      return response;
    }

    if (path === "/api/intro") return claimIntro(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, X-Nav-Token, X-CSRF-Token",
          "Access-Control-Max-Age": "86400",
          "Cache-Control": "no-store",
        },
      });
    }

    if (path === "/settings") return handleAdmin(request, env, true);
    if (path === "/api/custom-links" || path === "/api/display") {
      return handlePersonal(request, env, path);
    }

    if (path === "/admin" || path.startsWith("/admin/")) {
      return handleAdmin(request, env);
    }

    if (path === "/signed-out") {
      return noStoreHtml(authPage("已退出登录", "已退出拾柒遗声管理后台。", true));
    }

    // 旧的人类认证入口已停用，脚本应使用独立的 X-Nav-Token。
    if (path === "/api/login" || path === "/api/logout") {
      return jsonResponse({ error: "请使用 1017K 统一通行证" }, 410);
    }

    if (path === "/api/me") {
      return handleMe(request, env);
    }

    if (path === "/api/links") {
      return handleApiLinks(request, env);
    }

    // 通行证 UI 与公开品牌资源通过静态资源绑定提供服务。
    if (path === "/assets/styles.md" || path === "/assets/1017k-ui.js" || path.startsWith("/assets/echo/")) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response(null, { status: 404 });
    }

    return handleHome(request, env);
  },
};

/* ==================== 配置检查 ==================== */

// KV 未绑定时给出明确提示，而不是抛异常变成 500
function kv(env) {
  const ns = env && env.NAV;
  if (!ns || typeof ns.get !== "function" || typeof ns.put !== "function") return null;
  return ns;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    },
  });
}

function kvMissingResponse() {
  return jsonResponse(
    {
      error: "KV 未绑定",
      hint: "请在 Cloudflare Dashboard → 该 Worker → Settings → 变量和绑定 中添加 KV 命名空间绑定，变量名必须是 NAV。",
    },
    500
  );
}

/* ==================== 通行证及脚本鉴权 ==================== */

function authErrorResponse(error) {
  const code = error instanceof AuthError ? error.code : "unavailable";
  return jsonResponse({ ok: false, error: { code, message: "认证请求未完成" } },
    error instanceof AuthError ? error.status : 503);
}

function noStoreHtml(body, status = 200, sourceHeaders) {
  const headers = new Headers(sourceHeaders);
  headers.delete("Content-Length");
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Pragma", "no-cache");
  return new Response(body, { status, headers });
}

async function handleMe(request, env) {
  if (request.method !== "GET") return jsonResponse({ error: "Method not allowed" }, 405);
  try {
    const key = create1017Key(env);
    const guard = await key.requireUser(request, ADMIN_ACCESS);
    if (!guard.ok) return guard.response;
    return jsonResponse({ username: guard.user.username });
  } catch (error) {
    return authErrorResponse(error);
  }
}

// 独立的机器密钥只用于写入链接 API。不签发会话，不接受旧 Cookie 或密码。
async function validApiToken(request, env) {
  const token = request.headers.get("X-Nav-Token");
  const expected = env.NAV_API_TOKEN;
  if (!/^[A-Za-z0-9_-]{43}$/.test(expected || "") ||
      !/^[A-Za-z0-9_-]{43}$/.test(token || "")) return false;
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([token, expected].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)))
  ));
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function authorizeWrite(request, env) {
  // 显式机器凭据不依赖用户会话，且错误密钥不能回退为浏览器会话。
  if (request.headers.has("X-Nav-Token")) {
    return (await validApiToken(request, env))
      ? null
      : jsonResponse({ error: "API 密钥无效" }, 401);
  }
  try {
    const key = create1017Key(env);
    const guard = await key.requireUser(request, ADMIN_ACCESS);
    if (!guard.ok) return guard.response;
    if (!(await key.verifyCsrf(request))) {
      return key.errorResponse(new AuthError("forbidden"));
    }
    return null;
  } catch (error) {
    return authErrorResponse(error);
  }
}

/* ==================== 工具函数 ==================== */

async function getLinks(env) {
  const ns = kv(env);
  if (!ns) return null;

  const data = await ns.get("links", { type: "json" });
  if (Array.isArray(data)) return data;

  // 兼容 { links: [...] } 这种包装写法，避免误判成「配置丢了」
  if (data && Array.isArray(data.links)) return data.links;

  // 默认链接（首次运行自动写入）
  const defaultLinks = [
    {
      id: crypto.randomUUID(),
      title: "🕊️ 鸽子窝",
      url: "https://github.com/hyp0selenia/acg-nav-worker",
      desc: "咕咕咕",
      icon: "🕊️",
      color: "#000000",
    },
    {
      id: crypto.randomUUID(),
      title: "这是测试",
      url: "https://github.com/hyp0selenia/acg-nav-worker",
      desc: "这是描述",
      icon: "🔗",
      color: "#a78bfa",
    },
  ];
  await ns.put("links", JSON.stringify(defaultLinks));
  return defaultLinks;
}

async function saveLinks(env, links) {
  const ns = kv(env);
  if (!ns) return false;
  await ns.put("links", JSON.stringify(links));
  return true;
}

// <input type="color"> 只接受 #rrggbb，非法值会让保存时静默改色
function normalizeColor(value, fallback = "#a78bfa") {
  if (/^#[0-9a-fA-F]{6}$/.test(String(value || ""))) return String(value);
  // 传入的兜底值也可能是历史脏数据，兜不住就退回默认色
  if (/^#[0-9a-fA-F]{6}$/.test(String(fallback || ""))) return String(fallback);
  return "#a78bfa";
}

function str(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

/* ==================== API ==================== */

async function handleApiLinks(request, env) {
  if (!kv(env)) return kvMissingResponse();

  // 公开读取
  if (request.method === "GET") {
    const links = await getLinks(env);
    return jsonResponse(links || []);
  }

  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  // 人类写入必须验证应用管理组及同源 CSRF，机器写入验证独立密钥。
  const denied = await authorizeWrite(request, env);
  if (denied) return denied;

  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return jsonResponse({ error: "请求格式错误" }, 400);
  }

  const body = await request.json().catch(() => null);
  const result = changeLinks(await getLinks(env), request.method, body);
  if (result.links) await saveLinks(env, result.links);
  return jsonResponse(result.data, result.status);
}

function safeUrl(value) {
  try {
    return ["http:", "https:"].includes(new URL(value, "https://nav.invalid/").protocol);
  } catch { return false; }
}

function canCustomize(user) {
  return user?.role === "user" || user?.role === "admin";
}

function account(env, user) {
  return env.DAILY_INTRO.get(env.DAILY_INTRO.idFromName(user.id));
}

async function handlePersonal(request, env, path) {
  const display = path === "/api/display";
  if (!(display ? ["PUT"] : ["POST", "PUT", "DELETE", "PATCH"]).includes(request.method)) {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }
  try {
    const key = create1017Key(env);
    const guard = await key.requireUser(request);
    if (!guard.ok) return guard.response;
    if (!canCustomize(guard.user) || !(await key.verifyCsrf(request))) {
      return key.errorResponse(new AuthError("forbidden"));
    }
    const body = await request.json().catch(() => null);
    const store = account(env, guard.user);
    if (display) {
      if (typeof body?.official !== "boolean" || typeof body?.custom !== "boolean" ||
          !(body.official || body.custom)) return jsonResponse({ error: "请至少选择一组卡片" }, 400);
      await store.setDisplay(body.official, body.custom);
      return jsonResponse({ success: true });
    }
    const result = await store.editLinks(request.method, body);
    return jsonResponse(result.data, result.status);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export function changeLinks(links, method, body) {
  const failure = (data, status) => ({ data, status });
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return failure({ error: "请求格式错误" }, 400);
  }
  if (method === "POST") {
    const newLink = {
      id: crypto.randomUUID(),
      title: str(body.title) || "未命名",
      url: str(body.url) || "#",
      desc: str(body.desc),
      icon: str(body.icon) || "🔗",
      color: normalizeColor(body.color),
    };
    if (!safeUrl(newLink.url)) return failure({ error: "链接格式错误" }, 400);
    links.push(newLink);
    return { links, data: newLink, status: 201 };
  }

  // 排序：只接收「id 顺序」数组，不重新上传链接内容
  if (method === "PATCH") {
    const order = body && body.order;
    if (!Array.isArray(order)) {
      return failure({ error: "order 必须是 id 数组" }, 400);
    }

    const byId = new Map(links.map((l) => [l.id, l]));

    // 必须与现有链接一一对应，否则宁可拒绝也不要把链接搞丢
    if (order.length !== links.length || new Set(order).size !== order.length) {
      return failure({ error: "排序数据与当前链接不一致，请刷新页面后重试" }, 409);
    }
    const reordered = [];
    for (const id of order) {
      const l = byId.get(id);
      if (!l) {
        return failure({ error: "排序数据与当前链接不一致，请刷新页面后重试" }, 409);
      }
      reordered.push(l);
    }

    return { links: reordered, data: { success: true, order } };
  }

  if (method === "PUT") {
    const idx = links.findIndex((l) => l.id === body.id);
    if (idx === -1) return failure({ error: "链接不存在（可能已被删除）" }, 404);

    const patch = {};
    for (const field of ["title", "url", "desc", "icon", "color"]) {
      if (typeof body[field] === "string") patch[field] = body[field];
    }
    if (patch.url !== undefined && !safeUrl(patch.url)) return failure({ error: "链接格式错误" }, 400);
    if (patch.color !== undefined) patch.color = normalizeColor(patch.color, links[idx].color);
    links[idx] = { ...links[idx], ...patch };
    return { links, data: links[idx] };
  }

  if (method === "DELETE") {
    links = links.filter((l) => l.id !== body.id);
    return { links, data: { success: true } };
  }

  return failure({ error: "Method not allowed" }, 405);
}

/* ==================== 站点与样式 ==================== */

const PAGE_TITLE = "遺聲·拾柒 丨 ECHO #1017";
const SITE_WORDMARK = BRAND_ZH_SVG.replace("0 0 427 128", "136 31 270 64")
  .replace('class="hero-art"', 'width="64" height="16"');
const BRAND_NAME = "拾柒遗声 · ECHO #1017";
const BRAND_TIP = `<span class="brand-tip" aria-hidden="true">${PAGE_TITLE}</span>`;
const BRAND_LINK = `<a class="brand" href="/" aria-label="${BRAND_NAME}，返回首页">${BRAND_EN_SVG}${BRAND_TIP}</a>`;
const FAVICON = `data:image/svg+xml,${encodeURIComponent(BRAND_SYMBOL_SVG)}`;
const BRAND_HEAD = `<link rel="icon" type="image/svg+xml" href="${FAVICON}">
  <link rel="preload" href="/assets/echo/fonts/wenkai-400-ui.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/assets/echo/fonts/wenkai-500-ui.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/assets/echo/fonts/fonts.css">`;

// 全站共用的品牌颜色、字体、背景与交互样式。
const APP_CSS = `
:root {
  color-scheme: light;
  --bg1: #fdf3f9;
  --bg2: #f6f0fc;
  --bg3: #edf0fc;
  --surface: rgba(255, 255, 255, .93);
  --surface-solid: #ffffff;
  --surface-2: #fbf2f9;
  --border: #e9dff1;
  --border-strong: #d8c8e7;
  --text: #342d48;
  --muted: #665f79;
  --faint: #756b88;
  --ink: #8251b8;
  --ink2: #69419a;
  --accent: #9f64e8;
  --accent-soft: #f6ecff;
  --danger: #c0392b;
  --danger-soft: #fdf1f0;
  --ok: #0f7a4d;
  --radius: 11px;
  --radius-lg: 18px;
  --shadow-sm: 0 1px 2px rgba(167, 139, 250, .10);
  --shadow: 0 2px 6px rgba(167, 139, 250, .10), 0 16px 32px -18px rgba(167, 139, 250, .45);
  --font: "LXGW WenKai", "PingFang SC", "Microsoft YaHei", serif;
  --mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  min-height: 100vh;
  isolation: isolate;
  background: linear-gradient(145deg, var(--bg1) 0%, var(--bg2) 48%, var(--bg3) 100%);
  color: var(--text);
  font-family: var(--font);
  font-size: 16px;
  line-height: 1.6;
  font-synthesis: none;
  -webkit-font-smoothing: antialiased;
}
.sky-decoration {
  position: fixed; inset: 0; z-index: -1; width: 100%; height: 100%;
  pointer-events: none; overflow: hidden;
}
a { color: inherit; }
h1, h2, h3 { margin: 0; font-weight: 500; letter-spacing: -.01em; line-height: 1.25; }
p { margin: 0; }
input, button, textarea { font: inherit; color: inherit; }
:focus-visible { outline: 2px solid #79aacf; outline-offset: 2px; border-radius: 8px; }

.shell { position: relative; max-width: 992px; margin: 0 auto; padding: 0 24px 56px; }
main { padding-top: 30px; }

/* 顶栏 */
.topbar {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  height: 64px; border-bottom: 1px solid var(--border);
}
.brand { display: inline-flex; align-items: center; min-width: 0; text-decoration: none; border-radius: 8px; }
.brand svg { display: block; width: clamp(162px, 52vw, 214px); max-width: 100%; height: auto; }
.brand, .hero-title { position: relative; }
.brand-tip {
  position: absolute; z-index: 2; left: calc(100% + 8px); top: 50%;
  display: inline-flex; align-items: center; gap: 8px;
  padding: 6px 13px; border: 1px solid #dfd9f7; border-radius: 999px;
  background: linear-gradient(110deg, #f5fcff, #fff 48%, #faf4ff);
  box-shadow: 0 4px 14px #a78bfa26; color: #58547a;
  font: 500 14px/1.45 var(--font); letter-spacing: .02em; white-space: nowrap;
  pointer-events: none; visibility: hidden; opacity: 0; transform: translateY(-50%);
}
.brand-tip::before {
  content: ""; width: 12px; height: 12px;
  background: linear-gradient(135deg, #329fc4, #bd8aef);
  clip-path: polygon(50% 0, 63% 37%, 100% 50%, 63% 63%, 50% 100%, 37% 63%, 0 50%, 37% 37%);
}
@media (prefers-reduced-motion: no-preference) {
  .brand-tip { transition: opacity .16s ease, visibility .16s; }
}
@media (hover: hover) and (pointer: fine) {
  :is(.brand, .hero-title):hover > .brand-tip {
    visibility: visible; opacity: 1; transition-delay: .25s;
  }
}
.brand:focus-visible > .brand-tip { visibility: visible; opacity: 1; }
@media (max-width: 680px) {
  .brand-tip { left: 0; top: calc(100% + 4px); transform: none; }
  .hero-title .brand-tip { top: auto; bottom: calc(100% + 2px); }
}
.topbar-link, .topbar-user {
  font-size: 16px; color: var(--muted); text-decoration: none;
  padding: 8px 12px; border-radius: 999px; border: 1px solid transparent;
}
.topbar-link:hover { color: var(--text); background: rgba(255, 255, 255, .75); }
.topbar-user {
  display: inline-flex; align-items: center; gap: 7px;
  border-color: var(--border); background: var(--surface);
}
.topbar-user b { color: var(--text); font-weight: 500; }
.topbar-actions { display: flex; align-items: center; gap: 8px; }

/* 排版 */
.eyebrow {
  display: inline-block;
  font-size: 11.5px; font-weight: 500; letter-spacing: .1em; text-transform: uppercase;
  color: var(--ink);
  background: rgba(255, 255, 255, .7);
  border: 1px solid var(--border);
  border-radius: 999px; padding: 3px 11px; margin-bottom: 12px;
}
.display {
  font-size: clamp(26px, 3.4vw, 33px);
  background: linear-gradient(92deg, var(--ink) 0%, var(--ink2) 100%);
  -webkit-background-clip: text; background-clip: text;
  -webkit-text-fill-color: transparent; color: transparent;
  /* 兜底：不支持 background-clip:text 的浏览器仍然看得见文字 */
  display: inline-block;
}
.lede { color: var(--muted); margin-top: 8px; max-width: 48ch; font-size: 16px; }

/* 首页品牌与卡片 */
.hero { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
.hero-title { width: min(256px, 100%); line-height: 1; }
.hero-title svg { display: block; width: 100%; height: auto; }
.hero .lede { margin: 3px 0 0 0; font-size: 18px; }
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; margin-top: 32px; }
.card {
  position: relative; overflow: hidden;
  display: flex; align-items: center; gap: 12px; min-height: 82px;
  padding: 13px 15px 13px 18px;
  background: var(--surface); border: 1px solid rgba(255, 255, 255, .85);
  border-radius: var(--radius-lg); text-decoration: none;
  box-shadow: 0 3px 8px rgba(151, 100, 200, .09), 0 12px 22px -20px rgba(151, 100, 200, .42);
  transition: transform .18s ease, box-shadow .18s ease, border-color .18s ease;
}
.card::before {
  content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 5px;
  background: linear-gradient(180deg, #c993f7, #9f64e8);
}
.card:hover { transform: translateY(-2px); box-shadow: var(--shadow); border-color: #fff; }
.card:active { transform: translateY(-1px); }
.card-icon {
  flex: none; width: 44px; height: 44px; border-radius: 13px;
  display: grid; place-items: center; font-size: 22px; line-height: 1;
  background: color-mix(in srgb, var(--accent) 13%, #fff);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 20%, transparent);
}
.card-body { min-width: 0; flex: 1; display: flex; flex-direction: column; }
.card-title { font-size: 18px; font-weight: 500; overflow-wrap: anywhere; line-height: 1.5; }
.card-meta { font-size: 14px; color: var(--muted); overflow-wrap: anywhere; line-height: 1.5; }
.card-arrow { flex: none; width: 17px; height: 17px; color: #b181df; transition: transform .18s ease; }
.card:hover .card-arrow { color: #8552bb; transform: translateX(2px); }
@media (max-width: 760px) {
  .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hero .lede { font-size: 16px; }
}
@media (max-width: 540px) {
  .shell { padding-right: 18px; padding-left: 18px; }
  .grid { grid-template-columns: 1fr; margin-top: 24px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; }
  .card:hover, .card:active, .card:hover .card-arrow { transform: none; }
}

/* 空状态 */
.empty {
  grid-column: 1 / -1; text-align: center; padding: 44px 24px;
  border: 1.5px dashed var(--border-strong); border-radius: var(--radius-lg);
  background: rgba(255, 255, 255, .6);
}
.empty-title { font-weight: 500; font-size: 14.5px; }
.empty-desc { color: var(--muted); font-size: 13px; margin-top: 3px; }
.empty-desc a { color: var(--ink); }

/* 页脚 */
.footer {
  display: flex; align-items: center; gap: 9px;
  margin-top: 52px; padding-top: 18px; border-top: 1px solid var(--border);
  font-size: 14px; color: var(--muted);
}

/* 表单 */
.field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.field label { font-size: 12px; font-weight: 600; color: var(--muted); }
.input {
  width: 100%; padding: 8px 11px; background: var(--surface-solid);
  border: 1px solid var(--border-strong); border-radius: var(--radius);
  font-size: 14px; transition: border-color .15s ease, box-shadow .15s ease;
}
.input::placeholder { color: var(--faint); }
.input:hover { border-color: var(--faint); }
.input:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px rgba(168, 85, 247, .15); }

/* 按钮 */
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  padding: 8px 14px; border-radius: 999px; border: 1px solid transparent;
  font-size: 13.5px; font-weight: 600; cursor: pointer; text-decoration: none;
  white-space: nowrap;
  transition: background .15s ease, border-color .15s ease, color .15s ease, opacity .15s ease, transform .15s ease;
}
.btn:disabled { opacity: .5; cursor: not-allowed; }
.btn-primary { background: linear-gradient(92deg, var(--ink), var(--ink2)); color: #fff; box-shadow: 0 8px 18px -10px rgba(167, 139, 250, .9); }
.btn-primary:hover:not(:disabled) { transform: translateY(-1px); }
.btn-ghost { background: rgba(255, 255, 255, .86); border-color: var(--border-strong); color: var(--muted); }
.btn-ghost:hover:not(:disabled) { color: var(--ink); border-color: var(--ink); background: #fff; }
.btn-quiet { background: transparent; color: var(--muted); padding: 6px 10px; font-size: 13px; }
.btn-quiet:hover:not(:disabled) { background: rgba(168, 85, 247, .10); color: var(--ink2); }
.btn-danger { background: transparent; color: var(--faint); padding: 6px 10px; font-size: 13px; }
.btn-danger:hover:not(:disabled) { background: var(--danger-soft); color: var(--danger); }
.btn-block { width: 100%; }

/* 提示条 */
.alert {
  display: none; gap: 8px; align-items: flex-start;
  padding: 9px 12px; border-radius: var(--radius); font-size: 13px; line-height: 1.5;
  background: var(--danger-soft); color: var(--danger); border: 1px solid #f6d5d0;
}
.alert.show { display: flex; }

/* toast */
.toast {
  position: fixed; left: 50%; top: 22px; z-index: 50;
  transform: translate(-50%, -10px);
  display: flex; align-items: center; gap: 8px;
  padding: 10px 16px; border-radius: 999px;
  background: linear-gradient(92deg, var(--ink), var(--ink2)); color: #fff; font-size: 13.5px;
  box-shadow: 0 12px 28px -12px rgba(167, 139, 250, .9); opacity: 0; pointer-events: none;
  transition: opacity .2s ease, transform .2s ease; max-width: min(90vw, 420px);
}
.toast.show { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
.toast button { border: 0; background: transparent; color: inherit; cursor: pointer; font-size: 18px; }
.toast-error { background: var(--danger); }
`;

/* ==================== 首页 ==================== */

// 把域名当作副标题，比 emoji + 大片渐变克制得多
function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (err) {
    return "";
  }
}

// Shift UTC+8 back four hours so the day changes at 04:00 Beijing time.
export function introDay(now) {
  return Math.floor((now + 4 * 3600000) / 86400000);
}

async function claimIntro(request, env) {
  const reply = (play, status = 200) => Response.json({ play }, {
    status, headers: { "Cache-Control": "private, no-store" },
  });
  if (request.method !== "POST") return reply(false, 405);
  if (request.headers.get("Origin") !== new URL(request.url).origin ||
      request.headers.get("X-Intro") !== "1") return reply(false, 403);
  try {
    const user = await create1017Key(env).getUser(request);
    if (!user) return reply(false, 401);
    return reply(await env.DAILY_INTRO.get(env.DAILY_INTRO.idFromName(user.id)).claim());
  } catch {
    return reply(false, 503);
  }
}

async function handleHome(request, env) {
  const hasSession = /(?:^|;\s*)__Host-1017s=/.test(request.headers.get("Cookie") || "");
  let user, preferences;
  if (hasSession) {
    try {
      user = await create1017Key(env).getUser(request);
      if (canCustomize(user)) preferences = await account(env, user).cards();
    } catch { /* 认证或个人存储暂不可用时，仍可浏览公开导航。 */ }
  }
  const links = preferences?.official === false ? [] : (await getLinks(env)) || [];
  if (preferences?.custom) links.push(...preferences.links);

  const cards = links
    .map((l) => {
      const host = hostOf(l.url);
      return `
      <a class="card" href="${escapeHtml(safeUrl(l.url) ? l.url : "#")}" target="_blank" rel="noopener noreferrer">
        <span class="card-icon" style="--accent:${escapeHtml(normalizeColor(l.color))}">${escapeHtml(l.icon || "🔗")}</span>
        <span class="card-body">
          <span class="card-title">${escapeHtml(l.title)}</span>
          <span class="card-meta">${escapeHtml(l.desc || host || l.url)}</span>
        </span>
        <svg class="card-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </a>`;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${PAGE_TITLE}</title>
  ${BRAND_HEAD}
  <style>${APP_CSS}
    html {
      -webkit-touch-callout: none;
      -webkit-user-select: none;
      user-select: none;
    }


    #echo-intro {
      position:fixed; inset:0; margin:0; padding:0; border:0;
      width:100%; height:100%; max-width:none; max-height:none;
      background:transparent; overflow:hidden; cursor:pointer;
    }
    #echo-intro[open] { display:flex; align-items:center; justify-content:center }
    #echo-intro::backdrop { background:transparent }
    #echo-intro .paper { position:absolute; inset:0; background:#fbfcfd }
    #echo-intro img { position:relative; width:100%; height:100%; display:block; transform-origin:50% 50% }
    #echo-intro button {
      position:absolute; right:max(12px,env(safe-area-inset-right));
      top:max(10px,env(safe-area-inset-top)); background:transparent;
      padding:12px 16px; color:#647786; cursor:pointer;
      border:none; font:13px var(--font);
    }
    @media (max-width:560px), (max-height:560px) {
      /* 放大透明画布的短边，保持字标居中。位移和缩放由归位动画独占。 */
      #echo-intro { height:100dvh; overflow:clip }
      #echo-intro img {
        flex:none; width:clamp(100%,560px,142%); height:clamp(100%,560px,142%);
        max-width:none; max-height:none;
      }
      #echo-intro button {
        min-height:48px; min-width:64px; font-size:15px;
        top:calc(6px + env(safe-area-inset-top,0px));
        right:calc(6px + env(safe-area-inset-right,0px));
      }
    }
    #echo-intro button:focus-visible { outline:none; text-decoration:underline; text-underline-offset:5px; text-decoration-color:#afc2cd }
    /* 保留标题的布局尺寸，整个移动过程中只显示动画里的标志。 */
    #echo-intro[open] ~ .shell { visibility:hidden }
    @keyframes echo-enter {
      from { opacity:0; visibility:hidden }
      to { opacity:1; visibility:visible }
    }
    @media (prefers-reduced-motion: no-preference) {
      .shell.echo-arrived :is(.topbar, .lede, .grid > *, .footer) {
        animation:echo-enter .36s cubic-bezier(.22,.61,.36,1) var(--enter-delay, 0ms) backwards;
      }
      .shell.echo-arrived .card:focus-visible { animation:none }
    }
    #echo-intro { touch-action:none; overscroll-behavior:contain }
  </style>
  <script>
    document.addEventListener("contextmenu", (event) => event.preventDefault());
    document.addEventListener("copy", (event) => event.preventDefault());
  </script>
</head>
<body>
  <dialog id="echo-intro" aria-label="拾柒遗声">
    <span class="paper" aria-hidden="true"></span>
    <img alt="" draggable="false" fetchpriority="high">
    <button type="button" aria-label="跳过开场动画">跳过</button>
  </dialog>
  <script>
    (() => {
      const box = document.getElementById("echo-intro");
      const image = box.querySelector("img");
      const motion = matchMedia("(prefers-reduced-motion: reduce)");
      const key = "echo:intro:signature";
      if (!box.showModal || !image.animate || motion.matches || location.hash || document.hidden) return box.remove();
      let guest = !${hasSession};
      try { if (guest && sessionStorage.getItem(key)) return box.remove(); }
      catch { return box.remove(); }

      let timer, flight;
      function end() {
        clearTimeout(timer);
        image.onload = image.onerror = null;
        if (flight) flight.onfinish = null;
        removeEventListener("pagehide", end);
        removeEventListener("resize", retarget);
        motion.removeEventListener("change", end);
        if (box.open) box.close();
        box.remove();
      }
      function finishLanding() {
        if (!box.open) return;
        const shell = document.querySelector(".shell");
        const cards = shell.querySelectorAll(".grid > *");
        const step = Math.min(85, 1000 / Math.max(1, cards.length - 1));
        cards.forEach((card, index) => {
          card.style.setProperty("--enter-delay", (110 + index * step) + "ms");
        });
        shell.querySelector(".footer").style.setProperty("--enter-delay", (110 + cards.length * step) + "ms");
        // 同一帧完成标题交接。卡片在延迟期间保持不可见。
        shell.classList.add("echo-arrived");
        end();
      }
      function landingFrames() {
        // 画布始终居中。用未变换的布局尺寸计算比例，避免旋转屏幕时重复缩放。
        const frame = box.getBoundingClientRect();
        const ctm = document.querySelector(".hero-art")?.getScreenCTM();
        const scale = Math.min(image.clientWidth / 704, image.clientHeight / 708);
        if (!ctm?.a || !scale) return null;
        const center = new DOMPoint(208.5,64).matrixTransform(ctm);
        const dx = center.x - frame.left - frame.width/2;
        const dy = center.y - frame.top - frame.height/2;
        return [
          {transform:"translate(0px,0px) scale(1)"},
          {transform:"translate("+dx+"px,"+dy+"px) scale("+(ctm.a/scale)+")"}
        ];
      }
      function retarget() {
        const frames = landingFrames();
        if (frames && flight.effect?.setKeyframes) flight.effect.setKeyframes(frames);
        else end();
      }
      function land() {
        const frames = landingFrames();
        if (!frames) return end();
        timer = setTimeout(end, 1500);
        flight = image.animate(frames,
          {duration:620, easing:"cubic-bezier(.63,0,.17,1)", fill:"forwards"}
        );
        addEventListener("resize", retarget);
        flight.onfinish = finishLanding;
        box.querySelector(".paper").animate([{opacity:1}, {opacity:0}],
          {duration:460, delay:120, easing:"ease", fill:"forwards"});
        box.querySelector("button").animate([{opacity:1}, {opacity:0}],
          {duration:120, fill:"forwards"});
      }
      box.onclick = box.oncancel = end;
      image.onerror = end;
      image.onload = () => {
        clearTimeout(timer);
        if (guest) { try { sessionStorage.setItem(key, "seen"); } catch {} }
        timer = setTimeout(land, 1850);
      };
      addEventListener("pagehide", end);
      motion.addEventListener("change", end);
      box.showModal();
      timer = setTimeout(end, 1100);
      async function start() {
        if (!guest) {
          const response = await fetch("/api/intro", {
            method: "POST", headers: { "X-Intro": "1" }, cache: "no-store"
          });
          if (response.status === 401) {
            guest = true;
            if (sessionStorage.getItem(key)) return end();
          }
          else if (!response.ok || !(await response.json()).play) return end();
        }
        if (!box.open || document.hidden || location.hash || motion.matches) return end();
        image.src = "/assets/echo/intro.svg?v=4";
      }
      start().catch(end);
    })();
  </script>
  ${SKY_SVG}
  <div class="shell">
    <div class="topbar">
      ${BRAND_LINK}
      <a class="topbar-link" href="/settings">${canCustomize(user) ? "设置" : "登录"}</a>
    </div>

    <main>
      <div class="hero">
        <h1 class="hero-title">${BRAND_ZH_SVG}${BRAND_TIP}</h1>
        <p class="lede">来自另一条时间线的信号，已成功接收。</p>
      </div>

      <div class="grid">
        ${
          cards ||
          `<div class="empty">
            <p class="empty-title">还没有添加链接</p>
            <p class="empty-desc"><a href="/settings">管理链接</a></p>
          </div>`
        }
      </div>
    </main>

    <footer class="footer">
      <span>${links.length} 个信号节点</span>
    </footer>
  </div>
</body>
</html>`;

  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* ==================== 管理后台 ==================== */

// 后台样式：同一套设计变量，桌面用表格、窄屏用卡片，避免横向滚动
const ADMIN_CSS = `
.display-options, .edit-options { display:flex; gap:16px; align-items:center; flex-wrap:wrap; }
.display-options { padding:16px 18px; font-size:14px; }
.display-options label { display:flex; align-items:center; gap:6px; cursor:pointer; }
.display-options input { width:17px; height:17px; accent-color:var(--ink); }
.display-options button { margin-left:auto; }
.edit-options { margin-top:24px; gap:8px; }
.edit-options + .panel { margin-top:12px; }

.panel {
  margin-top: 24px; background: var(--surface);
  border: 1px solid rgba(255, 255, 255, .85); border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm); overflow: hidden;
  backdrop-filter: blur(10px);
}
.panel-head {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 14px 18px; border-bottom: 1px solid var(--border);
}
.panel-head > div { min-width: 0; }
.panel-head h2 { font-size: 14.5px; }
.panel-head p { font-size: 12.5px; color: var(--muted); margin-top: 1px; }
.count {
  flex: none; white-space: nowrap;
  font-size: 12px; font-weight: 600; color: var(--ink2); background: var(--accent-soft);
  border: 1px solid var(--border); border-radius: 999px; padding: 2px 10px;
}
table { width: 100%; border-collapse: collapse; }
thead th {
  padding: 9px 14px; text-align: left; font-size: 11.5px; font-weight: 600;
  letter-spacing: .04em; text-transform: uppercase; color: var(--faint);
  background: var(--surface-2); border-bottom: 1px solid var(--border); white-space: nowrap;
}
tbody td { padding: 9px 14px; border-bottom: 1px solid var(--border); vertical-align: middle; }
tbody tr:last-child td { border-bottom: 0; }
tbody tr:hover { background: #fffaff; }

/* 排序 */
.drag-cell { width: 108px; }
.drag-cell .row-actions { gap: 1px; }
.drag-handle {
  cursor: grab; user-select: none; color: var(--faint); font-size: 16px;
  line-height: 1; padding: 6px 5px; border-radius: 7px;
}
.drag-handle:hover { color: var(--accent); background: rgba(168, 85, 247, .1); }
.drag-handle:active { cursor: grabbing; }
.icon-btn {
  border: 0; background: transparent; cursor: pointer; line-height: 1;
  color: var(--muted); font-size: 11px; padding: 8px 9px; border-radius: 7px;
}
.icon-btn:hover:not(:disabled) { color: var(--ink); background: rgba(236, 72, 153, .12); }
.icon-btn:disabled { opacity: .22; cursor: not-allowed; }
tr.dragging { opacity: .45; }
tr.drop-above td { box-shadow: inset 0 2px 0 0 var(--accent); }
tr.drop-below td { box-shadow: inset 0 -2px 0 0 var(--accent); }

/* 排序未保存时的浮动提示条 */
.order-bar {
  position: fixed; left: 50%; bottom: 22px; z-index: 60;
  transform: translate(-50%, 12px);
  display: none; align-items: center; gap: 12px;
  padding: 10px 12px 10px 18px; border-radius: 999px;
  background: var(--surface-solid); border: 1px solid var(--border-strong);
  box-shadow: var(--shadow); font-size: 13.5px; color: var(--text);
  transition: opacity .2s ease, transform .2s ease;
}
.order-bar.show { display: flex; }
.order-bar b { color: var(--ink); }
.order-bar .btn { padding: 6px 14px; font-size: 13px; }
td.col-actions { white-space: nowrap; text-align: right; }
.cell-input { padding: 7px 9px; font-size: 13.5px; }
.icon-cell { width: 62px; }
.icon-cell .cell-input { text-align: center; padding: 7px 4px; font-size: 16px; }
.color-cell { width: 46px; }
input[type="color"] {
  width: 34px; height: 32px; padding: 2px; cursor: pointer;
  border: 1px solid var(--border-strong); border-radius: 9px; background: var(--surface-solid);
}
.row-actions { display: inline-flex; gap: 2px; }
.empty-row { padding: 34px 18px; text-align: center; color: var(--muted); font-size: 13.5px; }

.add-form { padding: 18px; border-top: 1px solid var(--border); background: rgba(251, 242, 249, .7); }
.add-grid { display: grid; grid-template-columns: 64px 1.1fr 1.4fr 1fr 52px auto; gap: 10px; align-items: end; }
.add-grid .field label { font-size: 11.5px; }

@media (max-width: 900px) {
  .add-grid { grid-template-columns: 1fr 1fr; }
  .add-grid .field-wide { grid-column: 1 / -1; }
}
@media (max-width: 760px) {
  .shell { padding: 0 16px 40px; }
  main { padding-top: 26px; }
  thead { display: none; }
  table, tbody { display: block; }
  tbody tr {
    display: grid; grid-template-columns: 1fr 1fr; gap: 11px 12px;
    padding: 14px 16px; border-bottom: 1px solid var(--border);
  }
  tbody tr:last-child { border-bottom: 0; }
  tbody tr:hover { background: transparent; }
  tbody td { display: block; padding: 0; border: 0; min-width: 0; }
  tbody td::before {
    content: attr(data-label); display: block;
    font-size: 11px; letter-spacing: .04em; text-transform: uppercase;
    color: var(--faint); margin-bottom: 3px;
  }
  /* 图标做成小尺寸，和标题同一行，不会撑出一大块空白
     （只作用于表格行，新增表单里的图标框保持正常宽度） */
  .icon-cell { grid-column: 1 / -1; }
  .icon-cell::before { display: none; }
  tbody .icon-cell .cell-input {
    width: 46px; text-align: center; font-size: 15px; padding: 6px 4px;
  }
  .color-cell { grid-column: auto; }
  /* 排序独占一行，放在卡片顶部右侧好点按。
     必须清掉桌面端的固定宽度，否则这一格只有 108px 宽。 */
  .drag-cell { grid-column: 1 / -1; width: auto; }
  .drag-cell::before { display: none; }
  .drag-cell .row-actions { justify-content: flex-end; }
  .drag-handle { font-size: 18px; padding: 6px 8px; }
  .icon-btn { font-size: 13px; padding: 8px 12px; }
  .col-actions { grid-column: 1 / -1; padding-top: 3px; }
  .col-actions::before { display: none; }
  .row-actions { display: flex; gap: 8px; }
  .row-actions .btn {
    flex: 1; justify-content: center;
    border: 1px solid var(--border-strong); background: var(--surface); color: var(--muted);
  }
  .row-actions .btn-danger { color: var(--danger); border-color: #f0d2cd; }
  .add-grid { grid-template-columns: 1fr 1fr; }
  .add-grid .field-wide { grid-column: 1 / -1; }
  .topbar-user { display: none; }
  .display { font-size: 24px; }
  /* 窄屏放不下长说明，只留一句 */
  .panel-head p { display: none; }
}
`;

const ADMIN_JS = `
const toastEl = document.getElementById("toast");
const toastMessage = document.getElementById("toast-message");
let toastTimer = null;
function hideToast() {
  toastEl.className = "toast";
  clearTimeout(toastTimer);
}
document.getElementById("toast-close").addEventListener("click", hideToast);
function toast(text, isError) {
  toastMessage.textContent = text;
  toastEl.className = "toast show" + (isError ? " toast-error" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 4000);
}

async function responseData(res) {
  if (res.status === 401) {
    toast("登录已过期，正在跳转通行证…", true);
    setTimeout(() => location.replace(location.pathname + location.search), 900);
    throw new Error("unauthorized");
  }
  let body = null;
  try { body = await res.json(); } catch (err) {}
  if (!res.ok) {
    const messages = {
      403: "当前账号无权限或身份校验失败，请刷新页面",
      429: "操作过于频繁，请稍后重试",
      503: "认证服务暂时不可用，请稍后重试",
    };
    throw new Error(messages[res.status] ||
      (typeof body?.error === "string" ? body.error : body?.error?.message) ||
      ("HTTP " + res.status));
  }
  return body;
}

// 写操作使用当前应用会话及 SDK 生成的 CSRF 令牌。
async function api(method, data, path) {
  let csrf, res;
  try {
    csrf = await fetch("/auth/csrf", { cache: "no-store", credentials: "same-origin" });
  } catch (err) {
    throw new Error("网络错误，请重试");
  }
  const { data: { csrfToken } } = await responseData(csrf);
  try {
    res = await fetch(path || document.getElementById("tbody").dataset.api, {
      method: method,
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify(data),
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch (err) {
    throw new Error("网络错误，请重试");
  }
  return responseData(res);
}

document.getElementById("display-options").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const official = form.elements.official.checked;
  const custom = form.elements.custom.checked;
  if (!official && !custom) return toast("请至少选择一组卡片", true);
  const fields = Array.from(form.elements);
  fields.forEach(field => field.disabled = true);
  try {
    await api("PUT", { official, custom }, "/api/display");
    toast("首页显示已保存");
  } catch (err) {
    toast(err.message, true);
  } finally {
    fields.forEach(field => field.disabled = false);
  }
});

document.querySelectorAll(".btn-save").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const row = btn.closest("tr");
    btn.disabled = true;
    try {
      await api("PUT", {
        id: row.dataset.id,
        icon: row.querySelector(".icon-input").value,
        title: row.querySelector(".title-input").value,
        url: row.querySelector(".url-input").value,
        desc: row.querySelector(".desc-input").value,
        color: row.querySelector(".color-input").value,
      });
      toast("已保存");
    } catch (err) {
      if (err.message !== "unauthorized") toast("保存失败：" + err.message, true);
    }
    btn.disabled = false;
  });
});

document.querySelectorAll(".btn-del").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const row = btn.closest("tr");
    const title = row.querySelector(".title-input").value;
    if (!confirm("确定删除「" + title + "」？")) return;
    btn.disabled = true;
    try {
      await api("DELETE", { id: row.dataset.id });
      row.remove();
      toast("已删除");
    } catch (err) {
      if (err.message !== "unauthorized") toast("删除失败：" + err.message, true);
      btn.disabled = false;
    }
  });
});

const addBtn = document.getElementById("btn-add");
addBtn.addEventListener("click", async () => {
  const val = (id) => document.getElementById(id).value;
  const data = {
    icon: val("new-icon") || "🔗",
    title: val("new-title").trim(),
    url: val("new-url").trim(),
    desc: val("new-desc").trim(),
    color: val("new-color"),
  };
  if (!data.title || !data.url) {
    toast("标题和链接不能为空", true);
    return;
  }
  addBtn.disabled = true;
  try {
    await api("POST", data);
    location.reload();
  } catch (err) {
    if (err.message !== "unauthorized") toast("添加失败：" + err.message, true);
    addBtn.disabled = false;
  }
});

/* ==================== 排序（拖拽 / 上移下移） ==================== */

const tbody = document.getElementById("tbody");
const orderBar = document.getElementById("order-bar");
let orderDirty = false;

function rowsInOrder() {
  return [...tbody.querySelectorAll("tr[data-id]")];
}

function markOrderDirty() {
  orderDirty = true;
  orderBar.classList.add("show");
  syncMoveButtons();
}

function syncMoveButtons() {
  // 只按顺序控制按钮可用性，不改动行内容，避免覆盖用户正在编辑的输入
  const rows = rowsInOrder();
  rows.forEach((row, i) => {
    const up = row.querySelector(".btn-up");
    const down = row.querySelector(".btn-down");
    if (up) up.disabled = i === 0;
    if (down) down.disabled = i === rows.length - 1;
  });
}

function moveRow(row, delta) {
  const rows = rowsInOrder();
  const i = rows.indexOf(row);
  const j = i + delta;
  if (i === -1 || j < 0 || j >= rows.length) return;
  if (delta < 0) tbody.insertBefore(row, rows[j]);
  else tbody.insertBefore(rows[j], row);
  markOrderDirty();
  row.scrollIntoView({ block: "nearest" });
}

function currentOrder() {
  return rowsInOrder().map((r) => r.dataset.id);
}

async function saveOrder() {
  const btn = document.getElementById("btn-order-save");
  btn.disabled = true;
  try {
    await api("PATCH", { order: currentOrder() });
    orderDirty = false;
    orderBar.classList.remove("show");
    toast("顺序已保存");
  } catch (err) {
    if (err.message !== "unauthorized") toast("保存顺序失败：" + err.message, true);
  }
  btn.disabled = false;
  syncMoveButtons();
}

tbody.addEventListener("click", (e) => {
  const up = e.target.closest(".btn-up");
  const down = e.target.closest(".btn-down");
  if (up) moveRow(up.closest("tr"), -1);
  else if (down) moveRow(down.closest("tr"), 1);
});

document.getElementById("btn-order-save").addEventListener("click", saveOrder);
document.getElementById("btn-order-cancel").addEventListener("click", () => location.reload());

// 键盘也能排序：聚焦某行输入后按 Alt + ↑/↓
tbody.addEventListener("keydown", (e) => {
  if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
  const row = e.target.closest("tr");
  if (!row) return;
  e.preventDefault();
  moveRow(row, e.key === "ArrowUp" ? -1 : 1);
  // 移动后把焦点还给同一行里对应的输入框，方便连续调整
  const cls = [...e.target.classList].find((c) => c.endsWith("-input"));
  if (cls) {
    const again = row.querySelector("." + cls);
    if (again) again.focus();
  }
});

// 拖拽排序（鼠标）：用事件委托，行是渲染时生成的
let dragRow = null;
tbody.addEventListener("dragstart", (e) => {
  const handle = e.target.closest(".drag-handle");
  if (!handle) {
    e.preventDefault();
    return;
  }
  dragRow = handle.closest("tr");
  dragRow.classList.add("dragging");
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", dragRow.dataset.id || "");
  }
});
tbody.addEventListener("dragover", (e) => {
  if (!dragRow) return;
  const over = e.target.closest("tr");
  if (!over || over === dragRow) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  const rect = over.getBoundingClientRect();
  const after = e.clientY > rect.top + rect.height / 2;
  rowsInOrder().forEach((r) => r.classList.remove("drop-above", "drop-below"));
  over.classList.add(after ? "drop-below" : "drop-above");
});
tbody.addEventListener("drop", (e) => {
  if (!dragRow) return;
  const over = e.target.closest("tr");
  if (!over || over === dragRow) return;
  e.preventDefault();
  const rect = over.getBoundingClientRect();
  const after = e.clientY > rect.top + rect.height / 2;
  tbody.insertBefore(dragRow, after ? over.nextSibling : over);
  markOrderDirty();
});
tbody.addEventListener("dragend", () => {
  if (dragRow) dragRow.classList.remove("dragging");
  rowsInOrder().forEach((r) => r.classList.remove("drop-above", "drop-below"));
  dragRow = null;
});

syncMoveButtons();

`;


// 登录浮层专用样式：沿用同一套设计变量，保持全站观感一致
const AUTH_CSS = `
.auth-wrap { min-height: 100vh; display: grid; place-items: center; padding: 24px; }
.auth-card {
  width: 100%; max-width: 376px; background: var(--surface);
  border: 1px solid rgba(255, 255, 255, .9); border-radius: 22px;
  box-shadow: var(--shadow); padding: 28px;
  backdrop-filter: blur(12px);
}
.auth-head { display: flex; align-items: center; gap: 12px; margin-bottom: 22px; }
.auth-mark { flex: none; width: 48px; height: 48px; display: block; }
.auth-head h1 {
  font-size: 16px;
  background: linear-gradient(92deg, var(--ink), var(--ink2));
  -webkit-background-clip: text; background-clip: text;
  -webkit-text-fill-color: transparent; color: transparent;
  display: inline-block;
}
.auth-head p { font-size: 12.5px; color: var(--muted); margin-top: 1px; }
.auth-form { display: flex; flex-direction: column; gap: 14px; }
.auth-foot {
  margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border);
  display: flex; justify-content: space-between; align-items: center;
  font-size: 12.5px; color: var(--faint);
}
.auth-foot a { color: var(--muted); text-decoration: none; }
.auth-foot a:hover { color: var(--ink); }
`;

function authPage(title, message, login = false, returnTo = "/admin", account = false) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${PAGE_TITLE}</title>
  ${BRAND_HEAD}
  <meta name="robots" content="noindex">
  <style>${APP_CSS}${AUTH_CSS}</style>
  <script type="module" src="/assets/1017k-ui.js"></script>
</head>
<body>
  ${SKY_SVG}
  <div class="auth-wrap">
    <div class="auth-card">
      <div class="auth-head">
        ${BRAND_SYMBOL_SVG}
        <div><h1>${escapeHtml(title)}</h1><p>${SITE_WORDMARK}</p></div>
      </div>
      <div class="auth-form">
        <p>${escapeHtml(message)}</p>
        ${login ? `<key1017-login-button theme="light" return-to="${escapeHtml(returnTo)}"></key1017-login-button>` : ""}
        ${account ? `<key1017-account theme="light" return-to="/admin"></key1017-account>` : ""}
      </div>
      <div class="auth-foot"><a href="/">← 返回首页</a></div>
    </div>
  </div>
</body>
</html>`;
}

function adminAuthFailure(response, request, returnTo) {
  if (response.status === 303) return response;
  const url = new URL(request.url);
  const messages = {
    400: ["身份验证失败", "请从应用正式 HTTPS 地址访问管理后台。"],
    401: ["登录管理后台", "请使用 1017K 统一通行证登录。"],
    403: ["无管理权限", "请联系管理员为当前账号授予导航管理权限。"],
    429: ["登录次数过多", "请稍后重试。"],
    503: ["认证服务不可用", "请稍后重试或联系管理员检查认证配置。"],
  };
  const [title, message] = messages[response.status] || ["身份验证失败", "请稍后重试。"];
  return noStoreHtml(
    authPage(title, message, response.status === 401, returnTo ?? url.pathname + url.search, response.status === 403),
    response.status,
    response.headers
  );
}

async function handleAdmin(request, env, settings = false) {
  if (request.method !== "GET") return jsonResponse({ error: "Method not allowed" }, 405);
  let guard;
  try {
    const key = create1017Key(env);
    guard = await key.requireUser(request, { ...(settings ? {} : ADMIN_ACCESS), mode: "page" });
    if (guard.ok && !canCustomize(guard.user)) throw new AuthError("forbidden");
  } catch (error) {
    return adminAuthFailure(authErrorResponse(error), request);
  }
  if (!guard.ok) return adminAuthFailure(guard.response, request);

  const admin = guard.user.role === "admin";
  const custom = settings && (!admin || new URL(request.url).searchParams.get("edit") !== "official");
  const prefs = env.DAILY_INTRO ? await account(env, guard.user).cards() : { official: true, custom: false, links: [] };
  const links = custom ? prefs.links : (await getLinks(env)) || [];

  const rows = links
    .map(
      (l, i) => `
        <tr data-id="${escapeHtml(l.id)}" draggable="false">
          <td class="drag-cell" data-label="排序">
            <span class="row-actions">
              <span class="drag-handle" draggable="true" title="拖动排序" aria-hidden="true">⠿</span>
              <button class="icon-btn btn-up" type="button" title="上移" aria-label="上移">▲</button>
              <button class="icon-btn btn-down" type="button" title="下移" aria-label="下移">▼</button>
            </span>
          </td>
          <td class="icon-cell" data-label="图标">
            <input class="input cell-input icon-input" type="text" value="${escapeHtml(l.icon || "🔗")}" aria-label="图标">
          </td>
          <td data-label="标题">
            <input class="input cell-input title-input" type="text" value="${escapeHtml(l.title)}" aria-label="标题">
          </td>
          <td data-label="链接">
            <input class="input cell-input url-input" type="text" value="${escapeHtml(l.url)}" aria-label="链接">
          </td>
          <td data-label="描述">
            <input class="input cell-input desc-input" type="text" value="${escapeHtml(l.desc || "")}" aria-label="描述">
          </td>
          <td class="color-cell" data-label="颜色">
            <input type="color" class="color-input" value="${escapeHtml(normalizeColor(l.color))}" aria-label="颜色">
          </td>
          <td class="col-actions" data-label="操作">
            <span class="row-actions">
              <button class="btn btn-quiet btn-save" type="button">保存</button>
              <button class="btn btn-danger btn-del" type="button">删除</button>
            </span>
          </td>
        </tr>`
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${PAGE_TITLE}</title>
  ${BRAND_HEAD}
  <meta name="robots" content="noindex">
  <style>${APP_CSS}${ADMIN_CSS}</style>
  <script type="module" src="/assets/1017k-ui.js"></script>
</head>
<body>
  ${SKY_SVG}
  <div class="shell">
    <div class="topbar">
      ${BRAND_LINK}
      <span class="topbar-actions">
        <a class="topbar-link" href="/">返回首页</a>
        <key1017-account theme="light" compact></key1017-account>
      </span>
    </div>

    <main>
      <p class="eyebrow">设置</p>
      <h1 class="display">管理链接</h1>
      <p class="lede">选择首页要显示的卡片，可同时显示两组。显示设置仅对自己生效。</p>

      <form id="display-options" class="panel display-options">
        <strong>首页显示</strong>
        <label><input type="checkbox" name="official" ${prefs.official ? "checked" : ""}>官方卡片</label>
        <label><input type="checkbox" name="custom" ${prefs.custom ? "checked" : ""}>自定义卡片</label>
        <button type="submit" class="btn btn-primary">保存显示设置</button>
      </form>

      ${admin ? `<nav class="edit-options" aria-label="选择编辑对象">
        <a class="btn ${custom ? "btn-primary" : "btn-ghost"}" href="/settings">自定义卡片</a>
        <a class="btn ${custom ? "btn-ghost" : "btn-primary"}" href="/settings?edit=official">官方卡片</a>
      </nav>` : ""}
      <section class="panel">
        <div class="panel-head">
          <div>
            <h2>${custom ? "自定义卡片 · 仅自己可见" : "官方卡片 · 修改将影响所有使用者"}</h2>
            <p>修改后点击该行的「保存」，拖动手柄或使用 ▲▼ 排序。</p>
          </div>
          <span class="count">${links.length} 条</span>
        </div>

        <table>
          <thead>
            <tr>
              <th>排序</th><th>图标</th><th>标题</th><th>链接</th><th>描述</th><th>颜色</th><th style="text-align:right">操作</th>
            </tr>
          </thead>
          <tbody id="tbody" data-api="${custom ? "/api/custom-links" : "/api/links"}">
${rows || `<tr><td class="empty-row" colspan="7">还没有链接，用下面的表单添加第一条。</td></tr>`}
          </tbody>
        </table>

        <div class="add-form">
          <div class="add-grid">
            <div class="field">
              <label for="new-icon">图标</label>
              <input class="input" id="new-icon" type="text" value="🔗" style="text-align:center">
            </div>
            <div class="field">
              <label for="new-title">标题</label>
              <input class="input" id="new-title" type="text" placeholder="网站名称">
            </div>
            <div class="field field-wide">
              <label for="new-url">链接</label>
              <input class="input" id="new-url" type="text" placeholder="https://example.com" spellcheck="false">
            </div>
            <div class="field">
              <label for="new-desc">描述</label>
              <input class="input" id="new-desc" type="text" placeholder="可选">
            </div>
            <div class="field">
              <label for="new-color">颜色</label>
              <input type="color" id="new-color" value="#a78bfa">
            </div>
            <div class="field">
              <button class="btn btn-primary" type="button" id="btn-add">添加</button>
            </div>
          </div>
        </div>
      </section>
    </main>
  </div>

  <div class="order-bar" id="order-bar" role="status" aria-live="polite">
    <span>顺序已调整，<b>还没保存</b></span>
    <button class="btn btn-ghost" type="button" id="btn-order-cancel">还原</button>
    <button class="btn btn-primary" type="button" id="btn-order-save">保存顺序</button>
  </div>
  <div class="toast" id="toast" role="status" aria-live="polite"><span id="toast-message"></span><button id="toast-close" type="button" aria-label="关闭提示">×</button></div>
  <script>${ADMIN_JS}</script>
</body>
</html>`;

  return noStoreHtml(html);
}
