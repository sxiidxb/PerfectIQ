import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTranscriptBundle,
  captionJsonUrl,
  extractCaptionTracks,
  parseTranscriptJson3,
  parseTranscriptXml,
} from "../shared/transcript.ts";
import type { TranscriptSegment } from "../shared/transcript.ts";

function playerResponse(captionTracks: unknown[]): unknown {
  return { captionTracks: { playerCaptionsTracklistRenderer: { captionTracks } } };
}

test("caption extraction keeps only trusted HTTPS timedtext tracks", () => {
  const englishUrl = "https://www.youtube.com/api/timedtext?v=video-1&lang=en&fmt=srv3";
  const forcedUrl = "https://www.youtube-nocookie.com/api/timedtext?v=video-1&lang=fr";
  const tracks = extractCaptionTracks(playerResponse([
    {
      baseUrl: englishUrl,
      languageCode: "en",
      name: { runs: [{ text: "English" }] },
      kind: "asr",
      isTranslatable: true,
    },
    {
      baseUrl: forcedUrl,
      languageCode: "fr",
      name: { simpleText: "French (forced)" },
      kind: "forced",
      isTranslatable: false,
    },
    { baseUrl: "http://www.youtube.com/api/timedtext?v=bad", languageCode: "en", name: "HTTP" },
    { baseUrl: "https://www.youtube.com.evil.test/api/timedtext?v=bad", languageCode: "en", name: "Suffix" },
    { baseUrl: "https://www.youtube.com/watch?v=bad", languageCode: "en", name: "Wrong path" },
    { baseUrl: "https://user:pass@www.youtube.com/api/timedtext?v=bad", languageCode: "en", name: "Credentials" },
    { baseUrl: "https://www.youtube.com:8443/api/timedtext?v=bad", languageCode: "en", name: "Port" },
    { baseUrl: "javascript:alert(1)", languageCode: "en", name: "Script" },
    { baseUrl: "/api/timedtext?v=bad", languageCode: "en", name: "Relative" },
    { baseUrl: englishUrl, languageCode: "en", name: "" },
    { baseUrl: englishUrl, languageCode: "not valid", name: "Bad code" },
    null,
  ]));

  assert.deepEqual(tracks, [
    {
      baseUrl: englishUrl,
      languageCode: "en",
      languageName: "English",
      kind: "asr",
      isTranslatable: true,
    },
    {
      baseUrl: forcedUrl,
      languageCode: "fr",
      languageName: "French (forced)",
      kind: "forced",
      isTranslatable: false,
    },
  ]);
  assert.deepEqual(extractCaptionTracks(null), []);
  assert.deepEqual(extractCaptionTracks({ captionTracks: {} }), []);
});

test("caption extraction accepts YouTube's captions player-response shape", () => {
  const baseUrl = "https://www.youtube.com/api/timedtext?v=real-shape&lang=en";
  const tracks = extractCaptionTracks({
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [{
          baseUrl,
          languageCode: "en",
          name: { simpleText: "English" },
          kind: "asr",
          isTranslatable: true,
        }],
      },
    },
  });
  assert.deepEqual(tracks, [{
    baseUrl,
    languageCode: "en",
    languageName: "English",
    kind: "asr",
    isTranslatable: true,
  }]);
});

test("caption JSON URLs replace fmt without dropping existing parameters", () => {
  const track = {
    baseUrl: "https://www.youtube.com/api/timedtext?v=abc&lang=en&fmt=srv3&x=1&x=2",
    languageCode: "en",
    languageName: "English",
    isTranslatable: false,
  };
  const result = new URL(captionJsonUrl(track));
  assert.equal(result.protocol, "https:");
  assert.equal(result.pathname, "/api/timedtext");
  assert.equal(result.searchParams.get("v"), "abc");
  assert.equal(result.searchParams.get("lang"), "en");
  assert.equal(result.searchParams.get("x"), "1");
  assert.equal(result.searchParams.getAll("x").join("|"), "1|2");
  assert.equal(result.searchParams.getAll("fmt").join("|"), "json3");
  assert.equal(track.baseUrl.includes("fmt=srv3"), true);
  assert.equal(captionJsonUrl({ ...track, baseUrl: "https://evil.test/api/timedtext" }), "");
});

