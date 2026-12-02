# Universe Wrapped

Your year in LUNA and on Universe, wrapped. A LUNA Add On that turns your sessions and the Add Ons
you've published into story cards and a video made for posting.

![Universe Wrapped](universe-wrapped/screenshot.png)

- **Your LUNA year:** hours, sessions, edits, your longest run and longest sitting, your latest
  save after midnight, your most used UA plugins, audio added and your session of the year.
- **Your Universe year** (for builders): Add Ons shipped, installs, hours other people spent in
  them, your biggest audience, your top Add On, your best day and Discover views.
- **Guess first.** Before the big numbers, you guess. The card tells you how close you were.
- **Share it.** Post any card to X, LinkedIn, Threads or Bluesky with a caption written for it,
  save cards as 1080 x 1920 or 1080 x 1080 pictures, or make a video of the whole year.

## Install

1. Get **Universe Wrapped** from Universe (in LUNA: Settings > ADD ONS > MARKETPLACE), or open
   `Universe-Wrapped.lunaaddon` from the [latest release](https://github.com/cp666-dev/universe-wrapped/releases/latest).
2. Open it from LUNA's **Add Ons > Windows** menu.
3. It asks for its helper the first time: press **Get the helper**, open
   `Universe-Wrapped-Helper.zip`, then open **Universe Wrapped Helper** and choose **Install**.
   Universe Wrapped carries on by itself once it's running.
4. For your Universe stats, sign in on the Universe tab with the email you use for Universe.

LUNA 3.1.2 or later, macOS 12 or later, Apple silicon or Intel.

### Why a helper?

LUNA doesn't let an Add On read its workspace database (where your year in LUNA is) and Universe's
site doesn't let other pages read its stats, so a small helper on your Mac does both for the Add
On. It is signed and notarised by Apple, has Node.js built in (nothing else to install), listens
only on 127.0.0.1, answers only Universe Wrapped, and talks to nothing but LUNA's database (read
through a copy), universe.uaudio.com and your Mac (saving pictures and videos to
Pictures/Universe Wrapped). Your Universe sign-in stays on your Mac, readable by you only.

Without the helper you still get a lighter version from LUNA's recent sessions list.

**Uninstall:** open Universe Wrapped Helper again and choose **Uninstall**. It removes the helper,
its login item and your sign-in.

## For developers

| Folder | |
|---|---|
| `universe-wrapped/` | The Add On. `logic.js` (stats and cards, tested), `render.js` (drawing), `video.js` (the video), `main.js` (the page). |
| `helper/` | The helper: LUNA's database, Universe's API, saving pictures and videos. Node 22.13+, no dependencies. |
| `packaging/` | Builds the signed helper app and publishes a release. |
| `art/` | The icon's source. |

```bash
cd universe-wrapped && npm install && npm test      # the Add On, no LUNA needed
cd helper && npm test                               # the helper
cd helper && ./run.sh                               # run the helper from source
```

Preview the Add On in a browser with any static server on port 8790, for example
`python3 -m http.server 8790` in `universe-wrapped/`, then open
`http://localhost:8790/?demo` (also `?tab=universe`, `?card=3`, `?still`, `?share`).

**Releasing** (maintainer): `packaging/release.sh` runs the tests, packs the Add On with the LUNA
Builder SDK, builds, signs and notarises `Universe Wrapped Helper.app` (a Node single executable,
universal), and publishes both on a GitHub release. Universe lists the latest release.

## Licence

MIT. Universe Wrapped is an independent Add On; it is not made or endorsed by Universal Audio.
LUNA, Universe and UA plugin names are Universal Audio's.
