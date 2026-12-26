import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../public/icons');
mkdirSync(outDir, { recursive: true });

// Minimal CRC32 + PNG encoder for crisp anti-aliased icons (no external deps)
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const scanlines = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    scanlines[rowStart] = 0; // filter none
    rgba.copy(scanlines, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = deflateSync(scanlines, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function sdRoundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function blend(dst, r, g, b, a) {
  const inv = 1 - a;
  dst[0] = dst[0] * inv + r * a;
  dst[1] = dst[1] * inv + g * a;
  dst[2] = dst[2] * inv + b * a;
  dst[3] = Math.min(1, dst[3] + a * (1 - dst[3]));
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const s = size;
  const samples = size <= 32 ? 4 : 3;

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let accR = 0, accG = 0, accB = 0, accA = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const nx = (x + (sx + 0.5) / samples) / s; // 0..1
          const ny = (y + (sy + 0.5) / samples) / s;
          const col = [0, 0, 0, 0];

          // Rounded square badge
          const dBadge = sdRoundedRect(nx, ny, 0.5, 0.5, 0.46, 0.46, 0.22);
          if (dBadge <= 0) {
            // Crisp deep-indigo to electric-blue diagonal gradient
            const t = Math.min(1, Math.max(0, nx * 0.55 + ny * 0.55));
            const br = 24 + (79 - 24) * t;
            const bg = 24 + (70 - 24) * t;
            const bb = 48 + (229 - 48) * t;
            blend(col, br, bg, bb, 1);

            // Subtle inner glow top-right
            const gDist = Math.hypot(nx - 0.78, ny - 0.22);
            if (gDist < 0.48) {
              const ga = Math.pow(1 - gDist / 0.48, 2) * 0.42;
              blend(col, 56, 189, 248, ga);
            }

            // Crisp white bookmark ribbon silhouette
            const inBody = nx >= 0.28 && nx <= 0.70 && ny >= 0.20 && ny <= 0.80;
            if (inBody) {
              // V-notch at bottom
              const notchLine = 0.80 - (0.21 - Math.abs(nx - 0.49)) * 0.90;
              const dTop = sdRoundedRect(nx, ny, 0.49, 0.50, 0.21, 0.30, 0.06);
              if (dTop <= 0 && ny <= notchLine) {
                blend(col, 255, 255, 255, 0.98);
              }
            }

            // Minimal 4-point AI sparkle star top-right
            const sxp = (nx - 0.72) / 0.14;
            const syp = (ny - 0.27) / 0.14;
            const star = Math.pow(Math.abs(sxp), 0.65) + Math.pow(Math.abs(syp), 0.65);
            if (star <= 1.0) {
              blend(col, 250, 204, 21, 1.0); // bright warm amber-gold sparkle
            }
          }

          accR += col[0];
          accG += col[1];
          accB += col[2];
          accA += col[3];
        }
      }
      const n = samples * samples;
      const idx = (y * s + x) * 4;
      rgba[idx] = Math.round(accR / n);
      rgba[idx + 1] = Math.round(accG / n);
      rgba[idx + 2] = Math.round(accB / n);
      rgba[idx + 3] = Math.round((accA / n) * 255);
    }
  }
  return encodePng(size, size, rgba);
}

for (const size of [16, 32, 48, 128]) {
  writeFileSync(resolve(outDir, `icon${size}.png`), renderIcon(size));
  console.log(`  generated icon${size}.png`);
}
