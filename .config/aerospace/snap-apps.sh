#!/bin/bash
# Move each pinned app's windows to its workspace.
# Keep in sync with the on-window-detected rules in aerospace.toml.
# Those rules only fire when a window first opens, so run this after
# a monitor change shuffles windows.
AEROSPACE=${AEROSPACE:-/opt/homebrew/bin/aerospace}
[ -x "$AEROSPACE" ] || AEROSPACE=$(command -v aerospace)

snap() {
  "$AEROSPACE" list-windows --monitor all --app-bundle-id "$1" --format '%{window-id}' |
    while read -r id; do
      "$AEROSPACE" move-node-to-workspace --window-id "$id" "$2"
    done
}

snap dev.herdr.app 1
snap com.anthropic.claudefordesktop 1
snap com.google.Chrome 2
snap md.obsidian 3
snap com.microsoft.Outlook 4
snap com.tinyspeck.slackmacgap 4
snap com.apple.MobileSMS 5
snap com.spotify.client 5
snap com.jdj.chrome-agent 9
