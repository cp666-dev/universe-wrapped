// Runs against plain rows and Luna.MockEngine: no LUNA and no helper needed. `npm test`.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// The SDK as the page has it: vendor/luna.global.js, the build the Add On ships with. The page's
// scripts are classic scripts that read globals, so it goes on globalThis as Luna.
const Luna = new Function(`${readFileSync(new URL('../vendor/luna.global.js', import.meta.url), 'utf8')}\nreturn Luna;`)();
globalThis.Luna = Luna;
await import('../logic.js');
await import('../demo.js');
await import('../render.js');
await import('../video.js');
const V = globalThis.WrappedVideo;
const W = globalThis.Wrapped;
const Demo = globalThis.WrappedDemo;

const at = (m, d, h = 12, min = 0, y = 2026) => new Date(y, m - 1, d, h, min).getTime();

function rows() {
  return {
    year: 2026,
    sessions: [
      {
        id: 1,
        name: 'Big Single',
        created: at(3, 1),
        lastOpened: at(11, 2),
        plugins: [
          { id: 'uaudio_ua_1176', name: '1176 FET Compressor' },
          { id: 'uaudio_pure_plate', name: 'Pure Plate Reverb' },
          { id: 'com.example.eq', name: 'Example EQ' },
          { id: 'uaudio_luna_channel', name: 'LUNA Channel' },
          { id: 'alias.console', name: 'LUNA Channel' },
        ],
      },
      {
        id: 2,
        name: 'B Side',
        created: at(6, 1, 12, 0, 2025),
        lastOpened: at(6, 3),
        plugins: [
          { id: 'uaudio_ua_1176', name: '1176 FET Compressor' },
          { id: 'com.example.eq', name: 'Example EQ' },
          { id: 'com.universal_audio_inc.vst.19AU', name: 'UAD Manley Massive Passive' },
        ],
      },
    ],
    commits: [
      { session: 1, created: at(12, 30, 12, 0, 2025), changes: 100 }, // before the year: the baseline
      { session: 1, created: at(3, 1, 23, 0), changes: 160 },
      { session: 1, created: at(3, 1, 23, 40), changes: 220 }, // same sitting
      { session: 1, created: at(3, 2, 2, 47), changes: 250 }, // after midnight: the next day, a new sitting
      { session: 2, created: at(3, 3, 19, 0), changes: 30 },
      { session: 2, created: at(3, 3, 19, 10), changes: 20 }, // change_count went down: no negative edits
    ],
    audio: [{ session: 1, created: at(3, 1), seconds: 5400 }],
    midi: [{ session: 1, created: at(3, 1) }],
    versions: [],
  };
}

