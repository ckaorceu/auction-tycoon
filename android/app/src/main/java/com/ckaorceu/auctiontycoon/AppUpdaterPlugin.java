package com.ckaorceu.auctiontycoon;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** 应用内自更新插件：HTTPS 下载 → SHA-256 校验 → 安装权限引导 → FileProvider 调起系统安装 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private File pendingApk = null;

    private boolean canInstall(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        return ctx.getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();
        try {
            var pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            ret.put("versionName", pi.versionName == null ? "" : pi.versionName);
            // PackageInfoCompat 兼容 API 24-27（直接调 getLongVersionCode 在 Android 7/8 会抛 NoSuchMethodError）
            ret.put("versionCode", (int) PackageInfoCompat.getLongVersionCode(pi));
        } catch (Throwable e) {
            // 捕获 Throwable 而非 Exception，避免 NoSuchMethodError 等 Error 让插件调用永远不返回
            Log.e("AppUpdater", "getAppInfo failed", e);
            ret.put("versionName", "");
            ret.put("versionCode", 0);
        }
        ret.put("packageName", ctx.getPackageName());
        ret.put("canInstall", canInstall(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String urlStr = call.getString("url");
        String sha256 = call.getString("sha256", "");
        if (urlStr == null || !urlStr.startsWith("https://")) {
            call.reject("下载地址无效（仅支持 HTTPS）");
            return;
        }
        cancelled.set(false);
        executor.execute(() -> {
            HttpURLConnection conn = null;
            File tmp = new File(getContext().getCacheDir(), "auction-tycoon-update.apk.part");
            boolean success = false;
            try {
                conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent", "AuctionTycoon-Updater");
                int status = conn.getResponseCode();
                if (status != HttpURLConnection.HTTP_OK) {
                    throw new IllegalStateException("下载失败（HTTP " + status + "）");
                }
                long total = conn.getContentLengthLong();
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long loaded = 0;
                int lastPct = -1;
                try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        if (cancelled.get()) {
                            call.reject("已取消下载");
                            return;
                        }
                        out.write(buf, 0, n);
                        digest.update(buf, 0, n);
                        loaded += n;
                        int pct = total > 0 ? (int) Math.min(100, loaded * 100 / total) : -1;
                        if (pct >= 0 && pct != lastPct && (pct % 2 == 0 || pct == 100)) {
                            lastPct = pct;
                            emitProgress(pct, loaded, total);
                        }
                    }
                }
                String actual = hex(digest.digest());
                if (sha256 != null && !sha256.isEmpty() && !actual.equalsIgnoreCase(sha256)) {
                    throw new IllegalStateException("安装包校验失败（SHA-256 不匹配，已拒绝安装）");
                }
                if (loaded < 1024 * 1024) {
                    throw new IllegalStateException("安装包过小，可能下载不完整");
                }
                File finalFile = new File(getContext().getCacheDir(), "auction-tycoon-update.apk");
                if (finalFile.exists() && !finalFile.delete()) {
                    throw new IllegalStateException("旧安装包清理失败");
                }
                if (!tmp.renameTo(finalFile)) {
                    throw new IllegalStateException("安装包保存失败");
                }
                pendingApk = finalFile;
                success = true;
                emitProgress(100, finalFile.length(), finalFile.length());
                if (!canInstall(getContext())) {
                    call.resolve(new JSObject().put("status", "need_permission"));
                    return;
                }
                boolean launched = launchInstall(finalFile);
                call.resolve(new JSObject().put("status", launched ? "installing" : "install_failed"));
            } catch (Exception e) {
                Log.e("AppUpdater", "download failed", e);
                call.reject(e.getMessage() == null ? "下载更新失败" : e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
                if (!success && tmp.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                }
            }
        });
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        Activity act = getActivity();
        if (act == null) {
            call.resolve(new JSObject().put("status", "unavailable"));
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + act.getPackageName()));
            act.startActivity(intent);
            call.resolve(new JSObject().put("status", "opened"));
        } else {
            call.resolve(new JSObject().put("status", "not_needed"));
        }
    }

    @PluginMethod
    public void installPending(PluginCall call) {
        if (pendingApk == null || !pendingApk.exists()) {
            call.resolve(new JSObject().put("status", "no_pending"));
            return;
        }
        if (!canInstall(getContext())) {
            call.resolve(new JSObject().put("status", "need_permission"));
            return;
        }
        boolean launched = launchInstall(pendingApk);
        call.resolve(new JSObject().put("status", launched ? "installing" : "install_failed"));
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelled.set(true);
        call.resolve(new JSObject().put("status", "cancelled"));
    }

    private boolean launchInstall(File apk) {
        Activity act = getActivity();
        if (act == null) return false;
        try {
            Uri uri = FileProvider.getUriForFile(act, act.getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(intent);
            return true;
        } catch (Exception e) {
            Log.e("AppUpdater", "install intent failed", e);
            return false;
        }
    }

    private void emitProgress(int pct, long loaded, long total) {
        Activity act = getActivity();
        if (act == null) return;
        act.runOnUiThread(() -> notifyListeners("downloadProgress", new JSObject()
                .put("percent", pct)
                .put("loaded", loaded)
                .put("total", total)));
    }

    private static String hex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }
}
