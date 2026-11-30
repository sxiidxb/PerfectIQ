import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/icons";
import { Badge, CopyButton, Panel, ScoreRing } from "../components/ui";
import { analyzeMetadata } from "../../shared/score";
import { descriptionTemplate, tagSuggestions, titleVariants, deriveTopics } from "../lib/generators";
import { useStudio } from "../lib/studio";
import { pct } from "../lib/format";

const CHECK_ICON: Record<string, string> = { pass: "check", warn: "info", fail: "close" };

export default function SeoStudio() {
  const { videos, channel } = useStudio();
  const [keyword, setKeyword] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("perfectiq.seo.draft");
      if (!raw) return;
      const draft = JSON.parse(raw) as { keyword?: string; title?: string };
      if (draft.keyword) setKeyword(draft.keyword);
      if (draft.title) setTitle(draft.title);
      sessionStorage.removeItem("perfectiq.seo.draft");
    } catch {}
  }, []);

  const tagList = useMemo(
    () =>
      tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    [tags]
  );

  const report = useMemo(
    () => analyzeMetadata({ title, description, tags: tagList, keyword }),
    [title, description, tagList, keyword]
  );

  const fails = report.checks.filter((c) => c.status !== "pass");
  const topics = deriveTopics(videos);

  function loadLatest() {
    const v = videos[0];
    if (!v) return;
    setTitle(v.title);
    setDescription(v.description);
    setTags(v.tags.join(", "));
    setKeyword(deriveTopics([v])[0] ?? "");
  }

  function addTag(tag: string) {
    if (tagList.some((t) => t.toLowerCase() === tag.toLowerCase())) return;
    setTags(tagList.length ? `${tagList.join(", ")}, ${tag}` : tag);
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>SEO studio</h1>
          <p>Score a title, description and tags the way PerfectIQ ranks every upload.</p>
        </div>
        <button className="btn btn-ghost btn-sm" type="button" onClick={loadLatest} disabled={!videos.length}>
          <Icon name="video" size={14} /> Load my latest video
        </button>
      </div>

      <div className="seo-layout">
        <div className="stack">
          <Panel title="Metadata" subtitle="Paste a draft or improve something already published">
            <div className="field-stack">
              <label className="field-label" htmlFor="kw">
                Target keyword
              </label>
              <input
                id="kw"
                className="input"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="e.g. youtube thumbnail design"
              />
            </div>

            <div className="field-stack">
              <div className="field-head">
                <label className="field-label" htmlFor="title">
                  Title
                </label>
                <span className={title.length > 70 ? "char-count over" : "char-count"}>
                  {title.length} / 70
                </span>
              </div>
              <input
                id="title"
                className="input input-lg"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Your video title"
              />
            </div>

            <div className="field-stack">
              <div className="field-head">
                <label className="field-label" htmlFor="desc">
                  Description
                </label>
                <span className="char-count">{description.length} chars</span>
              </div>
              <textarea
                id="desc"
                className="textarea"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={9}
                placeholder="Your description, including the first two lines viewers see…"
              />
            </div>

            <div className="field-stack">
              <div className="field-head">
                <label className="field-label" htmlFor="tags">
                  Tags
                </label>
                <span className="char-count">{tagList.length} tags · {tags.length} chars</span>
              </div>
              <input
                id="tags"
                className="input"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="comma, separated, tags"
              />
            </div>
          </Panel>

          <Panel title="Suggested titles" subtitle="Click one to use it">
            <div className="gen-list">
              {titleVariants(keyword).slice(0, 6).map((t) => (
                <button key={t} type="button" className="gen-item" onClick={() => setTitle(t)}>
                  <span>{t}</span>
                  <Icon name="plus" size={14} />
                </button>
              ))}
            </div>
          </Panel>

          <div className="grid grid-2">
            <Panel title="Suggested tags" subtitle="Click to add">
              <div className="chips">
                {tagSuggestions(keyword).map((t) => (
                  <button key={t} type="button" className="chip chip-ghost" onClick={() => addTag(t)}>
                    {t}
                  </button>
                ))}
              </div>
            </Panel>
            <Panel title="Description skeleton" subtitle="Structure that ranks and converts">
              <p className="mini-meta">
                Hook in the first 100 characters, chapters, one link, one call to action, then 2–3
                hashtags.
              </p>
              <div className="panel-actions">
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  onClick={() => setDescription(descriptionTemplate(keyword))}
                >
                  <Icon name="spark" size={14} /> Use template
                </button>
                <CopyButton text={descriptionTemplate(keyword)} label="Copy template" />
              </div>
              {topics.length > 0 && (
                <div className="chips" style={{ marginTop: 12 }}>
                  {topics.slice(0, 5).map((t) => (
                    <button key={t} type="button" className="chip chip-ghost" onClick={() => setKeyword(t)}>
                      {t}
                    </button>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </div>

        <div className="stack">
          <Panel className="score-panel">
            <div className="score-hero">
              <ScoreRing score={report.score} size={132} label={report.grade} />
              <div>
                <h2>Score {report.score}/100</h2>
                <p>
                  {report.score >= 80
                    ? "Publish-ready. This metadata covers the signals that matter."
                    : report.score >= 60
                    ? "Close. Fix the flagged items below before you publish."
                    : "Needs work — start with the title and the first 100 characters."}
                </p>
                <div className="score-facts">
                  <span>{report.wordCount} words</span>
                  <span>{pct(report.keywordDensity)} keyword density</span>
                  <span>{tagList.length} tags</span>
                </div>
              </div>
            </div>
          </Panel>

          <Panel title="Fix list" subtitle={`${fails.length} item${fails.length === 1 ? "" : "s"} to improve`}>
            {fails.length === 0 ? (
              <div className="all-clear">
                <Icon name="check" size={16} />
                Everything checks out. Ship it.
              </div>
            ) : (
              <ul className="fix-list">
                {fails.map((c) => (
                  <li key={c.id}>
                    <span className={`check-status ${c.status}`}>
                      <Icon name={CHECK_ICON[c.status]!} size={12} />
                    </span>
                    <div>
                      <strong>{c.label}</strong>
                      <p>{c.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="All checks" subtitle="Full breakdown by section" padded={false}>
            <div className="check-table">
              {(["title", "description", "tags", "keywords"] as const).map((group) => (
                <div key={group}>
                  <p className="check-group">{group}</p>
                  {report.checks
                    .filter((c) => c.group === group)
                    .map((c) => (
                      <div className="check-row" key={c.id}>
                        <span className={`check-status ${c.status}`}>
                          <Icon name={CHECK_ICON[c.status]!} size={12} />
                        </span>
                        <span className="check-label">{c.label}</span>
                        <Badge tone={c.status === "pass" ? "good" : c.status === "warn" ? "ok" : "bad"}>
                          {c.status}
                        </Badge>
                      </div>
                    ))}
                </div>
              ))}
            </div>
          </Panel>

          {channel && (
            <p className="disclaimer">
              Scoring is deterministic and applies the same rules PerfectIQ uses for
              {` ${channel.title}`}'s videos.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
