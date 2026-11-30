/**
 * PerfectIQ pairing endpoint.
 *
 * POST /functions/v1/perfectiq-pair
 * create:    Authorization: Bearer <Supabase user JWT>, {"action":"create"}
 *            -> {"code":"XXXXXXXXXX","expiresAt":"ISO-8601"}
 * exchange:  {"action":"exchange","code":"XXXXXXXXXX","deviceId":"stable-device-id"}
 *            -> PairingResult {account,deviceToken}
 *
 * SUPABASE_SERVICE_ROLE_KEY is used only here, never in the website or extension.
 * Deploy with verify_jwt=false because exchange intentionally has no user JWT;
 * create still validates its bearer JWT with Supabase Auth before any write.
 */

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/;
const DEVICE_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_BODY_BYTES = 8192;
const MAX_DEVICE_LABEL = 48;

export type PairingInput =
  | { action: "create"; deviceLabel: string | null }
  | { action: "exchange"; code: string; deviceId: string };

export class PairingError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PairingError";
    this.status = status;
    this.code = code;
  }
}

export function normalizePairingCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function parsePairingInput(value: unknown): PairingInput {
  if (!value || typeof value !== "object") throw new PairingError(400, "INVALID_REQUEST", "Invalid request.");
  const body = value as Record<string, unknown>;
  if (body.action === "create") {
    let deviceLabel: string | null = null;
    if (body.deviceLabel !== undefined && body.deviceLabel !== null) {
      if (typeof body.deviceLabel !== "string") {
        throw new PairingError(400, "INVALID_DEVICE_LABEL", "Device name must be text.");
      }
      const trimmed = body.deviceLabel.trim();
      if (trimmed.length > MAX_DEVICE_LABEL) {
        throw new PairingError(400, "INVALID_DEVICE_LABEL", `Device name must be ${MAX_DEVICE_LABEL} characters or fewer.`);
      }
      if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
        throw new PairingError(400, "INVALID_DEVICE_LABEL", "Device name contains invalid characters.");
      }
      deviceLabel = trimmed || null;
    }
    return { action: "create", deviceLabel };
  }
  if (body.action !== "exchange") throw new PairingError(400, "INVALID_ACTION", "Action must be create or exchange.");
  if (typeof body.code !== "string" || typeof body.deviceId !== "string") {
    throw new PairingError(400, "INVALID_REQUEST", "A pairing code and device ID are required.");
  }
  const code = normalizePairingCode(body.code);
  if (!CODE_PATTERN.test(code)) throw new PairingError(400, "INVALID_PAIRING_CODE", "Enter a valid 10-character pairing code.");
  if (!DEVICE_PATTERN.test(body.deviceId)) {
    throw new PairingError(400, "INVALID_DEVICE_ID", "Device ID must be 8–128 letters, numbers, dots, colons, underscores or dashes.");
  }
  return { action: "exchange", code, deviceId: body.deviceId };
}

function randomBase64Url(length = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function createCode(): string {
  let code = "";
  for (let index = 0; index < 10; index += 1) {
    code += CODE_ALPHABET[crypto.getRandomValues(new Uint8Array(1))[0]! % CODE_ALPHABET.length];
  }
  return code;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function env(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new PairingError(500, "PAIRING_NOT_CONFIGURED", "The pairing service is not configured.");
  return value;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization,content-type,apikey,x-client-info",
      "Access-Control-Allow-Methods": "POST,OPTIONS",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    },
  });
}

async function readBody(request: Request): Promise<unknown> {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    throw new PairingError(413, "REQUEST_TOO_LARGE", "Request body is too large.");
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    throw new PairingError(413, "REQUEST_TOO_LARGE", "Request body is too large.");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new PairingError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
}