describe('LUNA year', () => {
  it('counts edits as the rise in change_count, from the last save before the year', () => {
    const s = W.lunaYear(rows(), 2026);
    expect(s.saves).toBe(5);
    expect(s.edits).toBe(60 + 60 + 30 + 30 + 0);
    expect(s.biggestSession).toEqual({ name: 'Big Single', edits: 150 });
  });

  it('estimates hours from sittings of saves', () => {
    const s = W.lunaYear(rows(), 2026);
    // 23:00-23:40 (+15 lead) = 55m, 02:47 = 15m, 19:00-19:10 (+15) = 25m.
    expect(s.sittings).toBe(3);
    expect(s.hours).toBeCloseTo(95 / 60, 5);
    expect(s.busiestMonth.month).toBe('March');
  });

  it('finds streaks, late nights and the latest save', () => {
    const s = W.lunaYear(rows(), 2026);
    expect(s.activeDays).toBe(3);
    expect(s.longestStreak).toBe(3);
    expect(s.streak).toEqual({ length: 3, from: '2026-03-01', to: '2026-03-03' });
    expect(s.lateNightSaves).toBe(1);
    expect(W.formatClock(s.latestSave)).toBe('2:47am');
  });

  it('counts plugins across the sessions of the year, and only this year’s audio', () => {
    const s = W.lunaYear(rows(), 2026);
    expect(s.topPlugins[0]).toEqual({ name: '1176 FET Compressor', sessions: 2 });
    // Only UA plugins, UAD-2 Powered included; never third-party ones or LUNA's own channel strip.
    expect(s.topPlugins.map((p) => p.name)).toEqual(['1176 FET Compressor', 'Pure Plate Reverb', 'UAD Manley Massive Passive']);
    expect(s.sessionsStarted).toBe(1);
    expect(s.sessionsWorkedOn).toBe(2);
    expect(s.audioHours).toBe(1.5);
    expect(s.midiClips).toBe(1);
  });

  it('builds cards that skip what there is nothing to say about', () => {
    const cards = W.lunaCards(W.lunaYear(rows(), 2026));
    const ids = cards.map((c) => c.id);
    expect(ids[0]).toBe('intro');
    expect(ids).toContain('night');
    expect(ids).toContain('audio');
    expect(ids).not.toContain('marathon'); // no sitting over 2 hours
    expect(ids.slice(-2)).toEqual(['persona', 'summary']);
    expect(cards.at(-1).summary.length).toBeGreaterThan(2);
  });

  it('copes with an empty year', () => {
    const s = W.lunaYear({ sessions: [], commits: [], audio: [], midi: [], versions: [] }, 2026);
    expect(s.hours).toBe(0);
    expect(W.lunaPersona(s).name).toBe('The Quiet Year');
    expect(W.lunaCards(s).map((c) => c.id)).toEqual(['intro', 'persona', 'summary']);
  });

  it('reads a lite year from the engine’s recent sessions', async () => {
    const engine = new Luna.MockEngine();
    engine.addPackage('p1', { name: 'Mine', lastOpened: at(5, 1) });
    engine.addPackage('p2', { name: 'Demo', factory: true, lastOpened: at(5, 1) });
    await engine.settled();
    const luna = await Luna.connect({ port_: engine.port() });
    const recent = await luna.workspace.recentList(50);
    const s = W.lunaYearFromRecent(recent.items, 2026);
    expect(s.source).toBe('recent');
    expect(s.sessionsWorkedOn).toBe(1);
    expect(W.lunaCards(s).length).toBeGreaterThanOrEqual(3);
    recent.dispose();
  });
});

describe('Universe year', () => {
  const developer = {
    stats_through: '2026-11-29',
    items: [
      {
        id: 'a',
        name: 'Bar Beat',
        stats: {
          discover: { views: 999, clicks: 99, downloads: 9 },
          luna: { installs: 50, uses: 300, users: 40, hours: 120 },
          days: [
            { day: '2025-12-31', installs: 10, hours: 50 },
            { day: '2026-02-01', installs: 30, hours: 60, views: 500 },
            { day: '2026-02-02', installs: 10, hours: 10, views: 100 },
          ],
        },
      },
      { id: 'b', name: 'Clock', stats: { discover: { views: 10, clicks: 1, downloads: 1 }, luna: { installs: 2, uses: 4, users: 2, hours: 1 } } },
    ],
  };

  it('counts only the year when there are daily rows, and the totals when not', () => {
    const u = W.universeYear(developer, 2026, { handle: 'cp666' });
    expect(u.published).toBe(2);
    expect(u.installs).toBe(40 + 2);
    expect(u.hours).toBe(70 + 1);
    expect(u.views).toBe(600 + 10);
    expect(u.users).toBe(40);
    expect(u.bestDay).toEqual({ day: '2026-02-01', installs: 30 });
    expect(u.topByHours.name).toBe('Bar Beat');
    expect(u.handle).toBe('cp666');
  });

  it('builds cards and a caption', () => {
    const u = W.universeYear(developer, 2026, { handle: 'cp666' });
    const ids = W.universeCards(u).map((c) => c.id);
    expect(ids).toEqual(['intro', 'published', 'installs', 'hours', 'users', 'top', 'discover', 'persona', 'summary']);
    const caption = W.caption('universe', u);
    expect(caption).toContain('2 Add Ons shipped');
    expect(caption).not.toMatch(/—/); // no em dashes
  });

  it('copes with a builder who has published nothing yet', () => {
    const u = W.universeYear({ items: [] }, 2026);
    expect(W.universePersona(u).name).toBe('Not Yet Shipped');
    expect(W.universeCards(u).map((c) => c.id)).toEqual(['intro', 'persona', 'summary']);
  });
});

