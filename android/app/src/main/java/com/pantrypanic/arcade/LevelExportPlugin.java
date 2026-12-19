package com.pantrypanic.arcade;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "LevelExport")
public class LevelExportPlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name");
        String json = call.getString("json");
        if (name == null || name.isEmpty() || json == null) {
            call.reject("A file name and level JSON are required.");
            return;
        }

        File staged = null;
        try {
            staged = File.createTempFile("level-export-", ".json", getContext().getCacheDir());
            try (FileOutputStream output = new FileOutputStream(staged)) {
                output.write(json.getBytes(StandardCharsets.UTF_8));
            }
        } catch (IOException error) {
            if (staged != null) staged.delete();
            call.reject("Could not prepare the level file.", error);
            return;
        }

        // Capacitor saves pending call options in Android activity state.
        call.getData().remove("json");
        File snapshot = staged;
        call.getData().put("snapshot", snapshot.getName());
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_TITLE, name);
        getBridge().executeOnMainThread(() -> {
            try {
                startActivityForResult(call, intent, "documentSelected");
            } catch (ActivityNotFoundException error) {
                snapshot.delete();
                call.reject("No document picker is available.", error);
            }
        });
    }

    @ActivityCallback
    private void documentSelected(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String snapshotName = call.getString("snapshot");
        if (snapshotName == null) {
            call.reject("The level file could not be restored.");
            return;
        }
        File snapshot = new File(getContext().getCacheDir(), snapshotName);
        getBridge().execute(() -> {
            try {
                if (result.getResultCode() == Activity.RESULT_CANCELED) {
                    call.resolve(new JSObject().put("saved", false));
                    return;
                }
                Intent data = result.getData();
                Uri uri = data == null ? null : data.getData();
                if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
                    call.reject("The document picker did not return a destination.");
                    return;
                }
                try (
                    FileInputStream input = new FileInputStream(snapshot);
                    OutputStream output = getContext().getContentResolver().openOutputStream(uri, "wt")
                ) {
                    if (output == null) throw new IOException("The document could not be opened.");
                    byte[] buffer = new byte[8192];
                    int length;
                    while ((length = input.read(buffer)) != -1) output.write(buffer, 0, length);
                }
                call.resolve(new JSObject().put("saved", true));
            } catch (IOException | SecurityException error) {
                call.reject("Could not write the level file.", error);
            } finally {
                snapshot.delete();
            }
        });
    }
}
