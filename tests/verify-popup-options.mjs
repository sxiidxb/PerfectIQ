import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

const root = resolve(import.meta.dirname, "..");
const extensionRoot = join(root, "dist-extension");
const temp = await mkdtemp(join(tmpdir(), "perfectiq-popup-"));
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
    await new Promise((resolveOpen, rejectOpen) => {
      this.ws.addEventListener("open", resolveOpen, { once: true });
      this.ws.addEventListener("error", rejectOpen, { once: true });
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
    return new Promise((resolveSend, rejectSend) => {
      this.pending.set(id, { resolve: resolveSend, reject: rejectSend });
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
    const result = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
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

function installExtensionMock() {
  const storageKey = "__piqBrowserTestStorage";
  let stored = {};
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) stored = JSON.parse(raw);
    else {
      stored = {
        "piq:account": { email: "creator@example.test" },
        "piq:adBlockEnabled": true,
        lastChannel: "@CreatorLab",
        myChannel: "@CreatorLab",
        youtubeApiKey: "test-youtube-key",
        geminiApiKey: "test-ai-key",
      };
      localStorage.setItem(storageKey, JSON.stringify(stored));
    }
  } catch {
    stored = {
      "piq:account": { email: "creator@example.test" },
      "piq:adBlockEnabled": true,
      lastChannel: "@CreatorLab",
    };
  }

  const video = {
    id: "fixture-video",
    title: "A practical guide to better YouTube videos",
    channelId: "UCfixturechannel1234567890",
    channelTitle: "Creator Lab",
    description: "Original test fixture.",
    thumbnail: "",
    publishedAt: "2026-11-20T12:00:00.000Z",
    duration: "10:24",
    isShort: false,
    views: 12000,
    likes: 360,
    comments: 60,
    engagementRate: 3.5,
    viewsPerHour: 50,
    score: 78,
    tags: [],
    source: "live",
  };
  const channel = {
    id: video.channelId,
    title: "Creator Lab",
    handle: "@CreatorLab",
    description: "Original test fixture.",
    thumbnail: "",
    subscribers: 125000,
    views: 8400000,
    videos: 140,
    avgViews: 60000,
    engagementRate: 3.1,
    uploadsPerWeek: 1.5,
    score: 74,
    estimatedMonthlyRevenue: 420,
    growth: [],
    recentMedianViews: 10000,
    recentSampleSize: 20,
    source: "live",
  };
  const media = {
    videoId: video.id,
    title: video.title,
    author: channel.title,
    durationSeconds: 624,
    formats: [
      {
        itag: "18", kind: "video", mimeType: "video/mp4", label: "360p", qualityLabel: "360p",
        bitrate: 500000, width: 640, height: 360, hasAudio: true, hasVideo: true,
        url: "https://rr1---sn-fixture.googlevideo.com/videoplayback?itag=18",
      },
      {
        itag: "137", kind: "video", mimeType: "video/mp4", label: "1080p", qualityLabel: "1080p",
        bitrate: 4500000, width: 1920, height: 1080, hasAudio: false, hasVideo: true,
        url: "https://rr1---sn-fixture.googlevideo.com/videoplayback?itag=137",
      },
      {
        itag: "140", kind: "audio", mimeType: "audio/mp4", label: "128 kbps", qualityLabel: "",
        bitrate: 129000, width: 0, height: 0, hasAudio: true, hasVideo: false,
        url: "https://rr1---sn-fixture.googlevideo.com/videoplayback?itag=140",
      },
    ],
  };

  window.__piqCalls = [];
  const record = (message) => {
    window.__piqCalls.push(message);
    return message;
  };
  const runtime = {
    lastError: null,
    getManifest: () => ({ version: "test" }),
    openOptionsPage: () => record({ type: "open-options-page" }),
    sendMessage: (message, callback) => {
      record(message);
      let data = true;
      if (message.type === "piq:api") {
        if (message.method === "status") data = { mode: "demo" };
        else if (message.method === "watch") data = { video, channel };
        else if (message.method === "channel") data = channel;
        else if (message.method === "videos") data = { videos: [video] };
        else data = {};
      } else if (message.type === "piq:download") {
        data = { downloadId: 1, filename: "fixture-video.mp4" };
      } else if (message.type === "piq:unpair") {
        delete stored["piq:account"];
        try { localStorage.setItem(storageKey, JSON.stringify(stored)); } catch {}
      }
      setTimeout(() => callback?.({ data }), 0);
    },
  };
  const storage = {
    local: {
      get: (keys, callback) => {
        const result = {};
        for (const key of keys) if (key in stored) result[key] = stored[key];
        callback(result);
      },
      set: (items, callback) => {
        Object.assign(stored, items);
        try { localStorage.setItem(storageKey, JSON.stringify(stored)); } catch {}
        callback?.();
      },
    },
  };
  const tabs = {
    query: (_query, callback) => callback([{ id: 7, url: "https://www.youtube.com/watch?v=fixture-video" }]),
    sendMessage: (_tabId, message, callback) => {
      record(message);
      setTimeout(() => callback?.({ data: message.type === "piq:extract-media" ? media : true }), 0);
    },
  };
  Object.defineProperty(window, "chrome", {
    value: { runtime, storage, tabs },
    configurable: true,
  });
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
    if (req.url === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }
    const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://perfectiq-extension.test").pathname);
    const relative = pathname === "/" ? "popup.html" : pathname.replace(/^\/+/, "");
    const file = resolve(extensionRoot, relative);
    if (!file.startsWith(`${extensionRoot}${sep}`)) {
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
    "--hide-scrollbars", "--window-size=480,900",
    `--user-data-dir=${join(temp, "profile")}`, "--remote-debugging-port=0", "about:blank",
  ], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  child = processHandle;

  const endpoint = await new Promise((resolveEndpoint, rejectEndpoint) => {
    const timer = setTimeout(() => rejectEndpoint(new Error("Chrome did not expose a debugging endpoint.")), 15_000);
    processHandle.stderr.on("data", (chunk) => {
      const match = chunk.toString().match(/DevTools listening on (ws:\/\/\S+)/);
      if (!match) return;
      clearTimeout(timer);
      resolveEndpoint(match[1]);
    });
    processHandle.once("error", rejectEndpoint);
    processHandle.once("exit", (code) => rejectEndpoint(new Error(`Chrome exited early with code ${code}.`)));
  });

  cdp = new Cdp(endpoint);
  await cdp.connect();
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  await cdp.send("Page.enable", {}, sessionId);
  await cdp.send("Runtime.enable", {}, sessionId);
  await cdp.send("Network.enable", {}, sessionId);
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${installExtensionMock.toString()})();` }, sessionId);
  const exceptions = [];
  const badResponses = [];
  cdp.on("Runtime.exceptionThrown", (params) => exceptions.push(params.exceptionDetails.text));
  cdp.on("Network.responseReceived", (params) => {
    if (params.response.url.startsWith(`http://127.0.0.1:${port}/`) && params.response.status >= 400) {
      badResponses.push(`${params.response.status} ${params.response.url}`);
    }
  });

  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/popup.html` }, sessionId);
  await waitFor(cdp, `Boolean(document.querySelector('.piq-video-card h2'))`, sessionId);
  const popup = await evaluate(cdp, `(() => ({
    title: document.querySelector('.piq-video-card h2').textContent,
    account: document.querySelector('.piq-account-copy strong').textContent,
    free: document.querySelector('.piq-free-badge').textContent,
    menuRows: document.querySelectorAll('.piq-menu-row').length,
    qualityBeforeLoad: Boolean(document.querySelector('.piq-quality-picker')),
    forbidden: /\\b(upgrade|boost|credits|subscription|paywall)\\b/i.test(document.body.textContent)
  }))()`, sessionId);
  assert.match(popup.title, /practical guide/i);
  assert.equal(popup.account, "creator@example.test");
  assert.equal(popup.free, "Free · unlimited");
  assert.equal(popup.menuRows, 13);
  assert.equal(popup.qualityBeforeLoad, false);
  assert.equal(popup.forbidden, false);

  await evaluate(cdp, `Array.from(document.querySelectorAll('.piq-menu-row')).find((button) => button.textContent.includes('Download video/audio')).click()`, sessionId);
  await waitFor(cdp, `Boolean(document.querySelector('.piq-quality-picker'))`, sessionId);
  const qualities = await evaluate(cdp, `(() => ({
    count: document.querySelectorAll('input[name="piq-media-format"]').length,
    selected: document.querySelector('input[name="piq-media-format"]:checked').value,
    labels: Array.from(document.querySelectorAll('.piq-quality-picker label')).map((label) => label.textContent)
  }))()`, sessionId);
  assert.equal(qualities.count, 3);
  assert.equal(qualities.selected, "18");
  assert.ok(qualities.labels.some((label) => label.includes("1080p") && label.includes("Video only")));
  assert.ok(qualities.labels.some((label) => label.includes("129 kbps") && label.includes("Audio only")));
  await evaluate(cdp, `document.querySelector('input[name="piq-media-format"][value="137"]').click()`, sessionId);
  await evaluate(cdp, `document.querySelector('.piq-download-selected').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('.piq-notice-success')?.textContent.includes('Download started: 1080p')`, sessionId);
  const downloadCall = await evaluate(cdp, `window.__piqCalls.filter((call) => call.type === 'piq:download').at(-1)`, sessionId);
  assert.equal(downloadCall.format.itag, "137");
  assert.equal(downloadCall.format.hasAudio, false);
  await screenshot(cdp, "popup-quality-selection.png", sessionId);

  await evaluate(cdp, `document.querySelector('[role="switch"][aria-label="YouTube ad blocker"]').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('[role="switch"][aria-label="YouTube ad blocker"]').getAttribute('aria-checked') === 'false'`, sessionId);
  const adBlockCall = await evaluate(cdp, `window.__piqCalls.filter((call) => call.type === 'piq:adblock').at(-1)`, sessionId);
  assert.equal(adBlockCall.enabled, false);

  await evaluate(cdp, `Array.from(document.querySelectorAll('.piq-menu-row')).find((button) => button.textContent.includes('Transcript & summary')).click()`, sessionId);
  await waitFor(cdp, `document.querySelector('.piq-notice-success')?.textContent.includes('Transcript & summary opened')`, sessionId);
  assert.equal(await evaluate(cdp, `window.__piqCalls.some((call) => call.type === 'piq:open-transcript')`, sessionId), true);
  await evaluate(cdp, `Array.from(document.querySelectorAll('.piq-menu-row')).find((button) => button.textContent.includes('AI chat')).click()`, sessionId);
  await waitFor(cdp, `document.querySelector('.piq-notice-success')?.textContent.includes('AI Coach opened')`, sessionId);
  assert.equal(await evaluate(cdp, `window.__piqCalls.some((call) => call.type === 'piq:open-coach')`, sessionId), true);

  await evaluate(cdp, `document.querySelector('.piq-disconnect').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('.piq-account-copy strong')?.textContent === 'Local workspace'`, sessionId);

  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/options.html` }, sessionId);
  await waitFor(cdp, `document.querySelector('#adstatus')?.textContent.includes('Ad blocking is off')`, sessionId);
  assert.equal(await evaluate(cdp, `document.querySelector('#pairconnect').disabled`, sessionId), true);
  assert.match(await evaluate(cdp, `document.querySelector('#pairstatus').textContent`, sessionId), /not configured/i);
  assert.match(await evaluate(cdp, `document.querySelector('#devicekey').textContent`, sessionId), /^piq-/);
  assert.match(await evaluate(cdp, `document.querySelector('#devicemeta').textContent`, sessionId), /belongs to this browser/i);
  assert.match(await evaluate(cdp, `document.querySelector('.options-subhead').textContent`, sessionId), /What a pairing key gives you/i);
  assert.equal(await evaluate(cdp, `document.querySelectorAll('.options-subhead + .options-list li').length`, sessionId), 4);
  await evaluate(cdp, `document.querySelector('#devicekey').scrollIntoView({ block: 'center' })`, sessionId);
  await screenshot(cdp, "options-account.png", sessionId);
  await evaluate(cdp, `document.querySelector('#adblock').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#adstatus')?.textContent.includes('enabled for YouTube')`, sessionId);
  assert.equal(await evaluate(cdp, `JSON.parse(localStorage.getItem('__piqBrowserTestStorage'))['piq:adBlockEnabled']`, sessionId), true);

  await evaluate(cdp, `(() => {
    document.querySelector('#mychannel').value = '@NewCreator';
    document.querySelector('#chsave').click();
    document.querySelector('#key').value = 'test-youtube-key-2';
    document.querySelector('#save').click();
    document.querySelector('#gkey').value = 'test-ai-key-2';
    document.querySelector('#gsave').click();
  })()`, sessionId);
  await waitFor(cdp, `document.querySelector('#chstatus')?.textContent.includes('@NewCreator')`, sessionId);
  const saved = await evaluate(cdp, `JSON.parse(localStorage.getItem('__piqBrowserTestStorage'))`, sessionId);
  assert.equal(saved.myChannel, "@NewCreator");
  assert.equal(saved.youtubeApiKey, "test-youtube-key-2");
  assert.equal(saved.geminiApiKey, "test-ai-key-2");
  await screenshot(cdp, "options-controls.png", sessionId);

  assert.deepEqual(badResponses, []);
  assert.deepEqual(exceptions, []);
  console.log(JSON.stringify({
    popup: { free: popup.free, menuRows: popup.menuRows, qualityChoices: qualities.count, selectedDownload: downloadCall.format.itag },
    controls: { adBlockToggle: true, transcript: true, coach: true, disconnect: true },
    options: { pairingConfigurationState: true, deviceKeyShown: true, pairingExplainer: true, adBlockPersistence: true, channelAndKeysSaved: true },
    badResponses: badResponses.length,
    consoleErrors: exceptions.length,
    screenshots: ["screenshots/popup-quality-selection.png", "screenshots/options-controls.png", "screenshots/options-account.png"],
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
