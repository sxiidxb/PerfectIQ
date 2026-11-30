export interface GrowthPoint {
  date: string;
  subscribers: number;
  views: number;
}

export interface Channel {
  id: string;
  title: string;
  handle: string;
  description: string;
  thumbnail: string;
  country?: string;
  publishedAt?: string;
  subscribers: number;
  views: number;
  videos: number;
  avgViews: number;
  engagementRate: number;
  uploadsPerWeek: number;
  score: number;
  estimatedMonthlyRevenue: number;
  growth: GrowthPoint[];
  recentMedianViews: number;
  recentSampleSize: number;
  source: "live" | "demo";
}

export interface Video {
  id: string;
  channelId: string;
  channelTitle: string;
  title: string;
  description: string;
  thumbnail: string;
  publishedAt: string;
  duration: string;
  isShort: boolean;
  views: number;
  likes: number;
  comments: number;
  engagementRate: number;
  viewsPerHour: number;
  score: number;
  estRevenue: number;
  tags: string[];
  categoryId?: string;
  source: "live" | "demo";
}

export interface KeywordMetric {
  term: string;
  volume: number;
  competition: number;
  opportunity: number;
}

export interface KeywordReport {
  keyword: string;
  volume: number;
  competition: number;
  opportunity: number;
  avgViews: number;
  totalResults: number;
  topVideos: Video[];
  related: KeywordMetric[];
  updatedAt: string;
}

export interface Snapshot {
  at: number;
  views: number;
  likes: number;
  comments?: number;
  thumbnail: string;
  title?: string;
}

export interface ChangeEvent {
  at: number;
  kind: "thumbnail" | "title";
  before: string;
  after: string;
  viewsBefore: number;
  viewsAfter: number;
}

export interface ChannelPanelMetrics {
  views7d: number | null;
  views7dDelta: number | null;
  subsDelta: number | null;
  avgVideoLengthSeconds: number;
  uploadsPerWeek: number;
  uploads7d: number;
  medianViews: number;
  engagementRate: number;
  hasHistory: boolean;
  history: GrowthPoint[];
}

export interface ChannelPanelData {
  channel: Channel;
  videos: Video[];
  similar: Channel[];
  metrics: ChannelPanelMetrics;
}

export interface VideoBaseline {
  medianViews: number;
  sampleSize: number;
  percentile: number;
}

export interface VideoPanelData {
  video: Video;
  channel: Channel | null;
  history: Snapshot[];
  changes: ChangeEvent[];
  baseline?: VideoBaseline;
  cohort?: Video[];
}

export interface ExtensionAccount {
  email: string;
  displayName: string;
  deviceId: string;
  pairedAt: number;
  /** Name the account holder gave this device when generating its pairing code. */
  deviceLabel?: string | null;
}

export interface PairingResult {
  account: ExtensionAccount;
  deviceToken: string;
}

export interface ThumbnailRequest {
  prompt: string;
  seed?: number;
}

export interface ThumbnailResult {
  image: string;
  model: string;
  engine?: "free";
  seed?: number;
}

export interface SuggestRequest {
  kind: "title" | "tags" | "description";
  topic: string;
  channel?: string;
  current?: string;
  count?: number;
}

export interface SuggestItem {
  text: string;
  note?: string;
  /** Short, honest explanation of what produced this suggestion. */
  why?: string;
}

export interface SuggestResult {
  items: SuggestItem[];
  source: "ai" | "local";
}

export interface CoachRequest {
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
}

export interface ApiStatus {
  mode: "live" | "demo";
  hasKey: boolean;
  message: string;
  region: string;
  extension?: boolean;
}

export type TrendRegion = { code: string; label: string };

export const TREND_REGIONS: TrendRegion[] = [
  { code: "US", label: "United States" },
  { code: "GB", label: "United Kingdom" },
  { code: "CA", label: "Canada" },
  { code: "AU", label: "Australia" },
  { code: "IN", label: "India" },
  { code: "DE", label: "Germany" },
  { code: "FR", label: "France" },
  { code: "BR", label: "Brazil" },
  { code: "JP", label: "Japan" },
  { code: "NG", label: "Nigeria" },
  { code: "ZA", label: "South Africa" },
  { code: "MX", label: "Mexico" },
];

export const TREND_CATEGORIES = [
  { id: "0", label: "All categories" },
  { id: "10", label: "Music" },
  { id: "20", label: "Gaming" },
  { id: "24", label: "Entertainment" },
  { id: "27", label: "Education" },
  { id: "28", label: "Science & Technology" },
  { id: "22", label: "People & Blogs" },
  { id: "23", label: "Comedy" },
  { id: "17", label: "Sports" },
  { id: "26", label: "Howto & Style" },
];
