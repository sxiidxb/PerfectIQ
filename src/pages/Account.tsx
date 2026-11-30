import { useEffect, useMemo, useState, type FormEvent } from "react";
import { PublicLayout } from "../components/PublicLayout";
import { Icon } from "../components/icons";
import { Avatar, Badge, CopyButton, Spinner } from "../components/ui";
import { useAuth } from "../lib/auth-context";
import {
  PAIRING_CODE_TTL_MS,
  displayNameFromUser,
  formatPairingCode,
  requestPairingCode,
  supabaseConfig,
  type PairingCode,
} from "../lib/auth";

function ConfigurationNotice() {
  return (
    <section className="account-card configuration-card">
      <span className="config-icon"><Icon name="check" size={22} /></span>
      <h2>No account needed</h2>
      <p>
        PerfectIQ is free, unlimited and local-first. Panels, the watchlist, its alerts and your settings
        live in your browser — there is nothing to sign up for and no subscription to keep.
      </p>
      <ul className="fit-notes">
        <li>Install the extension and add your own free YouTube API key for live data.</li>
        <li>The unlimited watchlist and its desktop alerts run on your device.</li>
        <li>This deployment has no account server, so sign-in and pairing are switched off on purpose.</li>
      </ul>
      <div className="download-links">
        <a className="btn btn-primary" href="#/download"><Icon name="download" size={15} /> Download PerfectIQ</a>
        <a className="btn btn-ghost" href="#/install"><Icon name="external" size={15} /> Installation guide</a>
      </div>
      <details className="account-details">
        <summary>Self-hosting? Enable optional accounts</summary>
        <ol>
          <li>Create a Supabase project and enable Email magic-link sign-in.</li>
          <li>Add the deployed website URL to Auth → URL Configuration, including its path.</li>
          <li>Set the website build variables below. Use the public anon key only.</li>
          <li>Apply the SQL migration, deploy the <code>perfectiq-pair</code> Edge Function, and set its server-only <code>SUPABASE_SERVICE_ROLE_KEY</code> secret.</li>
        </ol>
        <div className="env-block">
          <code>VITE_SUPABASE_URL=</code>
          <code>VITE_SUPABASE_ANON_KEY=</code>
        </div>
        <p className="fine-print">Never put a service-role key in a VITE variable, website bundle, extension package or browser storage. Empty values intentionally leave sign-in disabled, and the extension works without an account either way.</p>
      </details>
    </section>
  );
}

function SignInPanel() {
  const { signInWithMagicLink, error } = useAuth();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setLocalError(null);
    setSentTo(null);
    try {
      await signInWithMagicLink(email);
      setSentTo(email.trim());
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : "The sign-in email could not be requested.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-card signin-card">
      <span className="eyebrow">Passwordless sign-in</span>
      <h2>Sign in with your email</h2>
      <p>PerfectIQ emails a secure magic link. There is no password to create or store.</p>
      {sentTo ? (
        <div className="notice notice-good" role="status">
          <Icon name="check" size={18} />
          <div><strong>Magic-link request accepted</strong><p>Check {sentTo} for the email, then open its link in this browser. Supabase accepted the request; delivery depends on the project's email provider.</p></div>
        </div>
      ) : (
        <form onSubmit={submit} className="auth-form">
          <label htmlFor="account-email">Email address</label>
          <div className="auth-form-row">
            <input
              id="account-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
              maxLength={254}
              disabled={busy}
            />
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? <Spinner size={15} /> : <Icon name="external" size={15} />}
              {busy ? "Sending…" : "Email sign-in link"}
            </button>
          </div>
        </form>
      )}
      {(localError || error) && <p className="form-error" role="alert">{localError || error}</p>}
      {sentTo && <button className="btn btn-ghost btn-sm" type="button" onClick={() => setSentTo(null)}>Use a different email</button>}
    </section>
  );
}

