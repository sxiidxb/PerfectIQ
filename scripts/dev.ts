/**
 * Runs the API server and the Vite dev server together so `bun run dev`
 * is a single command. Ctrl+C stops both.
 */
export {};
const bun = process.execPath;

const api = Bun.spawn([bun, "--watch", "server/index.ts"], {
  stdout: "inherit",
  stderr: "inherit",
  env: { ...process.env, PORT: "8787" },
});

const web = Bun.spawn(
  [bun, "node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5173", "--strictPort"],
  { stdout: "inherit", stderr: "inherit", env: { ...process.env } }
);

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    api.kill();
  } catch {}
  try {
    web.kill();
  } catch {}
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
process.on("exit", () => {
  try {
    api.kill();
  } catch {}
  try {
    web.kill();
  } catch {}
});

const [apiCode, webCode] = await Promise.all([api.exited, web.exited]);
if (apiCode !== 0) console.error(`\n[perfectiq] api exited with code ${apiCode}`);
if (webCode !== 0) console.error(`\n[perfectiq] web exited with code ${webCode}`);
shutdown(apiCode || webCode || 0);
