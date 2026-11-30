import { PublicLayout } from "../components/PublicLayout";
import { Icon } from "../components/icons";

const RELEASES: { version: string; date: string; note?: string; items: string[] }[] = [
  {
    version: "1.12.0",
    date: "30 November 2026",
    note: "Current release",
    items: [
      "The watch panel no longer squeezes into a narrow column: when the page's right rail is under 300px it floats at a readable 392px width, with a roomier body, larger metrics and bigger thumbnails.",
      "Downloads are named after the real container — mp4, webm, m4a or weba — instead of a browser-guessed extension.",
      "An expired media link is refreshed automatically before the download starts, and a blocked or interrupted download now says why instead of failing silently.",
      "The popup is 24px wider so quality choices and menu rows have room to breathe.",
    ],
  },
  {
    version: "1.11.3",
    date: "30 November 2026",
    items: [
      "Updating or reloading the extension no longer leaves open YouTube tabs showing “Extension context invalidated.”",
      "The watch panel and channel card now explain that the page needs a reload and offer a Reload page button.",
      "Keyword tab errors say the same instead of repeating the raw browser message.",
    ],
  },
  {
    version: "1.11.2",
    date: "30 November 2026",
    items: [
      "Settings now shows this device's own key, with a copy button and the device name used when it was paired.",
      "The account card explains exactly what a pairing key gives: a listed device, one key per browser, nothing uploaded, no extra quota.",
      "The popup labels accounts as optional instead of required.",
    ],
  },
  {
    version: "1.11.1",
    date: "30 November 2026",
    items: [
      "Pairing codes are per device: generate one for each browser, and none of them replaces the others.",
      "The account page shows every active code with its own device name and countdown, and no longer wipes a code when a second one is generated.",
      "Pairing is clearly optional; the extension works with no account at all.",
    ],
  },
  {
    version: "1.11.0",
    date: "30 November 2026",
    items: [
      "Unlimited watchlist: track as many channels as you like with no seat or plan limit.",
      "Local desktop alerts when a watched channel uploads — no server, no email service and nothing leaves your device.",
      "Hourly background checks keep a private subscriber and view history per watched channel, with a sparkline on each card.",
      "Watch any channel straight from its dashboard, and open the watchlist from the popup.",
      "Watchlist entries and history can be removed at any time; removal deletes the stored record.",
    ],
  },
  {
    version: "1.10.0",
    date: "30 November 2026",
    items: [
      "Diagnose button in the popup: checks every DOM anchor the panels depend on and copies a report for bug reports.",
      "Update awareness: the extension compares itself with the published release manifest and links to the new ZIP from the panel footer and settings.",
      "Start-here checklist in settings showing install, channel, data key and account state.",
      "Public reads are cached for five minutes, stretching a free YouTube API quota across normal browsing.",
      "Background-tab polling is paused and the dock is only repaired when it is actually lost, cutting idle work on YouTube.",
      "Watch sidebar tabs are real tabs for screen readers and support arrow-key navigation.",
      "New privacy, help and changelog pages on the site.",
    ],
  },
  {
    version: "1.9.0",
    date: "30 November 2026",
    items: [
      "Watch sidebar now mirrors vidIQ's layout: circular PerfectIQ score gauge, grade and channel context above four tabs.",
      "New Keywords tab in the watch sidebar with demand, competition, opportunity and related terms for the video's inferred keyword.",
      "Channel pages show estimated monthly earnings and channel alternatives matched by shared video topics.",
      "Shorts scorecard docks beside the short instead of over the left navigation, and re-docks on resize and scroll.",
      "AI Coach always falls back to a local, evidence-backed action plan when the model or network fails.",
      "Downloads page keeps working offline: the release manifest is bundled into the build.",
      "Studio content tab no longer duplicates its Optimize / A-B / CSV row across every video row.",
      "Guarded Pages publishing: publishing can only write generated artifacts and aborts if any source file would change.",
      "Privacy and help pages, plus in-extension diagnostics and update checks.",
    ],
  },
];

export default function ChangelogPage() {
  return (
    <PublicLayout active="changelog">
      <section className="public-hero compact">
        <span className="eyebrow">Changelog</span>
        <h1>What changed,<br /><span className="grad">and when.</span></h1>
        <p>Every release ships as a new ZIP. The extension compares itself against this page's release manifest and tells you when a newer build exists.</p>
      </section>

      <section className="public-section">
        <div className="guide-steps">
          {RELEASES.map((release) => (
            <article className="guide-step" key={release.version} id={`v${release.version}`}>
              <span>{release.version}</span>
              <div>
                <h2>
                  PerfectIQ {release.version}
                  {release.note ? ` · ${release.note}` : ""}
                </h2>
                <p className="guide-note">{release.date}</p>
                <ul className="fit-notes">
                  {release.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="notice">
        <Icon name="download" size={18} />
        <p>Get the newest archive from the <a href="#/download">download page</a>. Old ZIPs are replaced, not kept; your settings survive because they live in browser storage.</p>
      </section>
    </PublicLayout>
  );
}
