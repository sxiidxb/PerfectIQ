import "./options.css";
import { createDeviceId, extensionAuthConfig, formatPairingCode } from "../../../shared/extensionAuth";
import { DOWNLOAD_PAGE, checkForUpdate } from "../updates";

const YT_KEY = "youtubeApiKey";
const MY_CHANNEL = "myChannel";
const AI_KEY = "geminiApiKey";
const AD_BLOCK = "piq:adBlockEnabled";

const input = document.getElementById("key") as HTMLInputElement;
const statusEl = document.getElementById("status") as HTMLElement;

const myChannel = document.getElementById("mychannel") as HTMLInputElement;
const chstatus = document.getElementById("chstatus") as HTMLElement;
const gkey = document.getElementById("gkey") as HTMLInputElement;
const gstatus = document.getElementById("gstatus") as HTMLElement;
const adBlock = document.getElementById("adblock") as HTMLInputElement;
const adStatus = document.getElementById("adstatus") as HTMLElement;
const pairCode = document.getElementById("paircode") as HTMLInputElement;
const pairStatus = document.getElementById("pairstatus") as HTMLElement;
const pairConnect = document.getElementById("pairconnect") as HTMLButtonElement;
const pairDisconnect = document.getElementById("pairdisconnect") as HTMLButtonElement;

function show(text: string, tone: "ok" | "err" | "muted" = "muted") {
  statusEl.textContent = text;
  statusEl.className = `options-status ${tone}`;
}

function showAi(text: string, tone: "ok" | "err" | "muted" = "muted") {
  gstatus.textContent = text;
  gstatus.className = `options-status ${tone}`;
}

function showChannel(text: string, tone: "ok" | "err" | "muted" = "muted") {
  chstatus.textContent = text;
  chstatus.className = `options-status ${tone}`;
}

function showAdBlock(text: string, tone: "ok" | "err" | "muted" = "muted") {
  adStatus.textContent = text;
  adStatus.className = `options-status ${tone}`;
}

function showPair(text: string, tone: "ok" | "err" | "muted" = "muted") {
  pairStatus.textContent = text;
  pairStatus.className = `options-status ${tone}`;
}

function markStep(id: "install" | "channel" | "key" | "pair", text: string, tone: "ok" | "muted"): void {
  const el = document.getElementById(`step-${id}`);
  if (!el) return;
  el.textContent = text;
  el.className = `options-status ${tone}`;
}

markStep("install", "installed and running", "ok");

void checkForUpdate().then((info) => {
  const note = document.getElementById("update-note");
  if (!note || !info?.updateAvailable) return;
  note.hidden = false;
  note.textContent = `Update available: PerfectIQ ${info.latest} (you have ${info.current}). `;
  const link = document.createElement("a");
  link.className = "options-link";
  link.href = DOWNLOAD_PAGE;
  link.target = "_blank";
  link.rel = "noreferrer";
  link.textContent = "Download the new ZIP ↗";
  note.append(link);
});

/* Your channel ------------------------------------------------------- */

chrome.storage.local.get([MY_CHANNEL], (items) => {
  const saved = String(items[MY_CHANNEL] ?? "");
  if (saved) {
    myChannel.value = saved;
    showChannel(`Saved — the studio opens ${saved} first.`, "ok");
    markStep("channel", saved, "ok");
  } else {
    showChannel("No channel saved yet — the studio opens a sample channel.", "muted");
  }
});

document.getElementById("chsave")?.addEventListener("click", () => {
  const value = myChannel.value.trim();
  if (!value) {
    showChannel("Paste your @handle, URL or channel ID first.", "err");
    return;
  }
  chrome.storage.local.set({ [MY_CHANNEL]: value }, () => {
    showChannel(`Saved. ${value} will open by default and be the “You” side of comparisons.`, "ok");
    markStep("channel", value, "ok");
  });
});

document.getElementById("chclear")?.addEventListener("click", () => {
  chrome.storage.local.set({ [MY_CHANNEL]: "" }, () => {
    myChannel.value = "";
    markStep("channel", "not set", "muted");
    showChannel("Removed.", "muted");
  });
});

myChannel.addEventListener("keydown", (event) => {
  if (event.key === "Enter") document.getElementById("chsave")?.click();
});

/* YouTube key -------------------------------------------------------- */