describe('UA plugins', () => {
  it('knows a UA plugin by its id', () => {
    expect(W.isUaPlugin('uaudio_ua_1176')).toBe(true);
    expect(W.isUaPlugin('com.universal_audio_inc.vst.19AU')).toBe(true);
    expect(W.isUaPlugin('com.Lnec.au.aufx_Lnea')).toBe(false);
    expect(W.isUaPlugin('uaudio_luna_channel')).toBe(false);
    expect(W.isUaPlugin('alias.console')).toBe(false);
    expect(W.isUaPlugin(undefined)).toBe(false);
  });
});

describe('charts', () => {
  it('gives every card a scene drawn from the user\u2019s own numbers', () => {
    const s = W.lunaYear(rows(), 2026);
    expect(s.weeklyHours).toHaveLength(53);
    expect(s.weeklyHours.reduce((a, b) => a + b, 0)).toBeCloseTo(s.hours, 5);
    expect(s.monthlyHours.reduce((a, b) => a + b, 0)).toBeCloseTo(s.hours, 5);
    expect(s.savesByHour[23]).toBe(2);
    expect(s.savesByHour[2]).toBe(1);
    expect(s.dayEdits['2026-03-01']).toBe(120);
    const cards = W.lunaCards(s);
    for (const card of cards) expect(card.scene?.type).toBeTruthy();
    expect(cards.find((c) => c.id === 'night').scene).toMatchObject({ type: 'clock', latest: s.latestSave });
    expect(cards.find((c) => c.id === 'plugins').scene.rows[0]).toEqual({ label: '1176 FET Compressor', value: 2 });
    expect(cards.find((c) => c.id === 'persona').scene.options).toContain(cards.find((c) => c.id === 'persona').big);
  });

  it('draws sessions as lanes of worked weeks, busiest first', () => {
    const s = W.lunaYear(rows(), 2026);
    expect(s.lanes.map((l) => l.name)).toEqual(['Big Single', 'B Side']);
    const march1 = Math.floor((new Date(2026, 2, 1) - new Date(2026, 0, 1)) / (7 * 864e5));
    expect(s.lanes[0].weeks[march1]).toBe(true);
    expect(s.lanes[0].weeks.filter(Boolean)).toHaveLength(1);
  });

  it('marks the day or run a card is about', () => {
    const cards = W.lunaCards(W.lunaYear(rows(), 2026));
    expect(cards.find((c) => c.id === 'streak').scene.range).toEqual(['2026-03-01', '2026-03-03']);
    expect(cards.find((c) => c.id === 'edits').scene.mark).toBe('2026-03-01');
  });

  it('asks for a guess before the big numbers, and says how close it was', () => {
    const s = W.lunaYear(Demo.lunaRows(2026), 2026);
    const g = W.lunaCards(s).find((c) => c.id === 'hours').guess;
    expect(g.actual).toBe(s.hours);
    expect(g.max).toBeGreaterThan(s.hours * 1.5);
    expect(W.guessVerdict(Math.round(s.hours), s.hours)).toMatch(/Spot on/);
    expect(W.guessVerdict(1, s.hours)).toMatch(/short/);
    expect(W.guessVerdict(s.hours * 3, s.hours)).toMatch(/optimistic/);
  });

  it('picks the latest save after midnight, not the latest save of the day', () => {
    const r = rows();
    r.commits.push({ session: 1, created: at(3, 4, 5, 30), changes: 260 }); // 5:30am: morning, not night
    r.commits.push({ session: 1, created: at(3, 5, 4, 10), changes: 270 });
    expect(W.formatClock(W.lunaYear(r, 2026).latestSave)).toBe('4:10am');
  });

  it('counts Universe installs by week and by day', () => {
    const u = W.universeYear(Demo.developer(2026), 2026);
    expect(u.weeklyInstalls.reduce((a, b) => a + b, 0)).toBe(u.installs);
    expect(Object.values(u.dailyInstalls).reduce((a, b) => a + b, 0)).toBe(u.installs);
    const cards = W.universeCards(u);
    expect(cards.find((c) => c.id === 'installs').scene).toMatchObject({ type: 'line', mark: u.bestDay.day });
    expect(cards.at(-1).scene.type).toBe('listing');
  });
});

