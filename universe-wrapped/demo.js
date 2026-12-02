// Universe Wrapped: a made-up year, for previewing the cards (open the page with ?demo). Shaped
// exactly like what the helper returns, so it runs through the real logic.

const WrappedDemo = {
  /** LUNA rows for `year`, the same shape as the helper's /luna/year. */
  lunaRows(year) {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const plugins = [
      { id: 'uaudio_ua_1176', name: '1176 FET Compressor' },
      { id: 'uaudio_pultec_eqp-1a', name: 'Pultec EQP-1A' },
      { id: 'com.example.eq', name: 'Example EQ' }, // not UA: never counted
      { id: 'uaudio_pure_plate', name: 'Pure Plate Reverb' },
      { id: 'uaudio_oxide_tape_console', name: 'Oxide Tape Recorder' },
      { id: 'com.universal_audio_inc.vst.19AU', name: 'UAD Manley Massive Passive' },
      { id: 'uaudio_luna_channel', name: 'LUNA Channel' }, // in every session: never counted
    ];
    const names = ['Midnight Drive', 'Glass Hearts v3', 'Sunday Bounce', 'Northbound', 'Untitled 14', 'Velvet', 'Low Tide', 'Paper Planes (Final FINAL)'];
    const sessions = names.map((name, i) => ({
      id: i + 1,
      name,
      created: new Date(year, i, 3 + i).getTime(),
      lastOpened: new Date(year, 10, 20 + (i % 5)).getTime(),
      plugins: plugins.filter((_, p) => (p + i) % 3 !== 0 || p === 0),
    }));
    const commits = [];
    const changes = new Map();
    // A streaky year: busy runs, quieter weeks, and plenty of late nights.
    for (let day = 0; day < 333; day++) {
      if (rand() < (day > 120 && day < 135 ? 0.05 : 0.45)) continue;
      const date = new Date(year, 0, 1 + day);
      const session = 1 + Math.min(names.length - 1, Math.floor(day / 42) + (rand() < 0.3 ? 1 : 0));
      const start = 17 + Math.floor(rand() * 6) + (rand() < 0.25 ? 4 : 0);
      const saves = 3 + Math.floor(rand() * 9);
      for (let s = 0; s < saves; s++) {
        const t = new Date(date);
        t.setHours(start, Math.floor(rand() * 20) + s * 25, 0, 0);
        const total = (changes.get(session) ?? 0) + 5 + Math.floor(rand() * 60);
        changes.set(session, total);
        commits.push({ session, created: t.getTime(), changes: total });
      }
    }
    const audio = Array.from({ length: 214 }, (_, i) => ({ session: 1 + (i % names.length), created: new Date(year, i % 11, 1 + (i % 27)).getTime(), seconds: 20 + rand() * 200 }));
    const midi = Array.from({ length: 96 }, (_, i) => ({ session: 1 + (i % names.length), created: new Date(year, i % 11, 2).getTime() }));
    const versions = Array.from({ length: 23 }, (_, i) => ({ session: 1 + (i % names.length), created: new Date(year, i % 11, 5).getTime() }));
    return { year, sessions, commits, audio, midi, versions };
  },

  /**
   * A profile builder table, the same shape as Universe's /api/developers/me. Universe opened in
   * November, so the stats start then. Each Add On launches on its own day, gets a burst of
   * installs, then settles to a slow tail; one gets featured.
   */
  developer(year) {
    let seed = 11;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const opened = Math.round((new Date(year, 10, 3) - new Date(year, 0, 1)) / 864e5);
    const through = Math.round((new Date(year, 10, 29) - new Date(year, 0, 1)) / 864e5);
    const item = (id, name, launch, peak, tail, featured = -1) => {
      const days = [];
      for (let d = opened + launch; d <= through; d++) {
        const age = d - opened - launch;
        const f = featured >= 0 ? opened + featured : -1;
        const boost = f >= 0 && d >= f && d < f + 4 ? 3.2 - (d - f) * 0.6 : 1;
        const weekend = [0, 6].includes(new Date(year, 0, 1 + d).getDay()) ? 1.25 : 1;
        const installs = Math.round((peak * Math.exp(-age / 4) + tail) * boost * weekend * (0.6 + rand() * 0.8));
        const users = Math.round(installs * 0.7 + tail * 3 * rand());
        days.push({
          day: new Date(Date.UTC(year, 0, 1 + d)).toISOString().slice(0, 10),
          views: Math.round(installs * (6 + rand() * 4)),
          clicks: Math.round(installs * (2 + rand())),
          downloads: Math.round(installs * 1.3),
          installs,
          uses: users * 3,
          users,
          hours: Math.round(users * (0.4 + rand() * 0.9) * 10) / 10,
        });
      }
      const sum = (k) => days.reduce((t, x) => t + x[k], 0);
      return { id, name, stats: { discover: { views: sum('views'), clicks: sum('clicks'), downloads: sum('downloads') }, luna: { installs: sum('installs'), uses: sum('uses'), users: Math.round(sum('installs') * 0.8), hours: sum('hours') }, days } };
    };
    return {
      // Launch day and featured day count from the day Universe opened.
      items: [item('a', 'Chord Compass', 0, 34, 6, 12), item('b', 'Stem Sorter', 5, 22, 4), item('c', 'Tape Stop', 11, 15, 2), item('d', 'Click Buddy', 19, 12, 2)],
      stats_through: `${year}-11-29`,
    };
  },

  me: { handle: 'demo_builder', display_name: 'Demo Builder' },
};

globalThis.WrappedDemo = WrappedDemo;
