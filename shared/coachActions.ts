export interface CoachAction {
  id: string;
  title: string;
  detail: string;
  evidence: string;
  priority: "high" | "medium" | "low";
  kind: "title" | "thumbnail" | "description" | "engagement" | "distribution" | "measurement";
}

export interface CoachActionResult {
  summary: string;
  actions: CoachAction[];
  source: "local" | "ai";
}

interface CoachInput {
  title: string;
  channelTitle: string;
  views: number;
  likes: number;
  comments: number;
  engagementRate: number;
  viewsPerHour: number;
  score: number;
  ageDays: number;
  tags?: string[];
  outlier?: number;
  coachText?: string;
}

interface Metrics {
  title: string;
  channelTitle: string;
  views: number;
  likes: number;
  comments: number;
  engagementRate: number;
  viewsPerHour: number;
  score: number;
  ageDays: number;
  tags: string[];
  outlier?: number;
}

interface RankedAction {
  action: Omit<CoachAction, "id">;
  rank: number;
  order: number;
}

const NUMBER_FORMAT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const STOPWORDS = new Set([
  "about", "after", "and", "are", "for", "from", "how", "that", "the", "this", "to", "was",
  "what", "when", "with", "you", "your",
]);

function nonNegative(value: number): number {
  return Number.isFinite(value) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value)) : 0;
}

function count(value: number): number {
  return Math.round(nonNegative(value));
}

function cleanText(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/gu, " ").trim()
    : "";
}

function formatCount(value: number): string {
  return NUMBER_FORMAT.format(count(value));
}

function formatDecimal(value: number, digits = 1): string {
  const safe = nonNegative(value);
  return safe.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function formatPercent(value: number): string {
  return `${formatDecimal(value, 2)}%`;
}

function formatAge(value: number): string {
  const safe = nonNegative(value);
  if (safe > 0 && safe < 1) return "under 1 day";
  const days = Math.round(safe);
  return `${formatCount(days)} day${days === 1 ? "" : "s"}`;
}

function normalizeMetrics(input: CoachInput): Metrics {
  const title = cleanText(input.title);
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const candidate of Array.isArray(input.tags) ? input.tags : []) {
    const tag = cleanText(candidate).slice(0, 80);
    const key = tag.toLocaleLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length === 12) break;
  }
  const score = Math.min(100, count(input.score));
  const outlier = typeof input.outlier === "number" && Number.isFinite(input.outlier) ? nonNegative(input.outlier) : undefined;
  return {
    title,
    channelTitle: cleanText(input.channelTitle),
    views: count(input.views),
    likes: count(input.likes),
    comments: count(input.comments),
    engagementRate: nonNegative(input.engagementRate),
    viewsPerHour: nonNegative(input.viewsPerHour),
    score,
    ageDays: nonNegative(input.ageDays),
    tags,
    ...(outlier !== undefined ? { outlier } : {}),
  };
}

