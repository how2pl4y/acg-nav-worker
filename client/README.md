# ECHO #1017 · 0.3.0

使用 PowerShell 7.4 运行 ./build.ps1 Windows 或 ./build.ps1 Android，默认同时编译。交付目录为上一级 outputs，客户端只需本平台的一个文件。请在升级前退出旧版 Windows 应用。

Windows 使用 Rust x86_64-pc-windows-msvc、Visual Studio C++ Build Tools 和 Windows SDK。静态链接 C 运行库和 WebView2Loader。需要系统 WebView2 Runtime 及网络。网页配置位于 android/assets/config.json。

Android 需要 JDK 21、Gradle 8.11.1 和 Android SDK 35（设置 ANDROID_HOME）。网页配置位于 android/src/main/assets/config.json。修改网址时同步修改两端。debug 后缀 .fixture 仅用于测试单选、多选及下载，不应用于分发。release 版本包名 io.github.how2pl4y.echo1017，更新时递增 versionCode 并保留签名。

## Android 正式签名

`build.ps1 Android` 默认从本机的 `D:\dev\Echo1017\` 读取以下三个文件。它们只用于本地签名和验签，请勿提交到 Git、上传到 GitHub Actions 或随 Release 发布。

| 文件 | 用途 |
| --- | --- |
| `echo.cer` | Echo #1017 的公钥证书。构建脚本用它的 SHA-256 指纹核对 APK 的实际签名，1017-key 的 `assetlinks.json` 也使用该指纹。 |
| `echo.p12` | PKCS#12 密钥库，包含签名私钥和证书，密钥别名为 `echo`。后续版本请沿用此私钥，以便用户覆盖安装。 |
| `password.dpapi` | 由 Windows DPAPI 加密的密钥库密码。构建脚本在签名时临时解密，通常只有原电脑上的原 Windows 用户才能直接使用。 |

请离线妥善备份密钥库，并单独安全保管可恢复的密码。重装系统或迁移电脑前，请先确认能恢复私钥，仅复制 `password.dpapi` 可能无法解密。

### 换机前备份

在原 Windows 用户下打开 PowerShell 7.4 或更高版本，进入仓库的 `client` 目录，运行以下命令并输入两次独立的备份口令（至少 12 个字符，建议使用密码管理器随机生成）。

```powershell
.\backup-signing.ps1
```

默认生成 `D:\dev\Echo1017\Echo1017-signing-backup.enc`，包含原始密钥库、公钥证书和密钥库密码。脚本使用 PBKDF2-HMAC-SHA256（600000 次迭代）派生密钥，并用 AES-256-GCM 加密和校验。请把备份复制到安全的离线介质，将口令单独保存。不要把备份上传到仓库、Actions 或 Release。

### 在新电脑恢复

在新电脑上以将来运行构建的 Windows 用户打开 PowerShell，进入 `client`，将路径换成实际的备份位置。

```powershell
.\restore-signing.ps1 -BackupPath 'E:\Echo1017-signing-backup.enc'
```

输入备份口令后，脚本会验证文件完整性、私钥和证书，恢复到 `D:\dev\Echo1017\`，并为当前用户重新生成 `password.dpapi`。核对两次输出的证书 SHA-256 一致，确认能运行 `.\build.ps1 Android` 后再清理旧电脑。使用同一证书无需修改 1017-key 指纹。

两个脚本都支持 `-SigningDir` 指定签名目录和 `-BackupPath` 指定备份文件。请使用仓库外的路径。脚本不会覆盖已有备份或签名文件，试恢复时请指定一个新的空目录。

## 项目说明

Windows 窗口运行代码基于 web2exe 9f5c16e1673fb9fb2ba149fe7e5a69cfe6d43612，保留原项目的许可及署名。图标使用 how2pl4y/acg-nav-worker 源码中的标志。Android 使用独立的 Java WebView 客户端。网站登录和通行密钥取决于服务端和设备。Android 下载使用系统文档选择器，网页生成文件需保持页面打开，下载过程中请勿退出。下载菜单显示系统下载目录，也可以在文件管理器查看选定的其他目录。
