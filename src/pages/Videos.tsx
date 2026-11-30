import { useMemo, useState } from "react";
import { Icon } from "../components/icons";
import { Badge, Empty, Panel, Segmented, Thumb } from "../components/ui";
import { compact, money, pct, scoreTone, timeAgo } from "../lib/format";
import { useStudio } from "../lib/studio";
import type { Video } from "../../shared/types";

type SortKey = "publishedAt" | "views" | "likes" | "comments" | "engagementRate" | "viewsPerHour" | "score" | "estRevenue";

const COLUMNS: { key: SortKey; label: string; num?: boolean }[] = [
  { key: "publishedAt", label: "Published" },
  { key: "views", label: "Views", num: true },
  { key: "likes", label: "Likes", num: true },
  { key: "comments", label: "Comments", num: true },
  { key: "engagementRate", label: "Engagement", num: true },
  { key: "viewsPerHour", label: "VPH", num: true },
  { key: "score", label: "Score", num: true },
  { key: "estRevenue", label: "Est. revenue", num: true },
];

export default function Videos() {
  const { videos, loading, channel, error, reload } = useStudio();
  const [filter, setFilter] = useState("");
  const [type, setType] = useState<"all" | "long" | "short">("all");
  const [sortKey, setSortKey] = useState<SortKey>("publishedAt");
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  const rows = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = videos.filter((v) => {
      const matches = !f || v.title.toLowerCase().includes(f) || v.tags.some((t) => t.includes(f));
      const typeOk = type === "all" || (type === "short" ? v.isShort : !v.isShort);
      return matches && typeOk;
    });
    return [...list].sort((a, b) => {
      const av = sortKey === "publishedAt" ? +new Date(a.publishedAt) : (a[sortKey] as number);
      const bv = sortKey === "publishedAt" ? +new Date(b.publishedAt) : (b[sortKey] as number);
      return dir === "desc" ? bv - av : av - bv;
    });
  }, [videos, filter, type, sortKey, dir]);

  const totals = useMemo(() => {
    if (!rows.length) return { views: 0, score: 0, eng: 0 };
    return {
      views: rows.reduce((a, v) => a + v.views, 0),
      score: rows.reduce((a, v) => a + v.score, 0) / rows.length,
      eng: rows.reduce((a, v) => a + v.engagementRate, 0) / rows.length,
    };
  }, [rows]);

  function sortBy(key: SortKey) {
    if (key === sortKey) setDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setSortKey(key);
      setDir("desc");
    }
  }

  if (error) {
    return (
      <Empty
        icon="info"
        title="No videos to show"
        body={error}
        action={
          <button className="btn btn-primary" type="button" onClick={reload}>
            <Icon name="refresh" size={15} /> Retry
          </button>
        }
      />
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Video analytics</h1>
          <p>
            Every upload for {channel?.title ?? "this channel"} with performance, velocity and
            revenue estimates.
          </p>
        </div>
        <div className="head-stats">
          <div>
            <span>Videos</span>
            <strong>{rows.length}</strong>
          </div>
          <div>
            <span>Views</span>
            <strong>{compact(totals.views)}</strong>
          </div>
          <div>
            <span>Avg. score</span>
            <strong>{Math.round(totals.score)}</strong>
          </div>
          <div>
            <span>Avg. engagement</span>
            <strong>{pct(totals.eng)}</strong>
          </div>
        </div>
      </div>

      <Panel padded={false}>
        <div className="toolbar">
          <label className="field inline">
            <Icon name="search" size={15} />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter by title or tag"
            />
          </label>
          <Segmented
            value={type}
            onChange={setType}
            options={[
              { value: "all", label: "All" },
              { value: "long", label: "Long-form" },
              { value: "short", label: "Shorts" },
            ]}
          />
          <span className="toolbar-note">
            Sorted by {COLUMNS.find((c) => c.key === sortKey)?.label} · {dir === "desc" ? "high to low" : "low to high"}
          </span>
        </div>

        {loading && !videos.length ? (
          <div className="loading-block padded">
            {Array.from({ length: 6 }).map((_, i) => (
              <div className="skeleton" key={i} style={{ height: 44 }} />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <Empty title="No videos match" body="Clear the filter or switch the video type." icon="video" />
        ) : (
          <div className="table-wrap">
            <table className="table table-videos">
              <thead>
                <tr>
                  <th>Video</th>
                  {COLUMNS.map((c) => (
                    <th
                      key={c.key}
                      className={`${c.num ? "num" : ""} sortable ${sortKey === c.key ? "sorted" : ""}`}
                      onClick={() => sortBy(c.key)}
                    >
                      {c.label}
                      {sortKey === c.key && <span className="sort-arrow">{dir === "desc" ? "↓" : "↑"}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((v: Video) => (
                  <tr key={v.id}>
                    <td>
                      <div className="cell-video">
                        <Thumb src={v.thumbnail} id={v.id} title={v.title} duration={v.duration} badge={v.isShort ? "Short" : undefined} />
                        <div>
                          <p className="cell-title">{v.title}</p>
                          <span className="mini-meta">
                            {v.isShort ? "Short" : "Long-form"} · {(v.tags[0] ?? "untagged")}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td>{timeAgo(v.publishedAt)}</td>
                    <td className="num">{compact(v.views)}</td>
                    <td className="num">{compact(v.likes)}</td>
                    <td className="num">{compact(v.comments)}</td>
                    <td className="num">{pct(v.engagementRate)}</td>
                    <td className="num">{compact(v.viewsPerHour)}</td>
                    <td className="num">
                      <Badge tone={scoreTone(v.score)}>{v.score}</Badge>
                    </td>
                    <td className="num">{money(v.estRevenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <p className="disclaimer">
        Views per hour (VPH) and revenue are estimates. Revenue assumes a $2.40 CPM with YouTube's
        45% share removed.
      </p>
    </div>
  );
}
