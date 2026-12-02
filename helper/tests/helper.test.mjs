import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createHelper } from '../server.mjs';
import { readLunaYear } from '../luna-db.mjs';

const PAGE = 'ua-content://com.cp.universewrapped';
const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

let dir, dbFile, universe, universeUrl, helper, helperUrl, copied, revealed, opened;
const fake = { claims: 0, signedIn: false, emails: [], mediaHits: 0 };
const ICON = 'a'.repeat(64);
const AVATAR = 'b'.repeat(64);

function makeDb(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE sessions(rowid INTEGER PRIMARY KEY, name TEXT, created INTEGER, last_opened INTEGER, plugins TEXT, session_type INTEGER, factory INTEGER);
    CREATE TABLE session_commits(rowid INTEGER PRIMARY KEY, fk_session INTEGER, created INTEGER, change_count INTEGER);
    CREATE TABLE audio(rowid INTEGER PRIMARY KEY, fk_session INTEGER, created INTEGER, length INTEGER);
    CREATE TABLE midi(rowid INTEGER PRIMARY KEY, fk_session INTEGER, created INTEGER);
    CREATE TABLE versions(rowid INTEGER PRIMARY KEY, fk_session INTEGER, created INTEGER);
    CREATE TABLE plugins(rowid INTEGER PRIMARY KEY, plugin_id TEXT, name TEXT);
    INSERT INTO plugins VALUES (1, 'uaudio_oxide_tape_console', 'Oxide Tape Recorder');`);
  const s = db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?)');
  s.run(1, 'Big Single.luna', at(2026, 3, 1), at(2026, 11, 2), JSON.stringify([{ plugin_id: 'uaudio_ua_1176', name: '1176 FET Compressor' }, { plugin_id: 'uaudio_oxide_tape_console', name: '' }, { plugin_id: 'gone', name: '' }]), 0, 0);
  s.run(2, 'Demo.luna', at(2026, 1, 1), 0, '[]', 0, 1); // factory: left out
  s.run(3, 'Vox.lunatrackpreset', at(2026, 1, 1), 0, '[]', 4, 0); // a preset: left out
  const c = db.prepare('INSERT INTO session_commits VALUES (?, ?, ?, ?)');
  c.run(1, 1, at(2025, 12, 30), 100); // last save before the year
  c.run(2, 1, at(2026, 3, 1, 23, 30), 160);
  c.run(3, 1, at(2027, 1, 2), 900); // next year: left out
  c.run(4, 2, at(2026, 5, 1), 50);
  db.prepare('INSERT INTO audio VALUES (?, ?, ?, ?)').run(1, 1, at(2026, 3, 1), 90e9);
  db.prepare('INSERT INTO midi VALUES (?, ?, ?)').run(1, 1, at(2026, 3, 2));
  db.prepare('INSERT INTO versions VALUES (?, ?, ?)').run(1, 1, at(2026, 4, 2));
  db.close();
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uw-helper-test-'));
  dbFile = join(dir, 'workspace.db');
  makeDb(dbFile);

  // A stand-in for Universe's API, following what its site does.
  universe = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const cookie = req.headers.cookie ?? '';
    const json = (status, data, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(data));
    };
    if (req.url === '/api/auth/email-link') {
      fake.emails.push(JSON.parse(body).email);
      return json(200, { code: '42' }, { 'set-cookie': 'ua_handoff=h1; Path=/; HttpOnly' });
    }
    if (req.url === '/api/auth/handoff/claim') {
      if (!cookie.includes('ua_handoff=h1')) return json(410, { detail: 'That link expired.' });
      fake.claims += 1;
      if (fake.claims < 2) return json(200, { pending: true });
      fake.signedIn = true;
      res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': ['ua_session=s1; Path=/; HttpOnly', 'ua_csrf=c1; Path=/'] });
      return res.end('{}');
    }
    const signedIn = cookie.includes('ua_session=s1');
    if (req.url === '/api/auth/me') return signedIn ? json(200, { handle: 'cp666', display_name: 'CP', avatar_url: `/api/media/${AVATAR}` }) : json(401, { detail: 'Sign in.' });
    if (req.url === `/api/media/${ICON}`) {
      fake.mediaHits += 1;
      res.writeHead(200, { 'content-type': 'image/png' });
      return res.end(PNG);
    }
    // An avatar is only for a signed-in member.
    if (req.url === `/api/media/${AVATAR}`) {
      if (!signedIn) return json(401, { detail: 'Sign in.' });
      res.writeHead(200, { 'content-type': 'image/jpeg' });
      return res.end(PNG);
    }
    if (req.url === '/api/developers/me') {
      if (!signedIn) return json(401, { detail: 'Sign in.' });
      return json(200, { items: [{ id: 'a', name: 'Bar Beat', icon: ICON, stats: { discover: { views: 10, clicks: 5, downloads: 3 }, luna: { installs: 3, uses: 9, users: 2, hours: 4.5 }, days: [] } }], stats_through: '2026-11-29' });
    }
    if (req.url === '/api/auth/logout') {
      assert.equal(req.headers['x-csrf-token'], 'c1');
      return json(200, {}, { 'set-cookie': 'ua_session=; Max-Age=0; Path=/' });
    }
    json(404, { detail: 'Not found' });
  });
  await new Promise((r) => universe.listen(0, '127.0.0.1', r));
  universeUrl = `http://127.0.0.1:${universe.address().port}`;

  helper = createHelper({
    dbFile,
    universeBase: universeUrl,
    store: join(dir, 'support/session.json'),
    imagesDir: join(dir, 'images'),
    reveal: async (p) => (revealed = p),
    openUrl: async (u) => (opened = u),
    copyImage: async (p) => (copied = await readFile(p)),
  });
  await new Promise((r) => helper.listen(0, '127.0.0.1', r));
  helperUrl = `http://127.0.0.1:${helper.address().port}`;
});

