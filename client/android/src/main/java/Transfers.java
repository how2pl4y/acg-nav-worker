package io.github.how2pl4y.echo1017;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.webkit.*;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.*;
import java.io.*;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;
import java.util.concurrent.*;
import android.util.Base64;

final class Transfers implements DownloadListener {
    static final int SAVE=1702;
    private final MainActivity app;
    private final WebView web;
    private final String script;
    final boolean modern;
    private Task current;
    private volatile boolean closed;
    private static final class Task {
        String name,mime,id,url,ua,cookie;
        long length;
        volatile boolean cancelled;
        volatile HttpsURLConnection connection;
        ProgressDialog progress;
        Uri output;
    }
    Transfers(MainActivity a,WebView w){
        app=a;web=w;
        try(InputStream in=a.getAssets().open("downloads.js");Scanner s=new Scanner(in,"UTF-8").useDelimiter("\\A")){
            script=s.next();
        }catch(IOException e){throw new IllegalStateException(e);}
        modern=WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER);
        if(modern)WebViewCompat.addWebMessageListener(web,"EchoFileRequest",Collections.singleton("*"),
            (v,msg,origin,main,reply)->{
                if(!main || !allowed(origin))return;
                if(msg.getType()==androidx.webkit.WebMessageCompat.TYPE_STRING)generated(msg.getData());
            });
        if(WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT))
            WebViewCompat.addDocumentStartJavaScript(web,script,Collections.singleton("*"));
    }
    private boolean allowed(Uri origin){
        return "https".equalsIgnoreCase(origin.getScheme()) ||
            (app.getPackageName().endsWith(".fixture") && "data".equals(Uri.parse(web.getUrl()).getScheme()));
    }
    void install(){if(web.getUrl()!=null && allowed(Uri.parse(web.getUrl())))web.evaluateJavascript(script,null);}
    void showDownloads(){
        try{app.startActivity(new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS));}
        catch(ActivityNotFoundException ex){app.toast("请在系统文件管理器查看保存位置");}
    }
    private static String clean(String raw){
        String name=raw.replaceAll("[\\p{Cntrl}\\p{Cf}/\\\\:*?\"<>|]","_").trim().replaceFirst("^[. ]+","");
        if(name.isEmpty())return "download";
        if(name.length()>76)name=name.substring(0,50)+"_"+name.substring(name.length()-20);
        return name;
    }
    private static String mime(String input){
        String m=input==null?"":input.split(";",2)[0];
        return m.matches("[A-Za-z0-9+._-]+/[A-Za-z0-9+._-]+")?m:"application/octet-stream";
    }
    void generated(String raw){
        if(raw==null || raw.length()>4096 || closed)return;
        try{
            JSONObject req=new JSONObject(raw);
            Task t=new Task();
            t.id=req.getString("id");t.name=clean(req.getString("name"));t.mime=mime(req.optString("type"));
            t.length=req.getLong("size");
            if(!t.id.matches("[a-z0-9]{5,64}") || t.length<0)return;
            if(!t.name.contains(".")){
                String ext=MimeTypeMap.getSingleton().getExtensionFromMimeType(t.mime);
                if(ext!=null)t.name+="."+ext;
            }
            choose(t);
        }catch(Exception e){app.toast("网页文件信息不完整，请重新下载");}
    }
    @Override public void onDownloadStart(String url,String ua,String disposition,String type,long length){
        if(closed || url==null)return;
        Uri u=Uri.parse(url);
        if("blob".equals(u.getScheme()) || "data".equals(u.getScheme())){
            if(url.length()>1000000){app.toast("请使用网页中的文件下载链接");return;}
            web.evaluateJavascript("window.__echoFiles && window.__echoFiles.offer("+JSONObject.quote(url)+",'download')",null);
            return;
        }
        if(!"https".equalsIgnoreCase(u.getScheme()) || u.getHost()==null || u.getUserInfo()!=null){
            app.toast("请使用 HTTPS 下载地址");return;
        }
        Task t=new Task();
        t.url=url;t.ua=ua;t.length=length;t.mime=mime(type);
        t.name=clean(URLUtil.guessFileName(url,disposition,t.mime.equals("application/octet-stream")?null:t.mime));
        String host=u.getHost().toLowerCase(Locale.ROOT);
        if(host.equals("10171017.xyz")||host.endsWith(".10171017.xyz"))t.cookie=CookieManager.getInstance().getCookie(url);
        choose(t);
    }
    private void choose(Task t){
        if(current!=null){release(t);app.toast("请先完成当前下载");return;}
        current=t;
        Intent pick=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(t.mime).putExtra(Intent.EXTRA_TITLE,t.name);
        try{app.startActivityForResult(pick,SAVE);}
        catch(ActivityNotFoundException e){current=null;release(t);app.toast("找不到系统文件保存器");}
    }
    private void release(Task t){
        if(t.id!=null && !closed)web.evaluateJavascript("window.__echoFiles && window.__echoFiles.release('"+t.id+"')",null);
    }
    void result(int result,Intent data){
        Task t=current;
        if(t==null)return;
        Uri u=data==null?null:data.getData();
        if(result!=Activity.RESULT_OK || u==null || !"content".equals(u.getScheme()) ||
            app.checkUriPermission(u,android.os.Process.myPid(),android.os.Process.myUid(),Intent.FLAG_GRANT_WRITE_URI_PERMISSION)!=0){
            current=null;release(t);app.toast("已取消保存");return;
        }
        t.output=u;
        t.progress=new ProgressDialog(app);
        t.progress.setTitle("正在保存");t.progress.setMessage(t.name);
        t.progress.setProgressStyle(ProgressDialog.STYLE_HORIZONTAL);t.progress.setMax(100);
        t.progress.setCancelable(false);t.progress.setIndeterminate(t.length<=0);
        t.progress.setButton(ProgressDialog.BUTTON_NEGATIVE,"取消",(d,i)->cancel(t));
        t.progress.show();
        new Thread(()->write(t),"echo-save").start();
    }
    private void cancel(Task t){
        t.cancelled=true;
        HttpsURLConnection c=t.connection;
        if(c!=null)new Thread(c::disconnect).start();
    }
    void close(){closed=true;if(current!=null)cancel(current);}
    private void check(Task t)throws IOException{if(closed||t.cancelled)throw new IOException("cancelled");}
    private void update(Task t,long written){
        int pct=t.length>0?(int)Math.min(100,100.0*written/t.length):0;
        app.runOnUiThread(()->{if(!closed && current==t){
            t.progress.setIndeterminate(t.length<=0);t.progress.setProgress(pct);
            t.progress.setMessage(t.name+"\n"+android.text.format.Formatter.formatFileSize(app,written));
        }});
    }
    private void write(Task t){
        boolean ok=false;
        try{
            try(OutputStream out=app.getContentResolver().openOutputStream(t.output,"w")){
                if(out==null)throw new IOException();
                if(t.id!=null)blob(t,out);else remote(t,out);
                check(t);
            }
            ok=true;
        }catch(Exception e){
            // Only the new file returned by ACTION_CREATE_DOCUMENT belongs to this operation.
            try{android.provider.DocumentsContract.deleteDocument(app.getContentResolver(),t.output);}catch(Exception ignored){}
        }finally{
            if(t.connection!=null)t.connection.disconnect();
            boolean success=ok;
            app.runOnUiThread(()->{
                if(closed)return;
                release(t);current=null;t.progress.dismiss();
                app.toast(success?"已保存 "+t.name:t.cancelled?"已取消下载":"保存失败，请检查网络、登录状态或存储空间");
            });
        }
    }
    private void blob(Task t,OutputStream out)throws Exception{
        long offset=0,timeout=SystemClock.elapsedRealtime()+30000;
        while(offset<t.length){
            check(t);
            String js="window.__echoFiles && window.__echoFiles.read('"+t.id+"',"+offset+")";
            ArrayBlockingQueue<String> result=new ArrayBlockingQueue<>(1);
            app.runOnUiThread(()->{
                if(closed || t.cancelled)result.offer("null");
                else web.evaluateJavascript(js,s->result.offer(s==null?"null":s));
            });
            String value=result.poll(10,TimeUnit.SECONDS);
            if(value==null || value.length()>530000 || SystemClock.elapsedRealtime()>timeout)throw new IOException();
            if(value.equals("\"wait\"")){Thread.sleep(12);continue;}
            Object raw=new org.json.JSONTokener(value).nextValue();
            if(!(raw instanceof String)||raw.equals("error"))throw new IOException();
            byte[] b=Base64.decode((String)raw,Base64.DEFAULT);
            if(b.length!=Math.min(196608L,t.length-offset))throw new IOException();
            out.write(b);offset+=b.length;update(t,offset);timeout=SystemClock.elapsedRealtime()+30000;
        }
    }
    private void remote(Task t,OutputStream out)throws Exception{
        URL target=new URL(t.url);
        for(int hop=0;hop<=5;hop++){
            check(t);
            if(!target.getProtocol().equals("https") || target.getUserInfo()!=null)throw new IOException();
            HttpsURLConnection c=(HttpsURLConnection)target.openConnection();
            t.connection=c;c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(20000);
            if(t.ua!=null)c.setRequestProperty("User-Agent",t.ua);
            c.setRequestProperty("Accept-Encoding","identity");
            if(hop==0 && t.cookie!=null)c.setRequestProperty("Cookie",t.cookie);
            int status=c.getResponseCode();
            if(status>=300 && status<=399 && c.getHeaderField("Location")!=null){
                target=new URL(target,c.getHeaderField("Location"));c.disconnect();continue;
            }
            if(status!=200 || (mime(c.getContentType()).equals("text/html") && !t.mime.equals("text/html")))throw new IOException();
            t.length=c.getContentLengthLong();
            long read=0,last=0;
            try(InputStream in=c.getInputStream()){
                byte[] buffer=new byte[65536];int n;
                while((n=in.read(buffer))!=-1){
                    check(t);out.write(buffer,0,n);read+=n;
                    long now=SystemClock.elapsedRealtime();
                    if(now-last>=100){update(t,read);last=now;}
                }
            }
            if(t.length>=0 && read!=t.length)throw new IOException();
            update(t,read);return;
        }
        throw new IOException();
    }
}