test("JSON3 parsing decodes text and merges adjacent duplicate continuations", () => {
  const segments = parseTranscriptJson3({
    events: [
      { tStartMs: 1000, dDurationMs: 500, segs: [{ utf8: "Hello " }, { utf8: "&amp; welcome\n" }] },
      { tStartMs: 1400, dDurationMs: 600, segs: [{ utf8: "welcome" }] },
      { tStartMs: 3500, dDurationMs: 1000, segs: [{ utf8: "Next line." }] },
      { tStartMs: 5000, dDurationMs: 0, segs: [{ utf8: "\n" }] },
      { tStartMs: -1, dDurationMs: 100, segs: [{ utf8: "Invalid" }] },
      { tStartMs: 6000, dDurationMs: 100, segs: "not an array" },
    ],
  });

  assert.deepEqual(segments, [
    { start: 1, duration: 1, text: "Hello & welcome" },
    { start: 3.5, duration: 1, text: "Next line." },
  ]);
  assert.deepEqual(parseTranscriptJson3({ events: [] }), []);
  assert.deepEqual(parseTranscriptJson3("garbage"), []);
});

test("JSON3 parsing joins lowercase continuation lines and sorts events", () => {
  const segments = parseTranscriptJson3({
    events: [
      { tStartMs: 2000, dDurationMs: 500, segs: [{ utf8: "world" }] },
      { tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: "Hello" }] },
    ],
  });
  assert.deepEqual(segments, [{ start: 0, duration: 2.5, text: "Hello world" }]);
});

test("XML parsing supports numeric and clock timestamps and strips markup safely", () => {
  const segments = parseTranscriptXml(`
    <?xml version="1.0" encoding="utf-8"?>
    <transcript>
      <text start="1.5" dur="2.25">Tom &amp; Jerry<br/> <b>together</b></text>
      <text start="00:00:05,000" dur="1:02.5">Next &#39;line&#39; &quot;quoted&quot;</text>
      <text start="bad" dur="1">Ignored</text>
      <text start="8" dur="0.5">   </text>
    </transcript>
  `);

  assert.deepEqual(segments, [
    { start: 1.5, duration: 2.25, text: "Tom & Jerry together" },
    { start: 5, duration: 62.5, text: "Next 'line' \"quoted\"" },
  ]);
  assert.deepEqual(parseTranscriptXml("not xml"), []);
  assert.deepEqual(parseTranscriptXml("<!DOCTYPE transcript [<!ENTITY x 'bad'>]><transcript/>"), []);
});

test("SRT and VTT use rounded, non-overlapping-looking cue timestamps", () => {
  const segments: TranscriptSegment[] = [
    { start: 0, duration: 1.2344, text: "Hello" },
    { start: 3661.789, duration: 2.211, text: "A & B < C" },
    { start: 4000, duration: 0, text: "Instant" },
  ];
  const bundle = buildTranscriptBundle(segments, "Timestamp test");

  assert.equal(
    bundle.srt,
    "1\n00:00:00,000 --> 00:00:01,234\nHello\n\n" +
      "2\n01:01:01,789 --> 01:01:04,000\nA & B < C\n\n" +
      "3\n01:06:40,000 --> 01:06:40,001\nInstant\n",
  );
  assert.equal(
    bundle.vtt,
    "WEBVTT\n\n00:00:00.000 --> 00:00:01.234\nHello\n\n" +
      "01:01:01.789 --> 01:01:04.000\nA &amp; B &lt; C\n\n" +
      "01:06:40.000 --> 01:06:40.001\nInstant\n",
  );
});

