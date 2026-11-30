import { useEffect, useRef, useState, type DragEvent } from "react";
import { PublicLayout } from "../components/PublicLayout";
import { Icon } from "../components/icons";
import { Spinner } from "../components/ui";
import {
  BROWSERS,
  BROWSER_IDS,
  artifactFor,
  fetchRelease,
  formatBytes,
  sha256File,
  type BrowserId,
  type ReleaseManifest,
} from "../lib/downloads";

export default function DownloadPage() {
  const [browser, setBrowser] = useState<BrowserId>("chrome");
  const [release, setRelease] = useState<ReleaseManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [verification, setVerification] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchRelease(import.meta.env.BASE_URL, controller.signal)
      .then(setRelease)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Release metadata could not be loaded.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    setVerification(null);
    setChecking(false);
    if (inputRef.current) inputRef.current.value = "";
  }, [browser]);

  const artifact = release ? artifactFor(browser, release, import.meta.env.BASE_URL) : null;

  async function verify(file: File | undefined): Promise<void> {
    if (!file || !artifact || checking) return;
    setChecking(true);
    setVerification(null);
    try {
      if (!file.name.toLowerCase().endsWith(".zip")) throw new Error("Choose the downloaded PerfectIQ ZIP file.");
      const hash = await sha256File(file);
      setVerification(hash === artifact.sha256
        ? { tone: "good", text: `${file.name} matches the published SHA-256 checksum.` }
        : { tone: "bad", text: "Checksum mismatch. Download the archive again before installing." });
    } catch (cause) {
      setVerification({ tone: "bad", text: cause instanceof Error ? cause.message : "The file could not be checked." });
    } finally {
      setChecking(false);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragging(false);
    void verify(event.dataTransfer.files[0]);
  }

  return (
    <PublicLayout active="download">
      <section className="public-hero">
        <span className="eyebrow">Version {release?.version ?? "release loading"}</span>
        <h1>Download PerfectIQ.<br /><span className="grad">Install for your browser.</span></h1>
        <p>Downloads are open to everyone. A PerfectIQ account is required when you use the extension.</p>
      </section>

      <section className="public-section" aria-labelledby="browser-heading">
        <div className="section-head">
          <span className="eyebrow">Choose your browser</span>
          <h2 id="browser-heading">Six browsers. The right archive.</h2>
          <p>Brave, Chrome, Helium, Arc and Edge use the Chromium ZIP. Firefox uses its own unsigned temporary-install ZIP.</p>
        </div>
        <div className="browser-grid">
          {BROWSER_IDS.map((id) => (
            <button
              type="button"
              key={id}
              className={`browser-card ${browser === id ? "active" : ""}`}
              onClick={() => setBrowser(id)}
              aria-pressed={browser === id}
            >
              <span className="browser-letter">{BROWSERS[id].name.slice(0, 1)}</span>
              <span><strong>{BROWSERS[id].name}</strong><small>{BROWSERS[id].short}</small></span>
              {browser === id && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      </section>

      <section className="download-panel" aria-live="polite">
        {loading && <div className="release-loading"><Spinner /> Loading current release metadata…</div>}
        {error && (
          <div className="notice notice-error">
            <div><strong>Release unavailable</strong><p>{error}</p></div>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAttempt((value) => value + 1)}>Retry</button>
          </div>
        )}
        {artifact && (
          <>
            <div className="download-main">
              <div>
                <span className="download-kicker">{BROWSERS[browser].name} · PerfectIQ {release!.version}</span>
                <h2>{artifact.label}</h2>
                <p>{artifact.size.toLocaleString()} bytes · SHA-256 recorded below</p>
              </div>
              <a className="btn btn-primary btn-lg" href={artifact.href} download={artifact.filename} draggable>
                <Icon name="download" size={17} /> Download ZIP
              </a>
            </div>
            <div className="install-warning">
              <Icon name="info" size={17} />
              <p><strong>This ZIP is not a one-click browser install.</strong> Extract it first. Chromium browsers load the extracted folder with Developer mode → Load unpacked. Firefox loads the extracted manifest temporarily.</p>
            </div>
            <div className="checksum-row">
              <span>SHA-256</span>
              <code>{artifact.sha256}</code>
            </div>
            <div className="download-links">
              <a href={`#/install/${browser}`}>Read the {BROWSERS[browser].name} installation guide <Icon name="external" size={13} /></a>
              <a href="#/account">Already installed? Connect your account</a>
            </div>
          </>
        )}
      </section>

      {release && (
        <section className="public-section" aria-labelledby="direct-heading">
          <div className="section-head">
            <span className="eyebrow">Direct downloads</span>
            <h2 id="direct-heading">Both archives, one click each.</h2>
            <p>Chromium ZIP for Brave, Chrome, Helium, Arc and Edge. Firefox ZIP for the temporary add-on loader. Checksums are published in <a href={`${import.meta.env.BASE_URL}downloads/release.json`}>release.json</a>.</p>
          </div>
          <div className="download-links">
            {(["chrome", "firefox"] as const).map((id) => {
              const entry = artifactFor(id, release, import.meta.env.BASE_URL);
              return (
                <a key={id} className="btn btn-primary" href={entry.href} download={entry.filename}>
                  <Icon name="download" size={16} />
                  {BROWSERS[id].family === "chromium" ? "Chromium" : "Firefox"} ZIP · {formatBytes(entry.size)}
                </a>
              );
            })}
          </div>
        </section>
      )}

      <section className="public-section" aria-labelledby="verify-heading">
        <div className="section-head">
          <span className="eyebrow">Optional file check</span>
          <h2 id="verify-heading">Drop the ZIP to verify it.</h2>
          <p>The file is checked in your browser. It is not uploaded. This verifies the download; it does not install the extension.</p>
        </div>
        <div
          className={`dropzone ${dragging ? "dragging" : ""}`}
          role="button"
          tabIndex={0}
          aria-label="Choose or drop a downloaded PerfectIQ ZIP to verify"
          onClick={() => inputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <Icon name={checking ? "refresh" : "upload"} size={26} />
          <strong>{checking ? "Calculating SHA-256…" : `Drop the ${BROWSERS[browser].name} ZIP here`}</strong>
          <span>or choose a file · expected {artifact ? formatBytes(artifact.size) : "current release"}</span>
          {verification && <span className={`verification ${verification.tone}`}>{verification.text}</span>}
        </div>
        <input
          ref={inputRef}
          className="visually-hidden"
          type="file"
          accept=".zip,application/zip"
          tabIndex={-1}
          onChange={(event) => { void verify(event.target.files?.[0]); }}
        />
      </section>

      <section className="notice">
        <Icon name="users" size={18} />
        <p>Firefox note: this release is an unsigned ZIP for temporary loading. A permanent Firefox release needs a signed XPI and AMO distribution.</p>
      </section>
    </PublicLayout>
  );
}
