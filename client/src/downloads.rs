// Native downloads, shared across the application's main and child windows.
// WebView2 owns the HTTP/blob transfer, cookies, safety checks and file name.
use std::{cell::RefCell,collections::VecDeque,path::PathBuf,os::windows::ffi::OsStrExt};
use windows_core::{Interface,PWSTR};
use webview2_com::{take_pwstr,DownloadStartingEventHandler,StateChangedEventHandler,Microsoft::Web::WebView2::Win32::*};
use wry::WebViewExtWindows;

#[link(name="user32")]
extern "system" {
    fn CreatePopupMenu()->isize;
    fn AppendMenuW(m:isize,flags:u32,id:usize,text:*const u16)->i32;
    fn RemoveMenu(m:isize,pos:u32,flags:u32)->i32;
    fn GetMenuItemCount(m:isize)->i32;
    fn MessageBoxW(h:isize,text:*const u16,title:*const u16,f:u32)->i32;
}
#[link(name="shell32")]
extern "system" {
    fn ShellExecuteW(h:isize,verb:*const u16,file:*const u16,args:*const u16,dir:*const u16,show:i32)->isize;
}
fn wide(s:&str)->Vec<u16>{s.encode_utf16().chain(Some(0)).collect()}
fn alert(text:&str){unsafe{MessageBoxW(0,wide(text).as_ptr(),wide("ECHO #1017 · 下载").as_ptr(),0x30);}}
#[derive(Clone)]
struct Record { id:u64, path:PathBuf, status:&'static str }
thread_local! {
    static LOG:RefCell<VecDeque<Record>>=RefCell::new(VecDeque::new());
    static MENU:RefCell<Vec<Record>>=RefCell::new(Vec::new());
    static SERIAL:std::cell::Cell<u64>=std::cell::Cell::new(0);
}
pub(super) fn submenu(parent:isize){
    unsafe{
        let m=CreatePopupMenu();
        AppendMenuW(parent,0x10,m as usize,wide("下载(&D)").as_ptr());
        AppendMenuW(m,0,4105,wide("打开下载文件夹").as_ptr());
        AppendMenuW(m,0,4106,wide("浏览器下载面板").as_ptr());
        AppendMenuW(m,0x800,0,std::ptr::null());
        AppendMenuW(m,1,0,wide("暂无本次运行的下载").as_ptr());
    }
}
pub(super) fn refresh(m:isize){
    unsafe{
        while GetMenuItemCount(m)>3 {if RemoveMenu(m,3,0x400)==0{break;}}
        let records=LOG.with(|log| log.borrow().iter().take(10).cloned().collect::<Vec<_>>());
        if records.is_empty(){AppendMenuW(m,1,0,wide("暂无本次运行的下载").as_ptr());}
        for (i,r) in records.iter().enumerate(){
            let file=r.path.file_name().unwrap_or_default().to_string_lossy().replace('&',"&&");
            let label=format!("{}   {}",r.status,file);
            AppendMenuW(m,0,4120+i,wide(&label).as_ptr());
        }
        MENU.with(|s|s.replace(records));
    }
}
pub(super) fn watch(view:&wry::WebView,window:&Window,proxy:EventLoopProxy<UserEvent>)->windows_core::Result<()> {
    let owner=window.hwnd();
    let core=view.webview().cast::<ICoreWebView2_4>()?;
    unsafe {
        core.add_DownloadStarting(&DownloadStartingEventHandler::create(Box::new(move|_,args|{
            let Some(a)=args else{return Ok(())};
            let op=a.DownloadOperation()?;
            let mut name=PWSTR::null();
            a.ResultFilePath(&mut name)?;
            let path=PathBuf::from(take_pwstr(name));
            let id=SERIAL.with(|s|{s.set(s.get()+1);s.get()});
            LOG.with(|log|{let mut log=log.borrow_mut();log.push_front(Record{id,path:path.clone(),status:"等待保存"});log.truncate(32);});
            op.add_StateChanged(&StateChangedEventHandler::create(Box::new(move|op,_|{
                if let Some(op)=op {
                    let mut state=COREWEBVIEW2_DOWNLOAD_STATE::default();
                    op.State(&mut state)?;
                    let mut p=PWSTR::null();
                    op.ResultFilePath(&mut p)?;
                    let resolved=PathBuf::from(take_pwstr(p));
                    let label=if state==COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED {"已完成"} else if state==COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED {"已中断"} else {"下载中"};
                    LOG.with(|log|if let Some(r)=log.borrow_mut().iter_mut().find(|r|r.id==id){r.status=label;if resolved.is_absolute(){r.path=resolved;}});
                }
                Ok(())
            })),&mut 0)?;
            let deferral=a.GetDeferral()?;
            QUEUE.with(|q|q.borrow_mut().push_back(Pending{owner,args:a.clone(),deferral,path,id}));
            if proxy.send_event(UserEvent::ChooseDownload).is_err(){
                if let Some(j)=QUEUE.with(|q|q.borrow_mut().pop_back()){let _=j.args.SetCancel(true);let _=j.deferral.Complete();}
            }
            Ok(())
        })),&mut 0)
    }
}
fn folder(dir:Option<PathBuf>){
    let path=dir.unwrap_or_else(||PathBuf::from("shell:Downloads"));
    let file:Vec<u16>=path.as_os_str().encode_wide().chain(Some(0)).collect();
    unsafe{
        if ShellExecuteW(0,wide("open").as_ptr(),file.as_ptr(),std::ptr::null(),std::ptr::null(),1)<=32{
            alert("无法打开下载目录，请检查目录是否存在。");
        }
    }
}
pub(super) fn command(w:&wry::WebView,cmd:usize){
    match cmd {
        4105=>folder(None),
        4106=>unsafe{
            let opened=w.webview().cast::<ICoreWebView2_9>().and_then(|core|core.OpenDefaultDownloadDialog());
            if opened.is_err(){alert("当前 WebView2 无法显示内置面板。可在「下载」菜单查看本次记录或打开下载文件夹。");}
        },
        4120..=4129=>{
            if let Some(r)=MENU.with(|s|s.borrow().get(cmd-4120).cloned()){
                if r.status=="已中断"{alert("下载被取消或中断。请在原页面重试，或打开浏览器下载面板查看原因。");return;}
                folder(r.path.parent().filter(|p|p.is_absolute() && p.is_dir()).map(|p|p.to_path_buf()));
            }
        }
        _=>{}
    }
}

use super::UserEvent;
use tao::{event_loop::EventLoopProxy,window::Window,platform::windows::WindowExtWindows};
use windows_sys::Win32::UI::Controls::Dialogs::*;
use std::os::windows::ffi::OsStringExt;
struct Pending {
    owner:isize,
    args:ICoreWebView2DownloadStartingEventArgs,
    deferral:ICoreWebView2Deferral,
    path:PathBuf,
    id:u64,
}
thread_local!{
    static QUEUE:RefCell<VecDeque<Pending>>=RefCell::new(VecDeque::new());
    static BUSY:std::cell::Cell<bool>=std::cell::Cell::new(false);
}
// Never open modal UI inside a WebView2 callback. The deferral stays on the STA.
pub(super) fn choose() {
    if BUSY.with(|b|b.replace(true)){return;}
    while let Some(job)=QUEUE.with(|q|q.borrow_mut().pop_front()){
        let choice=save_dialog(job.owner,&job.path);
        let mut accepted=false;
        unsafe{
            if let Some(path)=choice{
                let dest:Vec<u16>=path.as_os_str().encode_wide().chain(Some(0)).collect();
                if job.args.SetResultFilePath(windows_core::PCWSTR(dest.as_ptr())).is_ok(){
                    accepted=true;
                    LOG.with(|log|if let Some(r)=log.borrow_mut().iter_mut().find(|r|r.id==job.id){r.path=path;r.status="下载中";});
                }else{alert("无法设置保存位置，请重新选择可写入的文件夹。");}
            }
            if !accepted{
                let _=job.args.SetCancel(true);
                LOG.with(|log|log.borrow_mut().retain(|r|r.id!=job.id));
            }
            let _=job.deferral.Complete();
        }
    }
    BUSY.with(|b|b.set(false));
}
fn save_dialog(owner:isize,path:&std::path::Path)->Option<PathBuf>{
    let title=wide("ECHO #1017 · 另存为");
    let filter=wide("所有文件 (*.*)\0*.*\0");
    let dir:Vec<u16>=path.parent().unwrap_or(std::path::Path::new("")).as_os_str().encode_wide().chain(Some(0)).collect();
    let mut file=vec![0u16;32768];
    let name:Vec<u16>=path.file_name().unwrap_or_default().encode_wide().take(32767).collect();
    file[..name.len()].copy_from_slice(&name);
    unsafe{
        let mut ofn:OPENFILENAMEW=std::mem::zeroed();
        ofn.lStructSize=std::mem::size_of::<OPENFILENAMEW>() as u32;
        ofn.hwndOwner=owner as _;
        ofn.lpstrTitle=title.as_ptr();
        ofn.lpstrFile=file.as_mut_ptr();
        ofn.nMaxFile=file.len() as u32;
        ofn.lpstrFilter=filter.as_ptr();
        ofn.nFilterIndex=1;
        ofn.lpstrInitialDir=dir.as_ptr();
        ofn.Flags=OFN_EXPLORER|OFN_NOCHANGEDIR|OFN_OVERWRITEPROMPT|OFN_PATHMUSTEXIST|OFN_DONTADDTORECENT;
        if GetSaveFileNameW(&mut ofn)==0{
            if CommDlgExtendedError()!=0{alert("无法显示保存对话框，请检查原文件名和下载目录。");}
            return None;
        }
    }
    let n=file.iter().position(|&c|c==0)?;
    Some(PathBuf::from(std::ffi::OsString::from_wide(&file[..n])))
}

