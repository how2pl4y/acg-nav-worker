package io.github.how2pl4y.echo1017;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.webkit.CookieManager;
import java.util.concurrent.TimeUnit;
import okhttp3.*;
import org.json.JSONObject;

public final class Inbox extends Service {
    static final String ORIGIN="https://chat.10171017.xyz";
    private static final String STATUS="inbox_status", MESSAGES="inbox_messages";
    static boolean visible;
    private static final OkHttpClient http=new OkHttpClient.Builder().followRedirects(false)
        .followSslRedirects(false).pingInterval(45,TimeUnit.SECONDS).build();
    private final Handler main=new Handler(Looper.getMainLooper());
    private NotificationManager manager;
    private WebSocket socket;
    private String session="";
    private int retry=2;
    private boolean stopped;
    static boolean isChat(String url){return url!=null && url.startsWith(ORIGIN+"/");}
    static SharedPreferences prefs(Context c){return c.getSharedPreferences("inbox",MODE_PRIVATE);}
    static boolean enabled(Context c){return prefs(c).getBoolean("enabled",false);}
    static void disable(Context c){
        prefs(c).edit().putBoolean("enabled",false).apply();
        c.stopService(new Intent(c,Inbox.class));
        c.getSystemService(NotificationManager.class).cancelAll();
    }
    static void start(Context c){
        if(!enabled(c)||!c.getSystemService(NotificationManager.class).areNotificationsEnabled())return;
        Intent intent=new Intent(c,Inbox.class);
        try{
            if(Build.VERSION.SDK_INT>=26)c.startForegroundService(intent);
            else c.startService(intent);
        }catch(IllegalStateException|SecurityException e){
            if(c instanceof MainActivity)((MainActivity)c).toast("系统限制后台服务，请检查自启动设置");
        }
    }
    public static final class Boot extends BroadcastReceiver {
        @Override public void onReceive(Context c,Intent i){
            if(Intent.ACTION_BOOT_COMPLETED.equals(i.getAction())||Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction()))start(c);
        }
    }
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public void onCreate(){
        super.onCreate();
        manager=getSystemService(NotificationManager.class);
        if(Build.VERSION.SDK_INT>=26){
            manager.createNotificationChannel(new NotificationChannel(STATUS,"后台连接",NotificationManager.IMPORTANCE_LOW));
            manager.createNotificationChannel(new NotificationChannel(MESSAGES,"Edgechat 新消息",NotificationManager.IMPORTANCE_DEFAULT));
        }
        startForeground(1,status("正在连接…"));
    }
    private Notification.Builder builder(String channel,String url){
        Intent i=new Intent(this,MainActivity.class).setAction(url).putExtra("room",url)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap=PendingIntent.getActivity(this,0,i,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,channel):new Notification.Builder(this);
        return b.setSmallIcon(R.drawable.nav_bell).setContentIntent(tap).setVisibility(Notification.VISIBILITY_PRIVATE);
    }
    private Notification status(String text){
        return builder(STATUS,ORIGIN+"/").setContentTitle("Edgechat").setContentText(text)
            .setOngoing(true).setOnlyAlertOnce(true).setPriority(Notification.PRIORITY_LOW).build();
    }
    @Override public int onStartCommand(Intent i,int flags,int id){
        sync();
        return START_STICKY;
    }
    private final Runnable poll=this::sync;
    private void later(int seconds){
        main.removeCallbacks(poll);
        main.postDelayed(poll,seconds*1000L);
    }
    private String cookie(){
        String raw=CookieManager.getInstance().getCookie(ORIGIN+"/");
        if(raw!=null)for(String part:raw.split(";")){
            String item=part.trim();
            if(item.startsWith("__Host-1017s=")&&item.length()>"__Host-1017s=".length())return item;
        }
        return "";
    }
    private void sync(){
        if(stopped)return;
        if(!enabled(this)||!manager.areNotificationsEnabled()){stopSelf();return;}
        String current=cookie();
        if(!session.equals(current)){
            if(socket!=null)socket.cancel();
            socket=null;
            session=current;
            retry=2;
            manager.cancelAll();
        }
        if(current.isEmpty()){
            manager.notify(1,status("点击登录后接收消息"));
            later(30);
            return;
        }
        later(30);
        if(socket!=null)return;
        Request request=new Request.Builder().url(ORIGIN+"/api/inbox/ws")
            .header("Origin",ORIGIN).header("Cookie",session).build();
        socket=http.newWebSocket(request,new WebSocketListener(){
            @Override public void onOpen(WebSocket ws,Response r){
                main.post(()->{
                    if(ws!=socket)return;
                    retry=2;
                    manager.notify(1,status("正在接收后台消息"));
                });
            }
            @Override public void onMessage(WebSocket ws,String text){
                main.post(()->{
                    if(ws!=socket||stopped||visible||!enabled(Inbox.this))return;
                    if(!session.equals(cookie())){sync();return;}
                    notifyMessage(text);
                });
            }
            @Override public void onClosing(WebSocket ws,int code,String reason){ws.close(1000,null);}
            @Override public void onClosed(WebSocket ws,int code,String reason){lost(ws,false);}
            @Override public void onFailure(WebSocket ws,Throwable error,Response r){
                lost(ws,r!=null&&(r.code()==401||r.code()==403));
            }
        });
    }
    private void lost(WebSocket ws,boolean denied){
        main.post(()->{
            if(ws!=socket||stopped)return;
            socket=null;
            manager.notify(1,status(denied?"请重新登录或检查聊天权限":"连接中断，正在重试…"));
            later(denied?300:retry);
            retry=Math.min(120,retry*2);
        });
    }
    private void notifyMessage(String text){
        try{
            JSONObject event=new JSONObject(text);
            if(!"room_message".equals(event.optString("type")))return;
            JSONObject room=event.getJSONObject("room");
            String kind=room.getString("kind");
            long id=room.getLong("id");
            if(!kind.matches("dm|private|public")||id<=0)return;
            String url=ORIGIN+"/?notificationRoomKind="+kind+"&notificationRoomId="+id;
            String body=event.optBoolean("mentionsMe")?"有人提到了你":event.optBoolean("replyToMe")?"有人回复了你":"收到新消息";
            Notification.Builder b=builder(MESSAGES,url).setContentTitle(room.optString("name","Edgechat"))
                .setContentText(body).setAutoCancel(true).setCategory(Notification.CATEGORY_MESSAGE);
            if(Build.VERSION.SDK_INT<26)b.setDefaults(Notification.DEFAULT_SOUND);
            manager.notify(kind+":"+id,2,b.build());
        }catch(org.json.JSONException ignored){}
    }
    @Override public void onDestroy(){
        stopped=true;
        main.removeCallbacksAndMessages(null);
        if(socket!=null)socket.cancel();
        socket=null;
        stopForeground(true);
        super.onDestroy();
    }
}
