import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dist = join(root, "dist");
const temp = await mkdtemp(join(tmpdir(), "perfectiq-web-"));
const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
let child;
let devServer;
let server;
let cdp;

class Cdp {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolveOpen, reject) => {
      this.ws.addEventListener("open", resolveOpen, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) {
          const detail = typeof message.error.message === "string" ? message.error.message : "CDP command failed";
          pending.reject(new Error(`${pending.method}: ${detail}`));
        } else pending.resolve(message.result);
        return;
      }
      for (const listener of this.listeners.get(message.method) ?? []) listener(message.params);
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolveSend, reject) => {
      this.pending.set(id, { resolve: resolveSend, reject, method });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) ?? [];
    listeners.push(listener);
    this.listeners.set(method, listeners);
  }
}

async function waitFor(cdp, expression, sessionId, timeout = 12_000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const result = await cdp.send("Runtime.evaluate", { expression, returnByValue: true }, sessionId);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    if (result.result.value) return result.result.value;
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  throw new Error(`Timed out waiting for: ${expression}`);
}

async function evaluate(cdp, expression, sessionId) {
  const result = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}

async function screenshot(cdp, name, sessionId) {
  const result = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }, sessionId);
  await writeFile(join(root, "screenshots", name), Buffer.from(result.data, "base64"));
}

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

