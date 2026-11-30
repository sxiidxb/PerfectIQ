import { PublicLayout } from "../components/PublicLayout";
import { Icon } from "../components/icons";
import { Badge, ScoreRing } from "../components/ui";
import { compact, money, pct, timeAgo } from "../lib/format";
import { decodeShare } from "../lib/share";

export default function ShareReportPage({ code }: { code: string }) {
  const report = decodeShare(code);

  if (!report) {
    return (
      <PublicLayout active="share">
        <section className="public-hero compact">
          <span className="eyebrow">Shared report</span>
          <h1>This link is incomplete.</h1>
          <p>Shared reports carry their numbers inside the link, so a truncated or edited URL cannot be opened. Ask for a fresh link, or build your own from the studio.</p>
        </section>
        <div className="download-links">
          <a className="btn btn-primary" href="#/dashboard">Open the studio</a>
          <a className="btn btn-ghost" href="#/download">Get PerfectIQ</a>
        </div>
      </PublicLayout>
    );
  }

  const { channel, videos } = report;

  return (
    <PublicLayout active="share">
      <div className="breadcrumb"><a href="#/dashboard">Studio</a><span>/</span>Shared report</div>

      <section className="public-hero compact">
        <span className="eyebrow">
          Shared snapshot · {new Date(report.at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
        </span>
        <h1>{channel.title}<br /><span className="grad">{channel.handle || "YouTube channel"}</span></h1>
        <p>
          {channel.source === "live" ? "Public YouTube data" : "Sample data — this report was built without a live API key"} · numbers are frozen at capture time.
        </p>
      </section>

      <section className="download-panel">
        <div className="download-main">
          <div>
            <span className="download-kicker">PerfectIQ channel report</span>
            <h2>{compact(channel.subscribers)} subscribers · {compact(channel.views)} lifetime views</h2>
            <p>{channel.videos.toLocaleString()} public videos · engagement {pct(channel.engagementRate, 2)} · est. {money(channel.estimatedMonthlyRevenue)} / month</p>
          </div>
          <ScoreRing score={channel.score} size={92} label="PerfectIQ" />
        </div>
        <div className="download-links">
          <a className="btn btn-primary" href="#/dashboard">
            <Icon name="spark" size={15} /> Analyse your own channel
          </a>
          <a className="btn btn-ghost" href="#/download">
            <Icon name="download" size={15} /> Get the extension
          </a>
        </div>
      </section>

      <section className="public-section">
        <div className="section-head">
          <span className="eyebrow">Most viewed</span>
          <h2>Top public uploads</h2>
          <p>Views per hour is the pace metric PerfectIQ uses for outliers.</p>
        </div>
        <div className="guide-steps">
          {videos.map((video) => (
            <article className="guide-step" key={`${video.title}-${video.publishedAt}`}>
              <span>{video.score}</span>
              <div>
                <h2>{video.title}</h2>
                <p>
                  {compact(video.views)} views · {compact(video.viewsPerHour)} VPH
                  {video.publishedAt ? ` · ${timeAgo(video.publishedAt)}` : ""}
                </p>
              </div>
            </article>
          ))}
          {!videos.length && <div className="notice"><Icon name="info" size={18} /><p>No public videos were included in this snapshot.</p></div>}
        </div>
      </section>

      <section className="notice">
        <Icon name="shield" size={18} />
        <p>
          This page is generated from the link itself. PerfectIQ stores no copy of the report and receives no analytics from opening it.
          {" "}<Badge tone="violet">Self-contained link</Badge>
        </p>
      </section>
    </PublicLayout>
  );
}
