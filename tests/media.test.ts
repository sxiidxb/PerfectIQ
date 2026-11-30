import assert from "node:assert/strict";
import test from "node:test";
import {
  downloadExtension,
  isAllowedMediaUrl,
  parsePlayerResponse,
  parsePlayerResponseScript,
  safeDownloadFilename,
} from "../shared/media.ts";

function mediaUrl(path: string): string {
  return `https://rr1---sn-test.googlevideo.com/${path}`;
}

function playerResponse() {
  return {
    videoDetails: {
      videoId: "abc123XYZ",
      title: "Parser test video",
      author: "Test Creator",
      lengthSeconds: "125",
    },
    microformat: {
      playerMicroformatRenderer: {
        title: { simpleText: "Microformat title" },
        author: { simpleText: "Microformat author" },
        lengthSeconds: "999",
      },
    },
    streamingData: {
      formats: [
        {
          itag: 18,
          mimeType: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
          qualityLabel: "360p",
          bitrate: "500000",
          width: "640",
          height: "360",
          url: mediaUrl("videoplayback?progressive=1"),
          contentLength: "1234",
        },
      ],
      adaptiveFormats: [
        {
          itag: 140,
          mimeType: 'audio/mp4; codecs="mp4a.40.2"',
          audioQuality: "AUDIO_QUALITY_MEDIUM",
          bitrate: 128000,
          url: mediaUrl("videoplayback?audio=140"),
        },
        {
          itag: 251,
          mimeType: "audio/webm",
          audioQuality: "AUDIO_QUALITY_HIGH",
          bitrate: 160000,
          url: mediaUrl("videoplayback?audio=251"),
        },
        {
          itag: 137,
          mimeType: 'video/mp4; codecs="avc1.640028"',
          qualityLabel: "1080p",
          bitrate: 4500000,
          width: 1920,
          height: 1080,
          url: mediaUrl("videoplayback?video=137"),
        },
        {
          itag: 136,
          mimeType: 'video/mp4; codecs="avc1.4d401f"',
          qualityLabel: "720p",
          bitrate: 2500000,
          width: 1280,
          height: 720,
          url: mediaUrl("videoplayback?video=136"),
        },
        {
          itag: 137,
          mimeType: "video/webm",
          qualityLabel: "2160p",
          bitrate: 9000000,
          width: 3840,
          height: 2160,
          url: mediaUrl("videoplayback?duplicate=137"),
        },
      ],
    },
  };
}

test("parses metadata, classifies progressive and adaptive formats, sorts, and deduplicates", () => {
  const media = parsePlayerResponse(playerResponse());
  assert.ok(media);
  assert.equal(media.videoId, "abc123XYZ");
  assert.equal(media.title, "Parser test video");
  assert.equal(media.author, "Test Creator");
  assert.equal(media.durationSeconds, 125);
  assert.deepEqual(media.formats.map((format) => format.itag), ["137", "136", "18", "251", "140"]);

  const progressive = media.formats.find((format) => format.itag === "18");
  assert.ok(progressive);
  assert.equal(progressive.kind, "video");
  assert.equal(progressive.hasAudio, true);
  assert.equal(progressive.hasVideo, true);
  assert.equal(progressive.label, "360p");
  assert.equal(progressive.contentLength, 1234);

  const audio = media.formats.find((format) => format.itag === "251");
  assert.ok(audio);
  assert.equal(audio.kind, "audio");
  assert.equal(audio.hasAudio, true);
  assert.equal(audio.hasVideo, false);
  assert.equal(audio.label, "AUDIO_QUALITY_HIGH");

  const videoOnly = media.formats.find((format) => format.itag === "137");
  assert.ok(videoOnly);
  assert.equal(videoOnly.kind, "video");
  assert.equal(videoOnly.hasAudio, false);
  assert.equal(videoOnly.hasVideo, true);
});

test("skips DRM, missing URLs, ciphered-only entries, SABR-only entries, and unsafe URLs", () => {
  const valid = {
    itag: 18,
    mimeType: "video/mp4",
    qualityLabel: "360p",
    bitrate: 500000,
    width: 640,
    height: 360,
    url: mediaUrl("videoplayback?valid=1"),
    contentLength: "not-a-number",
  };
  const media = parsePlayerResponse({
    videoDetails: { videoId: "safe", title: "Safe", author: "Creator", lengthSeconds: 10 },
    streamingData: {
      formats: [valid],
      adaptiveFormats: [
        { ...valid, itag: 137, drmFamilies: ["WIDEVINE"], url: mediaUrl("drm") },
        { ...valid, itag: 138, drmParams: { licenseUrl: "https://example.com/license" } },
        { itag: 139, mimeType: "video/mp4", qualityLabel: "720p" },
        {
          itag: 140,
          mimeType: "audio/mp4",
          cipher: "s=sig&sparams=signature",
          signatureCipher: "s=sig&url=https%3A%2F%2Fexample.com",
        },
        { itag: 141, mimeType: "audio/mp4", serverAbrStreamingUrl: mediaUrl("sabr") },
        { ...valid, itag: 142, url: "http://rr1.googlevideo.com/videoplayback" },
        { ...valid, itag: 143, url: "https://googlevideo.com.example.com/videoplayback" },
        { ...valid, itag: 144, url: "https://example.com/videoplayback" },
      ],
      storyboards: [{ url: mediaUrl("storyboard"), templateUrl: "%s" }],
    },
  });

  assert.ok(media);
  assert.deepEqual(media.formats.map((format) => format.itag), ["18"]);
  assert.equal("contentLength" in media.formats[0]!, false);
});