chrome.storage.local.get([YT_KEY], (items) => {
  const saved = String(items[YT_KEY] ?? "");
  if (saved) {
    input.value = saved;
    show("A key is saved. Live YouTube data is on.", "ok");
    markStep("key", "live data on", "ok");
  } else {
    show("No key saved — PerfectIQ is running on demo data.", "muted");
  }
});

document.getElementById("save")?.addEventListener("click", () => {
  const value = input.value.trim();
  if (!value) {
    show("Paste a YouTube Data API key first.", "err");
    return;
  }
  chrome.storage.local.set({ [YT_KEY]: value }, () => {
    show("Saved. Open YouTube or the studio to see live data.", "ok");
    markStep("key", "live data on", "ok");
  });
});

document.getElementById("clear")?.addEventListener("click", () => {
  chrome.storage.local.set({ [YT_KEY]: "" }, () => {
    input.value = "";
    markStep("key", "demo mode", "muted");
    show("Key removed — back to demo data.", "muted");
  });
});

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter") document.getElementById("save")?.click();
});

/* Google AI key ------------------------------------------------------ */

chrome.storage.local.get([AI_KEY], (items) => {
  const saved = String(items[AI_KEY] ?? "");
  if (saved) {
    gkey.value = saved;
    showAi("Gemini key saved — suggestions are written by Gemini when its free quota allows.", "ok");
  } else {
    showAi("No key — everything still works with the built-in free generators.", "muted");
  }
});

document.getElementById("gsave")?.addEventListener("click", () => {
  const value = gkey.value.trim();
  if (!value) {
    showAi("Paste a Google AI key first.", "err");
    return;
  }
  chrome.storage.local.set({ [AI_KEY]: value }, () => {
    showAi("Saved. Suggestions can use Gemini; thumbnails always use the free keyless engine.", "ok");
  });
});

document.getElementById("gclear")?.addEventListener("click", () => {
  chrome.storage.local.set({ [AI_KEY]: "" }, () => {
    gkey.value = "";
    showAi("Google AI key removed.", "muted");
  });
});

gkey.addEventListener("keydown", (event) => {
  if (event.key === "Enter") document.getElementById("gsave")?.click();
});

/* YouTube ad blocker ------------------------------------------------- */

chrome.storage.local.get([AD_BLOCK], (items) => {
  adBlock.checked = typeof items[AD_BLOCK] === "boolean" ? items[AD_BLOCK] : true;
  showAdBlock(adBlock.checked ? "Ad blocking is on for YouTube." : "Ad blocking is off for YouTube.", "muted");
});

adBlock.addEventListener("change", () => {
  const enabled = adBlock.checked;
  chrome.storage.local.set({ [AD_BLOCK]: enabled }, () => {
    if (chrome.runtime.lastError) {
      adBlock.checked = !enabled;
      showAdBlock("The setting could not be saved.", "err");
      return;
    }
    showAdBlock(`Ad blocking ${enabled ? "enabled" : "disabled"} for YouTube.`, "ok");
  });
});

/* Account pairing ---------------------------------------------------- */

let paired = false;
let deviceId = "";
let currentAccount: { email: string; deviceLabel: string | null; pairedAt: number | null } | null = null;

const deviceKeyEl = document.getElementById("devicekey") as HTMLElement;
const deviceMeta = document.getElementById("devicemeta") as HTMLElement;
const deviceCopy = document.getElementById("devicecopy") as HTMLButtonElement;
const deviceStatus = document.getElementById("devicestatus") as HTMLElement;

function showDevice(text: string, tone: "ok" | "err" | "muted" = "muted"): void {
  deviceStatus.textContent = text;
  deviceStatus.className = `options-status ${tone}`;
}

function shortDeviceKey(value: string): string {
  if (!value) return "…";
  return value.length > 22 ? `${value.slice(0, 14)}…${value.slice(-4)}` : value;
}

function renderDevice(): void {
  deviceKeyEl.textContent = shortDeviceKey(deviceId);
  deviceKeyEl.title = deviceId || "Created the first time this extension runs";
  deviceCopy.disabled = !deviceId;
  if (currentAccount) {
    const name = currentAccount.deviceLabel || "This device";
    const pairedOn = currentAccount.pairedAt ? new Date(currentAccount.pairedAt).toLocaleDateString() : "";
    deviceMeta.textContent = pairedOn ? `${name} · paired ${pairedOn}` : name;
  } else {
    deviceMeta.textContent = "Not connected — this key belongs to this browser alone.";
  }
}

