// Universe Wrapped: the year as a video. A plan is a list of shots (a title, the story's cards, a
// divider, and a closing screen split between Universe and LUNA); any frame of it can be drawn on
// its own, so the Add On's encoder and the promo script draw the same video.
//
// Every card is drawn by render.js, exactly as the story shows it.

(() => {
  const W = 1080;
  const H = 1920;
  const FPS = 30;
  const BUILD = 1.0; // seconds a card takes to build in
  const SWAP = 0.35; // seconds of hand-over between shots
  const FONT = '"Helvetica Now Display", "Helvetica Neue", Helvetica, Arial, sans-serif';
  const MONO = '"SF Mono", Menlo, ui-monospace, monospace';
  const T = () => WrappedRender.THEMES;

  // Seconds each card holds: long enough to read a number on a phone once it has landed.
  const UNIVERSE_SHOTS = [['intro', 2.8], ['published', 3.0], ['installs', 3.6], ['hours', 3.0], ['users', 3.0], ['top', 3.4], ['discover', 3.0], ['persona', 3.4]];
  // The LUNA part is shorter: the best three of these that the year has.
  const LUNA_SHOTS = [['hours', 2.8], ['night', 3.0], ['plugins', 2.8], ['streak', 2.8], ['edits', 2.8], ['sessions', 2.8]];
  const LUNA_PICK = 3;

  const clamp = (v) => Math.max(0, Math.min(1, v));
  const ease = (v) => 1 - (1 - clamp(v)) ** 3;

  function rounded(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function gradient(ctx, x1, x2) {
    const U = T().universe;
    const g = ctx.createLinearGradient(x1, 0, x2, 0);
    g.addColorStop(0, U.accent);
    g.addColorStop(1, U.hot);
    return g;
  }

  function text(ctx, value, x, y, { weight = 400, size = 40, colour = '#fff', align = 'left', tracking = 0, alpha = 1 } = {}) {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = colour;
    ctx.textAlign = align;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${tracking}px`;
    ctx.fillText(value, x, y);
    ctx.restore();
  }

  function fit(ctx, value, weight, max, width, min = 24) {
    let size = max;
    ctx.font = `${weight} ${size}px ${FONT}`;
    while (size > min && ctx.measureText(value).width > width) {
      size -= 2;
      ctx.font = `${weight} ${size}px ${FONT}`;
    }
    return size;
  }

  /** UAUniverse with WRAPPED where the site says BETA, centred or from the left. */
  function wordmark(ctx, x, y, size, { centre = false, alpha = 1 } = {}) {
    const U = T().universe;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.font = `800 ${size}px ${FONT}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${-size * 0.025}px`;
    const ua = ctx.measureText('UA').width;
    const uni = ctx.measureText('Universe').width;
    const pillW = size * 3.7;
    const total = ua + uni + size * 0.45 + pillW;
    const x0 = centre ? x - total / 2 : x;
    ctx.fillStyle = '#fff';
    ctx.fillText('UA', x0, y);
    ctx.fillStyle = '#c9d6d2';
    ctx.fillText('Universe', x0 + ua, y);
    ctx.strokeStyle = U.kicker;
    ctx.lineWidth = Math.max(2, size * 0.05);
    rounded(ctx, x0 + ua + uni + size * 0.45, y - size * 0.78, pillW, size * 0.95, size * 0.475);
    ctx.stroke();
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${size * 0.08}px`;
    ctx.font = `700 ${size * 0.5}px ${FONT}`;
    ctx.fillStyle = U.kicker;
    ctx.textAlign = 'center';
    ctx.fillText('WRAPPED', x0 + ua + uni + size * 0.45 + pillW / 2, y - size * 0.12);
    ctx.restore();
  }

  /** The Add Ons' real icons in a row, each popping up after the last. */
  function icons(ctx, items, images, cx, cy, size, t) {
    const list = WrappedRender.showable(items, 4);
    const gap = size * 0.18;
    const total = list.length * size + (list.length - 1) * gap;
    list.forEach((item, i) => {
      const p = ease((t - i * 0.08) / 0.35);
      if (p <= 0) return;
      const img = images[item.icon];
      const x = cx - total / 2 + i * (size + gap);
      const y = cy - size / 2 + (1 - p) * 40;
      ctx.save();
      ctx.globalAlpha *= p;
      // The real icon, or the story's drawn stand-in when there isn't one.
      WrappedRender.tile(ctx, T().universe, item, x, y, size, images);
      ctx.restore();
    });
  }

  function avatar(ctx, img, handle, cx, cy, r, theme) {
    if (img) {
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
    text(ctx, (handle.replace('@', '')[0] ?? 'U').toUpperCase(), cx, cy + r * 0.4, { weight: 700, size: r, colour: theme.ink, align: 'center' });
  }

  /** Stats as a ruled three-column grid: the figure big, what it is small under it. */
  function statGrid(ctx, theme, rows, x, y, w, cellH, firstFill, t) {
    const cols = 3;
    const cellW = w / cols;
    rows.forEach(([label, value], i) => {
      const p = ease((t - i * 0.05) / 0.35);
      if (p <= 0) return;
      const cx = x + (i % cols) * cellW;
      const cy = y + Math.floor(i / cols) * cellH;
      ctx.save();
      ctx.globalAlpha *= p;
      ctx.fillStyle = theme.line;
      if (i % cols === 0) ctx.fillRect(x, cy, w, 2);
      else ctx.fillRect(cx, cy + 22, 2, cellH - 36);
      const inset = i % cols ? 24 : 0;
      const size = fit(ctx, String(value), 800, 50, cellW - inset - 14, 24);
      ctx.font = `800 ${size}px ${FONT}`;
      if ('letterSpacing' in ctx) ctx.letterSpacing = '-1px';
      ctx.fillStyle = i === 0 ? firstFill(cx + inset, cx + inset + ctx.measureText(String(value)).width) : theme.ink;
      ctx.fillText(String(value), cx + inset, cy + 66);
      ctx.restore();
      text(ctx, label, cx + inset, cy + 100, { weight: 500, size: 24, colour: theme.grey, alpha: p });
    });
  }

  // ---- Shots that aren't cards ------------------------------------------------------------

  /** The opening title, in the look of universe.uaudio.com: navy, two-tone headline, real icons. */
  function title(ctx, data, s) {
    const U = T().universe;
    const t = s / 2;
    ctx.fillStyle = U.bg;
    ctx.fillRect(0, 0, W, H);
    wordmark(ctx, W / 2, 520, 88, { centre: true, alpha: ease(t / 0.3) });
    // "My year in LUNA / and on Universe, / wrapped.": each name in its own colour.
    ctx.save();
    ctx.globalAlpha = ease((t - 0.12) / 0.3);
    ctx.font = `800 104px ${FONT}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '-3px';
    const line = (parts, y) => {
      const widths = parts.map(([str]) => ctx.measureText(str).width);
      let x = W / 2 - widths.reduce((a, b) => a + b, 0) / 2;
      parts.forEach(([str, fill], i) => {
        ctx.fillStyle = fill === 'gradient' ? gradient(ctx, x, x + widths[i]) : fill;
        ctx.fillText(str, x, y);
        x += widths[i];
      });
    };
    line([['My year in ', '#fff'], ['LUNA', T().luna.accent]], 760);
    line([['and on ', '#fff'], ['Universe', 'gradient'], [',', '#fff']], 878);
    line([['wrapped.', '#fff']], 996);
    ctx.restore();
    icons(ctx, data.universe.stats.items, data.images, W / 2, 1260, 190, t - 0.25);
  }

  /** The opening title when there's only a LUNA year to show. */
  function lunaTitle(ctx, data, s) {
    const L = T().luna;
    const t = s / 2;
    ctx.fillStyle = L.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.globalAlpha = ease(t / 0.35);
    ctx.textAlign = 'center';
    ctx.font = `800 54px ${FONT}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '16px';
    ctx.fillStyle = L.ink;
    ctx.fillText('LUNA', W / 2 + 8, 760);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '-3px';
    ctx.font = `800 120px ${FONT}`;
    ctx.fillStyle = L.accent;
    ctx.fillText(`My ${data.year}`, W / 2, 940);
    ctx.fillText('in the studio.', W / 2, 1070);
    ctx.restore();
  }

  /** The way from the Universe part into the LUNA part. */
  function lunaBreak(ctx, data, s) {
    const L = T().luna;
    const t = s / 1.6;
    ctx.fillStyle = L.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.globalAlpha = ease(t / 0.35);
    ctx.textAlign = 'center';
    ctx.font = `800 54px ${FONT}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '16px';
    ctx.fillStyle = L.ink;
    ctx.fillText('LUNA', W / 2 + 8, 820);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '-3px';
    ctx.font = `800 120px ${FONT}`;
    ctx.fillStyle = L.accent;
    ctx.fillText('And my year', W / 2, 1000);
    ctx.fillText('in the studio.', W / 2, 1130);
    ctx.restore();
  }

  /**
   * The closing screen: the Universe year on top, the LUNA year below, half each, every figure
   * from the summaries the story ends on. t is its build-in, 0 to 1.
   */
  function finale(ctx, data, t) {
    const U = T().universe;
    const L = T().luna;
    const { universe, luna, images, year, who } = data;
    const half = H / 2;
    const m = 80;
    const w = W - 2 * m;

    // Top: Universe.
    ctx.fillStyle = U.bg;
    ctx.fillRect(0, 0, W, half);
    wordmark(ctx, m, 104, 40);
    text(ctx, String(year), W - m, 104, { weight: 700, size: 34, colour: U.body, align: 'right' });
    const up = ease(t / 0.4);
    text(ctx, `${year} on Universe`, m, 200, { weight: 600, size: 40, colour: U.kicker, alpha: up });
    icons(ctx, universe.stats.items, images, W / 2, 352, 160, t * 1.4);
    const uPersona = Wrapped.universePersona(universe.stats).name;
    ctx.save();
    ctx.globalAlpha = up;
    const us = fit(ctx, uPersona, 800, 76, w, 40);
    ctx.font = `800 ${us}px ${FONT}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '-2px';
    ctx.fillStyle = '#fff';
    ctx.fillText(uPersona, m, 568);
    ctx.restore();
    statGrid(ctx, U, Wrapped.universeSummary(universe.stats), m, 612, w, 124, (a, b) => gradient(ctx, a, b), t * 1.3 - 0.1);

    // The seam: the site's gradient, a hairline.
    ctx.fillStyle = gradient(ctx, 0, W);
    ctx.fillRect(0, half - 2, W * ease((t - 0.2) / 0.5), 4);

    // Bottom: LUNA.
    ctx.fillStyle = L.bg;
    ctx.fillRect(0, half + 2, W, half - 2);
    const lp = ease((t - 0.25) / 0.4);
    text(ctx, 'LUNA', m, half + 108, { weight: 800, size: 38, colour: L.ink, tracking: 10, alpha: lp });
    ctx.font = `800 38px ${FONT}`;
    text(ctx, `Wrapped ${year}`, m + 200, half + 108, { weight: 500, size: 30, colour: L.grey, alpha: lp });
    text(ctx, `${year} in LUNA`, m, half + 200, { weight: 600, size: 40, colour: L.kicker, alpha: lp });
    // The year's hours as a strip of meters, week by week across the months it covers.
    const span = luna.stats.span ?? { from: 0, to: 11 };
    const w0 = Math.floor((new Date(year, span.from, 1) - new Date(year, 0, 1)) / 6048e5);
    const w1 = Math.floor((new Date(year, span.to + 1, 0) - new Date(year, 0, 1)) / 6048e5);
    const weeks = (luna.stats.weeklyHours ?? []).slice(w0, w1 + 1);
    const max = Math.max(...weeks, 0.001);
    const pitch = w / Math.max(1, weeks.length);
    const bar = Math.min(48, pitch * 0.66);
    const top = half + 236;
    const base = half + 356;
    weeks.forEach((v, i) => {
      const grow = ease((t - 0.35 - (i / weeks.length) * 0.3) / 0.3);
      const h = Math.max(4, (v / max) * (base - top) * grow);
      ctx.fillStyle = v > 0 ? L.accent : L.panel;
      ctx.fillRect(m + i * pitch + (pitch - bar) / 2, base - h, bar, h);
    });
    const lPersona = Wrapped.lunaPersona(luna.stats).name;
    ctx.save();
    ctx.globalAlpha = lp;
    const ls = fit(ctx, lPersona, 800, 76, w, 40);
    ctx.font = `800 ${ls}px ${FONT}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '-2px';
    ctx.fillStyle = L.accent;
    ctx.fillText(lPersona, m, half + 462);
    ctx.restore();
    statGrid(ctx, L, Wrapped.lunaSummary(luna.stats), m, half + 502, w, 124, () => L.accent, t * 1.3 - 0.45);

    // Signed, at the foot of the LUNA half.
    avatar(ctx, data.face, who || '@you', m + 24, H - 86, 24, L);
    text(ctx, who || '', m + 64, H - 76, { weight: 600, size: 30, colour: L.ink });
    text(ctx, 'universe.uaudio.com', W - m, H - 76, { weight: 500, size: 28, colour: L.grey, align: 'right' });
  }

  // ---- The plan ---------------------------------------------------------------------------

  /**
   * The video for a year: { universe, luna } as the story holds them ({ stats, cards }, either may
   * be missing), the user's guesses by 'kind:cardId', and what the cards are signed with.
   * signLuna: false leaves the handle off the LUNA cards (the promo's demo LUNA year).
   */
  function plan({ universe = null, luna = null, guesses = {}, year, who = '', images = {}, avatar: avatarHash = null, signLuna = true }) {
    const data = { universe, luna, images, year, who, face: images[avatarHash] ?? null, avatar: avatarHash };
    const card = (kind, part, id, secs) => {
      const i = part.cards.findIndex((c) => c.id === id);
      if (i < 0) return null;
      const c = part.cards[i];
      const guessed = guesses[`${kind}:${id}`] ?? null;
      return {
        secs,
        draw: (canvas, s) =>
          WrappedRender.drawCard(canvas, { kind, card: c, year, who: kind === 'universe' || signLuna ? who : '', index: i, total: part.cards.length, t: Math.min(1, s / BUILD), guessed, images, avatar: avatarHash }),
      };
    };
    const onCtx = (fn) => (canvas, s) => {
      if (canvas.width !== W) canvas.width = W;
      if (canvas.height !== H) canvas.height = H;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      fn(ctx, data, s);
    };
    const shots = [];
    if (universe) {
      shots.push({ secs: 2.8, draw: onCtx(title) });
      for (const [id, secs] of UNIVERSE_SHOTS) shots.push(card('universe', universe, id, secs));
    } else if (luna) shots.push({ secs: 2.6, draw: onCtx(lunaTitle) });
    if (luna) {
      if (universe) shots.push({ secs: 2.0, draw: onCtx(lunaBreak) });
      const picks = LUNA_SHOTS.map(([id, secs]) => card('luna', luna, id, secs)).filter(Boolean).slice(0, universe ? LUNA_PICK : 6);
      shots.push(...picks);
    }
    // The last screen: both years side by side when there are both, else the one summary.
    if (universe && luna) shots.push({ secs: 5.0, draw: onCtx((ctx, d, s) => finale(ctx, d, s / 1.6)) });
    else if (universe) shots.push(card('universe', universe, 'summary', 4.6));
    else if (luna) shots.push(card('luna', luna, 'summary', 4.6));
    const list = shots.filter(Boolean);
    // Each shot starts SWAP before the last one ends: the two hand over.
    const starts = [];
    list.forEach((shot, k) => starts.push(k ? starts[k - 1] + list[k - 1].secs - SWAP : 0));
    const length = starts.at(-1) + list.at(-1).secs;
    return { shots: list, starts, length, frames: Math.round(length * FPS), data, a: null, b: null };
  }

  /** Draws frame n of a plan onto a 1080 x 1920 canvas. */
  function draw(canvas, video, n) {
    const time = n / FPS;
    const { shots, starts } = video;
    let k = 0;
    while (k + 1 < shots.length && starts[k + 1] <= time) k++;
    if (!video.a) {
      video.a = document.createElement('canvas');
      video.b = document.createElement('canvas');
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    shots[k].draw(video.a, time - starts[k]);
    const handing = k > 0 && time < starts[k - 1] + shots[k - 1].secs;
    if (!handing) return ctx.drawImage(video.a, 0, 0, W, H);
    // The old shot lifts away as the new one rises in, already building.
    shots[k - 1].draw(video.b, time - starts[k - 1]);
    const p = ease((time - starts[k]) / SWAP);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1 - p;
    ctx.drawImage(video.b, 0, -p * 140, W, H);
    ctx.globalAlpha = p;
    ctx.drawImage(video.a, 0, (1 - p) * 140, W, H);
    ctx.globalAlpha = 1;
  }

  /** The split closing screen on its own, finished: for saving as a picture. */
  function drawFinale(canvas, opts) {
    const video = plan(opts);
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    finale(ctx, video.data, 1);
    return canvas;
  }

  // ---- Encoding -------------------------------------------------------------------------

  const VIDEO_CODECS = ['avc1.640028', 'avc1.4d0028']; // H.264 High, then Main, level 4.0
  const VIDEO_BITRATE = 6_000_000;

  /**
   * Encodes a plan to an MP4 Blob with WebCodecs, frame by frame rather than in real time, so a
   * slow frame never drops one; mp4-muxer (vendor/) packs it. progress(0..1) as it goes; set
   * job.cancelled to stop (answers null).
   */
  async function encode(video, progress = () => {}, job = {}) {
    let config = null;
    for (const codec of VIDEO_CODECS) {
      const c = { codec, width: W, height: H, bitrate: VIDEO_BITRATE, framerate: FPS };
      if ((await VideoEncoder.isConfigSupported(c)).supported) {
        config = c;
        break;
      }
    }
    if (!config) throw new Error('This Mac can\u2019t encode H.264 video here.');
    const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H }, fastStart: 'in-memory' });
    let failure = null;
    const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (failure = e) });
    encoder.configure(config);
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    for (let n = 0; n < video.frames; n++) {
      if (job.cancelled) {
        encoder.close();
        return null;
      }
      if (failure) throw failure;
      draw(canvas, video, n);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      encoder.encode(frame, { keyFrame: n % (FPS * 2) === 0 });
      frame.close();
      // Let the encoder catch up, and LUNA breathe, between frames.
      while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4));
      if (n % 3 === 0) {
        progress(n / video.frames);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await encoder.flush();
    if (failure) throw failure;
    muxer.finalize();
    return new Blob([muxer.target.buffer], { type: 'video/mp4' });
  }

  globalThis.WrappedVideo = { W, H, FPS, plan, draw, drawFinale, encode };
})();
