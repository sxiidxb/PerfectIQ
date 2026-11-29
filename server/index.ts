import { Hono } from "hono";
import { cors } from "hono/cors";
import { serveStatic } from "hono/bun";
import { existsSync } from "node:fs";
import {
  compareChannels,
  getChannel,
  getChannelVideos,
  getKeywordReport,
  getTrending,
  status,
} from "./data";
import { HttpError } from "./youtube";
import { generatedMediaRoutes } from "./generated";

const app = new Hono();

app.use("/api/*", cors());

app.get("/api/status", (c) => c.json(status()));

app.get("/api/channel", async (c) => {
  const channel = await getChannel(c.req.query("q") ?? "");
  return c.json(channel);
});

app.get("/api/channel/:id/videos", async (c) => {
  const videos = await getChannelVideos(c.req.param("id"));
  return c.json({ videos });
});

app.get("/api/keywords", async (c) => {
  const report = await getKeywordReport(c.req.query("q") ?? "");
  return c.json(report);
});

app.get("/api/trending", async (c) => {
  const region = c.req.query("region") ?? "US";
  const category = c.req.query("category") ?? "0";
  const videos = await getTrending(region, category);
  return c.json({ videos });
});

app.route("/api", generatedMediaRoutes());

app.get("/api/compare", async (c) => {
  const ids = (c.req.query("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const channels = await compareChannels(ids);
  return c.json({ channels });
});

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) return c.json({ error: "Not found" }, 404);
  return c.text("Not found", 404);
});

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
  const status = (err as { status?: number })?.status;
  if (typeof status === "number" && status >= 400 && status < 600) {
    return c.json({ error: err.message }, status as 400);
  }
  console.error("[perfectiq] api error:", err);
  const message = err instanceof Error ? err.message : "Unexpected server error";
  return c.json({ error: message }, 500);
});

// Serve the production build when it exists (dev uses Vite on :5173).
if (existsSync("./dist")) {
  app.use("/*", serveStatic({ root: "./dist" }));
  app.get("*", serveStatic({ path: "./dist/index.html" }));
}

const port = Number(process.env.PORT ?? 8787);

console.log(`[perfectiq] api listening on http://127.0.0.1:${port} (${status().mode} mode)`);

export default {
  port,
  hostname: "127.0.0.1",
  fetch: app.fetch,
};
