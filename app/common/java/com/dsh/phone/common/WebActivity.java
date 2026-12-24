package com.dsh.phone.common;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static com.dsh.phone.common.Ui.dp;

/** Local web client. The launcher keeps both the launch token and the service
 * controls out of page scripts. WebView only receives the signed browser cookie. */
public class WebActivity extends Activity {
    private String authority, homeUrl;
    private static final int REQ_FILE_CHOOSER = 4701;
    private static final int REQ_MICROPHONE = 4702;
    private PermissionRequest microphone;
    private boolean permissionDialog;
    private static final int MAX_RETRIES = 6;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView web;
    private LinearLayout root;
    private LinearLayout notice, recovery;
    private boolean handlingBack, newConversation, stopped, reconnectPending;
    private long lastRecovery;
    private int foreground;
    private void launchPhone(boolean management) {
        launchPhone(management, false);
    }

    private void launchPhone(boolean management, boolean confirmRestart) {
        Intent i = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (i == null) return;
        startActivity(new Intent().setComponent(i.getComponent())
            .putExtra("manage", management).putExtra("fromWeb", true)
            .putExtra("confirmRestart", confirmRestart));
    }

    @Override protected void onStop() {
        stopped = true;
        cancelMicrophone();
        reconnectPending = false;
        ++foreground;
        super.onStop();
    }

