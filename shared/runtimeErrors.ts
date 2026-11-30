/**
 * Chrome reports "Extension context invalidated." when a content script keeps
 * running after the extension was reloaded, updated or disabled. The page has
 * to be reloaded before that tab can talk to the worker again, so the UI needs
 * to recognise it instead of printing the raw API error.
 */
const CONTEXT_LOST = [
  "extension context invalidated",
  "receiving end does not exist",
  "the message port closed before a response was received",
];

export function isExtensionContextLost(value: unknown): boolean {
  const message = (value instanceof Error ? value.message : String(value ?? "")).toLowerCase();
  if (!message) return false;
  return CONTEXT_LOST.some((pattern) => message.includes(pattern));
}
