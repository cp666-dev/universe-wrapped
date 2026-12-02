// Universe Wrapped: DOM wiring. Loads the year (helper, else LUNA's recent sessions, else ?demo),
// shows it as tap-through story cards, and saves or copies each card as a PNG for posting.

const $ = (id) => document.getElementById(id);
const HELPER = 'http://127.0.0.1:8798';
// Where the helper app is downloaded: the repository's latest release.
const HELPER_DOWNLOAD = 'https://github.com/cp666-dev/universe-wrapped/releases/latest';
const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');
const YEAR = Number(params.get('year')) || new Date().getFullYear();
const POLL_MS = 3000;
const SIGNIN_TIMEOUT_MS = 15 * 60e3;

const state = {
  kind: 'luna',
  index: { luna: 0, universe: 0 },
  luna: null, // { stats, cards }
  universe: null, // { stats, cards }
  helper: false,
  lite: false,
  luna_: null, // the engine connection, when LUNA is there
  polling: null,
  note: { luna: '', universe: '' }, // what the status line says under each tab
  images: {}, // Universe media hash -> decoded image (Add On icons, the avatar)
};

function note(kind, text) {
  state.note[kind] = text;
  if (state.kind === kind) status(text);
}

function status(text, isError = false) {
  $('status').textContent = text ?? '';
  $('status').classList.toggle('bad', isError);
  $('status').title = text ?? '';
}

async function helper(path, body = {}) {
  const res = await fetch(HELPER + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error ?? `The helper answered ${res.status}.`);
    e.status = res.status;
    throw e;
  }
  return data;
}

