import { copyFile, mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build as bundle } from "esbuild";
import { build } from "vite";

type Target = "chromium" | "firefox";

type Manifest = {
  manifest_version?: number;
  version?: string;
  background?: {
    service_worker?: string;
    type?: string;
    scripts?: string[];
  };
  content_scripts?: Array<{
    matches?: string[];
    js?: string[];
    run_at?: string;
  }>;
  browser_specific_settings?: {
    gecko?: {
      id?: string;
      strict_min_version?: string;
    };
  };
};

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = join(PROJECT_ROOT, "extension");
const PUBLIC_DIR = join(ROOT, "public");
const requestedTarget = process.argv[2] ?? "chromium";

if (requestedTarget !== "chromium" && requestedTarget !== "firefox") {
  throw new Error(`Unknown extension target "${requestedTarget}". Use chromium or firefox.`);
}

const target: Target = requestedTarget;
const outputDirectory = target === "firefox" ? "dist-firefox" : "dist-extension";
const outDir = join(PROJECT_ROOT, outputDirectory);
const scriptTarget = target === "firefox" ? "firefox128" : "chrome120";
const authDefine = {
  __PIQ_SUPABASE_URL__: JSON.stringify(process.env.VITE_SUPABASE_URL ?? ""),
  __PIQ_SUPABASE_ANON_KEY__: JSON.stringify(process.env.VITE_SUPABASE_ANON_KEY ?? ""),
};

const requiredFiles = [
  "manifest.json",
  "popup.html",
  "panel.html",
  "options.html",
  "background.js",
  "adblock.js",
  "content.js",
  "studio.js",
  "icons/icon16.png",
  "icons/icon32.png",
  "icons/icon48.png",
  "icons/icon128.png",
];

async function validateManifest(): Promise<void> {
  const packageJson = JSON.parse(
    await readFile(join(PROJECT_ROOT, "package.json"), "utf8")
  ) as { version?: string };
  const manifest = JSON.parse(
    await readFile(join(outDir, "manifest.json"), "utf8")
  ) as Manifest;

  if (manifest.manifest_version !== 3) {
    throw new Error("Extension manifest must use Manifest V3.");
  }
  if (!packageJson.version || manifest.version !== packageJson.version) {
    throw new Error(
      `Extension manifest version ${manifest.version ?? "missing"} does not match package version ${packageJson.version ?? "missing"}.`
    );
  }

  const scripts = manifest.content_scripts ?? [];
  const adblock = scripts.find(
    (entry) =>
      entry.matches?.includes("https://www.youtube.com/*") &&
      entry.js?.includes("adblock.js") &&
      entry.run_at === "document_start"
  );
  const content = scripts.find(
    (entry) =>
      entry.matches?.includes("https://www.youtube.com/*") &&
      entry.js?.includes("content.js") &&
      entry.run_at === "document_idle"
  );
  if (!adblock || !content || scripts.indexOf(adblock) > scripts.indexOf(content)) {
    throw new Error("YouTube adblock.js must run at document_start before content.js at document_idle.");
  }

  if (target === "firefox") {
    const background = manifest.background;
    if (
      !background ||
      background.service_worker ||
      background.type ||
      background.scripts?.[0] !== "background.js"
    ) {
      throw new Error("Firefox background must be an IIFE-compatible scripts entry.");
    }
    const gecko = manifest.browser_specific_settings?.gecko;
    if (gecko?.id !== "perfectiq@perfectiq.app" || gecko.strict_min_version !== "128.0") {
      throw new Error("Firefox manifest is missing its Gecko identity or minimum version.");
    }
  } else if (
    manifest.background?.service_worker !== "background.js" ||
    manifest.background.type !== "module"
  ) {
    throw new Error("Chromium background must use the background.js module service worker.");
  }
}

async function main(): Promise<void> {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  await build({
    configFile: false,
    root: ROOT,
    envDir: PROJECT_ROOT,
    base: "./",
    publicDir: PUBLIC_DIR,
    logLevel: "warn",
    define: authDefine,
    plugins: [react()],
    build: {
      outDir,
      emptyOutDir: false,
      target: scriptTarget,
      rollupOptions: {
        input: {
          popup: join(ROOT, "popup.html"),
          panel: join(ROOT, "panel.html"),
          options: join(ROOT, "options.html"),
        },
      },
    },
  });

  await Promise.all([
    bundle({
      entryPoints: [join(ROOT, "src/background.ts")],
      outfile: join(outDir, "background.js"),
      bundle: true,
      platform: "browser",
      define: authDefine,
      target: [scriptTarget],
      format: target === "firefox" ? "iife" : "esm",
      logLevel: "warning",
    }),
    bundle({
      entryPoints: [join(ROOT, "src/content.ts")],
      outfile: join(outDir, "content.js"),
      bundle: true,
      platform: "browser",
      define: authDefine,
      target: [scriptTarget],
      format: "iife",
      logLevel: "warning",
    }),
    bundle({
      entryPoints: [join(ROOT, "src/studio.ts")],
      outfile: join(outDir, "studio.js"),
      bundle: true,
      platform: "browser",
      define: authDefine,
      target: [scriptTarget],
      format: "iife",
      logLevel: "warning",
    }),
    bundle({
      stdin: {
        contents:
          'import { installYouTubeAdBlock } from "./src/adblock.ts";\ninstallYouTubeAdBlock();\n',
        resolveDir: ROOT,
        sourcefile: "adblock-entry.ts",
        loader: "ts",
      },
      outfile: join(outDir, "adblock.js"),
      bundle: true,
      platform: "browser",
      define: authDefine,
      target: [scriptTarget],
      format: "iife",
      logLevel: "warning",
    }),
  ]);

  const sourceManifest =
    target === "firefox" ? "manifest.firefox.json" : "manifest.json";
  await copyFile(join(PUBLIC_DIR, sourceManifest), join(outDir, "manifest.json"));
  await rm(join(outDir, "manifest.firefox.json"), { force: true });

  const missing: string[] = [];
  for (const file of requiredFiles) {
    try {
      const info = await stat(join(outDir, file));
      if (!info.isFile() || info.size === 0) missing.push(file);
    } catch {
      missing.push(file);
    }
  }
  if (missing.length > 0) {
    throw new Error(`Build incomplete — missing or empty: ${missing.join(", ")}`);
  }

  await validateManifest();

  const files = await readdir(outDir, { recursive: true });
  console.log(`\nPerfectIQ ${target} extension built → ${outputDirectory}/ (${files.length} entries)`);
  console.log(
    target === "firefox"
      ? "Load it: about:debugging#/runtime/this-firefox → Load Temporary Add-on → select dist-firefox/manifest.json"
      : "Load it: brave://extensions or chrome://extensions → Developer mode → Load unpacked → select dist-extension"
  );
}

await main();
