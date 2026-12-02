// The entry point of Universe Wrapped Helper.app (the bundled, self-contained build): with --serve
// (as launchd starts it) it's the helper; opened from Finder it installs itself.

import { createHelper, PORT, VERSION } from './server.mjs';
import { installer } from './installer.mjs';

if (process.argv.includes('--serve')) {
  createHelper().listen(PORT, '127.0.0.1', () => console.log(`Universe Wrapped helper ${VERSION} on http://127.0.0.1:${PORT}`));
} else {
  installer().then(
    () => process.exit(0),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
