import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  SESSION_STORAGE_KEY,
  exchangePkceCode,
  fetchSupabaseUser,
  normalizeEmail,
  parseStoredSession,
  readAuthCallback,
  refreshSession,
  requestMagicLink,
  sessionIsExpired,
  signOutSupabase,
  supabaseConfig,
  type SupabaseSession,
  type SupabaseUser,
} from "./auth";

interface AuthContextValue {
  configured: boolean;
  loading: boolean;
  user: SupabaseUser | null;
  error: string | null;
  clearError: () => void;
  signInWithMagicLink: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function saveSession(session: SupabaseSession): void {
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresAt: session.expiresAt,
  }));
}

function removeSession(): void {
  localStorage.removeItem(SESSION_STORAGE_KEY);
}

function cleanCallbackUrl(): void {
  window.history.replaceState(null, "", `${window.location.pathname}#/account`);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const config = supabaseConfig;
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [loading, setLoading] = useState(Boolean(config));
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<SupabaseSession | null>(null);
  const refreshRef = useRef<Promise<SupabaseSession> | null>(null);
  const initializedRef = useRef<Promise<SupabaseUser | null> | null>(null);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (!config) return null;
    let session = sessionRef.current;
    if (!session) return null;
    if (sessionIsExpired(session)) {
      if (!refreshRef.current) {
        refreshRef.current = refreshSession(config, session).then((refreshed) => {
          saveSession(refreshed);
          sessionRef.current = refreshed;
          return refreshed;
        }).finally(() => {
          refreshRef.current = null;
        });
      }
      try {
        session = await refreshRef.current;
      } catch {
        removeSession();
        sessionRef.current = null;
        setUser(null);
        throw new Error("Your session expired. Sign in again.");
      }
    }
    return session.accessToken;
  }, [config]);

  const initialize = useCallback((): Promise<SupabaseUser | null> => {
    if (!config) return Promise.resolve(null);
    if (initializedRef.current) return initializedRef.current;
    initializedRef.current = (async () => {
      const callback = readAuthCallback(window.location.search, window.location.hash);
      if (callback) cleanCallbackUrl();
      if (callback?.kind === "error") throw new Error(callback.message);

      let session: SupabaseSession | null = null;
      if (callback?.kind === "pkce") session = await exchangePkceCode(config, callback.code);
      else if (callback?.kind === "implicit") session = callback.session;
      else session = parseStoredSession(localStorage.getItem(SESSION_STORAGE_KEY));

      if (!session) {
        sessionRef.current = null;
        setUser(null);
        return null;
      }
      if (sessionIsExpired(session)) {
        if (!session.refreshToken) throw new Error("Your session expired. Sign in again.");
        session = await refreshSession(config, session);
      }
      const verifiedUser = await fetchSupabaseUser(config, session.accessToken);
      saveSession(session);
      sessionRef.current = session;
      setUser(verifiedUser);
      return verifiedUser;
    })();
    return initializedRef.current;
  }, [config]);

  useEffect(() => {
    if (!config) return;
    let active = true;
    initialize().catch((cause: unknown) => {
      if (!active) return;
      removeSession();
      sessionRef.current = null;
      setUser(null);
      setError(cause instanceof Error ? cause.message : "Sign-in could not be restored.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [config, initialize]);

  const signInWithMagicLink = useCallback(async (email: string) => {
    if (!config) throw new Error("Supabase is not configured.");
    const normalized = normalizeEmail(email);
    if (!normalized) throw new Error("Enter a valid email address.");
    try {
      await requestMagicLink(config, normalized);
      setError(null);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The sign-in email could not be sent.";
      setError(message);
      throw new Error(message);
    }
  }, [config]);

  const signOut = useCallback(async () => {
    if (!config) return;
    await signOutSupabase(config, sessionRef.current?.accessToken);
    removeSession();
    sessionRef.current = null;
    initializedRef.current = null;
    setUser(null);
    setError(null);
  }, [config]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_STORAGE_KEY || !config) return;
      const session = parseStoredSession(event.newValue);
      if (!session) {
        sessionRef.current = null;
        setUser(null);
        return;
      }
      fetchSupabaseUser(config, session.accessToken).then((nextUser) => {
        sessionRef.current = session;
        setUser(nextUser);
      }).catch(() => {
        if (event.newValue === null) return;
        sessionRef.current = null;
        setUser(null);
        setError("The session in another tab is no longer valid.");
      });
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [config]);

  const value = useMemo<AuthContextValue>(() => ({
    configured: Boolean(config),
    loading,
    user,
    error,
    clearError: () => setError(null),
    signInWithMagicLink,
    signOut,
    getAccessToken,
  }), [config, loading, user, error, signInWithMagicLink, signOut, getAccessToken]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider.");
  return value;
}
