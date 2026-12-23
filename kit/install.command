#!/bin/bash
# GALLERY CRYPTO 3D kit — installer. Double-click this file in Finder.
# Installs what the kit needs, builds Apple's 3D helper, starts the background agent
# that watches the inbox, and connects the kit to the site.
set -e
cd "$(dirname "$0")"
SRC="$(pwd)"
APP="$HOME/Library/Application Support/GalleryCrypto3D"
KIT="$APP/kit"
AGENT="$HOME/Library/LaunchAgents/ai.gallerycrypto.3dkit.plist"

say() { printf "\n\033[1m%s\033[0m\n" "$1"; }

say "GALLERY CRYPTO 3D kit"
if [[ "$(uname -m)" != "arm64" ]]; then
  echo "This Mac does not have an Apple chip (M1 or later). The on-Mac 3D method needs one."; exit 1
fi
echo "macOS $(sw_vers -productVersion)"

say "1/6  Apple developer tools (for the 3D helper)"
if ! xcode-select -p >/dev/null 2>&1; then
  xcode-select --install || true
  echo "A window asks to install the command line tools. Install them, then double-click this file again."
  exit 0
fi
echo "ok"

say "2/6  Homebrew, ffmpeg, Python"
if ! command -v brew >/dev/null 2>&1 && [[ ! -x /opt/homebrew/bin/brew ]]; then
  echo "Homebrew installs the free tools the kit uses. It will ask for your Mac password."
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
fi
eval "$(/opt/homebrew/bin/brew shellenv)"
brew list ffmpeg >/dev/null 2>&1 || brew install ffmpeg
brew list python@3.12 >/dev/null 2>&1 || brew install python@3.12

say "3/6  Blender"
if [[ ! -d /Applications/Blender.app ]]; then
  brew install --cask blender
fi
echo "ok"

say "4/6  Kit files"
mkdir -p "$KIT"
rsync -a --delete --exclude bin --exclude venv "$SRC/" "$KIT/"
/opt/homebrew/bin/python3.12 -m venv "$APP/venv"
"$APP/venv/bin/pip" install -q --upgrade pip
"$APP/venv/bin/pip" install -q numpy opencv-python-headless
mkdir -p "$KIT/bin"
swiftc -O -parse-as-library "$KIT/swift/gc-capture.swift" -o "$KIT/bin/gc-capture"
cat > "$APP/gc3d" <<EOF
#!/bin/bash
export PATH="/opt/homebrew/bin:\$PATH"
exec "$APP/venv/bin/python" "$KIT/gc3d.py" "\$@"
EOF
chmod +x "$APP/gc3d"
ln -sf "$APP/gc3d" /opt/homebrew/bin/gc3d
echo "Command installed: gc3d"

say "5/6  Inbox and background agent"
INBOX_HOME="$HOME/GalleryCrypto3D"
if [[ -d "$HOME/Library/Mobile Documents/com~apple~CloudDocs" ]]; then
  INBOX_HOME="$HOME/Library/Mobile Documents/com~apple~CloudDocs/GalleryCrypto3D"
fi
mkdir -p "$INBOX_HOME/inbox" "$INBOX_HOME/done" "$INBOX_HOME/failed"
cat > "$AGENT" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>ai.gallerycrypto.3dkit</string>
  <key>ProgramArguments</key><array><string>$APP/gc3d</string><string>watch</string></array>
  <key>WatchPaths</key><array><string>$INBOX_HOME/inbox</string></array>
  <key>StartInterval</key><integer>120</integer>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>StandardOutPath</key><string>$APP/agent.log</string>
  <key>StandardErrorPath</key><string>$APP/agent.log</string>
  <key>LowPriorityIO</key><true/>
</dict></plist>
EOF
launchctl bootout "gui/$(id -u)" "$AGENT" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$AGENT"
echo "Watching: $INBOX_HOME/inbox"

say "6/6  Connect to GALLERY CRYPTO"
"$APP/gc3d" setup
"$APP/gc3d" doctor || true
open "$INBOX_HOME/inbox"
say "Ready. Put a folder named after the piece (e.g. GC-000012) with the photos or video into the inbox."
