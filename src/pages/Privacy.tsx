import { PublicLayout } from "../components/PublicLayout";
import { Icon } from "../components/icons";

const PERMISSIONS: { name: string; why: string }[] = [
  {
    name: "storage",
    why: "Saves your settings, saved channel, onboarding state and the view snapshots that power the changes timeline. Lives in this browser only.",
  },
  {
    name: "tabs",
    why: "Reads the address of the tab you are on so the popup and panel know which video or channel to analyse, and opens PerfectIQ pages.",
  },
  {
    name: "contextMenus",
    why: "Adds the right-click Download video / Download audio entries on YouTube.",
  },
  {
    name: "downloads",
    why: "Starts a download only when you choose a quality and press download.",
  },
  {
    name: "declarativeNetRequest",
    why: "Applies the optional YouTube ad-block rules you can switch off in settings.",
  },
  {
    name: "alarms",
    why: "Runs the hourly local check for channels on your watchlist. No server schedules it.",
  },
  {
    name: "notifications",
    why: "Shows a desktop alert when a watched channel uploads. You can turn alerts off by removing the channel.",
  },
  {
    name: "youtube.com host access",
    why: "Draws the PerfectIQ cards and scorecards on YouTube and reads the public video data already on the page.",
  },
  {
    name: "googleapis.com host access",
    why: "Calls the YouTube Data API and, if you add a key, the Gemini API directly from your browser.",
  },
];

export default function PrivacyPage() {
  return (
    <PublicLayout active="privacy">
      <section className="public-hero compact">
        <span className="eyebrow">Privacy</span>
        <h1>What PerfectIQ reads.<br /><span className="grad">What it never does.</span></h1>
        <p>Short version: public YouTube data only, stored on your device, no trackers, no selling, no ad profiles. Effective 30 November 2026.</p>
      </section>

      <section className="public-section">
        <div className="section-head">
          <span className="eyebrow">Data the extension handles</span>
          <h2>Public YouTube data and your settings.</h2>
        </div>
        <ul className="fit-notes">
          <li><strong>Public video and channel data</strong> — titles, views, likes, comments, tags, durations and thumbnails, fetched from the YouTube Data API. Nothing private is requested.</li>
          <li><strong>Page context</strong> — the video ID or channel in the tab you opened PerfectIQ on. It is not stored beyond the current panel.</li>
          <li><strong>Local history</strong> — view counts and thumbnails are saved in this browser to draw the changes timeline and Outlier baseline. Remove the extension or clear its storage to delete them.</li>
          <li><strong>Optional keys</strong> — a YouTube Data API key and, if you add one, a Google AI key stay in this browser's extension storage. They are sent only to Google's own endpoints.</li>
        </ul>
      </section>

      <section className="public-section">
        <div className="section-head">
          <span className="eyebrow">What leaves your browser</span>
          <h2>Three destinations, all named.</h2>
        </div>
        <ul className="fit-notes">
          <li><strong>Google APIs</strong> — youtube.googleapis.com for public data and generativelanguage.googleapis.com only when you press an AI action and have added a key.</li>
          <li><strong>perfectiq.us.ci</strong> — fetches the current release manifest and this help content. It receives no analytics, no identifiers and no browsing history.</li>
          <li><strong>Your PerfectIQ account, if you connect one</strong> — an email address and a device token used to pair the extension. Disconnecting in settings invalidates the token.</li>
        </ul>
        <p className="guide-note">No advertising SDKs, no third-party analytics, no fingerprinting, no sale or sharing of personal data. Estimates are computed on your device from public numbers.</p>
      </section>

      <section className="public-section">
        <div className="section-head">
          <span className="eyebrow">Permissions</span>
          <h2>Every permission and its single job.</h2>
          <p>This is the same list submitted with the store listing.</p>
        </div>
        <div className="guide-steps">
          {PERMISSIONS.map((permission) => (
            <article className="guide-step" key={permission.name}>
              <span><Icon name="check" size={14} /></span>
              <div>
                <h2>{permission.name}</h2>
                <p>{permission.why}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="notice">
        <Icon name="shield" size={18} />
        <p>PerfectIQ is independent and not affiliated with YouTube or Google. Public data use follows the YouTube API Services Terms. Questions or deletion requests: use the <a href="#/help">help page</a>.</p>
      </section>
    </PublicLayout>
  );
}