function topicPhrase(metrics: Metrics): string {
  const words = metrics.title
    .toLocaleLowerCase()
    .match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [];
  const topic = words.filter((word) => word.length > 2 && !STOPWORDS.has(word)).slice(0, 4).join(" ");
  if (topic) return topic;
  const tag = metrics.tags[0]?.replace(/^#/, "").trim();
  if (tag) return tag.slice(0, 60);
  const channel = metrics.channelTitle.replace(/^@/, "").trim();
  return channel ? channel.slice(0, 60) : "the main topic";
}

function displayTitle(metrics: Metrics): string {
  if (!metrics.title) return "this video";
  return metrics.title.length > 76 ? `${metrics.title.slice(0, 73).trimEnd()}…` : metrics.title;
}

function outlierEvidence(metrics: Metrics): string {
  return metrics.outlier === undefined ? "" : ` · ${formatDecimal(metrics.outlier, 1)}× supplied outlier`;
}

function priority(rank: number): CoachAction["priority"] {
  return rank >= 85 ? "high" : rank >= 60 ? "medium" : "low";
}

function ranked(kind: CoachAction["kind"], title: string, detail: string, evidence: string, rank: number, order: number): RankedAction {
  return { action: { kind, title, detail, evidence, priority: priority(rank) }, rank, order };
}

function localCandidates(metrics: Metrics): RankedAction[] {
  const subject = displayTitle(metrics);
  const topic = topicPhrase(metrics);
  const titleLength = metrics.title.length;
  const candidates: RankedAction[] = [];

  const engagementDetail = metrics.views === 0
    ? `Prepare one specific question about “${topic}” and pin it when the first viewers arrive; reply to each response.`
    : metrics.engagementRate < 2
      ? `Pin one specific question about “${topic}” as the first comment, then reply to every response to build the thread.`
      : metrics.engagementRate < 4
        ? `Add one explicit comment prompt about “${topic}” near the main result and keep the discussion in one pinned thread.`
        : `Turn the strongest existing question about “${topic}” into a follow-up video, then link that follow-up in the pinned reply.`;
  const engagementRank = metrics.views === 0
    ? 82
    : metrics.engagementRate < 2
      ? 112 - metrics.engagementRate * 3
      : metrics.engagementRate < 4
        ? 74
        : 48;
  candidates.push(ranked(
    "engagement",
    metrics.engagementRate < 2 ? "Start a focused comment thread" : "Convert engagement into the next video",
    engagementDetail,
    `${formatPercent(metrics.engagementRate)} engagement · ${formatCount(metrics.comments)} comments · ${formatCount(metrics.likes)} likes · ${formatCount(metrics.views)} views`,
    engagementRank,
    0,
  ));

  let distributionTitle = "Give this upload a focused distribution pass";
  let distributionDetail = `Share “${subject}” in one relevant community and one external placement today; repeat the same link and check its pace after 24 hours.`;
  let distributionRank = 68;
  if (metrics.ageDays < 3 && metrics.viewsPerHour < 100) {
    distributionTitle = "Support the launch while pace is low";
    distributionDetail = `Share “${subject}” in one relevant community and one external placement today; check views per hour again after 24 hours.`;
    distributionRank = 98 + Math.max(0, 50 - metrics.viewsPerHour) / 10;
  } else if (metrics.outlier !== undefined && metrics.outlier >= 2) {
    distributionTitle = "Distribute the current outlier";
    distributionDetail = `Send “${subject}” to one relevant newsletter or community while it is above its supplied baseline; record the next 24-hour pace before making another change.`;
    distributionRank = 94;
  } else if (metrics.ageDays >= 30) {
    distributionTitle = "Re-share the evergreen promise";
    distributionDetail = `Re-share “${subject}” with a fresh context angle, keep its original promise, and compare the next 48-hour views with the current baseline.`;
    distributionRank = 84;
  } else if (metrics.viewsPerHour >= 150) {
    distributionTitle = "Extend the current distribution window";
    distributionDetail = `Add one second relevant placement for “${subject}” today; keep the title and thumbnail fixed so the next 24-hour pace stays comparable.`;
    distributionRank = 78;
  }
  candidates.push(ranked(
    "distribution",
    distributionTitle,
    distributionDetail,
    `${formatDecimal(metrics.viewsPerHour)} views/hour · age ${formatAge(metrics.ageDays)} · ${formatCount(metrics.views)} views${outlierEvidence(metrics)}`,
    distributionRank,
    1,
  ));

  let titleActionTitle = "Test a sharper title promise";
  let titleDetail = `Test one variant of “${subject}”: move “${topic}” into the first 40 characters and keep one concrete outcome.`;
  let titleRank = 58 + (metrics.score < 55 ? 18 : 0);
  if (titleLength < 25) {
    titleActionTitle = "Make the title specific enough to scan";
    titleDetail = `Rewrite “${subject}” to 45–65 characters: lead with “${topic}”, then name one concrete result the video actually delivers.`;
    titleRank = titleLength === 0 ? 102 : 92;
  } else if (titleLength > 75) {
    titleActionTitle = "Cut the title to its strongest promise";
    titleDetail = `Shorten “${subject}” to 65 characters or fewer: keep “${topic}” and the outcome, then remove repeated qualifiers.`;
    titleRank = 90;
  }
  candidates.push(ranked(
    "title",
    titleActionTitle,
    titleDetail,
    `${titleLength} title characters · score ${metrics.score}/100 · ${metrics.tags.length} supplied tag${metrics.tags.length === 1 ? "" : "s"} · focus “${topic}”`,
    titleRank,
    2,
  ));

  const descriptionDetail = metrics.tags.length === 0
    ? `Add “${topic}” to the description's first sentence, list three chapters that exist in the video, and add three to five specific tags.`
    : `Rewrite the description's first sentence around “${topic}”, add chapters from the actual video, and keep the strongest supplied tags without repeating them.`;
  candidates.push(ranked(
    "description",
    metrics.tags.length === 0 ? "Build the missing description metadata" : "Align the description with the title",
    descriptionDetail,
    `Score ${metrics.score}/100 · ${metrics.tags.length} supplied tag${metrics.tags.length === 1 ? "" : "s"}${metrics.tags.length ? ` · first tag “${metrics.tags[0]}”` : ""}`,
    metrics.tags.length === 0 ? 96 : metrics.score < 55 ? 88 : 52,
    3,
  ));

  candidates.push(ranked(
    "thumbnail",
    "Run one controlled thumbnail test",
    `Make one thumbnail variant for “${subject}” with a single focal subject and a two-to-four-word overlay; change only the thumbnail and compare views per hour after 48 hours.`,
    `${formatCount(metrics.views)} views · ${formatDecimal(metrics.viewsPerHour)} views/hour · age ${formatAge(metrics.ageDays)}${outlierEvidence(metrics)}`,
    metrics.viewsPerHour < 100 || metrics.score < 55 ? 72 : 46,
    4,
  ));

  candidates.push(ranked(
    "measurement",
    "Save a comparable 48-hour checkpoint",
    `Record views, likes, comments and views per hour now, then repeat after 48 hours; change one packaging element at a time so the comparison stays readable.`,
    `${formatCount(metrics.views)} views · ${formatCount(metrics.likes)} likes · ${formatCount(metrics.comments)} comments · ${formatPercent(metrics.engagementRate)} engagement`,
    metrics.views === 0 ? 40 : 56,
    5,
  ));

  return candidates;
}

function localSummary(metrics: Metrics): string {
  return [
    `Supplied snapshot: ${formatCount(metrics.views)} views, ${formatCount(metrics.likes)} likes, ${formatCount(metrics.comments)} comments,`,
    `${formatPercent(metrics.engagementRate)} engagement, ${formatDecimal(metrics.viewsPerHour)} views/hour at ${formatAge(metrics.ageDays)},`,
    `score ${metrics.score}/100${outlierEvidence(metrics)}. Actions use only these values and the supplied metadata.`,
  ].join(" ");
}

function inferKind(text: string): CoachAction["kind"] {
  if (/\b(thumbnail|image|visual|overlay)\b/i.test(text)) return "thumbnail";
  if (/\b(title|headline|retitle|packaging)\b/i.test(text)) return "title";
  if (/\b(description|tags?|hashtags?|chapters?|keyword|metadata)\b/i.test(text)) return "description";
  if (/\b(comment|pin|reply|question|engagement|audience)\b/i.test(text)) return "engagement";
  if (/\b(share|community|promote|distribution|traffic|embed|newsletter|group)\b/i.test(text)) return "distribution";
  return "measurement";
}

function actionHeading(kind: CoachAction["kind"], index: number): string {
  const headings: Record<CoachAction["kind"], string> = {
    title: "Tighten the title promise",
    thumbnail: "Test the thumbnail",
    description: "Strengthen the description",
    engagement: "Activate the conversation",
    distribution: "Distribute this upload",
    measurement: "Measure the next checkpoint",
  };
  return index === 0 && kind === "measurement" ? "Act on the coach's first priority" : headings[kind];
}

function evidenceFor(kind: CoachAction["kind"], metrics: Metrics): string {
  switch (kind) {
    case "title":
      return `${metrics.title.length} title characters · score ${metrics.score}/100 · focus “${topicPhrase(metrics)}”`;
    case "thumbnail":
      return `${formatCount(metrics.views)} views · ${formatDecimal(metrics.viewsPerHour)} views/hour${outlierEvidence(metrics)}`;
    case "description":
      return `Score ${metrics.score}/100 · ${metrics.tags.length} supplied tag${metrics.tags.length === 1 ? "" : "s"}`;
    case "engagement":
      return `${formatPercent(metrics.engagementRate)} engagement · ${formatCount(metrics.comments)} comments · ${formatCount(metrics.likes)} likes`;
    case "distribution":
      return `${formatDecimal(metrics.viewsPerHour)} views/hour · age ${formatAge(metrics.ageDays)}${outlierEvidence(metrics)}`;
    case "measurement":
      return `${formatCount(metrics.views)} views · ${formatCount(metrics.likes)} likes · ${formatCount(metrics.comments)} comments`;
  }
}

function actionLines(coachText: string): string[] {
  const rawLines = coachText.split(/\r?\n+/u).map((line) => line.trim()).filter(Boolean);
  const numbered = rawLines
    .filter((line) => /^\d+\s*[.):\-]/u.test(line))
    .map((line) => line.replace(/^\d+\s*[.):\-]\s*/u, "").trim());
  if (numbered.length) return numbered;
  const listed = rawLines
    .filter((line) => /^(?:[-*•]|\d+[.)])\s+/u.test(line))
    .map((line) => line.replace(/^(?:[-*•]|\d+[.)])\s+/u, "").trim());
  if (listed.length > 1) return listed;
  const prose = coachText
    .split(/(?<=[.!?])\s+/u)
    .map((line) => cleanText(line))
    .filter((line) => line.length > 2);
  return prose.length ? prose : rawLines.map(cleanText).filter(Boolean);
}

