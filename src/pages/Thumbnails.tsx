import { useMemo, useState } from "react";
import { Icon } from "../components/icons";
import { Badge, Empty, Hint, Panel, Spinner } from "../components/ui";
import { api, isExtension } from "../lib/api";
import { useStudio } from "../lib/studio";

interface Shot {
  image: string;
  model: string;
  prompt: string;
  at: number;
}

const PRESETS = [
  {
    id: "bold",
    label: "Bold / MrBeast",
    note: "High contrast, huge text, shocked face",
    prompt:
      "ultra high contrast saturated colours, a surprised face with wide eyes filling one third of the frame, thick white outline text with a drop shadow, bright yellow accent shapes, strong rim lighting, everything readable at 160px wide",
  },
  {
    id: "clean",
    label: "Clean studio",
    note: "Flat background, product focus",
    prompt:
      "clean minimal studio background with a soft gradient, one hero object sharply lit, neat large sans-serif text, generous negative space, premium tech branding feel",
  },
  {
    id: "tutorial",
    label: "Tutorial",
    note: "Screen or hands plus arrow",
    prompt:
      "a clear tutorial scene with hands working on the subject, a bold red arrow pointing at the key detail, step number badge in the corner, bright even lighting, large legible label",
  },
  {
    id: "gaming",
    label: "Gaming",
    note: "Neon, action, dramatic",
    prompt:
      "neon purple and cyan lighting, dramatic action pose, glowing particles, aggressive italic block text, dark vignette, esports energy",
  },
  {
    id: "podcast",
    label: "Podcast",
    note: "Two people, warm light",
    prompt:
      "two people in conversation at a microphone, warm cinematic side lighting, soft bokeh background, bold name label at the bottom, calm premium interview look",
  },
  {
    id: "documentary",
    label: "Documentary",
    note: "Cinematic, moody",
    prompt:
      "cinematic documentary still, moody teal and orange grade, shallow depth of field, weathered texture, restrained serif title, serious tone",
  },
];