async function helperUp() {
  try {
    const res = await fetch(HELPER + '/health', { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

// ---- Panels -------------------------------------------------------------------------------

const PANELS = ['loading', 'no-helper', 'signin', 'waiting', 'making'];
/** The loading panel, saying what it's waiting on, so a slow step never looks like a broken page. */
function loading(what) {
  $('loading-text').textContent = what;
  show('loading');
}
function show(panel) {
  for (const p of PANELS) $(p).hidden = p !== panel;
  $('stage').hidden = !!panel;
  // Nothing to share while a panel is up, so the share buttons go too.
  for (const b of ['share-open', 'save', 'copy', 'save-all', 'square', 'video']) $(b).hidden = !!panel;
}

function current() {
  return state[state.kind];
}

function who() {
  const u = state.universe?.stats;
  return u?.handle ? `@${u.handle}` : u?.name ?? '';
}

function renderWho() {
  const u = state.universe?.stats;
  $('who').innerHTML = '';
  if (state.kind !== 'universe' || !u || DEMO) return;
  $('who').append(`Signed in${u.handle ? ` as @${u.handle}` : ''}`);
  const out = document.createElement('button');
  out.textContent = 'Sign out';
  out.onclick = signOut;
  $('who').append(out);
}

async function selectKind(kind) {
  state.kind = kind;
  document.body.dataset.kind = kind;
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('on', t.dataset.kind === kind);
  renderWho();
  status(state.note[kind]);
  if (kind === 'universe' && !state.universe) return loadUniverse();
  if (kind === 'luna' && !state.luna) return loadLuna();
  render();
}

// ---- The player: build-in, auto-advance, hold to pause, guesses, hover ---------------------
//
// LUNA's web view repaints a big canvas slowly (the SDK's docs/DRAWING.md), so the card is only
// redrawn while it builds in (at most BUILD_MS) and when the pointer reads a chart. The story
// bars and the auto-advance are a CSS animation, which costs almost nothing.

const BUILD_MS = 1400; // a card's build-in
const DWELL_MS = 7000; // how long a card stays before the next, unless held, hovered or guessing
const HOLD_MS = 220; // a press longer than this is a hold, not a tap
const SLOW_FRAME_MS = 45; // a frame slower than this skips straight to the finished card

const player = { frame: null, finish: null, hover: null, hoverFrame: null, down: null, holdTimer: null, paused: false, hovering: false, built: false };
const guesses = {}; // 'luna:hours' -> the number the user guessed (null: skipped)

const guessKey = (card) => `${state.kind}:${card.id}`;

function cardAt(i) {
  return current()?.cards[i];
}

function drawArgs(card, i, extra = {}) {
  return { kind: state.kind, card, year: YEAR, who: who(), index: i, total: current().cards.length, guessed: guesses[guessKey(card)] ?? null, images: state.images, avatar: state.universe?.stats.avatar ?? null, ...extra };
}

/** Pixels across for the on-screen canvas: its display width at the screen's density. */
function displayPixels() {
  return Math.min(1080, Math.round($('stage').clientWidth * (window.devicePixelRatio || 1)));
}

function paint(t, hover = null) {
  const i = state.index[state.kind];
  const card = cardAt(i);
  if (!card || $('stage').hidden) return;
  // Never draw a card whose number is still being guessed, whoever asks: an old animation frame,
  // a resize or data arriving would otherwise put the answer behind the question.
  if (!$('guess').hidden) return blank();
  WrappedRender.drawCard($('card'), drawArgs(card, i, { t, hover, pixels: displayPixels() }));
}

// No build-in for anyone who asked their Mac to reduce motion, or with ?still.
const STILL = params.has('still') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The card's build-in: time-based, so a slow frame never stretches it; a stall can't strand it. */
function animate() {
  cancelAnimationFrame(player.frame);
  clearTimeout(player.finish);
  if (STILL) {
    player.built = true;
    return paint(1);
  }
  player.built = false;
  const start = performance.now();
  let slow = false;
  const tick = (now) => {
    const t = slow ? 1 : Math.min(1, (now - start) / BUILD_MS);
    const before = performance.now();
    paint(t);
    if (performance.now() - before > SLOW_FRAME_MS) slow = true;
    if (t < 1) player.frame = requestAnimationFrame(tick);
    else player.built = true;
  };
  player.frame = requestAnimationFrame(tick);
  player.finish = setTimeout(() => {
    if (!player.built) {
      cancelAnimationFrame(player.frame);
      player.built = true;
      paint(1);
    }
  }, BUILD_MS + 250);
}

/** The card area, empty, in the half's background colour. */
function blank() {
  const canvas = $('card');
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = WrappedRender.THEMES[state.kind].bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function syncPause() {
  const guessing = !$('guess').hidden || !$('share').hidden;
  $('stage').classList.toggle('paused', player.paused || player.hovering || guessing);
  $('stage').classList.toggle('held', player.paused);
}

function render() {
  document.body.dataset.kind = state.kind;
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('on', t.dataset.kind === state.kind);
  const part = current();
  if (!part) return;
  show(null);
  const i = Math.min(state.index[state.kind], part.cards.length - 1);
  state.index[state.kind] = i;
  const card = part.cards[i];
  // Rebuilding the bars restarts the current one's fill.
  $('bars').style.setProperty('--dwell', `${DWELL_MS}ms`);
  $('bars').innerHTML = part.cards.map((_, n) => `<i class="${n < i ? 'done' : n === i ? 'now' : ''}"><b></b></i>`).join('');
  const bar = $('bars').querySelector('.now b');
  if (bar && i < part.cards.length - 1) bar.addEventListener('animationend', () => step(1), { once: true });
  $('card').setAttribute('aria-label', `${card.kicker} ${card.big} ${card.unit ?? ''}`);
  player.hover = null;
  closeShare();
  // A number to guess comes before its reveal: the card stays blank behind the question.
  if (card.guess && guesses[guessKey(card)] === undefined) {
    // Stop the last card's build-in: its next frame would draw this card, answer and all.
    cancelAnimationFrame(player.frame);
    clearTimeout(player.finish);
    player.built = false;
    openGuess(card);
    blank();
  } else {
    closeGuess();
    animate();
  }
  syncPause();
}

function step(by) {
  const part = current();
  if (!part) return;
  state.index[state.kind] = Math.max(0, Math.min(part.cards.length - 1, state.index[state.kind] + by));
  render();
}

// Guessing: a slider over the card, then the reveal.
// Saving or copying while the guess is up would hand over the answer, so those wait for it.
const SHARE_BUTTONS = ['share-open', 'save', 'copy', 'save-all', 'square', 'video'];

function openGuess(card) {
  for (const b of SHARE_BUTTONS) $(b).disabled = true;
  const g = card.guess;
  $('guess-q').textContent = g.prompt;
  $('guess-range').max = String(g.max);
  $('guess-range').step = String(Math.max(1, Math.round(g.max / 200)));
  $('guess-range').value = '0';
  showGuessValue();
  $('guess').hidden = false;
}

function closeGuess() {
  $('guess').hidden = true;
  for (const b of SHARE_BUTTONS) $(b).disabled = false;
}

function showGuessValue() {
  $('guess-value').textContent = Wrapped.formatCount(Number($('guess-range').value));
}

function reveal(skip = false) {
  const card = cardAt(state.index[state.kind]);
  if (!card) return;
  guesses[guessKey(card)] = skip ? null : Number($('guess-range').value);
  render();
}

/** Pointer position in card units (1080 across). */
function cardPoint(e) {
  const r = $('card').getBoundingClientRect();
  const [w, h] = WrappedRender.SIZES.story;
  return { x: ((e.clientX - r.left) / r.width) * w, y: ((e.clientY - r.top) / r.height) * h };
}

/** At most one hover redraw a frame, and none while the card is still building. */
function repaintHover() {
  if (player.hoverFrame || !player.built) return;
  player.hoverFrame = requestAnimationFrame(() => {
    player.hoverFrame = null;
    paint(1, player.hover);
  });
}

// ---- Loading the year ---------------------------------------------------------------------

async function connectLuna() {
  if (state.luna_ || DEMO) return state.luna_;
  try {
    state.luna_ = await Luna.connect();
    Luna.bindShortcuts(state.luna_);
  } catch {
    state.luna_ = null;
  }
  return state.luna_;
}

async function loadLuna() {
  loading('Reading LUNA’s database');
  let stats;
  try {
    if (DEMO) stats = Wrapped.lunaYear(WrappedDemo.lunaRows(YEAR), YEAR);
    else if (state.helper) stats = Wrapped.lunaYear(await helper('/luna/year', { year: YEAR }), YEAR);
    else {
      const luna = await connectLuna();
      if (!luna) throw new Error('LUNA is not running, and neither is the helper.');
      const recent = await luna.workspace.recentList(500);
      stats = Wrapped.lunaYearFromRecent(recent.items, YEAR);
      recent.dispose();
    }
  } catch (e) {
    status(e.message, true);
    show('no-helper');
    return watchForHelper();
  }
  state.luna = { stats, cards: Wrapped.lunaCards(stats) };
  note('luna', stats.source === 'recent' ? 'From LUNA’s recent sessions only.' : stats.hours >= 1 ? 'Hours are estimated from when you saved.' : '');
  if (state.kind === 'luna') render();
}

/** Turns the helper's data URLs into decoded images, so the first draw already has them. */
async function loadImages(media = {}) {
  const entries = await Promise.all(
    Object.entries(media).map(async ([hash, url]) => {
      const img = new Image();
      img.src = url;
      try {
        await img.decode();
        return [hash, img];
      } catch {
        return null;
      }
    }),
  );
  state.images = Object.fromEntries(entries.filter(Boolean));
}

async function setUniverse(developer, me, media) {
  if (media) await loadImages(media);
  const stats = Wrapped.universeYear(developer, YEAR, me);
  state.universe = { stats, cards: Wrapped.universeCards(stats) };
  note('universe', stats.statsThrough ? `Universe figures up to ${Wrapped.formatDay(stats.statsThrough)}.` : '');
  renderWho();
  // The LUNA card on screen picks up the handle and avatar with one redraw.
  if (state.kind === 'universe') render();
  else if (player.built) paint(1);
}

async function loadUniverse() {
  if (DEMO) return setUniverse(WrappedDemo.developer(YEAR), WrappedDemo.me);
  if (!state.helper) {
    status('Universe stats need the helper.', true);
    show('no-helper');
    return watchForHelper();
  }
  loading('Fetching your Universe stats and icons');
  try {
    const { signedIn } = await helper('/universe/status');
    if (!signedIn) return show('signin');
    const { developer, me, media } = await helper('/universe/stats');
    await setUniverse(developer, me, media);
  } catch (e) {
    if (e.status === 401) return show('signin');
    status(`Universe: ${e.message}`, true);
    show('signin');
  }
}

// ---- Universe sign-in ---------------------------------------------------------------------

function stopPolling() {
  clearTimeout(state.polling);
  state.polling = null;
}

async function startSignIn(event) {
  event.preventDefault();
  $('signin-error').textContent = '';
  $('send').disabled = true;
  try {
    const { email, code } = await helper('/universe/start', { email: $('email').value });
    $('sent-to').textContent = email;
    $('code').textContent = code || '--';
    $('waiting-error').textContent = '';
    show('waiting');
    const until = Date.now() + SIGNIN_TIMEOUT_MS;
    const poll = async () => {
      try {
        const { state: s } = await helper('/universe/poll');
        if (s === 'signed-in') {
          stopPolling();
          return loadUniverse();
        }
        if (s === 'expired' || Date.now() > until) {
          stopPolling();
          $('signin-error').textContent = 'That link expired. Ask for a new one.';
          return show('signin');
        }
      } catch (e) {
        $('waiting-error').textContent = e.message;
      }
      state.polling = setTimeout(poll, POLL_MS);
    };
    state.polling = setTimeout(poll, POLL_MS);
  } catch (e) {
    $('signin-error').textContent = e.message;
  } finally {
    $('send').disabled = false;
  }
}

async function signOut() {
  stopPolling();
  try {
    await helper('/universe/signout');
  } catch (e) {
    status(e.message, true);
  }
  state.universe = null;
  renderWho();
  if (state.kind === 'universe') show('signin');
  else if (state.luna) render();
}

// ---- Sharing ------------------------------------------------------------------------------

function cardPng(index, format = 'story') {
  const part = current();
  const card = format === 'square' ? part.cards[part.cards.length - 1] : part.cards[index];
  const canvas = document.createElement('canvas');
  WrappedRender.drawCard(canvas, drawArgs(card, format === 'square' ? part.cards.length - 1 : index, { format }));
  return { png: canvas.toDataURL('image/png'), card, canvas };
}

function downloadFallback(dataUrl, name, ext = 'png') {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `${name}.${ext}`;
  document.body.append(a);
  a.click();
  a.remove();
}

async function saveImage(index, format = 'story', reveal = true) {
  const { png, card } = cardPng(index, format);
  const name = Wrapped.imageName(state.kind, YEAR, index, card) + (format === 'square' ? ' square' : '');
  if (state.helper) {
    const { path } = await helper('/share/save', { name, png, reveal });
    return path;
  }
  downloadFallback(png, name);
  return `${name}.png`;
}

async function copyImage() {
  const { png, canvas } = cardPng(state.index[state.kind]);
  if (state.helper) return helper('/share/copy', { png });
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // LUNA's web view can refuse the async clipboard; the old way still works there.
    const area = document.createElement('textarea');
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
}

async function act(button, work, done) {
  const b = $(button);
  b.disabled = true;
  try {
    const result = await work();
    status(done(result));
  } catch (e) {
    status(e.message, true);
  } finally {
    b.disabled = false;
  }
}

// ---- Wiring -------------------------------------------------------------------------------

// A resized window gets a sharp card at its new size.
let resizeFrame = null;
window.addEventListener('resize', () => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => player.built && paint(1));
});

for (const t of document.querySelectorAll('.tab')) t.onclick = () => selectKind(t.dataset.kind);
// Tap the left of the card to go back, anywhere else to go on; hold to pause.
$('stage').addEventListener('pointerdown', (e) => {
  if (e.target.closest('#guess, #share')) return;
  player.down = { at: performance.now(), x: e.clientX };
  player.holdTimer = setTimeout(() => {
    player.paused = true;
    syncPause();
  }, HOLD_MS);
});
$('stage').addEventListener('pointerup', (e) => {
  clearTimeout(player.holdTimer);
  if (!player.down) return;
  const tap = performance.now() - player.down.at < HOLD_MS;
  const r = $('stage').getBoundingClientRect();
  player.down = null;
  if (player.paused) {
    player.paused = false;
    return syncPause();
  }
  if (tap) step(e.clientX - r.left < r.width * 0.3 ? -1 : 1);
});
// Over a chart, the pointer reads it, and the story waits while you look.
$('card').addEventListener('pointermove', (e) => {
  const card = cardAt(state.index[state.kind]);
  const readable = WrappedRender.hoverable(card);
  player.hover = readable ? cardPoint(e) : null;
  if (player.hovering !== readable) {
    player.hovering = readable;
    syncPause();
  }
  if (readable) repaintHover();
});
$('card').addEventListener('pointerleave', () => {
  player.hover = null;
  player.hovering = false;
  syncPause();
  repaintHover();
});
$('guess-range').addEventListener('input', showGuessValue);
$('guess-go').onclick = () => reveal(false);
$('guess-skip').onclick = () => reveal(true);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('share').hidden) return closeShare();
  if (e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return;
  if (!$('guess').hidden && e.key === 'Enter') return reveal(false);
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    step(1);
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    step(-1);
  } else if (e.key === ' ') {
    e.preventDefault();
    player.paused = !player.paused;
    syncPause();
  }
});
$('signin-form').onsubmit = startSignIn;
$('cancel').onclick = () => {
  stopPolling();
  show('signin');
};
$('get-helper').onclick = async () => {
  try {
    await openExternal(HELPER_DOWNLOAD);
  } catch (e) {
    status(`Open ${HELPER_DOWNLOAD} in your browser.`, true);
  }
};

