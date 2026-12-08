import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle, Popup } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, setShared, layout, settings, exec, checking, nextCommand, props, readTextFile, appHome, home, hc, notify, focused, watchFolder } from "herdr";

// herdr-chat's chats, one line per chat whose bridge runs: "<meta.json>\t<status.json>". Pure sh
// (read, parameter expansion, the kill builtin): no process per chat, so ended chats, which pile
// up in the folder, cost next to nothing each second. Both files are one JSON line.
const CHATS_SCRIPT = 'k=\'"pid": \'; for d in "$1"/*/; do [ -f "$d/meta.json" ] && [ -f "$d/status.json" ] || continue; ' +
  'IFS= read -r st < "$d/status.json" || [ -n "$st" ] || continue; ' +
  'pid=${st#*"$k"}; [ "$pid" = "$st" ] && continue; pid=${pid%%[!0-9]*}; ' +
  '[ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || continue; ' +
  'IFS= read -r m < "$d/meta.json" || [ -n "$m" ] || continue; ' +
  'printf \'%s\\t%s\\n\' "$m" "$st"; done';

// The chats CHATS_SCRIPT printed, as { meta, status }; lines that don't parse are left out.
export function parseChats(stdout) {
  const out = [];
  for (const line of String(stdout ?? "").split("\n")) {
    const [metaText, statusText] = line.split("\t");
    try { out.push({ meta: JSON.parse(metaText), status: JSON.parse(statusText) }); } catch { /* not a chat */ }
  }
  return out;
}

