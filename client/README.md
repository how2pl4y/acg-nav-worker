# ECHO #1017 · 0.4.0

使用 PowerShell 7.4 运行 ./build.ps1 Windows 或 ./build.ps1 Android，默认同时编译。交付目录为上一级 outputs，客户端只需本平台的一个文件。请在升级前退出旧版 Windows 应用。

Windows 使用 Rust x86_64-pc-windows-msvc、Visual Studio C++ Build Tools 和 Windows SDK。静态链接 C 运行库和 WebView2Loader。需要系统 WebView2 Runtime 及网络。网页配置位于 android/assets/config.json。

Android 需要 JDK 21、Gradle 8.11.1 和 Android SDK 35（设置 ANDROID_HOME）。网页配置位于 android/src/main/assets/config.json。修改网址时同步修改两端。debug 后缀 .fixture 仅用于测试单选、多选及下载，不应用于分发。release 版本包名 io.github.how2pl4y.echo1017，更新时递增 versionCode 并保留签名。

## Android 正式签名

换电脑只需备份 `D:\dev\Echo1017\` 中的 **`echo.p12` 和 `password.txt`**。两者放在一起就能使用签名私钥，请使用受保护的存储介质，勿上传到 GitHub、Actions 或 Release。

| 文件 | 用途 |
| --- | --- |
| `echo.p12` | 原始签名密钥库，包含别名为 `echo` 的私钥和证书。请保留它以便用户覆盖安装。 |
| `password.txt` | 密钥库的明文密码，UTF-8 单行，仅恢复时读取。 |
| `echo.cer` | 从密钥库导出的公钥证书，构建时用于核对 APK 签名。 |
| `password.dpapi` | 为当前 Windows 用户加密的密码，供 `build.ps1` 使用。 |

### 换机恢复

1. 将 `echo.p12` 和 `password.txt` 复制到新电脑的 `D:\dev\Echo1017\`。
2. 用将来构建 APK 的 Windows 用户打开 PowerShell 7.4 或更高版本，在仓库的 `client` 目录运行以下命令。

```powershell
.\restore-signing.ps1
```

脚本会验证密码和私钥，补齐 `echo.cer`，并重新生成 `password.dpapi`。若已有证书与密钥库不匹配，脚本会停止。核对输出的证书 SHA-256 与 1017-key 的 `assetlinks.json` 一致后，即可运行 `.\build.ps1 Android`。使用原证书无需修改线上指纹。

如使用其他目录，恢复和构建时都传入相同的 `-SigningDir`。日常构建不读取 `password.txt`，可在确认备份有效后将明文密码移至安全的离线存储。

## 项目说明

Windows 窗口运行代码基于 web2exe 9f5c16e1673fb9fb2ba149fe7e5a69cfe6d43612，保留原项目的许可及署名。图标使用 how2pl4y/acg-nav-worker 源码中的标志。Android 使用独立的 Java WebView 客户端。网站登录和通行密钥取决于服务端和设备。Android 下载使用系统文档选择器，网页生成文件需保持页面打开，下载过程中请勿退出。下载菜单显示系统下载目录，也可以在文件管理器查看选定的其他目录。

## 0.4.0 工具栏与通知

从左到右为返回、前进、首页、刷新、下载、检查更新。Android 加载时刷新变为停止，最右侧铃铛管理后台提醒。两端均由用户点击检查更新，读取 GitHub 最新正式版的 client-vX.Y.Z 标签，确认后交给系统浏览器下载对应附件。请保留 Echo1017.apk 与 Echo1017.exe 文件名。

在 Android 客户端登录 chat.10171017.xyz，点击铃铛开启提醒，允许通知。部分系统还需手动放行自启动和后台运行。低优先级常驻通知显示连接状态，消息使用系统默认通知声音。点击消息打开会话。关闭提醒会停止服务和开机恢复。应用复用本站的 1017K 会话，独立于网页通知偏好。断网、强行停止、系统省电或会话过期期间可能漏收，重连不补发历史通知。

[客户端下载](https://how2pl4y.github.io/acg-nav-worker/) · [Android](https://how2pl4y.github.io/acg-nav-worker/Echo1017.apk) · [Windows](https://how2pl4y.github.io/acg-nav-worker/Echo1017.exe)

下载工作流从 GitHub Releases 的 latest 正式版读取附件并对照 GitHub 的 SHA-256 摘要。校验后将两个原文件、SHA256SUMS.txt 和 latest.json 一起部署至 Pages。客户端读取这份清单并使用固定的 github.io 下载地址。发布时应先将三个文件传到草稿，再公开发布。必要时可手动运行 Publish client downloads 重新同步。
