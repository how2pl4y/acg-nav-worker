# ECHO #1017 · 0.3.0

使用 PowerShell 7.4 运行 ./build.ps1 Windows 或 ./build.ps1 Android，默认同时编译。交付目录为上一级 outputs，客户端只需本平台的一个文件。请在升级前退出旧版 Windows 应用。

Windows 使用 Rust x86_64-pc-windows-msvc、Visual Studio C++ Build Tools 和 Windows SDK。静态链接 C 运行库和 WebView2Loader。需要系统 WebView2 Runtime 及网络。网页配置位于 android/assets/config.json。

Android 需要 JDK 21、Gradle 8.11.1 和 Android SDK 35（设置 ANDROID_HOME）。网页配置位于 android/src/main/assets/config.json。修改网址时同步修改两端。debug 后缀 .fixture 仅用于测试单选、多选及下载，不应用于分发。release 版本包名 io.github.how2pl4y.echo1017，更新时递增 versionCode 并保留签名。不要将证书目录中的私钥或密码文件上传到仓库。

Windows 窗口运行代码基于 web2exe 9f5c16e1673fb9fb2ba149fe7e5a69cfe6d43612，保留原项目的许可及署名。图标使用 how2pl4y/acg-nav-worker 源码中的标志。Android 使用独立的 Java WebView 客户端。网站登录和通行密钥取决于服务端和设备。Android 下载使用系统文档选择器，网页生成文件需保持页面打开，下载过程中请勿退出。下载菜单显示系统下载目录，也可以在文件管理器查看选定的其他目录。
