package io.github.weslehycarmo30.olimpo;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // OLIMPO-109: the screens live in the page, not in the browser history. The back button asks
        // the page first (window.olimpoBack, src/ui/App.tsx); Android handles it only when the page
        // is on its first screen. Before this, back closed the app from inside a room.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() == null ? null : getBridge().getWebView();
                if (webView == null) {
                    leaveToAndroid(this);
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){try{return window.olimpoBack?window.olimpoBack()===true:false}catch(e){return false}})()",
                    value -> {
                        if (!"true".equals(value)) leaveToAndroid(this);
                    }
                );
            }
        });
    }

    private void leaveToAndroid(OnBackPressedCallback callback) {
        callback.setEnabled(false);
        getOnBackPressedDispatcher().onBackPressed();
        callback.setEnabled(true);
    }
}
