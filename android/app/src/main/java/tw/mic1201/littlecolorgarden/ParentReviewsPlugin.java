package tw.mic1201.littlecolorgarden;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.review.ReviewManagerFactory;

@CapacitorPlugin(name = "ParentReviews")
public final class ParentReviewsPlugin extends Plugin {
    private volatile long expires;

    private void finish(PluginCall call, boolean ok) {
        JSObject data = new JSObject();
        data.put("ok", ok);
        call.resolve(data);
    }

    @SuppressWarnings("deprecation")
    @PluginMethod public void verify(PluginCall call) {
        expires = 0;
        KeyguardManager guard = getContext().getSystemService(KeyguardManager.class);
        if (guard == null || !guard.isDeviceSecure()) { finish(call, false); return; }
        Intent intent = guard.createConfirmDeviceCredentialIntent(
            "en".equals(call.getString("language")) ? "Parent feedback" : "家長回饋", null);
        if (intent == null) { finish(call, false); return; }
        try { startActivityForResult(call, intent, "verified"); }
        catch (RuntimeException unavailable) { finish(call, false); }
    }

    @ActivityCallback private void verified(PluginCall call, ActivityResult result) {
        if (call == null) return;
        boolean ok = result.getResultCode() == Activity.RESULT_OK;
        expires = ok ? SystemClock.elapsedRealtime() + 120000 : 0;
        finish(call, ok);
    }

    @Override protected void handleOnStop() { expires = 0; }
    @PluginMethod public void lock(PluginCall call) { expires = 0; call.resolve(); }

    private boolean valid(Activity activity) {
        return SystemClock.elapsedRealtime() < expires &&
            "tw.mic1201.littlecolorgarden".equals(activity.getPackageName()) &&
            !activity.isFinishing() && !activity.isDestroyed();
    }

    @PluginMethod public void review(PluginCall call) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            if (!valid(activity)) { finish(call, false); return; }
            try {
                if (Boolean.TRUE.equals(call.getBoolean("manual"))) {
                    Uri uri = Uri.parse("https://play.google.com/store/apps/details?id=" + activity.getPackageName());
                    Intent intent = new Intent(Intent.ACTION_VIEW, uri).setPackage("com.android.vending");
                    try { activity.startActivity(intent); }
                    catch (android.content.ActivityNotFoundException e) { activity.startActivity(intent.setPackage(null)); }
                    finish(call, true);
                    return;
                }
                var manager = ReviewManagerFactory.create(activity);
                long session = expires;
                manager.requestReviewFlow().addOnCompleteListener(task -> {
                    if (!task.isSuccessful() || session != expires || !valid(activity) || !activity.hasWindowFocus()) {
                        finish(call, false);
                        return;
                    }
                    manager.launchReviewFlow(activity, task.getResult())
                        .addOnCompleteListener(flow -> finish(call, flow.isSuccessful()));
                });
            } catch (RuntimeException unavailable) { finish(call, false); }
        });
    }
}
