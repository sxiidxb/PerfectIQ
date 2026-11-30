import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/icons";
import { Badge, CopyButton, Empty, Panel, Spinner, Stat } from "../components/ui";
import { api } from "../lib/api";
import { compact, pct } from "../lib/format";
import { useStudio } from "../lib/studio";
import { buildDna, scoreTitle, titlesFromFormula } from "../../shared/dna";
import type { DnaReport } from "../../shared/dna";
import type { Channel, Video } from "../../shared/types";

const TARGET_KEY = "perfectiq.target";

export default function Dna() {
  const { myChannel, channel, videos } = useStudio();
  const [target, setTarget] = useState(() => {
    try {
      return localStorage.getItem(TARGET_KEY) || "YouTubeCreators";
    } catch {
      return "YouTubeCreators";
    }
  });
  const [input, setInput] = useState(target);
  const [targetChannel, setTargetChannel] = useState<Channel | null>(null);
  const [targetVideos, setTargetVideos] = useState<Video[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const started = useRef(false);

  const report = useMemo<DnaReport | null>(
    () => (targetChannel ? buildDna(targetChannel.title, targetVideos) : null),
    [targetChannel, targetVideos]
  );
  const mine = useMemo(
    () => (videos.length ? buildDna(channel?.title ?? "Your channel", videos) : null),
    [videos, channel?.title]
  );

  async function analyze(query: string) {
    const q = query.trim();
    if (!q) return;
    setBusy(true);
    setError(null);
    try {
      const ch = await api.channel(q);
      const list = await api.videos(ch.id);
      setTargetChannel(ch);
      setTargetVideos(list.videos);
      setTarget(q);
      try {
        localStorage.setItem(TARGET_KEY, q);
      } catch {}
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not analyze that channel.");
      setTargetChannel(null);
      setTargetVideos([]);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void analyze(target);
  }, []);

  const scored = report && draft.trim() ? scoreTitle(draft.trim(), report) : null;
  const variants = report ? titlesFromFormula(draft.trim() || videos[0]?.title || "your next video", report) : [];
  const mineById = new Map((mine?.traits ?? []).map((t) => [t.id, t]));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Title DNA</h1>
          <p>
            Reads a competitor's own uploads, finds the title shapes that beat their median views, then
            scores and rewrites your drafts in that formula.
          </p>
        </div>
        <div className="head-stats">
          <div>
            <span>Your channel</span>
            <strong>{myChannel || channel?.handle || "not set"}</strong>
          </div>
          <div>
            <span>Target</span>
            <strong>{targetChannel?.title ?? "—"}</strong>
          </div>
        </div>
      </div>

      <Panel
        title="Target channel"
        subtitle="Any @handle, channel URL or ID — ideally the channel you compete with"
      >
        <form
          className="dna-form"
          onSubmit={(e) => {
            e.preventDefault();
            void analyze(input);
          }}
        >
          <label className="field field-lg">
            <Icon name="competitors" size={16} />
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="@competitor"
              aria-label="Target channel"
            />
          </label>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? <Spinner size={14} /> : <Icon name="dna" size={15} />}
            {busy ? "Reading titles…" : "Extract DNA"}
          </button>
        </form>
        {error && <p className="dna-error">{error}</p>}
      </Panel>

      {!report ? (
        <Empty
          icon="dna"
          title="Pick a target channel"
          body="PerfectIQ reads that channel's public uploads and works out which title structures earn more than its own median. No key, no credits."
        />
      ) : (
        <>
          <div className="grid grid-4">
            <Stat label="Videos analysed" value={report.sample} sub={`${compact(report.medianViews)} median views`} icon="video" />
            <Stat
              label="Winning patterns"
              value={report.formula.length}
              sub={report.formula[0] ? report.formula[0].label : "none strong enough"}
              icon="target"
            />
            <Stat
              label="Sweet-spot length"
              value={`${report.length.min}–${report.length.max}`}
              sub={`top videos average ${report.length.avg} chars`}
              icon="tag"
            />
            <Stat
              label="Your channel sample"
              value={mine?.sample ?? 0}
              sub={mine ? `${compact(mine.medianViews)} median views` : "search a channel first"}
              icon="users"
            />
          </div>

          <div className="grid grid-2">
            <Panel title={`${report.channel}'s formula`} subtitle="Patterns ranked by lift over their own median">
              <div className="dna-chips">
                {report.formula.length ? (
                  report.formula.map((t) => (
                    <span className="dna-chip" key={t.id}>
                      <strong>{t.label}</strong>
                      <em>{t.lift.toFixed(2)}×</em>
                    </span>
                  ))
                ) : (
                  <p className="dna-muted">No pattern cleared 1.05× on this sample — their titles are varied.</p>
                )}
              </div>
              <p className="dna-muted">
                Built from {report.sample} uploads. A pattern only appears here if at least three videos use it.
              </p>
            </Panel>

            <Panel title="Transfer check" subtitle="Same patterns, measured on your channel">
              <table className="table dna-table">
                <thead>
                  <tr>
                    <th>Pattern</th>
                    <th className="num">Them</th>
                    <th className="num">You</th>
                    <th className="num">Gap</th>
                  </tr>
                </thead>
                <tbody>
                  {report.traits.slice(0, 7).map((t) => {
                    const yours = mineById.get(t.id);
                    const gap = t.lift - (yours?.lift ?? 1);
                    return (
                      <tr key={t.id}>
                        <td>{t.label}</td>
                        <td className="num">{t.lift.toFixed(2)}×</td>
                        <td className="num">{yours ? `${yours.lift.toFixed(2)}×` : "—"}</td>
                        <td className="num">
                          <Badge tone={gap > 0.15 ? "bad" : gap < -0.15 ? "good" : "muted"}>
                            {gap > 0 ? "+" : ""}
                            {gap.toFixed(2)}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="dna-muted">
                Positive gap means they get more out of that pattern than you do — the cheapest thing to copy.
              </p>
            </Panel>
          </div>

          <Panel
            title="Your draft against their DNA"
            subtitle="Type a title — or leave it empty to use your own upload"
            action={
              scored ? (
                <Badge tone={scored.score >= 70 ? "good" : scored.score >= 45 ? "ok" : "bad"}>
                  {scored.score}/100 match
                </Badge>
              ) : undefined
            }
          >
            <div className="dna-score">
              <label className="field field-lg">
                <Icon name="seo" size={16} />
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={videos[0]?.title ?? "Your working title"}
                  aria-label="Draft title"
                />
              </label>
              <div className="dna-bar">
                <i style={{ width: `${scored?.score ?? 0}%` }} />
              </div>
            </div>

            {scored && (
              <div className="dna-match">
                <div>
                  <span className="dna-label">Matches</span>
                  <div className="dna-chips">
                    {scored.matched.length ? (
                      scored.matched.map((t) => (
                        <span className="dna-chip good" key={t.id}>
                          {t.label}
                        </span>
                      ))
                    ) : (
                      <span className="dna-muted">nothing yet</span>
                    )}
                  </div>
                </div>
                <div>
                  <span className="dna-label">Missing</span>
                  <div className="dna-chips">
                    {scored.missed.length ? (
                      scored.missed.map((t) => (
                        <span className="dna-chip bad" key={t.id}>
                          {t.label}
                        </span>
                      ))
                    ) : (
                      <span className="dna-muted">none — it fits their formula</span>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="dna-variants">
              {variants.map((title, i) => (
                <div className="dna-variant" key={`${title}-${i}`}>
                  <span className="dna-variant-text">{title}</span>
                  <span className="dna-variant-meta">
                    {title.length} chars
                    <CopyButton text={title} label="Copy" />
                  </span>
                </div>
              ))}
            </div>
            <p className="dna-muted">
              Rewrites use only the patterns that beat {report.channel}'s median by more than 5%. Patterns
              describe correlation, not proof — test one change at a time.
            </p>
          </Panel>
        </>
      )}
    </div>
  );
}
