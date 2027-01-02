 // SPDX-License-Identifier: Apache-2.0
 // Adapted from web2exe by how2pl4y for 1017 Echo. URL-only entry point.
#![windows_subsystem = "windows"]
#![allow(dead_code)]
mod b64;
mod config;
mod icon;
mod payload;
mod runner;
mod server;
fn app_window_icon() -> Option<tao::window::Icon> {
    let (w,h,pixels)=icon::decode_png_rgba_bytes(include_bytes!("../assets/icon.png")).ok()?;
    tao::window::Icon::from_rgba(pixels,w,h).ok()
}
fn main() -> anyhow::Result<()> {
    let base = std::env::var_os("LOCALAPPDATA").ok_or_else(|| anyhow::anyhow!("LOCALAPPDATA missing"))?;
    let dir=std::path::PathBuf::from(base).join("how2pl4y").join("Echo1017").join("WebView2");
    std::fs::create_dir_all(&dir)?;
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER",dir);
    let cfg: serde_json::Value=serde_json::from_str(include_str!("../android/assets/config.json"))?;
    let url=cfg["url"].as_str().ok_or_else(|| anyhow::anyhow!("Missing URL"))?;
    runner::run(payload::Payload{archive:Vec::new(),config:config::PackConfig{
        mode:config::Mode::Url,url:Some(url.into()),entry:String::new(),splash:None,window_icon:None,
        window:config::WindowCfg{title:"ECHO #1017".into(),width:1280.,height:820.,..Default::default()}
    }})
}

