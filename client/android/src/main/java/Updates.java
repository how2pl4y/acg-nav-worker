package io.github.how2pl4y.echo1017;

import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import java.util.concurrent.TimeUnit;
import okhttp3.*;
import org.json.*;

final class Updates {
    private static final String PAGES="https://how2pl4y.github.io/acg-nav-worker/";
    private static final String REPO="how2pl4y/acg-nav-worker";
    private static final OkHttpClient http=new OkHttpClient.Builder().callTimeout(20,TimeUnit.SECONDS).build();
    private static boolean busy;

    static int compare(String left,String right){
        String[] a=left.split("\\."), b=right.split("\\.");
        for(int i=0;i<3;i++){
            int diff=Integer.compare(Integer.parseInt(a[i]),Integer.parseInt(b[i]));
            if(diff!=0)return diff;
        }
        return 0;
    }
    static void check(MainActivity app){
        if(busy)return;
        busy=true;
        app.toast("正在检查 GitHub 正式版…");
        new Thread(()->{
            try{
                String current=app.getPackageManager().getPackageInfo(app.getPackageName(),0).versionName;
                Request req=new Request.Builder().url(PAGES+"latest.json")
                    .header("User-Agent","Echo1017").build();
                try(Response response=http.newCall(req).execute()){
                    if(!response.isSuccessful())throw new IllegalStateException();
                    JSONObject release=new JSONObject(response.body().string());
                    String tag=release.getString("tag_name");
                    if(!tag.matches("client-v[0-9]+\\.[0-9]+\\.[0-9]+"))throw new IllegalArgumentException();
                    String latest=tag.substring(8);
                    String url="https://github.com/"+REPO+"/releases/download/"+tag+"/Echo1017.apk";
                    JSONArray assets=release.getJSONArray("assets");
                    boolean found=false;
                    for(int i=0;i<assets.length();i++)
                        if(url.equals(assets.getJSONObject(i).optString("browser_download_url")))found=true;
                    if(!found)throw new IllegalStateException();
                    boolean newer=compare(latest,current)>0;
                    app.runOnUiThread(()->{
                        if(app.isFinishing()||app.isDestroyed())return;
                        if(!newer){app.toast("当前已是最新版本 v"+current);return;}
                        new AlertDialog.Builder(app).setTitle("发现新版 v"+latest)
                            .setMessage("当前版本 v"+current+"。从 GitHub 下载 APK 后，请使用系统安装器覆盖安装。")
                            .setPositiveButton("下载",(d,w)->{
                                try{app.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(PAGES+"Echo1017.apk")));}
                                catch(android.content.ActivityNotFoundException e){app.toast("未找到浏览器");}
                            }).setNegativeButton("取消",null).show();
                    });
                }
            }catch(Exception e){app.runOnUiThread(()->app.toast("无法获取 GitHub 正式版，请稍后重试"));}
            finally{app.runOnUiThread(()->busy=false);}
        }).start();
    }
}
