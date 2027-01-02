/*
 * Isolated workerd integration test. Uses real Worker service and KV bindings,
 * plus a local AuthService fixture. No live KV or central deployment is contacted.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";

const localPath = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const secret = () => randomBytes(32).toString("base64url");

test("workerd resolves AuthService, KV and the shipped UI asset", async () => {
  const appOrigin = "https://nav.test";
  const authOrigin = "https://key.test";
  const appSecret = secret();
  const session = secret();
  const userToken = secret();
  const machineToken = secret();
  const mf = new Miniflare({
    workers: [
      {
        name: "anime-nav",
        scriptPath: localPath("worker-adapter.js"),
        modules: true,
        modulesRules: [{ type: "ESModule", include: ["**/*.js"] }],
        compatibilityDate: "2024-09-23",
        compatibilityFlags: ["nodejs_compat"],
        bindings: {
          APP_ID: "acg-nav",
          APP_ORIGIN: appOrigin,
          AUTH_ORIGIN: authOrigin,
          APP_SECRET: appSecret,
          TX_SECRET: secret(),
          NAV_API_TOKEN: machineToken,
        },
        assets: {
          directory: localPath("../public"),
          binding: "ASSETS",
          routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true },
        },
        durableObjects: { DAILY_INTRO: { className: "DailyIntro", useSQLite: true } },
        kvNamespaces: ["NAV"],
        serviceBindings: { AUTH: { name: "1017-key", entrypoint: "AuthService" } },
      },
      {
        name: "1017-key",
        scriptPath: localPath("auth-fixture.js"),
        modules: true,
        modulesRules: [{ type: "ESModule", include: ["**/*.js"] }],
        compatibilityDate: "2024-09-23",
        bindings: { APP_SECRET: appSecret, SESSION_TOKEN: session, USER_TOKEN: userToken },
      },
    ],
  });
  try {
    const fetch = (path, init = {}) => mf.dispatchFetch(appOrigin + path, {
      ...init, headers: init.headers,
    });
    const cookie = "__Host-1017s=" + session;
    const authHeaders = { cookie };
    const claim = () => fetch("/api/intro", {
      method: "POST", headers: { cookie, origin: appOrigin, "X-Intro": "1" },
    }).then(async response => {
      assert.equal(response.status, 200);
      return (await response.json()).play;
    });
    const plays = await Promise.all(Array.from({ length: 8 }, claim));
    assert.equal(plays.filter(Boolean).length, 1);
    assert.equal(await claim(), false);
    const homepage = await fetch("/");
    assert.equal(homepage.status, 200);
    const homepageHtml = await homepage.text();
    assert.match(homepageHtml, /<svg class="sky-decoration"/);
    for (const weight of [400, 500]) {
      const file = `/assets/echo/fonts/wenkai-${weight}-ui.woff2`;
      assert.ok(homepageHtml.includes(file));
      const response = await fetch(file);
      assert.equal(response.status, 200);
      const bytes = await response.arrayBuffer();
      assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), "wOF2");
      assert.ok(bytes.byteLength < 200_000);
    }
    const logo = await fetch("/assets/echo/logo/1017-echo-unified-bilingual.svg");
    assert.equal(logo.status, 200);
    assert.match(logo.headers.get("content-type"), /svg/);
    const stylesheet = await fetch("/assets/echo/fonts/fonts.css");
    assert.equal(stylesheet.status, 200);
    assert.match(await stylesheet.text(), /LXGW WenKai/);
    const font = await fetch("/assets/echo/fonts/wenkai-400-common.woff2");
    assert.equal(font.status, 200);
    assert.equal(new TextDecoder().decode((await font.arrayBuffer()).slice(0, 4)), "wOF2");

    const asset = await fetch("/assets/1017k-ui.js");
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get("content-type"), /javascript/);
    assert.match(await asset.text(), /customElements.define/);

    const anonymous = await fetch("/admin", { headers: { "x-test-fetch-mode": "navigate" }, redirect: "manual" });
    assert.equal(anonymous.status, 303);
    assert.match(anonymous.headers.get("location"), /^https:\/\/key\.test\/authorize\?/);
    const me = await (await fetch("/auth/me", { headers: authHeaders })).json();
    assert.equal(me.data.user.username, "local-admin");
    const admin = await fetch("/admin", { headers: authHeaders });
    assert.equal(admin.status, 200);
    assert.match(await admin.text(), /key1017-account/);
    const csrf = (await (await fetch("/auth/csrf", { headers: authHeaders })).json()).data.csrfToken;

    const userHeaders = { cookie: "__Host-1017s=" + userToken };
    const page = async (path, headers) => (await fetch(path, { headers })).text();
    const userCsrf = (await (await fetch("/auth/csrf", { headers: userHeaders })).json()).data.csrfToken;
    const write = (path, method, body, admin = false) => fetch(path, {
      method, body: JSON.stringify(body),
      headers: { ...(admin ? authHeaders : userHeaders), origin: appOrigin,
        "Content-Type": "application/json", "X-CSRF-Token": admin ? csrf : userCsrf },
    });
    const custom = "/api/custom-links";
    const display = "/api/display";
    const link = { title: "私有链接", url: "https://example.org" };
    assert.match(await page("/", userHeaders), />设置<\/a>/);
    const settings = await page("/settings?edit=official", userHeaders);
    assert.match(settings, /管理链接/);
    assert.match(settings, /data-api="\/api\/custom-links"/);
    assert.doesNotMatch(settings, /选择编辑对象/);
    new Function(settings.split("<script>").pop().split("</script>")[0]);
    assert.match(await page("/settings?edit=official", authHeaders), /data-api="\/api\/links"/);
    assert.equal((await write("/api/links", "POST", link)).status, 403);
    assert.equal((await fetch(custom, { method: "POST", headers: userHeaders })).status, 403);
    assert.equal((await write(display, "PUT", { official: false, custom: false })).status, 400);
    const first = await write(custom, "POST", link);
    assert.equal(first.status, 201);
    const privateId = (await first.json()).id;
    assert.doesNotMatch(await page("/", userHeaders), /私有链接/);
    assert.equal((await write(display, "PUT", { official: false, custom: true })).status, 200);
    assert.match(await page("/", userHeaders), /私有链接/);
    assert.doesNotMatch(await page("/", userHeaders), /鸽子窝/);
    assert.doesNotMatch(await page("/settings", authHeaders), /私有链接/);
    assert.doesNotMatch(await page("/api/links"), /私有链接/);
    assert.equal((await write(custom, "PUT", { id: privateId, title: "越权" }, true)).status, 404);
    assert.equal((await write(custom, "POST", { ...link, title: "管理员私人" }, true)).status, 201);
    assert.equal((await write(display, "PUT", { official: true, custom: true }, true)).status, 200);
    const both = await page("/", authHeaders);
    assert.match(both, /管理员私人/);
    assert.match(both, /鸽子窝/);
    assert.doesNotMatch(await page("/"), /管理员私人|私有链接/);
    assert.equal((await write(custom, "PUT", { id: privateId, title: "已修改" })).status, 200);
    assert.equal((await write(custom, "PATCH", { order: [privateId] })).status, 200);
    assert.match(await page("/", userHeaders), /已修改/);
    assert.equal((await write(custom, "DELETE", { id: privateId })).status, 200);
    assert.doesNotMatch(await page("/", userHeaders), /已修改|管理员私人/);

    const post = (headers) => fetch("/api/links", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ title: "workerd test", url: "https://example.com", color: "#aabbcc" }),
    });
    assert.equal((await post(authHeaders)).status, 403);
    const created = await post({ ...authHeaders, origin: appOrigin, "X-CSRF-Token": csrf });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    const stored = await (await fetch("/api/links")).json();
    assert.ok(stored.some((link) => link.id === id && link.color === "#aabbcc"));

    const removed = await fetch("/api/links", {
      method: "DELETE",
      headers: { "Content-Type": "application/json", "X-Nav-Token": machineToken },
      body: JSON.stringify({ id }),
    });
    assert.equal(removed.status, 200);
    assert.ok(!(await (await fetch("/api/links")).json()).some((link) => link.id === id));
    assert.equal((await fetch("/api/login", { method: "POST" })).status, 410);
  } finally {
    await mf.dispose();
  }
});