describe('time spans', () => {
  it('charts LUNA from the first month you used it, not from January', () => {
    const s = W.lunaYear(rows(), 2026);
    expect(s.span.from).toBe(2); // March, the first save of the year
    const cards = W.lunaCards(s);
    expect(cards.find((c) => c.id === 'hours').scene.span).toEqual(s.span);
    expect(cards.find((c) => c.id === 'edits').scene.span).toEqual(s.span);
    expect(W.activeSpan(2025, [new Date(2025, 9, 4).getTime()])).toEqual({ from: 9, to: 11 });
    expect(W.activeSpan(2025, [])).toEqual({ from: 11, to: 11 });
  });

  it('reads Universe\u2019s stats_through timestamp as a day', () => {
    const dev = Demo.developer(2026);
    dev.stats_through = '2026-11-30T15:26:28Z';
    const u = W.universeYear(dev, 2026);
    expect(u.statsThrough).toBe('2026-11-30');
    expect(u.to).toBe('2026-11-30');
    expect(W.formatDay(u.statsThrough)).toBe('30 November');
  });

  it('charts Universe from its first day of stats to the last', () => {
    const u = W.universeYear(Demo.developer(2026), 2026);
    expect(u.from).toBe('2026-11-03');
    expect(u.to).toBe('2026-11-29');
    const installs = W.universeCards(u).find((c) => c.id === 'installs');
    expect(installs.scene).toMatchObject({ from: '2026-11-03', to: '2026-11-29' });
    expect(W.universeCards(u)[0].line).toContain('3 November');
  });
});

describe('sharing', () => {
  it('writes a post for each card, short enough for X, with no em dashes', () => {
    const s = W.lunaYear(Demo.lunaRows(2026), 2026);
    const u = W.universeYear(Demo.developer(2026), 2026, Demo.me);
    for (const [kind, stats, cards] of [['luna', s, W.lunaCards(s)], ['universe', u, W.universeCards(u)]])
      for (const card of cards) {
        const text = W.shareText(kind, card, stats);
        expect(text.length, `${kind}:${card.id}`).toBeLessThanOrEqual(280);
        expect(text).toContain('#UniverseWrapped');
        expect(text).not.toMatch(/\u2014|undefined|NaN/);
      }
  });

  it('says what you guessed on the cards you guessed', () => {
    const s = W.lunaYear(Demo.lunaRows(2026), 2026);
    const hours = W.lunaCards(s).find((c) => c.id === 'hours');
    expect(W.shareText('luna', hours, s, 120)).toContain('I guessed 120.');
    expect(W.shareText('luna', hours, s)).not.toContain('guessed');
  });

  it('builds each platform\u2019s start-a-post link with the words encoded', () => {
    expect(W.shareUrl('x', 'Hi & bye #LUNA')).toBe('https://x.com/intent/post?text=Hi%20%26%20bye%20%23LUNA');
    expect(W.shareUrl('linkedin', 'a')).toBe('https://www.linkedin.com/feed/?shareActive=true&text=a');
    expect(W.shareUrl('threads', 'a')).toBe('https://www.threads.net/intent/post?text=a');
    expect(W.shareUrl('bluesky', 'a')).toBe('https://bsky.app/intent/compose?text=a');
    expect(W.shareUrl('myspace', 'a')).toBeNull();
  });
});