try {
  server = createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://perfectiq.test").pathname);
    const prefix = "/PerfectIQ/";
    if (!pathname.startsWith(prefix)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const relative = pathname.slice(prefix.length) || "index.html";
    const file = resolve(dist, relative);
    if (!file.startsWith(`${dist}\\`) && !file.startsWith(`${dist}/`)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error("Not a file");
      const body = await readFile(file);
      res.writeHead(200, { "content-type": contentTypes[file.slice(file.lastIndexOf("."))] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const port = server.address().port;

  const processHandle = spawn(chromePath, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--hide-scrollbars", "--window-size=1440,1000",
    `--user-data-dir=${join(temp, "profile")}`, "--remote-debugging-port=0",
    "--host-resolver-rules=MAP perfectiq.test 127.0.0.1", "about:blank",
  ], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  child = processHandle;

  const endpoint = await new Promise((resolveEndpoint, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome did not expose a debugging endpoint.")), 15_000);
    processHandle.stderr.on("data", (chunk) => {
      const match = chunk.toString().match(/DevTools listening on (ws:\/\/\S+)/);
      if (!match) return;
      clearTimeout(timer);
      resolveEndpoint(match[1]);
    });
    processHandle.once("error", reject);
    processHandle.once("exit", (code) => reject(new Error(`Chrome exited early with code ${code}.`)));
  });

  cdp = new Cdp(endpoint);
  await cdp.connect();
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  await cdp.send("Page.enable", {}, sessionId);
  await cdp.send("Runtime.enable", {}, sessionId);
  await cdp.send("Network.enable", {}, sessionId);
  const exceptions = [];
  const badResponses = [];
  let checkingProduction = false;
  cdp.on("Runtime.exceptionThrown", (params) => exceptions.push(params.exceptionDetails.text));
  cdp.on("Network.responseReceived", (params) => {
    if (checkingProduction && params.response.url.startsWith(`http://perfectiq.test:${port}/`) && params.response.status >= 400) {
      badResponses.push(`${params.response.status} ${params.response.url}`);
    }
  });

  devServer = spawn(process.execPath, [
    join(root, "node_modules", "vite", "bin", "vite.js"),
    "--host", "127.0.0.1", "--port", "5173", "--strictPort",
  ], { cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  const devReady = new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(() => rejectReady(new Error("Vite did not start on port 5173.")), 15_000);
    devServer.once("error", (error) => {
      clearTimeout(timer);
      rejectReady(error);
    });
    devServer.once("exit", (code) => {
      clearTimeout(timer);
      rejectReady(new Error(`Vite exited before becoming ready with code ${code}.`));
    });
    void (async () => {
      while (true) {
        try {
          const response = await fetch("http://127.0.0.1:5173/");
          if (response.ok) {
            clearTimeout(timer);
            resolveReady(true);
            return;
          }
        } catch {}
        await new Promise((resolveRetry) => setTimeout(resolveRetry, 100));
      }
    })();
  });
  await devReady;

  await cdp.send("Page.navigate", { url: "http://127.0.0.1:5173/" }, sessionId);
  await waitFor(cdp, `Boolean(document.querySelector('.site') && document.querySelector('.hero h1'))`, sessionId);
  const dev = await evaluate(cdp, `(() => ({
    title: document.querySelector('.hero h1').textContent.trim(),
    features: document.querySelectorAll('.feature').length,
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    hash: location.hash
  }))()`, sessionId);
  assert.match(dev.title, /publish next/i);
  assert.equal(dev.features, 12);
  assert.equal(dev.accent, "#c9ff4a");
  await evaluate(cdp, `document.querySelector('.site-nav-links a[href="#features"]').click()`, sessionId);
  await waitFor(cdp, `window.scrollY > 200`, sessionId);
  assert.equal(await evaluate(cdp, `location.hash`, sessionId), "");

  exceptions.length = 0;
  badResponses.length = 0;
  checkingProduction = true;
  await cdp.send("Page.navigate", { url: `http://perfectiq.test:${port}/PerfectIQ/` }, sessionId);
  await waitFor(cdp, `document.querySelector('.site') && document.querySelectorAll('.feature').length === 12`, sessionId);
  const production = await evaluate(cdp, `(() => ({
    icon: document.querySelector('link[rel="icon"]').href,
    script: document.querySelector('script[type="module"]').src,
    stylesheet: document.querySelector('link[rel="stylesheet"]').href,
    sample: document.querySelector('.pill-live').textContent.trim(),
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth
  }))()`, sessionId);
  assert.match(production.icon, /\/PerfectIQ\/favicon\.svg$/);
  assert.match(production.script, /\/PerfectIQ\/assets\//);
  assert.match(production.stylesheet, /\/PerfectIQ\/assets\//);
  assert.equal(production.sample, "Sample");
  assert.equal(production.horizontalOverflow, false);
  await screenshot(cdp, "website-home.png", sessionId);

  await evaluate(cdp, `document.querySelector('.hero-actions .btn-primary').click()`, sessionId);
  await waitFor(cdp, `Boolean(document.querySelector('.app') && document.querySelector('.channel-hero'))`, sessionId);
  await waitFor(cdp, `document.querySelector('.mode-card')?.textContent.includes('Demo data')`, sessionId);
  const studio = await evaluate(cdp, `(() => ({
    hash: location.hash,
    mode: document.querySelector('.mode-card').textContent,
    channel: document.querySelector('.channel-hero').textContent
  }))()`, sessionId);
  assert.equal(studio.hash, "#/dashboard");
  assert.match(studio.mode, /Demo data/);
  assert.match(studio.channel, /Youtubecreators/i);
  await screenshot(cdp, "website-demo-dashboard.png", sessionId);

  const installGuides = [];
  for (const browser of ["brave", "chrome", "helium", "arc", "edge", "firefox"]) {
    await cdp.send("Page.navigate", { url: `http://perfectiq.test:${port}/PerfectIQ/#/install/${browser}` }, sessionId);
    await waitFor(cdp, `Boolean(document.querySelector('.guide-steps .guide-download a') && document.querySelectorAll('.guide-step').length === 5)`, sessionId);
    const guide = await evaluate(cdp, `(() => {
      const link = document.querySelector('.guide-download a');
      return {
        browser: '${browser}',
        title: document.querySelector('.public-hero h1').textContent.trim(),
        steps: document.querySelectorAll('.guide-step').length,
        filename: link.getAttribute('download'),
        href: new URL(link.getAttribute('href'), location.href).pathname,
        checksum: document.querySelector('.checksum-card code').textContent.trim(),
        overflow: document.documentElement.scrollWidth > window.innerWidth
      };
    })()`, sessionId);
    assert.match(guide.title, new RegExp(browser, "i"));
    assert.equal(guide.steps, 5);
    assert.equal(guide.filename, browser === "firefox" ? "perfectiq-firefox.zip" : "perfectiq-chromium.zip");
    assert.match(guide.href, new RegExp(`/PerfectIQ/downloads/${guide.filename}$`));
    assert.match(guide.checksum, /^[a-f0-9]{64}$/);
    assert.equal(guide.overflow, false);
    installGuides.push(guide);
    if (browser === "firefox") await screenshot(cdp, "website-install-firefox.png", sessionId);
  }

  await evaluate(cdp, `document.querySelector('.site-nav .brand[href="#/home"]').click()`, sessionId);
  await waitFor(cdp, `Boolean(document.querySelector('.site'))`, sessionId);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
  const mobile = await evaluate(cdp, `(() => ({
    columns: getComputedStyle(document.querySelector('.hero')).gridTemplateColumns.split(' ').length,
    navHidden: getComputedStyle(document.querySelector('.site-nav-links')).display === 'none',
    overflow: document.documentElement.scrollWidth > window.innerWidth
  }))()`, sessionId);
  assert.equal(mobile.columns, 1);
  assert.equal(mobile.navHidden, true);
  assert.equal(mobile.overflow, false);
  assert.deepEqual(badResponses, []);
  assert.deepEqual(exceptions, []);

  console.log(JSON.stringify({
    dev: { title: dev.title, features: dev.features, accent: dev.accent, sectionNavigation: true },
    production: { subpathAssets: true, sampleLabel: production.sample, studioHash: studio.hash, mobile },
    installGuides,
    badResponses: badResponses.length,
    consoleErrors: exceptions.length,
    screenshots: ["screenshots/website-home.png", "screenshots/website-demo-dashboard.png", "screenshots/website-install-firefox.png"],
  }, null, 2));
} finally {
  cdp?.ws?.close();
  if (child?.pid) {
    try { execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
    if (child.exitCode === null) {
      await new Promise((resolveExit) => {
        const timer = setTimeout(resolveExit, 3000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolveExit();
        });
      });
    }
  }
  if (devServer?.pid) {
    try { execFileSync("taskkill", ["/pid", String(devServer.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
    if (devServer.exitCode === null) {
      await new Promise((resolveExit) => {
        const timer = setTimeout(resolveExit, 3000);
        devServer.once("exit", () => {
          clearTimeout(timer);
          resolveExit();
        });
      });
    }
  }
  if (server) {
    server.closeAllConnections();
    await new Promise((resolveClose) => server.close(resolveClose));
  }
  try {
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    console.warn(`Temporary Chrome profile remains at ${temp}: ${error.message}`);
  }
}
