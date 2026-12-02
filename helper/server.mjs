#!/usr/bin/env node
// Universe Wrapped helper: gives the Universe Wrapped page what a page cannot reach on its own.
// LUNA's workspace database (read through a copy), Universe's stats (its API has no CORS) and
// saving or copying the share images. No dependencies. Listens on 127.0.0.1 only and answers only
// the Universe Wrapped page, because any website the user visits could otherwise reach it.

import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { readLunaYear, DEFAULT_DB } from './luna-db.mjs';
import { createUniverse, UNIVERSE_URL } from './universe.mjs';

export const VERSION = '1.0.0';
export const PORT = Number(process.env.UNIVERSE_WRAPPED_PORT ?? 8798);
const MAX_BODY = 20 * 1024 * 1024;
const MAX_VIDEO = 250 * 1024 * 1024;
// Inside LUNA the page's origin is its Add On id, plus `_t<hash>` for an installed copy
// (ua-content://com.cp.universewrapped_ta2569...). In `ua-builder serve` it is localhost:8790.
const PAGE_ORIGIN = /^ua-content:\/\/com\.cp\.universewrapped(_t[0-9a-f]+)?$/;
const DEV_ORIGINS = new Set(['http://localhost:8790', 'http://127.0.0.1:8790']);
const allowedOrigin = (origin) => PAGE_ORIGIN.test(origin) || DEV_ORIGINS.has(origin);
const SUPPORT = join(homedir(), 'Library/Application Support/Universe Wrapped');
const run = promisify(execFile);

class Refused extends Error {}

const IMAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,80}$/;
// The only pages /share/open will open: each platform's start-a-post link.
const SHARE_PAGES = [/^https:\/\/x\.com\/intent\/post\?/, /^https:\/\/www\.linkedin\.com\/feed\/\?shareActive=true&/, /^https:\/\/www\.threads\.net\/intent\/post\?/, /^https:\/\/bsky\.app\/intent\/compose\?/];

function pngFrom(body) {
  const data = String(body.png ?? '').replace(/^data:image\/png;base64,/, '');
  const bytes = Buffer.from(data, 'base64');
  // Every PNG starts with these eight bytes.
  if (bytes.length < 8 || bytes.readUInt32BE(0) !== 0x89504e47) throw new Refused('That is not a PNG.');
  return bytes;
}

