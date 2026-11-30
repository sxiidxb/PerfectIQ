import { PublicLayout } from "../components/PublicLayout";
import { Icon } from "../components/icons";

const FAQ: { q: string; a: string }[] = [
  {
    q: "Chrome says “Manifest file is missing or unreadable”",
    a: "You selected the ZIP itself. Extract it first, then choose the folder that directly contains manifest.json — not a parent folder and not the archive.",
  },
  {
    q: "Chrome disables the extension after a restart",
    a: "Unpacked extensions stay enabled only while the extracted folder exists at the same path. Move it somewhere permanent (for example Documents/PerfectIQ) and load it again.",
  },
  {
    q: "Firefox forgot PerfectIQ after I closed the browser",
    a: "Firefox temporary add-ons are removed on restart by design. Re-open about:debugging#/runtime/this-firefox and load the extracted manifest.json again, or wait for the signed release.",
  },
  {
    q: "Every panel says “Demo data”",
    a: "Live numbers need a YouTube Data API key. Open extension settings, paste a key from Google Cloud Console with YouTube Data API v3 enabled, and reload YouTube.",
  },
  {
    q: "The Studio tab row appears twice",
    a: "Reload studio.youtube.com once. The current build removes duplicate PerfectIQ tab rows and keeps one; if it persists, update to the newest ZIP.",
  },
  {
    q: "The Shorts scorecard is in the wrong place",
    a: "Open a Short, then press the PerfectIQ button. The card anchors beside the player and re-docks on resize; if the player is fullscreen it falls back to the corner widget.",
  },
  {
    q: "Downloads do nothing",
    a: "Start playback first so YouTube exposes the media streams, then choose a quality. Some videos restrict downloads; PerfectIQ only uses streams the page already loaded.",
  },
  {
    q: "AI Coach answers even without a key",
    a: "That is intentional. The coach always falls back to a local, deterministic action plan built from the public metrics, so it never dead-ends.",
  },
];

function issueUrl(): string {
  const body = [
    "### What happened",
    "",
    "",
    "### Page",
    "",
    "URL: ",
    "Browser + version: ",
    "PerfectIQ version (popup header): ",
    "",
    "### Diagnostics",
    "",
    "Open the PerfectIQ popup → Diagnose, then paste the copied report here:",
    "",
    "```",
    "",
    "```",
  ].join("\n");
  return `https://github.com/sxiidxb/PerfectIQ/issues/new?title=${encodeURIComponent("Bug: ")}&body=${encodeURIComponent(body)}`;
}

export default function HelpPage() {
  return (
    <PublicLayout active="help">
      <section className="public-hero compact">
        <span className="eyebrow">Help</span>
        <h1>Install trouble?<br /><span className="grad">Start here.</span></h1>
        <p>The eight failures people actually hit, with the exact fix. Installation steps live on each <a href="#/install">browser guide</a>.</p>
      </section>

      <section className="public-section">
        <div className="section-head">
          <span className="eyebrow">Troubleshooting</span>
          <h2>Common problems</h2>
        </div>
        <div className="guide-steps">
          {FAQ.map((item) => (
            <article className="guide-step" key={item.q}>
              <span><Icon name="info" size={14} /></span>
              <div>
                <h2>{item.q}</h2>
                <p>{item.a}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="public-section">
        <div className="section-head">
          <span className="eyebrow">Diagnostics</span>
          <h2>Check your install in ten seconds.</h2>
          <p>The popup has a <strong>Diagnose</strong> button. On a YouTube page it reports which panels mounted, whether your key is live, and the extension version, and copies a report you can paste into an issue.</p>
        </div>
        <div className="download-links">
          <a className="btn btn-primary" href={issueUrl()} target="_blank" rel="noreferrer">
            <Icon name="external" size={15} /> Report a problem
          </a>
          <a className="btn btn-ghost" href="#/download">
            <Icon name="download" size={15} /> Reinstall the current ZIP
          </a>
        </div>
      </section>

      <section className="notice">
        <Icon name="users" size={18} />
        <p>Still stuck? Include your browser version and the copied diagnostics — both are needed to reproduce panel problems on a specific YouTube layout.</p>
      </section>
    </PublicLayout>
  );
}
