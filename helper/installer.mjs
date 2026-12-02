// Universe Wrapped Helper.app, opened from Finder: installs itself so it starts at login, or, when
// it's already installed, offers to uninstall. No Terminal, nothing else to install: the app is
// Node and the helper in one signed binary. Started by launchd with --serve, it's the helper.

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { promisify } from 'node:util';
import { PORT } from './server.mjs';

const run = promisify(execFile);
export const LABEL = 'com.cp.universewrapped.helper';
const SUPPORT = join(homedir(), 'Library/Application Support/Universe Wrapped');
const INSTALLED_APP = join(SUPPORT, 'Universe Wrapped Helper.app');
const PLIST = join(homedir(), 'Library/LaunchAgents', `${LABEL}.plist`);
const LOGS = join(homedir(), 'Library/Logs/Universe Wrapped');
const NAME = 'Universe Wrapped Helper';

/** The .app this binary is inside (Contents/MacOS/<binary>), or null when it isn't in one. */
function appOf(binary) {
  const app = dirname(dirname(dirname(binary)));
  return app.endsWith('.app') ? app : null;
}

const escape = (text) => text.replaceAll('\\', '\\\\').replaceAll('"', '\\"');

/** A dialog with up to three buttons; answers the one pressed, or null if it was dismissed. */
async function dialog(message, buttons = ['OK'], icon = 'note') {
  // Silent installs (and tests): UNIVERSE_WRAPPED_ANSWER=Install presses that button, or the
  // default one where it isn't offered, without showing anything.
  const answer = process.env.UNIVERSE_WRAPPED_ANSWER;
  if (answer) return buttons.includes(answer) ? answer : buttons.at(-1);
  const script = `display dialog "${escape(message)}" with title "${NAME}" buttons {${buttons.map((b) => `"${escape(b)}"`).join(', ')}} default button "${escape(buttons.at(-1))}" with icon ${icon}`;
  try {
    const { stdout } = await run('osascript', ['-e', script]);
    return /button returned:(.*)/.exec(stdout)?.[1]?.trim() ?? null;
  } catch {
    return null;
  }
}

async function launchctl(...args) {
  try {
    await run('launchctl', args);
    return true;
  } catch {
    return false;
  }
}

const uid = () => process.getuid();
const loaded = () => launchctl('print', `gui/${uid()}/${LABEL}`);

async function stop() {
  await launchctl('bootout', `gui/${uid()}/${LABEL}`);
  // bootout returns before the service is gone; bootstrapping too soon fails.
  for (let i = 0; i < 20 && (await loaded()); i++) await new Promise((r) => setTimeout(r, 250));
}

async function answering() {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

function plist(binary) {
  const x = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${x(binary)}</string>
    <string>--serve</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${x(join(LOGS, 'helper.log'))}</string>
  <key>StandardErrorPath</key><string>${x(join(LOGS, 'helper.err.log'))}</string>
</dict>
</plist>
`;
}

async function install(fromApp) {
  await stop();
  // Run from a copy in Application Support, so the download can be thrown away.
  await mkdir(SUPPORT, { recursive: true });
  if (fromApp !== INSTALLED_APP) {
    await rm(INSTALLED_APP, { recursive: true, force: true });
    await run('ditto', [fromApp, INSTALLED_APP]);
    await run('xattr', ['-dr', 'com.apple.quarantine', INSTALLED_APP]).catch(() => {});
  }
  await mkdir(LOGS, { recursive: true });
  await mkdir(dirname(PLIST), { recursive: true });
  await writeFile(PLIST, plist(join(INSTALLED_APP, 'Contents/MacOS/universe-wrapped-helper')));
  if (!(await launchctl('bootstrap', `gui/${uid()}`, PLIST))) throw new Error('macOS wouldn’t start it at login (launchctl bootstrap failed).');
  for (let i = 0; i < 40; i++) {
    if (await answering()) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`It installed but isn’t answering yet. The log is in ${LOGS}.`);
}

async function uninstall() {
  await stop();
  await rm(PLIST, { force: true });
  // The sign-in and cached icons go too: nothing is left behind.
  await rm(SUPPORT, { recursive: true, force: true });
}

export async function installer() {
  const fromApp = appOf(process.execPath);
  if (!fromApp) {
    console.log(`Run with --serve to start the helper on port ${PORT}.`);
    return;
  }
  const already = existsSync(PLIST) && existsSync(INSTALLED_APP);
  if (already) {
    const choice = await dialog('The Universe Wrapped helper is installed and starts with your Mac.\n\nUninstalling removes it, its login item and your Universe sign-in.', ['Uninstall', 'Reinstall', 'OK']);
    if (choice === 'Uninstall') {
      await uninstall();
      return dialog('Uninstalled. Universe Wrapped still works in LUNA, without your Universe stats.');
    }
    if (choice !== 'Reinstall') return;
  } else {
    const go = await dialog('Universe Wrapped needs this small helper to read your LUNA year and your Universe stats. It runs in the background, starts with your Mac, and only talks to LUNA, Universe and this Mac.\n\nInstall it?', ['Cancel', 'Install']);
    if (go !== 'Install') return;
  }
  try {
    await install(fromApp);
    await dialog('Done. Go back to Universe Wrapped in LUNA and press Try again.\n\nYou can delete this download. To uninstall later, open it again.');
  } catch (e) {
    await dialog(`Couldn’t install it: ${e.message}`, ['OK'], 'stop');
  }
}