// While the helper panel is up, look for the helper every couple of seconds, so installing it is
// all the user has to do.
let helperWatch = null;
function watchForHelper() {
  clearInterval(helperWatch);
  helperWatch = setInterval(async () => {
    if ($('no-helper').hidden) return clearInterval(helperWatch);
    if (await helperUp()) {
      clearInterval(helperWatch);
      start();
    }
  }, 2000);
}
$('without').onclick = () => {
  state.lite = true;
  start();
};

$('save').onclick = () => act('save', () => saveImage(state.index[state.kind]), (p) => `Saved ${p.split('/').pop()}`);
$('save-all').onclick = () =>
  act(
    'save-all',
    async () => {
      const part = current();
      for (let i = 0; i < part.cards.length; i++) await saveImage(i, 'story', i === part.cards.length - 1);
      return part.cards.length;
    },
    (n) => `Saved ${n} cards${state.helper ? ' to Pictures/Universe Wrapped' : ''}.`,
  );
$('square').onclick = () => act('square', () => saveImage(0, 'square'), (p) => `Saved ${p.split('/').pop()}`);
$('copy').onclick = () => act('copy', copyImage, () => 'Copied.');

// ---- Posting -------------------------------------------------------------------------------
// No platform takes an image through a link, so the card goes on the clipboard and the post opens
// with its words filled in; the user pastes the picture.

