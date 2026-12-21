// Generates the app icon, splash and Android icons (Graphite look: black tile, Apricot fruit mark).
// Run: node scripts/make-icons.mjs   (uses pngjs, already in node_modules via Expo)
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const INK = [11, 11, 11]; // #0B0B0B
const APRICOT = [245, 162, 60]; // #F5A23C
const PAPER = [244, 244, 242]; // #F4F4F2
const SS = 4; // supersamples per axis, for smooth edges

function circle(cx, cy, r) {
  return (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/** Points along a chain of cubic beziers: [p0, [c1, c2, p1], [c1, c2, p2], ...]. */
function bezier([start, ...segs], steps = 48) {
  const pts = [start];
  let p0 = start;
  for (const [c1, c2, p1] of segs) {
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      pts.push([0, 1].map((j) => k[0] * p0[j] + k[1] * c1[j] + k[2] * c2[j] + k[3] * p1[j]));
    }
    p0 = p1;
  }
  return pts;
}

/** Bounding box of `pts` grown by `pad`, as a fast reject test. */
function inBox(pts, pad) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs) - pad, Math.max(...xs) + pad];
  const [y0, y1] = [Math.min(...ys) - pad, Math.max(...ys) + pad];
  return (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

/** Round-capped stroke of width `w` along a polyline. */
function stroke(pts, w) {
  const box = inBox(pts, w / 2);
  const r2 = (w / 2) ** 2;
  return (x, y) => {
    if (!box(x, y)) return false;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      if ((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 <= r2) return true;
    }
    return false;
  };
}

/** Filled polygon (even-odd rule). */
function polygon(pts) {
  const box = inBox(pts, 0);
  return (x, y) => {
    if (!box(x, y)) return false;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
}

const both = (a, b) => (x, y) => a(x, y) && b(x, y);
const either = (...fs) => (x, y) => fs.some((f) => f(x, y));

function roundRect(x0, y0, x1, y1, rad) {
  return (x, y) => {
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    const qx = Math.max(x0 + rad - x, 0, x - (x1 - rad));
    const qy = Math.max(y0 + rad - y, 0, y - (y1 - rad));
    return qx * qx + qy * qy <= rad * rad;
  };
}

/** layers: [{ shape, color, opacity? }], drawn in order over `bg` (null = transparent). */
function render(size, bg, layers, file) {
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let [r, g, b, a] = bg ? [...bg, 1] : [0, 0, 0, 0];
      for (const { shape, color, opacity } of layers) {
        let hits = 0;
        for (let sy = 0; sy < SS; sy++)
          for (let sx = 0; sx < SS; sx++) if (shape((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size)) hits++;
        const c = (hits / (SS * SS)) * (opacity ?? 1);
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

// The mark is drawn on a 100x100 design grid. Its box (x 25..75, y ~14..80) is centred on (50, 47),
// so `geometry(scale)` moves that centre to the middle of the canvas and scales it by `scale`.
function geometry(scale) {
  const t = ([x, y]) => [0.5 + ((x - 50) * scale) / 100, 0.5 + ((y - 47) * scale) / 100];
  const u = (v) => (v * scale) / 100;
  const fruit = circle(...t([50, 55]), u(25));
  return {
    fruit,
    // Soft crease, clipped to the fruit so it never shows on a transparent background.
    cleft: both(fruit, stroke(bezier([[50, 31], [[44, 39], [43, 61], [47, 79]]]).map(t), u(3))),
    stem: stroke(bezier([[50, 31], [[50, 26], [51, 22], [54, 19]]]).map(t), u(3.5)),
    leaf: polygon(bezier([[55, 22], [[59, 15], [67, 13], [73, 15]], [[71, 22], [63, 26], [55, 22]]]).map(t)),
  };
}

const mark = (scale) => {
  const g = geometry(scale);
  return [
    { shape: g.fruit, color: APRICOT },
    { shape: g.cleft, color: INK, opacity: 0.22 },
    { shape: g.stem, color: PAPER },
    { shape: g.leaf, color: PAPER },
  ];
};
const tile = { shape: roundRect(0, 0, 1, 1, 0.225), color: INK };

// iOS masks the corners itself, so icon.png is a full-bleed square. At 1.15x the leaf stays ~12% from the edge.
render(1024, INK, mark(1.15), 'assets/icon.png');
// Splash: the rounded tile with the mark, on transparent (splash bg comes from app.json).
render(1024, null, [tile, ...mark(1.15)], 'assets/splash-icon.png');
// Android adaptive icon: mark inside the 66% safe circle (leaf tip ~0.30 from centre), solid background layer.
render(1024, null, mark(0.75), 'assets/android-icon-foreground.png');
render(1024, INK, [], 'assets/android-icon-background.png');
const mono = geometry(0.75);
render(1024, null, [{ shape: either(mono.fruit, mono.stem, mono.leaf), color: PAPER }], 'assets/android-icon-monochrome.png');
render(48, null, [tile, ...mark(1.15)], 'assets/favicon.png');