export function createHelper({
  dbFile = DEFAULT_DB,
  universeBase = process.env.UNIVERSE_URL ?? UNIVERSE_URL,
  store = join(SUPPORT, 'universe-session.json'),
  imagesDir = join(homedir(), 'Pictures/Universe Wrapped'),
  reveal = (path) => run('open', ['-R', path]),
  openUrl = (url) => run('open', [url]),
  copyImage = async (path) => {
    await run('osascript', ['-e', `set the clipboard to (read (POSIX file "${path.replaceAll('"', '\\"')}") as «class PNGf»)`]);
  },
} = {}) {
  const universe = createUniverse({ base: universeBase, store, mediaCache: join(dirname(store), 'media') });

  const routes = {
    '/luna/year': async ({ year }) => {
      const y = Number(year ?? new Date().getFullYear());
      if (!Number.isInteger(y) || y < 2017 || y > 2100) throw new Refused('Pick a year LUNA could have seen.');
      return readLunaYear(y, dbFile);
    },
    '/universe/status': async () => {
      const me = await universe.me();
      return { signedIn: !!me, me };
    },
    '/universe/start': async ({ email }) => universe.start(email),
    '/universe/poll': async () => ({ state: await universe.poll() }),
    '/universe/stats': async () => universe.stats(),
    '/universe/signout': async () => {
      await universe.signOut();
      return { signedIn: false };
    },
    '/share/save': async (body) => {
      const name = String(body.name ?? '');
      if (!IMAGE_NAME.test(name)) throw new Refused('Name the image with letters, numbers, spaces, dots, dashes or underscores.');
      const bytes = pngFrom(body);
      await mkdir(imagesDir, { recursive: true });
      const path = join(imagesDir, `${name}.png`);
      await writeFile(path, bytes);
      if (body.reveal !== false) await reveal(path).catch(() => {});
      return { path };
    },
    // For when the page can't ask LUNA to open the browser itself.
    '/share/open': async ({ url }) => {
      if (typeof url !== 'string' || url.length > 4000 || !SHARE_PAGES.some((re) => re.test(url))) throw new Refused('That is not a share link this helper opens.');
      await openUrl(url);
      return { opened: true };
    },
    '/share/copy': async (body) => {
      const bytes = pngFrom(body);
      const path = join(tmpdir(), `universe-wrapped-${process.pid}.png`);
      await writeFile(path, bytes);
      await copyImage(path);
      return { copied: true };
    },
  };

  const readJsonBody = async (req) => {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw new Refused('That request is too large.');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  };

  return createServer(async (req, res) => {
    const origin = req.headers.origin;
    const answer = (status, body, extra = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...extra });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    // A browser always names its origin on a cross-site request, and the Host check stops a
    // website re-pointing its own domain at 127.0.0.1.
    const host = (req.headers.host ?? '').split(':')[0];
    if (host !== '127.0.0.1' && host !== 'localhost') return answer(403, { error: 'Wrong host.' });
    if (origin !== undefined && !allowedOrigin(origin)) return answer(403, { error: 'Only the Universe Wrapped page can use this helper.' });
    const cors = origin ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {};

    if (req.method === 'OPTIONS') {
      return answer(204, undefined, { ...cors, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600' });
    }
    if (req.method === 'GET' && req.url === '/health') return answer(200, { ok: true, version: VERSION }, cors);

    // A video arrives as the MP4 itself, not JSON: it can be tens of megabytes. video/mp4 still
    // forces a preflight, so no page can post one with a plain form.
    const { pathname, searchParams } = new URL(req.url, 'http://helper');
    if (req.method === 'POST' && pathname === '/share/save-video') {
      if ((req.headers['content-type'] ?? '') !== 'video/mp4') return answer(415, { error: 'Send the video as video/mp4.' }, cors);
      try {
        const name = searchParams.get('name') ?? '';
        if (!IMAGE_NAME.test(name)) throw new Refused('Name the video with letters, numbers, spaces, dots, dashes or underscores.');
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          if (size > MAX_VIDEO) throw new Refused('That video is too large.');
          chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks);
        // Every MP4 opens with an ftyp box.
        if (bytes.length < 12 || bytes.toString('latin1', 4, 8) !== 'ftyp') throw new Refused('That is not an MP4.');
        await mkdir(imagesDir, { recursive: true });
        const path = join(imagesDir, `${name}.mp4`);
        await writeFile(path, bytes);
        if (searchParams.get('reveal') !== '0') await reveal(path).catch(() => {});
        return answer(200, { path }, cors);
      } catch (e) {
        return answer(e instanceof Refused ? 400 : 500, { error: e?.message ?? String(e) }, cors);
      }
    }

    const route = req.method === 'POST' ? routes[req.url] : undefined;
    if (!route) return answer(404, { error: 'Not found.' }, cors);
    // A JSON content type forces a preflight, so no page can get here with a plain form post.
    if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return answer(415, { error: 'Send JSON.' }, cors);

    try {
      const body = await readJsonBody(req);
      answer(200, await route(body ?? {}), cors);
    } catch (e) {
      // Universe's own refusals keep their meaning: 401 means sign in again, 429 means slow down.
      const upstream = Number(e?.status);
      const status = e instanceof Refused ? 400 : upstream === 403 ? 401 : upstream >= 400 && upstream < 500 ? upstream : 500;
      answer(status, { error: e?.message ?? String(e) }, cors);
    }
  });
}
