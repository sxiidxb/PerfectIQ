import { useCallback, useEffect, useState } from "react";
import { Icon } from "../components/icons";
import { Badge, Bar, Empty, Panel, ScoreRing, Spinner } from "../components/ui";
import { compact, pct, scoreTone, timeAgo } from "../lib/format";
import { useStudio } from "../lib/studio";
import { api } from "../lib/api";
import type { KeywordReport } from "../../shared/types";

const SUGGESTIONS = ["youtube shorts", "how to edit faster", "faceless channel", "thumbnail design"];
const RECENT_KEY = "perfectiq.keywords";

function verdict(r: KeywordReport): { tone: "good" | "ok" | "bad"; text: string } {
  if (r.opportunity >= 65)
    return {
      tone: "good",
      text: "Strong opportunity — real demand with competition you can realistically beat.",
    };
  if (r.opportunity >= 45)
    return {
      tone: "ok",
      text: "Solid keyword — worth targeting, but you'll need a sharper angle than the top results.",
    };
  return {
    tone: "bad",
    text: "Tough keyword — big channels own the first page. Look at the related terms below instead.",
  };
}

export default function Keywords() {
  const { channel } = useStudio();
  const [input, setInput] = useState("youtube growth");
  const [report, setReport] = useState<KeywordReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as string[];
    } catch {
      return [];
    }
  });

  const run = useCallback(async (term: string) => {
    const q = term.trim();
    if (!q) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.keywords(q);
      setReport(r);
      setRecent((prev) => {
        const next = [q, ...prev.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 6);
        try {
          localStorage.setItem(RECENT_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Keyword lookup failed.");
      setReport(null);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void run("youtube growth");
  }, [run]);

  function sendToSeo(term: string) {
    try {
      sessionStorage.setItem("perfectiq.seo.draft", JSON.stringify({ keyword: term }));
    } catch {}
    window.location.hash = "#/seo";
  }

  const v = report ? verdict(report) : null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Keyword research</h1>
          <p>Find what viewers search for, how hard it is to rank, and which related terms pay off.</p>
        </div>
      </div>

      <Panel>
        <form
          className="kw-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(input);
          }}
        >
          <label className="field field-lg">
            <Icon name="search" size={17} />
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Enter a keyword, topic or niche"
              aria-label="Keyword"
            />
          </label>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? <Spinner /> : <Icon name="search" size={15} />}
            {busy ? "Researching…" : "Research"}
          </button>
        </form>

        <div className="chips">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              className="chip"
              onClick={() => {
                setInput(s);
                void run(s);
              }}
            >
              {s}
            </button>
          ))}
          {recent.length > 0 && <span className="chips-divider">Recent</span>}
          {recent.map((s) => (
            <button
              key={s}
              type="button"
              className="chip chip-ghost"
              onClick={() => {
                setInput(s);
                void run(s);
              }}
            >
              {s}
            </button>
          ))}
        </div>
      </Panel>

      {error && (
        <Empty
          title="Keyword lookup failed"
          body={error}
          icon="info"
          action={
            <button className="btn btn-ghost" type="button" onClick={() => void run(input)}>
              Try again
            </button>
          }
        />
      )}

      {report && (
        <>
          <div className="grid grid-5">
            <div className="metric">
              <span className="metric-label">Search volume</span>
              <strong className="metric-value">{report.volume}</strong>
              <Bar value={report.volume} tone="accent" />
              <small>relative demand, 0–100</small>
            </div>
            <div className="metric">
              <span className="metric-label">Competition</span>
              <strong className="metric-value">{report.competition}</strong>
              <Bar value={report.competition} tone={report.competition > 70 ? "bad" : report.competition > 45 ? "ok" : "good"} />
              <small>how crowded the results are</small>
            </div>
            <div className="metric">
              <span className="metric-label">Opportunity</span>
              <strong className="metric-value">{report.opportunity}</strong>
              <Bar value={report.opportunity} tone={scoreTone(report.opportunity)} />
              <small>volume vs. competition</small>
            </div>
            <div className="metric">
              <span className="metric-label">Avg. views (top 25)</span>
              <strong className="metric-value">{compact(report.avgViews)}</strong>
              <small>what ranking videos actually get</small>
            </div>
            <div className="metric">
              <span className="metric-label">Results indexed</span>
              <strong className="metric-value">{compact(report.totalResults)}</strong>
              <small>videos matching "{report.keyword}"</small>
            </div>
          </div>

          {v && (
            <div className={`verdict verdict-${v.tone}`}>
              <ScoreRing score={report.opportunity} size={56} label="Opportunity" />
              <div>
                <strong>{report.keyword}</strong>
                <p>{v.text}</p>
              </div>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => sendToSeo(report.keyword)}>
                <Icon name="seo" size={14} /> Score my metadata
              </button>
            </div>
          )}

          <div className="grid grid-main">
            <Panel title="Related keywords" subtitle="Extracted from titles of the current top results" padded={false}>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Keyword</th>
                      <th className="num">Volume</th>
                      <th className="num">Competition</th>
                      <th className="num">Opportunity</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {report.related.map((r) => (
                      <tr key={r.term}>
                        <td>
                          <span className="term">{r.term}</span>
                        </td>
                        <td className="num">
                          <div className="num-bar">
                            <Bar value={r.volume} tone="accent" />
                            <span>{r.volume}</span>
                          </div>
                        </td>
                        <td className="num">
                          <div className="num-bar">
                            <Bar value={r.competition} tone={r.competition > 70 ? "bad" : r.competition > 45 ? "ok" : "good"} />
                            <span>{r.competition}</span>
                          </div>
                        </td>
                        <td className="num">
                          <Badge tone={scoreTone(r.opportunity)}>{r.opportunity}</Badge>
                        </td>
                        <td className="num">
                          <button className="btn btn-ghost btn-sm" type="button" onClick={() => sendToSeo(r.term)}>
                            Target
                          </button>
                        </td>
                      </tr>
                    ))}
                    {report.related.length === 0 && (
                      <tr>
                        <td colSpan={5}>
                          <span className="mini-meta">
                            Not enough title data to extract related keywords. Try a broader term.
                          </span>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Panel>

            <Panel title="Ranking now" subtitle="Top results for this keyword">
              <ul className="rank-list">
                {report.topVideos.slice(0, 6).map((video, i) => (
                  <li key={video.id}>
                    <span className="rank-index">{i + 1}</span>
                    <div>
                      <p className="mini-title">{video.title}</p>
                      <span className="mini-meta">
                        {video.channelTitle} · {compact(video.views)} views · {timeAgo(video.publishedAt)}
                      </span>
                    </div>
                    <Badge tone={scoreTone(video.score)}>{video.score}</Badge>
                  </li>
                ))}
              </ul>
              <p className="panel-footnote">
                Updated {new Date(report.updatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}
                {channel ? ` · benchmark channel ${channel.title}` : ""}.
              </p>
            </Panel>
          </div>
        </>
      )}

      <p className="disclaimer">
        Volume, competition and opportunity are PerfectIQ estimates derived from public search
        results and view counts — not YouTube's private search data.
      </p>
    </div>
  );
}
