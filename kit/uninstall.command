#!/bin/bash
# Removes the background agent and the kit. Your inbox, done and failed folders are kept.
AGENT="$HOME/Library/LaunchAgents/ai.gallerycrypto.3dkit.plist"
launchctl bootout "gui/$(id -u)" "$AGENT" 2>/dev/null || true
rm -f "$AGENT" /opt/homebrew/bin/gc3d
rm -rf "$HOME/Library/Application Support/GalleryCrypto3D"
security delete-generic-password -s gallery-crypto-kit >/dev/null 2>&1 || true
security delete-generic-password -s gallery-crypto-tripo >/dev/null 2>&1 || true
echo "The kit is removed. Blender, ffmpeg and Homebrew stay installed."
