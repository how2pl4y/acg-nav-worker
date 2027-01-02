# 拾柒遗声 · ECHO #1017

基于 Cloudflare Workers + KV 的轻量级个人导航页面。

官方卡片公开访问，个人设置通过 **1017K 统一通行证** 登录。支持链接新增、编辑、删除及拖动排序。

## Echo #1017 客户端

[下载 Android APK](https://github.com/how2pl4y/acg-nav-worker/releases/latest/download/Echo1017.apk) · [下载 Windows x64 EXE](https://github.com/how2pl4y/acg-nav-worker/releases/latest/download/Echo1017.exe) · [源码与构建说明](client/README.md)

两个平台各下载一个文件即可，无需解压。Windows 需要 WebView2 Runtime。Android 从 0.3.0 起更换签名，旧版用户请先保存所需数据，再卸载旧版安装新版。卸载会清除应用本地数据。

## 一键部署到 Cloudflare

1. Fork 或直接使用本仓库。
2. 打开 [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Connect to Git**，选择本仓库并部署 Worker。
3. 在部署前完成下述 KV、1017K 应用登记和运行配置。

### ① 绑定 KV

在 Worker 的 **Settings → Bindings** 添加 KV Namespace，变量名为 `NAV`。已部署的站点继续使用原 KV Namespace 和 `links` 数据，无须迁移或重新初始化。

保留 `wrangler.toml` 中的 Worker 名称 `acg-nav-worker`。如首次部署使用自己的 KV Namespace，请更新配置中的 ID。

### ② 在 1017K 认证中心登记应用

由认证中心管理员在「服务管理」中登记应用，并将管理权限授予指定账号。

| 登记字段 | 值 |
| --- | --- |
| 应用标识（APP_ID） | `acg-nav` |
| 显示名称 | 拾柒遗声 |
| 服务首页 | `https://www.10171017.xyz/` |
| 回调地址 | `https://www.10171017.xyz/auth/callback` |
| 业务角色 | `user`、`admin` |
| 业务功能权限（应用端映射） | `admin` → `links.manage`，中心详细权限可留空 |

请使用正式 HTTPS 域名，回调地址必须与 SDK 生成的地址完全一致。应用角色与中心全局管理员身份分别授权。中心按新版标准组规范授予 `admin` 组即可；中心详细权限项可留空。

本应用只有一个共享的链接集合，没有独立用户空间、租户或账号记录。原先环境变量中的用户名不参与中心账号映射，中心管理员应明确授权现有站点的管理者。所有获授权管理员共同管理原有链接。

### ③ 配置业务 Worker

`wrangler.toml` 已填写 拾柒遗声的生产域名和认证中心地址。Fork 到其他站点时，请同步修改域名、Worker 名称、KV ID 及中心应用登记。

| 名称 | 类型 | 值 |
| --- | --- | --- |
| `APP_ID` | Variable | `acg-nav`，与中心登记一致 |
| `APP_ORIGIN` | Variable | `https://www.10171017.xyz` |
| `AUTH_ORIGIN` | Variable | `https://key.10171017.xyz` |
| `AUTH` | Service Binding | 中心 Worker `1017-key` 的命名入口 `AuthService` |
| `APP_SECRET` | Secret | 与中心登记时使用的应用密钥一致 |
| `TX_SECRET` | Secret | 独立的随机事务密钥 |
| `NAV_API_TOKEN` | Secret（可选） | 外部脚本管理链接的独立密钥 |

`APP_SECRET`、`TX_SECRET` 和可选的 `NAV_API_TOKEN` 均使用互相独立的 32 字节随机 base64url（无填充，43 字符）。需要生成新的密钥时，可在终端分别运行：

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

通过 Dashboard 的 **Settings → Variables and Secrets** 添加 Secret，或者使用 Wrangler 的 `wrangler secret put APP_SECRET` 等命令。中心生成的应用密钥须与 Worker 的 APP_SECRET 完全一致。

`AUTH` 命名 Service Binding 已在 `wrangler.toml` 中定义。如果中心 Worker 名称不同，请同步调整。

在正式环境验收新登录与脚本调用后，可删除旧的 `ADMIN_USERNAME` 和 `ADMIN_PASSWORD` 配置。旧登录端点现在返回 410，旧 Cookie 和原会话令牌均已失效。

## 后台使用

- 首页右上角点击「管理」，通过 1017K 统一通行证登录。
- 改内容后点该行的「保存」。
- 拖行首的 ⠿ 手柄，或用 ▲ / ▼ 按钮调顺序。也可以聚焦某行的输入框后按 `Alt + ↑/↓`。顺序有改动时在底部点「保存顺序」一次即可，也可以点「还原」。
- 右上角的通行证账号菜单可管理账号、切换已授权应用、退出当前应用或请求全局退出。

首页与后台都按保存后的顺序渲染。

## 路由与权限

| 路由 | 原鉴权 | 适配后要求 | 资源 |
| --- | --- | --- | --- |
| 首页 / | 公开 | 公开 | 共享链接 |
| GET /api/links | 公开 | 公开 | 共享链接 |
| GET /settings | — | `user`、`admin` | 管理链接 |
| PUT /api/display | — | 同上 + CSRF | 个人首页显示设置 |
| POST、PUT、DELETE、PATCH /api/custom-links | — | 同上 + CSRF | 本人的自定义卡片 |
| GET /admin 及子路径 | 用户名密码会话 | `admin`（应用端映射 `links.manage`） | 共享链接及管理界面 |
| GET /api/me | 用户名密码会话 | `admin`（应用端映射 `links.manage`） | 当前管理员的用户名 |
| POST /api/links（新增） | 会话 Cookie 或 X-Nav-Token | `admin`（应用端映射 `links.manage`）+ CSRF，或独立机器密钥 | 共享链接 |
| PUT /api/links（编辑） | 同上 | 同上 | 共享链接 |
| DELETE /api/links（删除） | 同上 | 同上 | 共享链接 |
| PATCH /api/links（排序） | 同上 | 同上 | 共享链接 |
| /auth/* | 无 | SDK 处理登录、回调、账号、CSRF 和退出 | 当前应用的中心会话 |
| /signed-out | 无 | 公开 | 退出提示 |
| /api/login、/api/logout | 旧登录/退出 | 410，使用 /auth/* | — |
| /assets/1017k-ui.js | 无 | 公开静态资源 | 通行证 UI 模块 |
| /assets/echo/* | 无 | 公开静态资源 | 品牌、背景与本地字体 |

访客默认浏览官方卡片。登录后，应用角色为 `user` 或 `admin` 的账户可从右上角「设置」进入「管理链接」，勾选一组或两组卡片并保存。两组同时显示时，官方链接排在前面。官方卡片全站共享，沿用 NAV 的 links 键，仅管理员和原有机器密钥可修改。每个账户只有一组自定义卡片，名称固定。个人链接和显示设置保存在 acg-nav 的 DAILY_INTRO SQLite Durable Object 的 cards 表中，按服务端验证的用户 ID 隔离。公开接口始终只返回官方链接。浏览器写入校验会话、角色和同源 CSRF。

## 脚本调用 API

外部自动化可以继续使用 `X-Nav-Token` 请求头，并在 Worker 单独设置可选的 `NAV_API_TOKEN` Secret。将现有脚本更新为使用该密钥：

```bash
curl -s -X POST https://你的导航域名/api/links \
     -H "X-Nav-Token: $NAV_API_TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{"title":"新链接","url":"https://example.com"}'
```

脚本密钥只允许对共享链接执行新增、编辑、删除和排序，具有与原脚本写入相同的业务操作范围。它无法登录后台或获得通行证会话。通过轮换或移除此 Secret 管理机器授权，未配置时脚本认证关闭。

## 本地开发与测试

```bash
npm install
npm run dev
```

Worker 使用 SDK 的 HTTPS origin 和 Secure Cookie 约束。调试真实通行证登录需要匹配登记地址的 HTTPS 开发环境和可连接的 AuthService；仅浏览首页可使用本地 KV。

直接运行测试即可验证业务逻辑及本地 workerd 的 Service Binding、KV 和静态资源：

```bash
npm test
npm run test:live
npx wrangler deploy --dry-run
```

测试使用隔离的 KV 和模拟 AuthService，不需要生产密钥或中心网络连接。真实中心上线前还需确认生产 HTTPS 域名、中心应用授权、登录回调以及退出和撤销权限的实际表现。

### SDK 版本

服务端 `src/1017k.js` 基于 1017K v1 SDK。浏览器模块 `public/assets/1017k-ui.js` 已更新头像复用、弹出菜单定位和打开时机。

### 品牌资源

最终 Logo 使用设计包原始 SVG 的路径和渐变，随星空装饰一同内联渲染。卡片直接显示原有 `icon` 字段中的 Emoji 或自定义图标文本，原始图标与颜色数据继续支持编辑。霞鹜文楷 v1.530 Regular/Medium 使用本地 WOFF2，按首屏常用 UI 字符、其他常用字、扩展字及补充平面分包，首页优先下载小字库，其他字按需加载，保留源字体 Unicode 覆盖和 OFL 许可（`public/assets/echo/fonts/OFL.txt`）。

---
## AI
100% AI Generated