const X_LIMIT = 280;

function openShare() {
  const i = state.index[state.kind];
  const card = cardAt(i);
  if (!card) return;
  $('share-text').value = Wrapped.shareText(state.kind, card, current().stats, guesses[guessKey(card)] ?? null);
  countShare();
  $('share').hidden = false;
  syncPause();
}

function closeShare() {
  $('share').hidden = true;
  syncPause();
}

function countShare() {
  const n = $('share-text').value.length;
  $('share-count').textContent = `${n} / ${X_LIMIT} for X`;
  $('share-count').classList.toggle('over', n > X_LIMIT);
}

/** Opens a page in the user's browser: LUNA does it inside LUNA, else the helper, else the browser. */
async function openExternal(url) {
  const luna = await connectLuna();
  if (luna && (await luna.gui.available())) return luna.gui.openUrl(url);
  if (state.helper) return helper('/share/open', { url });
  window.open(url, '_blank', 'noopener');
}

async function shareTo(target) {
  const text = $('share-text').value.trim();
  const url = Wrapped.shareUrl(target, text);
  if (!url) return;
  let copied = true;
  try {
    await copyImage();
  } catch {
    copied = false;
  }
  try {
    await openExternal(url);
    const name = Wrapped.SHARE_TARGETS[target].label;
    status(copied ? `Opened ${name}. Press \u2318V in the post to add the card.` : `Opened ${name}. Couldn\u2019t copy the card; use Save card and attach it.`);
    closeShare();
  } catch (e) {
    status(`Couldn\u2019t open ${Wrapped.SHARE_TARGETS[target].label}: ${e.message}`, true);
  }
}

