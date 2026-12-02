// Universe Wrapped: the stats and the story cards, with no DOM, so the tests can exercise them.
//
// Two compartments. LUNA: a year of the user's own work, from LUNA's workspace database (rows the
// helper reads) or, without the helper, from the engine's recent sessions list. Universe: the
// stats table on the user's Universe profile, for the Add Ons they published.
//
// Times are local: a "late night" is late where the user lives.

const HOUR = 3600e3;
const DAY = 24 * HOUR;
// Saves closer together than this belong to one sitting at the desk.
const SITTING_GAP = 45 * 60e3;
// A sitting starts before its first save; count this much of it.
const SITTING_LEAD = 15 * 60e3;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// LUNA's own strip, in every session whether chosen or not.
const NOT_CHOSEN = new Set(['uaudio_luna_channel', 'uaudio_luna_console']);
// Every personality, for the spin before one lands.
const LUNA_PERSONAS = ['The Night Shift', 'The Streak', 'The Long Sitting', 'The Weekender', 'The Tinkerer', 'The Regular', 'The Quiet Year'];
const UNIVERSE_PERSONAS = ['The Staple', 'The Prolific', 'The Crowd Pleaser', 'The Builder', 'Not Yet Shipped'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const inYear = (t, year) => t > 0 && new Date(t).getFullYear() === year;
const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// Hours past 6pm, wrapping after midnight, so 2am is "later" than 11pm. 6am counts as morning.
const lateness = (t) => (new Date(t).getHours() + 18) % 24 + new Date(t).getMinutes() / 60;
const isLateNight = (t) => new Date(t).getHours() < 5;
const isWeekend = (t) => [0, 6].includes(new Date(t).getDay());

function topBy(map) {
  let best = null;
  for (const [key, value] of map) if (!best || value > best[1]) best = [key, value];
  return best;
}

function count(map, key, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}

/** The longest run of days in a row with activity: { length, from, to } as day keys. */
function longestStreak(days) {
  const sorted = [...new Set(days)].sort();
  let best = { length: 0, from: null, to: null };
  let run = 0;
  let start = null;
  let prev = null;
  for (const key of sorted) {
    const t = Date.parse(`${key}T12:00:00`);
    if (prev !== null && Math.round((t - prev) / DAY) === 1) run += 1;
    else {
      run = 1;
      start = key;
    }
    if (run > best.length) best = { length: run, from: start, to: key };
    prev = t;
  }
  return best;
}

const WEEKS = 53;
/** Which of the year's 53 weeks a time (or a YYYY-MM-DD key) falls in, counted from 1 January. */
function weekOf(t, year) {
  const time = typeof t === 'string' ? Date.parse(`${t}T12:00:00`) : t;
  return Math.max(0, Math.min(WEEKS - 1, Math.floor((time - new Date(year, 0, 1).getTime()) / (7 * DAY))));
}

/** Saves grouped into sittings: [{ start, end, saves }], in order. */
function sittings(times) {
  const sorted = [...times].sort((a, b) => a - b);
  const out = [];
  for (const t of sorted) {
    const last = out[out.length - 1];
    if (last && t - last.end <= SITTING_GAP) {
      last.end = t;
      last.saves += 1;
    } else out.push({ start: t, end: t, saves: 1 });
  }
  return out;
}

const sittingHours = (s) => (s.end - s.start + SITTING_LEAD) / HOUR;

const Wrapped = {
  HOUR,
  MONTHS,
  WEEKS,
  dayKey,

  /**
   * The LUNA year from the helper's rows ({ sessions, commits, audio, midi, versions }).
   * Hours are estimated from saves (LUNA keeps no record of time spent), so they say "about".
   */
  lunaYear(rows, year) {
    const sessions = new Map(rows.sessions.map((s) => [s.id, s]));
    const commitsBySession = new Map();
    for (const c of [...rows.commits].sort((a, b) => a.created - b.created)) {
      if (!sessions.has(c.session)) continue;
      if (!commitsBySession.has(c.session)) commitsBySession.set(c.session, []);
      commitsBySession.get(c.session).push(c);
    }

    // change_count runs on from save to save, so a save's edits are the rise since the last one.
    const saves = [];
    const editsBySession = new Map();
    for (const [id, list] of commitsBySession) {
      let prev = null;
      for (const c of list) {
        if (inYear(c.created, year)) {
          const edits = prev === null ? c.changes : Math.max(0, c.changes - prev.changes);
          saves.push({ session: id, created: c.created, edits });
          count(editsBySession, id, edits);
        }
        prev = c;
      }
    }
    saves.sort((a, b) => a.created - b.created);

    const times = saves.map((s) => s.created);
    const sits = sittings(times);
    const hours = sits.reduce((sum, s) => sum + sittingHours(s), 0);
    const hoursByMonth = new Map();
    for (const s of sits) count(hoursByMonth, new Date(s.start).getMonth(), sittingHours(s));
    const longestSitting = sits.reduce((best, s) => (!best || sittingHours(s) > sittingHours(best) ? s : best), null);
    // The year as a strip: hours per week, and when in the day the saves land.
    const weeklyHours = new Array(WEEKS).fill(0);
    for (const s of sits) weeklyHours[weekOf(s.start, year)] += sittingHours(s);
    const savesByHour = new Array(24).fill(0);

    const editsByDay = new Map();
    for (const s of saves) count(editsByDay, dayKey(s.created), s.edits);
    const savesByWeekday = new Map();
    for (const t of times) count(savesByWeekday, new Date(t).getDay());
    for (const t of times) savesByHour[new Date(t).getHours()] += 1;
    const monthlyHours = new Array(12).fill(0);
    for (const s of sits) monthlyHours[new Date(s.start).getMonth()] += sittingHours(s);
    // Each session as a track lane: the weeks it was worked on, for drawing as clips.
    const lanes = [...commitsBySession.keys()]
      .map((id) => {
        const weeks = new Array(WEEKS).fill(false);
        for (const sv of saves) if (sv.session === id) weeks[weekOf(sv.created, year)] = true;
        return { name: sessions.get(id)?.name ?? 'Untitled', edits: editsBySession.get(id) ?? 0, weeks };
      })
      .filter((l) => l.weeks.some(Boolean))
      .sort((a, b) => b.edits - a.edits);
    const streak = longestStreak(times.map(dayKey));

    const started = rows.sessions.filter((s) => inYear(s.created, year));
    const touched = new Set([...saves.map((s) => s.session), ...started.map((s) => s.id)]);
    // Only Universal Audio's plugins count, and not LUNA's own channel strip, which every session has.
    const pluginUse = new Map();
    for (const id of touched) {
      const ua = (sessions.get(id)?.plugins ?? []).filter((p) => Wrapped.isUaPlugin(p.id));
      for (const name of new Set(ua.map((p) => p.name))) count(pluginUse, name);
    }
    const topPlugins = [...pluginUse].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([name, sessionCount]) => ({ name, sessions: sessionCount }));

    const audio = (rows.audio ?? []).filter((a) => inYear(a.created, year) && sessions.has(a.session));
    const audioByMonth = new Array(12).fill(0);
    const audioByWeek = new Array(WEEKS).fill(0);
    for (const a of audio) {
      audioByMonth[new Date(a.created).getMonth()] += (a.seconds || 0) / 60;
      audioByWeek[weekOf(a.created, year)] += (a.seconds || 0) / 60;
    }
    const midi = (rows.midi ?? []).filter((m) => inYear(m.created, year) && sessions.has(m.session));
    const versions = (rows.versions ?? []).filter((v) => inYear(v.created, year) && sessions.has(v.session));

    const lateSaves = times.filter(isLateNight);
    // The latest save between midnight and 5am: 4:58am is later than 1:10am.
    const latest = lateSaves.reduce((best, t) => (best === null || lateness(t) > lateness(best) ? t : best), null);
    const biggest = topBy(editsBySession);
    const busiestDay = topBy(editsByDay);
    const busiestMonth = topBy(hoursByMonth);
    const weekday = topBy(savesByWeekday);

    return {
      year,
      source: 'workspace',
      estimated: true,
      hours,
      sittings: sits.length,
      longestSittingHours: longestSitting ? sittingHours(longestSitting) : 0,
      longestSittingStart: longestSitting ? longestSitting.start : null,
      weeklyHours,
      monthlyHours,
      span: Wrapped.activeSpan(year, [...times, ...started.map((x) => x.created)]),
      savesByHour,
      dayEdits: Object.fromEntries(editsByDay),
      lanes: lanes.slice(0, 8),
      saves: saves.length,
      edits: saves.reduce((sum, s) => sum + s.edits, 0),
      sessionsStarted: started.length,
      sessionsWorkedOn: touched.size,
      activeDays: new Set(times.map(dayKey)).size,
      longestStreak: streak.length,
      streak,
      busiestMonth: busiestMonth ? { month: MONTHS[busiestMonth[0]], index: busiestMonth[0], hours: busiestMonth[1] } : null,
      busiestDay: busiestDay ? { day: busiestDay[0], edits: busiestDay[1] } : null,
      favouriteWeekday: weekday ? WEEKDAYS[weekday[0]] : null,
      lateNightSaves: lateSaves.length,
      lateNightShare: times.length ? lateSaves.length / times.length : 0,
      weekendShare: times.length ? times.filter(isWeekend).length / times.length : 0,
      latestSave: latest,
      biggestSession: biggest ? { name: sessions.get(biggest[0])?.name ?? 'Untitled', edits: biggest[1] } : null,
      topPlugins,
      audioClips: audio.length,
      audioByMonth,
      audioByWeek,
      audioHours: audio.reduce((sum, a) => sum + (a.seconds || 0), 0) / 3600,
      midiClips: midi.length,
      versions: versions.length,
    };
  },

  /**
   * A thinner LUNA year from the engine's recent sessions list (Luna.RecentSessionRow), for when
   * the helper is not running. No saves, so no hours, edits or late nights.
   */
  lunaYearFromRecent(rows, year) {
    const mine = rows.filter((r) => !r.factory);
    const started = mine.filter((r) => inYear(r.created, year));
    const opened = mine.filter((r) => inYear(r.lastOpened, year) || inYear(r.created, year));
    const byMonth = new Map();
    for (const r of started) count(byMonth, new Date(r.created).getMonth());
    const busiest = topBy(byMonth);
    const weeklySessions = new Array(WEEKS).fill(0);
    for (const r of started) weeklySessions[weekOf(r.created, year)] += 1;
    return {
      year,
      source: 'recent',
      weeklySessions,
      savesByHour: new Array(24).fill(0),
      monthlyHours: new Array(12).fill(0),
      span: Wrapped.activeSpan(year, started.map((x) => x.created)),
      dayEdits: {},
      lanes: [],
      audioByMonth: new Array(12).fill(0),
      audioByWeek: new Array(WEEKS).fill(0),
      estimated: true,
      hours: 0,
      sittings: 0,
      longestSittingHours: 0,
      saves: 0,
      edits: 0,
      sessionsStarted: started.length,
      sessionsWorkedOn: opened.length,
      activeDays: 0,
      longestStreak: 0,
      streak: { length: 0, from: null, to: null },
      busiestMonth: busiest ? { month: MONTHS[busiest[0]], sessions: busiest[1] } : null,
      busiestDay: null,
      favouriteWeekday: null,
      lateNightSaves: 0,
      lateNightShare: 0,
      weekendShare: 0,
      latestSave: null,
      biggestSession: null,
      topPlugins: [],
      audioClips: 0,
      audioHours: 0,
      midiClips: 0,
      versions: 0,
      favourites: mine.filter((r) => r.favorite).length,
    };
  },

  /**
   * One label for the year, from the strongest habit in it. The line under it is a fact from the
   * year, not a slogan.
   */
  lunaPersona(s) {
    const f = Wrapped.formatCount;
    if (!s.saves) return { name: 'The Quiet Year', line: 'Nothing saved yet. There’s still December.' };
    if (s.lateNightShare >= 0.25) return { name: 'The Night Shift', line: `${Math.round(s.lateNightShare * 100)}% of your saves came after midnight.` };
    if (s.longestStreak >= 7) return { name: 'The Streak', line: `${f(s.longestStreak)} days in a row. Nobody asked you to.` };
    if (s.longestSittingHours >= 5) return { name: 'The Long Sitting', line: `One sitting ran ${Wrapped.formatHours(s.longestSittingHours)} hours.` };
    if (s.weekendShare >= 0.45) return { name: 'The Weekender', line: `${Math.round(s.weekendShare * 100)}% of your saves landed on a weekend.` };
    if (s.edits >= 5000) return { name: 'The Tinkerer', line: `${f(s.edits)} edits. Nothing left alone.` };
    return { name: 'The Regular', line: `${f(s.activeDays)} days in LUNA. Steady all year.` };
  },

  /**
   * The Universe year from the profile's builder table ({ items, stats_through }). With daily
   * rows it counts only `year`; without them it falls back to the all-time totals.
   */
  universeYear(developer, year, me = null) {
    const items = (developer?.items ?? []).filter((i) => i?.stats);
    const keys = ['views', 'clicks', 'downloads', 'installs', 'uses', 'users', 'hours'];
    const prefix = `${year}-`;
    const perItem = items.map((item) => {
      const days = (item.stats.days ?? []).filter((d) => typeof d?.day === 'string' && d.day.startsWith(prefix));
      const all = { ...item.stats.discover, ...item.stats.luna };
      const totals = {};
      for (const k of keys) totals[k] = item.stats.days?.length ? days.reduce((sum, d) => sum + Number(d[k] ?? 0), 0) : Number(all[k] ?? 0);
      // Users are people, not events: a day's users can overlap the next day's, so take the
      // profile's own count rather than adding days up.
      totals.users = Number(all.users ?? 0);
      return { id: item.id, name: item.name ?? 'Untitled', icon: item.icon ?? null, totals, days };
    });
    const sum = (k) => perItem.reduce((total, i) => total + i.totals[k], 0);

    const byDay = new Map();
    const hoursByDay = new Map();
    const weeklyInstalls = new Array(WEEKS).fill(0);
    for (const i of perItem)
      for (const d of i.days) {
        count(byDay, d.day, Number(d.installs ?? 0));
        count(hoursByDay, d.day, Number(d.hours ?? 0));
        weeklyInstalls[weekOf(d.day, year)] += Number(d.installs ?? 0);
      }
    const bestDay = topBy(byDay);
    const top = (k) => perItem.reduce((best, i) => (!best || i.totals[k] > best.totals[k] ? i : best), null);
    const byHours = top('hours');
    const byInstalls = top('installs');

    return {
      year,
      handle: me?.handle ?? me?.username ?? null,
      name: me?.display_name ?? me?.name ?? null,
      // Universe sends a timestamp (2026-11-30T15:26:28Z); the day is what matters.
      statsThrough: developer?.stats_through ? String(developer.stats_through).slice(0, 10) : null,
      // Universe is young: chart from its first day of stats, not from January.
      from: [...byDay.keys(), ...hoursByDay.keys()].sort()[0] ?? null,
      to: (() => {
        const last = [...byDay.keys(), ...hoursByDay.keys()].sort().at(-1) ?? null;
        const through = developer?.stats_through ? String(developer.stats_through).slice(0, 10) : null;
        return through && through.startsWith(prefix) && (!last || through > last) ? through : last;
      })(),
      published: perItem.length,
      views: sum('views'),
      clicks: sum('clicks'),
      downloads: sum('downloads'),
      installs: sum('installs'),
      uses: sum('uses'),
      users: perItem.reduce((most, i) => Math.max(most, i.totals.users), 0),
      hours: sum('hours'),
      weeklyInstalls,
      dailyInstalls: Object.fromEntries(byDay),
      dailyHours: Object.fromEntries(hoursByDay),
      // Best first, by hours of use then installs: wherever only some fit, it's these.
      items: perItem
        .map((i) => ({ name: i.name, icon: i.icon, installs: i.totals.installs, hours: i.totals.hours, users: i.totals.users }))
        .sort((a, b) => b.hours - a.hours || b.installs - a.installs || a.name.localeCompare(b.name)),
      avatar: String(me?.avatar_url ?? '').split('/').pop() || null,
      topByHours: byHours && byHours.totals.hours > 0 ? { name: byHours.name, hours: byHours.totals.hours, users: byHours.totals.users } : null,
      topByInstalls: byInstalls && byInstalls.totals.installs > 0 ? { name: byInstalls.name, installs: byInstalls.totals.installs } : null,
      bestDay: bestDay && bestDay[1] > 0 ? { day: bestDay[0], installs: bestDay[1] } : null,
      ranking: perItem
        .filter((i) => i.totals.installs > 0 || i.totals.hours > 0)
        .sort((a, b) => b.totals.hours - a.totals.hours || b.totals.installs - a.totals.installs)
        .slice(0, 5)
        .map((i) => ({ name: i.name, icon: i.icon, hours: i.totals.hours, installs: i.totals.installs })),
    };
  },

  universePersona(u) {
    const f = Wrapped.formatCount;
    if (!u.published) return { name: 'Not Yet Shipped', line: 'The SDK’s free. Just saying.' };
    if (u.hours >= 1000) return { name: 'The Staple', line: `${f(u.hours)} hours of other people’s sessions ran through your code.` };
    if (u.published >= 5) return { name: 'The Prolific', line: `${f(u.published)} Add Ons in one year. Steady on.` };
    if (u.installs >= 100) return { name: 'The Crowd Pleaser', line: `${f(u.installs)} installs and counting.` };
    return { name: 'The Builder', line: 'You made LUNA do something it didn’t do before.' };
  },

  /**
   * A Universal Audio plugin: UAD and LUNA's own (`uaudio_...`) or UAD-2 Powered
   * (`com.universal_audio_inc....`). LUNA's channel strip and console are in every session, so
   * they are not a choice and do not count.
   */
  isUaPlugin(id) {
    const value = String(id ?? '');
    if (NOT_CHOSEN.has(value) || value.startsWith('alias.')) return false;
    return value.startsWith('uaudio_') || value.startsWith('com.universal_audio_inc.');
  },

  /** Numbers the way a card says them: 12,480, 123K, 3.4M. */
  formatCount(n) {
    const v = Math.round(Number(n) || 0);
    if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M`;
    if (v >= 1e5) return `${Math.round(v / 1e3)}K`;
    return v.toLocaleString('en-GB');
  },

  formatHours(h) {
    const v = Number(h) || 0;
    if (v < 10) return (Math.round(v * 10) / 10).toString();
    return Wrapped.formatCount(v);
  },

  /** 2:47am */
  formatClock(t) {
    const d = new Date(t);
    const h = d.getHours();
    return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`;
  },

  formatDay(key) {
    const [y, m, d] = key.split('-').map(Number);
    return `${d} ${MONTHS[m - 1]}`;
  },

  /**
   * The LUNA story: an ordered list of cards. A card is plain data the renderer draws:
   * { id, kicker, big, unit, line, scene, guess?, footnote? }. A scene is the card's picture, always
   * drawn from the user's own numbers (see render.js for each type). A guess asks the user to call
   * the number before it is revealed. Cards with nothing to say are left out.
   */
  lunaCards(s) {
    const f = Wrapped.formatCount;
    const h = Wrapped.formatHours;
    const timeline = (lanes = s.lanes) => ({ type: 'timeline', lanes, year: s.year, span: s.span });
    const cards = [{ id: 'intro', kicker: 'Your year in LUNA', big: String(s.year), unit: '', line: s.lanes.length ? `${f(s.sessionsWorkedOn)} sessions. Here’s how it went.` : 'Here’s how it went.', scene: timeline() }];
    if (s.hours >= 1)
      cards.push({
        id: 'hours',
        kicker: 'You spent about',
        big: h(s.hours),
        unit: 'hours in LUNA',
        line: s.busiestMonth ? `${s.busiestMonth.month} was the big one, with ${h(s.busiestMonth.hours)}.` : '',
        scene: { type: 'months', values: s.monthlyHours, weekly: s.weeklyHours, year: s.year, span: s.span, highlight: s.busiestMonth?.index ?? -1, unit: 'h' },
        guess: Wrapped.guess('How many hours do you reckon you spent in LUNA this year?', s.hours, 'hours'),
        footnote: 'Estimated from when you saved.',
      });
    if (s.sessionsWorkedOn && s.lanes.length)
      cards.push({ id: 'sessions', kicker: 'You worked on', big: f(s.sessionsWorkedOn), unit: s.sessionsWorkedOn === 1 ? 'session' : 'sessions', line: s.sessionsStarted ? `${f(s.sessionsStarted)} of them started this year.` : 'All of them carried over from last year.', scene: timeline() });
    if (s.edits >= 10)
      cards.push({ id: 'edits', kicker: 'You made', big: f(s.edits), unit: 'edits', line: s.busiestDay ? `${f(s.busiestDay.edits)} of them on ${Wrapped.formatDay(s.busiestDay.day)}.` : '', scene: { type: 'heatmap', year: s.year, span: s.span, days: s.dayEdits, mark: s.busiestDay?.day ?? null }, footnote: s.saves ? `Across ${f(s.saves)} saves. Every square is a day.` : undefined });
    if (s.longestStreak >= 2)
      cards.push({ id: 'streak', kicker: 'Longest run', big: f(s.longestStreak), unit: 'days in a row', line: `${Wrapped.formatDay(s.streak.from)} to ${Wrapped.formatDay(s.streak.to)}. Nobody asked you to.`, scene: { type: 'heatmap', year: s.year, span: s.span, days: s.dayEdits, range: [s.streak.from, s.streak.to] } });
    if (s.longestSittingHours >= 2)
      cards.push({ id: 'sitting', kicker: 'Longest sitting', big: h(s.longestSittingHours), unit: 'hours straight', line: s.longestSittingStart ? `${Wrapped.formatDay(Wrapped.dayKey(s.longestSittingStart))}, from ${Wrapped.formatClock(s.longestSittingStart)}. Without, as far as we can tell, standing up.` : '', scene: { type: 'sitting', start: s.longestSittingStart, hours: s.longestSittingHours } });
    if (s.lateNightSaves >= 1 && s.latestSave !== null && isLateNight(s.latestSave))
      cards.push({ id: 'night', kicker: 'Latest save', big: Wrapped.formatClock(s.latestSave), unit: Wrapped.formatDay(Wrapped.dayKey(s.latestSave)), line: `${f(s.lateNightSaves)} ${s.lateNightSaves === 1 ? 'save' : 'saves'} between midnight and 5am.`, scene: { type: 'clock', values: s.savesByHour, latest: s.latestSave } });
    if (s.topPlugins.length)
      cards.push({ id: 'plugins', kicker: 'Most used UA plugin', big: s.topPlugins[0].name, unit: `in ${f(s.topPlugins[0].sessions)} ${s.topPlugins[0].sessions === 1 ? 'session' : 'sessions'}`, line: '', scene: { type: 'rack', rows: s.topPlugins.map((p) => ({ label: p.name, value: p.sessions })) } });
    if (s.audioHours >= 0.1)
      cards.push({ id: 'audio', kicker: 'You added', big: s.audioHours >= 1 ? h(s.audioHours) : f(s.audioHours * 60), unit: s.audioHours >= 1 ? 'hours of audio' : 'minutes of audio', line: [s.audioClips && `${f(s.audioClips)} audio ${s.audioClips === 1 ? 'clip' : 'clips'}`, s.midiClips && `${f(s.midiClips)} MIDI ${s.midiClips === 1 ? 'clip' : 'clips'}`].filter(Boolean).join(' and ') + '.', scene: { type: 'months', values: s.audioByMonth, weekly: s.audioByWeek, year: s.year, span: s.span, highlight: -1, unit: 'min' } });
    if (s.biggestSession && s.biggestSession.edits >= 10)
      cards.push({ id: 'session', kicker: 'Most worked-on session', big: s.biggestSession.name, unit: `${f(s.biggestSession.edits)} edits`, line: '', scene: timeline(s.lanes.slice(0, 1)) });
    const persona = Wrapped.lunaPersona(s);
    cards.push({ id: 'persona', kicker: 'Your year, in a word or two', big: persona.name, unit: '', line: persona.line, scene: { type: 'spin', options: LUNA_PERSONAS } });
    cards.push({ id: 'summary', kicker: `${s.year} in LUNA`, big: persona.name, summary: Wrapped.lunaSummary(s), scene: { type: 'summary' } });
    return cards;
  },

  /**
   * The months worth charting: from the first month with any activity to now (or December, for a
   * past year). A year that started in October charts October onwards, not eleven empty months.
   */
  activeSpan(year, times) {
    const inside = times.filter((t) => inYear(t, year));
    const now = new Date();
    const to = now.getFullYear() === year ? now.getMonth() : 11;
    const from = inside.length ? Math.min(...inside.map((t) => new Date(t).getMonth())) : to;
    return { from: Math.min(from, to), to };
  },

  /** A guess to make before a number is revealed: the slider runs from 0 to a round number past it. */
  guess(prompt, actual, unit) {
    // How far past the answer the slider runs varies with the answer, so where the answer sits
    // on the slider gives nothing away.
    const spread = 1.6 + ((Math.round(actual) * 7919) % 100) / 55;
    const top = Math.max(10, actual * spread);
    const step = 10 ** Math.floor(Math.log10(top));
    return { prompt, actual, unit, max: Math.ceil(top / step) * step };
  },

  /** How close a guess was, in a line. */
  guessVerdict(guessed, actual) {
    const off = Math.abs(guessed - actual) / Math.max(1, actual);
    const said = `You guessed ${Wrapped.formatCount(guessed)}.`;
    if (off <= 0.1) return `${said} Spot on.`;
    if (guessed < actual) return `${said} You sold yourself short.`;
    return `${said} Bit optimistic.`;
  },

  lunaSummary(s) {
    const f = Wrapped.formatCount;
    return [
      s.hours >= 1 && ['Hours', Wrapped.formatHours(s.hours)],
      s.sessionsWorkedOn && ['Sessions', f(s.sessionsWorkedOn)],
      s.edits >= 10 && ['Edits', f(s.edits)],
      s.longestStreak >= 2 && ['Longest run', `${f(s.longestStreak)} days`],
      s.lateNightSaves && ['After midnight', `${f(s.lateNightSaves)} saves`],
      s.topPlugins[0] && ['Most used UA plugin', s.topPlugins[0].name],
    ]
      .filter(Boolean)
      .slice(0, 6);
  },

  universeCards(u) {
    const f = Wrapped.formatCount;
    const h = Wrapped.formatHours;
    const tiles = { type: 'tiles', items: u.items };
    const cards = [{ id: 'intro', kicker: u.handle ? `@${u.handle} on Universe` : 'Your year on Universe', big: String(u.year), unit: 'Builder Wrapped', line: u.from ? `Your first stats came in on ${Wrapped.formatDay(u.from)}. Here\u2019s what happened next.` : 'What you shipped, and who used it.', scene: tiles }];
    if (u.published)
      cards.push({ id: 'published', kicker: 'You shipped', big: f(u.published), unit: u.published === 1 ? 'Add On' : 'Add Ons', line: 'Each one out there for anyone with LUNA.', scene: tiles });
    if (u.installs)
      cards.push({
        id: 'installs',
        kicker: 'Installed',
        big: f(u.installs),
        unit: u.installs === 1 ? 'time' : 'times',
        line: u.bestDay ? `Best day was ${Wrapped.formatDay(u.bestDay.day)}, with ${f(u.bestDay.installs)}.` : '',
        scene: { type: 'line', from: u.from, to: u.to, days: u.dailyInstalls, mark: u.bestDay?.day ?? null, unit: 'installs' },
        guess: Wrapped.guess('How many times do you reckon your Add Ons got installed?', u.installs, 'installs'),
      });
    if (u.hours >= 1)
      cards.push({ id: 'hours', kicker: 'Other people spent', big: h(u.hours), unit: 'hours in your Add Ons', line: u.uses ? `Opened ${f(u.uses)} times.` : '', scene: { type: 'line', from: u.from, to: u.to, days: u.dailyHours, mark: null, unit: 'hours' } });
    if (u.users)
      cards.push({ id: 'users', kicker: 'Biggest audience', big: f(u.users), unit: u.users === 1 ? 'producer' : 'producers', line: u.topByHours ? `On ${u.topByHours.name}.` : '', scene: { type: 'crowd', count: u.users } });
    if (u.topByHours)
      cards.push({ id: 'top', kicker: 'Top Add On', big: u.topByHours.name, unit: `${h(u.topByHours.hours)} hours of use`, line: '', scene: { type: 'leaderboard', rows: u.ranking.map((r) => ({ label: r.name, icon: r.icon, value: r.hours, display: `${h(r.hours)}h` })) } });
    if (u.views)
      cards.push({ id: 'discover', kicker: 'On Discover', big: f(u.views), unit: 'views', line: '', scene: { type: 'funnel', steps: [['Views', u.views], ['Clicks', u.clicks], ['Downloads', u.downloads], ['Installs', u.installs]].filter(([, v]) => v > 0) } });
    const persona = Wrapped.universePersona(u);
    cards.push({ id: 'persona', kicker: 'Your year, in a word or two', big: persona.name, unit: '', line: persona.line, scene: { type: 'spin', options: UNIVERSE_PERSONAS } });
    cards.push({ id: 'summary', kicker: `${u.year} on Universe`, big: persona.name, summary: Wrapped.universeSummary(u), scene: { type: 'listing', handle: u.handle, items: u.items } });
    return cards;
  },

  universeSummary(u) {
    const f = Wrapped.formatCount;
    return [
      ['Add Ons shipped', f(u.published)],
      u.installs && ['Installs', f(u.installs)],
      u.hours >= 1 && ['Hours of use', Wrapped.formatHours(u.hours)],
      u.users && ['Biggest audience', f(u.users)],
      u.views && ['Discover views', f(u.views)],
      u.topByHours && ['Top Add On', u.topByHours.name],
    ]
      .filter(Boolean)
      .slice(0, 6);
  },

  /** A ready-to-paste caption for the post. No hashtag soup: three tags. */
  caption(kind, stats) {
    if (kind === 'universe') {
      const bits = [stats.published && `${stats.published} ${stats.published === 1 ? 'Add On' : 'Add Ons'} shipped`, stats.installs && `${Wrapped.formatCount(stats.installs)} installs`, stats.hours >= 1 && `${Wrapped.formatHours(stats.hours)} hours of other people using them`].filter(Boolean);
      return `My ${stats.year} on Universe: ${bits.join(', ') || 'nothing shipped yet'}.\n\n#UniverseWrapped #LUNA #UniversalAudio`;
    }
    const bits = [stats.hours >= 1 && `about ${Wrapped.formatHours(stats.hours)} hours`, stats.sessionsWorkedOn && `${stats.sessionsWorkedOn} sessions`, stats.edits >= 10 && `${Wrapped.formatCount(stats.edits)} edits`].filter(Boolean);
    return `My ${stats.year} in LUNA: ${bits.join(', ') || 'a quiet one'}.\n\n#UniverseWrapped #LUNA #UniversalAudio`;
  },

  /**
   * The words to post with one card: a line about that card in the first person, then the tags.
   * Short enough for X. `guessed` is the user's guess for the card, when they made one.
   */
  shareText(kind, card, stats, guessed = null) {
    const f = Wrapped.formatCount;
    const h = Wrapped.formatHours;
    const s = stats;
    const lines = {
      luna: {
        intro: () => `My ${s.year} in LUNA, wrapped.`,
        hours: () => `About ${h(s.hours)} hours in LUNA this year.` + (guessed !== null ? ` I guessed ${f(guessed)}.` : ''),
        sessions: () => `${f(s.sessionsWorkedOn)} sessions in LUNA this year.`,
        edits: () => `${f(s.edits)} edits in LUNA this year.` + (s.busiestDay ? ` ${f(s.busiestDay.edits)} of them on one day.` : ''),
        streak: () => `${f(s.longestStreak)} days in a row in LUNA. Nobody asked me to.`,
        sitting: () => `Longest sitting in LUNA this year: ${h(s.longestSittingHours)} hours straight.`,
        night: () => `Latest save of the year: ${Wrapped.formatClock(s.latestSave)}. Sleep is for people who've finished their mix.`,
        plugins: () => `Most used UA plugin this year: ${s.topPlugins[0]?.name}.`,
        audio: () => `${s.audioHours >= 1 ? `${h(s.audioHours)} hours` : `${f(s.audioHours * 60)} minutes`} of audio into LUNA this year.`,
        session: () => `Most worked-on session of the year: ${s.biggestSession?.name}. ${f(s.biggestSession?.edits)} edits and counting.`,
        persona: () => `My year in LUNA, in a word or two: ${card.big}.`,
        summary: () => Wrapped.caption('luna', s).split('\n')[0],
      },
      universe: {
        intro: () => `My first weeks building LUNA Add Ons on Universe, wrapped.`,
        published: () => `Shipped ${f(s.published)} LUNA ${s.published === 1 ? 'Add On' : 'Add Ons'} on Universe.`,
        installs: () => `My Add Ons got installed ${f(s.installs)} times on Universe.` + (guessed !== null ? ` I guessed ${f(guessed)}.` : ''),
        hours: () => `People have spent ${h(s.hours)} hours inside my LUNA Add Ons.`,
        users: () => `${f(s.users)} producers on one Add On I built.`,
        top: () => `Top Add On: ${s.topByHours?.name}, ${h(s.topByHours?.hours)} hours of use.`,
        discover: () => `${f(s.views)} views on Universe Discover.`,
        persona: () => `My year on Universe, in a word or two: ${card.big}.`,
        summary: () => Wrapped.caption('universe', s).split('\n')[0],
      },
    };
    const line = (lines[kind]?.[card.id] ?? (() => `${card.kicker} ${card.big} ${card.unit ?? ''}`.trim()))();
    return `${line}\n\n#UniverseWrapped #LUNA`;
  },

  /** Where each platform lets a link start a post with words in it. None takes an image by link. */
  SHARE_TARGETS: {
    x: { label: 'X', url: (text) => `https://x.com/intent/post?text=${encodeURIComponent(text)}` },
    linkedin: { label: 'LinkedIn', url: (text) => `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(text)}` },
    threads: { label: 'Threads', url: (text) => `https://www.threads.net/intent/post?text=${encodeURIComponent(text)}` },
    bluesky: { label: 'Bluesky', url: (text) => `https://bsky.app/intent/compose?text=${encodeURIComponent(text)}` },
  },

  shareUrl(target, text) {
    const t = Wrapped.SHARE_TARGETS[target];
    return t ? t.url(text) : null;
  },

  /** File-safe image names: "LUNA 2026 - 03 hours". */
  imageName(kind, year, index, card) {
    return `${kind === 'universe' ? 'Universe' : 'LUNA'} ${year} - ${String(index + 1).padStart(2, '0')} ${card.id}`;
  },
};

globalThis.Wrapped = Wrapped;