describe('a big catalogue', () => {
  it('ranks Add Ons by hours of use, then installs, so the best ones show', () => {
    const dev = { items: [
      { id: 'a', name: 'Quiet', stats: { discover: {}, luna: { hours: 1, installs: 900 } } },
      { id: 'b', name: 'Loved', stats: { discover: {}, luna: { hours: 50, installs: 10 } } },
      { id: 'c', name: 'Also quiet', stats: { discover: {}, luna: { hours: 1, installs: 5 } } },
    ] };
    expect(W.universeYear(dev, 2026).items.map((i) => i.name)).toEqual(['Loved', 'Quiet', 'Also quiet']);
  });

  it('shows at most so many, the last place a +N for the rest', () => {
    const items = Array.from({ length: 25 }, (_, i) => ({ name: `Add On ${i}` }));
    const six = globalThis.WrappedRender.showable(items, 6);
    expect(six).toHaveLength(6);
    expect(six.slice(0, 5).map((i) => i.name)).toEqual(['Add On 0', 'Add On 1', 'Add On 2', 'Add On 3', 'Add On 4']);
    expect(six[5]).toMatchObject({ more: 20 });
    expect(globalThis.WrappedRender.showable(items.slice(0, 4), 4)).toHaveLength(4);
    expect(globalThis.WrappedRender.showable(items.slice(0, 4), 4).some((i) => i.more)).toBe(false);
  });
});

describe('the video', () => {
  const both = () => {
    const u = W.universeYear(Demo.developer(2026), 2026, Demo.me);
    const l = W.lunaYear(Demo.lunaRows(2026), 2026);
    return { universe: { stats: u, cards: W.universeCards(u) }, luna: { stats: l, cards: W.lunaCards(l) }, year: 2026, who: '@demo_builder' };
  };

  it('runs title, Universe, a short LUNA part, then the split closing screen', () => {
    const v = V.plan(both());
    // Title + 8 Universe cards + the LUNA divider + 3 LUNA cards + the closing screen.
    expect(v.shots).toHaveLength(1 + 8 + 1 + 3 + 1);
    expect(v.length).toBeGreaterThan(30);
    expect(v.length).toBeLessThan(45);
    expect(v.frames).toBe(Math.round(v.length * V.FPS));
    // Each shot hands over to the next: it starts before the last one ends.
    for (let k = 1; k < v.starts.length; k++) expect(v.starts[k]).toBeLessThan(v.starts[k - 1] + v.shots[k - 1].secs);
  });

  it('makes a LUNA-only video when there is no Universe year, ending on its summary', () => {
    const { luna, year } = both();
    const v = V.plan({ luna, year });
    expect(v.shots.length).toBeGreaterThanOrEqual(3);
    expect(v.length).toBeLessThan(30);
  });
});

describe('formatting and the demo year', () => {
  it('formats numbers the way a story card says them', () => {
    expect(W.formatCount(12480)).toBe('12,480');
    expect(W.formatCount(123456)).toBe('123K');
    expect(W.formatCount(3_400_000)).toBe('3.4M');
    expect(W.formatHours(4.25)).toBe('4.3');
    expect(W.formatDay('2026-07-08')).toBe('8 July');
    expect(W.imageName('luna', 2026, 2, { id: 'edits' })).toBe('LUNA 2026 - 03 edits');
  });

  it('runs the demo year through the real logic with every card', () => {
    const s = W.lunaYear(Demo.lunaRows(2026), 2026);
    expect(s.hours).toBeGreaterThan(100);
    expect(W.lunaCards(s).length).toBeGreaterThanOrEqual(10);
    const u = W.universeYear(Demo.developer(2026), 2026, Demo.me);
    expect(W.universeCards(u).length).toBe(9);
  });
});
