# Adwaita for Herdr

Herdr as a native GNOME 49 app: Intility Bifrost's colours in light and dark with four accents
(teal first), GNOME Ptyxis' ANSI terminal colours, Adwaita Sans and Mono at GNOME's 11pt, flat 47px
header bars, GNOME's round window controls, a GNOME Files-style sidebar with a ☰ main menu, round
close buttons in dialogs, and notifications through GNOME's notification system.

![Adwaita for Herdr](preview.png)

## What you see

- **Window:** follows the system's light or dark style. Square corners; the GNOME Shell extension
  Rounded Window Corners Reborn rounds them (15px).
- **Sidebar (left, 268px, `#1a2b3c` dark / `#f3f3f6` light):**
  - Header bar, 47px: search button at the start; **"Herdr" centred, bold, 14.67px**; ☰ at the end. Buttons are 34px flat squares with 9px corners, Adwaita symbolic icons at 16px.
  - "Spaces" heading (dim, 12.98px) with a +; space rows 36px tall, 9px corners, a coloured
    18px letter tile, the name at 14.67px; the selected row filled with the text colour at 10%.
  - A 1px line (text colour at 15%, 8px from the sides, 6px above and below), then "Agents" with
    its rows, 36px.
  - Footer, 48px: "+ Add machine". No lines anywhere else.
  - Rail, 72px (the toggle, or dragging the sidebar's edge below 160px): search, a +, then per
    space a 44px letter badge (11px corners) in a 60px cell, the selected one ringed 2px grey
    (`idle`) with a 3px gap, a 14px status dot on its corner (blocked pulsing, done green); under
    it the space's agents as 28px program icons in 40px cells, a column as wide as the badge whose
    left edge is a 2px line in the space's colour; the active agent a 4px bar on that line that
    slides (220ms) when focus moves; each icon's status on its corner (spinner, pulsing "!",
    ring, dot). 10px above each badge, 14px below its agents. The Agents block is hidden on the
    rail. ☰ in the footer.
  - Hover cards on the rail (600ms delay, right of the icon, 250px, 12px corners): name, folder,
    Alt+1–9 shortcut, the space's agents with their status.
- **The sidebar meets the content** with the theme's sidebar shade (`#0f1e2f` dark / `#e0e1e5`
  light), not a light line.