// ---- The video -------------------------------------------------------------------------------
// The year as a 1080 x 1920 MP4: the same cards, a title, and a closing screen split between
// Universe and LUNA (video.js). Encoded here with WebCodecs, frame by frame rather than in real
// time, so a slow frame never drops one; mp4-muxer (vendor/) packs it into an MP4.

let making = null; // { cancelled }

async function makeVideo() {
  if (making) return;
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return status('This version of LUNA can\u2019t make videos. Save card and Save all still work.', true);
  }
  const back = state.kind;
  const answered = Object.fromEntries(Object.entries(guesses).filter(([, v]) => v !== null && v !== undefined));
  const video = WrappedVideo.plan({ universe: state.universe, luna: state.luna, guesses: answered, year: YEAR, who: who(), images: state.images, avatar: state.universe?.stats.avatar ?? null });
  const job = (making = { cancelled: false });
  show('making');
  $('making-note').textContent = state.universe && state.luna ? 'Your Universe year, then your LUNA year, frame by frame.' : 'Your year, frame by frame.';
  const progress = (p) => {
    $('making-bar').style.transform = `scaleX(${p})`;
    $('making-count').textContent = `${Math.round(p * 100)}% of ${Math.round(video.length)} seconds`;
  };
  progress(0);
  try {
    const blob = await WrappedVideo.encode(video, progress, job);
    if (!blob) return status('Video cancelled.');
    progress(1);
    const name = `Universe Wrapped ${YEAR}`;
    if (state.helper) {
      const res = await fetch(`${HELPER}/share/save-video?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'content-type': 'video/mp4' }, body: blob });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `The helper answered ${res.status}.`);
      status(`Saved ${name}.mp4 to Pictures/Universe Wrapped. Post it from there.`);
    } else {
      const url = URL.createObjectURL(blob);
      downloadFallback(url, name, 'mp4');
      setTimeout(() => URL.revokeObjectURL(url), 60e3);
      status(`Saved ${name}.mp4.`);
    }
  } catch (e) {
    status(`Couldn\u2019t make the video: ${e.message}`, true);
  } finally {
    making = null;
    state.kind = back;
    render();
  }
}

$('video').onclick = makeVideo;
$('making-cancel').onclick = () => {
  if (making) making.cancelled = true;
};

$('share-open').onclick = openShare;
$('share-close').onclick = closeShare;
$('share-text').addEventListener('input', countShare);
for (const b of document.querySelectorAll('.target')) b.onclick = () => shareTo(b.dataset.target);

async function start() {
  loading('Finding the helper');
  state.luna = null;
  state.universe = null;
  state.helper = !DEMO && (await helperUp());
  if (!DEMO && !state.helper && !state.lite) {
    status('');
    show('no-helper');
    return watchForHelper();
  }
  // ?tab=universe and ?card=3 open the story part-way, for trying a card out.
  const kind = params.get('tab') === 'universe' ? 'universe' : 'luna';
  state.index[kind] = Math.max(0, Number(params.get('card') ?? 1) - 1);
  await loadLuna();
  if (kind === 'universe') selectKind('universe');
  // ?share opens the share sheet on the first card shown, for trying it out.
  if (params.has('share')) setTimeout(openShare, 300);
  // Fetch Universe quietly in the background so the handle can sign the LUNA cards.
  if (state.helper)
    helper('/universe/status')
      .then(({ signedIn }) => signedIn && helper('/universe/stats').then(({ developer, me, media }) => setUniverse(developer, me, media)))
      .catch(() => {});
  if (DEMO) setUniverse(WrappedDemo.developer(YEAR), WrappedDemo.me);
}

start();