async function verifyUser(baseUrl: string, anonKey: string, authorization: string | null): Promise<{ id: string; email: string }> {
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token || token.length > 4096) throw new PairingError(401, "AUTH_REQUIRED", "Sign in before creating a pairing code.");
  const response = await fetch(`${baseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) throw new PairingError(401, "AUTH_REQUIRED", "Your sign-in session is invalid or expired.");
  const user = await response.json() as { id?: unknown; email?: unknown };
  if (typeof user.id !== "string" || typeof user.email !== "string" || !user.email || user.email.length > 254) {
    throw new PairingError(401, "EMAIL_REQUIRED", "This account needs a verified email address.");
  }
  return { id: user.id, email: user.email };
}

async function rpc(baseUrl: string, serviceKey: string, name: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(`${baseUrl}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const result = await response.json().catch(() => null) as Record<string, unknown> | Record<string, unknown>[] | null;
  if (!response.ok) {
    const record = Array.isArray(result) ? result[0] : result;
    const message = typeof record?.message === "string" ? record.message : "";
    if (message === "PAIRING_RATE_LIMITED") {
      throw new PairingError(429, "PAIRING_RATE_LIMITED", "Too many pairing codes were requested. Try again later.");
    }
    if (message === "PAIRING_CODE_INVALID") {
      throw new PairingError(400, "PAIRING_CODE_INVALID", "This pairing code is invalid, expired or already used.");
    }
    if (message === "PAIRING_CODE_LIMIT") {
      throw new PairingError(429, "PAIRING_CODE_LIMIT", "Five device codes are already pending. Pair a device or wait for one to expire.");
    }
    if (message === "PAIRING_DEVICE_LIMIT") {
      throw new PairingError(409, "PAIRING_DEVICE_LIMIT", "This account already has 20 paired devices. Disconnect one before adding another.");
    }
    console.error(`Pairing RPC ${name} failed with status ${response.status}.`);
    throw new PairingError(500, "PAIRING_SERVICE_ERROR", "The pairing service could not complete the request.");
  }
  const value = Array.isArray(result) ? result[0] : result;
  if (!value || typeof value !== "object") throw new PairingError(500, "PAIRING_SERVICE_ERROR", "The pairing service returned an invalid response.");
  return value;
}

export async function handlePairingRequest(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return json(null, 204);
  if (request.method !== "POST") return json({ error: "Method not allowed.", code: "METHOD_NOT_ALLOWED" }, 405);

  try {
    const input = parsePairingInput(await readBody(request));
    const baseUrl = env("SUPABASE_URL").replace(/\/+$/, "");
    const anonKey = env("SUPABASE_ANON_KEY");
    const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");

    if (input.action === "create") {
      const user = await verifyUser(baseUrl, anonKey, request.headers.get("authorization"));
      const code = createCode();
      const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();
      await rpc(baseUrl, serviceKey, "perfectiq_create_pairing", {
        p_user_id: user.id,
        p_code_hash: await sha256(code),
        p_expires_at: expiresAt,
        p_device_label: input.deviceLabel,
      });
      return json({ code, expiresAt, deviceLabel: input.deviceLabel });
    }

    const deviceToken = randomBase64Url();
    const result = await rpc(baseUrl, serviceKey, "perfectiq_exchange_pairing", {
      p_code_hash: await sha256(input.code),
      p_device_id: input.deviceId,
      p_token_hash: await sha256(deviceToken),
    });
    if (
      typeof result.email !== "string" || !result.email ||
      typeof result.display_name !== "string" || !result.display_name ||
      typeof result.paired_at !== "string"
    ) throw new PairingError(500, "PAIRING_SERVICE_ERROR", "The pairing service returned an invalid account.");
    return json({
      account: {
        email: result.email,
        displayName: result.display_name,
        deviceId: input.deviceId,
        pairedAt: Date.parse(result.paired_at),
        deviceLabel: typeof result.device_label === "string" && result.device_label.trim()
          ? result.device_label.trim().slice(0, MAX_DEVICE_LABEL)
          : null,
      },
      deviceToken,
    });
  } catch (cause) {
    if (cause instanceof PairingError) return json({ error: cause.message, code: cause.code }, cause.status);
    console.error("Unexpected pairing request failure.");
    return json({ error: "The pairing service could not complete the request.", code: "PAIRING_SERVICE_ERROR" }, 500);
  }
}

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

if (typeof Deno !== "undefined") Deno.serve(handlePairingRequest);
