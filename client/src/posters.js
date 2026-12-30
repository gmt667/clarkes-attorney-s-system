// Poster designs, drawn on a canvas so the picture can be saved, shared or posted. All the art is drawn here.
import "@fontsource/great-vibes/latin-400.css";
import "@fontsource/playfair-display/latin-600.css";
import "@fontsource/montserrat/latin-500.css";
import "@fontsource/montserrat/latin-700.css";

export const SIZES = {
  post: ["Post (Facebook, Instagram)", 1080, 1350],
  square: ["Square", 1080, 1080],
  story: ["Status or story", 1080, 1920],
};
const SCRIPT = '"Great Vibes"', SERIF = '"Playfair Display"', SANS = "Montserrat";
export const fontsReady = () => Promise.all([`400 90px ${SCRIPT}`, `600 60px ${SERIF}`, `500 30px ${SANS}`, `700 30px ${SANS}`].map(f => document.fonts.load(f)));

const TAU = Math.PI * 2;
/** The same "random" numbers every time, so a poster does not change while its words are edited. */
function dice(seed) {
  let a = seed;
  return (lo = 0, hi = 1) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return lo + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (hi - lo);
  };
}
const at = (g, x, y, turn, fn) => { g.save(); g.translate(x, y); g.rotate(turn); fn(); g.restore(); };
const dot = (g, x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
const oval = (g, x, y, rx, ry, c, turn = 0) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, turn, 0, TAU); g.fill(); };
/** Is this spot behind the words? Snow and stars are kept faint there. */
const behind = (x, y, W, H) => x > W * 0.13 && x < W * 0.87 && y > H * 0.2 && y < H * 0.82;
const line = (g, c, w, ...pts) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = "round"; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
const shape = (g, c, ...pts) => { g.fillStyle = c; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
const faint = (g, a, fn) => { g.save(); g.globalAlpha *= a; fn(); g.restore(); };
function star(g, x, y, r, c, points = 5, inner = 0.42) {
  g.fillStyle = c; g.beginPath();
  for (let i = 0; i < points * 2; i++) { const a = -Math.PI / 2 + (i * Math.PI) / points, d = i % 2 ? r * inner : r; g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
  g.closePath(); g.fill();
}
function glow(g, x, y, r, c, a = 0.5) {
  faint(g, a, () => { const f = g.createRadialGradient(x, y, 0, x, y, r); f.addColorStop(0, c); f.addColorStop(1, `${c}00`); g.fillStyle = f; g.fillRect(x - r, y - r, r * 2, r * 2); });
}
function confetti(g, W, H, p, seed, n, top, bottom) {
  const d = dice(seed), colours = [p.accent, p.accent2, p.third];
  for (let i = 0; i < n; i++) {
    const x = d(0, W), y = i % 2 ? d(0, H * top) : d(H * (1 - bottom), H);
    at(g, x, y, d(0, TAU), () => { const c = colours[i % 3], s = d(7, 15); if (i % 4 === 0) dot(g, 0, 0, s / 2, c); else { g.fillStyle = c; g.fillRect(-s, -s / 4, s * 2, s / 2); } });
  }
}
function flower(g, x, y, r, c, middle, petals = 6, turn = 0) {
  at(g, x, y, turn, () => {
    for (let i = 0; i < petals; i++) at(g, 0, 0, (i * TAU) / petals, () => { oval(g, 0, -r * 0.58, r * 0.33, r * 0.5, c); faint(g, 0.25, () => oval(g, 0, -r * 0.42, r * 0.1, r * 0.3, middle)); });
    dot(g, 0, 0, r * 0.24, middle);
  });
}
function leaf(g, x, y, len, turn, c) {
  at(g, x, y, turn, () => { g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.32, -len * 0.5, 0, -len); g.quadraticCurveTo(-len * 0.32, -len * 0.5, 0, 0); g.fill(); });
}
function candle(g, x, y, w, h, wax, flame) {
  glow(g, x, y - h - w * 0.9, w * 5.5, flame, 0.45);
  g.fillStyle = wax; g.beginPath(); g.roundRect(x - w / 2, y - h, w, h, [w * 0.18, w * 0.18, 4, 4]); g.fill();
  faint(g, 0.18, () => { g.fillStyle = "#000"; g.fillRect(x + w * 0.18, y - h + 6, w * 0.32, h - 6); });
  line(g, "#3a3026", 5, [x, y - h], [x, y - h - w * 0.28]);
  const f = (s, c) => { const b = y - h - w * 0.2; g.fillStyle = c; g.beginPath(); g.moveTo(x, b); g.bezierCurveTo(x + w * 0.5 * s, b - w * 0.35 * s, x + w * 0.12 * s, b - w * 0.8 * s, x, b - w * 1.4 * s); g.bezierCurveTo(x - w * 0.12 * s, b - w * 0.8 * s, x - w * 0.5 * s, b - w * 0.35 * s, x, b); g.fill(); };
  f(1, flame); f(0.55, "#fff6d8");
}
function laurel(g, x, y, r, c) {
  for (const side of [-1, 1]) for (let i = 0; i < 11; i++) {
    const a = Math.PI / 2 + side * (0.22 + i * 0.215), px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    const along = a + (side > 0 ? Math.PI : 0);
    leaf(g, px, py, r * 0.3, along + side * 0.5, c); leaf(g, px, py, r * 0.26, along - side * 0.45, c);
  }
}
function frame(g, W, H, c, gap = 40) {
  g.strokeStyle = c; g.lineWidth = 4; g.strokeRect(gap, gap, W - gap * 2, H - gap * 2);
  g.lineWidth = 1.5; g.strokeRect(gap + 14, gap + 14, W - gap * 2 - 28, H - gap * 2 - 28);
}

// ---- The art for each occasion. It stays near the edges; the words go in the middle.
const ART = {
  fireworks(g, W, H, p) {
    const d = dice(7);
    for (let i = 0; i < 90; i++) { const x = d(0, W), y = d(0, H); faint(g, d(0.2, 0.8) * (behind(x, y, W, H) ? 0.35 : 1), () => dot(g, x, y, d(1, 3), "#fff")); }
    const burst = (x, y, R, c, n = 22) => { glow(g, x, y, R * 1.1, c, 0.35); for (let i = 0; i < n; i++) { const a = (i * TAU) / n; for (let s = 2; s < 10; s++) faint(g, s / 10, () => dot(g, x + Math.cos(a) * R * s * 0.1, y + Math.sin(a) * R * s * 0.1 + s * s * R * 0.0012, 1.5 + s * 0.5, c)); } };
    burst(W * 0.12, 130, 175, p.accent); burst(W * 0.86, 120, 205, p.accent2, 26); burst(W * 0.47, 60, 105, p.third, 16); burst(W * 0.99, H * 0.4, 95, p.third, 16); burst(0, H * 0.45, 90, p.accent2, 14);
    for (let i = 0; i < 150; i++) { const y = H - Math.abs(d(-1, 1) * d(0, 1)) * H * 0.2; faint(g, d(0.3, 0.95), () => dot(g, d(0, W), y, d(2, 8), i % 3 ? p.accent : p.accent2)); }
  },
  christmas(g, W, H, p) {
    const d = dice(12);
    for (let i = 0; i < 130; i++) { const x = d(0, W), y = d(0, H); faint(g, d(0.25, 0.85) * (behind(x, y, W, H) ? 0.2 : 1), () => dot(g, x, y, d(2, 6), "#fff")); }
    const branch = (x, y, len, turn) => at(g, x, y, turn, () => { line(g, "#5b4030", 8, [0, 0], [0, len]); for (let i = 0; i < len; i += 9) { const n = 62 * (1 - (i / len) * 0.55); for (const s of [-1, 1]) line(g, i % 2 ? "#2e7d4f" : "#1f5e3a", 5, [0, i], [s * n, i + n * 0.75]); } });
    for (const [x, len, t] of [[-10, 400, -0.95], [40, 330, -0.35], [150, 210, 0.1], [W + 10, 400, 0.95], [W - 40, 330, 0.35], [W - 150, 210, -0.1]]) branch(x, -30, len, t);
    const bauble = (x, y, r, c, top) => { line(g, p.accent, 3, [x, top], [x, y - r]); dot(g, x, y, r, c); faint(g, 0.35, () => oval(g, x - r * 0.35, y - r * 0.38, r * 0.2, r * 0.32, "#fff", 0.6)); g.fillStyle = p.accent; g.fillRect(x - r * 0.2, y - r - 9, r * 0.4, 14); };
    bauble(105, 330, 42, p.accent2, 150); bauble(225, 215, 32, p.accent, 90); bauble(W - 105, 330, 42, p.accent, 150); bauble(W - 225, 215, 32, p.accent2, 90);
    const tree = (x, y, s) => { g.fillStyle = "#5b4030"; g.fillRect(x - 7 * s, y - 8, 14 * s, 26 * s); for (let i = 0; i < 3; i++) shape(g, ["#1f5e3a", "#27704a", "#2e8055"][i], [x - (62 - i * 15) * s, y - i * 42 * s], [x + (62 - i * 15) * s, y - i * 42 * s], [x, y - (78 + i * 42) * s]); star(g, x, y - 166 * s, 14 * s, p.accent); };
    const hill = (y, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, H); g.lineTo(0, y); g.bezierCurveTo(W * 0.3, y - 70, W * 0.65, y + 60, W, y - 30); g.lineTo(W, H); g.fill(); };
    hill(H - 105, "#dfe9f2"); tree(105, H - 92, 0.95); tree(205, H - 80, 0.6); tree(W - 110, H - 92, 0.95); tree(W - 215, H - 74, 0.62); hill(H - 62, "#ffffff");
  },
  birthday(g, W, H, p) {
    confetti(g, W, H, p, 5, 80, 0.13, 0.075);
    const flags = [p.accent, p.accent2, p.third];
    const bunting = (x1, x2, drop) => { const pt = t => [x1 + (x2 - x1) * t, 10 + Math.sin(t * Math.PI) * drop]; line(g, p.ink, 3, ...Array.from({ length: 21 }, (_, i) => pt(i / 20))); for (let i = 0; i < 9; i++) { const a = pt(i / 9 + 0.012), b = pt((i + 1) / 9 - 0.012); shape(g, flags[i % 3], a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 66]); } };
    bunting(-20, W / 2 + 10, 78); bunting(W / 2 - 10, W + 20, 78);
    const balloon = (x, y, r, c) => { g.strokeStyle = p.ink; g.globalAlpha = 0.5; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x, y + r * 1.25); g.bezierCurveTo(x + 24, y + r * 2, x - 24, y + r * 2.6, x + 4, y + r * 4); g.stroke(); g.globalAlpha = 1; shape(g, c, [x - 11, y + r * 1.32], [x + 11, y + r * 1.32], [x, y + r * 1.12]); oval(g, x, y, r, r * 1.2, c); faint(g, 0.4, () => oval(g, x - r * 0.36, y - r * 0.48, r * 0.15, r * 0.3, "#fff", 0.5)); };
    const b = H - 330;
    balloon(44, b - 10, 70, p.accent2); balloon(112, b + 145, 58, p.third); balloon(18, b + 225, 60, p.accent);
    balloon(W - 44, b - 10, 70, p.accent); balloon(W - 112, b + 145, 58, p.accent2); balloon(W - 18, b + 225, 60, p.third);
  },
  easter(g, W, H, p) {
    const y = H - 150;
    for (let i = 0; i < 26; i++) faint(g, 0.16, () => { const a = Math.PI + (i * Math.PI) / 25, b = a + 0.055, R = H * 1.2; shape(g, p.accent, [W / 2, y], [W / 2 + Math.cos(a) * R, y + Math.sin(a) * R], [W / 2 + Math.cos(b) * R, y + Math.sin(b) * R]); });
    glow(g, W / 2, y - 30, 380, p.accent, 0.75);
    const hill = (h, c, m) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, H); g.lineTo(0, H - h * 0.55); g.quadraticCurveTo(W * m, H - h * 1.45, W, H - h * 0.5); g.lineTo(W, H); g.fill(); };
    hill(150, p.third, 0.5);
    const cross = (x, base, s) => { g.fillStyle = p.accent2; g.fillRect(x - 6 * s, base - 125 * s, 12 * s, 130 * s); g.fillRect(x - 38 * s, base - 95 * s, 76 * s, 12 * s); };
    cross(W / 2, H - 138, 1.05); cross(W / 2 - 120, H - 130, 0.68); cross(W / 2 + 120, H - 130, 0.68);
    hill(88, "#2f5d3c", 0.42);
    const d = dice(9);
    for (const s of [0, 1]) for (let i = 0; i < 7; i++) { const x = s ? W - d(10, 250) : d(10, 250), fy = H - d(16, 120); line(g, "#24492f", 5, [x, fy], [x + d(-10, 10), H]); flower(g, x, fy, d(26, 40), i % 2 ? "#ffffff" : "#f6d5e3", p.accent, 6, d(0, 1)); }
  },
  eid(g, W, H, p) {
    const d = dice(3);
    for (let i = 0; i < 60; i++) { const x = d(0, W), y = d(0, H * 0.8), r = d(3, 9); if (!behind(x, y, W, H)) faint(g, d(0.3, 0.9), () => star(g, x, y, r, p.accent, 4, 0.3)); }
    const mx = W * 0.84, my = H * 0.12; glow(g, mx, my, 240, p.accent, 0.35);
    // A crescent: the edge of one circle, then back along a smaller one laid over it.
    const lean = Math.atan2(-18, 38); g.fillStyle = p.accent; g.beginPath(); g.arc(mx, my, 92, lean + 1.0054, lean - 1.0054 + TAU); g.arc(mx + 38, my - 18, 78, lean - 1.4775, lean + 1.4775 - TAU, true); g.closePath(); g.fill();
    star(g, mx + 48, my - 14, 26, p.accent);
    const lantern = (x, len, s) => { line(g, p.accent, 3, [x, 0], [x, len]); at(g, x, len, 0, () => { glow(g, 0, 62 * s, 120 * s, p.accent, 0.5); shape(g, p.accent, [-30 * s, 24 * s], [30 * s, 24 * s], [0, -4 * s]); shape(g, p.accent2, [-34 * s, 28 * s], [34 * s, 28 * s], [44 * s, 66 * s], [28 * s, 108 * s], [-28 * s, 108 * s], [-44 * s, 66 * s]); for (const k of [-0.5, 0, 0.5]) line(g, p.accent, 3, [68 * k * s, 28 * s], [84 * k * s, 66 * s], [56 * k * s, 108 * s]); g.fillStyle = p.accent; g.fillRect(-32 * s, 106 * s, 64 * s, 10 * s); line(g, p.accent, 4, [0, 116 * s], [0, 146 * s]); }); };
    lantern(92, 150, 1.05); lantern(215, 62, 0.75);
    g.fillStyle = p.third; const b = H - 70; g.fillRect(0, b, W, 70);
    const dome = (x, w, h) => { g.beginPath(); g.moveTo(x - w, b + 2); g.lineTo(x - w, b - h); g.bezierCurveTo(x - w * 1.25, b - h - w * 0.9, x - w * 0.2, b - h - w * 1.05, x, b - h - w * 1.65); g.bezierCurveTo(x + w * 0.2, b - h - w * 1.05, x + w * 1.25, b - h - w * 0.9, x + w, b - h); g.lineTo(x + w, b + 2); g.fill(); };
    dome(W / 2, 78, 26); dome(W * 0.3, 46, 18); dome(W * 0.7, 46, 18); for (const x of [0.08, 0.19, 0.81, 0.92]) { dome(W * x, 15, 118); g.fillRect(W * x - 21, b - 96, 42, 9); }
  },
  flowers(g, W, H, p) {
    const d = dice(21), corner = (x, y, sx, sy) => {
      for (let i = 0; i < 9; i++) leaf(g, x + sx * d(10, 210), y + sy * d(10, 170), d(90, 150), Math.atan2(sy, sx) + Math.PI / 2 + d(-0.9, 0.9), i % 2 ? "#5d8a66" : "#7fa886");
      for (const [a, b, r, c] of [[40, 40, 100, p.accent], [175, 48, 72, p.accent2], [55, 178, 76, p.accent2], [140, 140, 58, p.third], [265, 36, 46, p.accent], [36, 275, 48, p.third]]) flower(g, x + sx * a, y + sy * b, r, c, "#f2c14e", 8, d(0, 1));
    };
    corner(0, 0, 1, 1); corner(W, H, -1, -1);
    faint(g, 0.6, () => { corner(W + 110, -110, -1, 1); corner(-110, H + 110, 1, -1); });
  },
  malawi(g, W, H, p) {
    const x = W / 2, y = 150;
    g.fillStyle = "#111"; g.fillRect(0, 0, W, 150);
    for (let i = 0; i < 31; i++) { const a = Math.PI + (i * Math.PI) / 30; shape(g, "#ce1126", [x + Math.cos(a - 0.03) * 84, y + Math.sin(a - 0.03) * 84], [x + Math.cos(a + 0.03) * 84, y + Math.sin(a + 0.03) * 84], [x + Math.cos(a) * 132, y + Math.sin(a) * 132]); }
    g.fillStyle = "#ce1126"; g.beginPath(); g.arc(x, y, 80, Math.PI, 0); g.fill(); g.fillRect(0, 150, W, 34); g.fillStyle = "#339e35"; g.fillRect(0, 184, W, 34);
    const wave = (o, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, H); g.lineTo(0, H - 150 + o); g.bezierCurveTo(W * 0.3, H - 215 + o, W * 0.6, H - 60 + o, W, H - 160 + o); g.lineTo(W, H); g.fill(); };
    wave(0, "#111"); wave(38, "#ce1126"); wave(76, "#339e35");
  },
  remember(g, W, H, p) {
    frame(g, W, H, p.accent, 36);
    laurel(g, W / 2, H - 190, 118, p.accent);
    candle(g, W / 2, H - 100, 44, 118, "#f3ead8", "#f6b445");
  },
  labour(g, W, H, p) {
    const gear = (x, y, r, c, teeth, turn) => at(g, x, y, turn, () => { g.fillStyle = c; for (let i = 0; i < teeth; i++) at(g, 0, 0, (i * TAU) / teeth, () => { g.beginPath(); g.moveTo(-r * 0.15, -r * 0.82); g.lineTo(-r * 0.1, -r * 1.12); g.lineTo(r * 0.1, -r * 1.12); g.lineTo(r * 0.15, -r * 0.82); g.fill(); }); g.beginPath(); g.arc(0, 0, r * 0.9, 0, TAU); g.arc(0, 0, r * 0.4, 0, TAU, true); g.fill(); g.strokeStyle = p.bg[0]; g.globalAlpha *= 0.35; g.lineWidth = r * 0.05; g.beginPath(); g.arc(0, 0, r * 0.66, 0, TAU); g.stroke(); });
    gear(20, 40, 170, p.accent, 14, 0); gear(232, 118, 82, p.accent2, 10, 0.2); gear(W - 10, 20, 120, p.third, 12, 0.1);
    gear(W - 20, H - 60, 180, p.accent, 14, 0.1); gear(W - 245, H - 70, 88, p.third, 10, 0.05); gear(20, H - 10, 125, p.accent2, 12, 0.12);
  },
  congrats(g, W, H, p) {
    for (let i = 0; i < 40; i += 2) faint(g, 0.07, () => { const a = (i * TAU) / 40, b = ((i + 1) * TAU) / 40, R = H; shape(g, p.accent, [W / 2, H / 2], [W / 2 + Math.cos(a) * R, H / 2 + Math.sin(a) * R], [W / 2 + Math.cos(b) * R, H / 2 + Math.sin(b) * R]); });
    confetti(g, W, H, p, 17, 150, 0.17, 0.17);
    const d = dice(4);
    for (let i = 0; i < 12; i++) { const top = i % 2, x = d(20, W - 20), y = top ? d(20, H * 0.17) : d(H * 0.86, H - 20); star(g, x, y, d(14, 30), i % 3 ? p.accent : p.accent2); }
    for (const s of [0, 1]) at(g, s ? W : 0, s ? H : 0, s ? Math.PI : 0, () => { g.fillStyle = p.accent; g.beginPath(); g.moveTo(0, 0); g.lineTo(230, 0); g.quadraticCurveTo(70, 70, 0, 230); g.fill(); g.strokeStyle = p.accent2; g.lineWidth = 8; g.beginPath(); g.moveTo(270, 0); g.quadraticCurveTo(90, 90, 0, 270); g.stroke(); });
  },
  condolence(g, W, H, p) {
    frame(g, W, H, p.accent, 36);
    const lily = (x, y, s, t) => at(g, x, y, t, () => { g.strokeStyle = "#5f7a63"; g.lineWidth = 9 * s; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-14 * s, 120 * s, 0, 270 * s); g.stroke(); leaf(g, -6 * s, 200 * s, 130 * s, 0.7, "#5f7a63"); leaf(g, -6 * s, 235 * s, 130 * s, -0.7, "#7b957f"); for (const a of [-1.05, -0.55, 0.55, 1.05, 0]) { leaf(g, 0, 12 * s, 128 * s, a, a ? "#f4f1ea" : "#ffffff"); at(g, 0, 12 * s, a, () => line(g, "#d9d3c5", 2, [0, -18 * s], [0, -96 * s])); } for (const a of [-0.25, 0, 0.25]) at(g, 0, 0, a, () => { line(g, "#c9a24a", 3, [0, 0], [0, -62 * s]); oval(g, 0, -66 * s, 4 * s, 9 * s, "#b9822c"); }); });
    lily(140, H - 250, 0.72, 0.1); lily(215, H - 150, 0.4, 0.3); lily(W - 140, H - 250, 0.72, -0.1); lily(W - 215, H - 150, 0.4, -0.3);
  },
  hearts(g, W, H, p) {
    const d = dice(14), heart = (x, y, r, c, t) => at(g, x, y, t, () => { g.fillStyle = c; g.beginPath(); g.moveTo(0, r * 0.95); g.bezierCurveTo(-r * 1.5, -r * 0.1, -r * 0.75, -r * 1.15, 0, -r * 0.42); g.bezierCurveTo(r * 0.75, -r * 1.15, r * 1.5, -r * 0.1, 0, r * 0.95); g.fill(); });
    for (let i = 0; i < 46; i++) { const x = d(0, W), y = d(0, H), r = d(12, 52), t = d(-0.5, 0.5); if (x < W * 0.16 || x > W * 0.84 || y < 90 || y > H - 70) faint(g, d(0.35, 0.95), () => heart(x, y, r, [p.accent, p.accent2, p.third][i % 3], t)); }
    heart(70, 90, 105, p.accent2, -0.3); heart(W - 60, H - 90, 125, p.accent2, 0.25);
  },
  africa(g, W, H, p) {
    const c = ["#d9482b", "#f0a92e", "#2f7d4a", "#1d1a17"];
    const band = y => { g.fillStyle = c[3]; g.fillRect(0, y, W, 128); for (let i = 0; i < 12; i++) { const x = i * 90, a = c[i % 3], b = c[(i + 1) % 3]; shape(g, a, [x, y + 14], [x + 90, y + 14], [x + 45, y + 62]); shape(g, b, [x, y + 114], [x + 90, y + 114], [x + 45, y + 66]); shape(g, "#fff3dc", [x - 14, y + 64], [x, y + 50], [x + 14, y + 64], [x, y + 78]); } };
    band(0); band(H - 128);
    for (const y of [138, H - 146]) for (let i = 0; i < 27; i++) dot(g, i * 41 + 8, y + 4, 6, c[i % 3]);
  },
  graduation(g, W, H, p) {
    confetti(g, W, H, p, 23, 110, 0.14, 0.12);
    const cap = (x, y, r, t) => at(g, x, y, t, () => { g.fillStyle = p.accent2; g.beginPath(); g.moveTo(-r * 0.55, 0); g.lineTo(-r * 0.55, r * 0.5); g.quadraticCurveTo(0, r * 0.82, r * 0.55, r * 0.5); g.lineTo(r * 0.55, 0); g.fill(); shape(g, p.ink === "#ffffff" ? "#0b1220" : p.ink, [0, -r * 0.42], [r, 0], [0, r * 0.42], [-r, 0]); line(g, p.accent, r * 0.05, [0, 0], [r * 0.72, r * 0.14], [r * 0.72, r * 0.58]); dot(g, 0, 0, r * 0.06, p.accent); shape(g, p.accent, [r * 0.64, r * 0.55], [r * 0.8, r * 0.55], [r * 0.84, r * 0.86], [r * 0.6, r * 0.86]); });
    cap(130, 120, 125, -0.25); cap(W - 140, 105, 100, 0.3); cap(105, H - 130, 88, 0.25); cap(W - 120, H - 150, 120, -0.2);
  },
  justice(g, W, H, p) {
    frame(g, W, H, p.accent, 36);
    const x = W / 2, b = H - 90, c = p.accent;
    glow(g, x, b - 120, 260, c, 0.2);
    line(g, c, 9, [x, b - 8], [x, b - 205]); line(g, c, 10, [x - 62, b], [x + 62, b]); line(g, c, 8, [x - 34, b - 14], [x + 34, b - 14]); dot(g, x, b - 215, 12, c); line(g, c, 8, [x - 112, b - 184], [x + 112, b - 184]);
    for (const s of [-1, 1]) { const px = x + s * 112; line(g, c, 3, [px - 46, b - 82], [px, b - 184], [px + 46, b - 82]); g.fillStyle = c; g.beginPath(); g.arc(px, b - 84, 50, 0, Math.PI); g.fill(); }
  },
  notice(g, W, H, p) {
    frame(g, W, H, p.accent, 36);
    for (const [x, y, t] of [[36, 36, 0], [W - 36, 36, Math.PI / 2], [W - 36, H - 36, Math.PI], [36, H - 36, -Math.PI / 2]]) at(g, x, y, t, () => { shape(g, p.accent, [-4, -4], [130, -4], [-4, 130]); shape(g, p.accent2, [16, 16], [74, 16], [16, 74]); });
  },
};