- **Content header, 47px, flat in the terminal's own colour, no line below:** the sidebar toggle
  first (libadwaita puts it at the content header's start; macOS keeps it in the sidebar), then tabs as AdwTabBar
  tabs (34px, 9px corners, title 14.67px, 16px program icon, GTK close icon on the selected tab; the
  selected tab filled at 10%), a 34px tab-new button, then the window controls from GNOME's
  `button-layout` (right side only): 24px circles at 10% with GTK's `window-*-symbolic` icons; with
  GNOME's default only close.
- **Content:** a tab's only terminal fills the area with no frame; split panes get 12px corners, a
  1px border and an accent focus ring, and their pane headers no line.
- **Status bar** in the terminal colour, no line, no "Ctrl+Shift+P commands" hint.
- **Colours (dark):** canvas/surface `#071627`, chrome `#1a2b3c`, popover `#243242`, hover
  `#293949`, selected `#303f4f`, border `#283848`, text `#f3f3f6`, muted `#8a98a8`, accent
  `#0df2d7`. Light: chrome `#f3f3f6`, surface `#ffffff`, text `#071627`, accent `#007375`.
  Terminals: Ptyxis "GNOME" ANSI palette, black following the surfaces; background and text from
  Bifrost (dark `#071627`, light `#ffffff`).

## How it behaves

- **Agent status:** as Herdr's: working shows a spinner in Bifrost's chill purple (`#ad8aff` dark),
  blocked warning amber (`#ffdb70` dark), done green (`#00f597` dark), idle grey, in the agents
  list and the tab.
- **☰ main menu:** a 300px popover, rows 30px with 6px corners, no icons: Command Palette |
  Preferences, What's New, Keyboard Shortcuts, each with its shortcut dimmed on the right. A dot on
  ☰ (and Preferences) when an update is ready.
- **Sidebar toggle** (start of the content header): slides the sidebar to the 72px rail over 250ms
  (ease-out cubic). The open content keeps its width and moves out with the edge (clipped, no
  re-layout); within 12px of the rail it gives way to the rail, which fades in (180ms, from 35%).
  Unfolding slides the open content in the same way. Again, back to its remembered width (`sidebar.width`, default 268). A toggle mid-slide reverses it.
  Ctrl+Shift+B and F9 do the same (`adwaita-tabs.sidebar`, received with `nextCommand()`).
- **Dialogs** Preferences (titled so, Herdr's Settings), Go to…, Keyboard Shortcuts (Herdr's
  Keybinds) and Add a machine have a 24px round close button at the top right instead of an "Esc"
  label, bold titles; Esc still closes them.
- **Notifications** become GNOME notifications under Herdr's name and icon; clicking one runs its
  action (go to the agent) and GNOME raises the window. Errors are critical (stay until dismissed).
  Without `notify-send` they stay in-window toasts.
- **Keys (this layout only):** Ctrl+Q quits the window (agents keep running), Ctrl+, Preferences,
  Ctrl+Shift+K Go to…, Ctrl+? Keyboard Shortcuts, Ctrl+Shift+B and F9 the sidebar slide, Ctrl+/ the
  status bar.
- **Status bar toggle:** `adwaita-tabs.statusbar` (Ctrl+/, and a palette entry in
  `adwaita-tabs/mod.json`; the command lives in adwaita-tabs because Herdr delivers mod commands to
  shown copies only). The `status` block resizes 28 → 1px over 250ms (15 steps, ease-out cubic),
  then hides and is reset to 28px; showing runs the other way. Shared `status.slide`
  {id, show, until}: adwaita-status fades its text with it (native opacity transition, 250ms) inside
  a clipping frame, so the text rides down rather than squashing. A press mid-slide reverses from
  where it is.

- **Side panels (Files, Changes)**, modelled on GNOME Text Editor 49's Document Properties and
  Loupe 49's Image Properties (an end `AdwOverlaySplitView` below the header and tab bars, no
  header of its own, an `AdwPreferencesPage` inside):
  - Toggles: icon-only 34px flat toggle buttons at the tab bar's end (`folder-symbolic`,
    `document-edit-symbolic`), tooltips "Files" / "Changes", filled 10% when on. They slide the
    `panel` column from 1px to its width (shared `panel.width`) over 250ms in 15 `layout.resize`
    steps, and back before `layout.hide`; switching panels while open is instant.
  - Shell: the `panel` column is the root row's last child, so it runs the window's full height
    beside `work` (tab bar, terminals, status bar). On top, level with the tab bar, a 47px stack
    `panel-head` (switched with `panel-body`: `files-head`, `changes-head`, each `window_drag`)
    holds each panel's header bar, drawn by the panel's own mod with `props.header`: the title
    bold and centred, the panel's buttons, and room at the end for the window controls. Those
    never move: adwaita-tabs draws them in a `Popup` anchored past the window's top-right corner
    (Herdr keeps popups a few px inside the window, the same in every state), open, closed or
    mid-slide, and keeps their room in the tab bar until the panel is wide enough to take them. It
    shares GNOME's button layout as `adwaita.controls`. During a slide each header rides the edge
    at its open width; its title and ⋮ are hidden until the slide ends, then fade in (180ms). Background `#1a2b3c` dark / `#f3f3f6` light (Bifrost's sidebar colour,
    as the left sidebar: the panel is a top-level sidebar at the window's end, a sibling of the left
    one, not nested in the content, which would take the secondary colour; the layout sets `chrome`),
    a 1px shade toward the content (`#0f1e2f` / `#e0e1e5`, `sidebar_border`), no corners. Content 6px below the header (Files) or 18px (Changes' first group).
  - Group headings: bold 14.67px, 34px tall, an optional header-suffix button at the end.
  - **Files:** header title = the folder's name (the shown file's, with a Back button at the
    start, while one is open); at its end a ⋮ (`view-more-symbolic`) button opening a
    240px menu popover (12px corners): "Sort By" (dim bold 12.41px), Name / Modified / Created with
    radio indicators, a separator, "Show Hidden Files" with a check box (off by default); rows 32px,
    9px corners, hover 10%. The tree as `.navigation-sidebar` rows: 36px, 9px corners, 6px from the
    sides, 2px apart, hover 7%, the shown file's row 10%; a 16px expander (`pan-end`/`pan-down`,
    55%) for folders, 16px icons at 70%, indented 16px per level; dates dim on the right when sorted
    by date ("19:01", "Yesterday", "25 Nov", "25 Nov 2025"). A file opens as its preview in a card
    (12px corners, the terminals' background). The sort and Show Hidden Files are shared state
    (`files.sort`, `files.showHidden`) so the header copy and the list copy agree; `files.root`
    and `files.file` carry the title and the shown file.
  - **Changes:** header title "Changes"; "Changed Files" heading with the +/− totals; a boxed list (card: white light, white
    8% dark, 12px corners, 1px separators at 12%) of 50px action rows: bold coloured status letter,
    name with its folder dimmed below, +/− counts; hover 4%, pressed 8%, the open one 10%; up to five
    rows tall, then it scrolls. The diff under a heading (the file's name) in a card on the
    terminals' background. "Commit": an entry row (50px, an accent ring while typing) and a 34px
    suggested-action pill button, right-aligned, 50% opacity while disabled. With no changes, no
    repository or no folder: a compact status page (64px dimmed icon, 20px bold title, dim text).
- **Dragging:** a press moved 10px starts a drag. Within the tab bar it reorders: the tab dims to
  40%, a 34px popover pill (icon, name) follows the pointer and a 2px accent line marks the gap
  (before or after the tab under the pointer, by its half); release runs `tab.move`. Out of the
  bar, or from an Agents row or a rail icon, it's an agent drag: spaces of the same machine
  outline in the accent colour (rail: the badge's ring), a dashed "New space" row ends the list,
  and the pill reads "→ Space". The drop moves the tab with `terminal.park` / `terminal.keep`
  (running), renames it back and focuses it; a drop within 250ms of the drag's start is ignored.

- **With herdr-chat installed** (a separate mod: Claude Code as a chat): "Chat with Claude" in the
  + menu (Claude's 16px icon); chat tabs show Claude's icon and a spinner or status dot; a 34px
  toggle (`chat-message-new-symbolic`, filled 10% on a chat tab) at the tab bar's end, shown on
  chat tabs and Claude Code tabs, switches between the chat and the terminal app
  (`adwaita-tabs.chat`); chats are listed in the Agents list and the rail like agents, from the
  chats' status files, and a click opens the chat's tab. `adwaita-tabs` reads the status files
  once a second with one `sh` (no process per chat) and stops a chat's bridge (`hc kill`, with a
  notification) only when the chat's space is one this window shows and its tab has been gone for
  three checks. A chat tab dropped on a space is moved by herdr-chat (an invisible overlay with
  props `{move, to}`); a Files row drags as its path (`drag_paths`) and is also shared as
  `herdr-chat.panel-drag` for a chat to take as an @ reference.
- **tab-buttons.json** (the user's, in Herdr's config folder; watched): each `{mod, label, icon,
  tooltip}` is a 34px flat button at the tab bar's end that opens `mod` as a 1×1 frameless window
  with the focused terminal in its props. With `"panel": true`, `adwaita-tabs` adds `panel-<mod>`
  to `panel-body` and `panel-<mod>-head` (itself, `props.panelHead.title`) to `panel-head` with
  `layout.set` from the live tree, and its button slides the panel open on it.

## Built from

- `layouts/Adwaita.json`: a copy of Herdr 0.1.18's `main` with root `theme`
  `{light: "Adwaita-Bifrost-Teal-Light", dark: "Adwaita-Bifrost-Teal-Dark"}`, `ui_font` "Adwaita Sans", `font` "Adwaita Mono",
  `toast` "adwaita-notify", `preview` `layouts/Adwaita.svg`, `divider` colour `sidebar_border`;
  brand and tabs blocks 47px, sidebar-footer 48px, `work-body` padding 0, pane frame
  `{gap 6, radius 12, lone false, border 1 "border", focus 1 "accent"}`; mods renamed to the
  copies below.
- `themes/Adwaita-Bifrost-{Teal,Purple,Pink,Yellow}-{Light,Dark}.json`: `ansi` from Ptyxis (black
  follows the Bifrost surfaces); `background`, `foreground`, `selection`, `cursor` and `colors`
  from Bifrost (translucent values flattened), plus our `sidebar_border`. The accent changes only
  `accent`, `accent_foreground`, `solid`, `solid_foreground` and `selection`.
- Copies of shipped mods: `adwaita-tabs` (tabs), `adwaita-chrome` (workspace-chrome),
  `adwaita-spaces` (spaces), `adwaita-agents` (agents), `adwaita-pane` (pane), `adwaita-status`
  (workspace-status), `adwaita-picker` (picker), `adwaita-help` (help), `adwaita-machine-add`
  (machine-add), `adwaita-new-menu` (new-menu, the tab bar's +), and `adwaita-settings` (Herdr's `frame/settings`, given a `mod.json` overlay of
  880×620). Every text size ×14.67/13; titles `font_bold`.
- Our own mods: `adwaita-mainmenu` (the ☰ popover), `adwaita-notify` (the layout's `toast`).
- `mods/adwaita-chrome/fonts/AdwaitaSans-{SemiBold,Bold}.ttf`: static instances of the variable
  Adwaita Sans (SIL OFL), and Adwaita symbolic icons under Herdr's icon file names.
- `keys.json`: a `layout:Adwaita` section (`ctrl-q` `app.quit`, `ctrl-,`
  `mod.open:adwaita-settings`, `ctrl-shift-k` `mod.open:adwaita-picker`, `ctrl-?`/`ctrl-shift-/`/
  `ctrl-shift-?` `mod.open:adwaita-help`).
- Programs run: `adwaita-tabs` runs `gsettings get org.gnome.desktop.wm.preferences button-layout`
  once at start; `adwaita-notify` runs `sh -c 'command -v notify-send'` once, then `notify-send`
  (detached with `setsid` when the notification has an action, which then runs `herdr-app do`).
  Nothing reaches the network. Outside the mods' own folders it reads only `tab-buttons.json` in
  Herdr's config folder and, with herdr-chat installed, `~/.local/state/herdr-chat/*/{meta,status}.json`.
- Herdr functions: `theme`, `layout`, `window`, `spaces`, `agents`, `panes`, `keys`, `updates`,
  `settings`, `shared`/`setShared`, `run`, `openOverlay`/`closeOverlay`, `exec`, `notify` (via
  `toast`), `props`, `checking`, `appHome`, `focused`, `readTextFile`, `watchFolder`; commands `layout.set`, `layout.resize`, `mod.open`, `app.palette`,
  `app.whats_new`, `app.quit`, `window.close|minimize|maximize`, plus everything the copied mods
  already ran.

## Watch out

- **Scrollbars:** `overflow_y_scrollbar` paints a flat, square-ended bar that can't be styled. The
  Spaces and Agents lists and the Files tree scroll bare (`overflow_y_scroll` + `ScrollHandle`) and
  draw libadwaita's overlay indicator from `offset()` / `content_size()` / `viewport_size()`: 3px,
  rounded, 3px in, text colour at 20%, shown on `on_scroll_wheel`, faded out 1s later. Keep its
  opacity `transition` on in every frame; added only in the hiding frame it didn't animate. The
  open Spaces list has no bottom padding: 14px of it made a list that fits scroll.

- **Copy, don't symlink:** Herdr's file watcher doesn't follow symlinks.
- **Variable fonts render Regular only:** without the static Bold/SemiBold files bold text isn't
  bold.
- **Popups need a click:** `mod.open` of the ☰ popup from the command line shows nothing; test it
  by clicking. Dialogs open fine with `mod.open`.
- **Herdr opens its originals itself:** confirmations, rename prompts, the command palette, and
  Settings or Add a machine opened from the palette, the welcome screen or a notification keep
  Herdr's look and "Esc". Only the theme's own buttons and keys open the copies.
- **The sidebar slide** steps `layout.resize` every 16ms; the terminals reflow as it moves. A
  toggle mid-slide takes over, and a mid-slide width is never saved as `sidebar.width`.
- **Copies drift:** they're Herdr 0.1.18's; after an update compare them with Herdr's originals
  (the repo's `scripts/sync.sh` does) before trusting them on a new version.
- Assumes GNOME (gsettings, Adwaita fonts and icons, notify-send); on macOS and Windows the colours
  and layout work, the window controls fall back to close only, and notifications stay in-window.
- An edited `keys.json` no longer receives Herdr's new default shortcuts.

## Done when

- `herdr-app check` passes for every `mods/adwaita-*` folder, and `herdr-app status` shows no errors.
- In dark mode a screenshot samples the sidebar at `#1a2b3c`, the terminal at `#071627`, the
  selected space row at `#303f4f`; light mode switches with the system.
- Only a round close button shows at the top right with GNOME's default button layout.
- The sidebar title "Herdr" is centred on the sidebar; ☰ opens the four-item menu with shortcuts
  fully visible.
- The sidebar toggle slides to the 72px rail (space badges with their agents under them) and back to its width.
- `herdr-app do mod.open '{"name":"adwaita-settings"}'` shows "Preferences" with a round close
  button; the same for adwaita-picker, adwaita-help ("Keyboard Shortcuts") and adwaita-machine-add.
- A `notify()` with an action shows a GNOME notification; clicking it runs the action.
- Ctrl+Q quits the window while the layout is shown.
