package com.xingshuwen.propool;

import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    finish();
                    return;
                }
                String js = "(function(){"
                    + "var g=window.__PROPOOL__&&window.__PROPOOL__.game;"
                    + "var menu=document.querySelector('#screen-menu.active');"
                    + "var overlay=document.querySelector('.screen.active:not(#screen-menu)');"
                    + "if(menu&&(!g||g.phase==='menu')&&!overlay)return 'exit';"
                    + "var stayBtn=document.querySelector('#screen-exit-confirm.active #btn-exit-stay-x');"
                    + "if(stayBtn){stayBtn.click();return 'handled';}"
                    + "var onlineBack=document.querySelector('#screen-online.active .online-back');"
                    + "if(onlineBack){onlineBack.click();return 'handled';}"
                    + "document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));"
                    + "return 'handled';"
                    + "})()";
                webView.evaluateJavascript(js, value -> {
                    if ("\"exit\"".equals(value)) {
                        finish();
                    }
                });
            }
        });
    }
}
