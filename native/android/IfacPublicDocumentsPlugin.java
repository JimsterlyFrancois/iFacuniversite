package ht.edu.ifac.universite;

import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.content.ContentValues;
import android.database.Cursor;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;

@CapacitorPlugin(name = "IfacPublicDocuments")
public class IfacPublicDocumentsPlugin extends Plugin {
    private static final String ROOT = "iFac Universite/";

    private boolean supported(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Le stockage documentaire public iFac nécessite Android 10 ou une version ultérieure.", "UNSUPPORTED_ANDROID_VERSION");
            return false;
        }
        return true;
    }

    private void ensureFolderMarker(String relativePath, String markerName, String noteText) throws Exception {
        Uri collection = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        String selection = MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + "=?";
        try (Cursor cursor = getContext().getContentResolver().query(
                collection,
                new String[] { MediaStore.MediaColumns._ID },
                selection,
                new String[] { relativePath, markerName },
                null)) {
            if (cursor != null && cursor.moveToFirst()) return;
        }

        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, markerName);
        values.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri marker = getContext().getContentResolver().insert(collection, values);
        if (marker == null) throw new IllegalStateException("Android n'a pas pu créer le dossier " + relativePath + ".");

        try {
            byte[] note = noteText.getBytes(java.nio.charset.StandardCharsets.UTF_8);
            try (OutputStream output = getContext().getContentResolver().openOutputStream(marker, "w")) {
                if (output == null) throw new IllegalStateException("Impossible de finaliser le dossier " + relativePath + ".");
                output.write(note);
                output.flush();
            }
            ContentValues ready = new ContentValues();
            ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (getContext().getContentResolver().update(marker, ready, null, null) != 1) {
                throw new IllegalStateException("Android n'a pas publié le dossier " + relativePath + ".");
            }
        } catch (Exception error) {
            try { getContext().getContentResolver().delete(marker, null, null); } catch (Exception ignored) {}
            throw error;
        }
    }

    private void ensureRootFolder() throws Exception {
        String rootPath = Environment.DIRECTORY_DOCUMENTS + "/" + ROOT;
        ensureFolderMarker(rootPath, "iFac - dossier documentaire.txt",
                "Espace de fichiers iFac Universite.\\nLes fichiers personnels et pieces jointes sont conserves sous forme chiffree.\\n");
        ensureFolderMarker(rootPath + "iFac document/", "iFac - dossier documents.txt",
                "Documents de cours et fichiers recus. Contenu chiffre, ouverture depuis iFac.\\n");
        ensureFolderMarker(rootPath + "iFac audio/", "iFac - dossier audio.txt",
                "Enregistrements et pieces audio. Contenu chiffre, ouverture depuis iFac.\\n");
        ensureFolderMarker(rootPath + "iFac annonces/", "iFac - dossier annonces.txt",
                "Visuels et pieces jointes des annonces. Contenu chiffre, ouverture depuis iFac.\\n");
    }

    @PluginMethod
    public void ensureRoot(PluginCall call) {
        if (!supported(call)) return;
        try {
            ensureRootFolder();
            JSObject result = new JSObject();
            result.put("created", true);
            result.put("root", Environment.DIRECTORY_DOCUMENTS + "/" + ROOT);
            result.put("folders", new org.json.JSONArray()
                    .put("iFac document")
                    .put("iFac audio")
                    .put("iFac annonces"));
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Impossible de préparer les dossiers iFac." : error.getMessage(), "DOCUMENT_ROOT_FAILED");
        }
    }

    private String safeRelativePath(String value) {
        String candidate = value == null ? "DOCUMENTS/IMPORTS" : value.trim();
        if (candidate.isEmpty() || candidate.startsWith("/") || candidate.contains("..")) {
            throw new IllegalArgumentException("Chemin documentaire invalide.");
        }
        String[] parts = candidate.split("/");
        StringBuilder safe = new StringBuilder(Environment.DIRECTORY_DOCUMENTS).append("/").append(ROOT);
        for (String part : parts) {
            String segment = part.trim().replaceAll("[^A-Za-z0-9_-]", "_");
            if (segment.isEmpty()) throw new IllegalArgumentException("Segment de dossier invalide.");
            safe.append(segment).append("/");
        }
        return safe.toString();
    }

    private Uri parseOwnedUri(PluginCall call, String value) {
        Uri uri = Uri.parse(value == null ? "" : value);
        if (!"content".equals(uri.getScheme()) || !"media".equals(uri.getAuthority())) {
            throw new IllegalArgumentException("Référence de fichier iFac invalide.");
        }
        String relativePath = null;
        try (Cursor cursor = getContext().getContentResolver().query(
                uri,
                new String[] { MediaStore.MediaColumns.RELATIVE_PATH },
                null,
                null,
                null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int column = cursor.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH);
                if (column >= 0) relativePath = cursor.getString(column);
            }
        }
        if (relativePath == null || !relativePath.startsWith(Environment.DIRECTORY_DOCUMENTS + "/" + ROOT)) {
            throw new IllegalArgumentException("Le fichier ne se trouve pas dans l’espace documentaire iFac.");
        }
        return uri;
    }

    @PluginMethod
    public void save(PluginCall call) {
        if (!supported(call)) return;
        String encoded = call.getString("data");
        String displayName = call.getString("displayName");
        if (encoded == null || displayName == null || displayName.trim().isEmpty()) {
            call.reject("Le contenu et le nom du document sont obligatoires.", "INVALID_ARGUMENT");
            return;
        }
        Uri item = null;
        try {
            ensureRootFolder();
            String relativePath = safeRelativePath(call.getString("relativePath"));
            String safeName = displayName.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
            if (safeName.isEmpty()) throw new IllegalArgumentException("Nom de fichier invalide.");
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, call.getString("mimeType", "application/octet-stream"));
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            item = getContext().getContentResolver().insert(MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values);
            if (item == null) throw new IllegalStateException("Android n'a pas créé le fichier documentaire.");
            byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
            try (OutputStream output = getContext().getContentResolver().openOutputStream(item, "w")) {
                if (output == null) throw new IllegalStateException("Impossible d'écrire le document.");
                output.write(bytes);
                output.flush();
            }
            ContentValues ready = new ContentValues();
            ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
            int published = getContext().getContentResolver().update(item, ready, null, null);
            if (published != 1) {
                throw new IllegalStateException("Android n'a pas pu finaliser la publication du document.");
            }
            JSObject result = new JSObject();
            result.put("uri", item.toString());
            result.put("relativePath", relativePath);
            result.put("displayName", safeName);
            result.put("sizeBytes", bytes.length);
            call.resolve(result);
        } catch (Exception error) {
            if (item != null) {
                try { getContext().getContentResolver().delete(item, null, null); } catch (Exception ignored) {}
            }
            call.reject(error.getMessage() == null ? "Échec de l'enregistrement documentaire." : error.getMessage(), "DOCUMENT_WRITE_FAILED");
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        if (!supported(call)) return;
        try {
            Uri uri = parseOwnedUri(call, call.getString("uri"));
            try (InputStream input = getContext().getContentResolver().openInputStream(uri);
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if (input == null) throw new IllegalStateException("Document introuvable.");
                byte[] buffer = new byte[32768];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                JSObject result = new JSObject();
                result.put("data", Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP));
                call.resolve(result);
            }
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Lecture du document impossible." : error.getMessage(), "DOCUMENT_READ_FAILED");
        }
    }

    @PluginMethod
    public void delete(PluginCall call) {
        if (!supported(call)) return;
        try {
            Uri uri = parseOwnedUri(call, call.getString("uri"));
            int deleted = getContext().getContentResolver().delete(uri, null, null);
            JSObject result = new JSObject();
            result.put("deleted", deleted > 0);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Suppression du document impossible." : error.getMessage(), "DOCUMENT_DELETE_FAILED");
        }
    }
}