export default function Thumbnails() {
  const { videos, channel } = useStudio();
  const top = videos[0];

  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [preset, setPreset] = useState(PRESETS[0]!.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);

  const activePreset = PRESETS.find((p) => p.id === preset) ?? PRESETS[0]!;

  const prompt = useMemo(() => {
    const title = text.trim() || (top?.title ?? subject.trim());
    const body = subject.trim() || top?.title || "a creator explaining the topic of the video";
    return [
      "Create a YouTube thumbnail.",
      `Subject: ${body}.`,
      title ? `Large text on the image: "${title}". Spelling must be exact.` : "",
      `Look: ${activePreset.prompt}.`,
      "Single clear focal point, no watermark, no UI chrome, no extra words, safe margins so nothing important is cropped at the edges.",
    ]
      .filter(Boolean)
      .join(" ");
  }, [subject, text, activePreset, top?.title]);

  async function generate() {
    if (busy) return;
    if (!prompt.trim()) {
      setError("Describe the video first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.thumbnail({ prompt });
      setShots((prev) => [{ image: result.image, model: result.model, prompt, at: Date.now() }, ...prev].slice(0, 8));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Thumbnail generation failed.");
    } finally {
      setBusy(false);
    }
  }

  function download(shot: Shot, index: number) {
    const a = document.createElement("a");
    a.href = shot.image;
    a.download = `perfectiq-thumbnail-${shots.length - index}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>AI Thumbnails</h1>
          <p>
            Generate 1280×720 thumbnails with the free keyless engine. Describe the video, pick a
            look, and download the result.
          </p>
        </div>
        <div className="head-stats">
          <div>
            <span>Engine</span>
            <strong>Free · keyless</strong>
          </div>
          <div>
            <span>Format</span>
            <strong>1280×720</strong>
          </div>
        </div>
      </div>

      <div className="grid grid-main">
        <Panel title="Prompt" subtitle="What the thumbnail should show">
          <div className="thumb-form">
            <label className="tf-field">
              <span className="tf-label">Subject / scene</span>
              <textarea
                rows={3}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={
                  top
                    ? `e.g. creator holding a camera, ${channel?.title ?? "channel"} set, bright desk`
                    : "e.g. hands rebuilding a laptop on a wooden desk"
                }
              />
            </label>

            <label className="tf-field">
              <span className="tf-label">Text on the image</span>
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={60}
                placeholder={top?.title.slice(0, 40) ?? "3 WORDS MAX"}
              />
              <span className="tf-help">
                Short beats clever — {text.trim().split(/\s+/).filter(Boolean).length}/5 words
              </span>
            </label>

            <div className="tf-field">
              <span className="tf-label">Style</span>
              <div className="thumb-presets">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`thumb-preset ${preset === p.id ? "active" : ""}`}
                    onClick={() => setPreset(p.id)}
                  >
                    <strong>{p.label}</strong>
                    <small>{p.note}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="tf-field">
              <span className="tf-label">Engine</span>
              <div className="engine-row">
                <div className="engine active">
                  <strong>Free engine</strong>
                  <small>No key, no card, 1280×720. Requests are paced to protect the free service.</small>
                </div>
              </div>
            </div>

            <div className="thumb-prompt-preview">
              <div className="thumb-prompt-head">
                <span>Final prompt sent to the free engine</span>
                <Badge tone="muted">{prompt.length} chars</Badge>
              </div>
              <p>{prompt}</p>
            </div>

            {error && (
              <div className="thumb-error">
                <Icon name="info" size={14} />
                <span>{error}</span>
              </div>
            )}

            <button type="button" className="btn btn-primary btn-lg" onClick={() => void generate()} disabled={busy}>
              {busy ? <Spinner size={15} /> : <Icon name="spark" size={16} />}
              {busy ? "Rendering with the free engine…" : "Generate thumbnail"}
            </button>

            <Hint>
              Thumbnails use a keyless public engine with no card and no credits. Requests are paced
              to keep the service available. AI Coach and suggestions work without a key; an optional
              free Google AI Studio key can improve the writing.
            </Hint>

            {isExtension && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => chrome.runtime.openOptionsPage()}
              >
                <Icon name="seo" size={13} /> Open settings
              </button>
            )}
            <p className="hint-free">Free and unlimited — no upgrade, no credits, no paywall.</p>
          </div>
        </Panel>

        <Panel
          title="Preview"
          subtitle={shots[0] ? "Latest generation" : "Nothing generated yet"}
          action={
            shots[0] ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => download(shots[0]!, 0)}>
                <Icon name="download" size={14} /> Download
              </button>
            ) : undefined
          }
        >
          {shots[0] ? (
            <div className="thumb-result">
              <img src={shots[0].image} alt="Generated thumbnail" />
              <div className="thumb-result-meta">
                <Badge tone="accent">{shots[0]!.model}</Badge>
                <span>{new Date(shots[0].at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
              </div>
              <p className="thumb-result-prompt">{shots[0].prompt}</p>
            </div>
          ) : (
            <div className="thumb-placeholder">
              {busy ? <Spinner size={22} /> : <Icon name="image" size={26} />}
              <p>{busy ? "The free engine is rendering your thumbnail…" : "Your generated thumbnail appears here at 16:9."}</p>
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title="This session"
        subtitle="Generations are kept in memory only — download the ones you want"
        action={shots.length ? <Badge tone="muted">{shots.length}</Badge> : undefined}
      >
        {shots.length === 0 ? (
          <Empty
            title="No thumbnails yet"
            body="Fill in the prompt on the left and hit Generate. Download any result you want to keep."
            icon="image"
          />
        ) : (
          <div className="thumb-gallery">
            {shots.map((shot, i) => (
              <figure className="thumb-shot" key={`${shot.at}-${i}`}>
                <img src={shot.image} alt={`Thumbnail ${shots.length - i}`} />
                <figcaption>
                  <span>{shot.model}</span>
                  <div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => download(shot, i)}>
                      <Icon name="download" size={13} /> Save
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setSubject("");
                        setText("");
                        setPreset(PRESETS[0]!.id);
                        setShots((prev) => prev.filter((s) => s !== shot));
                      }}
                    >
                      <Icon name="close" size={13} />
                    </button>
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
