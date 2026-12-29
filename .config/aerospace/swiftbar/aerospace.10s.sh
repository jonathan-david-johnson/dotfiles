#!/bin/bash
# <swiftbar.hideAbout>true</swiftbar.hideAbout>
# <swiftbar.hideRunInTerminal>true</swiftbar.hideRunInTerminal>
# <swiftbar.hideLastUpdated>true</swiftbar.hideLastUpdated>
# <swiftbar.hideDisableMenu>true</swiftbar.hideDisableMenu>
#
# Shows AeroSpace workspaces grouped by monitor, e.g. "[1] 2 5 │ [3] 4".
# [n] = workspace visible on that monitor, bold = focused workspace.
# Aerospace refreshes this on workspace/monitor change (see aerospace.toml);
# the 10s interval is a fallback for windows opening/closing.

AS=/opt/homebrew/bin/aerospace
focused=$("$AS" list-workspaces --focused)
out=""
while IFS='|' read -r id name; do
  [ -z "$id" ] && continue
  vis=$("$AS" list-workspaces --monitor "$id" --visible)
  ws=$( { "$AS" list-workspaces --monitor "$id" --empty no; echo "$vis"; } | sort -un)
  seg=""
  for w in $ws; do
    if [ "$w" = "$focused" ]; then t="\033[1m[$w]\033[0m"
    elif [ "$w" = "$vis" ]; then t="[$w]"
    else t="$w"; fi
    seg="${seg:+$seg }$t"
  done
  out="${out:+$out │ }$seg"
done < <("$AS" list-monitors --format '%{monitor-id}|%{monitor-name}')

printf '%b | ansi=true font=Menlo size=12\n' "$out"
echo "---"
echo "Reload Aerospace config | bash=$AS param1=reload-config terminal=false refresh=true"
echo "Re-pin apps | bash=$HOME/dotfiles/.config/aerospace/snap-apps.sh terminal=false refresh=true"
