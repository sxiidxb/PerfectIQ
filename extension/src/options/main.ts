import "./options.css";
import { extensionAuthConfig, formatPairingCode } from "../../../shared/extensionAuth";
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

function setPaired(value: boolean, email = ""): void {
  paired = value;
  pairConnect.hidden = value;
  pairDisconnect.hidden = !value;
  pairCode.disabled = value || !extensionAuthConfig;
  if (value) {
    showPair(`Connected as ${email}.`, "ok");
    markStep("pair", email, "ok");
  } else {
    markStep("pair", "optional · not connected", "muted");
  }
}

chrome.storage.local.get(["piq:account"], (items) => {
  const account = items["piq:account"] as { email?: unknown } | undefined;
  const email = typeof account?.email === "string" ? account.email : "";
  setPaired(Boolean(email), email);
  if (!paired) {
    if (!extensionAuthConfig) {
      pairConnect.disabled = true;
      markStep("pair", "optional · not configured", "muted");
      showPair("Account pairing is not configured in this build yet.", "muted");
    } else {
      showPair("Generate a code on the PerfectIQ website for this device, then enter it here. Every device has its own code.", "muted");
    }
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
    const email = typeof result?.data?.email === "string" ? result.data.email : "";
    if (!email) {
      showPair("The pairing service returned an invalid account.", "err");
      return;
    }
    pairCode.value = "";
    setPaired(true, email);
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
    setPaired(false);
    showPair("Account disconnected.", "muted");
  });
});
