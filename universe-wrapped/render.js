// Universe Wrapped: draws a story card onto a canvas, at any point of its build-in animation
// (t from 0 to 1) and with an optional hover readout. The window animates the same drawing it
// exports (at t = 1), so what the user sees is what they post.
//
// Two looks. LUNA: the charcoal, amber and track colours of LUNA's own pages. Universe: the navy,
// plum cards, teal outlines and mint-to-cyan gradient of universe.uaudio.com. Every picture on a
// card is drawn from the user's own numbers.

// Its own scope: the page's scripts are classic scripts that share one global scope.
(() => {
const THEMES = {
  luna: {
    bg: '#17171a', panel: '#26262c', panel2: '#2a2a30', line: '#3a3a42', ink: '#e8e8ec', body: '#acb9c8', grey: '#8fa1b5',
    accent: '#f0c674', hot: '#f08c74', kicker: '#acb9c8',
    lanes: ['#f0c674', '#f08c74', '#7fb2f0', '#8fd694', '#c49cf0', '#f07fb0', '#6fd6d0', '#e0a060'],
  },
  universe: {
    bg: '#10162a', panel: '#110e1e', panel2: '#151f37', line: '#252f4f', ink: '#ffffff', body: '#c8cbd6', grey: '#7d8499',
    accent: '#3ffa90', hot: '#23e6fd', kicker: '#94c5b3', outline: '#1f8f86',
    chips: [['#0f3a3a', '#19edc1'], ['#2d2145', '#b48cff'], ['#3a1f2a', '#ff6b7d'], ['#3a2f17', '#f7c449'], ['#14304a', '#6cc4ff']],
  },
};
const FONT = '"Helvetica Now Display", "Helvetica Neue", Helvetica, Arial, sans-serif';
const MONO = '"SF Mono", Menlo, ui-monospace, monospace';
const MONTHS = 'JFMAMJJASOND';
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = 864e5;
const SIZES = { story: [1080, 1920], square: [1080, 1080] };
const M = 80;

// ---- Little helpers -----------------------------------------------------------------------

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (v) => 1 - (1 - clamp(v)) ** 3;
/** Progress of a part of the animation that runs from `a` to `b` of the whole. */
const seg = (t, a, b) => ease((t - a) / (b - a));
const font = (weight, size, family = FONT) => `${weight} ${size}px ${family}`;

function text(ctx, value, x, y, { weight = 400, size = 40, colour = '#fff', align = 'left', tracking = 0, family = FONT, alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = font(weight, size, family);
  ctx.fillStyle = colour;
  ctx.textAlign = align;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${tracking}px`;
  ctx.fillText(value, x, y);
  ctx.restore();
}

function width(ctx, value, weight, size, family = FONT) {
  ctx.font = font(weight, size, family);
  return ctx.measureText(value).width;
}

/** The largest size up to `max` at which `value` fits `w`. */
function fit(ctx, value, weight, max, w, min = 40) {
  let size = max;
  while (size > min && width(ctx, value, weight, size) > w) size -= 2;
  return size;
}

function wrap(ctx, value, w) {
  const lines = [];
  let line = '';
  for (const word of String(value).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > w && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function round(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function gradient(ctx, x1, x2, theme) {
  const g = ctx.createLinearGradient(x1, 0, x2, 0);
  g.addColorStop(0, theme.accent);
  g.addColorStop(1, theme.hot);
  return g;
}

/** A seeded random sequence, so a name always draws the same icon. */
function seeded(value) {
  let h = 2166136261;
  for (const ch of String(value)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** "41,656" counted up to at progress p, keeping the format (commas, one decimal, suffix). */
function countUp(big, p) {
  const m = /^([\d,]+(?:\.\d)?)([KM]?)$/.exec(big);
  if (!m || p >= 1) return big;
  const target = Number(m[1].replaceAll(',', ''));
  const v = target * p;
  const decimals = m[1].includes('.') ? 1 : 0;
  const shown = decimals ? v.toFixed(1) : Math.round(v).toLocaleString('en-GB');
  return shown + m[2];
}

/** A readout bubble at (x, y), kept inside the card. */
function readout(ctx, theme, x, y, label, value, cardW) {
  const lw = width(ctx, label, 500, 26);
  const vw = width(ctx, value, 700, 34);
  const w = Math.max(lw, vw) + 40;
  const bx = clamp(x - w / 2, 24, cardW - w - 24);
  const by = y - 104;
  ctx.save();
  ctx.fillStyle = theme.ink;
  round(ctx, bx, by, w, 88, 12);
  ctx.fill();
  text(ctx, label, bx + 20, by + 34, { weight: 500, size: 26, colour: theme.bg, alpha: 0.7 });
  text(ctx, value, bx + 20, by + 72, { weight: 700, size: 34, colour: theme.bg });
  ctx.restore();
}

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const prettyDay = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return `${d} ${MONTH_NAMES[m - 1]}`;
};
const daysSoFar = (year) => {
  const now = new Date();
  const end = now.getFullYear() === year ? now : new Date(year, 11, 31);
  return Math.floor((end - new Date(year, 0, 1)) / DAY) + 1;
};

// ---- Chrome: header and footer ------------------------------------------------------------

/** The user's Universe avatar in a circle, or their initial when there's no picture. */
function avatar(ctx, theme, handle, img, cx, cy, r) {
  if (img?.complete && img.naturalWidth) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, cx - r, cy - r, 2 * r, 2 * r);
    ctx.restore();
    return;
  }
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  text(ctx, handle.replace('@', '').slice(0, 1).toUpperCase() || 'U', cx, cy + r * 0.4, { weight: 700, size: Math.round(r), colour: theme.ink, align: 'center' });
}

function chrome(ctx, w, h, kind, theme, { year, who, index, total, face }) {
  if (kind === 'universe') {
    // The site's wordmark, with WRAPPED where it says BETA.
    text(ctx, 'UA', M, 100, { weight: 800, size: 40, colour: theme.ink, tracking: -1 });
    const ua = width(ctx, 'UA', 800, 40) - 2;
    text(ctx, 'Universe', M + ua, 100, { weight: 800, size: 40, colour: '#c9d6d2', tracking: -1 });
    const word = ua + width(ctx, 'Universe', 800, 40) - 8 + 18;
    ctx.strokeStyle = theme.kicker;
    ctx.lineWidth = 2;
    round(ctx, M + word, 70, 150, 38, 19);
    ctx.stroke();
    text(ctx, 'WRAPPED', M + word + 75, 97, { weight: 700, size: 20, colour: theme.kicker, align: 'center', tracking: 3 });
    text(ctx, String(year), w - M, 100, { weight: 700, size: 34, colour: theme.body, align: 'right' });
    // Footer: the avatar and handle, as Discover shows a builder.
    const handle = who || '@you';
    avatar(ctx, theme, handle, face, M + 24, h - 86, 24);
    text(ctx, handle, M + 64, h - 76, { weight: 600, size: 30, colour: theme.ink });
    text(ctx, 'universe.uaudio.com', w - M, h - 76, { weight: 500, size: 28, colour: theme.grey, align: 'right' });
  } else {
    // LUNA's wide wordmark, and the card number as a transport counter.
    text(ctx, 'LUNA', M, 100, { weight: 800, size: 38, colour: theme.ink, tracking: 10 });
    text(ctx, `Wrapped ${year}`, M + width(ctx, 'LUNA', 800, 38) + 64, 100, { weight: 500, size: 30, colour: theme.grey });
    const counter = `${String(index + 1).padStart(3, '0')}|${String(total).padStart(2, '0')}|000`;
    const cw = width(ctx, counter, 600, 30, MONO) + 32;
    ctx.fillStyle = theme.panel;
    round(ctx, w - M - cw, 64, cw, 50, 6);
    ctx.fill();
    text(ctx, counter, w - M - cw / 2, 100, { weight: 600, size: 30, colour: theme.accent, align: 'center', family: MONO });
    text(ctx, who || 'Made in LUNA', M, h - 76, { weight: 500, size: 28, colour: theme.grey });
    text(ctx, 'universe.uaudio.com', w - M, h - 76, { weight: 500, size: 28, colour: theme.grey, align: 'right' });
  }
}

// ---- Scenes -------------------------------------------------------------------------------
// Each draws into the box (x, y, w, h) at progress t, and may answer a hover at (hx, hy).

/** The months a scene covers: the user's active span, or the whole year. */
function monthsOf(scene) {
  const { from = 0, to = 11 } = scene.span ?? {};
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

const weekIndex = (date, year) => Math.max(0, Math.floor((date - new Date(year, 0, 1)) / (7 * DAY)));

/** LUNA: sessions as tracks, the weeks they were worked on as clips, a playhead sweeping the span. */
function timelineScene(ctx, theme, card, s, box, t, hover) {
  const lanes = s.lanes.slice(0, 7);
  if (!lanes.length) return;
  const year = card.scene.year;
  const months = monthsOf(card.scene);
  const w0 = weekIndex(new Date(year, months[0], 1), year);
  const w1 = weekIndex(new Date(year, months.at(-1) + 1, 0), year);
  const weeks = w1 - w0 + 1;
  const head = 220;
  const x0 = box.x + head;
  const span = box.w - head;
  const X = (wk) => x0 + ((wk - w0) / weeks) * span;
  const laneH = Math.min(130, (box.h - 70) / lanes.length);
  box = { ...box, y: box.y + Math.max(0, (box.h - 70 - lanes.length * laneH) / 2) };
  const top = box.y + 60;
  // The ruler: a bar per month, named when there's room.
  for (const m of months) {
    const x = X(weekIndex(new Date(year, m, 1), year));
    text(ctx, months.length <= 6 ? MONTH_NAMES[m] : String(m + 1), x + 6, box.y + 30, { weight: 600, size: 24, colour: theme.grey, family: months.length <= 6 ? FONT : MONO });
    ctx.fillStyle = theme.line;
    ctx.fillRect(x, box.y + 40, 2, 14 + lanes.length * laneH);
  }
  // With few months, each week gets its own beat line too.
  if (weeks <= 26)
    for (let wk = w0; wk <= w1; wk++) {
      ctx.fillStyle = theme.line + '66';
      ctx.fillRect(X(wk), box.y + 54, 1, lanes.length * laneH);
    }
  const sweep = seg(t, 0.15, 0.95);
  lanes.forEach((lane, i) => {
    const y = top + i * laneH;
    const colour = theme.lanes[i % theme.lanes.length];
    ctx.fillStyle = theme.panel;
    round(ctx, box.x, y + 6, head - 16, laneH - 12, 6);
    ctx.fill();
    ctx.fillStyle = colour;
    ctx.fillRect(box.x, y + 6, 8, laneH - 12);
    const name = lane.name.length > 13 ? `${lane.name.slice(0, 12)}…` : lane.name;
    text(ctx, name, box.x + 24, y + laneH / 2 + 10, { weight: 600, size: 26, colour: theme.ink });
    // Runs of worked weeks become clips.
    for (let wk = w0; wk <= w1; wk++) {
      if (!lane.weeks[wk] || (wk > w0 && lane.weeks[wk - 1])) continue;
      let end = wk;
      while (end < w1 && lane.weeks[end + 1]) end++;
      const cx = X(wk) + 2;
      const cw = Math.max(10, X(end + 1) - X(wk) - 4);
      const shown = clamp((x0 + sweep * span - cx) / cw) * cw;
      if (shown <= 0) continue;
      ctx.save();
      round(ctx, cx, y + 8, shown, laneH - 16, 6);
      ctx.clip();
      ctx.fillStyle = colour + '55';
      ctx.fillRect(cx, y + 8, cw, laneH - 16);
      ctx.fillStyle = colour;
      ctx.fillRect(cx, y + 8, cw, 14);
      if (cw > 120) text(ctx, lane.name, cx + 10, y + laneH - 22, { weight: 600, size: 20, colour: theme.ink, alpha: 0.8 });
      ctx.restore();
    }
  });
  // The playhead.
  const px = x0 + sweep * span;
  ctx.fillStyle = theme.ink;
  ctx.fillRect(px, box.y + 40, 3, 14 + lanes.length * laneH);
  ctx.beginPath();
  ctx.moveTo(px - 12, box.y + 40);
  ctx.lineTo(px + 15, box.y + 40);
  ctx.lineTo(px + 1.5, box.y + 56);
  ctx.fill();
  if (hover && hover.x >= x0 && hover.x <= x0 + span && hover.y >= top && hover.y <= top + lanes.length * laneH) {
    const lane = lanes[Math.floor((hover.y - top) / laneH)];
    const wk = w0 + Math.floor(((hover.x - x0) / span) * weeks);
    const date = new Date(year, 0, 1 + wk * 7);
    readout(ctx, theme, hover.x, hover.y, `${lane.name}, week of ${prettyDay(dayKey(date))}`, lane.weeks[wk] ? 'Worked on' : 'Quiet', s.width);
  }
}

/** LUNA: a month per channel meter, lit in segments. */
function monthsScene(ctx, theme, card, s, box, t, hover) {
  const months = monthsOf(card.scene);
  // Three months or fewer: a meter a week, so a short year still has something to show.
  if (months.length <= 3 && card.scene.weekly) return weeksMeters(ctx, theme, card, s, box, t, hover, months);
  const values = months.map((m) => card.scene.values[m]);
  const max = Math.max(...values, 0);
  const pitch = box.w / months.length;
  const meterW = Math.min(pitch * 0.58, 150);
  const top = box.y + 20;
  const base = box.y + box.h - 50;
  const segH = 18;
  const segs = Math.floor((base - top) / segH);
  values.forEach((v, i) => {
    const m = months[i];
    const x = box.x + i * pitch + (pitch - meterW) / 2;
    const lit = max > 0 ? Math.round((v / max) * segs * seg(t, 0.1 + i * 0.03, 0.6 + i * 0.03)) : 0;
    const hot = m === card.scene.highlight;
    for (let k = 0; k < segs; k++) {
      ctx.fillStyle = k < lit ? (k > segs * 0.85 ? theme.hot : hot || card.scene.highlight < 0 ? theme.accent : theme.grey) : theme.panel;
      ctx.fillRect(x, base - (k + 1) * segH + 4, meterW, segH - 6);
    }
    text(ctx, months.length <= 6 ? MONTH_NAMES[m] : MONTHS[m], x + meterW / 2, base + 40, { weight: 600, size: 26, colour: hot ? theme.accent : theme.grey, align: 'center' });
  });
  if (hover && hover.x >= box.x && hover.x <= box.x + box.w && hover.y >= top && hover.y <= base) {
    const i = Math.min(months.length - 1, Math.floor((hover.x - box.x) / pitch));
    readout(ctx, theme, box.x + i * pitch + pitch / 2, top + 20, MONTH_NAMES[months[i]], `${Math.round(values[i] * 10) / 10}${card.scene.unit === 'h' ? ' hours' : ' minutes'}`, s.width);
  }
}

/** LUNA: a meter a week across a short span, each labelled with its Monday. */
function weeksMeters(ctx, theme, card, s, box, t, hover, months) {
  const year = card.scene.year;
  const w0 = weekIndex(new Date(year, months[0], 1), year);
  const w1 = Math.min(weekIndex(new Date(year, months.at(-1) + 1, 0), year), weekIndex(new Date(Math.min(Date.now(), new Date(year, 11, 31))), year));
  const weeks = Array.from({ length: w1 - w0 + 1 }, (_, i) => w0 + i);
  const values = weeks.map((w) => card.scene.weekly[w] ?? 0);
  const max = Math.max(...values, 0);
  const peak = values.indexOf(max);
  const pitch = box.w / weeks.length;
  const meterW = Math.min(pitch * 0.62, 120);
  const top = box.y + 20;
  const base = box.y + box.h - 56;
  const segH = 18;
  const segs = Math.floor((base - top) / segH);
  // A week's first day, but never before the span starts: a November chart starts on 1 Nov.
  const monday = (w) => new Date(Math.max(new Date(year, 0, 1 + w * 7), new Date(year, months[0], 1)));
  values.forEach((v, i) => {
    const x = box.x + i * pitch + (pitch - meterW) / 2;
    const lit = max > 0 ? Math.round((v / max) * segs * seg(t, 0.1 + i * 0.04, 0.6 + i * 0.04)) : 0;
    for (let k = 0; k < segs; k++) {
      ctx.fillStyle = k < lit ? (k > segs * 0.85 ? theme.hot : i === peak ? theme.accent : theme.grey) : theme.panel;
      ctx.fillRect(x, base - (k + 1) * segH + 4, meterW, segH - 6);
    }
    if (weeks.length <= 8 || i % 2 === 0) text(ctx, prettyDay(dayKey(monday(weeks[i]))), x + meterW / 2, base + 42, { weight: 600, size: 22, colour: i === peak ? theme.accent : theme.grey, align: 'center' });
  });
  if (hover && hover.x >= box.x && hover.x <= box.x + box.w && hover.y >= top && hover.y <= base) {
    const i = Math.min(weeks.length - 1, Math.floor((hover.x - box.x) / pitch));
    readout(ctx, theme, box.x + i * pitch + pitch / 2, top + 20, `Week of ${prettyDay(dayKey(monday(weeks[i])))}`, `${Math.round(values[i] * 10) / 10}${card.scene.unit === 'h' ? ' hours' : ' minutes'}`, s.width);
  }
}

/** LUNA: the active months as calendars, each day brighter the more you did. Fewer months, bigger days. */
function heatmapScene(ctx, theme, card, s, box, t, hover) {
  const { year, days, mark, range } = card.scene;
  const months = monthsOf(card.scene);
  const n = months.length;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  const rows = Math.ceil(n / cols);
  const gapX = 36;
  const gapY = 30;
  const head = n <= 2 ? 92 : 52; // month name, and day initials when the calendars are big
  const cell = Math.min(110, (box.w - (cols - 1) * gapX) / cols / 7, (box.h - rows * (head + gapY)) / (rows * 6));
  const monthW = cell * 7;
  const gridW = cols * monthW + (cols - 1) * gapX;
  const x0 = box.x + (box.w - gridW) / 2;
  const y0 = box.y + Math.max(0, (box.h - rows * (cell * 6 + head + gapY)) / 2);
  const max = Math.max(...Object.values(days), 1);
  const total = daysSoFar(year);
  const firstShown = Math.round((new Date(year, months[0], 1) - new Date(year, 0, 1)) / DAY);
  const shown = firstShown + Math.floor(seg(t, 0.05, 0.85) * (total - firstShown));
  const nameSize = Math.min(40, Math.max(28, cell * 0.5));
  let hit = null;
  months.forEach((m, mi) => {
    const mx = x0 + (mi % cols) * (monthW + gapX);
    const my = y0 + Math.floor(mi / cols) * (cell * 6 + head + gapY);
    const tag = `${year}-${String(m + 1).padStart(2, '0')}`;
    const busy = range ? range[0].slice(0, 7) <= tag && range[1].slice(0, 7) >= tag : mark?.startsWith(tag);
    text(ctx, n <= 2 ? Wrapped.MONTHS[m] : MONTH_NAMES[m], mx, my + nameSize, { weight: 800, size: nameSize, colour: busy ? theme.accent : theme.grey });
    if (n <= 2) 'MTWTFSS'.split('').forEach((d, i) => text(ctx, d, mx + i * cell + cell / 2, my + head - 10, { weight: 600, size: 22, colour: theme.grey, align: 'center' }));
    // Weeks start on Monday, as a UK calendar does.
    const lead = (new Date(year, m, 1).getDay() + 6) % 7;
    const inMonth = new Date(year, m + 1, 0).getDate();
    for (let d = 1; d <= inMonth; d++) {
      const date = new Date(year, m, d);
      const nDay = Math.round((date - new Date(year, 0, 1)) / DAY);
      const key = dayKey(date);
      const i = lead + d - 1;
      const x = mx + (i % 7) * cell;
      const y = my + head + Math.floor(i / 7) * cell;
      const v = days[key] ?? 0;
      const inRange = range && key >= range[0] && key <= range[1];
      const future = nDay >= total;
      ctx.globalAlpha = future ? 0.35 : 1;
      ctx.fillStyle = theme.panel;
      if (!future && nDay <= shown && v > 0) {
        ctx.globalAlpha = 0.3 + 0.7 * Math.sqrt(v / max);
        ctx.fillStyle = range && !inRange ? theme.grey : theme.accent;
      }
      const pad = Math.max(2, cell * 0.06);
      round(ctx, x + pad, y + pad, cell - 2 * pad, cell - 2 * pad, Math.max(4, cell * 0.14));
      ctx.fill();
      ctx.globalAlpha = 1;
      if (cell >= 60) text(ctx, String(d), x + cell / 2, y + cell / 2 + 9, { weight: 600, size: Math.round(cell * 0.28), colour: !future && v > 0 && nDay <= shown ? theme.bg : theme.grey, align: 'center', alpha: future ? 0.5 : 0.9 });
      if (!future && nDay <= shown && (key === mark || inRange) && seg(t, 0.75, 1) > 0) {
        ctx.strokeStyle = theme.ink;
        ctx.lineWidth = 3;
        ctx.globalAlpha = seg(t, 0.75, 1);
        round(ctx, x, y, cell, cell, Math.max(6, cell * 0.16));
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (hover && hover.x >= x && hover.x < x + cell && hover.y >= y && hover.y < y + cell && !future) hit = { x: x + cell / 2, y, key, v };
    }
  });
  if (hit) readout(ctx, theme, hit.x, hit.y, prettyDay(hit.key), hit.v ? `${hit.v.toLocaleString('en-GB')} edits` : 'Day off', s.width);
}

/** LUNA: the longest sitting as one long clip on a clock ruler. */
function sittingScene(ctx, theme, card, s, box, t) {
  const { start, hours } = card.scene;
  const from = new Date(start);
  const startHour = from.getHours() + from.getMinutes() / 60;
  const lo = Math.floor(startHour) - 1;
  const hi = Math.ceil(startHour + hours) + 1;
  const scale = box.w / (hi - lo);
  const y = box.y + Math.max(40, box.h / 2 - 200);
  for (let hr = lo; hr <= hi; hr++) {
    const x = box.x + (hr - lo) * scale;
    ctx.fillStyle = theme.line;
    ctx.fillRect(x, y, 2, 340);
    const h24 = ((hr % 24) + 24) % 24;
    if ((hr - lo) % Math.max(1, Math.round((hi - lo) / 8)) === 0) text(ctx, `${h24 % 12 || 12}${h24 < 12 ? 'am' : 'pm'}`, x + 6, y - 14, { weight: 600, size: 24, colour: theme.grey, family: MONO });
  }
  const cx = box.x + (startHour - lo) * scale;
  const cw = hours * scale * seg(t, 0.1, 0.9);
  ctx.fillStyle = theme.accent + '55';
  round(ctx, cx, y + 40, cw, 260, 10);
  ctx.fill();
  ctx.fillStyle = theme.accent;
  round(ctx, cx, y + 40, cw, 34, [10, 10, 0, 0]);
  ctx.fill();
  if (cw > 220) text(ctx, 'One sitting', cx + 24, y + 120, { weight: 700, size: 34, colour: theme.ink });
  // A rough waveform inside the clip, from the clip's own length, so it reads as audio.
  const rand = seeded(start);
  ctx.fillStyle = theme.accent;
  for (let x = cx + 20; x < cx + cw - 20; x += 10) {
    const a = 16 + rand() * 90;
    ctx.fillRect(x, y + 220 - a / 2, 5, a);
  }
}

/** LUNA: saves around a 24-hour dial, with a hand at the latest one. */
function clockScene(ctx, theme, card, s, box, t, hover) {
  const values = card.scene.values;
  const max = Math.max(...values, 1);
  const r = Math.min(box.w, box.h) / 2 - 40;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const inner = r * 0.38;
  const grow = seg(t, 0.1, 0.8);
  for (let hr = 0; hr < 24; hr++) {
    const a = (hr / 24) * Math.PI * 2 - Math.PI / 2;
    const len = (r - inner) * (values[hr] / max) * grow + 6;
    ctx.strokeStyle = hr < 5 ? theme.accent : theme.line;
    ctx.lineWidth = ((Math.PI * 2 * inner) / 24) * 0.55;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * (inner + len), cy + Math.sin(a) * (inner + len));
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  for (const [hr, label] of [[0, 'midnight'], [6, '6am'], [12, 'noon'], [18, '6pm']]) {
    const a = (hr / 24) * Math.PI * 2 - Math.PI / 2;
    text(ctx, label, cx + Math.cos(a) * (r + 34), cy + Math.sin(a) * (r + 34) + 10, { weight: 600, size: 24, colour: hr === 0 ? theme.accent : theme.grey, align: 'center' });
  }
  if (card.scene.latest) {
    const d = new Date(card.scene.latest);
    const at = d.getHours() + d.getMinutes() / 60;
    const a = (at / 24) * Math.PI * 2 * seg(t, 0.3, 1) - Math.PI / 2;
    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * (inner - 20), cy + Math.sin(a) * (inner - 20));
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.fillStyle = theme.ink;
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.fill();
  }
  if (hover) {
    const dx = hover.x - cx;
    const dy = hover.y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > inner && dist < r + 20) {
      const hr = Math.floor((((Math.atan2(dy, dx) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2)) * 24);
      readout(ctx, theme, hover.x, hover.y, `${hr % 12 || 12}${hr < 12 ? 'am' : 'pm'} to ${(hr + 1) % 12 || 12}${hr + 1 < 12 || hr + 1 === 24 ? 'am' : 'pm'}`, `${values[hr]} saves`, s.width);
    }
  }
}

/** LUNA: the top plugins as an insert rack. */
function rackScene(ctx, theme, card, s, box, t) {
  const rows = card.scene.rows.slice(0, 5);
  const max = Math.max(...rows.map((r) => r.value), 1);
  const slot = Math.min(150, (box.h - 60) / rows.length);
  box = { ...box, y: box.y + Math.max(0, (box.h - 60 - rows.length * slot) / 2) };
  rows.forEach((r, i) => {
    const p = seg(t, 0.08 * i, 0.4 + 0.08 * i);
    if (p <= 0) return;
    const y = box.y + i * slot;
    const x = box.x + (1 - p) * 120;
    ctx.globalAlpha = p;
    ctx.fillStyle = theme.panel;
    round(ctx, x, y, box.w, slot - 16, 8);
    ctx.fill();
    if (i === 0) {
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 3;
      round(ctx, x, y, box.w, slot - 16, 8);
      ctx.stroke();
    }
    // The slot's power light.
    ctx.fillStyle = i === 0 ? theme.accent : theme.grey;
    ctx.beginPath();
    ctx.arc(x + 36, y + (slot - 16) / 2, 9, 0, Math.PI * 2);
    ctx.fill();
    const size = fit(ctx, r.label, 600, 34, box.w - 300, 22);
    text(ctx, r.label, x + 70, y + (slot - 16) / 2 + 12, { weight: 600, size, colour: theme.ink });
    // A level, as a short meter on the right.
    const mw = 160;
    ctx.fillStyle = theme.panel2;
    ctx.fillRect(x + box.w - mw - 90, y + (slot - 16) / 2 - 5, mw, 10);
    ctx.fillStyle = i === 0 ? theme.accent : theme.body;
    ctx.fillRect(x + box.w - mw - 90, y + (slot - 16) / 2 - 5, mw * (r.value / max) * p, 10);
    text(ctx, String(r.value), x + box.w - 30, y + (slot - 16) / 2 + 12, { weight: 700, size: 32, colour: theme.ink, align: 'right' });
    ctx.globalAlpha = 1;
  });
  text(ctx, 'Sessions using it', box.x, box.y + rows.length * slot + 20, { weight: 500, size: 24, colour: theme.grey });
}

/**
 * At most `max` Add Ons, best first (the list comes ranked): when there are more, the last place
 * goes to a "+N" tile for the rest, so a big catalogue never overflows or hides that it's big.
 */
function showable(items, max) {
  if (items.length <= max) return items;
  return [...items.slice(0, max - 1), { name: `${items.length - max + 1} more`, more: items.length - max + 1 }];
}

/**
 * Universe: an Add On's icon. The real one from Universe when the helper brought it; otherwise a
 * stand-in panel of coloured controls in the style of Discover's icons.
 */
function tile(ctx, theme, item, x, y, size, images) {
  // The overflow: "+21" in a tile of the same shape, for the Add Ons that don't fit.
  if (item?.more) {
    ctx.fillStyle = '#1b1d24';
    round(ctx, x, y, size, size, size * 0.2);
    ctx.fill();
    ctx.strokeStyle = theme.outline ?? '#ffffff1f';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.save();
    ctx.font = font(800, Math.round(size * 0.3));
    const label = `+${item.more}`;
    const lw = ctx.measureText(label).width;
    ctx.fillStyle = theme.hot ? gradient(ctx, x + size / 2 - lw / 2, x + size / 2 + lw / 2, theme) : theme.accent;
    ctx.textAlign = 'center';
    ctx.fillText(label, x + size / 2, y + size / 2 + size * 0.1);
    ctx.restore();
    return;
  }
  const name = typeof item === 'string' ? item : item.name;
  const img = images?.[item?.icon];
  if (img?.complete && img.naturalWidth) {
    ctx.save();
    round(ctx, x, y, size, size, size * 0.2);
    ctx.clip();
    ctx.drawImage(img, x, y, size, size);
    ctx.restore();
    ctx.strokeStyle = '#ffffff1f';
    ctx.lineWidth = 2;
    round(ctx, x, y, size, size, size * 0.2);
    ctx.stroke();
    return;
  }
  const rand = seeded(name);
  ctx.fillStyle = '#1b1d24';
  round(ctx, x, y, size, size, size * 0.16);
  ctx.fill();
  ctx.strokeStyle = '#ffffff14';
  ctx.lineWidth = 2;
  ctx.stroke();
  const palette = ['#b48cff', '#f7c449', '#4fa3ff', '#ff6b4a', '#19edc1', '#ff6b9d'];
  const pad = size * 0.2;
  const rows = 3 + Math.floor(rand() * 2);
  const rh = (size - 2 * pad) / rows;
  for (let r = 0; r < rows; r++) {
    const c = palette[Math.floor(rand() * palette.length)];
    const kind = rand();
    const ry = y + pad + r * rh + rh * 0.2;
    if (kind < 0.4) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x + pad + rh * 0.3, ry + rh * 0.3, rh * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff55';
      ctx.fillRect(x + pad + rh * 0.8, ry + rh * 0.22, (size - 2 * pad) * (0.3 + rand() * 0.5), rh * 0.16);
    } else {
      const segs = 2 + Math.floor(rand() * 3);
      const sw = (size - 2 * pad) / segs;
      for (let k = 0; k < segs; k++) {
        ctx.fillStyle = rand() > 0.4 ? palette[Math.floor(rand() * palette.length)] : '#ffffff33';
        ctx.fillRect(x + pad + k * sw, ry, sw - size * 0.03, rh * 0.5);
      }
    }
  }
}

function tilesScene(ctx, theme, card, s, box, t) {
  const items = showable(card.scene.items, 6);
  if (!items.length) return;
  const cols = items.length <= 2 ? items.length : items.length <= 4 ? 2 : 3;
  const rows = Math.ceil(items.length / cols);
  const size = Math.min((box.w - (cols - 1) * 40) / cols, (box.h - rows * 70) / rows);
  const gridW = cols * size + (cols - 1) * 40;
  items.forEach((item, i) => {
    const p = seg(t, 0.1 + i * 0.1, 0.5 + i * 0.1);
    if (p <= 0) return;
    const x = box.x + (box.w - gridW) / 2 + (i % cols) * (size + 40);
    const y = box.y + Math.floor(i / cols) * (size + 70);
    ctx.save();
    ctx.globalAlpha = p;
    ctx.translate(x + size / 2, y + size / 2);
    ctx.scale(0.8 + 0.2 * p, 0.8 + 0.2 * p);
    tile(ctx, theme, item, -size / 2, -size / 2, size, s.images);
    ctx.restore();
    ctx.globalAlpha = p;
    const label = item.more ? 'more' : item.name.length > 16 ? `${item.name.slice(0, 15)}…` : item.name;
    text(ctx, label, x + size / 2, y + size + 44, { weight: 700, size: 28, colour: theme.ink, align: 'center' });
    ctx.globalAlpha = 1;
  });
}

/** Universe: day by day from the first day of stats. A short run is a bar a day; a long one a line. */
function lineScene(ctx, theme, card, s, box, t, hover) {
  const { from, to, days, mark } = card.scene;
  if (!from || !to) return;
  const start = new Date(`${from}T12:00:00`);
  const total = Math.round((new Date(`${to}T12:00:00`) - start) / DAY) + 1;
  const keyAt = (i) => dayKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const values = Array.from({ length: total }, (_, i) => days[keyAt(i)] ?? 0);
  const bars = total <= 60;
  // A long run gets a week's rolling mean, so it reads without hiding the spikes.
  const shape = bars
    ? values
    : values.map((_, i) => {
        const part = values.slice(Math.max(0, i - 3), i + 4);
        return part.reduce((a, b) => a + b, 0) / part.length;
      });
  const max = Math.max(...shape, 1);
  const top = box.y + 90;
  const base = box.y + box.h - 60;
  const pitch = box.w / total;
  const X = (i) => (bars ? box.x + i * pitch + pitch / 2 : box.x + (i / Math.max(1, total - 1)) * box.w);
  const Y = (v) => base - (v / max) * (base - top);
  const markAt = mark ? Math.round((new Date(`${mark}T12:00:00`) - start) / DAY) : -1;

  if (bars) {
    const bw = Math.max(6, pitch * 0.66);
    for (let i = 0; i < total; i++) {
      const grow = seg(t, 0.05 + (i / total) * 0.5, 0.45 + (i / total) * 0.5);
      const h = Math.max(6, (base - Y(shape[i])) * grow);
      ctx.fillStyle = i === markAt ? gradient(ctx, X(i) - bw / 2, X(i) + bw / 2, theme) : shape[i] > 0 ? theme.hot + '99' : theme.line;
      round(ctx, X(i) - bw / 2, base - h, bw, h, Math.min(bw / 2, 10));
      ctx.fill();
    }
  } else {
    const end = Math.max(1, Math.floor(seg(t, 0.05, 0.9) * total));
    ctx.beginPath();
    ctx.moveTo(X(0), base);
    for (let i = 0; i < end; i++) ctx.lineTo(X(i), Y(shape[i]));
    ctx.lineTo(X(end - 1), base);
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, top, 0, base);
    fill.addColorStop(0, theme.hot + '55');
    fill.addColorStop(1, theme.hot + '00');
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < end; i++) (i ? ctx.lineTo : ctx.moveTo).call(ctx, X(i), Y(shape[i]));
    ctx.strokeStyle = gradient(ctx, box.x, box.x + box.w, theme);
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.fillStyle = theme.line;
  ctx.fillRect(box.x, base + 2, box.w, 2);
  // Dates along the bottom: about five, on whole days.
  const every = Math.max(1, Math.ceil(total / 5));
  for (let i = 0; i < total; i += every) text(ctx, prettyDay(keyAt(i)), X(i), base + 42, { weight: 600, size: 24, colour: theme.grey, align: i === 0 ? 'left' : 'center' });

  if (markAt >= 0 && markAt < total && seg(t, 0.7, 1) > 0) {
    const x = X(markAt);
    const y = Y(shape[markAt]);
    const label = `Best day, ${prettyDay(mark)}`;
    const lw = width(ctx, label, 700, 26) + 36;
    const lx = clamp(x - lw / 2, box.x, box.x + box.w - lw);
    ctx.globalAlpha = seg(t, 0.7, 1);
    ctx.fillStyle = gradient(ctx, lx, lx + lw, theme);
    round(ctx, lx, y - 74, lw, 48, 24);
    ctx.fill();
    text(ctx, label, lx + lw / 2, y - 41, { weight: 700, size: 26, colour: theme.bg, align: 'center' });
    ctx.globalAlpha = 1;
  }
  if (hover && hover.x >= box.x && hover.x <= box.x + box.w && hover.y >= top - 60 && hover.y <= base) {
    const i = clamp(bars ? Math.floor((hover.x - box.x) / pitch) : Math.round(((hover.x - box.x) / box.w) * (total - 1)), 0, total - 1);
    if (!bars) {
      ctx.fillStyle = theme.ink;
      ctx.fillRect(X(i) - 1, top, 2, base - top);
    }
    readout(ctx, theme, X(i), Math.min(Y(shape[i]), base - 40), prettyDay(keyAt(i)), `${Math.round(values[i] * 10) / 10} ${card.scene.unit}`, s.width);
  }
}

/** Universe: one dot per producer (or per handful), filling in. */
function crowdScene(ctx, theme, card, s, box, t) {
  const count = card.scene.count;
  const per = count <= 240 ? 1 : Math.ceil(count / 240);
  const dots = Math.ceil(count / per);
  const cols = Math.ceil(Math.sqrt(dots * (box.w / (box.h - 60))));
  const pitch = Math.min(box.w / cols, 64);
  const r = pitch * 0.36;
  const on = Math.floor(seg(t, 0.05, 0.85) * dots);
  for (let i = 0; i < dots; i++) {
    const x = box.x + (i % cols) * pitch + pitch / 2;
    const y = box.y + Math.floor(i / cols) * pitch + pitch / 2;
    ctx.fillStyle = i < on ? gradient(ctx, x - r, x + r, theme) : theme.panel2;
    ctx.beginPath();
    ctx.arc(x, y - r * 0.35, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.55, r * 0.7, r * 0.45, 0, Math.PI, 0);
    ctx.fill();
  }
  text(ctx, per === 1 ? 'Each one is a person' : `Each one is ${per} people`, box.x, box.y + Math.ceil(dots / cols) * pitch + 40, { weight: 500, size: 26, colour: theme.grey });
}

/** Universe: the Add Ons ranked, each as a Discover-style row card. */
function leaderboardScene(ctx, theme, card, s, box, t) {
  const rows = card.scene.rows.slice(0, 5);
  const rowH = Math.min(190, box.h / rows.length);
  box = { ...box, y: box.y + Math.max(0, (box.h - rows.length * rowH) / 2) };
  const max = Math.max(...rows.map((r) => r.value), 1);
  rows.forEach((r, i) => {
    const p = seg(t, 0.08 * i, 0.45 + 0.08 * i);
    if (p <= 0) return;
    const y = box.y + i * rowH + (1 - p) * 40;
    ctx.globalAlpha = p;
    ctx.fillStyle = theme.panel;
    round(ctx, box.x, y, box.w, rowH - 18, 18);
    ctx.fill();
    ctx.strokeStyle = i === 0 ? theme.outline : theme.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    text(ctx, String(i + 1), box.x + 34, y + (rowH - 18) / 2 + 12, { weight: 800, size: 34, colour: i === 0 ? theme.accent : theme.grey });
    const ts = rowH - 46;
    tile(ctx, theme, { name: r.label, icon: r.icon }, box.x + 76, y + 14, ts, s.images);
    const size = fit(ctx, r.label, 700, 32, box.w - ts - 330, 22);
    text(ctx, r.label, box.x + 96 + ts, y + (rowH - 18) / 2 + 12, { weight: 700, size, colour: theme.ink });
    ctx.fillStyle = theme.panel2;
    ctx.fillRect(box.x + box.w - 200, y + (rowH - 18) / 2 + 26, 160, 6);
    ctx.fillStyle = gradient(ctx, box.x + box.w - 200, box.x + box.w - 40, theme);
    ctx.fillRect(box.x + box.w - 200, y + (rowH - 18) / 2 + 26, 160 * (r.value / max) * p, 6);
    text(ctx, r.display, box.x + box.w - 40, y + (rowH - 18) / 2 + 6, { weight: 700, size: 32, colour: theme.ink, align: 'right' });
    ctx.globalAlpha = 1;
  });
}

/** Universe: views down to installs, each step as a pill in a chip colour. */
function funnelScene(ctx, theme, card, s, box, t) {
  const steps = card.scene.steps;
  const max = Math.max(...steps.map(([, v]) => v), 1);
  const rowH = Math.min(170, box.h / steps.length);
  box = { ...box, y: box.y + Math.max(0, (box.h - steps.length * rowH) / 2) };
  steps.forEach(([label, v], i) => {
    const p = seg(t, 0.1 * i, 0.5 + 0.1 * i);
    const [bg, fg] = theme.chips[i % theme.chips.length];
    // Log scale, so downloads are still visible next to views.
    const w = Math.max(260, (Math.log10(v + 1) / Math.log10(max + 1)) * box.w) * p;
    const y = box.y + i * rowH;
    ctx.fillStyle = bg;
    round(ctx, box.x + (box.w - w) / 2, y, w, rowH - 24, (rowH - 24) / 2);
    ctx.fill();
    if (p > 0.5) {
      ctx.globalAlpha = (p - 0.5) * 2;
      text(ctx, label.toUpperCase(), box.x + (box.w - w) / 2 + 36, y + (rowH - 24) / 2 + 10, { weight: 700, size: 24, colour: fg, tracking: 2 });
      text(ctx, v.toLocaleString('en-GB'), box.x + (box.w + w) / 2 - 36, y + (rowH - 24) / 2 + 12, { weight: 800, size: 36, colour: fg, align: 'right' });
      ctx.globalAlpha = 1;
    }
  });
}

/** The personality, spinning through the others before it lands. */
function spinScene(ctx, theme, card, s, box, t, hover, kind) {
  const options = card.scene.options;
  const final = options.indexOf(card.big);
  const p = seg(t, 0, 0.8);
  // Three times round the reel, then land.
  const pos = (final + options.length * 3) * p;
  const step = 150;
  const cy = box.y + box.h / 2;
  ctx.save();
  round(ctx, box.x, cy - step * 1.5, box.w, step * 3, 20);
  ctx.clip();
  for (let k = -2; k <= 2; k++) {
    const idx = Math.floor(pos) + k;
    const name = options[((idx % options.length) + options.length) % options.length];
    const y = cy + (idx - pos) * step;
    const near = 1 - Math.min(1, Math.abs(idx - pos));
    const size = fit(ctx, name, 800, 92, box.w - 80, 40);
    ctx.save();
    if (near > 0.5 && p >= 1) {
      if (kind === 'universe') {
        const w = width(ctx, name, 800, size);
        ctx.fillStyle = gradient(ctx, box.x + box.w / 2 - w / 2, box.x + box.w / 2 + w / 2, theme);
      } else ctx.fillStyle = theme.accent;
    } else ctx.fillStyle = theme.grey;
    ctx.globalAlpha = 0.25 + 0.75 * near;
    ctx.font = font(800, size);
    ctx.textAlign = 'center';
    ctx.fillText(name, box.x + box.w / 2, y + size * 0.35);
    ctx.restore();
  }
  ctx.restore();
  ctx.strokeStyle = kind === 'universe' ? theme.outline : theme.line;
  ctx.lineWidth = 3;
  round(ctx, box.x, cy - step / 2, box.w, step, 16);
  ctx.stroke();
}

/** Universe: the year as a Discover listing card. */
function listingScene(ctx, theme, card, s, outer, t) {
  const p = seg(t, 0, 0.6);
  const pad = 40;
  const cols = 3;
  const rows = Math.ceil(card.summary.length / cols);
  const cellH = 128;
  // The card is as tall as what's in it: artwork, name, handle, then the stats grid.
  const fixed = 22 + 40 + 70 + 52 + 44 + rows * cellH + pad;
  const art = clamp(outer.h - fixed, 160, 300);
  const natural = Math.min(outer.h, fixed + art);
  const box = { ...outer, y: outer.y + Math.max(0, (outer.h - natural) / 2), h: natural };
  ctx.globalAlpha = p;
  const y = box.y + (1 - p) * 60;
  ctx.fillStyle = theme.panel;
  round(ctx, box.x, y, box.w, box.h, 28);
  ctx.fill();
  ctx.strokeStyle = theme.outline;
  ctx.lineWidth = 3;
  ctx.stroke();
  const glow = ctx.createLinearGradient(box.x, y, box.x + box.w, y + art);
  glow.addColorStop(0, '#2b2340');
  glow.addColorStop(1, '#1d3a44');
  ctx.fillStyle = glow;
  round(ctx, box.x + 22, y + 22, box.w - 44, art, 18);
  ctx.fill();
  const items = showable(card.scene.items, 4);
  const ts = Math.min(art * 0.62, (box.w - 120) / Math.max(1, items.length) - 24);
  items.forEach((item, i) => tile(ctx, theme, item, box.x + box.w / 2 - (items.length * (ts + 24) - 24) / 2 + i * (ts + 24), y + 22 + (art - ts) / 2, ts, s.images));
  let ty = y + 22 + art + 40 + 56;
  const size = fit(ctx, card.big, 800, 64, box.w - 2 * pad, 36);
  text(ctx, card.big, box.x + pad, ty, { weight: 800, size, colour: theme.ink, tracking: -1 });
  ty += 52;
  const handle = s.who || '@you';
  avatar(ctx, theme, handle, s.face, box.x + pad + 18, ty - 10, 18);
  text(ctx, handle, box.x + pad + 48, ty, { weight: 600, size: 28, colour: theme.body });
  ty += 44;
  // The stats as a ruled grid: the figure big, what it is small under it.
  const cellW = (box.w - 2 * pad) / cols;
  card.summary.forEach(([label, value], i) => {
    const cx = box.x + pad + (i % cols) * cellW;
    const cy = ty + Math.floor(i / cols) * cellH;
    if (i % cols === 0) {
      ctx.fillStyle = theme.line;
      ctx.fillRect(box.x + pad, cy, box.w - 2 * pad, 2);
    }
    if (i % cols) {
      ctx.fillStyle = theme.line;
      ctx.fillRect(cx, cy + 24, 2, cellH - 40);
    }
    const inset = i % cols ? 24 : 0;
    const vs = fit(ctx, String(value), 800, 50, cellW - inset - 16, 26);
    ctx.save();
    ctx.font = font(800, vs);
    ctx.fillStyle = i === 0 ? gradient(ctx, cx + inset, cx + inset + ctx.measureText(String(value)).width, theme) : theme.ink;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '-1px';
    ctx.fillText(String(value), cx + inset, cy + 66);
    ctx.restore();
    text(ctx, label, cx + inset, cy + 102, { weight: 500, size: 24, colour: theme.grey });
  });
  ctx.globalAlpha = 1;
}

/** LUNA: the summary as a ruled sheet. */
function summaryScene(ctx, theme, card, s, box, t) {
  const rows = card.summary;
  const row = Math.min(104, box.h / Math.max(1, rows.length));
  rows.forEach(([label, value], i) => {
    const p = seg(t, 0.06 * i, 0.4 + 0.06 * i);
    const y = box.y + i * row;
    ctx.globalAlpha = p;
    ctx.fillStyle = theme.line;
    ctx.fillRect(box.x, y, box.w, 2);
    text(ctx, label, box.x, y + row / 2 + 14, { weight: 500, size: 36, colour: theme.body });
    const vs = fit(ctx, String(value), 700, 46, box.w * 0.55, 26);
    text(ctx, String(value), box.x + box.w, y + row / 2 + 16, { weight: 700, size: vs, colour: i === 0 ? theme.accent : theme.ink, align: 'right' });
    ctx.globalAlpha = 1;
  });
}

const SCENES = { timeline: timelineScene, months: monthsScene, heatmap: heatmapScene, sitting: sittingScene, clock: clockScene, rack: rackScene, tiles: tilesScene, line: lineScene, crowd: crowdScene, leaderboard: leaderboardScene, funnel: funnelScene, spin: spinScene, listing: listingScene, summary: summaryScene };

// ---- The card -----------------------------------------------------------------------------

/**
 * Draws `card` (from Wrapped.lunaCards / universeCards) onto `canvas`.
 *   kind: 'luna' | 'universe'; format: 'story' (1080x1920) or 'square' (1080x1080, summary only)
 *   t: build-in progress, 0 to 1 (exports use 1); hover: { x, y } in card pixels, or null
 *   guessed: the user's guess for this card's number, if they made one
 *   index, total: where the card sits in the story; lanes, who: shared data for scenes
 */
function drawCard(canvas, { kind, card, year, who, format = 'story', t = 1, hover = null, guessed = null, index = 0, total = 1, images = {}, avatar: avatarHash = null, pixels = null }) {
  const [w, h] = SIZES[format];
  // Drawn in card units (1080 wide) at whatever size the canvas really is: the window draws at its
  // display size, which LUNA's web view repaints far faster than a full 1080 x 1920.
  const scale = pixels ? pixels / w : 1;
  const cw0 = Math.round(w * scale);
  const ch0 = Math.round(h * scale);
  if (canvas.width !== cw0) canvas.width = cw0;
  if (canvas.height !== ch0) canvas.height = ch0;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const face = images[avatarHash] ?? null;
  const theme = THEMES[kind];
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.textBaseline = 'alphabetic';
  chrome(ctx, w, h, kind, theme, { year, who, index, total, face });

  const cw = w - 2 * M;
  const story = format === 'story';
  const spin = card.scene?.type === 'spin';
  const listing = card.scene?.type === 'listing';
  // Words are there from the first frame; the number counts and the picture builds.
  const textIn = 1;
  let y = story ? 250 : 200;

  // Kicker, hero, unit and line. The spin and the listing draw their own hero.
  ctx.globalAlpha = textIn;
  text(ctx, card.kicker, M, y, { weight: 600, size: 46, colour: theme.kicker });
  ctx.globalAlpha = 1;
  if (!spin && !listing) {
    // Numbers count up; a year or a name just appears.
    const hero = card.id === 'intro' ? card.big : countUp(card.big, seg(t, 0.05, 0.75));
    const size = fit(ctx, card.big, 800, card.big.length <= 6 ? 280 : 150, cw, 64);
    y += Math.round(size * 0.86) + 30;
    ctx.save();
    ctx.globalAlpha = textIn;
    ctx.font = font(800, size);
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${-Math.round(size * 0.035)}px`;
    ctx.fillStyle = kind === 'universe' ? gradient(ctx, M, M + ctx.measureText(card.big).width, theme) : theme.accent;
    ctx.fillText(hero, M - Math.round(size * 0.04), y);
    ctx.restore();
    if (card.unit) {
      y += 74;
      text(ctx, card.unit, M, y, { weight: 700, size: fit(ctx, card.unit, 700, 58, cw, 34), colour: theme.ink, alpha: textIn });
    }
  }
  if (card.line && !spin) {
    y += 24;
    ctx.font = font(400, 40);
    for (const line of wrap(ctx, card.line, cw)) {
      y += 54;
      text(ctx, line, M, y, { size: 40, colour: theme.body });
    }
  }
  // The guess, if they made one: a pill under the line.
  if (card.guess && guessed !== null && guessed !== undefined) {
    y += 40;
    const label = Wrapped.guessVerdict(guessed, card.guess.actual);
    const pw = width(ctx, label, 700, 30) + 44;
    ctx.globalAlpha = seg(t, 0.6, 0.9);
    ctx.fillStyle = kind === 'universe' ? gradient(ctx, M, M + pw, theme) : theme.accent;
    round(ctx, M, y - 4, pw, 56, 28);
    ctx.fill();
    text(ctx, label, M + 22, y + 34, { weight: 700, size: 30, colour: theme.bg });
    ctx.globalAlpha = 1;
    y += 56;
  }

  // The scene fills the rest, down to the footer.
  if (card.scene && (story || card.scene.type === 'listing' || card.scene.type === 'summary')) {
    const top = spin ? y + 40 : listing ? y + 50 : y + 80;
    const bottom = h - (story ? 190 : 140) - (card.footnote && story ? 40 : 0);
    const box = { x: M, y: top, w: cw, h: Math.max(160, bottom - top) };
    const scene = SCENES[card.scene.type];
    if (scene) scene(ctx, theme, card, { year, lanes: card.scene.lanes ?? [], width: w, who, images, face }, box, t, hover, kind);
    if (spin && card.line) text(ctx, card.line, M + cw / 2, box.y + box.h / 2 + 300, { size: 38, colour: theme.body, align: 'center', alpha: seg(t, 0.85, 1) });
  }
  if (card.footnote && story) text(ctx, card.footnote, M, h - 150, { size: 26, colour: theme.grey, alpha: seg(t, 0.5, 0.9) });
  return canvas;
}

/** Whether a card has a scene the pointer can read. */
function hoverable(card) {
  return ['timeline', 'months', 'heatmap', 'clock', 'line'].includes(card?.scene?.type);
}

globalThis.WrappedRender = { drawCard, hoverable, tile, showable, THEMES, SIZES };
})();