after(async () => {
  helper.close();
  universe.close();
  await rm(dir, { recursive: true, force: true });
});

const post = (path, body = {}, origin = PAGE) =>
  fetch(helperUrl + path, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('answers only the Universe Wrapped page', async () => {
  assert.equal((await post('/universe/status', {}, 'https://evil.example')).status, 403);
  // An installed copy's origin carries LUNA's _t<hash> suffix; nothing else may ride on the id.
  const installed = await fetch(helperUrl + '/health', { headers: { origin: 'ua-content://com.cp.universewrapped_ta2569365ecb746cfb8a09c5beca6aa52' } });
  assert.equal(installed.status, 200);
  for (const origin of ['ua-content://com.cp.universewrapped.evil', 'ua-content://com.cp.universewrappedx', 'ua-content://com.cp.sdkcontroller'])
    assert.equal((await fetch(helperUrl + '/health', { headers: { origin } })).status, 403, origin);
  const ok = await fetch(helperUrl + '/health', { headers: { origin: PAGE } });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('access-control-allow-origin'), PAGE);
  const form = await fetch(helperUrl + '/universe/status', { method: 'POST', headers: { origin: PAGE, 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(form.status, 415);
});

test('reads one year of LUNA activity, without factory sessions or presets', async () => {
  const rows = await readLunaYear(2026, dbFile);
  assert.deepEqual(rows.sessions.map((s) => s.name), ['Big Single']);
  // A plugin stored without a name takes it from LUNA's plugin list; one with neither is dropped.
  assert.deepEqual(rows.sessions[0].plugins, [
    { id: 'uaudio_ua_1176', name: '1176 FET Compressor' },
    { id: 'uaudio_oxide_tape_console', name: 'Oxide Tape Recorder' },
  ]);
  // The save before the year comes along, so the year's first save has something to measure from.
  assert.deepEqual(rows.commits.map((c) => c.changes), [100, 160]);
  assert.equal(rows.audio[0].seconds, 90);
  assert.equal(rows.midi.length, 1);
  assert.equal(rows.versions.length, 1);
  const res = await post('/luna/year', { year: 2026 });
  assert.equal((await res.json()).sessions.length, 1);
  assert.equal((await post('/luna/year', { year: 1999 })).status, 400);
});

test('signs in with the email number, then reads the profile stats', async () => {
  assert.deepEqual(await (await post('/universe/status')).json(), { signedIn: false, me: null });
  assert.equal((await post('/universe/start', { email: 'nope' })).status, 400);
  const started = await (await post('/universe/start', { email: ' CP@Example.com ' })).json();
  assert.deepEqual(started, { email: 'cp@example.com', code: '42' });
  assert.deepEqual(fake.emails, ['cp@example.com']);
  assert.deepEqual(await (await post('/universe/poll')).json(), { state: 'pending' });
  assert.deepEqual(await (await post('/universe/poll')).json(), { state: 'signed-in' });
  const stats = await (await post('/universe/stats')).json();
  assert.equal(stats.me.handle, 'cp666');
  assert.equal(stats.developer.items[0].stats.luna.hours, 4.5);
  // The real icon and avatar come along as data URLs, and the icon is cached for next time.
  assert.match(stats.media[ICON], /^data:image\/png;base64,iVBOR/);
  assert.match(stats.media[AVATAR], /^data:image\/jpeg;base64,/);
  await post('/universe/stats');
  assert.equal(fake.mediaHits, 1);
  // The session cookie is kept for next time, readable by this user only.
  assert.equal((await stat(join(dir, 'support/session.json'))).mode & 0o777, 0o600);
  assert.equal((await (await post('/universe/signout')).json()).signedIn, false);
  assert.equal((await post('/universe/stats')).status, 401);
});

test('saves and copies share images, and refuses anything that is not a PNG', async () => {
  const png = PNG.toString('base64');
  const saved = await (await post('/share/save', { name: 'LUNA 2026 - 1', png: `data:image/png;base64,${png}` })).json();
  assert.ok(saved.path.endsWith('LUNA 2026 - 1.png'));
  assert.equal(revealed, saved.path);
  assert.deepEqual(await readFile(saved.path), PNG);
  assert.equal((await post('/share/save', { name: '../escape', png })).status, 400);
  assert.equal((await post('/share/save', { name: 'x', png: Buffer.from('hello').toString('base64') })).status, 400);
  assert.equal((await post('/share/copy', { png })).status, 200);
  assert.deepEqual(copied, PNG);
});

test('opens only the platforms\u2019 start-a-post links', async () => {
  const x = 'https://x.com/intent/post?text=My%202026%20in%20LUNA';
  assert.equal((await post('/share/open', { url: x })).status, 200);
  assert.equal(opened, x);
  for (const url of ['https://evil.example/?x=https://x.com/intent/post?', 'file:///etc/passwd', 'https://x.com/settings', 'http://x.com/intent/post?text=a'])
    assert.equal((await post('/share/open', { url })).status, 400, url);
});

test('saves a video sent as the MP4 itself, and only an MP4', async () => {
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(12)]);
  const send = (body, name = 'Universe Wrapped 2026', type = 'video/mp4') =>
    fetch(`${helperUrl}/share/save-video?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'content-type': type, origin: PAGE }, body });
  const ok = await send(mp4);
  assert.equal(ok.status, 200);
  const { path } = await ok.json();
  assert.ok(path.endsWith('Universe Wrapped 2026.mp4'));
  assert.deepEqual(await readFile(path), mp4);
  assert.equal(revealed, path);
  assert.equal((await send(Buffer.from('not a video at all'))).status, 400);
  assert.equal((await send(mp4, '../out')).status, 400);
  assert.equal((await send(mp4, 'x', 'text/plain')).status, 415);
  assert.equal((await fetch(`${helperUrl}/share/save-video?name=x`, { method: 'POST', headers: { 'content-type': 'video/mp4', origin: 'https://evil.example' }, body: mp4 })).status, 403);
});

test('fetches only the top dozen icons for a big catalogue, a few at a time', async () => {
  const { createUniverse } = await import('../universe.mjs');
  const icons = Array.from({ length: 40 }, (_, i) => i.toString(16).padStart(64, '0'));
  let inFlight = 0;
  let most = 0;
  const asked = [];
  const fakeFetch = async (url) => {
    const path = new URL(url).pathname;
    if (path === '/api/auth/me') return new Response(JSON.stringify({ handle: 'big' }), { headers: { 'content-type': 'application/json' } });
    if (path === '/api/developers/me')
      return new Response(JSON.stringify({ items: icons.map((icon, i) => ({ id: String(i), name: `Add On ${i}`, icon, stats: { luna: { hours: i, installs: 0 } } })) }), { headers: { 'content-type': 'application/json' } });
    inFlight += 1;
    most = Math.max(most, inFlight);
    asked.push(path.split('/').pop());
    await new Promise((r) => setTimeout(r, 5));
    inFlight -= 1;
    return new Response(PNG, { headers: { 'content-type': 'image/png' } });
  };
  const u = createUniverse({ base: 'https://universe.test', fetch: fakeFetch });
  const { media } = await u.stats();
  assert.equal(Object.keys(media).length, 12);
  // The most-used twelve: hours run 0..39, so icons 39 down to 28.
  assert.deepEqual(new Set(asked), new Set(icons.slice(28)));
  assert.ok(most <= 4, `at most 4 at once, saw ${most}`);
});

test('tries a refused read once more before giving up, and never repeats a write', async () => {
  const { createUniverse } = await import('../universe.mjs');
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const calls = [];
  let refusals = 1;
  const fakeFetch = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push(`${init.method} ${path}`);
    if (path === '/api/auth/email-link') return json(500, { detail: 'Busy.' });
    if (refusals > 0) {
      refusals -= 1;
      return json(401, { detail: 'Sign in.' });
    }
    return json(200, path === '/api/auth/me' ? { handle: 'cp' } : { items: [] });
  };
  const u = createUniverse({ base: 'https://universe.test', fetch: fakeFetch, retryMs: 1 });
  // One blip: the second try answers.
  const { me } = await u.stats();
  assert.equal(me.handle, 'cp');
  // A real refusal (every try of both reads stats makes) still comes through as a 401.
  refusals = 4;
  await assert.rejects(u.stats(), (e) => e.status === 401);
  // A write is sent once, however it fails.
  calls.length = 0;
  await assert.rejects(u.start('cp@example.com'));
  assert.deepEqual(calls, ['POST /api/auth/email-link']);
});
