import { registerPlugin } from "@capacitor/core";

// Android-only native bridge. The native class is injected into the generated
// Android project by scripts/install-android-public-documents-plugin.mjs.
export const IfacPublicDocuments = registerPlugin("IfacPublicDocuments");
