-- Dvorak fix: Rex's default pane/tab bindings on the bracket keys use physical key
-- positions ([BracketRight], [BracketLeft]). On Dvorak those positions are the "=" and "/"
-- keys, so they shadow cmd+= / cmd+shift+= (font increase) and cmd+/ (toggle sidebar).
-- Unbind the physical versions and bind the characters printed on the keys instead.

rex.unbind("cmd+[BracketRight]")
rex.unbind("cmd+[BracketLeft]")
rex.unbind("cmd+shift+[BracketRight]")
rex.unbind("cmd+shift+[BracketLeft]")

rex.bind("cmd+]", "pane.focus_next")
rex.bind("cmd+[", "pane.focus_previous")
rex.bind("cmd+shift+]", "client.tab.next")
rex.bind("cmd+shift+[", "client.tab.previous")

-- Match Herdr's tab, session, and pane shortcuts where Rex has equivalents.
rex.bind("cmd+t", "client.tab.new")
rex.bind("cmd+w", "client.tab.close")
rex.bind("ctrl+tab", "client.tab.next")
rex.bind("ctrl+shift+tab", "client.tab.previous")
rex.bind("cmd+alt+]", "session.next")
rex.bind("cmd+alt+[", "session.previous")
rex.bind("cmd+n", "session.new")
rex.bind("cmd+p", "pane.go_to")
rex.bind("cmd+shift+p", "client.palette.toggle")
rex.bind("cmd+,", "client.settings")
rex.bind("cmd+d", "pane.split", { direction = "right" })
rex.bind("cmd+shift+d", "pane.split", { direction = "down" })
rex.bind("cmd+shift+w", "pane.close")
rex.bind("cmd+f", "pane.zoom")
rex.bind("cmd+alt+left", "pane.focus", { direction = "left" })
rex.bind("cmd+alt+right", "pane.focus", { direction = "right" })
rex.bind("cmd+alt+up", "pane.focus", { direction = "up" })
rex.bind("cmd+alt+down", "pane.focus", { direction = "down" })
rex.bind("f2", "client.tab.rename")
rex.bind("shift+f2", "session.rename")
rex.bind("cmd+b", "client.sidebar.toggle")
rex.bind("cmd+=", "client.font.increase")
rex.bind("cmd+shift+=", "client.font.increase")
rex.bind("cmd+-", "client.font.decrease")
rex.bind("cmd+0", "client.font.reset")
for index = 1, 9 do
  rex.bind("cmd+" .. index, "client.tab.goto", { index = index })
end
rex.bind("alt+backspace", "pane.send_key", { key = "ctrl+w" })

-- rexurrect: restore the latest saved layout when the server starts
do local r = rex.exec({ [[/Users/jdj/.cargo/bin/rexurrect]], "auto-restore" }, { env = { REXURRECT_STATE_DIR = [[/Users/jdj/.local/state/rexurrect]], REXURRECT_CONFIG = [[/Users/jdj/.config/rexurrect/config.toml]] } }) if r then io.stderr:write(r.stderr) end end
