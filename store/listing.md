# PerfectIQ — store submission pack

Everything needed to submit the current build to the Chrome Web Store, Microsoft Edge Add-ons and Mozilla Add-ons (AMO). Nothing here is auto-published; each store needs an owner account.

## Build artifacts

```
bun run package:ext && bun run build
```

- `dist-extension/` — Chromium unpacked build (load-unpacked testing)
- `dist-firefox/` — Firefox build
- `public/downloads/perfectiq-chromium.zip` — Chrome / Edge upload
- `public/downloads/perfectiq-firefox.zip` — AMO source upload (unsigned)
- `public/downloads/release.json` — version, sizes, SHA-256

Manifest: `manifest_version: 3`, permissions `storage`, `tabs`, `contextMenus`, `downloads`, `declarativeNetRequest`, hosts `googleapis.com`, `youtube.com`, `googlevideo.com`, optional `*.supabase.co`. No remote code, no `eval`, no bundled analytics.

## Listing copy

**Name** (45 char max): `PerfectIQ — YouTube Growth Studio`

**Short description** (132 char max):
`Free YouTube analytics, keyword research, SEO scorecards, Shorts insights and AI coaching inside YouTube and Studio. No paywall.`

**Detailed description**

```
PerfectIQ puts the analysis creators actually need directly on YouTube, without a subscription.

ON YOUTUBE
• Channel stats with estimated monthly earnings and channel alternatives matched by shared topics
• Watch sidebar with a score gauge, views-per-hour, outlier vs. your recent median, and a changes timeline for title and thumbnail edits
• Keywords tab: demand, competition, opportunity and related terms for the video's topic
• Feed badges that rank videos by views per hour
• Video filters, transcript and summary, and video/audio download for the media the page already loaded
• Shorts scorecard docked beside the player
• Unlimited watchlist with local desktop alerts when a competitor uploads

IN YOUTUBE STUDIO
• SEO scorecard while you edit a title, description and tags
• Publish checklist, title and thumbnail A/B tracking, keyword and trending helpers
• One tab row, no duplicated widgets

IN THE WEB STUDIO
• Dashboard, competitors, keyword research, creator fit, title DNA, thumbnails, trends and the idea engine
• AI Coach that always answers: model-written when you add a free Google AI key, otherwise a local evidence-backed plan

PRIVACY
Public YouTube data only. Settings and view snapshots stay in your browser. No analytics SDKs, no ad profiles, no selling data.

PerfectIQ is independent and not affiliated with YouTube or Google.
```

**Category:** Productivity
**Language:** English
**Privacy policy:** https://perfectiq.us.ci/#/privacy
**Homepage:** https://perfectiq.us.ci/
**Support:** https://perfectiq.us.ci/#/help

## Single purpose statement

`PerfectIQ analyses public YouTube channel and video data and shows growth recommendations alongside the YouTube pages a creator is already using.`

## Permission justifications

| Permission | Justification text |
| --- | --- |
| `storage` | Saves the user's settings, saved channel, onboarding state and local view snapshots used by the changes timeline. |
| `tabs` | Reads the active tab URL to decide which video or channel the popup and panel should analyse. |
| `contextMenus` | Adds Download video / Download audio entries to the YouTube right-click menu. |
| `downloads` | Starts a media download only after the user selects a quality. |
| `declarativeNetRequest` | Applies optional YouTube ad-block rules that the user can disable in settings. |
| `alarms` | Runs the hourly local check for channels on the user's watchlist. Nothing is scheduled on a server. |
| `notifications` | Shows a desktop alert when a watched channel uploads. |
| `host: youtube.com` | Injects the statistics cards, scorecards and Studio helpers onto YouTube and Studio pages. |
| `host: googleapis.com` | Calls the YouTube Data API (and Gemini only when the user adds a key) directly from the browser. |
| `host: googlevideo.com` | Verifies that a media stream belongs to a YouTube media host before offering a download. |
| `optional_host: *.supabase.co` | Optional account pairing, requested only if the user connects an account. |

## Data-use answers (Chrome Web Store privacy tab)

- Does the extension collect personally identifiable information? **No** (optional account pairing stores an email on the project's own server; disclose if you enable pairing in the store build).
- Health, financial, authentication, personal communications, location, web history: **No**.
- User activity: **No** (public video metrics are not user activity).
- Website content: **No** beyond the current YouTube URL needed for context.
- Sold to third parties: **No**.
- Used for purposes unrelated to the single purpose: **No**.
- Used to determine creditworthiness: **No**.

## Screenshot checklist (1280×800 or 640×400)

1. Watch page with panel docked: score gauge, tabs, chart
2. Keywords tab with volume / competition / opportunity and related terms
3. Channel page card with estimated earnings and channel alternatives
4. Studio SEO scorecard with publish checklist
5. Shorts scorecard beside the player
6. Popup overview
7. Download page with both archives
8. Diagnose report (optional, shows support quality)

## Submission steps (owner actions, not automated)

1. **Chrome Web Store** — register a developer account (one-off $5), upload `perfectiq-chromium.zip`, paste the listing and justifications, add screenshots, submit for review.
2. **Microsoft Edge Add-ons** — free Partner Center account, reuse the same ZIP and listing.
3. **Mozilla AMO** — free account; upload `dist-firefox/` as a ZIP plus source, request signing. Signed XPI replaces the temporary-install instructions.
4. After approval, update the download page copy from "load unpacked" to the store links and keep the ZIP as a fallback.

## Known review risks

- `declarativeNetRequest` ad blocking is unrelated to analytics: ship a store build with the ad-block feature removed or clearly optional, and explain it in the justification.
- Media download of streams the page already loaded can conflict with YouTube's Terms; consider disabling it in the store build.
- The extension needs a user-supplied YouTube API key unless a hosted proxy is deployed. Store reviewers will hit demo mode; include reviewer instructions with a demo channel and note that live data requires the key.

## Automated checks before upload

`bun run ci` → typecheck, unit tests, extension packaging, web build. Then `bun run publish:pages` for the site.
