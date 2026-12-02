// Reads one year of activity from LUNA's workspace database. LUNA keeps the database open (and
// locked) while it runs, so this copies it, with its WAL, to a temporary folder and reads the copy.
// Returns rows only: the Add On's logic.js turns them into stats, where the tests can reach them.

import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';

export const DEFAULT_DB = join(homedir(), 'Library/Application Support/Universal Audio/workspace/workspace.db');

// session_type 0 is a session; others are track presets and the like. Factory sessions are
// LUNA's own templates and demos.
const SESSION = 0;
const NS_PER_SECOND = 1e9;

function yearBounds(year) {
  return [new Date(year, 0, 1).getTime(), new Date(year + 1, 0, 1).getTime()];
}

/** A session's plugins as { id, name }; a missing name comes from LUNA's plugin list. */
function parsePlugins(text, names) {
  try {
    const list = JSON.parse(text ?? 'null');
    if (!Array.isArray(list)) return [];
    return list
      .map((p) => ({ id: String(p?.plugin_id ?? ''), name: p?.name || names.get(p?.plugin_id) || '' }))
      .filter((p) => p.id && p.name);
  } catch {
    return [];
  }
}

/** Rows for `year` (local time) from a database file LUNA is not using. */
export async function readRows(file, year) {
  // node:sqlite is still flagged experimental in Node 22; load it only when needed so the rest
  // of the helper (and its tests) never print the warning.
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const [from, to] = yearBounds(year);
    const names = new Map(db.prepare('SELECT plugin_id, name FROM plugins').all().map((p) => [p.plugin_id, p.name]));
    const sessions = db
      .prepare('SELECT rowid AS id, name, created, last_opened AS lastOpened, plugins FROM sessions WHERE session_type = ? AND factory = 0')
      .all(SESSION)
      .map((s) => ({ id: s.id, name: String(s.name).replace(/\.luna$/i, ''), created: s.created, lastOpened: s.lastOpened ?? 0, plugins: parsePlugins(s.plugins, names) }));
    const ids = new Set(sessions.map((s) => s.id));
    // Every save of the year, plus each session's last save before it, so the first save of the
    // year can be measured against it (change_count runs on from one save to the next).
    const commits = db
      .prepare(
        `SELECT fk_session AS session, created, change_count AS changes FROM session_commits c
         WHERE created >= ? AND created < ?
            OR rowid = (SELECT rowid FROM session_commits p WHERE p.fk_session = c.fk_session AND p.created < ? ORDER BY p.created DESC LIMIT 1)
         ORDER BY created`,
      )
      .all(from, to, from)
      .filter((c) => ids.has(c.session))
      .map((c) => ({ session: c.session, created: c.created, changes: c.changes }));
    const audio = db
      .prepare('SELECT fk_session AS session, created, length FROM audio WHERE created >= ? AND created < ?')
      .all(from, to)
      .filter((a) => ids.has(a.session))
      .map((a) => ({ session: a.session, created: a.created, seconds: Number(a.length) / NS_PER_SECOND }));
    const midi = db
      .prepare('SELECT fk_session AS session, created FROM midi WHERE created >= ? AND created < ?')
      .all(from, to)
      .filter((m) => ids.has(m.session))
      .map((m) => ({ session: m.session, created: m.created }));
    const versions = db
      .prepare('SELECT fk_session AS session, created FROM versions WHERE created >= ? AND created < ?')
      .all(from, to)
      .filter((v) => ids.has(v.session))
      .map((v) => ({ session: v.session, created: v.created }));
    return { year, sessions, commits, audio, midi, versions };
  } finally {
    db.close();
  }
}

/** Rows for `year` from LUNA's live database, read through a copy. */
export async function readLunaYear(year, file = DEFAULT_DB) {
  if (!existsSync(file)) throw new Error('LUNA has no workspace database on this Mac yet. Open LUNA once, then try again.');
  const dir = await mkdtemp(join(tmpdir(), 'universe-wrapped-'));
  try {
    const copy = join(dir, 'workspace.db');
    await copyFile(file, copy);
    for (const ext of ['-wal', '-shm']) if (existsSync(file + ext)) await copyFile(file + ext, copy + ext);
    return await readRows(copy, year);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
