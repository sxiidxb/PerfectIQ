import type { ExtensionAccount, PairingResult } from "./types";

declare const __PIQ_SUPABASE_URL__: string | undefined;
declare const __PIQ_SUPABASE_ANON_KEY__: string | undefined;

export interface ExtensionAuthConfig {
  url: string;
  anonKey: string;
}

export const PAIRING_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/;

function isPublicKey(key: string): boolean {
  if (!key || key.startsWith("sb_secret_")) return false;
  const parts = key.split(".");
  if (parts.length !== 3) return true;
  try {
    const payload = parts[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const value = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "="))) as { role?: unknown };
    return value.role !== "service_role";
  } catch {
    return true;
  }
}

export function readExtensionAuthConfig(rawUrl?: string, rawKey?: string): ExtensionAuthConfig | null {
  const url = rawUrl?.trim().replace(/\/+$/, "") ?? "";
  const anonKey = rawKey?.trim() ?? "";
  if (!url || !anonKey || !isPublicKey(anonKey)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) return null;
    return { url, anonKey };
  } catch {
    return null;
  }
}

export const extensionAuthConfig = readExtensionAuthConfig(
  typeof __PIQ_SUPABASE_URL__ === "undefined" ? "" : __PIQ_SUPABASE_URL__,
  typeof __PIQ_SUPABASE_ANON_KEY__ === "undefined" ? "" : __PIQ_SUPABASE_ANON_KEY__
);

export function normalizePairingCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function formatPairingCode(value: string): string {
  const code = normalizePairingCode(value);
  return code.length > 5 ? `${code.slice(0, 5)} ${code.slice(5)}` : code;
}

export function createDeviceId(): string {
  return `piq-${crypto.randomUUID()}`;
}

export function isExtensionAccount(value: unknown): value is ExtensionAccount {
  if (!value || typeof value !== "object") return false;
  const account = value as Record<string, unknown>;
  return (
    typeof account.email === "string" && account.email.length > 0 && account.email.length <= 254 &&
    typeof account.displayName === "string" && account.displayName.length > 0 &&
    typeof account.deviceId === "string" && /^[A-Za-z0-9._:-]{8,128}$/.test(account.deviceId) &&
    typeof account.pairedAt === "number" && Number.isFinite(account.pairedAt) &&
    (account.deviceLabel === undefined || account.deviceLabel === null ||
      (typeof account.deviceLabel === "string" && account.deviceLabel.length <= 48))
  );
}

async function pairingError(response: Response): Promise<Error> {
  const body = await response.json().catch(() => null) as { error?: unknown; message?: unknown } | null;
  const message = typeof body?.error === "string"
    ? body.error
    : typeof body?.message === "string"
      ? body.message
      : "";
  if (response.status === 429) return new Error("Too many pairing attempts. Try again shortly.");
  return new Error(message || `Pairing failed (${response.status}).`);
}

export async function exchangePairingCode(
  config: ExtensionAuthConfig,
  code: string,
  deviceId: string
): Promise<PairingResult> {
  const normalized = normalizePairingCode(code);
  if (!PAIRING_CODE_PATTERN.test(normalized)) throw new Error("Enter the 10-character pairing code from the website.");
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(deviceId)) throw new Error("This device identifier is invalid.");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  let response: Response;
  try {
    response = await fetch(`${config.url}/functions/v1/perfectiq-pair`, {
      method: "POST",
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${config.anonKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "exchange", code: normalized, deviceId }),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) throw new Error("The pairing service took too long to respond.");
    throw new Error("Could not reach the PerfectIQ pairing service.");
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) throw await pairingError(response);
  const result = await response.json() as Partial<PairingResult>;
  if (
    !isExtensionAccount(result.account) || result.account.deviceId !== deviceId ||
    typeof result.deviceToken !== "string" || result.deviceToken.length < 32 || result.deviceToken.length > 4096
  ) {
    throw new Error("The pairing service returned an invalid account.");
  }
  return result as PairingResult;
}
