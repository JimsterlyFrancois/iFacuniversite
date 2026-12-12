import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const androidRoot = "android/app/src/main";
const javaRoot = join(androidRoot, "java");
const pluginSource = "native/android/IfacPublicDocumentsPlugin.java";

async function findMainActivity(directory) {
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch { return null; }
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      const found = await findMainActivity(path);
      if (found) return found;
    } else if (entry.isFile() && entry.name === "MainActivity.java") {
      return path;
    }
  }
  return null;
}

const mainActivity = await findMainActivity(javaRoot);
if (!mainActivity) throw new Error("MainActivity.java introuvable après la génération Android.");

const source = await readFile(mainActivity, "utf8");
const packageName = source.match(/^package\s+([A-Za-z0-9_.]+);/m)?.[1];
if (!packageName) throw new Error("Package Android introuvable dans MainActivity.java.");
if (packageName !== "ht.edu.ifac.universite") {
  throw new Error("Le package Android ne correspond pas au package du plugin iFac.");
}

const packageDirectory = join(javaRoot, ...packageName.split("."));
await mkdir(packageDirectory, { recursive: true });
await copyFile(pluginSource, join(packageDirectory, "IfacPublicDocumentsPlugin.java"));

if (!source.includes("IfacPublicDocumentsPlugin.class")) {
  const classStart = source.indexOf("public class MainActivity extends BridgeActivity");
  const openBrace = classStart < 0 ? -1 : source.indexOf("{", classStart);
  if (openBrace < 0) throw new Error("Structure MainActivity non reconnue ; enregistrement du plugin annulé.");
  const updated = source.slice(0, openBrace + 1) + `
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(IfacPublicDocumentsPlugin.class);
        super.onCreate(savedInstanceState);
    }
` + source.slice(openBrace + 1);
  await writeFile(mainActivity, updated, "utf8");
}

process.stdout.write("Plugin Android iFac Public Documents enregistré. Aucun fichier iOS n'a été modifié.\n");
