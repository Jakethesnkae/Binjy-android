package io.github.jakethesnkae.watchcloud;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.UiModeManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Shows a Watchcloud full screen. Apart from asking for its address, everything on screen is Watchcloud's own page. */
public class MainActivity extends Activity {
    private SharedPreferences saved;
    private boolean tv;
    private FrameLayout root;
    private WebView web;
    private View panel;  // the address or "can't reach it" screen, while it covers the page
    private View film;   // the video, while it fills the screen
    private WebChromeClient.CustomViewCallback filmClosed;
    private String server;  // what the page is allowed to be; nothing else opens inside the app
    private boolean forget;  // drop the Back history of the server before this one

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        saved = getPreferences(MODE_PRIVATE);
        tv = getSystemService(UiModeManager.class).getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.ground));
        if (Build.VERSION.SDK_INT >= 30) root.setOnApplyWindowInsetsListener((v, all) -> {
            Insets i = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(root);
        makeWeb();
        if (!follow(getIntent())) home();
    }

    private void makeWeb() {
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.ground));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);  // a room starts everyone's video by itself
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " WatchcloudApp/" + BuildConfig.VERSION_NAME + (tv ? " TV" : ""));
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Screen());
        root.addView(web, 0);
    }

    private void home() {
        String to = saved.getString("server", null);
        if (to == null) askAddress();
        else open(to, to + "/");
    }

    private void open(String to, String url) {
        forget |= server != null && !server.equals(to);
        server = to;
        closePanel();
        web.loadUrl(url);
    }

    // ---------- links from outside

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        follow(intent);
    }

    /** Opens watchcloud:https://address/#/room/… and says whether it was one of those. */
    private boolean follow(Intent intent) {
        Uri link = intent.getData();
        if (link == null) return false;
        String url = link.toString().substring(link.getScheme().length() + 1), to = Address.of(url);
        if (!url.matches("https?://.*") || to == null) return false;
        if (to.equals(saved.getString("server", null))) {
            open(to, url);
            return true;
        }
        // Any web page can make such a link, so nobody lands on a stranger's sign-in page without noticing.
        if (server == null) home();
        new AlertDialog.Builder(this).setTitle(R.string.other_title).setMessage(getString(R.string.other, to))
            .setPositiveButton(R.string.open, (d, w) -> open(to, url)).setNegativeButton(R.string.cancel, null).show();
        return true;
    }

    // ---------- the page

    private class Pages extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri link = request.getUrl();
            String url = link.toString(), to = Address.of(url), host = link.getHost();
            boolean here = server.equals(Address.of(view.getUrl()));
            if (!request.isForMainFrame()) return "watchcloud".equals(link.getScheme());
            if ("watchcloud".equals(link.getScheme())) {
                if (here) command(url.substring("watchcloud:".length()));
                return true;
            }
            // Connecting Plex goes through its own site and comes back.
            if (server.equals(to) || "https".equals(link.getScheme()) && host != null && (host.equals("plex.tv") || host.endsWith(".plex.tv"))) return false;
            if (to != null) show(new Intent(Intent.ACTION_VIEW, link));
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (forget) view.clearHistory();
            forget = false;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) lost(getString(R.string.lost_hint));
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            if (server.equals(Address.of(error.getUrl()))) lost(getString(R.string.bad_certificate, server));
        }

        // Android can end the page's process when memory runs out, which would otherwise take the app with it.
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != web) return true;
            closeFilm();
            root.removeView(web);
            web.destroy();
            makeWeb();
            open(server, server + "/");
            return true;
        }
    }

    /** What the page may ask of the app. */
    private void command(String what) {
        if (what.equals("servers")) askAddress();
        else if (what.startsWith("share?"))
            show(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, Uri.decode(what.substring(6))), null));
    }

    private void show(Intent intent) {
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            // TVs often have no browser. Staying where we are is all there is to do.
        }
    }

    // ---------- full screen video

    private class Screen extends WebChromeClient {
        @Override
        public void onShowCustomView(View view, CustomViewCallback closed) {
            closeFilm();
            film = view;
            filmClosed = closed;
            root.setBackgroundColor(Color.BLACK);
            root.addView(view);
            bars(false);
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        }

        @Override
        public void onHideCustomView() {
            closeFilm();
        }

        @Override
        public Bitmap getDefaultVideoPoster() {
            return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);  // instead of a grey play button
        }
    }

    private void closeFilm() {
        if (film == null) return;
        root.removeView(film);
        film = null;
        root.setBackgroundColor(getColor(R.color.ground));
        bars(true);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        filmClosed.onCustomViewHidden();
    }

    @SuppressWarnings("deprecation")
    private void bars(boolean on) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (on) c.show(WindowInsets.Type.systemBars());
            else c.hide(WindowInsets.Type.systemBars());
        } else {
            getWindow().getDecorView().setSystemUiVisibility(on ? 0 : View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    // ---------- the address

    private void askAddress() {
        panel(getString(R.string.where), getString(R.string.where_hint));
        EditText field = panel.findViewById(R.id.field);
        View go = panel.findViewById(R.id.go);
        TextView note = panel.findViewById(R.id.note);
        panel.findViewById(R.id.other).setVisibility(View.GONE);
        field.setText(saved.getString("server", ""));
        field.setSelection(field.length());
        go.setOnClickListener(v -> {
            String to = Address.of(field.getText().toString());
            if (to == null) {
                note.setText(R.string.not_address);
                return;
            }
            getSystemService(InputMethodManager.class).hideSoftInputFromWindow(field.getWindowToken(), 0);
            go.setEnabled(false);
            note.setText(R.string.looking);
            View mine = panel;
            new Thread(() -> {
                String found = null;
                int wrong = R.string.not_watchcloud;
                try {
                    found = find(to);
                } catch (IOException e) {
                    wrong = R.string.not_found;
                }
                String at = found, sorry = getString(wrong, to);
                runOnUiThread(() -> {
                    if (mine != panel) return;
                    go.setEnabled(true);
                    if (at == null) {
                        note.setText(sorry);
                        return;
                    }
                    saved.edit().putString("server", at).apply();
                    open(at, at + "/");
                });
            }).start();
        });
        field.setOnEditorActionListener((v, action, key) -> {
            if (go.isEnabled() && (key == null || key.getAction() == android.view.KeyEvent.ACTION_DOWN)) go.performClick();
            return true;
        });
        field.requestFocus();
    }

    /** The address Watchcloud answers at, after any redirects, or null if it's something else. */
    private static String find(String to) throws IOException {
        for (int hops = 0; to != null && hops < 4; hops++) {
            HttpURLConnection c = (HttpURLConnection) new URL(to + "/api/auth/options").openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            try {
                int status = c.getResponseCode();
                if (status >= 300 && status < 400 && c.getHeaderField("Location") != null) {
                    String next = Address.of(new URL(c.getURL(), c.getHeaderField("Location")).toString());
                    if (to.equals(next)) return null;
                    to = next;
                    continue;
                }
                if (status != 200) return null;
                byte[] start = new byte[2000];
                int n = 0;
                try (InputStream in = c.getInputStream()) {
                    for (int got; n < start.length && (got = in.read(start, n, start.length - n)) > 0; ) n += got;
                }
                return new String(start, 0, n, StandardCharsets.UTF_8).contains("\"setup\":") ? to : null;
            } finally {
                c.disconnect();
            }
        }
        return null;
    }

    private void lost(String why) {
        panel(getString(R.string.lost, server), why);
        panel.findViewById(R.id.field).setVisibility(View.GONE);
        TextView go = panel.findViewById(R.id.go);
        go.setText(R.string.again);
        go.setOnClickListener(v -> open(server, server + "/"));
        panel.findViewById(R.id.other).setOnClickListener(v -> askAddress());
        go.requestFocus();
    }

    private void panel(String title, String text) {
        closeFilm();
        closePanel();
        panel = getLayoutInflater().inflate(R.layout.panel, root, false);
        this.<TextView>findIn(R.id.title).setText(title);
        this.<TextView>findIn(R.id.text).setText(text);
        web.setVisibility(View.GONE);  // so the remote can't reach the page behind
        root.addView(panel);
    }

    private <T extends View> T findIn(int id) {
        return panel.findViewById(id);
    }

    private void closePanel() {
        if (panel != null) root.removeView(panel);
        panel = null;
        web.setVisibility(View.VISIBLE);
        web.requestFocus();
    }

    // ---------- Back, and leaving

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (film != null) closeFilm();
        else if (panel != null) {
            if (panel.findViewById(R.id.field).getVisibility() == View.VISIBLE && web.getUrl() != null && server.equals(Address.of(web.getUrl()))) closePanel();
            else finish();
        } else web.evaluateJavascript("typeof appBack === 'function' && appBack()", done -> {
            if ("true".equals(done)) return;
            if (web.canGoBack()) web.goBack();
            else finish();
        });
    }

    @Override
    protected void onStart() {
        super.onStart();
        web.onResume();
    }

    @Override
    protected void onStop() {
        super.onStop();
        web.onPause();  // stops the sound too
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
