import { useMemo, useState } from "react";
import { Icon } from "../components/icons";
import { Badge, CopyButton, Empty, Hint, Panel, ScoreRing } from "../components/ui";
import { compact, pct } from "../lib/format";
import { useStudio } from "../lib/studio";
import { creatorFit } from "../../shared/fit";
import type { FitFactor } from "../../shared/fit";

const SAMPLE_IDEAS = [
  "I rebuilt my studio for $200",
  "How I edit a video in 30 minutes",
  "7 thumbnail mistakes killing your CTR",
];

function confidenceBadge(confidence: FitFactor["confidence"]) {
  if (confidence === "measured") return <Badge tone="good">Measured</Badge>;
  if (confidence === "estimated") return <Badge tone="ok">Estimated</Badge>;
  return <Badge tone="muted">Not enough data</Badge>;
}

export default function Fit() {
  const { channel, videos, myChannel, loading } = useStudio();
  const [title, setTitle] = useState("");
  const [hook, setHook] = useState("");
  const [isShort, setIsShort] = useState(false);

  const fit = useMemo(
    () =>
      creatorFit(
        { title, hook, isShort },
        videos,
        myChannel || channel?.title || "your channel"
      ),
    [title, hook, isShort, videos, myChannel, channel?.title]
  );

  const ready = title.trim().length >= 6;
  const score = ready ? fit.score : null;

  function openInSeo() {
    try {
      sessionStorage.setItem(
        "perfectiq.seo.draft",
        JSON.stringify({ keyword: title.trim(), title: title.trim() })
      );
    } catch {}
    window.location.hash = "#/seo";
  }

  function openThumbnails() {
    window.location.hash = "#/thumbnails";
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Creator Fit</h1>
          <p>
            How well a video idea fits <strong>your</strong> channel — scored from your own uploads,
            with the evidence behind every point.
          </p>
        </div>
        <div className="head-stats">
          <div>
            <span>My channel</span>
            <strong>{channel?.title ?? (myChannel || "not loaded")}</strong>
          </div>
          <div>
            <span>Sample</span>
            <strong>{videos.length} uploads</strong>
          </div>
        </div>
      </div>

      <div className="grid grid-main">
        <Panel
          title="The idea"
          subtitle="A working title is enough — add a hook if you have one"
        >
          <div className="fit-form">
            <label className="tf-field">
              <span className="tf-label">Working title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. I rebuilt my studio for $200"
                maxLength={100}
              />
            </label>

            <label className="tf-field">
              <span className="tf-label">Hook or angle (optional)</span>
              <textarea
                rows={2}
                value={hook}
                onChange={(e) => setHook(e.target.value)}
                placeholder="The promise of the first 30 seconds"
                maxLength={220}
              />
            </label>

            <div className="fit-row">
              <div className="segmented">
                <button
                  type="button"
                  className={!isShort ? "active" : ""}
                  onClick={() => setIsShort(false)}
                >
                  Long-form
                </button>
                <button
                  type="button"
                  className={isShort ? "active" : ""}
                  onClick={() => setIsShort(true)}
                >
                  Short
                </button>
              </div>
              <span className="fit-count">{title.trim().length}/100 characters</span>
            </div>

            <div className="fit-examples">
              <span>Try:</span>
              {SAMPLE_IDEAS.map((idea) => (
                <button key={idea} type="button" className="chip" onClick={() => setTitle(idea)}>
                  {idea}
                </button>
              ))}
            </div>
          </div>
        </Panel>

        <Panel title="Fit score" subtitle="Correlation with your past uploads, not a forecast">
          {loading && videos.length === 0 ? (
            <div className="fit-placeholder">Reading your channel…</div>
          ) : !ready ? (
            <div className="fit-placeholder">
              <Icon name="target" size={22} />
              <p>Type a working title to see how it fits your channel.</p>
            </div>
          ) : fit.insufficient ? (
            <Empty
              icon="info"
              title="Not enough data yet"
              body={fit.summary}
              action={
                <button className="btn btn-ghost btn-sm" type="button" onClick={openInSeo}>
                  Open SEO studio instead
                </button>
              }
            />
          ) : (
            <div className="fit-hero">
              <div className="fit-score-block">
                <ScoreRing score={score ?? 0} size={124} label={fit.label} />
                <p className="fit-reason">
                  <strong>
                    {fit.factors[0].label} {fit.factors[0].score}/100
                  </strong>{" "}
                  — {fit.factors[0].evidence}
                </p>
                <p className="fit-reason-meta">
                  {fit.factors.filter((f) => f.confidence === "measured").length} measured factors ·{" "}
                  {fit.sample} uploads · correlation, not a forecast
                </p>
              </div>
              <div className="fit-hero-text">
                <p className="fit-summary">{fit.summary}</p>
                <div className="fit-expected">
                  <span>Typical views for this kind of upload</span>
                  <strong>
                    {compact(fit.expected.low)} – {compact(fit.expected.high)}
                  </strong>
                  <em>{fit.expected.basis} · estimate</em>
                </div>
              </div>
            </div>
          )}
        </Panel>
      </div>

      {ready && !fit.insufficient && (
        <Panel
          title="Why this score"
          subtitle={`Built from ${fit.sample} uploads on ${channel?.title ?? "your channel"}`}
          action={<Badge tone="muted">{fit.factors.length} factors</Badge>}
        >
          <div className="fit-factors">
            {fit.factors.map((factor) => (
              <article className="fit-factor" key={factor.id}>
                <div className="fit-factor-head">
                  <span className="fit-factor-name">{factor.label}</span>
                  {confidenceBadge(factor.confidence)}
                  <span className="fit-factor-score">{factor.score}/100</span>
                </div>
                <div className="fit-factor-bar">
                  <i
                    className={`tone-${factor.score >= 70 ? "good" : factor.score >= 45 ? "ok" : "bad"}`}
                    style={{ width: `${Math.max(3, factor.score)}%` }}
                  />
                </div>
                <p className="fit-evidence">{factor.evidence}</p>
                <p className="fit-why">
                  <Icon name="info" size={12} /> {factor.why}
                </p>
                <span className="fit-weight">weight {pct(factor.weight * 100, 0)}</span>
              </article>
            ))}
          </div>
        </Panel>
      )}

      {ready && !fit.insufficient && (
        <div className="grid grid-2">
          <Panel title="Next step" subtitle={fit.nextStep}>
            <div className="fit-actions">
              <button className="btn btn-primary" type="button" onClick={openInSeo}>
                <Icon name="seo" size={15} /> Score title &amp; description
              </button>
              <button className="btn btn-ghost" type="button" onClick={openThumbnails}>
                <Icon name="image" size={15} /> Make a thumbnail
              </button>
              <CopyButton
                label="Copy brief"
                text={[
                  title.trim(),
                  hook.trim() ? `Hook: ${hook.trim()}` : "",
                  `Creator Fit: ${fit.score}/100 (${fit.label})`,
                  `Estimated typical views: ${fit.expected.low}–${fit.expected.high}`,
                  "",
                  ...fit.factors.map(
                    (f) => `${f.label} — ${f.score}/100 (${f.confidence})\n${f.evidence}`
                  ),
                ]
                  .filter(Boolean)
                  .join("\n")}
              />
            </div>
          </Panel>

          <Panel title="How to read this" subtitle="Limits of the score, stated plainly">
            <ul className="fit-notes">
              <li>
                <Badge tone="good">Measured</Badge> counted directly in your uploads — topic words,
                format, title lengths, patterns.
              </li>
              <li>
                <Badge tone="ok">Estimated</Badge> a range inferred from similar uploads, never a
                guarantee of views.
              </li>
              <li>
                <Badge tone="muted">Not enough data</Badge> the sample is too small, so the factor is
                left out of the score instead of being guessed.
              </li>
            </ul>
            <Hint>
              Public YouTube data only, scored on your machine. Patterns describe correlation: a
              title shape can fit your channel and still underperform, so change one thing at a time.
            </Hint>
          </Panel>
        </div>
      )}

      {videos.length === 0 && !loading && (
        <Empty
          icon="users"
          title="No channel loaded"
          body="Search your channel in the top bar and set it as My channel in settings so Creator Fit has something to measure."
        />
      )}
    </div>
  );
}
