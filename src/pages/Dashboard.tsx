import { useMemo, useState } from "react";
import { AreaChart } from "../components/Chart";
import { Icon } from "../components/icons";
import { Badge, Empty, Panel, ScoreRing, Segmented, Stat, Thumb } from "../components/ui";
import { compact, full, growthDelta, money, pct, scoreTone, shortDate, timeAgo } from "../lib/format";
import { bestTimeToPost, generateIdeas } from "../lib/generators";
import { encodeShare, shareUrl } from "../lib/share";
import { useStudio } from "../lib/studio";
import { addToWatchlist, watchlistAvailable } from "../lib/watchlist";

export default function Dashboard() {
  const { channel, videos, loading, error, reload, status } = useStudio();
  const [metric, setMetric] = useState<"subscribers" | "views">("subscribers");
  const [shared, setShared] = useState(false);
  const [watchState, setWatchState] = useState<"idle" | "busy" | "watching" | "error">("idle");

  const growth = channel?.growth ?? [];
  const chartData = useMemo(
    () =>
      growth.map((p) => ({
        label: shortDate(p.date),
        value: metric === "subscribers" ? p.subscribers : p.views,
      })),
    [growth, metric]
  );

  if (error) {
    return (
      <Empty
        icon="info"
        title="That channel could not be loaded"
        body={error}
        action={
          <button className="btn btn-primary" type="button" onClick={reload}>
            <Icon name="refresh" size={15} /> Try again
          </button>
        }
      />
    );
  }

  if (!channel) {
    return (
      <div className="page">
        <div className="skeleton skeleton-hero" />
        <div className="grid grid-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div className="skeleton skeleton-card" key={i} />
          ))}
        </div>
      </div>
    );
  }

  const sorted = [...videos].sort((a, b) => b.score - a.score);
  const top = sorted.slice(0, 5);
  const needsWork = [...videos].sort((a, b) => a.score - b.score).slice(0, 3);
  const subsDelta = growthDelta(growth);
  const viewsDelta = growthDelta(growth.map((g) => ({ subscribers: g.views })));
  const best = bestTimeToPost(videos);
  const ideas = generateIdeas(videos, 1).slice(0, 3);
  const recentViews = videos
    .filter((v) => Date.now() - new Date(v.publishedAt).getTime() < 30 * 864e5)
    .reduce((a, v) => a + v.views, 0);

  async function watchChannel(): Promise<void> {
    if (!channel || watchState === "busy") return;
    setWatchState("busy");
    try {
      await addToWatchlist(channel.handle || channel.id);
      setWatchState("watching");
    } catch {
      setWatchState("error");
    }
  }

  async function shareReport(): Promise<void> {
    if (!channel) return;
    const code = encodeShare(channel, videos);
    try {
      await navigator.clipboard.writeText(shareUrl(code));
      setShared(true);
      window.setTimeout(() => setShared(false), 2500);
    } catch {
      window.location.hash = `#/share/${code}`;
    }
  }

  return (
    <div className="page">
      <section className="channel-hero panel">
        <div className="channel-hero-main">
          <div className="channel-avatar">
            {channel.thumbnail ? (
              <img src={channel.thumbnail} alt="" />
            ) : (
              <span>{channel.title.slice(0, 2).toUpperCase()}</span>
            )}
          </div>
          <div className="channel-meta">
            <div className="channel-title-row">
              <h1>{channel.title}</h1>
              <Badge tone={channel.source === "live" ? "good" : "violet"}>
                {channel.source === "live" ? "Live" : "Demo"}
              </Badge>
            </div>
            <p className="channel-handle">
              {channel.handle || "—"}
              {channel.country ? ` · ${channel.country}` : ""}
              {channel.publishedAt
                ? ` · joined ${new Date(channel.publishedAt).toLocaleDateString("en-US", {
                    month: "short",
                    year: "numeric",
                  })}`
                : ""}
            </p>
            <p className="channel-desc">{channel.description || "No channel description."}</p>
            <div className="channel-quick">
              <span>
                <strong>{compact(channel.subscribers)}</strong> subscribers
              </span>
              <span>
                <strong>{compact(channel.views)}</strong> lifetime views
              </span>
              <span>
                <strong>{full(channel.videos)}</strong> videos
              </span>
              <span>
                <strong>{channel.uploadsPerWeek.toFixed(1)}</strong> uploads / week
              </span>
            </div>
          </div>
        </div>
        <div className="channel-hero-side">
          <ScoreRing score={channel.score} size={92} label="PerfectIQ" />
          <p className="score-note">
            Channel score from engagement, reach, metadata and consistency.
          </p>
          <div className="channel-hero-actions">
            <button className="btn btn-ghost btn-sm" type="button" onClick={reload} disabled={loading}>
              <Icon name="refresh" size={14} /> {loading ? "Refreshing…" : "Refresh"}
            </button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => void shareReport()}>
              <Icon name="upload" size={14} /> {shared ? "Link copied" : "Share report"}
            </button>
            {watchlistAvailable && (
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => void watchChannel()} disabled={watchState === "busy"}>
                <Icon name="eye" size={14} />
                {watchState === "watching" ? "Watching · local alerts on" : watchState === "error" ? "Could not add" : watchState === "busy" ? "Adding…" : "Watch channel"}
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="grid grid-5">
        <Stat
          label="Subscribers"
          icon="users"
          value={compact(channel.subscribers)}
          trend={subsDelta}
          sub="est. 30 days"
        />
        <Stat
          label="Total views"
          icon="eye"
          value={compact(channel.views)}
          trend={viewsDelta}
          sub="est. 30 days"
        />
        <Stat label="Avg. views / video" icon="dashboard" value={compact(channel.avgViews)} sub={`${full(channel.videos)} uploads`} />
        <Stat label="Engagement rate" icon="spark" value={pct(channel.engagementRate)} sub="last 20 videos" />
        <Stat label="Est. monthly revenue" icon="dollar" value={money(channel.estimatedMonthlyRevenue)} sub="before YouTube's cut" />
      </div>

      <div className="grid grid-main">
        <Panel
          title="Growth over time"
          subtitle={`Estimated ${metric === "subscribers" ? "subscriber" : "view"} trend for the last 30 days`}
          action={
            <Segmented
              value={metric}
              onChange={setMetric}
              options={[
                { value: "subscribers", label: "Subscribers" },
                { value: "views", label: "Views" },
              ]}
            />
          }
        >
          <AreaChart
            id={metric}
            data={chartData}
            height={230}
            format={(n) => compact(n)}
            accent={metric === "subscribers" ? "#2fe3a4" : "#8b7cff"}
          />
        </Panel>

        <div className="stack">
          <Panel title="Posting rhythm" subtitle="When your best performing uploads go live">
            <div className="kv">
              <span>Best day</span>
              <strong>{best.label}</strong>
            </div>
            <div className="kv">
              <span>Uploads / week</span>
              <strong>{channel.uploadsPerWeek.toFixed(1)}</strong>
            </div>
            <div className="kv">
              <span>Views (30d)</span>
              <strong>{compact(recentViews)}</strong>
            </div>
            <div className="kv">
              <span>Avg. engagement</span>
              <strong>{pct(channel.engagementRate)}</strong>
            </div>
            <p className="panel-footnote">
              Consistency beats volume: creators who publish on a fixed schedule keep more
              returning viewers.
            </p>
          </Panel>

          <Panel title="Needs attention" subtitle="Lowest scoring recent uploads">
            <ul className="mini-list">
              {needsWork.map((v) => (
                <li key={v.id}>
                  <Thumb src={v.thumbnail} id={v.id} title={v.title} />
                  <div>
                    <p className="mini-title">{v.title}</p>
                    <span className="mini-meta">
                      {compact(v.views)} views · score {v.score}
                    </span>
                  </div>
                  <Badge tone={scoreTone(v.score)}>{v.score}</Badge>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      <div className="grid grid-main">
        <Panel
          title="Top performing videos"
          subtitle="Ranked by PerfectIQ score"
          action={
            <a className="btn btn-ghost btn-sm" href="#/videos">
              All videos <Icon name="external" size={13} />
            </a>
          }
          padded={false}
        >
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Video</th>
                  <th className="num">Views</th>
                  <th className="num">Engagement</th>
                  <th className="num">VPH</th>
                  <th className="num">Score</th>
                </tr>
              </thead>
              <tbody>
                {top.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <div className="cell-video">
                        <Thumb src={v.thumbnail} id={v.id} title={v.title} duration={v.duration} />
                        <div>
                          <p className="cell-title">{v.title}</p>
                          <span className="mini-meta">
                            {timeAgo(v.publishedAt)} · {v.isShort ? "Short" : "Long-form"}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="num">{compact(v.views)}</td>
                    <td className="num">{pct(v.engagementRate)}</td>
                    <td className="num">{compact(v.viewsPerHour)}</td>
                    <td className="num">
                      <Badge tone={scoreTone(v.score)}>{v.score}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel
          title="Today's ideas"
          subtitle="Generated from your best performing topics"
          action={
            <a className="btn btn-ghost btn-sm" href="#/ideas">
              More <Icon name="external" size={13} />
            </a>
          }
        >
          <ul className="idea-list">
            {ideas.map((idea, i) => (
              <li key={i}>
                <Badge tone={idea.format === "Short" ? "violet" : "accent"}>{idea.format}</Badge>
                <p>{idea.title}</p>
                <span className="mini-meta">{idea.angle}</span>
              </li>
            ))}
          </ul>
          <p className="panel-footnote">
            {status?.mode === "demo"
              ? "Demo mode: numbers are sample data, not your live channel."
              : "Metrics are pulled live from the YouTube Data API."}
          </p>
        </Panel>
      </div>
    </div>
  );
}
