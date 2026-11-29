import type { Video } from "../../shared/types";

const POWER_WORDS = ["Proven", "Simple", "Brutally Honest", "Underrated", "Fastest"];

export function titleVariants(keyword: string): string[] {
  const k = keyword.trim() || "your topic";
  const year = new Date().getFullYear();
  return [
    `${k}: The ${year} Guide Nobody Gave You`,
    `I Tried ${k} for 30 Days — Here's the Data`,
    `7 ${k} Mistakes That Keep Small Channels Small`,
    `Why ${k} Stopped Working (And What To Do)`,
    `${k} Explained in 8 Minutes`,
    `The ${POWER_WORDS[0]} ${k} System I Use Every Week`,
    `Stop Copying Big Creators On ${k}`,
    `${k} vs Luck: What Actually Grew My Channel`,
  ];
}

export function tagSuggestions(keyword: string): string[] {
  const k = (keyword.trim() || "youtube growth").toLowerCase();
  return [
    k,
    `${k} tutorial`,
    `${k} tips`,
    `how to ${k}`,
    `${k} for beginners`,
    `${k} strategy`,
    `${k} ${new Date().getFullYear()}`,
    `${k} mistakes`,
    "youtube growth",
    "creator tips",
    "youtube seo",
    "channel growth",
    "content strategy",
    "video marketing",
  ].slice(0, 15);
}

export function descriptionTemplate(keyword: string): string {
  const k = keyword.trim() || "this topic";
  return `In this video I break down ${k} — what actually works, what wastes your time, and how to measure the result.

I go through the exact steps I use, the numbers behind them, and the mistakes that cost me months early on.

Chapters
00:00 Why ${k} matters
01:10 The setup
03:40 The workflow
07:20 Results and numbers
09:05 What I'd do differently

Tools I use: https://example.com/tools
Watch next: https://youtube.com/playlist

Subscribe for a new breakdown every week.

#${k.replace(/\s+/g, "").toLowerCase()} #youtubegrowth #creators`;
}

export interface Idea {
  title: string;
  format: "Long-form" | "Short";
  angle: string;
  hook: string;
  keyword: string;
  difficulty: number;
}

const ANGLES = [
  "Beginner walkthrough",
  "Contrarian take",
  "Data / experiment",
  "Mistake teardown",
  "Tool comparison",
  "Case study",
  "Checklist",
  "Myth busting",
];

const HOOKS = [
  "Most creators get this backwards — here's the order that works.",
  "I spent 30 days testing this so you don't have to.",
  "This one change lifted my click-through rate in a week.",
  "If your views are flat, it's probably not the algorithm.",
  "Nobody talks about this part, and it's the part that matters.",
  "The first 15 seconds decide everything — here's how to win them.",
];

export function deriveTopics(videos: Video[]): string[] {
  const counts = new Map<string, number>();
  for (const v of videos) {
    for (const tag of v.tags) {
      const t = tag.trim().toLowerCase();
      if (t.length < 4) continue;
      counts.set(t, (counts.get(t) ?? 0) + v.views);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([t]) => t);
}

export function generateIdeas(videos: Video[], seed = 0): Idea[] {
  const topics = deriveTopics(videos);
  const pool = topics.length ? topics : ["youtube growth", "shorts strategy", "thumbnails", "retention"];
  const ideas: Idea[] = [];

  for (let i = 0; i < 6; i++) {
    const topic = pool[(i * 3 + seed) % pool.length]!;
    const angle = ANGLES[(i * 5 + seed * 2) % ANGLES.length]!;
    const hook = HOOKS[(i * 4 + seed) % HOOKS.length]!;
    const format: Idea["format"] = i % 3 === 2 ? "Short" : "Long-form";
    const title = format === "Short"
      ? `${topic}: the 20-second version`
      : titleVariants(topic)[(i + seed) % 8]!;
    ideas.push({
      title,
      format,
      angle,
      hook,
      keyword: topic,
      difficulty: 25 + ((i * 13 + seed * 7) % 60),
    });
  }
  return ideas;
}

export function bestTimeToPost(videos: Video[]): { day: string; hour: number; label: string } {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const scores = new Array(7).fill(0);
  const counts = new Array(7).fill(0);
  const hours = new Array(24).fill(0);
  for (const v of videos) {
    const d = new Date(v.publishedAt);
    const day = d.getDay();
    scores[day] += v.score;
    counts[day] += 1;
    hours[d.getHours()] += 1;
  }
  let bestDay = 0;
  let bestAvg = -1;
  for (let i = 0; i < 7; i++) {
    const avg = counts[i] ? scores[i] / counts[i] : -1;
    if (avg > bestAvg) {
      bestAvg = avg;
      bestDay = i;
    }
  }
  let bestHour = 15;
  let bestCount = -1;
  for (let h = 0; h < 24; h++) {
    if (hours[h] > bestCount) {
      bestCount = hours[h];
      bestHour = h;
    }
  }
  const suffix = bestHour >= 12 ? "PM" : "AM";
  const display = bestHour % 12 === 0 ? 12 : bestHour % 12;
  return { day: days[bestDay]!, hour: bestHour, label: `${days[bestDay]} around ${display}:00 ${suffix}` };
}
