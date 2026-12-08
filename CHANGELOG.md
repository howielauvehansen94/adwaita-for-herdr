# Changelog

## Unreleased (2026-11-26, Herdr 0.1.18)

First version, built and installed locally.

- 2026-12-08: Ctrl+Shift+0 (`adwaita-tabs.panel-snap`) snaps the open side panel to its 512px
  minimum. Herdr gives a mod no double-click event on the resize handle, so the snap has no
  double-click binding. Bound only for the Adwaita layout, so terminals no longer receive
  Ctrl+Shift+0.
- 2026-12-08: all animations are off. The side panels, the sidebar and the status bar open, close
  and hide at once. The rail, the panel titles, the scrollbars and the active-agent bar change
  without fading. Spinners still turn.
- 2026-12-08: the left sidebar is at most 256px wide (was 480) and unfolds to exactly that width;
  its default is 256 (was 268).
- 2026-12-08: the side panels (Files, Changes) keep a 512px minimum width, and the sidebar unfolds
  to at least 256px. A drag on the panel edge stops at 512px, and a saved width outside that range
  opens at the nearest bound.
- 2026-12-08: the themes are named "Adwaita Bifrost". Each accent has its own light and dark
  theme: teal, purple, pink and yellow (eight files, "Adwaita Bifrost Teal Light" and so on). The
  layout stays "Adwaita" and uses teal. `scripts/palette.py` writes all eight files, or one accent
  when you give its name. The old "Adwaita Light" and "Adwaita Dark" themes are gone;
  `install.sh` removes them and points a saved old theme choice at teal.
- 2026-12-08: colours follow Intility's Bifrost design system: Bifrost surfaces, text and status
  colours, and the teal accent. Other accents: `scripts/palette.py purple` (also `pink`, `yellow`,
  or `#rrggbb` — raw colours write ignored files), then install again. The GNOME accent names
  (`blue`, `green`, `orange`, `red`, `slate`) no longer work.
- 2026-12-07 (ported from the macOS theme): Ctrl+/ or "Show or Hide Status Bar" in the command
  palette hides the status bar: it slides down to the window's edge as its text fades (250 ms), and
  back. Herdr remembers it across restarts. Terminals no longer receive Ctrl+/ in this layout.
- 2026-12-07 (ported from the macOS theme): a click on a file in the Files panel opens it in its
  default app (`xdg-open`; `open` on macOS, `start` on Windows); Alt+click previews it in the panel
  as before, as do remote files and any the opener refuses. `~/.config/herdr-app/open-with.json`
  can name an app per file type (`{"md": "<desktop file id>"}`, `gtk-launch`; a bundle id on
  macOS). A missing file, an unknown type or a malformed entry means the default app.
- 2026-12-07 (ported from the macOS theme): chats already looked at stay idle after Herdr restarts
  or the tab bar mod updates; they came back under Done.
- 2026-12-01 (ported from the macOS theme): a closed chat's Claude Code is stopped only when its tab
  is gone from a space this window shows, with a notification; chats in other windows or on other
  machines were stopped too. The once-a-second chat check runs no process per chat.
- 2026-12-01: a herdr-chat tab dropped on a space (or "New space") moves there; the drop did
  nothing, as a chat tab has no terminal to park. Needs herdr-chat from 2026-12-01.
- 2026-12-01: files and folders drag out of the Files panel onto a terminal (Herdr types the path)
  or a herdr-chat chat (an @ reference).
- 2026-12-01: extra tab bar buttons and side panels from the user's own `tab-buttons.json`.
- 2026-12-01: libadwaita-style overlay scrollbars in the Spaces and Agents lists and the Files tree;
  the tab strip's bar shows only while scrolling; the open Spaces list no longer scrolls by 14px
  when it fits.
- 2026-12-01: tests for the mods' logic (`tests/mods.test.mjs`) and CI (those tests, ruff on
  `scripts/`, shellcheck); `install.sh` and `sync.sh` pass shellcheck. README: date, badges, Tests.
- 2026-11-29: a waiting chat says what it waits for under its name in the Agents list.
- 2026-11-29: herdr-chat: chats in the Agents list, the rail and the tab's status dot (from the
  chats' status files); a chat's Claude Code is stopped when its tab is closed; the chat toggle's
  helper overlay no longer draws a grey line across the window (it was window-sized).
- 2026-11-28: herdr-chat support when it's installed: "Chat with Claude" in the + menu, Claude's
  icon on chat tabs, a chat/terminal toggle in the tab bar and the `adwaita-tabs.chat` command.
- 2026-11-27: the side panel runs the window's full height, with its own header bar in the window's
  top bar (title, Files' ⋮ menu and Back, the window's close button while open); the tab bar's
  icons end at its edge. Files back on the sidebar
  grey with the dark shade line, as Changes.
- 2026-11-27: Files and Changes panels rebuilt the way GNOME Text Editor and Image Viewer build
  their side panels: icon-only toggles, no panel header, sidebar colour, preferences-page layout;
  Files as a navigation list with a ⋮ view menu (sort, Show Hidden Files, off by default); Changes
  as a boxed list, diff card, entry row and pill button, or a status page (`adwaita-changes`, a
  copy of Herdr's `changes`).
- 2026-11-27: Files panel, as in the macOS theme: the Files / Changes buttons slide the panel open
  and shut; sort by name, modified or created; hide dot files (`adwaita-files`, a copy of Herdr's
  `files`). The panel's minimum width is 1px so the slide can finish.
- 2026-11-27: dragging, as in the macOS theme: reorder tabs with a visible gap marker, and move an
  agent to another space (or a new one) by dragging its tab, Agents row or rail icon.
- 2026-11-27: the sidebar toggle (and Ctrl+Shift+B, F9) folds the sidebar to a 72px rail again
  instead of hiding it: space badges with their agents under them on a line in the space's colour,
  a sliding bar for the active agent, a pulsing "needs you", hover cards. The open sidebar moves
  out with the edge instead of re-laying out every frame, and the rail fades in as the edge
  settles.

- Adwaita light and dark palettes from libadwaita 49, yellow accent, Ptyxis' GNOME terminal colours;
  Adwaita Sans and Adwaita Mono; static bold Adwaita Sans so bold text renders bold.
- Layout copy of Herdr's `main`: 47px header bars, flat content header in the terminal colour,
  frameless single panes, sidebar shade instead of a line, no hairlines, GNOME Files' separator
  between Spaces and Agents.
- GNOME window controls from `button-layout` (close only by default); AdwTabBar-style tabs;
  34px flat header buttons; Adwaita symbolic icons.
- Sidebar: Files-sized rows, centred bold title, ☰ main menu (Command Palette, Preferences,
  What's New, Keyboard Shortcuts), a tidy narrow rail, and a 250 ms slide between them.
- 11pt interface text in every copied part.
- Notifications through GNOME (`notify-send`), clicking runs the notification's action.
- Round close buttons in place of "Esc" in Preferences, Add a machine, Go to… and Keyboard
  Shortcuts.
- Ctrl+Q quits; status bar without the palette hint.
- The + menu styled like ☰; the layout and themes are named "Adwaita", "Adwaita Light/Dark".
- Scripts: `install.sh` (and `--remove`), `palette.py`, `fonts.py`, `icons.sh`, `sync.sh`.
