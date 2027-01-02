package io.github.how2pl4y.echo1017;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.webkit.*;
import android.widget.*;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import java.io.InputStream;
import java.util.*;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private WebView view; private String home;
    private final ImageButton[] buttons=new ImageButton[7];
    private ProgressBar loading;
    private void updateNav(){
        buttons[0].setEnabled(view.canGoBack() || (home!=null && !home.equals(view.getUrl())));
        buttons[1].setEnabled(view.canGoForward());
        for(int i=0;i<2;i++)buttons[i].setAlpha(buttons[i].isEnabled()?1f:0.46f);
    }
    private void goHome(){if(!home.equals(view.getUrl()))view.loadUrl(home); else view.scrollTo(0,0);}
    private ValueCallback<Uri[]> pending;
    private boolean multi;
    private static final int PICK=1017;
    private Transfers transfers;
    private boolean passkeys,resumed;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        view=new WebView(this);
        LinearLayout root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        loading=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        root.addView(loading,new LinearLayout.LayoutParams(-1,Math.max(3,Math.round(2*getResources().getDisplayMetrics().density))));
        root.addView(view,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout bar=new LinearLayout(this);
        bar.setBackgroundColor(0xff102236);
        String[] labels={"返回","前进","首页","刷新","下载","检查更新","消息与自启动"};
        int[] icons={R.drawable.nav_back,R.drawable.nav_forward,R.drawable.nav_home,R.drawable.nav_refresh,R.drawable.nav_download,R.drawable.nav_update,R.drawable.nav_bell};
        for(int i=0;i<labels.length;i++){
            ImageButton b=new ImageButton(this,null,android.R.attr.borderlessButtonStyle);
            buttons[i]=b;b.setImageResource(icons[i]);label(b,labels[i]);
            b.setMinimumWidth(0);b.setPadding(0,0,0,0);
            final int action=i;
            b.setOnClickListener(v->{
                switch(action){
                    case 0: if(view.canGoBack())view.goBack();
                        else if(!home.equals(view.getUrl()))view.loadUrl(home);
                        else toast("已经在首页"); break;
                    case 1: if(view.canGoForward())view.goForward();else toast("没有下一页"); break;
                    case 2: goHome(); break;
                    case 3: if(view.getProgress()<100)view.stopLoading();else view.reload(); break;
                    case 4: transfers.showDownloads(); break;
                    case 5: Updates.check(this); break;
                    case 6: inboxOptions(); break;
                }
            });
            bar.addView(b,new LinearLayout.LayoutParams(0,Math.round(48*getResources().getDisplayMetrics().density),1));
        }
        root.addView(bar,new LinearLayout.LayoutParams(-1,-2));
        setContentView(root);
        WebSettings s=view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(false);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            try {
                WebSettingsCompat.setWebAuthenticationSupport(s, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP);
                passkeys=WebSettingsCompat.getWebAuthenticationSupport(s)==WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP;
            } catch (UnsupportedOperationException | IllegalArgumentException ignored) { }
        }
        transfers=new Transfers(this, view);
        view.setDownloadListener(transfers);
        view.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView v,int progress){
                loading.setProgress(progress);loading.setAlpha(progress==100?0f:1f);
                buttons[3].setImageResource(progress<100?R.drawable.nav_stop:R.drawable.nav_refresh);
                label(buttons[3],progress<100?"停止":"刷新");updateNav();
            }
            @Override public boolean onJsPrompt(WebView v,String url,String message,String value,JsPromptResult result){
                if(!"__ECHO_SAVE__".equals(message))return false;
                if(!transfers.modern && url!=null && (url.equals(v.getUrl()) && url.startsWith("https://") || getPackageName().endsWith(".fixture"))){
                    result.confirm("ok"); v.post(()->transfers.generated(value));
                }else result.cancel();
                return true;
            }
            @Override public boolean onShowFileChooser(WebView web, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if(pending!=null || params.getMode()==FileChooserParams.MODE_SAVE) {
                    cb.onReceiveValue(null); return true;
                }
                pending=cb;
                multi=params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE;
                Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                LinkedHashSet<String> types=new LinkedHashSet<>();
                for(String group:params.getAcceptTypes()) for(String part:group.split(",")){
                    String t=part.trim().toLowerCase(Locale.ROOT);
                    if(t.startsWith(".")) t=MimeTypeMap.getSingleton().getMimeTypeFromExtension(t.substring(1));
                    if(t!=null && t.contains("/")) types.add(t);
                }
                pick.setType(types.size()==1?types.iterator().next():"*/*");
                if(types.size()>1) pick.putExtra(Intent.EXTRA_MIME_TYPES,types.toArray(new String[0]));
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,multi);
                try { startActivityForResult(pick,PICK); }
                catch(ActivityNotFoundException e){ finishPick(null); toast("没有可用的系统文件选择器"); }
                return true;
            }
        });
        view.setWebViewClient(new WebViewClient(){
            private boolean warned;
            @Override public void doUpdateVisitedHistory(WebView w,String url,boolean reload){updateNav();}
            @Override public void onPageFinished(WebView w,String url) {
                transfers.install(); updateNav();
                if(resumed && Inbox.isChat(url)) {
                    Inbox.visible=true;
                    if(Inbox.enabled(MainActivity.this)) Inbox.start(MainActivity.this);
                    else if(!Inbox.prefs(MainActivity.this).contains("enabled")) inboxOptions();
                } else Inbox.visible=false;
                if(!passkeys && !warned && "key.10171017.xyz".equals(Uri.parse(url).getHost())){
                    toast("当前 WebView 不支持通行密钥，请更新系统 WebView 或使用密码登录");
                    warned=true;
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest req){
                return !"https".equalsIgnoreCase(req.getUrl().getScheme());
            }
        });
        
        try(InputStream config=getAssets().open("config.json");
            Scanner reader=new Scanner(config,"UTF-8").useDelimiter("\\A")){
            home=new JSONObject(reader.next()).getString("url"); if(saved==null || view.restoreState(saved)==null)view.loadUrl(home);
        }catch(Exception e){throw new IllegalStateException(e);}
        openMessage(getIntent());
    }
    private void label(ImageButton b,String text){
        b.setContentDescription(text);
        if(Build.VERSION.SDK_INT>=26)b.setTooltipText(text);
    }
    @Override protected void onNewIntent(Intent i){super.onNewIntent(i);openMessage(i);}
    private void openMessage(Intent i){
        String url=i.getStringExtra("room");
        if(Inbox.isChat(url))view.loadUrl(url);
    }
    private void inboxOptions(){
        boolean on=Inbox.enabled(this);
        Inbox.prefs(this).edit().putBoolean("enabled",on).apply();
        new AlertDialog.Builder(this).setTitle("Edgechat 消息")
            .setMessage("登录后通过常驻服务接收消息，使用系统默认提示音。开启后会在开机时恢复连接。部分手机还需在应用设置中允许自启动和后台运行。")
            .setPositiveButton(on?"关闭提醒":"开启提醒",(d,w)->{
                if(on){Inbox.disable(this);return;}
                if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=0)
                    requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},72);
                else enableInbox();
            }).setNeutralButton("应用设置",(d,w)->appSettings()).setNegativeButton("取消",null).show();
    }
    private void appSettings(){
        try{startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())));}
        catch(ActivityNotFoundException e){toast("请在系统设置中查看应用权限");}
    }
    @Override public void onRequestPermissionsResult(int code,String[] p,int[] result){
        super.onRequestPermissionsResult(code,p,result);
        if(code==72)enableInbox();
    }
    private void enableInbox(){
        if(!getSystemService(NotificationManager.class).areNotificationsEnabled()){
            toast("请在应用设置中允许通知后重新开启");appSettings();return;
        }
        Inbox.prefs(this).edit().putBoolean("enabled",true).apply();
        Inbox.start(this);
        if(!Inbox.isChat(view.getUrl()))view.loadUrl(Inbox.ORIGIN+"/");
        new AlertDialog.Builder(this).setTitle("允许自启动")
            .setMessage("已启用开机恢复。如手机有自启动或省电限制，请在应用设置中允许自启动和后台运行。")
            .setPositiveButton("去设置",(d,w)->appSettings()).setNegativeButton("稍后",null).show();
    }
    void toast(String text){Toast.makeText(this,text,Toast.LENGTH_LONG).show();}
    private void finishPick(Uri[] values){
        ValueCallback<Uri[]> cb=pending; pending=null;
        if(cb!=null)cb.onReceiveValue(values);
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==Transfers.SAVE){transfers.result(result,data);return;}
        if(code!=PICK || pending==null)return;
        LinkedHashSet<Uri> selected=new LinkedHashSet<>();
        if(result==RESULT_OK && data!=null){
            if(data.getData()!=null) selected.add(data.getData());
            ClipData clips=data.getClipData();
            if(clips!=null)for(int i=0;i<clips.getItemCount();i++){
                Uri u=clips.getItemAt(i).getUri();
                if(u!=null)selected.add(u);
            }
        }
        ArrayList<Uri> safe=new ArrayList<>();
        for(Uri u:selected){
            if(!"content".equals(u.getScheme()) || u.getAuthority()==null)continue;
            if(checkUriPermission(u,android.os.Process.myPid(),android.os.Process.myUid(),Intent.FLAG_GRANT_READ_URI_PERMISSION)!=android.content.pm.PackageManager.PERMISSION_GRANTED)continue;
            safe.add(u); if(!multi)break;
        }
        finishPick(safe.isEmpty()?null:safe.toArray(new Uri[0]));
    }
    @Override public void onBackPressed(){if(view.canGoBack())view.goBack();else if(!home.equals(view.getUrl()))goHome();else super.onBackPressed();}
    @Override protected void onSaveInstanceState(Bundle out){view.saveState(out);super.onSaveInstanceState(out);}
    @Override protected void onPause(){resumed=false;Inbox.visible=false;CookieManager.getInstance().flush();view.onPause();super.onPause();}
    @Override protected void onResume(){super.onResume();resumed=true;view.onResume();Inbox.visible=Inbox.isChat(view.getUrl());
        if(Inbox.enabled(this))Inbox.start(this);}
    @Override protected void onDestroy(){finishPick(null);transfers.close();view.destroy();super.onDestroy();}
}



