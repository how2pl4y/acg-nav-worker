// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 不坑老师 · https://github.com/44886/Exeify
// Copyright 2026 zjqzte2010 · https://github.com/zjqzte2010/web2exe（二次开发）

fn main() {
    // 把 exeify.exe 自身图标编入 PE 资源（仅 Windows）。
    #[cfg(windows)]
    {
        println!("cargo:rerun-if-changed=assets/icon.ico");
        let mut res = winresource::WindowsResource::new();
        res.set("ProductName","ECHO #1017").set("FileDescription","ECHO #1017"); res.set_icon("assets/icon.ico");
        if std::env::var_os("ECHO_WINDRES").is_some() {
            let out=std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
            let rc=out.join("echo.rc");
            let resource=out.join("echo.res");
            res.write_resource_file(&rc).unwrap();
            assert!(std::process::Command::new("windres").args(["-J","rc","-O","res","-i"]).arg(rc).arg("-o").arg(&resource).status().unwrap().success());
            println!("cargo:rustc-link-arg={}",resource.display());
        } else if let Err(e) = res.compile() {
            // 缺少 rc.exe 时不硬失败，仅告警（此时用默认图标）。
            println!("cargo:warning=嵌入图标失败：{e}");
        }
    }
}


