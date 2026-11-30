import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import type { ApiStatus, Channel, Video } from "../../shared/types";
import { api } from "./api";

const STORAGE_KEY = "perfectiq.channel";
const MY_CHANNEL_KEY = "perfectiq.mychannel";
const DEFAULT_QUERY = "@YouTubeCreators";

interface StudioValue {
  status: ApiStatus | null;
  channel: Channel | null;
  videos: Video[];
  query: string;
  myChannel: string;
  loading: boolean;
  error: string | null;
  setQuery: (q: string) => void;
  setMyChannel: (q: string) => void;
  reload: () => void;
}

const StudioContext = createContext<StudioValue | null>(null);

export function StudioProvider({ children }: { children: ReactNode }) {
  const [myChannel, setMyChannelState] = useState<string>(() => {
    try {
      return localStorage.getItem(MY_CHANNEL_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [query, setQueryState] = useState<string>(() => {
    try {
      return localStorage.getItem(MY_CHANNEL_KEY) || localStorage.getItem(STORAGE_KEY) || DEFAULT_QUERY;
    } catch {
      return DEFAULT_QUERY;
    }
  });
  const [channel, setChannel] = useState<Channel | null>(null);
  const [videos, setVideos] = useState<Video[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<ApiStatus | null>(null);
  const ticketRef = useRef(0);

  const load = useCallback(async (q: string) => {
    const ticket = ++ticketRef.current;
    setLoading(true);
    setError(null);
    try {
      const ch = await api.channel(q);
      if (ticket !== ticketRef.current) return;
      setChannel(ch);
      const res = await api.videos(ch.id);
      if (ticket !== ticketRef.current) return;
      setVideos(res.videos);
    } catch (e) {
      if (ticket !== ticketRef.current) return;
      setChannel(null);
      setVideos([]);
      setError(e instanceof Error ? e.message : "Could not load that channel.");
    } finally {
      if (ticket === ticketRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .status()
      .then((s) => alive && setStatus(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    void load(query);
  }, [query, load]);

  const setQuery = useCallback((q: string) => {
    const next = q.trim() || DEFAULT_QUERY;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {}
    setQueryState(next);
  }, []);

  const setMyChannel = useCallback(
    (q: string) => {
      const next = q.trim();
      try {
        if (next) localStorage.setItem(MY_CHANNEL_KEY, next);
        else localStorage.removeItem(MY_CHANNEL_KEY);
      } catch {}
      setMyChannelState(next);
      if (next) setQuery(next);
    },
    [setQuery]
  );

  const reload = useCallback(() => {
    void load(query);
  }, [load, query]);

  const value = useMemo(
    () => ({ status, channel, videos, query, myChannel, loading, error, setQuery, setMyChannel, reload }),
    [status, channel, videos, query, myChannel, loading, error, setQuery, setMyChannel, reload]
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used inside StudioProvider");
  return ctx;
}
