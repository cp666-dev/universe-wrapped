#!/bin/bash
# Start the Universe Wrapped helper (foreground). Used directly and by the login item.
set -euo pipefail
cd "$(dirname "$0")"
# Node 22 or later (node:sqlite), looked up at every start so a Node upgrade never strands the
# login item: the one on PATH, else the newest nvm one, else Homebrew's.
for n in "$(command -v node || true)" $(ls -d "$HOME"/.nvm/versions/node/v*/bin/node 2>/dev/null | sort -rV) /opt/homebrew/bin/node /usr/local/bin/node; do
  if [ -x "$n" ] && [ "$("$n" -p 'const [major, minor] = process.versions.node.split(".").map(Number); major * 1000 + minor' 2>/dev/null || echo 0)" -ge 22013 ]; then
    exec "$n" --disable-warning=ExperimentalWarning sea-main.mjs --serve "$@"
  fi
done
echo "run.sh: Node 22.13 or later not found" >&2
exit 1
