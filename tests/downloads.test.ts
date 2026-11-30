import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { unzipSync } from "fflate";
import {
  BROWSER_IDS,
  artifactFor,
  browserFamily,
  formatBytes,
  isBrowserId,
  sha256File,
  validateRelease,
} from "../src/lib/downloads.ts";

const root = resolve(import.meta.dirname, "..");
const release = validateRelease(JSON.parse(readFileSync(resolve(root, "public/downloads/release.json"), "utf8")));
const packageVersion = (JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as { version: string }).version;

test("all six browsers map to the correct release family", () => {
  assert.deepEqual(BROWSER_IDS, ["brave", "chrome", "helium", "arc", "edge", "firefox"]);
  for (const browser of BROWSER_IDS) {
    assert.equal(browserFamily(browser), browser === "firefox" ? "firefox" : "chromium");
    const artifact = artifactFor(browser, release, "https://perfectiq.us.ci/");
    assert.equal(artifact.href, browser === "firefox"
      ? "https://perfectiq.us.ci/downloads/perfectiq-firefox.zip"
      : "https://perfectiq.us.ci/downloads/perfectiq-chromium.zip");
    const relative = artifactFor(browser, release, "./");
    assert.equal(relative.href, browser === "firefox"
      ? "./downloads/perfectiq-firefox.zip"
      : "./downloads/perfectiq-chromium.zip");
  }
  assert.equal(isBrowserId("opera"), false);
  assert.equal(isBrowserId("firefox"), true);
});

test("release metadata and prebuilt ZIP checksums match without rewriting assets", () => {
  assert.equal(release.version, packageVersion);
  for (const file of release.files) {
    const filename = file.browser === "firefox" ? "perfectiq-firefox.zip" : "perfectiq-chromium.zip";
    const bytes = readFileSync(resolve(root, "public/downloads", filename));
    assert.equal(bytes.length, file.size);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256);
  }
});

test("release archives contain browser-specific manifests at their root", () => {
  for (const file of release.files) {
    const filename = file.browser === "firefox" ? "perfectiq-firefox.zip" : "perfectiq-chromium.zip";
    const entries = unzipSync(readFileSync(resolve(root, "public/downloads", filename)));
    assert.ok(entries["manifest.json"], `${filename} must contain manifest.json at its root`);
    const manifest = JSON.parse(Buffer.from(entries["manifest.json"]).toString("utf8"));
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.version, release.version);
    assert.ok(manifest.permissions.includes("contextMenus"));
    assert.ok(manifest.permissions.includes("downloads"));
    assert.ok(manifest.permissions.includes("declarativeNetRequest"));
    assert.equal(manifest.content_scripts[0].run_at, "document_start");
    assert.equal(manifest.content_scripts[0].js[0], "adblock.js");
    if (file.browser === "firefox") {
      assert.deepEqual(manifest.background, { scripts: ["background.js"] });
      assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, "128.0");
    } else {
      assert.deepEqual(manifest.background, { service_worker: "background.js", type: "module" });
      assert.equal(manifest.browser_specific_settings, undefined);
    }
    assert.equal(Object.keys(entries).some((path) => /(^|\/)(?:\.env(?:\.[^/]*)?|.*\.(?:pem|key|p12|pfx)|credentials(?:\.[^/]*)?)$/i.test(path)), false);
  }
});

test("release validation rejects missing, external and corrupt metadata", () => {
  assert.throws(() => validateRelease({ version: "1.9.0", files: [] }), /one chromium/);
  assert.throws(() => validateRelease({
    version: "1.9.0",
    files: release.files.map((file) => file.browser === "chromium" ? { ...file, sha256: "bad" } : file),
  }), /chromium is invalid/);
  assert.throws(() => validateRelease({
    version: "1.9.0",
    files: release.files.map((file) => file.browser === "chromium" ? { ...file, url: "https://elsewhere.test/file.zip" } : file),
  }), /chromium is invalid/);
});

test("browser-side SHA-256 helper hashes file bytes", async () => {
  assert.equal(await sha256File(new Blob(["abc"])), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(formatBytes(196352), "192 KB");
  assert.equal(formatBytes(0), "0 B");
});
