import { useEffect, useRef, useState } from "react";
import { Icon } from "../components/icons";
import { Avatar, Badge, Empty, Panel, ScoreRing, Spinner } from "../components/ui";
import { MiniBars } from "../components/Chart";
import { compact, money, pct } from "../lib/format";
import { api } from "../lib/api";
import { useStudio } from "../lib/studio";
import type { Channel } from "../../shared/types";

const METRICS: { label: string; get: (c: Channel) => string }[] = [
  { label: "Subscribers", get: (c) => compact(c.subscribers) },
  { label: "Total views", get: (c) => compact(c.views) },
  { label: "Videos", get: (c) => compact(c.videos) },
  { label: "Avg. views / video", get: (c) => compact(c.avgViews) },
  { label: "Engagement rate", get: (c) => pct(c.engagementRate) },
  { label: "Uploads / week", get: (c) => c.uploadsPerWeek.toFixed(1) },
  { label: "Est. monthly revenue", get: (c) => money(c.estimatedMonthlyRevenue) },
];

export default function Competitors() {
  const { channel, setQuery, myChannel } = useStudio();
  const [slots, setSlots] = useState<string[]>(["", "", ""]);
  const [results, setResults] = useState<Channel[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seeded = useRef(false);

  async function run(queries: string[]) {
    const list = queries.map((q) => q.trim()).filter(Boolean);
    if (!list.length) {
      setError("Add at least one channel.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.compare(list);
      setResults(res.channels);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Comparison failed.");
      setResults(null);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!channel || seeded.current) return;
    seeded.current = true;
    const mine = myChannel || channel.handle || channel.title;
    const initial = [mine, "YouTubeCreators", "CreatorInsider"];
    setSlots(initial);
    void run(initial);
  }, [channel]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Competitors</h1>
          <p>Put channels side by side to find the gap you can exploit.</p>
        </div>
      </div>

      <Panel title="Channels to compare" subtitle="Up to four channels, by @handle, URL or ID">
        <form
          className="compare-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(slots);
          }}
        >
          <div className="compare-inputs">
            {slots.map((slot, i) => (
              <label className="field" key={i}>
                <Avatar name={slot || "?"} size={24} />
                <input
                  value={slot}
                  onChange={(e) => {
                    const next = [...slots];
                    next[i] = e.target.value;
                    setSlots(next);
                  }}
                  placeholder={i === 0 ? "@yourchannel" : "@competitor"}
                />
                {slots.length > 1 && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Remove channel"
                    onClick={() => setSlots(slots.filter((_, idx) => idx !== i))}
                  >
                    <Icon name="close" size={13} />
                  </button>
                )}
              </label>
            ))}
            {slots.length < 4 && (
              <button type="button" className="add-slot" onClick={() => setSlots([...slots, ""])}>
                <Icon name="plus" size={14} /> Add channel
              </button>
            )}
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? <Spinner /> : <Icon name="competitors" size={15} />}
            {busy ? "Comparing…" : "Compare"}
          </button>
        </form>
      </Panel>

      {error && <Empty title="Comparison failed" body={error} icon="info" />}

      {results && results.length > 0 && (
        <>
          <Panel padded={false}>
            <div className="table-wrap">
              <table className="table compare-table">
                <thead>
                  <tr>
                    <th className="row-label">Channel</th>
                    {results.map((c, i) => (
                      <th key={c.id}>
                        <div className="cmp-head">
                          <Avatar name={c.title} src={c.thumbnail} size={38} />
                          <div>
                            <strong>{c.title}</strong>
                            <span>{c.handle || "—"}</span>
                          </div>
                          {i === 0 && myChannel && <Badge tone="accent">You</Badge>}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              setQuery(c.handle || c.title);
                              window.location.hash = "#/dashboard";
                            }}
                          >
                            Open
                          </button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {METRICS.map((m) => (
                    <tr key={m.label}>
                      <td className="row-label">{m.label}</td>
                      {results.map((c) => (
                        <td key={c.id}>{m.get(c)}</td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <td className="row-label">PerfectIQ score</td>
                    {results.map((c) => (
                      <td key={c.id}>
                        <div className="cmp-score">
                          <ScoreRing score={c.score} size={48} />
                          <Badge tone={c.score >= 70 ? "good" : c.score >= 45 ? "ok" : "bad"}>
                            {c.score >= 70 ? "Strong" : c.score >= 45 ? "Average" : "Weak"}
                          </Badge>
                        </div>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </Panel>

          <div className="grid grid-2">
            <Panel title="Audience size" subtitle="Subscribers">
              <MiniBars
                items={results.map((c) => ({ label: c.title, value: c.subscribers }))}
                format={(n) => compact(n)}
              />
            </Panel>
            <Panel title="Total views" subtitle="Lifetime">
              <MiniBars
                items={results.map((c) => ({ label: c.title, value: c.views }))}
                format={(n) => compact(n)}
              />
            </Panel>
            <Panel title="Engagement rate" subtitle="Higher is better at any size">
              <MiniBars
                items={results.map((c) => ({ label: c.title, value: Math.round(c.engagementRate * 100) }))}
                format={(n) => pct(n / 100)}
              />
            </Panel>
            <Panel title="Avg. views per video" subtitle="Reach per upload">
              <MiniBars
                items={results.map((c) => ({ label: c.title, value: c.avgViews }))}
                format={(n) => compact(n)}
              />
            </Panel>
          </div>

          <Panel title="Where the gap is" subtitle="Read the comparison">
            <ul className="insight-list">
              {myChannel && results.length > 1 && (
                <li>
                  <Icon name="target" size={15} />
                  <span>
                    You vs target: <strong>{results[0]!.title}</strong> reaches {compact(results[0]!.avgViews)}{" "}
                    views per upload against <strong>{results[1]!.title}</strong>'s{" "}
                    {compact(results[1]!.avgViews)} — a {pct(
                      results[1]!.avgViews
                        ? Math.abs(results[0]!.avgViews - results[1]!.avgViews) / results[1]!.avgViews * 100
                        : 0,
                      0
                    )}{" "}
                    {results[0]!.avgViews >= results[1]!.avgViews ? "lead" : "gap"}.
                  </span>
                </li>
              )}
              <li>
                <Icon name="bolt" size={15} />
                <span>
                  Biggest audience: <strong>{[...results].sort((a, b) => b.subscribers - a.subscribers)[0]?.title}</strong>{" "}
                  — study their formats, not their topics.
                </span>
              </li>
              <li>
                <Icon name="spark" size={15} />
                <span>
                  Best engagement: <strong>{[...results].sort((a, b) => b.engagementRate - a.engagementRate)[0]?.title}</strong>{" "}
                  — copy the packaging, not the video.
                </span>
              </li>
              <li>
                <Icon name="clock" size={15} />
                <span>
                  Most consistent: <strong>{[...results].sort((a, b) => b.uploadsPerWeek - a.uploadsPerWeek)[0]?.title}</strong>{" "}
                  — cadence compounds faster than polish.
                </span>
              </li>
            </ul>
          </Panel>
        </>
      )}
    </div>
  );
}
