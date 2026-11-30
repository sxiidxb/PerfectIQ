import type { PairingResult } from "../../shared/types";

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface SupabaseUser {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
}

export interface SupabaseSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface PairingCode {
  code: string;
  expiresAt: string;
  /** Optional name the account holder gave this device when creating its code. */
  deviceLabel: string | null;
}

export const PAIRING_DEVICE_LABEL_MAX = 48;

export const SESSION_STORAGE_KEY = "perfectiq.supabase.session";
export const PKCE_STORAGE_KEY = "perfectiq.supabase.pkce";
export const PAIRING_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const PAIRING_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/;
export const PAIRING_CODE_TTL_MS = 10 * 60 * 1000;

function isServiceRoleKey(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    const encoded = parts[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "="))) as {
      role?: unknown;
    };
    return payload.role === "service_role";
  } catch {
    return false;
  }
}

export function readSupabaseConfig(
  env: Record<string, string | undefined>
): SupabaseConfig | null {
  const rawUrl = env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, "");
  const anonKey = env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!rawUrl || !anonKey || isServiceRoleKey(anonKey)) return null;
  try {
    const url = new URL(rawUrl);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return { url: rawUrl, anonKey };
  } catch {
    return null;
  }
}

export const supabaseConfig = readSupabaseConfig(import.meta.env ?? {});

export function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || /\s/.test(email)) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function displayNameFromUser(user: SupabaseUser): string {
  const metadata = user.user_metadata ?? {};
  for (const key of ["display_name", "full_name", "name"]) {
    const value = metadata[key];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 120);
  }
  return user.email?.split("@")[0] || "PerfectIQ creator";
}

export function parseStoredSession(raw: string | null): SupabaseSession | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof value.accessToken !== "string" || !value.accessToken ||
      typeof value.refreshToken !== "string" || !value.refreshToken ||
      typeof value.expiresAt !== "number" || !Number.isFinite(value.expiresAt)
    ) return null;
    return {
      accessToken: value.accessToken,
      refreshToken: value.refreshToken,
      expiresAt: value.expiresAt,
    };
  } catch {
    return null;
  }
}

export function sessionIsExpired(
  session: SupabaseSession,
  now = Date.now(),
  skewSeconds = 30
): boolean {
  return session.expiresAt <= now + skewSeconds * 1000;
}

export function sessionFromResponse(value: unknown, now = Date.now()): SupabaseSession | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  if (
    typeof data.access_token !== "string" || !data.access_token ||
    typeof data.refresh_token !== "string" || !data.refresh_token
  ) return null;
  const expiresAt = typeof data.expires_at === "number" && Number.isFinite(data.expires_at)
    ? data.expires_at
    : typeof data.expires_in === "number" && Number.isFinite(data.expires_in)
      ? now + data.expires_in * 1000
      : NaN;
  if (!Number.isFinite(expiresAt)) return null;
  return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt };
}

export type AuthCallback =
  | { kind: "pkce"; code: string }
  | { kind: "implicit"; session: SupabaseSession }
  | { kind: "error"; message: string }
  | null;

export function readAuthCallback(search: string, hash: string, now = Date.now()): AuthCallback {
  const query = new URLSearchParams(search);
  const errorCode = query.get("error_code");
  if (errorCode || query.get("error")) {
    const message = errorCode === "otp_expired"
      ? "This sign-in link expired. Request a new one."
      : "Sign-in could not be completed. Request a new link.";
    return { kind: "error", message };
  }
  const queryCode = query.get("code");
  if (queryCode) return { kind: "pkce", code: queryCode };

  for (const fragment of hash.replace(/^#/, "").split("#")) {
    const routeParts = fragment.split("?");
    const params = new URLSearchParams(routeParts[1] ?? fragment);
    const fragmentError = params.get("error_code") || params.get("error");
    if (fragmentError) {
      return {
        kind: "error",
        message: fragmentError === "otp_expired"
          ? "This sign-in link expired. Request a new one."
          : "Sign-in could not be completed. Request a new link.",
      };
    }
    const code = params.get("code");
    if (code) return { kind: "pkce", code };
    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");
    if (accessToken && refreshToken) {
      const expiresIn = Number(params.get("expires_in"));
      const expiresAt = Number(params.get("expires_at"));
      const session = sessionFromResponse({
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : undefined,
        expires_at: Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : undefined,
      }, now);
      if (session) return { kind: "implicit", session };
      return { kind: "error", message: "The sign-in response was invalid. Request a new link." };
    }
  }
  return null;
}

export function normalizePairingCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function formatPairingCode(value: string): string {
  const code = normalizePairingCode(value);
  return code.length > 5 ? `${code.slice(0, 5)} ${code.slice(5)}` : code;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function authHeaders(config: SupabaseConfig, accessToken?: string): HeadersInit {
  return {
    apikey: config.anonKey,
    Authorization: `Bearer ${accessToken ?? config.anonKey}`,
    "Content-Type": "application/json",
  };
}

async function responseError(response: Response): Promise<Error> {
  let message = "";
  try {
    const body = await response.json() as { message?: string; error_description?: string; msg?: string };
    message = body.message || body.error_description || body.msg || "";
  } catch {
    message = "";
  }
  if (response.status === 429) return new Error("Too many sign-in emails requested. Try again shortly.");
  return new Error(message || `Supabase request failed (${response.status}).`);
}

async function requestJson(
  config: SupabaseConfig,
  path: string,
  init: RequestInit = {},
  accessToken?: string
): Promise<unknown> {
  const response = await fetch(`${config.url}${path}`, {
    ...init,
    headers: { ...authHeaders(config, accessToken), ...init.headers },
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw await responseError(response);
  const text = await response.text();
  return text ? JSON.parse(text) as unknown : {};
}

export async function requestMagicLink(config: SupabaseConfig, email: string): Promise<void> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier)
  )));
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  sessionStorage.setItem(PKCE_STORAGE_KEY, JSON.stringify({
    verifier,
    redirectTo,
    createdAt: Date.now(),
  }));
  const query = new URLSearchParams({ redirect_to: redirectTo });
  await requestJson(config, `/auth/v1/otp?${query}`, {
    method: "POST",
    body: JSON.stringify({
      email,
      create_user: true,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }),
  });
}