const FIRM_COLOURS = {
  navy: { bg: ["#1f3458", "#101c30"], ink: "#ffffff", soft: "#dbe4ee", accent: "#e0a35e", accent2: "#f3d3a7", third: "#5f7fa8", dark: true },
  cream: { bg: ["#fffdf8", "#f6ead8"], ink: "#16263f", soft: "#44546b", accent: "#c98a42", accent2: "#1f3458", third: "#9db2c9", dark: false },
};
export const COLOURS = [["own", "This design's colours"], ["navy", "Navy and gold"], ["cream", "Light"]];

const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return `#${x.map((n, i) => Math.round(n + (y[i] - n) * t).toString(16).padStart(2, "0")).join("")}`; };
const light = c => { const [r, g, b] = rgb(c).map(n => { const s = n / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** How well one colour shows on another: 1 is not at all, 21 is black on white. */
export const contrast = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
// Designs whose decorations can all take the person's colour. In the others some parts keep theirs, such as the flag.
const RECOLOUR = ["fireworks", "birthday", "congrats", "graduation", "hearts", "flowers", "labour", "notice"];

/** The colours to draw with: the design's own, with any the person chose (v.bg, v.ink, v.accent) in their place. */
export function palette(v) {
  const p = { ...(v.colours === "own" ? TEMPLATES[v.template].colours : FIRM_COLOURS[v.colours]) };
  if (v.bg) {
    p.bg = [v.bg, mix(v.bg, light(v.bg) > 0.4 ? "#8a7a60" : "#000000", light(v.bg) > 0.4 ? 0.12 : 0.4)];
    p.dark = light(v.bg) < 0.3;
    if (contrast(p.ink, v.bg) < 4.5) p.ink = p.dark ? "#ffffff" : "#16263f"; // unless they choose one, the words stay readable
    p.soft = mix(p.ink, v.bg, 0.15);
  }
  if (v.ink) { p.ink = v.ink; p.soft = mix(v.ink, p.bg[0], 0.12); }
  if (v.accent) { p.accent = v.accent; if (RECOLOUR.includes(TEMPLATES[v.template].art)) { p.accent2 = mix(v.accent, "#ffffff", 0.45); p.third = mix(v.accent, p.dark ? "#ffffff" : "#000000", 0.22); } }
  // The small line and the name use the decoration colour on dark posters, if it can be read there.
  p.top = p.dark && contrast(p.accent, p.bg[0]) >= 3 ? p.accent : p.soft;
  p.name = p.dark && contrast(p.accent, p.bg[0]) >= 3 ? p.accent : p.ink;
  return p;
}

const thisYear = () => { const d = new Date(); return d.getMonth() >= 9 ? d.getFullYear() + 1 : d.getFullYear(); };
const FESTIVE = {
  night: { bg: ["#1a1440", "#0a0a1f"], ink: "#ffffff", soft: "#e4dff5", accent: "#f5c451", accent2: "#ff7eb0", third: "#6fd3e8", dark: true },
  royal: { bg: ["#1f3458", "#101c30"], ink: "#ffffff", soft: "#dbe4ee", accent: "#f0b65c", accent2: "#f3d3a7", third: "#6f94c4", dark: true },
  red: { bg: ["#8f1d2c", "#4d0d18"], ink: "#ffffff", soft: "#fbe6e2", accent: "#f2c14e", accent2: "#d93a4a", third: "#2e7d4f", dark: true },
  party: { bg: ["#fff6ea", "#ffe1e6"], ink: "#4a2545", soft: "#6d4a68", accent: "#f0596c", accent2: "#f7a928", third: "#35a7a0", dark: false },
  baby: { bg: ["#f3fafe", "#dff1f7"], ink: "#234a5e", soft: "#466b7e", accent: "#6cb7d6", accent2: "#f6b8c4", third: "#f7d277", dark: false },
  dawn: { bg: ["#fdf3dc", "#f9c98a"], ink: "#4b2e1e", soft: "#6b4a35", accent: "#f5a623", accent2: "#5a3420", third: "#5e8f5a", dark: false },
  dusk: { bg: ["#4a2c5e", "#c2705c"], ink: "#ffffff", soft: "#fbeee6", accent: "#ffcf8a", accent2: "#24132f", third: "#3c4a3a", dark: true },
  emerald: { bg: ["#0d4a46", "#062522"], ink: "#ffffff", soft: "#d6ebe6", accent: "#f0c566", accent2: "#c9703a", third: "#041a18", dark: true },
  indigo: { bg: ["#2a2466", "#110e33"], ink: "#ffffff", soft: "#e0def5", accent: "#f0c566", accent2: "#7a5cc2", third: "#0a0820", dark: true },
  rose: { bg: ["#fff8f6", "#fde4e4"], ink: "#6b2340", soft: "#7d4a5c", accent: "#e36588", accent2: "#f4a6b7", third: "#c9a0dc", dark: false },
  violet: { bg: ["#faf6fe", "#e9dcf6"], ink: "#43245f", soft: "#64487d", accent: "#8e58bd", accent2: "#c9a2e6", third: "#e58fb4", dark: false },
  ivory: { bg: ["#fffdf8", "#f5ecdc"], ink: "#4d3d27", soft: "#6d5c45", accent: "#d8b877", accent2: "#f1e2c4", third: "#e9b9ae", dark: false },
  flag: { bg: ["#fffdf6", "#f7efd9"], ink: "#1b1b1b", soft: "#444444", accent: "#ce1126", accent2: "#339e35", third: "#111111", dark: false },
  earth: { bg: ["#fff7e8", "#f8e3bd"], ink: "#2a1d12", soft: "#5b4531", accent: "#d9482b", accent2: "#2f7d4a", third: "#f0a92e", dark: false },
  ember: { bg: ["#26221e", "#100e0c"], ink: "#f7f0e2", soft: "#d8cdb9", accent: "#c9a45c", accent2: "#e6cf9c", third: "#6b5a3a", dark: true },
  crimson: { bg: ["#4a1016", "#1d0507"], ink: "#fbf1ea", soft: "#e8cfc6", accent: "#dcab62", accent2: "#f0d2a2", third: "#7a2a2e", dark: true },
  steel: { bg: ["#1d4e79", "#0f2c47"], ink: "#ffffff", soft: "#dbe8f3", accent: "#f2a33a", accent2: "#e4e9ee", third: "#5b92bd", dark: true },
  honey: { bg: ["#fffaf0", "#f9e9c6"], ink: "#16263f", soft: "#44546b", accent: "#d99a2b", accent2: "#1f5fa8", third: "#c8453b", dark: false },
  mint: { bg: ["#f4fbf8", "#d8efe6"], ink: "#174a44", soft: "#3f6b64", accent: "#2f9c89", accent2: "#f0a64b", third: "#e5715f", dark: false },
  stone: { bg: ["#f4f3f0", "#dcdad4"], ink: "#2c2c2c", soft: "#555555", accent: "#8a8577", accent2: "#b5b0a3", third: "#6d7f70", dark: false },
  paper: { bg: ["#ffffff", "#eef2f7"], ink: "#16263f", soft: "#3f4d61", accent: "#1f3458", accent2: "#e0a35e", third: "#9db2c9", dark: false },
};
export const GROUPS = [["malawi", "Malawi's days"], ["season", "Seasons and faith"], ["people", "People"], ["office", "The office"]];
/** script: the heading is in handwriting. The words are only a start; people change them. */
const T = (group, name, art, colours, kind, script, top, heading, line2, message) =>
  ({ group, name, art, colours: FESTIVE[colours], kind, words: () => ({ top, heading, name: line2, message, script }) });
export const TEMPLATES = {
  newyear: T("season", "New Year", "fireworks", "night", "greeting", true, "From all of us at the firm", "Happy New Year", String(thisYear()), "Thank you for trusting us this past year. We wish you and your family peace, good health and success."),
  chilembwe: T("malawi", "Chilembwe Day", "remember", "ember", "commemoration", false, "15 January", "John Chilembwe Day", "", "We remember his courage and sacrifice, and his stand for justice and human dignity."),
  martyrs: T("malawi", "Martyrs' Day", "remember", "crimson", "commemoration", false, "3 March", "Martyrs' Day", "", "We honour the men and women who gave their lives for our freedom. We will always remember them."),
  labour: T("malawi", "Labour Day", "labour", "steel", "commemoration", false, "1 May", "Happy Labour Day", "", "Saluting the hands and minds that build our nation."),
  kamuzu: T("malawi", "Kamuzu Day", "malawi", "flag", "commemoration", false, "14 May", "Kamuzu Day", "", "Remembering Dr Hastings Kamuzu Banda, the first President of the Republic of Malawi."),
  africa: T("malawi", "Africa Day", "africa", "earth", "commemoration", false, "25 May", "Happy Africa Day", "", "One continent, many voices. Celebrating our unity, our heritage and our future."),
  independence: T("malawi", "Independence Day", "malawi", "flag", "commemoration", false, "6 July", "Happy Independence Day", "Malawi", "Celebrating our freedom, our unity and the rule of law."),
  mothers: T("malawi", "Mother's Day", "flowers", "rose", "commemoration", true, "15 October", "Happy Mother's Day", "", "Honouring the love, courage and strength of mothers across Malawi."),
  christmas: T("season", "Christmas", "christmas", "red", "greeting", true, "Season's greetings", "Merry Christmas", "", "Wishing our clients, partners and friends a joyful Christmas and a peaceful holiday season."),
  goodfriday: T("season", "Good Friday", "easter", "dusk", "greeting", true, "A day of reflection", "Good Friday", "", "Remembering the greatest act of love. We wish you a peaceful and blessed day."),
  easter: T("season", "Easter", "easter", "dawn", "greeting", true, "He is risen", "Happy Easter", "", "May the hope and joy of Easter be with you and your loved ones."),
  ramadan: T("season", "Ramadan", "eid", "indigo", "greeting", true, "To our Muslim clients and friends", "Ramadan Kareem", "", "Wishing you a blessed month of prayer, reflection and generosity."),
  eid: T("season", "Eid", "eid", "emerald", "greeting", true, "To our Muslim clients and friends", "Eid Mubarak", "", "May this blessed day bring peace, happiness and prosperity to you and your family."),
  valentine: T("season", "Valentine's Day", "hearts", "rose", "greeting", true, "14 February", "Happy Valentine's Day", "", "Wishing you a day filled with love and kindness."),
  womens: T("season", "Women's Day", "flowers", "violet", "commemoration", true, "8 March", "Happy Women's Day", "", "Celebrating the strength, wisdom and achievements of women everywhere."),
  fathers: T("season", "Father's Day", "congrats", "royal", "commemoration", true, "Third Sunday of June", "Happy Father's Day", "", "Thank you to every father and father figure for your love, guidance and strength."),
  rights: T("season", "Human Rights Day", "justice", "royal", "commemoration", false, "10 December", "Human Rights Day", "", "Dignity, freedom and justice for all."),
  birthday: T("people", "Birthday", "birthday", "party", "greeting", true, "Celebrating you today", "Happy Birthday", "Name here", "May your new year be full of joy, good health and every success. From all of us at the firm."),
  wedding: T("people", "Wedding", "flowers", "ivory", "greeting", true, "Best wishes to", "Happily Ever After", "Name here", "May your marriage be blessed with love, laughter and many happy years together."),
  baby: T("people", "New baby", "birthday", "baby", "greeting", true, "Congratulations to", "Welcome, Little One", "Name here", "Wishing the family health, joy and many precious moments."),
  graduation: T("people", "Graduation", "graduation", "honey", "greeting", true, "Well done, graduate", "Congratulations", "Name here", "Your hard work has paid off. We are proud of you and wish you a bright future."),
  congrats: T("people", "Congratulations", "congrats", "honey", "greeting", true, "Well done", "Congratulations", "Name here", "We are proud of your achievement and wish you continued success."),
  condolence: T("people", "Condolence", "condolence", "stone", "notice", true, "With deepest sympathy", "In Loving Memory", "Name here", "Our thoughts and prayers are with the family at this difficult time. May the soul rest in peace."),
  notice: T("office", "Office closed", "notice", "paper", "notice", false, "Notice", "Our Office Will Be Closed", "", "Write the dates and the reason here. For urgent matters, please call us."),
  hiring: T("office", "Vacancy", "notice", "royal", "careers", false, "Vacancy", "We Are Hiring", "Job title here", "Write the requirements, how to apply and the closing date here."),
  welcome: T("office", "New colleague", "congrats", "mint", "event", false, "New colleague", "Welcome to the Team", "Name here", "We are glad to have you with us and look forward to working together."),
  farewell: T("office", "Farewell", "flowers", "violet", "event", true, "Thank you for your service", "Farewell", "Name here", "Your dedication has made a difference. We wish you every success in your next chapter."),
  anniversary: T("office", "Firm anniversary", "fireworks", "royal", "event", true, "Since 2017", "Happy Anniversary", "Clarkes Attorneys", "Thank you to our clients, staff and friends who have walked this journey with us."),
  thanks: T("office", "Thank you", "congrats", "royal", "greeting", true, "To our valued clients", "Thank You", "", "Your trust means everything to us. It is an honour to stand beside you."),
};

let logos = null;
export function loadLogos() {
  const get = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  return (logos ??= Promise.all([get("/logo-full-dark.svg"), get("/logo-full.svg")]).then(([dark, light]) => ({ dark, light })));
}

const spaced = (g, px) => { if ("letterSpacing" in g) g.letterSpacing = `${px}px`; };
function wrap(g, text, width) {
  const out = [];
  for (const para of String(text).split("\n")) {
    let row = "";
    for (const word of para.split(/\s+/).filter(Boolean)) { const next = row ? `${row} ${word}` : word; if (row && g.measureText(next).width > width) { out.push(row); row = word; } else row = next; }
    out.push(row);
  }
  return out;
}
/** The same number of lines, but of even length, so no word is left alone on the last one. */
function balance(g, text, width) {
  const best = wrap(g, text, width);
  for (let w = width * 0.96; w > width * 0.4; w -= width * 0.04) { const next = wrap(g, text, w); if (next.length > best.length || next.some(r => g.measureText(r).width > w)) break; best.splice(0, best.length, ...next); }
  return best;
}

// ---- The finish: what makes a design look printed and not typed. "elegant" and "card" use it; "simple" leaves it off.
export const STYLES = [["elegant", "Elegant (gold frame and shine)"], ["card", "Card (words on a panel)"], ["simple", "Simple"]];
const OWN_EDGE = ["notice", "remember", "condolence", "justice", "malawi", "africa"]; // these designs already have an edge
const clear = (c, a) => `${c}${Math.round(a * 255).toString(16).padStart(2, "0")}`;

/** Light in the middle and soft circles of light, so the background has depth. Drawn under the art. */
function depth(g, W, H, p) {
  const f = g.createRadialGradient(W / 2, H * 0.44, 0, W / 2, H * 0.44, H * 0.66);
  f.addColorStop(0, clear(p.dark ? mix(p.bg[0], "#ffffff", 0.35) : "#ffffff", p.dark ? 0.55 : 0.85));
  f.addColorStop(0.55, clear(p.bg[0], 0)); f.addColorStop(1, clear(p.dark ? "#000000" : mix(p.bg[1], "#5a4020", 0.3), p.dark ? 0.45 : 0.3));
  g.fillStyle = f; g.fillRect(0, 0, W, H);
  const d = dice(41);
  for (let i = 0; i < 16; i++) {
    const x = i % 2 ? d(0, W * 0.3) : d(W * 0.7, W), y = d(0, H), r = d(24, 90);
    glow(g, x, y, r, p.accent, p.dark ? 0.2 : 0.22);
    faint(g, 0.14, () => { g.strokeStyle = p.accent; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r * 0.55, 0, TAU); g.stroke(); });
  }
}
/** A fine paper grain. */
function grain(g, W, H, p) {
  const d = dice(77);
  for (let i = 0; i < 2600; i++) { g.fillStyle = i % 2 ? clear("#ffffff", 0.09) : clear(p.dark ? "#000000" : "#6b5330", 0.09); g.fillRect(d(0, W), d(0, H), 2, 2); }
}
const gold = p => (p.dark ? "#e3b866" : "#b3843a");
function diamond(g, x, y, r, c) { shape(g, c, [x, y - r], [x + r, y], [x, y + r], [x - r, y]); }
/** A double gold edge with a flourish in each corner. */
function edge(g, W, H, p) {
  const c = gold(p), a = 26;
  g.strokeStyle = c; g.lineWidth = 3.5; g.strokeRect(a, a, W - a * 2, H - a * 2);
  g.lineWidth = 1.2; g.strokeRect(a + 12, a + 12, W - a * 2 - 24, H - a * 2 - 24);
  for (const [x, y, t] of [[a, a, 0], [W - a, a, Math.PI / 2], [W - a, H - a, Math.PI], [a, H - a, -Math.PI / 2]]) at(g, x, y, t, () => {
    g.strokeStyle = c; g.lineWidth = 3;
    for (const r of [58, 82]) { g.beginPath(); g.arc(0, 0, r, 0, Math.PI / 2); g.stroke(); }
    diamond(g, 30, 30, 13, c); diamond(g, 108, 12, 6, c); diamond(g, 12, 108, 6, c);
  });
}
function divider(g, x, y, half, c) {
  for (const s of [-1, 1]) {
    const f = g.createLinearGradient(x, y, x + s * half, y); f.addColorStop(0, c); f.addColorStop(1, `${c}00`);
    g.fillStyle = f; g.fillRect(Math.min(x + s * 26, x + s * half), y - 1.5, half - 26, 3);
    diamond(g, x + s * 26, y, 5, c);
  }
  diamond(g, x, y, 11, c);
}
/** Gold lettering on a dark poster, deep two-tone on a light one. Both stay readable on their background. */
function metal(g, p, from, to) {
  const f = g.createLinearGradient(0, from, 0, to);
  if (p.dark) { f.addColorStop(0, "#fff6dc"); f.addColorStop(0.45, "#f1cd80"); f.addColorStop(0.62, "#fbe7b4"); f.addColorStop(1, "#d9a451"); }
  else { f.addColorStop(0, mix(p.ink, "#000000", 0.15)); f.addColorStop(1, mix(p.ink, p.accent, 0.3)); }
  return f;
}

/** Draws one poster. v: template, size, colours, top, heading, name, message, script. photo: a picture for the circle; back: one for the background. */
export function drawPoster(canvas, v, { firm, logo, photo, back }, scale = 1) {
  const t = TEMPLATES[v.template], [, W, H] = SIZES[v.size], p = palette(v);
  canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
  const g = canvas.getContext("2d");
  g.scale(scale, scale);
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, p.bg[0]); bg.addColorStop(1, p.bg[1]);
  if (back) {
    const s = Math.max(W / back.width, H / back.height), w = back.width * s, h = back.height * s;
    g.drawImage(back, (W - w) / 2, (H - h) * 0.3, w, h);
  }
  faint(g, back ? Number(v.cover) / 100 : 1, () => { g.fillStyle = bg; g.fillRect(0, 0, W, H); });
  const style = v.style || "elegant", rich = style !== "simple";
  if (rich && !back) depth(g, W, H, p);
  if (v.art) { g.save(); ART[t.art](g, W, H, p); g.restore(); }
  if (rich) { grain(g, W, H, p); if (!(v.art && OWN_EDGE.includes(t.art))) edge(g, W, H, p); }

  // The words, measured first and made smaller together until they fit between the art at the top and bottom.
  const art = v.art ? t.art : "";
  const top = { fireworks: 250, christmas: 170, birthday: 150, malawi: 240, flowers: 120, eid: 150, congrats: 190, labour: 170, hearts: 150, africa: 190, graduation: 230 }[art] ?? 90;
  const foot = { fireworks: 170, remember: 350, condolence: 170, malawi: 235, easter: 270, christmas: 160, eid: 270, birthday: 130, flowers: 130, congrats: 225, labour: 170, hearts: 150, africa: 190, graduation: 190, justice: 350 }[art] ?? 100;
  const room = H - foot - top, width = W * ({ birthday: 0.7, flowers: 0.7, condolence: 0.6 }[art] ?? 0.76), hasContact = Boolean(firm);
  let plan;
  for (let k = v.size === "story" ? 1.3 : 1.18; k > 0.3; k -= 0.04) {
    const rows = [], add = (text, font, size, colour, gap, lead = 1.2, letters = 0) => {
      if (!String(text || "").trim()) return;
      const s = size * k; g.font = font(s); spaced(g, letters * k);
      const parts = balance(g, text, width), widest = Math.max(...parts.map(r => g.measureText(r).width));
      rows.push({ parts, font: font(s), size: s, colour, gap: gap * k, lead, letters: letters * k, over: widest > width });
    };
    add(String(v.top || "").toUpperCase(), s => `700 ${s}px ${SANS}`, 27, p.top, 0, 1.35, 4);
    add(v.heading, v.script ? s => `400 ${s}px ${SCRIPT}` : s => `600 ${s}px ${SERIF}`, v.script ? 148 : 92, p.ink, 26, v.script ? 0.98 : 1.12);
    add(v.name, s => `600 ${s}px ${SERIF}`, 74, p.name, v.script ? 34 : 22, 1.15);
    add(v.message, s => `500 ${s}px ${SANS}`, 34, p.soft, rich ? 84 : v.script && !v.name ? 46 : 32, 1.5);
    const message = String(v.message || "").trim() ? rows.at(-1) : null, head = rows.find(r => r.colour === p.ink && r !== message);
    const pic = photo ? 330 * k : 0, lh = 128 * k, contact = hasContact ? 116 * k : 0;
    const total = lh + 24 * k + (pic ? pic + 34 * k : 0) + rows.reduce((n, r) => n + r.gap + r.parts.length * r.size * r.lead, 0) + contact;
    plan = { rows, pic, lh, total, contact, k, head, message };
    if (total <= room && !rows.some(r => r.over)) break;
  }
  const { rows, pic, lh, total, k, head, message } = plan, x = W / 2;
  let y = top + Math.max(0, (room - total) / 2);
  g.textAlign = "center"; g.textBaseline = "alphabetic";
  if (style === "card") {
    const left = (W - width) / 2 - 34, up = Math.max(48, y - 36), down = Math.min(H - 48, y + total + 40);
    g.save(); g.shadowColor = clear("#000000", 0.35); g.shadowBlur = 44 * scale; g.shadowOffsetY = 14 * scale;
    g.fillStyle = clear(p.bg[0], 0.9); g.beginPath(); g.roundRect(left, up, W - left * 2, down - up, 30); g.fill(); g.restore();
    g.strokeStyle = gold(p); g.lineWidth = 2.5; g.beginPath(); g.roundRect(left + 14, up + 14, W - left * 2 - 28, down - up - 28, 20); g.stroke();
  }
  const mark = p.dark ? logo.dark : logo.light, lw = (lh * mark.width) / mark.height;
  g.drawImage(mark, x - lw / 2 + lw * 0.03, y, lw, lh); y += lh + 24 * k;
  if (pic) {
    const r = pic / 2, s = Math.min(photo.width, photo.height);
    dot(g, x, y + r, r + 10, p.accent); g.save(); g.beginPath(); g.arc(x, y + r, r, 0, TAU); g.clip();
    g.drawImage(photo, (photo.width - s) / 2, Math.max(0, (photo.height - s) * 0.3), s, s, x - r, y, pic, pic); g.restore(); y += pic + 34 * k;
  }
  if (back) { g.shadowColor = p.bg[1]; g.shadowBlur = 16 * scale; } // lifts the words off a busy picture
  for (const r of rows) {
    if (rich && r === message) divider(g, x, y + r.gap / 2 + 4 * k, width * 0.34, gold(p));
    y += r.gap; g.font = r.font; g.fillStyle = r.colour; spaced(g, r.letters);
    for (const part of r.parts) {
      const base = y + r.size * (r.lead * 0.5 + 0.34);
      g.save();
      // The heading shines, unless the person chose their own colour for the words
      if (rich && r === head && !v.ink) { g.fillStyle = metal(g, p, base - r.size * 0.8, base + r.size * 0.25); if (!back) { g.shadowColor = clear(p.dark ? "#000000" : "#ffffff", 0.7); g.shadowBlur = 12 * scale; g.shadowOffsetY = 4 * scale; } }
      for (let n = back ? 3 : 1; n; n--) g.fillText(part, x + r.letters / 2, base); // more times, a stronger edge
      if (rich && r === rows[0] && String(v.top || "").trim() && rows.length > 1) { const half = g.measureText(part).width / 2; for (const s of [-1, 1]) line(g, gold(p), 2.5, [x + s * (half + 18), base - r.size * 0.34], [x + s * (half + 62), base - r.size * 0.34]); }
      g.restore();
      y += r.size * r.lead;
    }
  }
  spaced(g, 0);
  if (hasContact) {
    y += 34 * k; line(g, p.accent, 3, [x - 46, y], [x + 46, y]); y += 32 * k;
    g.fillStyle = p.soft;
    // Two short lines, so they stay clear of the art at the sides.
    for (const text of [firm.phone, "clarkesattorneys.mw"].filter(Boolean)) {
      let s = 26 * Math.max(k, 0.8);
      do { g.font = `500 ${s}px ${SANS}`; s -= 1; } while (g.measureText(text).width > W * 0.56 && s > 10);
      g.fillText(text, x, y + 8); y += 36 * Math.max(k, 0.8);
    }
  }
}
