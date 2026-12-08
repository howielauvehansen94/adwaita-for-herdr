# Adwaita for Herdr

Last updated: 2026-12-08

[![CI](https://github.com/CR0CKER/adwaita-for-herdr/actions/workflows/ci.yml/badge.svg)](https://github.com/CR0CKER/adwaita-for-herdr/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/github/license/CR0CKER/adwaita-for-herdr)](LICENSE)

Makes the [Herdr](https://herdr.dev) desktop app look like a GNOME app: Intility Bifrost's colours in light
and dark, Ptyxis' terminal colours, Adwaita Sans and Adwaita Mono, flat GNOME header bars, GNOME's
window controls and Adwaita icons. It belongs with Adwaita for
[Logseq](https://github.com/CR0CKER/adwaita-for-logseq), [Tine](https://github.com/CR0CKER/adwaita-for-tine),
[Sable](https://github.com/CR0CKER/adwaita-for-sable) and [calibre](https://github.com/CR0CKER/adwaita-for-calibre).

Built for **Herdr 0.1.18** on GNOME 49. Herdr updates itself often; see [Updating](#updating).

![Adwaita for Herdr in dark mode: a GNOME Files-style sidebar with Spaces and Agents, a centred bold title and a ☰ menu, a flat header with one tab and a round close button, and Claude Code running in the terminal](docs/screenshots/dark.png)

![The same window in light mode](docs/screenshots/light.png)

## Requirements

- GNOME 49 with Adwaita Sans, Adwaita Mono and the Adwaita icon theme (Fedora 43 ships them).
- **For the full native look, the GNOME Shell extension
  [Rounded Window Corners Reborn](https://extensions.gnome.org/extension/7048/rounded-window-corners-reborn/).**
  Herdr draws a square window and can't round it itself. Install the extension, and if you use its
  allow-list mode, add Herdr's window (class `herdr-app`); a 15px radius matches libadwaita.
  The extension also draws the hairline native windows have around their edge (libadwaita's 1px
  white outline at 7%, the same in light and dark). Its border width applies to every window it
  rounds and its colour can be set per app, so give Herdr its own entry and make the global colour
  transparent so other windows stay as they were:

  ```bash
  G="gsettings --schemadir $HOME/.local/share/gnome-shell/extensions/rounded-window-corners@fxgn/schemas"
  S=org.gnome.shell.extensions.rounded-window-corners-reborn
  base="'padding': <{'left': <uint32 1>, 'right': <uint32 1>, 'top': <uint32 1>, 'bottom': <uint32 1>}>, 'keepRoundedCorners': <{'maximized': <false>, 'fullscreen': <false>}>, 'borderRadius': <uint32 15>, 'smoothing': <0>, 'enabled': <true>"
  $G set $S global-rounded-corner-settings "{$base, 'borderColor': <[0.5, 0.5, 0.5, 0.0]>}"
  $G set $S custom-rounded-corner-settings "{'herdr-app': <{$base, 'borderColor': <[1.0, 1.0, 1.0, 0.07]>}>}"
  $G set $S border-width 1
  ```

  These lines replace your global and per-app corner settings, so adjust `base` first if you
  changed them. If the extension was installed system-wide, its schemas are in
  `/usr/share/gnome-shell/extensions/` instead.
- `notify-send` (libnotify) for GNOME notifications; without it, notifications stay in the window. `scripts/install.sh` needs `python3`. Regenerating the bold fonts
(`scripts/fonts.py`) needs fontTools: `python3 -m venv .venv && .venv/bin/pip install fonttools`.

## Install

Ask your agent in Herdr to add the layout, as with any layout from
[herdr.dev/layouts](https://herdr.dev/layouts): it follows `RECIPE.md` and Herdr's own instructions
(copy `layouts/`, `mods/` and `themes/`, merge `keys.json`, check each mod, switch to the layout).

Or, from a clone of this repo:

```bash
scripts/install.sh
```

It copies the themes, layout and mods into `~/.config/herdr-app/`, adds the layout's keys to
`keys.json`, and switches the window to the **Adwaita** layout. It also removes the old
`Adwaita Light` and `Adwaita Dark` themes. Herdr applies it at once. The layout
carries its own theme and fonts, so your other layouts keep theirs.

To undo: `scripts/install.sh --remove` (switches back to Herdr's own layout and removes the files and
settings it added). If anything goes wrong, Herdr's `Ctrl+Alt+Shift+Esc` always returns to its default
layout.

## What changes

**Colours** (eight files, `themes/Adwaita-Bifrost-<Accent>-<Mode>.json`, shown as "Adwaita Bifrost
Teal Light", "Adwaita Bifrost Teal Dark", and so on, made by `scripts/palette.py`):
- Intility Bifrost's surfaces, text, borders and status colours, flattened to plain colours: the
  sidebar and its header in the chrome colour, the content in the view colour.
- Four Bifrost accents: **teal** (the layout's default), **purple**, **pink** and **yellow**, each
  in light and dark. To change the theme, pick one in Preferences. To write only one accent, run
  `scripts/palette.py purple`. A `#rrggbb` accent writes `Adwaita-Bifrost-rrggbb-Light/Dark.json`,
  which Git ignores; install again after you generate files. A `#rrggbb` accent gets an
  oklab-lightened shade for text and focus.
- Terminal ANSI colours from Ptyxis' default "GNOME" palette, with black following the Bifrost
  surfaces. The terminal background, text and cursor use Bifrost colours.
- The window follows the system's light or dark style.

**Text** is GNOME's 11pt (14.67px) wherever Herdr used its 13px body size; smaller labels
(section headings, captions, the status bar) grew by the same ratio.

**Ctrl+Q** quits the window, as in GNOME apps (agents keep running in herdr-core). It's bound only
for the Adwaita layout, in `keys.json`; programs in the terminals no longer receive Ctrl+Q. Note that
Herdr stops adding new default shortcuts to a `keys.json` that has been edited.

**Fonts:** Adwaita Sans for the interface, Adwaita Mono for terminals. Herdr draws only the variable
Adwaita Sans' regular weight, so `scripts/fonts.py` makes static SemiBold and Bold copies (SIL OFL)
that the layout loads; bold text is then really bold.

**Header bars:**
- 47px, as libadwaita's. The content-side header is flat, in the terminal's own colour, with no line
  below it.
- Window controls follow GNOME's button layout (`org.gnome.desktop.wm.preferences button-layout`):
  libadwaita's round 24px buttons with GTK's own icons. With GNOME's default only a close button shows.
- Tabs are flat, like libadwaita's tab bar: titles at 11pt, the selected tab filled lightly, 9px
  corners, 16px icons and GTK's close icon. Header buttons are libadwaita's 34px flat buttons.

**Sidebar:**
- GNOME Files-sized rows: 36px, 9px corners.
- Adwaita symbolic icons in place of Herdr's for search, the sidebar toggle, settings, add, folders,
  computers and the rest that have an Adwaita counterpart.
- Lists scroll with libadwaita's overlay scrollbar: a thin rounded bar that shows while you scroll
  and disappears after, in the Spaces and Agents lists and the Files tree.
- GNOME Files' separator between Spaces and Agents; no other lines. The sidebar meets the content
  with libadwaita's sidebar shade.
- The sidebar toggle sits at the start of the content header bar, as in libadwaita's split views
  (Files, Text Editor). It folds the sidebar to a 72px rail and back at once; the rail takes over
  when the fold ends. `Ctrl+Shift+B` and F9 (GNOME's sidebar key) do the same.
- The title is centred, bold and 11pt with no app icon, as in a GNOME header bar; search sits at
  the bar's start, and a ☰ main menu at the header's end holds Command Palette, Preferences,
  What's New and Keyboard Shortcuts. The footer keeps Add machine; the narrow rail shows search at
  the top and ☰ at the bottom.
- The rail: each space shows its
  coloured letter badge with that space's agents under it, joined by a line in the space's colour.
  - The selected space has a grey ring around its badge.
  - The active agent is marked by a thicker stretch of the line, which jumps to the new agent when
    focus moves.
  - "Needs you" shows the amber "!" badge on its icon's corner; working agents show a spinner
    there.
  - Resting the pointer on a badge or icon shows a card: name, folder, shortcut (Alt+1–9), agents
    and status.

**Side panels (Files, Changes):** built the way GNOME Text Editor and Image Viewer build theirs.
- Toggled by icon-only buttons at the end of the tab bar (a folder for Files, a pencil for
  Changes), opening and closing at once. Double-clicking the resize handle does nothing (Herdr
  gives a mod no event for it); `Ctrl+Shift+0` snaps the open panel to its 512px minimum. Bound
  only for the Adwaita layout, so programs in the terminals no longer receive Ctrl+Shift+0.
- They run the window's full height, as GNOME's full-height panes do: the tab bar's icons end at the
  panel's edge. Level with the tab bar, each panel has its own header bar (it drags the window): the
  title centred, its buttons, and while it's open the window's close button at the corner (back in
  the tab bar when it closes).
- libadwaita's secondary sidebar grey with its dark shade line toward the terminals.
- **Files** lists the folder like GNOME Files' sidebar (36px rows, expander arrows), titled by the
  folder's name (or the shown file's, with a Back button). Its ⋮ view menu in the header
  sorts by **Name**, **Modified** or **Created** (newest first, dates as GNOME Files writes them)
  and has **Show Hidden Files**, off by default as in GNOME. Both are remembered.
  **Click** a file to open it in its default app, as GNOME Files does; **Alt+click** previews it in
  the panel instead (files on another machine always preview). `~/.config/herdr-app/open-with.json`
  can name another app per file type, on Linux by desktop file id (`{"md": "io.typora.Typora"}`,
  started with `gtk-launch`), on macOS by bundle id.
  **Drag** a file or folder out of the list onto a terminal (Herdr types its path) or onto a
  herdr-chat chat (an @ reference in the message).
- **Changes** shows the changed files as a boxed list (name, folder, +/− counts), the diff in a card,
  and a commit entry row with a Commit pill button; with nothing to show, a GNOME status page.

**Chat (with [herdr-chat](https://github.com/CR0CKER/herdr-chat) installed):** the + menu offers
"Chat with Claude", chat tabs show Claude's icon, and a toggle in the tab bar switches a Claude Code
tab between the chat and the terminal app (also `adwaita-tabs.chat`). Chats show in the Agents list
and on the rail like agents. Dragging a chat tab onto another space moves it there. Closing a
chat's tab stops its Claude Code (the session is saved) and a notification says so; chats in other
windows or on other machines are left running. Moving chats and dropping files on them need
herdr-chat from 2026-12-01 on.

**Your own buttons:** list other mods in `~/.config/herdr-app/tab-buttons.json` and each gets a
flat icon button at the tab bar's end. The file is yours, so reinstalling the layout keeps it.

```json
[
  { "mod": "my-mod", "label": "Do it", "icon": "mods/my-mod/icon.svg", "tooltip": "Do it now" },
  { "mod": "my-panel", "label": "Notes", "icon": "mods/my-panel/icon.svg", "panel": true }
]
```

A click opens that mod as an invisible 1×1 window with the focused terminal's `terminal`, `pane`,
`tab`, `space` and `cwd` in its props; the mod does its work and closes itself. An entry with
`"panel": true` is a side panel instead, next to Files and Changes: its button opens the panel
on that mod, with a header bar titled by its `label`.

**Dragging:**
- Drag a tab along the tab bar to reorder it: it dims, a picture of it follows the pointer and an
  accent line marks the gap where it lands.
- Drag a tab out of the bar, an Agents row or a rail icon onto another space to move that agent
  there, still running and with its tab's name (split tabs come back side by side). The target
  space is outlined in the accent colour, and a "New space" row appears at the end of the list.

**Content:**
- A tab's only terminal fills the content area, like Ptyxis, with no card around it. Split panes get
  12px corners and a softer accent focus ring.
- No lines under pane headers or above the status bar; the status bar is in the terminal's colour
  and drops Herdr's "Ctrl+Shift+P commands" hint (☰ › Command Palette shows the shortcut).
- **Ctrl+/** hides the status bar (or **Show or Hide Status Bar** in the command palette): it hides
  at once and shows again at once. The sidebar stays as it is, and
  Herdr remembers the choice across restarts. Bound only for the Adwaita layout, so programs in the
  terminals no longer receive Ctrl+/ (shells' undo; Ctrl+_ still does it).

**Notifications** go to GNOME's notification system (`mods/adwaita-notify`, via `notify-send`)
instead of Herdr's in-window pop-ups (where `notify-send` is missing, they stay in the window): an agent that finishes or needs you shows up as a GNOME banner
and in the notification list, under Herdr's name and icon. Clicking one does what clicking Herdr's
own would (go to that agent). Errors stay on screen until dismissed, as GNOME does for critical
notifications.

**The tab bar's + menu** (new terminal, start an agent, new space or worktree) is a libadwaita
popover like ☰: 32px rows, 11pt text, 16px icons.

**Dialogs:** Preferences (Herdr's Settings), Add a machine, the Go to… picker and Keyboard
Shortcuts have libadwaita's round close button in place of Herdr's "Esc" label (Esc still closes
them), bold titles and 11pt text. They're the theme's copies, opened by its buttons, the ☰ menu and
the shortcuts (Ctrl+,, Ctrl+Shift+K, Ctrl+?).

## Known limits

- **Dialogs Herdr opens itself** keep their "Esc" label: confirmations (close a space) and name
  prompts (rename), the command palette (Ctrl+Shift+P), and Add a machine when opened from Settings
  or the welcome screen, and Settings when opened from the command palette. A layout can't redirect
  them to a copy.
- **Menus and dialogs** keep Herdr's frame. They take the Adwaita popover colour and text colours,
  but their corner radius and frame are drawn by Herdr itself.
- **Window corners** are square without the extension (see [Requirements](#requirements)): the
  sidebar and header paint over a layout radius, and Herdr has no option for a transparent window.
- **Git icons** (branch, compare) and a few others stay Herdr's: Adwaita has no counterpart.
- **Window controls on the left** (a button layout like `close:`) aren't drawn; only the right-hand
  side of the button layout is used. A changed button layout applies when the window restarts.
- **Notifications:** a notification's Copy button (shown when a remote machine needs a login)
  has no GNOME equivalent; the command is in the notification's text instead.
- **Interface text** is 11pt in the parts this theme copies (sidebar, tabs, status bar, ☰ menu and
  the four dialogs). Herdr's other menus and dialogs and the Files and Changes panels keep 13px.

## Tests

The mods' logic has tests (`tests/mods.test.mjs`, Node 20 or later), the theme generator has tests
(`tests/palette_test.py`, Python 3), and the scripts are linted. CI runs all four on every push and
pull request:

```bash
node --test tests/mods.test.mjs
python3 tests/palette_test.py
uvx ruff check scripts
shellcheck scripts/*.sh
```

## Updating

The layout and mods are copies of Herdr's, and Herdr never updates copies. After a Herdr update:

```bash
scripts/sync.sh           # what changed in Herdr's originals since our copies were made
scripts/sync.sh --save    # keep the new originals in upstream/<version>/ for the next time
```

Merge what's useful into the copies, bump each copy's `cloned_from.version`, then
`scripts/install.sh`. Details in [docs/development.md](docs/development.md).

## License

Apache 2.0 (the layout and mods are modified copies of Herdr's, which are Apache 2.0). Adwaita icons:
LGPL-3.0-only or CC-BY-SA-3.0. See [NOTICE](NOTICE).

GNOME is a trademark of the GNOME Foundation. This theme is designed for use with GNOME but is not
affiliated with or endorsed by the GNOME Foundation or the GNOME Project.
