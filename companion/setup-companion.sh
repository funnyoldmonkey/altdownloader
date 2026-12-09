#!/usr/bin/env bash
set -euo pipefail

COMP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOST_PY="$COMP_DIR/altdownloader_host.py"
MANIFEST_NAME="com.jallfiel.altdownloader.json"
EXT_ID="efdmibndkljnhiphbdafeidabpaoahnn"

if [[ "${1:-}" == "--id" && -n "${2:-}" ]]; then
  EXT_ID="$2"
fi

chmod +x "$HOST_PY"

if ! command -v yt-dlp >/dev/null 2>&1; then
  echo "[INFO] Installing yt-dlp via pip..."
  python3 -m pip install --user -U yt-dlp || true
fi

OS="$(uname -s)"
TARGET_DIRS=()
if [[ "$OS" == "Darwin" ]]; then
  TARGET_DIRS+=("$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts")
  TARGET_DIRS+=("$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts")
  TARGET_DIRS+=("$HOME/Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts")
else
  TARGET_DIRS+=("$HOME/.config/google-chrome/NativeMessagingHosts")
  TARGET_DIRS+=("$HOME/.config/chromium/NativeMessagingHosts")
  TARGET_DIRS+=("$HOME/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts")
fi

for DIR in "${TARGET_DIRS[@]}"; do
  mkdir -p "$DIR"
  python3 - "$DIR/$MANIFEST_NAME" "$HOST_PY" "$EXT_ID" <<'PY'
import json, pathlib, sys
dest, host_py, ext_id = sys.argv[1], sys.argv[2], sys.argv[3]
pathlib.Path(dest).write_text(json.dumps({
    "name": "com.jallfiel.altdownloader",
    "description": "AltDownloader Native Messaging Companion",
    "path": host_py,
    "type": "stdio",
    "allowed_origins": [f"chrome-extension://{ext_id}/"],
}, indent=2), encoding="utf-8")
PY
  echo "[OK] Installed manifest at $DIR/$MANIFEST_NAME"
done

echo "Setup complete! Click 'Recheck Connection' in AltDownloader."
