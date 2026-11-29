import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

type Browser = "chromium" | "firefox";

type ReleaseFile = {
  browser: Browser;
  url: string;
  size: number;
  sha256: string;
};

type Release = {
  version: string;
  files: ReleaseFile[];
};

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DOWNLOADS_DIR = join(PROJECT_ROOT, "public", "downloads");
const PRIVATE_FILE_PATTERN =
  /(^|\/)(?:\.env(?:\.[^/]*)?|id_(?:rsa|dsa|ecdsa|ed25519)|.*\.(?:pem|key|p12|pfx)|credentials(?:\.[^/]*)?)$/i;

const builds: Array<{ browser: Browser; directory: string; filename: string }> = [
  {
    browser: "chromium",
    directory: "dist-extension",
    filename: "perfectiq-chromium.zip",
  },
  {
    browser: "firefox",
    directory: "dist-firefox",
    filename: "perfectiq-firefox.zip",
  },
];

async function collectFiles(root: string, directory = root): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(root, absolutePath)));
      continue;
    }
    if (!entry.isFile()) {
      throw new Error(`Refusing to package non-file entry: ${absolutePath}`);
    }

    const zipPath = relative(root, absolutePath).split(sep).join("/");
    if (PRIVATE_FILE_PATTERN.test(zipPath)) {
      throw new Error(`Refusing to package private key or secret file: ${zipPath}`);
    }
    files.push(zipPath);
  }

  return files.sort();
}

async function readBuildVersion(directory: string): Promise<string> {
  const manifest = JSON.parse(
    await readFile(join(directory, "manifest.json"), "utf8")
  ) as { version?: string };
  if (!manifest.version) {
    throw new Error(`Missing extension version in ${directory}/manifest.json`);
  }
  return manifest.version;
}

async function main(): Promise<void> {
  await mkdir(DOWNLOADS_DIR, { recursive: true });

  const packageJson = JSON.parse(
    await readFile(join(PROJECT_ROOT, "package.json"), "utf8")
  ) as { version?: string };
  if (!packageJson.version) {
    throw new Error("Missing package version in package.json");
  }

  const releaseFiles: ReleaseFile[] = [];

  for (const buildInfo of builds) {
    const buildRoot = join(PROJECT_ROOT, buildInfo.directory);
    const buildVersion = await readBuildVersion(buildRoot);
    if (buildVersion !== packageJson.version) {
      throw new Error(
        `${buildInfo.browser} build version ${buildVersion} does not match package version ${packageJson.version}.`
      );
    }

    const paths = await collectFiles(buildRoot);
    if (!paths.includes("manifest.json")) {
      throw new Error(`${buildInfo.directory} does not contain manifest.json at its root.`);
    }

    const zipEntries: Record<string, Uint8Array> = {};
    for (const zipPath of paths) {
      zipEntries[zipPath] = await readFile(join(buildRoot, zipPath));
    }

    const archive = zipSync(zipEntries, { level: 9 });
    const outputPath = join(DOWNLOADS_DIR, buildInfo.filename);
    await writeFile(outputPath, archive);

    releaseFiles.push({
      browser: buildInfo.browser,
      url: `/downloads/${basename(outputPath)}`,
      size: archive.byteLength,
      sha256: createHash("sha256").update(archive).digest("hex"),
    });

    console.log(
      `${buildInfo.browser}: ${buildInfo.filename} (${archive.byteLength.toLocaleString()} bytes)`
    );
  }

  const release: Release = {
    version: packageJson.version,
    files: releaseFiles,
  };
  await writeFile(
    join(DOWNLOADS_DIR, "release.json"),
    `${JSON.stringify(release, null, 2)}\n`,
    "utf8"
  );

  console.log(`Release metadata written → public/downloads/release.json (${release.version})`);
}

await main();
