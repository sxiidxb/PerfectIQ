import { useEffect, useState } from "react";
import { PublicLayout } from "../components/PublicLayout";
import { Icon } from "../components/icons";
import { CopyButton, Spinner } from "../components/ui";
import {
  BROWSERS,
  BROWSER_IDS,
  artifactFor,
  fetchRelease,
  formatBytes,
  type BrowserId,
  type ReleaseManifest,
} from "../lib/downloads";

const CHROMIUM_DETAILS: Record<Exclude<BrowserId, "firefox">, { location: string; note: string }> = {
  brave: {
    location: "brave://extensions",
    note: "Brave's shields do not replace extension installation. Load the extracted PerfectIQ folder as an unpacked extension.",
  },
  chrome: {
    location: "chrome://extensions",
    note: "Chrome requires Developer mode and Load unpacked for this ZIP. Chrome Web Store installation is a separate, signed release path.",
  },
  helium: {
    location: "Helium menu → Extensions → Manage extensions",
    note: "Helium builds can expose Chromium's extension controls in different places. Use Developer mode and Load unpacked when available; do not drop the ZIP onto a web page.",
  },
  arc: {
    location: "chrome://extensions",
    note: "Arc uses Chromium extension packaging, so chrome://extensions opens its extension manager. Keep Developer mode enabled after loading so Arc does not disable the unpacked extension.",
  },
  edge: {
    location: "edge://extensions",
    note: "Edge uses the same unpacked-folder workflow as Chromium. Extract the ZIP before choosing the folder.",
  },
};

