// ECHO #1017 native menu. No script bridge is exposed to remote pages.
use super::UserEvent;
use tao::{event_loop::EventLoopProxy,platform::windows::WindowExtWindows,window::{Window,WindowId}};
use super::downloads;
#[path="update.rs"] mod update;



type Handler=unsafe extern "system" fn(isize,u32,usize,isize,usize,usize)->isize;
#[link(name="comctl32")]
extern "system" {
    fn SetWindowSubclass(hwnd:isize,cb:Handler,id:usize,data:usize)->i32;
    fn DefSubclassProc(hwnd:isize,msg:u32,w:usize,l:isize)->isize;
}
#[link(name="user32")]
extern "system" {
    fn CreateMenu()->isize;
    fn AppendMenuW(menu:isize,flags:u32,id:usize,text:*const u16)->i32;
}
pub(super) fn menu()->isize {
    unsafe {
        let menu=CreateMenu();
        for (i,label) in ["  ←  ","  →  ","  ⌂  ","  ↻  "].iter().enumerate(){
            let text:Vec<_>=label.encode_utf16().chain(Some(0)).collect();
            AppendMenuW(menu,0,4101+i,text.as_ptr());
        }
        downloads::submenu(menu);
        AppendMenuW(menu,0,4107,"  ⇧  ".encode_utf16().chain(Some(0)).collect::<Vec<_>>().as_ptr());
        menu
    }
}
type State=(WindowId,EventLoopProxy<UserEvent>);
unsafe extern "system" fn route(hwnd:isize,msg:u32,w:usize,l:isize,_id:usize,data:usize)->isize {
    let raw=data as *mut State;
    if msg==0x117 && l==4 { downloads::refresh(w as isize); }
    if msg==0x111 && l==0 && (4101..=4129).contains(&w){
        let (id,proxy)=&*raw;
        let _=proxy.send_event(UserEvent::Navigate(*id,w));
        return 0;
    }
    // The subclass owns this box until the native window is destroyed.
    if msg==0x82 { drop(Box::from_raw(raw)); }
    DefSubclassProc(hwnd,msg,w,l)
}
pub(super) fn attach(win:&Window,proxy:EventLoopProxy<UserEvent>){
    let raw=Box::into_raw(Box::new((win.id(),proxy)));
    unsafe{if SetWindowSubclass(win.hwnd(),route,1017,raw as usize)==0{drop(Box::from_raw(raw));}}
}
pub(super) fn navigate(w:&wry::WebView,cmd:usize,home:&str,child:bool)->bool {
    match cmd {
        4101 if w.can_go_back().unwrap_or(false)=>{let _=w.go_back();}
        4101 if child=>return true,
        4101|4103=>{let _=w.load_url(home);}
        4102=>{if w.can_go_forward().unwrap_or(false){let _=w.go_forward();}}
        4104=>{let _=w.reload();}
        4107=>update::check(),
        4105..=4129=>downloads::command(w,cmd),
        _=>{}
    }
    false
}