function applyAccount(value: unknown): void {
  const account = value && typeof value === "object" ? value as Record<string, unknown> : null;
  const email = typeof account?.email === "string" ? account.email.trim() : "";
  const label = typeof account?.deviceLabel === "string" ? account.deviceLabel.trim().slice(0, 48) : "";
  const pairedAt = typeof account?.pairedAt === "number" && Number.isFinite(account.pairedAt) ? account.pairedAt : null;
  currentAccount = email ? { email, deviceLabel: label || null, pairedAt } : null;
  paired = Boolean(email);
  pairConnect.hidden = paired;
  pairDisconnect.hidden = !paired;
  pairCode.disabled = paired || !extensionAuthConfig;
  if (paired) {
    showPair(`Connected as ${email}.`, "ok");
    markStep("pair", email, "ok");
  } else {
    markStep("pair", "optional · not connected", "muted");
  }
  renderDevice();
}

chrome.storage.local.get(["piq:account", "piq:deviceId"], (items) => {
  const storedId = typeof items["piq:deviceId"] === "string" ? items["piq:deviceId"] : "";
  const useStored = /^[A-Za-z0-9._:-]{8,128}$/.test(storedId);
  deviceId = useStored ? storedId : createDeviceId();
  const finish = (): void => {
    applyAccount(items["piq:account"]);
    if (!paired) {
      if (!extensionAuthConfig) {
        pairConnect.disabled = true;
        markStep("pair", "optional · not configured", "muted");
        showPair("Account pairing is not configured in this build. Everything here works without it.", "muted");
      } else {
        showPair("Optional: generate a code on the PerfectIQ website for this device, then enter it here. Every device has its own code.", "muted");
      }
    }
  };
  if (useStored) finish();
  else chrome.storage.local.set({ "piq:deviceId": deviceId }, finish);
});

deviceCopy.addEventListener("click", async () => {
  if (!deviceId) return;
  if (!navigator.clipboard) {
    showDevice("Clipboard is unavailable here — select the key and copy it manually.", "err");
    return;
  }
  try {
    await navigator.clipboard.writeText(deviceId);
    showDevice("Device key copied. It identifies this browser; it is not a pairing code.", "ok");
  } catch {
    showDevice("Clipboard is blocked — select the key and copy it manually.", "err");
  }
});

pairCode.addEventListener("input", () => {
  pairCode.value = formatPairingCode(pairCode.value).slice(0, 11);
});

pairConnect.addEventListener("click", () => {
  const code = pairCode.value.trim();
  if (code.replace(/\s/g, "").length !== 10) {
    showPair("Enter the 10-character pairing code from the website.", "err");
    return;
  }
  pairConnect.disabled = true;
  pairConnect.textContent = "Connecting…";
  chrome.runtime.sendMessage({ type: "piq:pair", code }, (response) => {
    const error = chrome.runtime.lastError;
    const result = response as { data?: { email?: unknown }; error?: unknown } | undefined;
    pairConnect.disabled = false;
    pairConnect.textContent = "Connect account";
    if (error || result?.error) {
      showPair(typeof result?.error === "string" ? result.error : error?.message ?? "The account could not be connected.", "err");
      return;
    }
    const account = result?.data && typeof result.data === "object" ? result.data as Record<string, unknown> : null;
    if (!account || typeof account.email !== "string" || !account.email) {
      showPair("The pairing service returned an invalid account.", "err");
      return;
    }
    pairCode.value = "";
    applyAccount(account);
    showDevice("Pairing code used. This device's key stays the same; keep it private.", "ok");
  });
});

pairDisconnect.addEventListener("click", () => {
  pairDisconnect.disabled = true;
  chrome.runtime.sendMessage({ type: "piq:unpair" }, () => {
    const error = chrome.runtime.lastError;
    pairDisconnect.disabled = false;
    if (error) {
      showPair(error.message ?? "The account could not be disconnected.", "err");
      return;
    }
    applyAccount(null);
    showPair("Account disconnected. This device keeps its own key and everything still works.", "muted");
  });
});
