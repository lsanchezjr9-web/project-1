import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
const segment = (x, y, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};

function png(size) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const x = (px + .5) / size - .5, y = (py + .5) / size - .5;
    const cover = d => Math.max(0, Math.min(1, .5 - d * size));
    const ring = cover(Math.abs(Math.hypot(x, y) - .3) - .018);
    const angle = (Math.atan2(x, -y) + Math.PI * 2) % (Math.PI * 2);
    const one = cover(Math.min(segment(x, y, .02, -.12, .02, .12), segment(x, y, .02, -.12, -.05, -.06)) - .02);
    const color = angle < Math.PI / 2 ? [48, 209, 88] : [48, 48, 52];
    for (let c = 0; c < 3; c++) raw[py * (size * 3 + 1) + 1 + px * 3 + c] = Math.round(color[c] * ring * (1 - one) + 245 * one);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

mkdirSync('icons', { recursive: true });
for (const s of [180, 192, 512]) writeFileSync(`icons/${s}.png`, png(s));