function downloadPairingNotes(code: PairingCode, email: string): void {
  const text = [
    "PerfectIQ extension pairing",
    `Account: ${email}`,
    `Pairing code: ${formatPairingCode(code.code)}`,
    `Expires: ${new Date(code.expiresAt).toISOString()}`,
    "",
    "1. Install PerfectIQ using the guide for your browser.",
    "2. Open the extension and choose Connect account.",
    "3. Enter this code before it expires.",
    "4. Each pairing code can be exchanged once. Generate a new code to retry.",
  ].join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "perfectiq-pairing.txt";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PairingPanel({ email }: { email: string }) {
  const { getAccessToken } = useAuth();
  const [pairing, setPairing] = useState<PairingCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (!pairing) return;
    const update = () => {
      const current = Date.now();
      setNow(current);
      if (current >= Date.parse(pairing.expiresAt)) {
        setPairing(null);
        setExpired(true);
      }
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [pairing]);

  const remaining = useMemo(() => {
    if (!pairing) return 0;
    return Math.max(0, Math.ceil((Date.parse(pairing.expiresAt) - now) / 1000));
  }, [pairing, now]);
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;

  async function generate() {
    setBusy(true);
    setError(null);
    setExpired(false);
    try {
      if (!supabaseConfig) throw new Error("Supabase is not configured.");
      const next = await requestPairingCode(supabaseConfig, getAccessToken);
      setPairing(next);
      setNow(Date.now());
    } catch (cause) {
      setPairing(null);
      setError(cause instanceof Error ? cause.message : "A pairing code could not be created.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-card pairing-card">
      <div className="card-heading">
        <div><span className="eyebrow">Extension pairing</span><h2>Connect this account</h2></div>
        <span className="badge badge-muted">10-minute code</span>
      </div>
      <p>Generate a code here, then enter it in the installed PerfectIQ extension. The server checks your session when the code is created.</p>
      {pairing ? (
        <div className="pairing-code-wrap">
          <div className="pairing-code" aria-label={`Pairing code ${formatPairingCode(pairing.code)}`}>{formatPairingCode(pairing.code)}</div>
          <div className="pairing-meta"><span>Expires in {minutes}:{String(seconds).padStart(2, "0")}</span><span>Single use</span></div>
          <div className="pairing-actions">
            <CopyButton text={pairing.code} label="Copy code" />
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => downloadPairingNotes(pairing, email)}><Icon name="download" size={14} /> Download instructions</button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => void generate()} disabled={busy}><Icon name="refresh" size={14} /> Refresh code</button>
          </div>
          <p className="fine-print">Refreshing invalidates the previous code. Keep this code private.</p>
        </div>
      ) : (
        <button className="btn btn-primary btn-lg" type="button" onClick={() => void generate()} disabled={busy}>
          {busy ? <Spinner size={16} /> : <Icon name="bolt" size={16} />}
          {busy ? "Creating code…" : "Generate pairing code"}
        </button>
      )}
      {expired && <p className="form-error" role="status">The previous code expired. Generate a new one.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="pairing-instructions">
        <article><span>01</span><div><strong>Install PerfectIQ</strong><p>Use the guide for Brave, Chrome, Helium, Arc, Edge or Firefox.</p></div></article>
        <article><span>02</span><div><strong>Open Connect account</strong><p>Open the installed extension and enter the code before its timer reaches zero.</p></div></article>
        <article><span>03</span><div><strong>Pair once</strong><p>A successful exchange returns the account and a device token to the extension. The code cannot be reused.</p></div></article>
      </div>
      <a className="text-link" href="#/install">Need the browser installation guide? <Icon name="external" size={13} /></a>
    </section>
  );
}

export default function AccountPage({ connect = false }: { connect?: boolean }) {
  const { configured, loading, user, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  return (
    <PublicLayout active={connect ? "connect" : "account"}>
      <section className="public-hero compact">
        <span className="eyebrow">{connect ? "Connect extension" : "Your account"}</span>
        <h1>
          {!configured ? (
            <>No account.<br /><span className="grad">No paywall. No expiry.</span></>
          ) : connect ? (
            <>Pair PerfectIQ<br /><span className="grad">with your account.</span></>
          ) : (
            <>Account and<br /><span className="grad">extension access.</span></>
          )}
        </h1>
        <p>
          {!configured
            ? "Everything PerfectIQ needs runs on your device. Downloads stay open, and the extension works with no sign-up at all."
            : "Accounts are optional here. Signing in only pairs a browser with this deployment; the extension and its panels work without it."}
        </p>
      </section>

      {loading ? (
        <div className="release-loading account-loading"><Spinner /> Restoring your session…</div>
      ) : !configured ? (
        <ConfigurationNotice />
      ) : !user ? (
        <SignInPanel />
      ) : (
        <div className="account-grid">
          <aside className="account-profile">
            <Avatar name={displayNameFromUser(user)} size={54} />
            <Badge tone="good" dot>Signed in</Badge>
            <h2>{displayNameFromUser(user)}</h2>
            <p>{user.email ?? "No email on this account"}</p>
            <div className="profile-actions">
              <a className="btn btn-ghost btn-sm" href="#/connect">Open connect page</a>
              <button className="btn btn-ghost btn-sm" type="button" disabled={signingOut} onClick={async () => { setSigningOut(true); await signOut(); setSigningOut(false); }}>
                {signingOut ? <Spinner size={13} /> : <Icon name="external" size={13} />} Sign out
              </button>
            </div>
          </aside>
          <PairingPanel key={user.id} email={user.email ?? ""} />
        </div>
      )}
    </PublicLayout>
  );
}
