# Universe Wrapped helper

Reads what a page can't: LUNA's workspace database (through a copy, as LUNA keeps it locked) and
Universe's stats (its API has no CORS), and saves pictures and videos. Users get it as **Universe
Wrapped Helper.app**, built by `packaging/build-helper.sh`: opened from Finder it installs itself
as a login item; launchd starts it with `--serve`.

```bash
./run.sh        # from source (Node 22.13 or later)
npm test
```

Listens on 127.0.0.1:8798 and answers only the Universe Wrapped page (`ua-content://com.cp.universewrapped`,
with LUNA's `_t<hash>` suffix for an installed copy) and `http://localhost:8790` for previews.

| Route (POST) | Does |
|---|---|
| `/luna/year { year }` | A year of sessions, saves, audio, MIDI and versions from LUNA's `workspace.db`. |
| `/universe/start { email }` | Sends Universe's sign-in email; answers the number to type where it's opened. |
| `/universe/poll` | `pending`, `signed-in` or `expired`. |
| `/universe/stats` | The profile's builder table, with the top twelve icons and the avatar as data URLs. |
| `/universe/status`, `/universe/signout` | |
| `/share/save { name, png }` | Writes `~/Pictures/Universe Wrapped/<name>.png` and shows it in Finder. |
| `/share/save-video?name=` (body: the MP4) | Writes `<name>.mp4` there. |
| `/share/copy { png }` | Puts a picture on the clipboard. |
| `/share/open { url }` | Opens a platform's start-a-post link (X, LinkedIn, Threads, Bluesky only). |

Universe's API is the private one its own site uses. A read it refuses is tried once more before
it counts; if UA changes the API, the Universe half shows the error and the LUNA half keeps working.
Silent install: `UNIVERSE_WRAPPED_ANSWER=Install "Universe Wrapped Helper.app/Contents/MacOS/universe-wrapped-helper"`.