test("falls back to microformat title, author, and duration", () => {
  const media = parsePlayerResponse({
    videoId: "fallback",
    microformat: {
      playerMicroformatRenderer: {
        title: { runs: [{ text: "Microformat " }, { text: "title" }] },
        author: { simpleText: "Microformat author" },
        ownerChannelName: "Owner fallback",
        lengthSeconds: "42",
      },
    },
    streamingData: {
      adaptiveFormats: [
        {
          itag: 140,
          mimeType: "audio/mp4",
          bitrate: "128000",
          url: mediaUrl("audio"),
        },
      ],
    },
  });

  assert.ok(media);
  assert.equal(media.videoId, "fallback");
  assert.equal(media.title, "Microformat title");
  assert.equal(media.author, "Microformat author");
  assert.equal(media.durationSeconds, 42);
});

test("extracts a balanced player response assignment without evaluating script", () => {
  const response = playerResponse();
  response.videoDetails.title = 'Braces } { and "quotes" \\ path';
  const script = `
    <script>
      var noise = "ytInitialPlayerResponse = {not valid JSON}";
      var ytInitialPlayerResponse = {broken};
      window["ytInitialPlayerResponse"] = ${JSON.stringify(response)};
    </script>
  `;
  const media = parsePlayerResponseScript(script);
  assert.ok(media);
  assert.equal(media.videoId, "abc123XYZ");
  assert.equal(media.title, 'Braces } { and "quotes" \\ path');
});

test("returns null for malformed responses and scripts", () => {
  assert.equal(parsePlayerResponse(null), null);
  assert.equal(parsePlayerResponse([]), null);
  assert.equal(parsePlayerResponse({}), null);
  assert.equal(parsePlayerResponse({ streamingData: { formats: [] } }), null);
  assert.equal(parsePlayerResponseScript("<script>var ytInitialPlayerResponse = {broken};</script>"), null);
  assert.equal(parsePlayerResponseScript("<html>No player response</html>"), null);
});

test("creates portable sanitized download filenames", () => {
  const sanitized = safeDownloadFilename(' ../../CON: "Live"? ', "video", "1080p/60");
  assert.equal(sanitized, "CON Live [1080p 60].mp4");
  assert.doesNotMatch(sanitized, /[<>:"/\\|?*\u0000-\u001f\u007f]/);
  assert.equal(safeDownloadFilename("CON", "audio", ""), "_CON.m4a");
  assert.equal(safeDownloadFilename("...", "video", ""), "youtube.mp4");
  assert.ok(safeDownloadFilename("x".repeat(500), "audio", "high").length <= 180);
});

test("download filenames follow the stream's real container", () => {
  assert.equal(downloadExtension("video", "video/mp4; codecs=\"avc1\""), "mp4");
  assert.equal(downloadExtension("video", "video/webm; codecs=\"vp9\""), "webm");
  assert.equal(downloadExtension("audio", "audio/mp4; codecs=\"mp4a\""), "m4a");
  assert.equal(downloadExtension("audio", "audio/webm; codecs=\"opus\""), "weba");
  assert.equal(safeDownloadFilename("Title", "video", "720p", "webm"), "Title [720p].webm");
  assert.equal(safeDownloadFilename("Title", "audio", "high", "weba"), "Title [high].weba");
  assert.equal(safeDownloadFilename("Title", "video", "720p", "mp4.exe"), "Title [720p].mp4");
});

test("allows only HTTPS googlevideo hosts and subdomains", () => {
  assert.equal(isAllowedMediaUrl("https://googlevideo.com/videoplayback"), true);
  assert.equal(isAllowedMediaUrl("https://RR1---SN-TEST.GOOGLEVIDEO.COM:443/videoplayback?x=1"), true);
  assert.equal(isAllowedMediaUrl("http://rr1.googlevideo.com/videoplayback"), false);
  assert.equal(isAllowedMediaUrl("https://googlevideo.com.example.com/videoplayback"), false);
  assert.equal(isAllowedMediaUrl("https://notgooglevideo.com/videoplayback"), false);
  assert.equal(isAllowedMediaUrl("https://user:pass@rr1.googlevideo.com/videoplayback"), false);
  assert.equal(isAllowedMediaUrl("https://rr1.googlevideo.com:8443/videoplayback"), false);
  assert.equal(isAllowedMediaUrl("not a url"), false);
});
