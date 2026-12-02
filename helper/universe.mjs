// Signs in to Universe the way its own site does from another device, and reads the stats from
// the profile's builder table. Universe's API has no CORS, so the Add On page cannot call it; the
// helper does, holding the session cookie on the user's Mac.
//
// Sign-in: POST /api/auth/email-link sends the user an email and answers with a number. They open
// the email anywhere and type the number there; meanwhile POST /api/auth/handoff/claim (polled,
// tied to this sign-in by the cookie the first call set) answers `{ pending }` until they do, then
// signs this cookie jar in.
//
// This is Universe's private web API, read from its own site. It can change without notice; every
// failure comes back as a message the Add On shows, never a crash.

import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const UNIVERSE_URL = 'https://universe.uaudio.com';

export class UniverseError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** A minimal cookie jar for one site: name -> value. Expiry is the server's business. */
function parseSetCookie(jar, headers) {
  const lines = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const line of lines) {
    const [pair, ...attrs] = line.split(';');
    const eq = pair.indexOf('=');
    if (eq < 1) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    const expired = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a) || (/^\s*expires=/i.test(a) && Date.parse(a.split('=')[1]) < Date.now()));
    if (expired || value === '') delete jar[name];
    else jar[name] = value;
  }
}

// Universe keeps images at /api/media/<sha-256>: Add On icons (public) and avatars (signed in).
const MEDIA_HASH = /^[0-9a-f]{64}$/;
const mediaHash = (value) => {
  const hash = String(value ?? '').replace(/^\/api\/media\//, '');
  return MEDIA_HASH.test(hash) ? hash : null;
};
const MAX_MEDIA = 2 * 1024 * 1024;
const MAX_ICONS = 12;
const MEDIA_BATCH = 4;

// Universe now and then refuses a signed-in read (a 401 a minute later answered fine) or has a
// moment. A read that fails that way is tried once more after RETRY_MS before it counts, so a blip
// never sends the user back to the sign-in screen. Writes (sign in, sign out) are never repeated.
const RETRY_MS = 900;
const worthRetrying = (status) => status === 0 || status === 401 || status === 403 || status === 429 || status >= 500;

export function createUniverse({ base = UNIVERSE_URL, store, mediaCache = null, fetch: doFetch = globalThis.fetch, retryMs = RETRY_MS } = {}) {
  let jar = {};
  let loaded = false;
  let email = null;

  const load = async () => {
    if (loaded || !store) return;
    loaded = true;
    try {
      const saved = JSON.parse(await readFile(store, 'utf8'));
      jar = saved.jar ?? {};
      email = saved.email ?? null;
    } catch {
      jar = {};
    }
  };
  const save = async () => {
    if (!store) return;
    await mkdir(dirname(store), { recursive: true });
    await writeFile(store, JSON.stringify({ jar, email }), { mode: 0o600 });
    await chmod(store, 0o600);
  };

  async function call(method, path, body) {
    try {
      return await attempt(method, path, body);
    } catch (e) {
      if (method !== 'GET' || !worthRetrying(e.status)) throw e;
      await new Promise((r) => setTimeout(r, retryMs));
      return attempt(method, path, body);
    }
  }

  async function attempt(method, path, body) {
    await load();
    const headers = { accept: 'application/json', origin: base, referer: `${base}/` };
    const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    // The site sends its ua_csrf cookie back as a header on every write (double submit).
    if (method !== 'GET') headers['x-csrf-token'] = decodeURIComponent(jar.ua_csrf ?? '');
    let res;
    try {
      res = await doFetch(`${base}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    } catch (e) {
      throw new UniverseError(`Could not reach Universe (${e?.cause?.code ?? e?.message ?? e}).`, 0);
    }
    parseSetCookie(jar, res.headers);
    await save();
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const detail = data?.detail;
      const message = typeof detail === 'string' ? detail : detail?.message ?? `Universe answered ${res.status}.`;
      throw new UniverseError(message, res.status);
    }
    return data;
  }

  return {
    /** Who is signed in, or null. */
    async me() {
      await load();
      if (!Object.keys(jar).length) return null;
      try {
        return await call('GET', '/auth/me');
      } catch (e) {
        if (e.status === 401 || e.status === 403) return null;
        throw e;
      }
    },

    /** Sends the sign-in email. Answers the number the user types where they open it. */
    async start(address) {
      const clean = String(address ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new UniverseError('That does not look like an email address.', 400);
      await load();
      jar = {};
      email = clean;
      const answer = await call('POST', '/auth/email-link', { email: clean, continue_url: `${base}/login` });
      return { email: clean, code: answer?.code ?? '' };
    },

    /** One poll of the sign-in: 'pending', 'signed-in' or 'expired'. */
    async poll() {
      try {
        const answer = await call('POST', '/auth/handoff/claim');
        return answer && typeof answer === 'object' && 'pending' in answer ? 'pending' : 'signed-in';
      } catch (e) {
        if (e.status === 410) return 'expired';
        throw e;
      }
    },

    /**
     * The profile's builder table and who it belongs to, with the real Add On icons and avatar
     * as data URLs: the page draws them on a canvas it exports, which a cross-site image would
     * taint. A media hash names its content, so a cached copy never goes stale.
     */
    async stats() {
      const [me, developer] = await Promise.all([call('GET', '/auth/me'), call('GET', '/developers/me')]);
      // The page shows a handful of icons at most, best first; a big catalogue shouldn't mean a
      // hundred downloads before anything appears. Rank as the page does, fetch the top few,
      // MEDIA_BATCH at a time.
      const ranked = [...(developer?.items ?? [])].sort((a, b) => (b?.stats?.luna?.hours ?? 0) - (a?.stats?.luna?.hours ?? 0) || (b?.stats?.luna?.installs ?? 0) - (a?.stats?.luna?.installs ?? 0));
      const hashes = [...new Set([mediaHash(me?.avatar_url), ...ranked.slice(0, MAX_ICONS).map((i) => mediaHash(i?.icon))].filter(Boolean))];
      const media = {};
      for (let i = 0; i < hashes.length; i += MEDIA_BATCH) {
        const batch = hashes.slice(i, i + MEDIA_BATCH);
        const urls = await Promise.all(batch.map((h) => this.media(h)));
        batch.forEach((h, k) => urls[k] && (media[h] = urls[k]));
      }
      return { me, developer, media, fetched: new Date().toISOString() };
    },

    /** One image from Universe as a data URL, or null if it can't be had. */
    async media(hash) {
      if (!MEDIA_HASH.test(hash)) return null;
      const cached = mediaCache && join(mediaCache, hash);
      if (cached) {
        try {
          return await readFile(cached, 'utf8');
        } catch {
          // Not cached yet.
        }
      }
      await load();
      try {
        const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
        const res = await doFetch(`${base}/api/media/${hash}`, { headers: cookie ? { cookie } : {}, redirect: 'manual' });
        const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
        if (!res.ok || !/^image\/(png|jpeg|webp|gif)$/.test(type)) return null;
        const bytes = Buffer.from(await res.arrayBuffer());
        if (bytes.length > MAX_MEDIA) return null;
        const url = `data:${type};base64,${bytes.toString('base64')}`;
        if (cached) {
          await mkdir(mediaCache, { recursive: true });
          await writeFile(cached, url);
        }
        return url;
      } catch {
        return null;
      }
    },

    async signOut() {
      await load();
      try {
        if (Object.keys(jar).length) await call('POST', '/auth/logout');
      } catch {
        // Signed out here either way.
      }
      jar = {};
      email = null;
      if (store) await rm(store, { force: true });
    },

    get email() {
      return email;
    },
  };
}
