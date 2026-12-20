// Generates the app icon, splash and Android icons (Graphite look: black tile, apricot calorie ring).
// Run: node scripts/make-icons.mjs   (uses pngjs, already in node_modules via Expo)
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const INK = [11, 11, 11]; // #0B0B0B
const TRACK = [42, 42, 42]; // #2A2A2A
const APRICOT = [245, 162, 60]; // #F5A23C
const WHITE = [255, 255, 255];
const SS = 4; // supersamples per axis, for smooth edges

/** Ring arc that starts at 12 o'clock and runs clockwise for `sweep` (0..1), with round caps. */
function arc(cx, cy, r, w, sweep) {
  const a0 = -Math.PI / 2;
  const a1 = a0 + sweep * 2 * Math.PI;
  const caps = [a0, a1].map((a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  return (x, y) => {
    const dx = x - cx, dy = y - cy;
    const d = Math.hypot(dx, dy);
    if (Math.abs(d - r) <= w / 2) {
      let a = Math.atan2(dy, dx);
      while (a < a0) a += 2 * Math.PI;
      if (a <= a1) return true;
    }
    return caps.some(([px, py]) => Math.hypot(x - px, y - py) <= w / 2);
  };
}

function ring(cx, cy, r, w) {
  return (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) <= w / 2;
}

function roundRect(x0, y0, x1, y1, rad) {
  return (x, y) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    const qx = Math.max(x0 + rad - x, 0, x - (x1 - rad));
    const qy = Math.max(y0 + rad - y, 0, y - (y1 - rad));
    return qx * qx + qy * qy <= rad * rad;
  };
}

/** layers: [{ shape, color }], drawn in order over `bg` (null = transparent). */
function render(size, bg, layers, file) {
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let [r, g, b, a] = bg ? [...bg, 1] : [0, 0, 0, 0];
      for (const { shape, color } of layers) {
        let hits = 0;
        for (let sy = 0; sy < SS; sy++)
          for (let sx = 0; sx < SS; sx++) if (shape((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size)) hits++;
        const c = hits / (SS * SS);
        if (!c) continue;
        const outA = c + a * (1 - c);
        r = (color[0] * c + r * a * (1 - c)) / outA;
        g = (color[1] * c + g * a * (1 - c)) / outA;
        b = (color[2] * c + b * a * (1 - c)) / outA;
        a = outA;
      }
      const i = (y * size + x) * 4;
      png.data[i] = Math.round(r);
      png.data[i + 1] = Math.round(g);
      png.data[i + 2] = Math.round(b);
      png.data[i + 3] = Math.round(a * 255);
    }
  }
  writeFileSync(file, PNG.sync.write(png));
  console.log('wrote', file);
}

// The mark, in unit coordinates: a grey track with a 3/4 apricot arc.
const mark = (r, w) => [
  { shape: ring(0.5, 0.5, r, w), color: TRACK },
  { shape: arc(0.5, 0.5, r, w, 0.72), color: APRICOT },
];
const tile = { shape: roundRect(0, 0, 1, 1, 0.225), color: INK };

// iOS masks the corners itself, so icon.png is a full-bleed square.
render(1024, INK, mark(0.27, 0.11), 'assets/icon.png');
// Splash: the rounded tile with the mark, on transparent (splash bg comes from app.json).
render(1024, null, [tile, ...mark(0.27, 0.11)], 'assets/splash-icon.png');
// Android adaptive icon: mark inside the 66% safe zone, solid background layer.
render(1024, null, mark(0.19, 0.075), 'assets/android-icon-foreground.png');
render(1024, INK, [], 'assets/android-icon-background.png');
render(1024, null, [{ shape: arc(0.5, 0.5, 0.19, 0.075, 0.72), color: WHITE }], 'assets/android-icon-monochrome.png');
render(48, null, [tile, ...mark(0.27, 0.12)], 'assets/favicon.png');
