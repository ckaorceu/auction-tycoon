package com.ckaorceu.auctiontycoon;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private final Handler immersiveHandler = new Handler(Looper.getMainLooper());
    private final Runnable immersiveRunnable = new Runnable() {
        @Override
        public void run() {
            applyImmersiveMode();
        }
    };
    private final int[] immersiveDelaysMs = new int[] { 250, 800, 1800, 3500 };
    private String lastSafeInsetsKey = "";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        applyImmersiveMode();
        scheduleImmersiveReapply();
        attachNativeSafeAreaInsets();
    }

    @Override
    public void onStart() {
        super.onStart();
        applyImmersiveMode();
    }

    @Override
    public void onResume() {
        super.onResume();
        applyImmersiveMode();
        scheduleImmersiveReapply();
    }

    @Override
    public void onPostResume() {
        super.onPostResume();
        applyImmersiveMode();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveMode();
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        lastSafeInsetsKey = "";
        applyImmersiveMode();
        scheduleImmersiveReapply();
    }

    @Override
    public void onDestroy() {
        immersiveHandler.removeCallbacksAndMessages(null);
        View decor = getWindow() != null ? getWindow().getDecorView() : null;
        if (decor != null) {
            ViewCompat.setOnApplyWindowInsetsListener(decor, null);
        }
        super.onDestroy();
    }

    private void scheduleImmersiveReapply() {
        immersiveHandler.removeCallbacks(immersiveRunnable);
        for (int delay : immersiveDelaysMs) {
            immersiveHandler.postDelayed(immersiveRunnable, delay);
        }
    }

    /**
     * 直接把系统刘海 / 挖孔安全距离注入 CSS 自定义变量（--native-safe-*），
     * 避免部分国产 ROM 在隐藏状态栏后 CSS env(safe-area-inset-*) 返回 0 导致按钮/文字伸进挖孔被遮挡。
     */
    private void attachNativeSafeAreaInsets() {
        final Window window = getWindow();
        if (window == null) return;
        View decor = window.getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(decor, (v, insets) -> {
            pushSafeAreaCssVars(insets);
            return ViewCompat.onApplyWindowInsets(v, insets);
        });
        ViewCompat.requestApplyInsets(decor);
    }

    private void pushSafeAreaCssVars(WindowInsetsCompat insets) {
        float density = getResources().getDisplayMetrics().density;
        if (density <= 0f) density = 1f;
        Insets cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout());
        Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
        // 系统栏可见（如用户边缘滑动临时唤出）时叠加其占位，避免底部按钮被临时导航栏盖住
        boolean barsVisible = insets.isVisible(WindowInsetsCompat.Type.systemBars());
        int leftPx = Math.max(cutout.left, barsVisible ? bars.left : 0);
        int topPx = Math.max(cutout.top, 0);
        int rightPx = Math.max(cutout.right, barsVisible ? bars.right : 0);
        int bottomPx = Math.max(cutout.bottom, barsVisible ? bars.bottom : 0);

        final int l = Math.round(leftPx / density);
        final int t = Math.round(topPx / density);
        final int r = Math.round(rightPx / density);
        final int b = Math.round(bottomPx / density);
        String key = l + "," + t + "," + r + "," + b;
        if (key.equals(lastSafeInsetsKey)) return;
        lastSafeInsetsKey = key;

        final String js = "(function(){var s=document.documentElement.style;"
            + "s.setProperty('--native-safe-left','" + l + "px');"
            + "s.setProperty('--native-safe-top','" + t + "px');"
            + "s.setProperty('--native-safe-right','" + r + "px');"
            + "s.setProperty('--native-safe-bottom','" + b + "px');})();";
        final WebView webView = bridge != null ? bridge.getWebView() : null;
        if (webView != null) {
            webView.post(new Runnable() {
                @Override
                public void run() {
                    if (bridge != null && bridge.getWebView() != null) {
                        bridge.getWebView().evaluateJavascript(js, null);
                    }
                }
            });
        }
    }

    /**
     * 沉浸式全屏：隐藏系统状态栏与导航栏，允许用户从边缘短暂滑出（自动收回），
     * 并让内容延伸到刘海/挖孔区域，由前端 --native-safe-* / env(safe-area-inset-*) 做避让。
     */
    private void applyImmersiveMode() {
        Window window = getWindow();
        if (window == null) return;

        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attrs = window.getAttributes();
            attrs.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(attrs);
        }

        View decor = window.getDecorView();
        decor.setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        );

        WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(window, decor);
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }
}
