import { useEffect, useState } from "react";
import { Icon } from "../components/icons";
import { Badge, Empty, Panel, Spinner, Thumb } from "../components/ui";
import { compact, pct, scoreTone, timeAgo } from "../lib/format";
import { api } from "../lib/api";
import type { Video } from "../../shared/types";
import { TREND_CATEGORIES, TREND_REGIONS } from "../../shared/types";

export default function Trends() {
  const [region, setRegion] = useState("US");
  const [category, setCategory] = useState("0");
  const [videos, setVideos] = useState<Video[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    setError(null);
    api
      .trending(region, category)
      .then((res) => {
        if (alive) setVideos(res.videos);
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : "Could not load trends.");
      })
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [region, category, nonce]);

  const hot = [...videos].sort((a, b) => b.viewsPerHour - a.viewsPerHour).slice(0, 3).map((v) => v.id);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Trending</h1>
          <p>What is taking off right now, ranked with the same score as your own uploads.</p>
        </div>
        <div className="filters">
          <select className="select" value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Region">
            {TREND_REGIONS.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}
              </option>
            ))}
          </select>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
            {TREND_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setNonce((n) => n + 1)}>
            {busy ? <Spinner /> : <Icon name="refresh" size={14} />} Refresh
          </button>
        </div>
      </div>

      {error && <Empty title="Trends unavailable" body={error} icon="trends" />}

      {busy && !videos.length && (
        <div className="grid grid-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div className="skeleton skeleton-card" key={i} />
          ))}
        </div>
      )}

      {!busy && !error && videos.length === 0 && (
        <Empty title="Nothing trending here" body="Try another region or category." icon="trends" />
      )}

      <div className="trend-grid">
        {videos.map((v) => (
          <article className="trend-card" key={v.id}>
            <Thumb src={v.thumbnail} id={v.id} title={v.title} duration={v.duration} wide badge={v.isShort ? "Short" : undefined} />
            <div className="trend-body">
              <div className="trend-tags">
                {hot.includes(v.id) && <Badge tone="violet">Rising fast</Badge>}
                <Badge tone={scoreTone(v.score)}>Score {v.score}</Badge>
              </div>
              <h3>{v.title}</h3>
              <p className="mini-meta">
                {v.channelTitle} · {timeAgo(v.publishedAt)}
              </p>
              <div className="trend-stats">
                <span>
                  <strong>{compact(v.views)}</strong> views
                </span>
                <span>
                  <strong>{compact(v.viewsPerHour)}</strong> VPH
                </span>
                <span>
                  <strong>{pct(v.engagementRate)}</strong> eng.
                </span>
              </div>
            </div>
          </article>
        ))}
      </div>

      {videos.length > 0 && (
        <Panel title="How to use trends" subtitle="Trends are inputs, not instructions">
          <ul className="insight-list">
            <li>
              <Icon name="target" size={15} />
              <span>Find a trend that overlaps your niche, then make the version only you could make.</span>
            </li>
            <li>
              <Icon name="clock" size={15} />
              <span>Chase a trend in its first 48 hours — after that you're competing with everyone.</span>
            </li>
            <li>
              <Icon name="spark" size={15} />
              <span>Use trending thumbnails as a style reference, never as a template to copy.</span>
            </li>
          </ul>
        </Panel>
      )}
    </div>
  );
}