// The chats whose finished turn was seen, as saved by pollChats; anything unreadable is none.
const SEEN_KEY = "chatSeen";
function readSeen() {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

// Whether a chat's tab is "here", "gone" or "unknown" in `list` (spaces()). Gone only when its
// space is one this window has and no space here holds the tab: a chat in a space this window
// doesn't show (another window, another machine) is unknown, and its bridge is left alone.
export function chatTab(meta, list) {
  if ((list ?? []).some(sp => (sp.tabs ?? []).some(tb => tb.id === meta?.tab))) return "here";
  return meta?.space && (list ?? []).some(sp => sp.id === meta.space) ? "gone" : "unknown";
}

// GNOME's button layout ("appmenu:close"): the window controls after the colon, in order.
const CONTROLS = new Set(["minimize", "maximize", "close"]);
function endControls(gsetting) {
  const end = gsetting.trim().replace(/^'|'$/g, "").split(":")[1] ?? "";
  return end.split(",").map(s => s.trim()).filter(s => CONTROLS.has(s));
}
// libadwaita: flat buttons hover at 7% of the text colour, press at 16%; window controls
// are circles filled at 10%, 15% on hover, 30% pressed.
const alpha = (hex, a) => hex + Math.round(a * 255).toString(16).padStart(2, "0");

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The side panel (Files, Changes) slides open and shut like the sidebar (250 ms, ease-out cubic,
// one resize per frame): from a sliver to the width it had (shared "panel.width"), and back, then
// hidden. Shared "panel.slide" {id, open, show, until} lets adwaita-files keep its open layout
// meanwhile, and a click mid-slide counts from that slide's width. The layout's panel `min` is 1:
// Herdr's 280 silently clamps layout.resize, so a close stopped at 280 and then vanished.
const PANEL_MIN = 1, PANEL_STEPS = 15; // a sliver this thin, so hiding it at the end shows no jump
// The panel's body and its header (in the window's top bar) are two stacks: switch both.
function selectPanel(child) {
  run("layout.select", { stack: "panel-body", child });
  if (find(layout(), "panel-head")) run("layout.select", { stack: "panel-head", child: `${child}-head` });
}
// The shown tab as a chat or as Claude Code's terminal app, switched by herdr-chat (if installed:
// github.com/CR0CKER/herdr-chat), which opens as an invisible overlay to do it. The chat button
// and the adwaita-tabs.chat command.
function chatSwitch() {
  const tab = spaces().find(s => s.active)?.tabs?.find(t => t.active)?.id;
  // 2x2px, no frame: Herdr reads a size up to 1 as a share of the window (a "1x1" overlay was
  // window-sized, and its frame drew a grey line across the window during the switch).
  if (tab) openOverlay({ mod: "herdr-chat", kind: "popup", width: 2, height: 2, frame: "none", props: { switch: tab } });
}

// The Files / Changes button (and the adwaita-tabs.files / .changes commands): open that panel,
// switch to it if the other one is open, or close it; a click while it closes reopens it.
function togglePanel(id, cx) {
  const panel = find(layout(), "panel"), body = find(layout(), "panel-body");
  const on = panel && !panel.hidden && body?.active === id;
  const slide = shared("panel.slide");
  const closing = slide && !slide.show && Date.now() < slide.until;
  if (on && !closing) slidePanel(false, null, cx);
  else if (panel && !panel.hidden && !closing) selectPanel(id);
  else slidePanel(true, id, cx);
}
function slidePanel(show, child, cx) {
  const node = find(layout(), "panel");
  if (!node) return;
  const slide = shared("panel.slide");
  const mid = slide && typeof slide.until === "number" && Date.now() < slide.until;
  const px = node.size?.px ?? 368;
  const open = mid ? slide.open : (node.hidden ? (shared("panel.width") ?? px) : px);
  if (!mid && !node.hidden) setShared("panel.width", px);
  if (child) selectPanel(child);
  const from = node.hidden ? PANEL_MIN : px, to = show ? open : PANEL_MIN;
  const id = `${Date.now()}-${Math.random()}`;
  setShared("panel.slide", { id, open, show, until: Date.now() + SLIDE_MS + 60 });
  if (node.hidden) { run("layout.resize", { id: "panel", px: from }); run("layout.show", { id: "panel" }); }
  for (let i = 1; i <= PANEL_STEPS; i++) {
    const p = i / PANEL_STEPS, eased = 1 - Math.pow(1 - p, 3);
    const step = Math.round(from + (to - from) * eased);
    cx.timer.after(Math.round(SLIDE_MS * p), () => {
      if (shared("panel.slide")?.id !== id) return; // a newer click took over
      run("layout.resize", { id: "panel", px: step });
      if (i < PANEL_STEPS) return;
      if (!show) { run("layout.hide", { id: "panel" }); run("layout.resize", { id: "panel", px: open }); }
      setShared("panel.slide", null);
    });
  }
}

// Show or hide the status bar ("Show or Hide Status Bar" in the palette, keys.json's
// adwaita-tabs.statusbar), as in Finder and codraft: the status row closes over SLIDE_MS with the
// sidebar's easing, the content following it down to the window's edge, then the block is hidden
// (Herdr remembers that across restarts); showing runs the other way. The sidebar is a column of
// its own, so it doesn't move. The command lives here, not in adwaita-status: Herdr only delivers a
// mod command to a copy that's shown, and the hidden status bar isn't. Shared "status.slide"
// {id, show, until} stays after the slide (adwaita-status fades its text by `show`) and lets a
// press mid-slide turn it around from where it is.
const STATUS_PX = 28, STATUS_MIN = 1; // the layout's height; a sliver, so the final hide shows no jump
export function statusTarget(node, slide, now = Date.now()) {
  const mid = Boolean(slide) && typeof slide.until === "number" && now < slide.until;
  const showing = mid ? slide.show : !node.hidden;
  return { show: !showing, from: node.hidden ? STATUS_MIN : (node.size?.px ?? STATUS_PX) };
}
function toggleStatusBar(cx) {
  const node = find(layout(), "status");
  if (!node) return;
  const { show, from } = statusTarget(node, shared("status.slide"));
  const to = show ? STATUS_PX : STATUS_MIN;
  const id = `${Date.now()}-${Math.random()}`;
  setShared("status.slide", { id, show, until: Date.now() + SLIDE_MS + 60 });
  if (node.hidden) { run("layout.resize", { id: "status", px: STATUS_MIN }); run("layout.show", { id: "status" }); }
  for (let i = 1; i <= PANEL_STEPS; i++) {
    const p = i / PANEL_STEPS, eased = 1 - Math.pow(1 - p, 3);
    const px = Math.round(from + (to - from) * eased);
    cx.timer.after(Math.round(SLIDE_MS * p), () => {
      if (shared("status.slide")?.id !== id) return; // a newer press took over
      run("layout.resize", { id: "status", px });
      if (i === PANEL_STEPS && !show) { run("layout.hide", { id: "status" }); run("layout.resize", { id: "status", px: STATUS_PX }); }
    });
  }
}

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

// Sidebar toggle: folds the sidebar to the rail and back.
// The width slides over 250 ms (ease-out cubic): Herdr can't animate a layout node, so it is
// stepped every frame and the terminals reflow as it moves. During the slide the sidebar's mods
// keep their open layout and move with the edge (their fade()); the rail replaces it when the
// fold ends. On the rail the spaces list shows each space's agents, so the agents block is hidden
// once a fold ends and shown as soon as an unfold starts.
// The slide in progress is shared ("sidebar.slide"), so a newer toggle from any mod stops it,
// and a toggle mid-slide counts from where that slide was heading: an in-between width is never
// saved as the sidebar's width. Same code in adwaita-tabs (button, keys) and adwaita-chrome.
const RAIL = 72, SLIDE_MS = 250, SETTLE_PX = 12;
const fullWidth = () => shared("sidebar.width") ?? 268;
// "sidebar.railHidAgents" records that the rail hid the block, so unfolding (or adwaita-spaces,
// after a drag of the sidebar's edge) only brings back a block it hid itself.
function agentsBlock(show) {
  const node = find(layout(), "agents");
  if (!node || Boolean(node.hidden) !== show) return;
  if (show && !shared("sidebar.railHidAgents")) return;
  run(show ? "layout.show" : "layout.hide", { id: "agents" });
  setShared("sidebar.railHidAgents", !show);
}
function slideSidebar(cx, from, to, done) {
  const id = `${Date.now()}-${Math.random()}`;
  const start = Date.now();
  setShared("sidebar.slide", { id, to, until: start + SLIDE_MS + 100 });
  if (!cx?.spawn) { run("layout.resize", { id: "sidebar", px: to }); done?.(); setShared("sidebar.slide", null); return; }
  let settled = false;
  cx.spawn(async (acx) => {
    for (;;) {
      if (shared("sidebar.slide")?.id !== id) return;  // a newer toggle took over
      const k = Math.min(1, (Date.now() - start) / SLIDE_MS);
      const px = Math.round(from + (to - from) * (1 - (1 - k) ** 3));
      run("layout.resize", { id: "sidebar", px });
      // The ease-out spends its last ~100 ms on the final few pixels: hand over to the rail (and
      // hide the agents block) as the edge settles, so the rail fades in while it moves and the
      // sidebar never sits empty. The record stays, marked settled, so a toggle now still
      // counts from this slide's target.
      if (!settled && (k >= 1 || Math.abs(to - px) <= SETTLE_PX)) {
        settled = true;
        done?.();
        const slide = shared("sidebar.slide");
        if (slide?.id === id) setShared("sidebar.slide", { ...slide, settled: true });
      }
      if (k >= 1) {
        if (shared("sidebar.slide")?.id === id) setShared("sidebar.slide", null);
        return;
      }
      await acx.sleep(16);
    }
  });
}
function toggleSidebar(_e, cx) {
  const node = find(layout(), "sidebar");
  // A sidebar hidden entirely (Herdr's layout.toggle) comes back as it was, open or the rail.
  if (node?.hidden) { run("layout.show", { id: "sidebar" }); return; }
  const slide = shared("sidebar.slide");
  const midSlide = slide && typeof slide.until === "number" && Date.now() < slide.until;
  const from = node?.size?.px ?? fullWidth();
  const folding = (midSlide ? slide.to : from) >= 160;
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", folding);
  if (folding) {
    if (!midSlide) setShared("sidebar.width", from);
    slideSidebar(cx, from, RAIL, () => agentsBlock(false));
  } else {
    agentsBlock(true);
    slideSidebar(cx, from, fullWidth());
  }
}

// Drag a tab out of the bar onto a space in the sidebar to move its agent there (adwaita-spaces
// does the move); within the bar the same drag reorders the tabs. See adwaita-spaces "agent.drag".
const DRAG_PX = 10, DRAG_CLEAR_MS = 300;

// The dragged agent's picture follows the pointer, whatever the drag started from (this tab bar,
// the Agents list, the rail). This bar draws it for the whole drag: a Popup is painted above the
// whole window, not clipped to this bar, so one picture crosses the sidebar without a handover (two
// mods taking turns flashed at their border). It sits just below and right of the pointer, so the
// pointer stays over the space it's dropped on; "→ Space" once one is targeted.
const GHOST_ICONS = { "icons/claude.svg": "mods/adwaita-spaces/icons/claude.svg" };
// `d`: what's dragged ({label, icon, tint}); `target`: where it would land, if anywhere.
function dragGhost(t, at, d, target) {
  if (!d || !at) return null;
  const pic = !d.icon ? null : GHOST_ICONS[d.icon] ? image(GHOST_ICONS[d.icon]).size(16) : d.tint ? svg(d.icon).size(16).text_color(t.muted) : image(d.icon).size(16);
  const pill = h_flex().h(34).px(10).gap(7).items_center().rounded(9).text_size(14.67)
    .bg(t.popover).border_1().border_color(target ? t.accent : t.border).shadow_lg().text_color(t.foreground).opacity(0.95)
    .when(Boolean(pic), (el) => el.child(pic))
    .child(div().max_w(170).truncate().child(d.label || "Agent"))
    .when(Boolean(target?.name), (el) => el.child(div().max_w(140).truncate().text_color(t.accent).child(`→ ${target.name}`)));
  // The Popup element itself is placed at the pointer (it would otherwise sit in the row layout).
  return Popup.new("agent-drag-ghost", div().size(1)).absolute().left(at.x + 14).top(at.y + 12).anchor("top_left").content(pill);
}
// Where to draw it: the pointer's spot against this bar while a drag is on (an agent drag, or
// `reordering` tabs within this bar), else null.
function ghostSpot(e, reordering) {
  return (shared("agent.drag") || reordering) && e.pressed_button === "left" ? e.local_position : null;
}

// Where a tab dropped before or after another lands (tab.move's 1-based index), or null when it
// stays put. `from`, `to`: 0-based places in the space.
function reorderIndex(from, to, after) {
  const place = after ? (from < to ? to : to + 1) : (from < to ? to - 1 : to);
  return place === from ? null : place + 1;
}

// Extra header-bar buttons from other mods, listed in the user's own `tab-buttons.json` in Herdr's
// config folder (not part of this layout, so reinstalling keeps it), as in the macOS theme:
//   [{ "mod": "my-mod", "label": "Do it", "icon": "mods/my-mod/icon.svg", "tooltip": "…" }]
// A click opens that mod as an invisible 1×1 window with props {terminal, pane, tab, space, cwd}
// of the focused terminal; the mod does its work and closes itself (`closeOverlay(props().overlay)`).
// An entry with "panel": true is a side panel instead, like Files and Changes: its mod gets a block
// `panel-<mod>` in the layout's panel-body stack, and a header `panel-<mod>-head` in panel-head
// (this mod with props.panelHead: the entry's label centred, as Files' header), both added with
// layout.set when missing, so they come back after a reinstall; its button slides the panel open on it.
const BUTTONS_FILE = "tab-buttons.json";
const panelId = (b) => `panel-${b.mod}`;

export function parseButtons(text) {
  try {
    const list = JSON.parse(text ?? "[]");
    return Array.isArray(list) ? list.filter(b => b && typeof b.mod === "string" && b.mod) : [];
  } catch { return []; }
}

// Adds missing panel blocks to `tree` (a copy of the live layout, so the person's sizes and hidden
// states are kept; layout.set alone would fall back to the file's); true if it added any.
export function addPanels(tree, entries) {
  const body = find(tree, "panel-body"), head = find(tree, "panel-head");
  if (!body || !Array.isArray(body.children)) return false;
  let added = false;
  for (const b of entries.filter((x) => x.panel)) {
    if (!body.children.some((c) => c.id === panelId(b))) {
      body.children.push({ id: panelId(b), type: "block", content: { mod: b.mod } });
      added = true;
    }
    if (Array.isArray(head?.children) && !head.children.some((c) => c.id === `${panelId(b)}-head`)) {
      head.children.push({ id: `${panelId(b)}-head`, type: "block", window_drag: true,
        content: { mod: "adwaita-tabs", props: { panelHead: { title: typeof b.label === "string" && b.label ? b.label : b.mod } } } });
      added = true;
    }
  }
  return added;
}
function ensurePanels(entries, tried) {
  const want = entries.filter((b) => b.panel && !tried.has(b.mod));
  if (!want.length) return;
  for (const b of want) tried.add(b.mod);
  const tree = JSON.parse(JSON.stringify(layout() ?? null));
  if (addPanels(tree, want)) run("layout.set", { layout: tree });
}

function runButton(b) {
  const f = focused() ?? {};
  openOverlay({ mod: b.mod, kind: "window", frame: "none", width: 1, height: 1, at: { x: 0, y: 0 },
    props: { terminal: f.terminal ?? null, pane: f.pane ?? null, tab: f.tab ?? null, space: f.space ?? null, cwd: f.cwd ?? null } });
}

// The side panels' style (Files, Changes), published as shared "panel.style" for panel mods from
// tab-buttons.json, which this layout can't restyle (2026-12-04, herdr-inbox): libadwaita's sidebar
// colour and its 1px shade toward the content, as the left sidebar (and adwaita-files' panel() and
// adwaita-changes), the text sizes (11pt, 10pt, 9pt), and the .navigation-sidebar rows. A mod that reads
// it draws itself to match; one that doesn't keeps its own look.
export function panelStyle(t) {
  const dark = parseInt(String(t.background ?? "#000000").slice(1, 3), 16) < 128;
  return {
    look: "adwaita",
    // The sidebar colour, as the left sidebar: the panels are top-level sidebars at the window's end
    // (libadwaita keeps the secondary colour for a sidebar nested in a content pane; 2026-12-05).
    bg: t.chrome ?? (dark ? "#1a2b3c" : "#f3f3f6"),
    line: t.sidebar_border ?? (dark ? "#0f1e2f" : "#e0e1e5"),
    text: 14.67, caption: 13.54, small: 12.41,
    row: { radius: 9, hover: 0.04, padX: 8 },
    // As the left sidebar: rows' text 16px in from the edge, its section headings ("Agents"), the
    // separator between its sections (GNOME Files': 1px of the text colour at 15%), its heading icons.
    list: { padX: 8, padTop: 6, padBottom: 24 },
    heading: { size: 12.98, weight: "medium" },
    separator: { color: `${String(t.foreground ?? "#ffffff").slice(0, 7)}26`, mx: 8, my: 6 },
    icon: 14,
  };
}

// A tab-buttons.json panel's header bar, in the window's top bar (panel-head), as Files' header:
// the title centred and bold, hidden while the panel slides; room for the window controls at the
// end while the panel is open (adwaita-tabs' main copy draws them).
function panelHeader(t, title) {
  const dark = parseInt(String(t.background ?? "#000000").slice(1, 3), 16) < 128;
  const line = t.sidebar_border ?? (dark ? "#0f1e2f" : "#e0e1e5");
  const slide = shared("panel.slide"), px = find(layout(), "panel")?.size?.px;
  const sliding = Boolean(slide) && Date.now() < slide.until && typeof px === "number" && px < slide.open;
  return h_flex().relative().size_full().min_w(0).items_center().border_l(1).border_color(line).text_color(t.foreground).text_size(14.67)
    .child(div().absolute().left(0).right(0).top(0).bottom(0).flex().items_center().justify_center().px(90)
      .child(div().max_w_full().truncate().font_bold().opacity(sliding ? 0 : 1).transition("opacity", { duration: 180, easing: "ease-out" }).child(title)));
}

export default class Tabs extends View {
  init(_props, cx) {
    if (props()?.panelHead) {
      // Redraw once a slide ends, so the title fades back in.
      cx.timer.every(250, (cx) => { if (shared("panel.slide") || this.wasSliding) { this.wasSliding = Boolean(shared("panel.slide")); cx.notify(); } });
      return;
    }
    // keys.json's layout:Adwaita sends "adwaita-tabs.sidebar" (Ctrl+Shift+B, F9): the same
    // toggle as the button, not Herdr's hide-entirely.
    // adwaita-tabs.files / .changes toggle those panels as their buttons do; .statusbar shows or
    // hides the status bar.
    if (!checking()) cx.spawn(async (acx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "sidebar") toggleSidebar(null, acx);
        else if (command === "files" || command === "changes") togglePanel(command, acx);
        else if (command === "chat") chatSwitch();
        else if (command === "statusbar") toggleStatusBar(acx);
      }
    });
    this.controls = ["close"];
    if (!checking()) {
      exec("gsettings", ["get", "org.gnome.desktop.wm.preferences", "button-layout"])
        // Shared too: the side panels draw the controls in their headers while open.
        .then(r => { if (r.code === 0) { this.controls = endControls(r.stdout); setShared("adwaita.controls", this.controls); cx.notify(); } })
        .catch(() => {});
    }
    this.pressed = null;
    this.scroll = ScrollHandle.new();
    readTextFile(`${appHome()}/mods/herdr-chat/mod.json`).then(t => {
      if (!t) return;
      this.chatInstalled = true; cx.notify();
      if (!checking()) { this.pollChats(cx); cx.timer.every(1000, cx => this.pollChats(cx)); }
    }).catch(() => {});
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    // Extra buttons and panels (see BUTTONS_FILE); reread when the file changes.
    this.extraButtons = [];
    if (!checking()) cx.spawn(async (cx) => {
      const file = `${appHome()}/${BUTTONS_FILE}`;
      for (;;) {
        this.extraButtons = parseButtons(await readTextFile(file).catch(() => null));
        ensurePanels(this.extraButtons, this.panelsTried ??= new Set());
        cx.notify();
        let batch;
        do batch = await watchFolder(appHome());
        while (batch.length && !batch.some(p => p === file || p === appHome() || p === `${appHome()}/`));
      }
    });
  }

  // herdr-chat's chats (github.com/CR0CKER/herdr-chat): their Claude Code runs without a pane, so
  // Herdr's agent status doesn't reach the tab, the Agents list or the rail. Their bridges write
  // status.json; this bar (always on screen) reads them once a second, keeps the live ones (bridge
  // process running, the chat not switched to the terminal), turns "done" into "idle" once the
  // chat's tab has been shown since (as Herdr does for agents), and shares the list as
  // "herdr-chat.chats" for adwaita-agents and adwaita-spaces.
  // Which chats' finished turns were seen is kept in localStorage ("chatSeen": session → the turn's
  // `at`), as Herdr keeps its own agents' in view.json: in memory alone, every reload of this mod
  // (a Herdr restart, a mod update) put each live chat whose last turn had finished back under Done.
  async pollChats(cx) {
    let r;
    try { r = await exec("sh", ["-c", CHATS_SCRIPT, "sh", `${home()}/.local/state/herdr-chat`]); } catch { return; }
    this.chatSeen ??= readSeen();
    this.chatGone ??= {};
    const shownTab = spaces().find(s => s.active)?.tabs?.find(tb => tb.active)?.id;
    const chats = [], live = new Set(), seenBefore = JSON.stringify(this.chatSeen);
    for (const { meta, status } of parseChats(r.stdout)) {
      if (meta?.session) live.add(meta.session);
      if (!meta?.tab || meta.mode === "terminal" || status?.state === "ended") continue;
      // Closing a chat's tab doesn't end its parked bridge: once the tab has been gone from its
      // space for three checks in a row, stop it (Claude Code saves the session; the chat's folder
      // keeps its history) and say so. A chat in a space this window doesn't show is left alone.
      const where = chatTab(meta, spaces());
      if (where === "unknown") continue;
      if (where === "gone") {
        this.chatGone[meta.session] = (this.chatGone[meta.session] ?? 0) + 1;
        if (this.chatGone[meta.session] === 3 && meta.bridge) {
          hc(["kill", meta.bridge]).catch(() => {});
          notify({ title: "Chat ended", body: `${status.title || "A chat"}: its tab was closed, so its Claude Code was stopped.`, level: "info" });
        }
        continue;
      }
      delete this.chatGone[meta.session];
      if (meta.tab === shownTab) this.chatSeen[meta.session] = status.at;
      let st = status.state === "error" ? "blocked" : status.state;
      if (st === "done" && (this.chatSeen[meta.session] ?? 0) >= status.at) st = "idle";
      // msg: what a waiting chat waits for ("Allow Bash?", a question), for the Agents list.
      chats.push({ session: meta.session, tab: meta.tab, space: meta.space, status: st, kind: status.kind, title: status.title,
        msg: st === "blocked" ? status.msg ?? null : null, at: status.at });
    }
    // Chats whose bridge has stopped drop out of the record after ten checks without them (one
    // missed read, as a status file is rewritten, mustn't put a chat back under Done), so the
    // record can't grow without end.
    this.chatMissing ??= {};
    for (const session of Object.keys(this.chatSeen)) {
      if (live.has(session)) { delete this.chatMissing[session]; continue; }
      this.chatMissing[session] = (this.chatMissing[session] ?? 0) + 1;
      if (this.chatMissing[session] >= 10) { delete this.chatSeen[session]; delete this.chatMissing[session]; }
    }
    if (JSON.stringify(this.chatSeen) !== seenBefore) {
      try { localStorage.setItem(SEEN_KEY, JSON.stringify(this.chatSeen)); } catch { /* kept in memory */ }
    }
    const text = JSON.stringify(chats);
    if (text !== this.chatsText) { this.chatsText = text; setShared("herdr-chat.chats", chats); cx.notify(); }
  }

  // Ends an agent drag shortly after release, so the drop target reads it first.
  dragClear(src, cx) {
    cx.timer.after(DRAG_CLEAR_MS, () => { if (shared("agent.drag")?.at === src.at) setShared("agent.drag", null); });
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { selectPanel(want); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    if (props()?.panelHead) return panelHeader(t, props().panelHead.title ?? "");
    // The panels' style for panel mods (panelStyle), shared again only when it changes (a theme switch).
    const style = panelStyle(t), styleKey = JSON.stringify(style);
    if (styleKey !== this.styleKey) { this.styleKey = styleKey; setShared("panel.style", style); }
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(34).flex_none().flex().items_center().justify_center().rounded(9).text_color(t.foreground)
      .hover(s => s.bg(alpha(t.foreground, 0.07))).active(s => s.bg(alpha(t.foreground, 0.16)))
      .on_mouse_down("left", stop).on_click(action).child(label);
    // A window control: a 24px circle with GTK's own icon, inside a 34px hit area.
    const control = (name) => {
      const icon = name === "maximize" && w?.maximized ? "window-restore" : `window-${name}`;
      return div().id(`window-${name}`).size(34).flex_none().flex().items_center().justify_center()
        .on_mouse_down("left", stop).on_click(() => run(`window.${name}`))
        .child(div().id(`window-${name}-circle`).size(24).rounded(12).flex().items_center().justify_center()
          .bg(alpha(t.foreground, 0.10)).text_color(t.foreground)
          .hover(s => s.bg(alpha(t.foreground, 0.15))).active(s => s.bg(alpha(t.foreground, 0.30)))
          .child(svg(`mods/adwaita-tabs/${icon}-symbolic.svg`).size(16)));
    };
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      // A herdr-chat tab (its pane is the chat mod; Claude Code runs without a pane) shows Claude's icon
      // (the fixed-size copy: Herdr's own says 1em and draws with seams when scaled).
      const chat = !lead?.program?.icon && panes().some(p => p.tab === c.id && p.mod === "herdr-chat");
      const program = chat ? { icon: "mods/adwaita-spaces/icons/claude.svg", tint: false } : lead?.program;
      const chatInfo = (shared("herdr-chat.chats") ?? []).find(ch => ch.tab === c.id);
      const chatState = chatInfo && ["working", "blocked", "done"].includes(chatInfo.status) && !["working", "blocked", "done"].includes(c.status) ? chatInfo.status : null;
      const name = label(c, lead);
      const over = this.overTab?.i === i && this.dragSrc?.reordering && this.dragSrc.tab !== c.id;
      // An AdwTabBar tab: flat, 9px radius; the selected one filled at 10% of the text colour.
      return h_flex().id(`tab-${c.id}`).relative().h(34).px(10).gap(7).rounded(9).items_center().flex_none().text_size(14.67)  // 11pt, the interface size, as AdwTabBar
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .bg(c.active ? alpha(t.foreground, 0.10) : alpha(t.foreground, 0)).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(alpha(t.foreground, c.active ? 0.13 : 0.07)))
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation(); this.pressed = i;
          this.dragSrc = { tab: c.id, x: e.position.x, y: e.position.y, started: false, label: name, program };
          if (e.click_count === 2) run("tab.rename", { id: c.id });
        })
        // Being moved: dimmed.
        .when((this.dragSrc?.started || this.dragSrc?.reordering) && this.dragSrc.tab === c.id, (el) => el.opacity(0.4))
        // Reordering: the tab under the pointer says which side the dragged one lands on (by half),
        // shown as an accent line in that gap.
        .on_mouse_move((e, cx) => {
          if (!this.dragSrc?.reordering) return;
          const after = e.local_position.x > e.bounds.width / 2;
          if (this.overTab?.i !== i || this.overTab.after !== after) { this.overTab = { i, after }; cx.notify(); }
        })
        .when(over, (el) => el.child(div().absolute().top(4).bottom(4).w(2).rounded(1).bg(t.accent)
          .when(this.overTab.after, (d) => d.right(-3)).when(!this.overTab.after, (d) => d.left(-3))))
        .on_mouse_up("left", () => {
          if (this.dragSrc?.started || this.dragSrc?.reordering) return; // drags end in on_window_mouse_up
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(16).text_color(t.muted) : image(program.icon).size(16)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        // A chat's status (herdr-chat.chats, from pollChats): Herdr's own tab status can't see it.
        .when(Boolean(chatState), el => el.child(chatState === "working"
          ? svg("mods/adwaita-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)
          : div().size(6).rounded(3).bg(t[chatState])))
        .when(c.status === "working", el => el.child(svg("mods/adwaita-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/adwaita-tabs/window-close-symbolic.svg").size(16))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // The side panel runs the window's full height, as GNOME's full-height panes do, so while it's
    // showing the window controls belong at its header's end, the window's corner. They must not
    // move while it slides: this bar draws them in a Popup (above the whole window, not clipped to
    // this bar) pinned to the window's corner, in every state. The panels' headers leave room.
    const sidePanel = find(root, "panel");
    const panelPx = sidePanel && !sidePanel.hidden ? (sidePanel.size?.px ?? 0) : 0;
    const showControls = Boolean(w?.buttons) && this.controls.length > 0;
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 6;  // libadwaita's header bar padding, as on the sidebar's header
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    // Panels from tab-buttons.json (those whose block is in the layout) count as panels too.
    const customPanels = (this.extraButtons ?? []).filter((b) => b.panel && (body?.children ?? []).some((c) => c.id === panelId(b)));
    this.syncPanel(space, panel, body, [...enabled, ...customPanels.map(panelId)]);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      // An icon-only flat toggle button at the header's end, as GNOME Text Editor's and Loupe's
      // properties toggles: 34px, 9px corners, filled at 10% of the text colour when on.
      return h_flex().id(`panel-${id}`).size(34).flex_none().items_center().justify_center().rounded(9)
        .tooltip(label).bg(alpha(t.foreground, on ? 0.10 : 0)).text_color(t.foreground)
        .hover(s => s.bg(alpha(t.foreground, on ? 0.13 : 0.07))).active(s => s.bg(alpha(t.foreground, 0.16))).on_mouse_down("left", stop)
        // The panel slides open and shut (slidePanel); switching between Files and Changes while
        // it's open stays instant.
        .on_click((_e, cx) => togglePanel(id, cx)).child(svg(icon).size(16));
    };
    // The content-side header bar is flat: the terminal's own colour, no line below.
    return h_flex().size_full().min_w(0).px(6).pl(lightsPadding).gap(3).items_center().bg(t.background)
      // macOS has its own toggle by the traffic lights (adwaita-chrome); on the rail, or with the
      // sidebar hidden, it shows here too.
      .when(w?.platform !== "macos" || !sidebar || sidebar.hidden || (sidebar.size?.px ?? Infinity) < 160, el => el.child(button("sidebar-toggle", svg("mods/adwaita-chrome/sidebar.svg").size(16), toggleSidebar)))
      .on_mouse_up("left", () => { this.pressed = null; })
      .relative() // the drag picture's spot is placed against the bar
      .when(Boolean(this.ghostAt && shared("agent.drag")), (el) => el.child(dragGhost(t, this.ghostAt, shared("agent.drag"), shared("agent.dropTarget"))))
      .when(Boolean(this.ghostAt && !shared("agent.drag") && this.dragSrc?.reordering), (el) => el.child(dragGhost(t, this.ghostAt,
        { label: this.dragSrc.label, icon: this.dragSrc.program?.icon ?? null, tint: Boolean(this.dragSrc.program?.tint) }, null)))
      // A tab pressed and dragged out of the bar becomes an agent drag ("agent.drag"); within the
      // bar, a press moved DRAG_PX reorders tabs (see reorderIndex).
      .on_window_mouse_move((e, cx) => {
        const at = ghostSpot(e, this.dragSrc?.reordering); // the drag's picture follows
        if (at || this.ghostAt) { this.ghostAt = at; cx.notify(); }
        const src = this.dragSrc;
        if (!src) return;
        if (e.pressed_button !== "left") { this.dragSrc = null; if (src.started) this.dragClear(src, cx); cx.notify(); return; }
        const y = e.local_position.y, out = y < 0 || y > e.bounds.height;
        if (!src.started && !out && !src.reordering && Math.hypot(e.position.x - src.x, e.position.y - src.y) >= DRAG_PX) {
          src.reordering = true; this.overTab = null; cx.notify();
        }
        if (!src.started && out && src.reordering) { src.reordering = false; this.overTab = null; cx.notify(); }
        if (!src.started && out && Math.hypot(e.position.x - src.x, e.position.y - src.y) >= DRAG_PX) {
          const s = spaces().find((x) => (x.tabs ?? []).some((c) => c.id === src.tab));
          if (!s) return;
          src.started = true; src.at = Date.now(); this.pressed = null;
          setShared("agent.drag", { tab: src.tab, space: s.id, machine: s.machine ?? null, source: "tabs", at: src.at,
            label: src.label, icon: src.program?.icon ?? null, tint: Boolean(src.program?.tint) });
          cx.notify();
        }
      })
      .on_window_mouse_up("left", (_e, cx) => {
        if (this.ghostAt) { this.ghostAt = null; cx.notify(); }
        const src = this.dragSrc;
        if (!src) return;
        cx.timer.after(0, (cx) => { if (this.dragSrc === src) this.dragSrc = null; cx.notify(); });
        if (src.started) this.dragClear(src, cx);
        // A reorder within the bar lands before or after the tab last under the pointer.
        const over = this.overTab;
        this.overTab = null;
        if (src.reordering && over && shown[over.i]) {
          const from = space.tabs.findIndex((x) => x.id === src.tab), to = space.tabs.findIndex((x) => x.id === shown[over.i].id);
          const index = from < 0 || to < 0 ? null : reorderIndex(from, to, over.after);
          if (index) run("tab.move", { id: src.tab, index });
        }
        this.pressed = null;
      })
      .on_scroll_wheel(e => this.wheel(e))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().mode("scrolling").track_scroll(this.scroll) // the bar only while scrolling
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item)))
      .child(button("tab-new", svg("mods/adwaita-tabs/tab-new-symbolic.svg").size(16), () => openOverlay({ mod: "adwaita-new-menu", kind: "popup", width: 300, height: 530 })))
      // Chat / terminal switch for a Claude Code tab (with herdr-chat installed): filled while it's a chat.
      .when(Boolean(this.chatInstalled) && Boolean(space), el => {
        const shown = (space.tabs ?? []).find(tb => tb.active)?.id;
        const inTab = panes().filter(x => x.tab === shown);
        const isChat = inTab.some(x => x.mod === "herdr-chat");
        const isClaude = inTab.some(x => x.terminal && (x.app === "claude-code" || x.program?.key === "claude"));
        if (!isChat && !isClaude) return el;
        return el.child(h_flex().id("chat-switch").size(34).flex_none().items_center().justify_center().rounded(9)
          .tooltip(isChat ? "Show as terminal" : "Show as chat").bg(alpha(t.foreground, isChat ? 0.10 : 0)).text_color(t.foreground)
          .hover(s => s.bg(alpha(t.foreground, isChat ? 0.13 : 0.07))).active(s => s.bg(alpha(t.foreground, 0.16))).on_mouse_down("left", stop)
          .on_click(() => chatSwitch()).child(svg("mods/adwaita-tabs/chat-message-new-symbolic.svg").size(16)));
      })
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/adwaita-chrome/folder.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/adwaita-tabs/document-edit-symbolic.svg")))
      .children(customPanels.map((b) => panelButton(panelId(b), b.label ?? b.mod, b.icon ?? "mods/adwaita-chrome/files.svg")))
      // tab-buttons.json buttons: flat 34px icon buttons (the tooltip, or else the label, on hover);
      // one without an icon keeps its label so it isn't blank.
      .children((this.extraButtons ?? []).filter((b) => !b.panel).map((b, i) => {
        const icon = typeof b.icon === "string" && b.icon ? b.icon : null;
        const label = typeof b.label === "string" && b.label ? b.label : null;
        const tip = typeof b.tooltip === "string" && b.tooltip ? b.tooltip : label;
        return h_flex().id(`extra-${i}-${b.mod}`).h(34).flex_none().items_center().justify_center().rounded(9)
          .when(Boolean(icon), el => el.w(34)).when(!icon, el => el.px(12))
          .text_color(t.foreground).hover(s => s.bg(alpha(t.foreground, 0.07))).active(s => s.bg(alpha(t.foreground, 0.16)))
          .on_mouse_down("left", stop).on_click(() => runButton(b))
          .when(Boolean(tip), el => el.tooltip(tip))
          .child(icon ? svg(icon).size(16) : label ?? b.mod);
      }))
      // The controls' room in this bar, until the panel is wide enough to hold them (so this bar's
      // icons move only once the panel's edge reaches them).
      .when(showControls, el => el.child(div().flex_none().w(Math.max(0, 6 + this.controls.length * 34 + (this.controls.length - 1) * 3 - panelPx))))
      // The controls themselves, always in a Popup pinned to the window's top-right corner (this
      // bar's end plus the panel's width): Herdr keeps a popup a few px inside the window's edges,
      // the same in every state, so the controls never move, open or closed or mid-slide.
      .when(showControls, el => el.child(Popup.new("window-controls", div().size(1))
        // Anchored past the corner, so the clamping alone decides the spot, the same every time.
        .absolute().right(-panelPx - 40).top(-40).anchor("top_right")
        .content(h_flex().gap(3).items_center().children(this.controls.map(control)))));
  }
}
