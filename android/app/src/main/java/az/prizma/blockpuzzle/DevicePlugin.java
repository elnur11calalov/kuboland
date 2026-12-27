package az.prizma.blockpuzzle;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.Window;
import android.view.WindowManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;

/** Oyunun telefonla yüngül əlaqəsi: titrəşim naxışı bir çağırışla, ekranın kadr tezliyi. */
@CapacitorPlugin(name = "KubolandDevice")
public class DevicePlugin extends Plugin {

    /** t — hissələrin uzunluğu (ms), a — hər hissənin gücü (0 — fasilə, 255 — ən güclü). Cavab qaytarmır. */
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void vibrate(PluginCall call) {
        try {
            JSArray t = call.getArray("t");
            JSArray a = call.getArray("a");
            Vibrator vibrator = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
            if (t == null || a == null || t.length() == 0 || t.length() != a.length() || vibrator == null || !vibrator.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                long[] timings = new long[t.length()];
                int[] amps = new int[t.length()];
                for (int i = 0; i < timings.length; i++) {
                    timings[i] = t.getLong(i);
                    amps[i] = Math.max(0, Math.min(255, a.getInt(i)));
                }
                vibrator.vibrate(VibrationEffect.createWaveform(timings, amps, -1));
            } else {
                vibrator.vibrate(onOff(t, a), -1);
            }
        } catch (JSONException | RuntimeException e) {
            // titrəşim olmasa da oyun davam edir
        }
    }

    /** Köhnə Android gücü tənzimləmir: fasilə, titrəşim, fasilə, titrəşim… */
    private static long[] onOff(JSArray t, JSArray a) throws JSONException {
        List<Long> out = new ArrayList<>();
        out.add(0L);
        for (int i = 0; i < t.length(); i++) {
            boolean on = a.getInt(i) > 0;
            int last = out.size() - 1;
            if (on == (last % 2 == 1)) out.set(last, out.get(last) + t.getLong(i));
            else out.add(t.getLong(i));
        }
        long[] r = new long[out.size()];
        for (int i = 0; i < r.length; i++) r[i] = out.get(i);
        return r;
    }

    /**
     * Zəif telefonda ekran 90/120 Hz yox, sabit 60 Hz işləsin (on = true): kadra 8–11 ms yox, 16,7 ms vaxt qalır,
     * hərəkət bərabər olur, telefon az qızır. on = false — telefonun öz seçimi.
     */
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void steady(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return; // köhnə Androiddə dəyişmə ekranı qaraldıb açır
        final float rate = Boolean.TRUE.equals(call.getBoolean("on", false)) ? 60f : 0f;
        getActivity().runOnUiThread(() -> {
            Window w = getActivity().getWindow();
            WindowManager.LayoutParams p = w.getAttributes();
            if (p.preferredRefreshRate == rate) return;
            p.preferredRefreshRate = rate;
            w.setAttributes(p);
        });
    }

    /** Ayarlardakı ölçü hesabatı üçün: ekranın tezliyi, yığmanın növü. */
    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        r.put("hz", Math.round(getActivity().getWindowManager().getDefaultDisplay().getRefreshRate()));
        r.put("debug", (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        r.put("model", Build.MODEL);
        call.resolve(r);
    }
}