function withId(action: Omit<CoachAction, "id">, id: string): CoachAction {
  return { id, ...action };
}

export function buildCoachActions(input: CoachInput): CoachActionResult {
  const metrics = normalizeMetrics(input);
  const candidates = localCandidates(metrics);
  const coachText = typeof input.coachText === "string" ? input.coachText : "";
  if (!coachText.trim()) {
    const selected = [...candidates]
      .sort((left, right) => right.rank - left.rank || left.order - right.order)
      .slice(0, 4);
    return {
      summary: localSummary(metrics),
      source: "local",
      actions: selected.map((item, index) => withId(item.action, `local-${item.action.kind}-${index + 1}`)),
    };
  }

  const lines = actionLines(coachText).slice(0, 4);
  const actions: CoachAction[] = lines.map((detail, index) => {
    const kind = inferKind(detail);
    const itemPriority: CoachAction["priority"] = index === 0 ? "high" : index === 1 ? "medium" : "low";
    return withId({
      kind,
      title: actionHeading(kind, index),
      detail,
      evidence: evidenceFor(kind, metrics),
      priority: itemPriority,
    }, `ai-${kind}-${index + 1}`);
  });

  const used = new Set(actions.map((action) => action.detail.toLocaleLowerCase()));
  for (const candidate of [...candidates].sort((left, right) => right.rank - left.rank || left.order - right.order)) {
    if (actions.length === 4) break;
    if (used.has(candidate.action.detail.toLocaleLowerCase())) continue;
    actions.push(withId(candidate.action, `ai-${candidate.action.kind}-${actions.length + 1}`));
    used.add(candidate.action.detail.toLocaleLowerCase());
  }

  return {
    summary: coachText,
    source: "ai",
    actions: actions.map((action, index) => ({
      ...action,
      priority: index === 0 ? "high" : index === 1 ? "medium" : "low",
    })),
  };
}