    @Override protected void onResume() {
        super.onResume();
        if (!stopped) return;
        stopped = false;
        if (web == null || loading || notice.getVisibility() == View.VISIBLE) return;
        // HyperOS can freeze Termux independently of this activity. Leave a
        // healthy page (including its unsent draft) completely untouched.
        int current = ++foreground;
        new Thread(() -> {
            if (reachable(this)) return;
            runOnUiThread(() -> {
                if (current != foreground) return;
                // Connection refused normally arrives before the resume
                // animation grants window focus. Defer, never drop the retry.
                reconnectPending = true;
                recoverIfVisible();
            });
        }, "dsh-reconnect").start();
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) recoverIfVisible();
    }

    private void recoverIfVisible() {
        if (!reconnectPending || stopped || isFinishing() || isDestroyed() || !hasWindowFocus()) return;
        reconnectPending = false;
        long now = android.os.SystemClock.uptimeMillis();
        // Back from a failed recovery must not send the user straight back.
        if (lastRecovery != 0 && now - lastRecovery < 10000) return;
        lastRecovery = now;
        launchPhone(false);
    }

    private long lastBack;
    private TextView message;
    private ProgressBar spinner;
    private int attempt, retries;
    private boolean loading, rendererGone;
    private ValueCallback<Uri[]> fileCallback;

    private static String localAuthority(android.content.Context context) {
        return context.getPackageName().endsWith(".preview") ? "127.0.0.1:3081" : "127.0.0.1:3080";
    }

    /** Probe without sharing any credentials. An HTTP 401 is a live server. */
    public static boolean reachable(android.content.Context context) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL("http://" + localAuthority(context) + "/").openConnection(Proxy.NO_PROXY);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(1800);
            c.setReadTimeout(1800);
            int code = c.getResponseCode();
            return code > 0 && code < 500;
        } catch (IOException ignored) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        newConversation = state == null && getIntent().getBooleanExtra("newConversation", false);
        authority = localAuthority(this);
        homeUrl = "http://" + authority + "/";
        root = Ui.vbox(this, 0);
        FrameLayout frame = new FrameLayout(this);
        root.addView(frame, new LinearLayout.LayoutParams(-1, 0, 1));

        WebView.setWebContentsDebuggingEnabled(
            (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        web.setBackgroundColor(Ui.surface(this));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new LocalClient());
        web.setWebChromeClient(new PhoneChromeClient());
        frame.addView(web);

        notice = Ui.vbox(this, 24);
        notice.setGravity(Gravity.CENTER);
        notice.setBackgroundColor(Ui.background(this));
        notice.setClickable(true);
        spinner = new ProgressBar(this);
        notice.addView(spinner, dp(this, 32), dp(this, 32));
        message = Ui.text(this, "", 15, false);
        message.setGravity(Gravity.CENTER);
        message.setPadding(0, dp(this, 16), 0, 0);
        message.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        notice.addView(message);
        recovery = Ui.row(this);
        recovery.setGravity(Gravity.CENTER);
        Button refresh = Ui.button(this, "刷新", false);
        Button manage = Ui.button(this, "管理", false);
        refresh.setOnClickListener(v -> restart());
        manage.setOnClickListener(v -> launchPhone(true));
        recovery.addView(refresh);
        recovery.addView(manage);
        notice.addView(recovery);
        frame.addView(notice);
        Ui.mount(this, root);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        restart();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        reconnectPending = false;
        ++foreground;
        newConversation = intent.getBooleanExtra("newConversation", false);
        restart();
    }

    private void restart() {
        if (rendererGone) {
            recreate();
            return;
        }
        handlingBack = false;
        loading = false;
        cancelMicrophone();
        web.stopLoading();
        handler.removeCallbacksAndMessages(null);
        retries = 0;
        connect();
    }

    private void show(String text, boolean waiting) {
        notice.setVisibility(View.VISIBLE);
        message.setText(text);
        recovery.setVisibility(waiting ? View.GONE : View.VISIBLE);
        spinner.setVisibility(waiting ? View.VISIBLE : View.GONE);
    }

    private void connect() {
        int current = ++attempt;
        String token = getSharedPreferences("dsh-phone", MODE_PRIVATE).getString("web-token", "");
        if (token.isEmpty()) {
            show("尚未取得本机登录令牌，请回到「管理」重新打开 DSH。", false);
            return;
        }
        show("正在连接本机 DSH…", true);
        String cookie = CookieManager.getInstance().getCookie(homeUrl);
        String userAgent = web.getSettings().getUserAgentString();
        new Thread(() -> {
            try {
                String signed = exchange(token, cookie, userAgent);
                handler.post(() -> {
                    if (current != attempt) return;
                    if (signed == null) {
                        show("本机登录已失效，请回到「管理」重新打开 DSH。", false);
                        return;
                    }
                    CookieManager.getInstance().setCookie(homeUrl, signed, ok -> {
                        if (current != attempt) return;
                        if (!ok) {
                            show("无法保存登录状态，请检查系统 WebView 并重试。", false);
                            return;
                        }
                        loading = true;
                        web.loadUrl(homeUrl + (newConversation ? "#dsh-home" : ""));
                    });
                });
            } catch (IOException ignored) {
                // Never display exceptions containing the launch URL.
                handler.post(() -> { if (current == attempt) retry(); });
            }
        }, "dsh-web-login").start();
    }

    /** Match the upstream exchange. An unrecognized response or redirect must not
     * receive the token a second time, even if a proxy is configured on Android. */
    private String exchange(String token, String cookie, String userAgent) throws IOException {
        URL url = new URL(homeUrl + "?token=" + Uri.encode(token));
        HttpURLConnection c = (HttpURLConnection) url.openConnection(Proxy.NO_PROXY);
        try {
            c.setConnectTimeout(3000);
            c.setReadTimeout(8000);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setRequestProperty("User-Agent", userAgent);
            if (cookie != null) c.setRequestProperty("Cookie", cookie);
            int code = c.getResponseCode();
            if (code >= 500) throw new IOException();
            if (code != 303) return null;
            for (Map.Entry<String, List<String>> header : c.getHeaderFields().entrySet()) {
                if (!"Set-Cookie".equalsIgnoreCase(header.getKey())) continue;
                for (String line : header.getValue()) {
                    if (line.startsWith("dsh-auth-") && !line.contains("=;")) return line;
                }
            }
            return null;
        } finally {
            c.disconnect();
        }
    }

    private void retry() {
        loading = false;
        ++attempt;
        if (++retries > MAX_RETRIES) {
            show("本机服务未响应，请点「管理」重新启动，或查看运行记录。", false);
            return;
        }
        show("正在等待本机服务 · " + retries + " / " + MAX_RETRIES, true);
        handler.postDelayed(this::connect, Math.min(8000, 1000 << retries));
    }

    private boolean local(Uri uri) {
        return uri != null && "http".equals(uri.getScheme()) && authority.equals(uri.getEncodedAuthority());
    }

    // The Web theme can differ from the system theme. Match the safe areas
    // around the cutout and gestures without exposing a native JS interface.
    private void syncSystemBars() {
        if (web == null || web.getUrl() == null || !local(Uri.parse(web.getUrl()))) return;
        web.evaluateJavascript("document.documentElement.style.colorScheme", value -> {
            if (web == null || notice.getVisibility() == View.VISIBLE) return;
            boolean light = "\"light\"".equals(value);
            if (!light && !"\"dark\"".equals(value)) return;
            int color = light ? Color.WHITE : Color.rgb(20, 20, 20);
            root.setBackgroundColor(color);
            if (Build.VERSION.SDK_INT < 30) {
                getWindow().setStatusBarColor(color);
                if (Build.VERSION.SDK_INT >= 26) getWindow().setNavigationBarColor(color);
            }
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            getWindow().getDecorView().setSystemUiVisibility(light ? flags : 0);
        });
    }

    private final class LocalClient extends WebViewClient {
        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            cancelMicrophone();
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!request.isForMainFrame() || local(uri)) return false;
            if ("dsh-phone".equals(uri.getScheme()) && request.hasGesture()
                    && view.getUrl() != null && local(Uri.parse(view.getUrl()))) {
                if ("dsh-phone://manage".equals(uri.toString())) launchPhone(true);
                else if ("dsh-phone://restart".equals(uri.toString())) launchPhone(true, true);
                else if ("dsh-phone://refresh".equals(uri.toString())) view.post(WebActivity.this::restart);
                return true;
            }
            if (request.hasGesture() && ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))
                    && uri.getHost() != null && uri.getUserInfo() == null) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (RuntimeException ignored) {
                    Toast.makeText(WebActivity.this, "无法打开链接", Toast.LENGTH_SHORT).show();
                }
            }
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            // shouldOverrideUrlLoading does not cover POST navigations.
            if (request.isForMainFrame() && !local(request.getUrl())) {
                return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            }
            return null;
        }

        @Override
        public void onPageCommitVisible(WebView view, String url) {
            if (!loading || !local(Uri.parse(url))) return;
            loading = false;
            retries = 0;
            newConversation = false;
            lastRecovery = 0;
            view.clearHistory();
            notice.setVisibility(View.GONE);
            handler.postDelayed(WebActivity.this::syncSystemBars, 650);
            handler.postDelayed(WebActivity.this::syncSystemBars, 2200);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && local(request.getUrl())) retry();
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (!request.isForMainFrame()) return;
            if (response.getStatusCode() >= 500) retry();
            else {
                loading = false;
                show("本机页面返回 HTTP " + response.getStatusCode() + "，请回到「管理」重新打开。", false);
            }
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            rendererGone = true;
            ++attempt;
            handler.removeCallbacksAndMessages(null);
            releaseWebView();
            show("系统已关闭网页进程，请点「刷新」重新打开。", false);
            return true;
        }
    }

    // WebView permission and the Android runtime permission are separate.
    // Only the current app's loopback origin can request microphone input.
    private boolean microphoneAllowed(PermissionRequest request) {
        String[] resources = request.getResources();
        return !stopped && !isFinishing() && !isDestroyed() && !loading
            && web != null && web.getUrl() != null && local(Uri.parse(web.getUrl()))
            && notice.getVisibility() != View.VISIBLE && local(request.getOrigin())
            && resources.length == 1 && PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0]);
    }

    private void cancelMicrophone() {
        PermissionRequest request = microphone;
        microphone = null;
        if (request != null) request.deny();
    }

    private void answerMicrophone() {
        PermissionRequest request = microphone;
        microphone = null;
        if (request == null) return;
        if (!microphoneAllowed(request)) {
            request.deny();
        } else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            request.deny();
            new AlertDialog.Builder(this)
                .setTitle("需要麦克风权限")
                .setMessage("语音输入需要允许本应用使用麦克风。在应用信息的权限管理中开启后，再点一次语音输入。")
                .setNegativeButton("取消", null)
                .setPositiveButton("打开应用信息", (d, w) -> {
                    try {
                        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.fromParts("package", getPackageName(), null)));
                    } catch (RuntimeException ignored) {
                        Toast.makeText(this, "请在系统设置中打开本应用的麦克风权限", Toast.LENGTH_LONG).show();
                    }
                }).show();
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != REQ_MICROPHONE) return;
        permissionDialog = false;
        if (results.length == 0) cancelMicrophone();
        else answerMicrophone();
    }

    private final class PhoneChromeClient extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) {
            if (permissionDialog || microphone != null || !hasWindowFocus() || !microphoneAllowed(request)) {
                request.deny();
                return;
            }
            microphone = request;
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                answerMicrophone();
                return;
            }
            permissionDialog = true;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MICROPHONE);
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest request) {
            if (microphone == request) microphone = null;
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null || view.getUrl() == null || !local(Uri.parse(view.getUrl()))) return false;
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            String[] types = params.getAcceptTypes();
            if (types != null && types.length == 1 && types[0].matches("[\\w.+-]+/[\\w.+*-]+")) {
                picker.setType(types[0]);
            }
            try {
                startActivityForResult(picker, REQ_FILE_CHOOSER);
                fileCallback = callback;
                return true;
            } catch (RuntimeException ignored) {
                Toast.makeText(WebActivity.this, "无法打开系统文件选择器", Toast.LENGTH_SHORT).show();
                return false;
            }
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code != REQ_FILE_CHOOSER) {
            super.onActivityResult(code, result, data);
            return;
        }
        if (fileCallback == null) return;
        ArrayList<Uri> files = new ArrayList<>();
        if (result == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            for (int i = 0; i < (clip == null ? 1 : clip.getItemCount()); i++) {
                Uri uri = clip == null ? data.getData() : clip.getItemAt(i).getUri();
                if (uri != null && "content".equals(uri.getScheme())
                        && checkUriPermission(uri, Process.myPid(), Process.myUid(),
                            Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED) {
                    files.add(uri);
                }
            }
        }
        fileCallback.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
        fileCallback = null;
    }

    private void back() {
        if (web == null || notice.getVisibility() == View.VISIBLE) {
            finish();
            return;
        }
        // No JavaScript interface: the mobile client may consume back to close
        // its foreground menu, drawer or panel, but cannot call native methods.
        long now = android.os.SystemClock.uptimeMillis();
        if (handlingBack || now - lastBack < 160) return;
        lastBack = now;
        handlingBack = true;
        int page = attempt;
        web.evaluateJavascript("window.dispatchEvent(new Event('dsh-phone:back',{cancelable:true}))", value -> {
            handlingBack = false;
            syncSystemBars();
            if (page != attempt || web == null || isFinishing() || !"true".equals(value)) return;
            if (web.canGoBack()) web.goBack();
            else moveTaskToBack(true);
        });
    }

    @Override public void onBackPressed() { back(); }

    private void releaseWebView() {
        cancelMicrophone();
        if (fileCallback != null) {
            fileCallback.onReceiveValue(null);
            fileCallback = null;
        }
        if (web != null) {
            ((FrameLayout) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
    }

    @Override
    protected void onDestroy() {
        ++attempt;
        handler.removeCallbacksAndMessages(null);
        releaseWebView();
        super.onDestroy();
    }
}
