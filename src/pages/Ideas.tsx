import { useMemo, useState } from "react";
import { Icon } from "../components/icons";
import { Badge, Bar, CopyButton, Empty, Panel } from "../components/ui";
import { bestTimeToPost, deriveTopics, generateIdeas } from "../lib/generators";
import { useStudio } from "../lib/studio";

export default function Ideas() {
  const { videos, channel } = useStudio();
  const [seed, setSeed] = useState(1);
  const [format, setFormat] = useState<"all" | "Long-form" | "Short">("all");
  const [topic, setTopic] = useState<string | null>(null);

  const topics = useMemo(() => deriveTopics(videos), [videos]);
  const ideas = useMemo(() => generateIdeas(videos, seed), [videos, seed]);
  const filtered = ideas.filter(
    (i) => (format === "all" || i.format === format) && (!topic || i.keyword === topic)
  );
  const best = bestTimeToPost(videos);

  function openInSeo(keyword: string, title: string) {
    try {
      sessionStorage.setItem("perfectiq.seo.draft", JSON.stringify({ keyword, title }));
    } catch {}
    window.location.hash = "#/seo";
  }

  if (!videos.length) {
    return (
      <Empty
        title="No channel loaded"
        body="Search a channel first — ideas are built from the topics that already work for you."
        icon="ideas"
      />
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Idea engine</h1>
          <p>
            Titles, angles and hooks built from {channel?.title ?? "your channel"}'s best performing
            topics.
          </p>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => setSeed((s) => s + 1)}>
          <Icon name="spark" size={15} /> Generate new ideas
        </button>
      </div>

      <Panel title="Focus topics" subtitle="Your highest-view tags">
        <div className="chips">
          <button type="button" className={`chip ${!topic ? "chip-active" : ""}`} onClick={() => setTopic(null)}>
            All topics
          </button>
          {topics.slice(0, 8).map((t) => (
            <button
              key={t}
              type="button"
              className={`chip ${topic === t ? "chip-active" : ""}`}
              onClick={() => setTopic(topic === t ? null : t)}
            >
              {t}
            </button>
          ))}
        </div>
      </Panel>

      <div className="grid grid-3">
        {filtered.map((idea, i) => (
          <article className="idea-card" key={`${idea.title}-${i}`}>
            <div className="idea-head">
              <Badge tone={idea.format === "Short" ? "violet" : "accent"}>{idea.format}</Badge>
              <span className="idea-score">
                difficulty {idea.difficulty}
                <Bar value={idea.difficulty} tone={idea.difficulty > 65 ? "bad" : idea.difficulty > 40 ? "ok" : "good"} />
              </span>
            </div>
            <h3>{idea.title}</h3>
            <p className="idea-hook">"{idea.hook}"</p>
            <div className="idea-tags">
              <span>{idea.angle}</span>
              <span>{idea.keyword}</span>
            </div>
            <div className="idea-foot">
              <CopyButton text={`${idea.title}\n\n${idea.hook}`} label="Copy" />
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                onClick={() => openInSeo(idea.keyword, idea.title)}
              >
                <Icon name="seo" size={14} /> Score
              </button>
            </div>
          </article>
        ))}
      </div>

      {filtered.length === 0 && (
        <Empty
          title="No ideas for that filter"
          body="Pick another topic or switch the format."
          icon="ideas"
          action={
            <button className="btn btn-ghost" type="button" onClick={() => { setTopic(null); setFormat("all"); }}>
              Reset filters
            </button>
          }
        />
      )}

      <div className="grid grid-2">
        <Panel title="Publish window" subtitle="When your best work tends to land">
          <div className="publish-window">
            <div className="publish-day">
              <strong>{best.day}</strong>
              <span>
                {best.hour % 12 === 0 ? 12 : best.hour % 12}:00 {best.hour >= 12 ? "PM" : "AM"}
              </span>
            </div>
            <p>
              Based on the publish times of your highest scoring uploads. Test one schedule for four
              weeks before changing it.
            </p>
          </div>
        </Panel>

        <Panel title="Idea checklist" subtitle="Before you commit a day of editing">
          <ul className="insight-list">
            <li>
              <Icon name="target" size={15} />
              <span>Can you say the promise in one sentence? If not, the idea is too broad.</span>
            </li>
            <li>
              <Icon name="bolt" size={15} />
              <span>Is the title a search term, a curiosity gap, or both? Pick both when you can.</span>
            </li>
            <li>
              <Icon name="eye" size={15} />
              <span>Does the thumbnail work without the title? It has to do half the job.</span>
            </li>
          </ul>
        </Panel>
      </div>

      <p className="disclaimer">
        Ideas are generated locally from your channel's tags and titles. Nothing is uploaded
        anywhere.
      </p>
    </div>
  );
}
