import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "perfectiq-studio-"));
const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
let child;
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
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      for (const listener of this.listeners.get(message.method) ?? []) listener(message.params);
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolveSend, reject) => {
      this.pending.set(id, { resolve: resolveSend, reject });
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
  const result = await cdp.send("Runtime.evaluate", { expression, returnByValue: true }, sessionId);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}

async function screenshot(cdp, name, sessionId) {
  const result = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }, sessionId);
  await writeFile(join(root, "screenshots", name), Buffer.from(result.data, "base64"));
}

try {
  const key = join(temp, "key.pem");
  const cert = join(temp, "cert.pem");
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert,
    "-days", "1", "-subj", "/CN=studio.youtube.com", "-addext", "subjectAltName=DNS:studio.youtube.com",
  ], { stdio: "ignore" });

  await build({
    entryPoints: [join(root, "extension", "src", "studio.ts")],
    outfile: join(temp, "studio.js"),
    bundle: true,
    platform: "browser",
    target: ["chrome120"],
    format: "iife",
    logLevel: "warning",
  });

  const fixture = (await readFile(join(root, "tests", "fixtures", "studio.html"))).toString();
  const script = await readFile(join(temp, "studio.js"));
  server = createServer({ key: await readFile(key), cert: await readFile(cert) }, (req, res) => {
    if (req.url === "/studio.js") {
      res.writeHead(200, { "content-type": "text/javascript" });
      res.end(script);
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(fixture.replace("</body>", `<script>${script}</script></body>`));
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const port = server.address().port;

  const processHandle = spawn(chromePath, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--ignore-certificate-errors", "--hide-scrollbars", "--window-size=1440,1000",
    `--user-data-dir=${join(temp, "profile")}`, "--remote-debugging-port=0",
    "--host-resolver-rules=MAP studio.youtube.com 127.0.0.1", "about:blank",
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
  await cdp.send("Log.enable", {}, sessionId);
  const exceptions = [];
  cdp.on("Runtime.exceptionThrown", (params) => exceptions.push(params.exceptionDetails.text));
  cdp.on("Log.entryAdded", (params) => {
    if (params.entry.level === "error") exceptions.push(params.entry.text);
  });

  await cdp.send("Page.navigate", { url: `https://studio.youtube.com:${port}/channel/UC1234567890123456789012/upload` }, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-studio-root')?.shadowRoot?.querySelectorAll('.check-row').length === 14`, sessionId);
  await waitFor(cdp, `document.querySelector('#piq-inline-title')?.shadowRoot?.querySelectorAll('.row').length >= 2`, sessionId);

  const dock = await evaluate(cdp, `(() => {
    const host = document.querySelector('#perfectiq-studio-root');
    const root = host.shadowRoot;
    const panel = root.querySelector('.panel');
    const titleCard = document.querySelector('#piq-inline-title').shadowRoot;
    return {
      mode: host.dataset.piqMode,
      parent: host.parentElement.id,
      position: getComputedStyle(panel).position,
      fixedPanels: Array.from(document.querySelectorAll('*')).filter((el) => {
        const style = getComputedStyle(el);
        return style.position === 'fixed' && /perfectiq|piq/i.test(el.id + ' ' + el.className);
      }).length,
      checks: root.querySelectorAll('.check-row').length,
      score: root.querySelector('.score-ring span').textContent,
      readiness: root.querySelector('.readiness').textContent.trim(),
      text: root.querySelector('.insights').textContent,
      suggestionRows: titleCard.querySelectorAll('.row').length,
      firstRank: titleCard.querySelector('.rank')?.textContent,
      useAction: titleCard.querySelector('.add')?.textContent,
      suggestionText: titleCard.querySelector('.txt')?.textContent
    };
  })()`, sessionId);
  assert.equal(dock.mode, "inline");
  assert.equal(dock.parent, "content");
  assert.equal(dock.position, "relative");
  assert.equal(dock.fixedPanels, 0);
  assert.equal(dock.checks, 14);
  assert.ok(Number(dock.score) > 0);
  assert.match(dock.text, /Pre-publish checks only/);
  assert.ok(dock.suggestionRows >= 2);
  assert.equal(dock.firstRank, "1");
  assert.equal(dock.useAction, "✓");
  assert.match(dock.suggestionText, /YouTube Growth/);
  await evaluate(cdp, `document.querySelector('#perfectiq-studio-root').scrollIntoView({ block: 'start' })`, sessionId);
  await screenshot(cdp, "dom-studio-panel.png", sessionId);

  await evaluate(cdp, `document.querySelector('#perfectiq-studio-root').shadowRoot.querySelector('[data-view="report"]').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-studio-root').shadowRoot.querySelector('.report-stat:nth-child(3) b')?.textContent === '8 uploads'`, sessionId);
  const report = await evaluate(cdp, `(() => {
    const root = document.querySelector('#perfectiq-studio-root').shadowRoot;
    return {
      title: root.querySelector('.report-title h2')?.textContent,
      range: root.querySelector('.forecast-value')?.textContent,
      chart: Boolean(root.querySelector('.forecast-chart .line')),
      findings: root.querySelectorAll('.finding').length,
      fixes: root.querySelectorAll('.fix').length,
      note: root.querySelector('.honesty')?.textContent
    };
  })()`, sessionId);
  assert.equal(report.title, "Pre-publish forecast");
  assert.match(report.range, /–/);
  assert.equal(report.chart, true);
  assert.ok(report.findings > 0);
  assert.ok(report.fixes > 0);
  assert.match(report.note, /not YouTube impressions/);
  await evaluate(cdp, `document.querySelector('#perfectiq-studio-root').scrollIntoView({ block: 'start' })`, sessionId);
  await screenshot(cdp, "dom-studio-report.png", sessionId);

  await evaluate(cdp, `document.querySelector('#perfectiq-studio-root').shadowRoot.querySelector('[data-view="overview"]').click()`, sessionId);

  await evaluate(cdp, `(() => {
    const box = document.querySelector('#textbox');
    box.textContent = 'How to Edit YouTube Videos Faster in 2026';
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: box.textContent }));
  })()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-studio-root').shadowRoot.querySelector('#piq-keyword').value === 'edit youtube'`, sessionId);

  await evaluate(cdp, `document.querySelector('#perfectiq-studio-root').shadowRoot.querySelector('[data-tab="tags"]').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-studio-root').shadowRoot.querySelectorAll('[data-insert]').length === 3`, sessionId);
  await evaluate(cdp, `document.querySelector('#perfectiq-studio-root').shadowRoot.querySelector('[data-insert="0"]').click()`, sessionId);
  await waitFor(cdp, `Array.from(document.querySelectorAll('ytcp-chip #chip-text')).some((el) => el.textContent === 'youtube growth strategy')`, sessionId);

  await evaluate(cdp, `document.querySelector('#perfectiq-studio-root').shadowRoot.querySelector('[data-act="close"]').click()`, sessionId);
  await waitFor(cdp, `Boolean(document.querySelector('#perfectiq-studio-opener')) && !document.querySelector('#perfectiq-studio-root')`, sessionId);

  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
  await waitFor(cdp, `matchMedia('(max-width: 720px)').matches`, sessionId);
  await evaluate(cdp, `document.querySelector('#perfectiq-studio-opener button').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-studio-root')?.dataset.piqMode === 'inline'`, sessionId);
  const inline = await evaluate(cdp, `(() => {
    const host = document.querySelector('#perfectiq-studio-root');
    const panel = host.shadowRoot.querySelector('.panel');
    return { parent: host.parentElement.id, position: getComputedStyle(panel).position, width: panel.getBoundingClientRect().width };
  })()`, sessionId);
  assert.equal(inline.parent, "content");
  assert.equal(inline.position, "relative");
  assert.ok(inline.width <= 390);
  await screenshot(cdp, "dom-studio-inline.png", sessionId);

  await cdp.send("Page.navigate", { url: `https://studio.youtube.com:${port}/channel/UC1234567890123456789012/upload?stale=1` }, sessionId);
  await waitFor(cdp, `document.querySelector('#piq-inline-title')?.shadowRoot?.querySelectorAll('.row').length >= 2`, sessionId);
  const fallback = await evaluate(cdp, `(() => {
    const root = document.querySelector('#piq-inline-title').shadowRoot;
    return { errors: root.querySelectorAll('.err').length, text: root.textContent, rows: root.querySelectorAll('.row').length };
  })()`, sessionId);
  assert.equal(fallback.errors, 0);
  assert.doesNotMatch(fallback.text, /Reload it in brave/);
  assert.ok(fallback.rows >= 2);
  assert.deepEqual(exceptions, []);

  console.log(JSON.stringify({
    studio: { mode: dock.mode, position: dock.position, metadataChecks: dock.checks, rankedSuggestions: dock.suggestionRows, report: { range: report.range, findings: report.findings, fixes: report.fixes }, localFallback: fallback.rows, inferredKeyword: "edit youtube", tagInserted: true, inline },
    consoleErrors: exceptions.length,
    screenshots: ["screenshots/dom-studio-panel.png", "screenshots/dom-studio-report.png", "screenshots/dom-studio-inline.png"],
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
  if (server) await new Promise((resolveClose) => server.close(resolveClose));
  try {
    await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    console.warn(`Temporary Chrome profile remains at ${temp}: ${error.message}`);
  }
}