export async function exchangePkceCode(config: SupabaseConfig, code: string): Promise<SupabaseSession> {
  const raw = sessionStorage.getItem(PKCE_STORAGE_KEY);
  sessionStorage.removeItem(PKCE_STORAGE_KEY);
  if (!raw) throw new Error("Open the sign-in link in the same browser tab where you requested it.");
  let verifier: unknown;
  try {
    verifier = (JSON.parse(raw) as { verifier?: unknown }).verifier;
  } catch {
    verifier = undefined;
  }
  if (typeof verifier !== "string" || verifier.length < 43) {
    throw new Error("The sign-in request is no longer available. Request a new link.");
  }
  const result = await requestJson(config, "/auth/v1/token?grant_type=pkce", {
    method: "POST",
    body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
  });
  const session = sessionFromResponse(result);
  if (!session) throw new Error("Supabase did not return a valid session.");
  return session;
}

export async function refreshSession(config: SupabaseConfig, session: SupabaseSession): Promise<SupabaseSession> {
  const result = await requestJson(config, "/auth/v1/token?grant_type=refresh_token", {
    method: "POST",
    body: JSON.stringify({ refresh_token: session.refreshToken }),
  });
  const refreshed = sessionFromResponse(result);
  if (!refreshed) throw new Error("Supabase did not return a refreshed session.");
  return refreshed;
}

export async function fetchSupabaseUser(
  config: SupabaseConfig,
  accessToken: string
): Promise<SupabaseUser> {
  const result = await requestJson(config, "/auth/v1/user", { method: "GET" }, accessToken);
  if (!result || typeof result !== "object" || typeof (result as { id?: unknown }).id !== "string") {
    throw new Error("Supabase did not return a valid user.");
  }
  return result as SupabaseUser;
}

export async function signOutSupabase(config: SupabaseConfig, accessToken?: string): Promise<void> {
  if (!accessToken) return;
  try {
    await requestJson(config, "/auth/v1/logout", { method: "POST" }, accessToken);
  } catch {
    // Local sign-out still completes when the network is unavailable.
  }
}

export async function requestPairingCode(
  config: SupabaseConfig,
  getAccessToken: () => Promise<string | null>,
  deviceLabel?: string
): Promise<PairingCode> {
  const token = await getAccessToken();
  if (!token) throw new Error("Sign in again before creating a pairing code.");
  const label = deviceLabel?.replace(/\s+/g, " ").trim().slice(0, PAIRING_DEVICE_LABEL_MAX) || null;
  const result = await requestJson(config, "/functions/v1/perfectiq-pair", {
    method: "POST",
    body: JSON.stringify({ action: "create", deviceLabel: label }),
  }, token) as Partial<PairingCode>;
  const expiresAt = Date.parse(result.expiresAt ?? "");
  if (
    typeof result.code !== "string" || !PAIRING_CODE_PATTERN.test(result.code) ||
    !Number.isFinite(expiresAt) || expiresAt <= Date.now() || expiresAt > Date.now() + 15 * 60 * 1000
  ) throw new Error("The pairing service returned an invalid code.");
  const returnedLabel = typeof result.deviceLabel === "string" && result.deviceLabel.trim()
    ? result.deviceLabel.trim().slice(0, PAIRING_DEVICE_LABEL_MAX)
    : null;
  return { code: result.code, expiresAt: result.expiresAt!, deviceLabel: returnedLabel };
}

export async function exchangePairingCode(
  config: SupabaseConfig,
  code: string,
  deviceId: string
): Promise<PairingResult> {
  const result = await requestJson(config, "/functions/v1/perfectiq-pair", {
    method: "POST",
    body: JSON.stringify({ action: "exchange", code: normalizePairingCode(code), deviceId }),
  }) as PairingResult;
  if (
    !result.deviceToken || !result.account ||
    typeof result.account.email !== "string" || typeof result.account.displayName !== "string" ||
    typeof result.account.pairedAt !== "number"
  ) throw new Error("The pairing service returned an invalid account.");
  return result;
}