export default function InstallPage({ browser }: { browser?: BrowserId }) {
  const [release, setRelease] = useState<ReleaseManifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    fetchRelease(import.meta.env.BASE_URL, controller.signal)
      .then(setRelease)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Release metadata could not be loaded.");
      });
    return () => controller.abort();
  }, [attempt]);

  if (!browser) {
    return (
      <PublicLayout active="install">
        <section className="public-hero">
          <span className="eyebrow">Installation</span>
          <h1>Pick your browser.<br /><span className="grad">Follow its exact path.</span></h1>
          <p>Chromium browsers use an extracted folder. Firefox temporary installation uses the extracted manifest and lasts until the browser restarts.</p>
        </section>
        <section className="install-grid">
          {BROWSER_IDS.map((id) => (
            <a className="install-card" href={`#/install/${id}`} key={id}>
              <span className="browser-letter">{BROWSERS[id].name.slice(0, 1)}</span>
              <h2>{BROWSERS[id].name}</h2>
              <p>{BROWSERS[id].family === "chromium" ? "Extract ZIP → Developer mode → Load unpacked" : "Extract ZIP → about:debugging → temporary add-on"}</p>
              <span>Open guide <Icon name="external" size={14} /></span>
            </a>
          ))}
        </section>
        <section className="notice"><Icon name="info" size={18} /><p>No ZIP on this site is a one-click Chromium install. Permanent Firefox distribution requires a signed XPI through AMO.</p></section>
      </PublicLayout>
    );
  }

  const info = BROWSERS[browser];
  const artifact = release ? artifactFor(browser, release, import.meta.env.BASE_URL) : null;
  const chromium = browser !== "firefox" ? CHROMIUM_DETAILS[browser] : null;

  return (
    <PublicLayout active="install">
      <div className="breadcrumb"><a href="#/install">All browsers</a><span>/</span>{info.name}</div>
      <section className="public-hero compact">
        <span className="eyebrow">{info.name} guide · {release?.version ?? "current release"}</span>
        <h1>Install PerfectIQ<br /><span className="grad">in {info.name}.</span></h1>
        <p>{artifact?.label ?? "Loading the current browser archive…"}</p>
      </section>

      <div className="install-layout">
        <section className="guide-steps" aria-label={`${info.name} installation steps`}>
          {!release && !error && <div className="release-loading"><Spinner /> Loading release…</div>}
          {error && (
            <div className="notice notice-error">
              <div><strong>Release unavailable</strong><p>{error}</p></div>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAttempt((value) => value + 1)}>Retry</button>
            </div>
          )}
          {artifact && (
            <div className="guide-download">
              <div><strong>{artifact.filename}</strong><span>{formatBytes(artifact.size)} · PerfectIQ {release!.version}</span></div>
              <a className="btn btn-primary" href={artifact.href} download={artifact.filename}><Icon name="download" size={15} /> Download ZIP</a>
            </div>
          )}

          {chromium ? (
            <>
              <article className="guide-step"><span>01</span><div><h2>Download and extract</h2><p>Save the Chromium ZIP, then extract the complete archive. Keep <code>manifest.json</code> at the root of the extracted folder.</p></div></article>
              <article className="guide-step"><span>02</span><div><h2>Open {info.name} extensions</h2><p>{chromium.location === "Helium menu → Extensions → Manage extensions" ? "Open " : "Paste "}<code>{chromium.location}</code>{chromium.location.startsWith("Helium") ? "." : " into the address bar."}</p></div></article>
              <article className="guide-step"><span>03</span><div><h2>Enable Developer mode</h2><p>Turn on Developer mode in the extension manager. The control is usually near the top-right corner.</p></div></article>
              <article className="guide-step"><span>04</span><div><h2>Load unpacked</h2><p>Choose <strong>Load unpacked</strong> and select the extracted folder containing <code>manifest.json</code>. Do not select the ZIP file.</p></div></article>
              <article className="guide-step"><span>05</span><div><h2>Pin and open PerfectIQ</h2><p>Pin PerfectIQ from the extensions menu. The unpacked extension must remain in its extracted folder; deleting or moving that folder can disable it.</p><p className="guide-note">{chromium.note}</p></div></article>
            </>
          ) : (
            <>
              <article className="guide-step"><span>01</span><div><h2>Download and extract</h2><p>Save the Firefox ZIP and extract it. The archive is unsigned and intended for temporary loading.</p></div></article>
              <article className="guide-step"><span>02</span><div><h2>Open debugging tools</h2><p>Paste this internal address into Firefox:</p><div className="inline-code"><code>about:debugging#/runtime/this-firefox</code><CopyButton text="about:debugging#/runtime/this-firefox" label="Copy address" /></div></div></article>
              <article className="guide-step"><span>03</span><div><h2>Choose this Firefox</h2><p>Stay on <strong>This Firefox</strong>. This page loads temporary add-ons into the current browser profile.</p></div></article>
              <article className="guide-step"><span>04</span><div><h2>Load temporary add-on</h2><p>Select <strong>Load Temporary Add-on</strong>, then choose <code>manifest.json</code> inside the extracted folder.</p></div></article>
              <article className="guide-step"><span>05</span><div><h2>Know the restart boundary</h2><p>Firefox removes temporary add-ons when it restarts. Repeat this step after each restart.</p><p className="guide-note">A permanent release requires a signed XPI and Mozilla Add-ons (AMO) distribution. This unsigned ZIP is not a permanent signed XPI.</p></div></article>
            </>
          )}
        </section>

        <aside className="install-side">
          <section className="side-card">
            <span className="eyebrow">No account needed</span>
            <h2>Start using it right away</h2>
            <ol>
              <li>Load the extracted folder using the steps beside this card.</li>
              <li>Open PerfectIQ settings and add your free YouTube API key for live data.</li>
              <li>That is it — panels, watchlist and alerts run on your device.</li>
            </ol>
            <a className="btn btn-ghost btn-block" href="#/help">Troubleshooting <Icon name="external" size={14} /></a>
          </section>
          {artifact && (
            <section className="side-card checksum-card">
              <h3>Release integrity</h3>
              <p>Compare this SHA-256 with the downloaded archive:</p>
              <code>{artifact.sha256}</code>
              <a href="#/download">Use the drag-and-drop checksum checker</a>
            </section>
          )}
        </aside>
      </div>
    </PublicLayout>
  );
}
