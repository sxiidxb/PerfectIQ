import { HttpError, YoutubeClient } from "../shared/youtube";

export { HttpError };

export function hasKey(): boolean {
  return Boolean(process.env.YOUTUBE_API_KEY && process.env.YOUTUBE_API_KEY.trim());
}

const client = new YoutubeClient(() => process.env.YOUTUBE_API_KEY ?? "");

export const fetchChannel = (input: string) => client.fetchChannel(input);
export const fetchChannelVideos = (channelId: string, limit?: number) =>
  client.fetchChannelVideos(channelId, limit);
export const fetchKeywordReport = (query: string) => client.fetchKeywordReport(query);
export const fetchTrending = (region: string, category: string) =>
  client.fetchTrending(region, category);
