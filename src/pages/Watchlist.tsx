import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "../components/icons";
import { Badge, Empty, Panel, Spinner } from "../components/ui";
import { compact, timeAgo } from "../lib/format";
import {
  addToWatchlist,
  checkWatchlist,
  listWatchlist,
  markWatchlistSeen,
  removeFromWatchlist,
  watchlistAvailable,
} from "../lib/watchlist";
import type { WatchEntry } from "../../shared/watchlist";

function Sparkline({ entry }: { entry: WatchEntry }) {
  const points = entry.history.map((point) => point.subscribers);
  if (points.length < 2) return <span className="watch-spark-empty">collecting history…</span>;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(1, max - min);
  const width = 120;
  const height = 30;
  const path = points
    .map((value, index) => {
      const x = (index / (points.length - 1)) * width;
      const y = height - ((value - min) / span) * (height - 4) - 2;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg className="watch-spark" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Subscriber history, ${points.length} checks`}>
      <path d={path} fill="none" stroke="#c9ff4a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function WatchlistPage() {
  const [entries, setEntries] = useState<WatchEntry[]>([]);
  const [loading, setLoading] = useState(watchlistAvailable);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<"add" | "check" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load(): Promise<void> {
    if (!watchlistAvailable) return;
    setLoading(true);
    setError(null);
    try {
      const state = await listWatchlist();
      setEntries(state.entries);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "The watchlist could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function add(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!query.trim() || busy) return;
    setBusy("add");
    setError(null);
    setNotice(null);
    try {
      const state = await addToWatchlist(query.trim());
      setEntries(state.entries);
      setQuery("");
      setNotice(state.added ? "Channel added. PerfectIQ checks it hourly in the background." : "That channel is already on the list.");
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : "The channel could not be added.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string): Promise<void> {
    setError(null);
    try {
      const state = await removeFromWatchlist(id);
      setEntries(state.entries);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "The channel could not be removed.");
    }
  }

  async function checkNow(): Promise<void> {
    if (busy) return;
    setBusy("check");
    setError(null);
    setNotice(null);
    try {
      const state = await checkWatchlist();
      setEntries(state.entries);
      setNotice(state.entries.some((entry) => entry.newCount > 0) ? "Check complete — new uploads found." : "Check complete — nothing new.");
    } catch (checkError) {
      setError(checkError instanceof Error ? checkError.message : "The check could not run.");
    } finally {
      setBusy(null);
    }
  }

  async function markSeen(): Promise<void> {
    try {
      const state = await markWatchlistSeen();
      setEntries(state.entries);
    } catch {
      // Clearing the badge is cosmetic.
    }
  }

  if (!watchlistAvailable) {
    return (
      <Empty
        icon="eye"
        title="Watchlist lives in the extension"
        body="Install PerfectIQ to track unlimited channels with local desktop alerts. Nothing is sent to a server, and there is no plan limit."
        action={
          <a className="btn btn-primary" href="https://perfectiq.us.ci/#/download">
            <Icon name="download" size={15} /> Get the extension
          </a>
        }
      />
    );
  }

  const newUploads = entries.reduce((total, entry) => total + entry.newCount, 0);

  return (
    <div className="page">
      <section className="panel watch-hero">
        <div>
          <span className="eyebrow">Free · unlimited · local</span>
          <h1>Watchlist</h1>
          <p>
            Track as many channels as you want. PerfectIQ checks them hourly with your own API key and alerts
            you on this desktop — no server, no email service, no competitor-slot limit.
          </p>
        </div>
        <div className="watch-hero-actions">
          <button className="btn btn-primary" type="button" onClick={() => void checkNow()} disabled={busy !== null || !entries.length}>
            {busy === "check" ? <><Spinner size={14} /> Checking…</> : <><Icon name="refresh" size={15} /> Check now</>}
          </button>
          {newUploads > 0 && (
            <button className="btn btn-ghost" type="button" onClick={() => void markSeen()}>
              Mark {newUploads} new as seen
            </button>
          )}
        </div>
      </section>

      <Panel title="Add a channel" subtitle="Handle, channel URL or UC… ID">
        <form className="watch-add" onSubmit={(event) => void add(event)}>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="@competitor or https://youtube.com/@channel"
            aria-label="Channel to watch"
            spellCheck={false}
          />
          <button className="btn btn-primary" type="submit" disabled={busy !== null || !query.trim()}>
            {busy === "add" ? "Adding…" : "Watch channel"}
          </button>
        </form>
        {notice && <p className="watch-notice" role="status">{notice}</p>}
        {error && <p className="watch-notice is-error" role="alert">{error}</p>}
      </Panel>

      {loading ? (
        <Panel title="Loading watchlist"><Spinner /></Panel>
      ) : entries.length === 0 ? (
        <Empty
          icon="eye"
          title="No channels watched yet"
          body="Add a competitor to start a private growth record. Each check stores subscribers and views locally so you keep history no plan can expire."
        />
      ) : (
        <div className="watch-grid">
          {entries.map((entry) => (
            <article className="watch-card" key={entry.id}>
              <div className="watch-card-head">
                <span className="watch-avatar">
                  {entry.thumbnail ? <img src={entry.thumbnail} alt="" /> : entry.title.slice(0, 2).toUpperCase()}
                </span>
                <div className="watch-copy">
                  <strong>{entry.title}</strong>
                  <small>{entry.handle || entry.id}</small>
                </div>
                {entry.newCount > 0 ? (
                  <Badge tone="good" dot>{entry.newCount} new</Badge>
                ) : (
                  <Badge tone="muted">quiet</Badge>
                )}
              </div>

              <div className="watch-stats">
                <div><strong>{compact(entry.subscribers)}</strong><span>subscribers</span></div>
                <div><strong>{compact(entry.views)}</strong><span>views</span></div>
                <div><strong>{entry.score}</strong><span>score</span></div>
              </div>

              <div className="watch-history">
                <Sparkline entry={entry} />
                <span>{entry.lastCheckedAt ? `checked ${timeAgo(new Date(entry.lastCheckedAt).toISOString())}` : "not checked yet"}</span>
              </div>

              <div className="watch-card-actions">
                <a className="btn btn-ghost btn-sm" href={`https://www.youtube.com/channel/${entry.id}`} target="_blank" rel="noreferrer">
                  <Icon name="external" size={13} /> Open
                </a>
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => void remove(entry.id)}>
                  <Icon name="close" size={13} /> Remove
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <section className="notice">
        <Icon name="shield" size={18} />
        <p>
          Alerts use Chrome or Firefox desktop notifications. The watchlist and its history never leave this device;
          removing an entry deletes its record. No paywall, no seat count, no expiry.
        </p>
      </section>
    </div>
  );
}