test("summary and keywords are deterministic extractive outputs", () => {
  const segments: TranscriptSegment[] = [
    { start: 0, duration: 4, text: "Solar panels convert sunlight into electricity." },
    { start: 4, duration: 4, text: "Batteries store electricity for later use." },
    { start: 8, duration: 4, text: "Solar panels reduce electricity bills." },
    { start: 12, duration: 4, text: "The inverter converts direct current into alternating current." },
    { start: 16, duration: 4, text: "Regular maintenance improves solar panel efficiency." },
    { start: 20, duration: 4, text: "Subscribe for more solar energy tips." },
  ];
  const first = buildTranscriptBundle(segments, "Solar guide");
  const second = buildTranscriptBundle(segments, "Solar guide");

  assert.deepEqual(first, second);
  assert.equal(first.generatedLocally, true);
  assert.ok(first.summary.length > 0 && first.summary.length <= 5);
  assert.equal(first.summary[0], "Solar panels convert sunlight into electricity.");
  assert.ok(first.summary.every((sentence) => first.text.includes(sentence)));
  assert.ok(first.keywords.includes("solar"));
  assert.ok(first.keywords.includes("electricity"));
  assert.ok(first.insights.some((insight) => insight.id === "pacing"));
  assert.ok(first.insights.some((insight) => insight.id === "cta"));
});

test("FAQs are derived only from explicit transcript statements", () => {
  const sentences = [
    "A cache is a temporary store for frequently used data.",
    "We use caching because it reduces repeated work.",
    "To improve retention, ask viewers a specific question.",
    "You can improve retention by asking a specific question.",
    "What should you do next?",
    "Keep the first ten seconds focused on the main topic.",
  ];
  const bundle = buildTranscriptBundle(
    sentences.map((text, index) => ({ start: index * 5, duration: 5, text })),
    "Invented moon lasers",
  );

  assert.ok(bundle.faqs.length > 0 && bundle.faqs.length <= 5);
  assert.ok(bundle.faqs.some((faq) => faq.question === "What is a cache?"));
  assert.ok(bundle.faqs.some((faq) => faq.question === "Why do we use caching?"));
  assert.ok(bundle.faqs.some((faq) => faq.question === "How can you improve retention?"));
  for (const faq of bundle.faqs) {
    assert.ok(sentences.includes(faq.answer), `Ungrounded answer: ${faq.answer}`);
    assert.equal(faq.answer.includes("moon lasers"), false);
  }
});

test("empty and garbage input produce safe empty bundles", () => {
  const empty = buildTranscriptBundle([], "Empty");
  assert.deepEqual(empty, {
    segments: [],
    text: "",
    srt: "",
    vtt: "WEBVTT\n",
    summary: [],
    insights: [{ id: "coverage", title: "No transcript", detail: "No usable caption segments were found.", tone: "warn" }],
    faqs: [],
    keywords: [],
    language: "en",
    generatedLocally: true,
  });

  const garbage = buildTranscriptBundle([
    { start: -1, duration: 2, text: "Negative time" },
    { start: Number.NaN, duration: 2, text: "Not a number" },
    { start: 0, duration: 2, text: "   " },
  ], "Garbage", "");
  assert.deepEqual(garbage.segments, []);
  assert.equal(garbage.language, "en");

  const short = buildTranscriptBundle([{ start: 0, duration: 1, text: "Hello there." }], "Short", "fr");
  assert.equal(short.text, "Hello there.");
  assert.deepEqual(short.summary, ["Hello there."]);
  assert.deepEqual(short.faqs, []);
  assert.equal(short.language, "fr");
});

test("caption markup is returned as plain strings rather than HTML", () => {
  const bundle = buildTranscriptBundle([
    { start: 0, duration: 2, text: "<script>alert(1)</script> Safe &amp; plain <b>text</b>" },
  ], "<img src=x onerror=alert(1)>");
  assert.equal(bundle.text, "alert(1) Safe & plain text");
  assert.equal(bundle.srt.includes("<script>"), false);
  assert.equal(bundle.vtt.includes("<script>"), false);
  assert.equal(bundle.insights.find((insight) => insight.id === "topics")?.detail.includes("<img"), false);
});
