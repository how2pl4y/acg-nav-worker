use std::{ptr::null, sync::atomic::{AtomicBool,Ordering}};

fn wide(s:&str)->Vec<u16> { s.encode_utf16().chain(Some(0)).collect() }
#[link(name="wininet")]
extern "system" {
    fn InternetOpenW(agent:*const u16, mode:u32, proxy:*const u16, bypass:*const u16, flags:u32)->isize;
    fn InternetOpenUrlW(session:isize, url:*const u16, headers:*const u16, len:u32, flags:u32, context:usize)->isize;
    fn InternetReadFile(file:isize, buf:*mut u8, len:u32, read:*mut u32)->i32;
    fn InternetCloseHandle(handle:isize)->i32;
}
#[link(name="user32")]
extern "system" { fn MessageBoxW(h:isize,text:*const u16,title:*const u16,f:u32)->i32; }
#[link(name="shell32")]
extern "system" { fn ShellExecuteW(h:isize,verb:*const u16,file:*const u16,args:*const u16,dir:*const u16,show:i32)->isize; }

struct Internet(isize);
impl Drop for Internet {
    fn drop(&mut self) { unsafe { if self.0 != 0 { InternetCloseHandle(self.0); } } }
}
fn version(s:&str)->Option<[u32;3]> {
    let mut p=s.split('.');
    let v=[p.next()?.parse().ok()?, p.next()?.parse().ok()?, p.next()?.parse().ok()?];
    p.next().is_none().then_some(v)
}
fn latest() -> Option<([u32;3], String)> {
    let mut bytes = Vec::new();
    unsafe {
        let session = Internet(InternetOpenW(wide("Echo1017").as_ptr(),0,null(),null(),0));
        if session.0 == 0 { return None; }
        let url = wide("https://how2pl4y.github.io/acg-nav-worker/latest.json");
        // Reload, no cache writes, cookies, auth or UI.
        let file = Internet(InternetOpenUrlW(session.0,url.as_ptr(),null(),0,0x84440200,0));
        if file.0 == 0 { return None; }
        let mut buf = [0u8;8192];
        loop {
            let mut n = 0;
            if InternetReadFile(file.0,buf.as_mut_ptr(),8192,&mut n)==0 { return None; }
            if n==0 { break; }
            bytes.extend_from_slice(&buf[..n as usize]);
            if bytes.len()>1048576 { return None; }
        }
    }
    let json:serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    let tag = json["tag_name"].as_str()?;
    let v = version(tag.strip_prefix("client-v")?)?;
    let url = format!("https://github.com/how2pl4y/acg-nav-worker/releases/download/{tag}/Echo1017.exe");
    json["assets"].as_array()?.iter().any(|a| a["browser_download_url"].as_str()==Some(url.as_str())).then_some((v,"https://how2pl4y.github.io/acg-nav-worker/Echo1017.exe".into()))
}
pub fn check() {
    static BUSY:AtomicBool=AtomicBool::new(false);
    if BUSY.swap(true,Ordering::Relaxed) { return; }
    std::thread::spawn(|| {
        let current=env!("CARGO_PKG_VERSION");
        let title=wide(&format!("ECHO #1017 · 检查更新 · v{current}"));
        let show=|msg:&str,flags:u32| unsafe { MessageBoxW(0,wide(msg).as_ptr(),title.as_ptr(),flags|0x10000) };
        match latest() {
            Some((v,url)) if Some(v)>version(current) => {
                let [a,b,c]=v;
                if show(&format!("发现 v{a}.{b}.{c}，是否从 GitHub 下载？\n下载后请退出客户端并替换原程序。"),0x24)==6 {
                    if unsafe { ShellExecuteW(0,wide("open").as_ptr(),wide(&url).as_ptr(),null(),null(),1) } <= 32 {
                        show("无法打开系统浏览器。",0x30);
                    }
                }
            }
            Some(_) => { show("当前已是最新版本。",0x40); }
            None => { show("无法获取 GitHub 正式版，请稍后重试。",0x30); }
        }
        BUSY.store(false,Ordering::Relaxed);
    });
}
