/**
 * Generates the PerfectIQ extension icons as PNGs (no external deps).
 * Run: bun run scripts/make-icons.ts
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function png(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const idat = new Uint8Array(deflateSync(Buffer.from(raw)));
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const signature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))]);
}

/**
 * The IQ monogram: a solid I beside a Q ring with a tail.
 * Drawn as coverage shapes so it antialiases cleanly at 16px.
 */
function inRing(x: number, y: number, cx: number, cy: number, outer: number, inner: number): boolean {
  const d = Math.hypot(x - cx, y - cy);
  return d <= outer && d >= inner;
}

function inSegment(
  x: number,
  y: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  weight: number
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) <= weight / 2;
}

function inIQ(x: number, y: number): boolean {
  // I
  if (x >= 0.165 && x <= 0.285 && y >= 0.3 && y <= 0.7) return true;
  // Q bowl
  if (inRing(x, y, 0.6, 0.48, 0.2, 0.112)) return true;
  // Q tail
  return inSegment(x, y, 0.665, 0.56, 0.815, 0.735, 0.105);
}

function inRoundedRect(x: number, y: number, pad: number, radius: number): boolean {
  const min = pad;
  const max = 1 - pad;
  const cx = Math.min(Math.max(x, min + radius), max - radius);
  const cy = Math.min(Math.max(y, min + radius), max - radius);
  return Math.hypot(x - cx, y - cy) <= radius;
}

function render(size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const SS = size <= 32 ? 6 : 4;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bg = 0;
      let ink = 0;
      let samples = 0;

      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = (x + (sx + 0.5) / SS) / size;
          const py = (y + (sy + 0.5) / SS) / size;
          samples++;
          if (!inRoundedRect(px, py, 0.02, 0.235)) continue;
          bg++;
          if (inIQ(px, py)) ink++;
        }
      }

      const idx = (y * size + x) * 4;
      if (bg === 0) continue;

      // Deep charcoal tile, slightly lifted toward the top-left.
      const t = (x / size + y / size) / 2;
      const r = Math.round(27 + (10 - 27) * t);
      const g = Math.round(33 + (13 - 33) * t);
      const b = Math.round(38 + (16 - 38) * t);

      const inkRatio = ink / Math.max(1, bg);
      const alpha = bg / samples;
      // Electric-lime ink.
      const mix = (base: number, ink: number) => Math.round(base * (1 - inkRatio) + ink * inkRatio);

      out[idx] = mix(r, 201);
      out[idx + 1] = mix(g, 255);
      out[idx + 2] = mix(b, 74);
      out[idx + 3] = Math.round(alpha * 255);
    }
  }

  return out;
}

const dir = "extension/public/icons";
mkdirSync(dir, { recursive: true });

for (const size of [16, 32, 48, 128]) {
  const file = `${dir}/icon${size}.png`;
  writeFileSync(file, png(size, size, render(size)));
  console.log(`wrote ${file}`);
}
