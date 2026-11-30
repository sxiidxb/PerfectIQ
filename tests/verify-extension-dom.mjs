import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const temp = await mkdtemp(join(tmpdir(), "perfectiq-dom-"));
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
      for (const listener of this.listeners.get(message.method) ?? []) listener(message.params, message.sessionId);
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

async function waitFor(cdp, expression, sessionId, timeout = 10_000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const result = await cdp.send("Runtime.evaluate", { expression, returnByValue: true }, sessionId);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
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

try {
  const key = join(temp, "key.pem");
  const cert = join(temp, "cert.pem");
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert,
    "-days", "1", "-subj", "/CN=www.youtube.com", "-addext", "subjectAltName=DNS:www.youtube.com",
  ], { stdio: "ignore" });

  await build({
    entryPoints: [join(root, "extension", "src", "content.ts")],
    outfile: join(temp, "content.js"),
    bundle: true,
    platform: "browser",
    target: ["chrome120"],
    format: "iife",
    logLevel: "warning",
  });

  const fixture = await readFile(join(root, "tests", "fixtures", "youtube.html"));
  const content = await readFile(join(temp, "content.js"));
  server = createServer({ key: await readFile(key), cert: await readFile(cert) }, (req, res) => {
    if (req.url === "/content.js") {
      res.writeHead(200, { "content-type": "text/javascript" });
      res.end(content);
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(fixture);
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const port = server.address().port;

  const processHandle = spawn(chromePath, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--ignore-certificate-errors", "--hide-scrollbars", "--window-size=1440,1000",
    `--user-data-dir=${join(temp, "profile")}`, "--remote-debugging-port=0",
    "--host-resolver-rules=MAP www.youtube.com 127.0.0.1", "about:blank",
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

  await cdp.send("Page.navigate", { url: `https://www.youtube.com:${port}/watch?v=fixture-video` }, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-watch-panel')?.shadowRoot?.querySelectorAll('[data-range]').length === 4`, sessionId);
  const watch = await evaluate(cdp, `(() => {
    const host = document.querySelector('#perfectiq-watch-panel');
    const panel = host.shadowRoot.querySelector('.panel');
    return {
      docked: panel.classList.contains('docked'),
      inRail: host.parentElement?.id === 'secondary-inner',
      position: getComputedStyle(panel).position,
      text: panel.textContent,
      outlier: panel.querySelector('.outlier-pill')?.textContent,
      ranges: panel.querySelectorAll('[data-range]').length,
      hasFakeRank: panel.textContent.includes('Ranked #')
    };
  })()`, sessionId);
  assert.equal(watch.docked, true);
  assert.equal(watch.inRail, true);
  assert.equal(watch.position, "static");
  assert.equal(watch.ranges, 4);
  assert.equal(watch.outlier, "1.2×");
  assert.equal(watch.hasFakeRank, false);
  assert.match(watch.text, /Live public YouTube metrics/);
  await screenshot(cdp, "dom-watch-insights.png", sessionId);

  // A narrow right column used to squeeze the panel to ~250px. It should pop
  // out as a readable floating card instead.
  await evaluate(cdp, `(() => {
    const inner = document.querySelector('#secondary-inner');
    inner.style.width = '250px';
    inner.style.maxWidth = '250px';
  })()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-watch-panel')?.shadowRoot?.querySelector('.panel')?.classList.contains('floating')`, sessionId);
  const floating = await evaluate(cdp, `(() => {
    const host = document.querySelector('#perfectiq-watch-panel');
    return { width: parseInt(getComputedStyle(host).width, 10), position: getComputedStyle(host).position };
  })()`, sessionId);
  assert.equal(floating.position, "fixed");
  assert.ok(floating.width >= 320, JSON.stringify(floating));
  await screenshot(cdp, "dom-panel-floating.png", sessionId);
  await evaluate(cdp, `(() => {
    const inner = document.querySelector('#secondary-inner');
    inner.style.width = '';
    inner.style.maxWidth = '';
  })()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-watch-panel')?.shadowRoot?.querySelector('.panel')?.classList.contains('docked')`, sessionId);

  await waitFor(cdp, `document.querySelector('[data-perfectiq-transcript-tools]')?.shadowRoot?.querySelectorAll('.segment').length === 3`, sessionId);
  const transcript = await evaluate(cdp, `(() => {
    const root = document.querySelector('[data-perfectiq-transcript-tools]').shadowRoot;
    return {
      tabs: Array.from(root.querySelectorAll('.tab')).map((tab) => ({ label: tab.textContent, disabled: tab.disabled })),
      downloads: Array.from(root.querySelectorAll('.transcript-actions button')).map((button) => button.getAttribute('aria-label') || button.textContent),
      text: root.querySelector('.content').textContent
    };
  })()`, sessionId);
  assert.deepEqual(transcript.tabs.map((tab) => tab.label), ["Transcript", "Summary", "Insights", "FAQs"]);
  assert.equal(transcript.tabs.every((tab) => !tab.disabled), true);
  assert.ok(transcript.downloads.includes("Download transcript TXT"));
  assert.ok(transcript.downloads.includes("Download transcript SRT"));
  assert.ok(transcript.downloads.includes("Download transcript VTT"));
  assert.match(transcript.text, /Start with one clear promise/);

  await evaluate(cdp, `document.querySelector('[data-perfectiq-transcript-tools]').shadowRoot.querySelector('#perfectiq-transcript-tab-summary').click()`, sessionId);
  assert.equal(await evaluate(cdp, `document.querySelector('[data-perfectiq-transcript-tools]').shadowRoot.querySelectorAll('.summary-list li').length`, sessionId), 2);
  await evaluate(cdp, `document.querySelector('[data-perfectiq-transcript-tools]').shadowRoot.querySelector('#perfectiq-transcript-tab-insights').click()`, sessionId);
  assert.equal(await evaluate(cdp, `document.querySelector('[data-perfectiq-transcript-tools]').shadowRoot.querySelectorAll('.insight').length`, sessionId), 2);
  await evaluate(cdp, `document.querySelector('[data-perfectiq-transcript-tools]').shadowRoot.querySelector('#perfectiq-transcript-tab-faqs').click()`, sessionId);
  assert.equal(await evaluate(cdp, `document.querySelector('[data-perfectiq-transcript-tools]').shadowRoot.querySelectorAll('.faq-item').length`, sessionId), 1);
  await evaluate(cdp, `document.querySelector('[data-perfectiq-transcript-tools]').shadowRoot.querySelector('#perfectiq-transcript-tab-transcript').click()`, sessionId);

  await cdp.send("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: temp,
    eventsEnabled: true,
  });
  const transcriptDownload = new Promise((resolveDownload) => {
    cdp.on("Browser.downloadWillBegin", (params) => resolveDownload(params.suggestedFilename));
  });
  await evaluate(cdp, `document.querySelector('[data-perfectiq-transcript-tools]').shadowRoot.querySelector('[aria-label="Download transcript SRT"]').click()`, sessionId);
  const transcriptFilename = await Promise.race([
    transcriptDownload,
    new Promise((_, rejectDownload) => setTimeout(() => rejectDownload(new Error("Transcript download did not start.")), 5000)),
  ]);
  assert.match(transcriptFilename, /\.srt$/);

  await evaluate(cdp, `document.querySelector('#perfectiq-watch-panel').shadowRoot.querySelector('[data-tab="coach"]').click()`, sessionId);
  await evaluate(cdp, `document.querySelector('#perfectiq-watch-panel').shadowRoot.querySelector('[data-act="coach"]').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-watch-panel')?.shadowRoot?.querySelectorAll('.coach-action').length === 4`, sessionId);
  const coach = await evaluate(cdp, `(() => {
    const root = document.querySelector('#perfectiq-watch-panel').shadowRoot;
    return { summary: root.querySelector('.coach-summary')?.textContent, actions: root.querySelectorAll('.coach-action').length, evidence: root.querySelector('.coach-evidence')?.textContent, text: root.textContent };
  })()`, sessionId);
  assert.match(coach.summary, /packaging is clear/i);
  assert.equal(coach.actions, 4);
  assert.match(coach.evidence, /3\.50%/);
  assert.doesNotMatch(coach.text, /Unknown method/);
  await screenshot(cdp, "dom-coach.png", sessionId);

  const media = await evaluate(cdp, `window.__piqDispatch({ type: 'piq:extract-media' }).then((response) => response.data)`, sessionId);
  assert.equal(media.videoId, "fixture-video");
  assert.equal(media.formats.length, 3);
  assert.equal(media.formats.some((format) => format.kind === "video" && format.hasAudio), true);
  assert.equal(media.formats.some((format) => format.kind === "audio" && !format.hasVideo), true);
  assert.equal(media.formats.some((format) => format.kind === "video" && !format.hasAudio && format.height === 1080), true);

  await cdp.send("Page.navigate", { url: `https://www.youtube.com:${port}/shorts/fixture-video` }, sessionId);
  await waitFor(cdp, `document.querySelector('[data-perfectiq="shorts-scorecard"]')?.shadowRoot?.querySelector('.score-ring')`, sessionId);
  const shorts = await evaluate(cdp, `(() => {
    const root = document.querySelector('[data-perfectiq="shorts-scorecard"]').shadowRoot;
    return { text: root.textContent, score: root.querySelector('.score-ring strong')?.textContent, baseline: root.querySelector('.baseline')?.textContent, dots: root.querySelectorAll('.timeline circle').length };
  })()`, sessionId);
  assert.match(shorts.text, /Live public metrics/);
  assert.ok(Number(shorts.score) > 0);
  assert.match(shorts.baseline, /4 comparable channel Shorts/);
  assert.equal(shorts.dots, 2);
  await screenshot(cdp, "dom-shorts-scorecard.png", sessionId);

  await cdp.send("Page.navigate", { url: `https://www.youtube.com:${port}/results?search_query=editing` }, sessionId);
  await waitFor(cdp, `Boolean(document.querySelector('#perfectiq-filter-launcher'))`, sessionId);
  await evaluate(cdp, `document.querySelector('#fixture-feed').hidden = false`, sessionId);
  await waitFor(cdp, `document.querySelectorAll('#fixture-feed ytd-video-renderer[data-piq-id]').length === 4`, sessionId);
  await evaluate(cdp, `document.querySelector('#perfectiq-filter-launcher').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-video-filters')?.hidden === false`, sessionId);
  assert.equal(await evaluate(cdp, `document.querySelectorAll('#perfectiq-video-filters .piq-vf-preset').length`, sessionId), 8);
  await evaluate(cdp, `(() => {
    const input = document.querySelector('#piq-vf-query');
    input.value = 'alpha';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`, sessionId);
  await waitFor(cdp, `document.querySelector('#piq-vf-result-count')?.textContent === '1 video'`, sessionId);
  const filtered = await evaluate(cdp, `Array.from(document.querySelectorAll('#fixture-feed ytd-video-renderer')).map((card) => ({ title: card.dataset.piqTitle, display: getComputedStyle(card).display }))`, sessionId);
  assert.equal(filtered.filter((card) => card.display !== "none").length, 1);
  assert.match(filtered.find((card) => card.display !== "none").title, /Alpha/);
  await screenshot(cdp, "dom-video-filters.png", sessionId);
  await evaluate(cdp, `document.querySelector('#perfectiq-video-filters .piq-vf-close').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-video-filters')?.hidden === true`, sessionId);
  assert.equal(await evaluate(cdp, `Array.from(document.querySelectorAll('#fixture-feed ytd-video-renderer')).every((card) => getComputedStyle(card).display !== 'none')`, sessionId), true);

  await cdp.send("Page.navigate", { url: `https://www.youtube.com:${port}/watch?v=fixture-video` }, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-watch-panel')?.shadowRoot?.querySelectorAll('[data-range]').length === 4`, sessionId);
  await evaluate(cdp, `document.querySelector('#perfectiq-watch-panel').shadowRoot.querySelector('[data-tab="overview"]').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-watch-panel').shadowRoot.querySelectorAll('.check').length > 0`, sessionId);
  const overview = await evaluate(cdp, `(() => {
    const text = document.querySelector('#perfectiq-watch-panel').shadowRoot.querySelector('.body').textContent;
    return { checks: document.querySelector('#perfectiq-watch-panel').shadowRoot.querySelectorAll('.check').length, text };
  })()`, sessionId);
  assert.ok(overview.checks >= 10);
  assert.match(overview.text, /Metadata checklist/);
  assert.match(overview.text, /target “youtube growth 2026”/i);

  await evaluate(cdp, `document.querySelector('#perfectiq-watch-panel').shadowRoot.querySelector('[data-act="channel"]').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-channel-sheet')?.shadowRoot?.querySelector('[role="dialog"]')`, sessionId);
  assert.equal(await evaluate(cdp, `Boolean(document.querySelector('#perfectiq-channel-sheet'))`, sessionId), true);
  await evaluate(cdp, `document.querySelector('#perfectiq-channel-sheet').shadowRoot.querySelector('[data-act="close"]').click()`, sessionId);

  await evaluate(cdp, `document.querySelector('#perfectiq-watch-panel').shadowRoot.querySelector('[data-tab="views"]').click()`, sessionId);
  await evaluate(cdp, `document.querySelector('#perfectiq-watch-panel').shadowRoot.querySelector('[data-range="7d"]').click()`, sessionId);
  const firstWeek = await evaluate(cdp, `(() => {
    const root = document.querySelector('#perfectiq-watch-panel').shadowRoot;
    return { label: root.querySelector('.chart-sub').textContent, dots: root.querySelectorAll('.chartbox svg circle').length };
  })()`, sessionId);
  assert.match(firstWeek.label, /First 7 days/);
  assert.ok(firstWeek.dots >= 2);
  await evaluate(cdp, `document.querySelector('#perfectiq-watch-panel').shadowRoot.querySelector('[data-act="outlier"]').click()`, sessionId);
  assert.match(await evaluate(cdp, `document.querySelector('#perfectiq-watch-panel').shadowRoot.querySelector('.tipbox').textContent`, sessionId), /75th percentile/);

  await cdp.send("Page.navigate", { url: `https://www.youtube.com:${port}/@creatorlab` }, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-channel-stats')?.shadowRoot?.querySelector('.tiles')`, sessionId);
  const channel = await evaluate(cdp, `(() => {
    const host = document.querySelector('#perfectiq-channel-stats');
    const root = host.shadowRoot;
    const card = root.querySelector('.card');
    const similar = root.querySelector('.similar');
    const cardRect = card.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    const bodyRect = root.querySelector('.card-body').getBoundingClientRect();
    const similarRect = similar.getBoundingClientRect();
    const centerDelta = (a, b) => Math.abs((a.left + a.width / 2) - (b.left + b.width / 2));
    return {
      beforeTabs: host.nextElementSibling?.id === 'page-tabs',
      text: card.textContent,
      firstTile: root.querySelector('.tile-value').textContent,
      performanceTile: root.querySelector('.tiles .tile-value').textContent,
      overviewTiles: root.querySelectorAll('.overview-tiles .tile').length,
      performanceTiles: root.querySelectorAll('.tiles .tile').length,
      revenue: root.querySelector('.revenue-callout strong')?.textContent,
      revenueLabel: root.querySelector('.revenue-callout')?.textContent,
      similar: root.querySelectorAll('.scard').length,
      fakeRank: root.textContent.includes('Ranked #'),
      cardCenterDelta: centerDelta(cardRect, hostRect),
      similarCenterDelta: centerDelta(similarRect, bodyRect),
      tileTextAlign: getComputedStyle(root.querySelector('.overview-tiles .tile')).textAlign,
      similarTextAlign: getComputedStyle(root.querySelector('.similar-label')).textAlign
    };
  })()`, sessionId);
  assert.equal(channel.beforeTabs, true);
  assert.equal(channel.firstTile, "125K");
  assert.equal(channel.performanceTile, "—");
  assert.equal(channel.overviewTiles, 3);
  assert.equal(channel.performanceTiles, 4);
  assert.equal(channel.revenue, "$420");
  assert.match(channel.revenueLabel, /Estimated monthly earnings/);
  assert.equal(channel.similar, 3);
  assert.equal(channel.fakeRank, false);
  assert.ok(channel.cardCenterDelta < 1, JSON.stringify(channel));
  assert.ok(channel.similarCenterDelta < 1, JSON.stringify(channel));
  assert.equal(channel.tileTextAlign, "center");
  assert.equal(channel.similarTextAlign, "center");
  assert.match(channel.text, /Live public data/);
  assert.match(channel.text, /collecting history/);
  await screenshot(cdp, "dom-channel-insights.png", sessionId);

  await evaluate(cdp, `document.querySelector('#perfectiq-channel-stats').shadowRoot.querySelector('[data-act="close"]').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-channel-stats').shadowRoot.querySelector('.card')?.hidden === true`, sessionId);
  const closedLabel = await evaluate(cdp, `document.querySelector('#piq-stats-btn .label')?.textContent`, sessionId);
  assert.equal(closedLabel, "Show quick stats");
  await evaluate(cdp, `document.querySelector('#piq-stats-btn').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-channel-stats').shadowRoot.querySelector('.card')?.hidden === false`, sessionId);

  await evaluate(cdp, `document.querySelector('#perfectiq-channel-stats').shadowRoot.querySelector('[data-trend="subscribers"]').click()`, sessionId);
  assert.match(await evaluate(cdp, `document.querySelector('#perfectiq-channel-stats').shadowRoot.querySelector('.history-chart')?.getAttribute('aria-label')`, sessionId), /subscribers/);
  await evaluate(cdp, `document.querySelector('#perfectiq-channel-stats').shadowRoot.querySelector('[data-act="all"]').click()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-channel-sheet')?.shadowRoot?.querySelector('.similar-grid')`, sessionId);
  const sheet = await evaluate(cdp, `(() => {
    const root = document.querySelector('#perfectiq-channel-sheet').shadowRoot;
    const sheetRect = root.querySelector('.sheet').getBoundingClientRect();
    const viewportRect = root.querySelector('.backdrop').getBoundingClientRect();
    return {
      similar: root.querySelectorAll('.similar-card').length,
      tiles: root.querySelectorAll('.tile').length,
      text: root.textContent,
      centerDelta: Math.abs((sheetRect.left + sheetRect.width / 2) - (viewportRect.left + viewportRect.width / 2)),
      similarTextAlign: getComputedStyle(root.querySelector('.similar-section')).textAlign,
      tileTextAlign: getComputedStyle(root.querySelector('.tile')).textAlign
    };
  })()`, sessionId);
  assert.equal(sheet.similar, 3);
  assert.equal(sheet.tiles, 7);
  assert.match(sheet.text, /\$420/);
  assert.ok(sheet.centerDelta < 1, JSON.stringify(sheet));
  assert.equal(sheet.similarTextAlign, "center");
  assert.equal(sheet.tileTextAlign, "center");
  assert.match(sheet.text, /Recent median/);
  await evaluate(cdp, `(() => {
    const root = document.querySelector('#perfectiq-channel-sheet').shadowRoot;
    root.querySelector('#piq-compare').value = '@compareme';
    root.querySelector('[data-act="compare"]').click();
  })()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-channel-sheet')?.shadowRoot?.querySelector('.chip')`, sessionId);

  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
  const responsive = await evaluate(cdp, `(() => {
    const root = document.querySelector('#perfectiq-channel-stats').shadowRoot;
    const columns = (selector) => getComputedStyle(root.querySelector(selector)).gridTemplateColumns.split(' ').length;
    return {
      historyColumns: columns('.history-panel'),
      pulseColumns: columns('.pulse'),
      overviewColumns: columns('.overview-tiles'),
      performanceColumns: columns('.tiles'),
      similarColumns: columns('.similar-row'),
      viewport: window.innerWidth,
      mobileQuery: matchMedia('(max-width: 720px)').matches
    };
  })()`, sessionId);
  assert.equal(responsive.mobileQuery, true);
  assert.equal(responsive.historyColumns, 1, JSON.stringify(responsive));
  assert.equal(responsive.pulseColumns, 1, JSON.stringify(responsive));
  assert.equal(responsive.overviewColumns, 1, JSON.stringify(responsive));
  assert.equal(responsive.performanceColumns, 2, JSON.stringify(responsive));
  assert.equal(responsive.similarColumns, 1, JSON.stringify(responsive));

  // A reloaded extension leaves this tab's content script orphaned. The panel
  // must offer a reload instead of printing "Extension context invalidated."
  await cdp.send("Emulation.clearDeviceMetricsOverride", {}, sessionId);
  await cdp.send("Page.navigate", { url: `https://www.youtube.com:${port}/watch?v=fixture-video` }, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-watch-panel')?.shadowRoot?.querySelectorAll('[data-range]').length === 4`, sessionId);
  await evaluate(cdp, `(() => {
    window.chrome.runtime.sendMessage = () => { throw new Error('Extension context invalidated.'); };
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  })()`, sessionId);
  await waitFor(cdp, `document.querySelector('#perfectiq-watch-panel')?.shadowRoot?.textContent.includes('Reload this page to reconnect')`, sessionId);
  const offline = await evaluate(cdp, `(() => {
    const root = document.querySelector('#perfectiq-watch-panel').shadowRoot;
    return {
      reload: Boolean(root.querySelector('[data-act="reload"]')),
      rawError: root.textContent.includes('Extension context invalidated'),
      text: root.textContent
    };
  })()`, sessionId);
  assert.equal(offline.reload, true);
  assert.equal(offline.rawError, false);
  assert.match(offline.text, /saved key, channel and watchlist are untouched/);
  await screenshot(cdp, "dom-panel-offline.png", sessionId);

  assert.deepEqual(exceptions, []);

  console.log(JSON.stringify({
    watch: { docked: watch.docked, outlier: watch.outlier, metadataChecks: overview.checks, savedDots: firstWeek.dots },
    channel: { inline: channel.beforeTabs, similar: channel.similar, expandedTiles: sheet.tiles, responsive },
    offline: { reloadButton: offline.reload, rawErrorHidden: !offline.rawError },
    floating: { width: floating.width, position: floating.position },
    consoleErrors: exceptions.length,
    screenshots: ["screenshots/dom-watch-insights.png", "screenshots/dom-channel-insights.png", "screenshots/dom-panel-floating.png", "screenshots/dom-panel-offline.png"],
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
