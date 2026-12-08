import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, window, shared, setShared, updates, layout, openOverlay } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Sidebar toggle: folds the sidebar to the rail and back.
// The width changes in one step. On the rail the spaces list shows each space's agents, so the
// agents block is hidden once a fold ends and shown as soon as an unfold starts.
// Same code in adwaita-tabs (button, keys) and adwaita-chrome.
const RAIL = 72, SIDEBAR_FLOOR = 256, SIDEBAR_CEILING = 256;
const fullWidth = () => {
  const saved = shared("sidebar.width");
  const want = Number.isFinite(saved) ? saved : 256;
  return Math.min(SIDEBAR_CEILING, Math.max(SIDEBAR_FLOOR, want));
};
// "sidebar.railHidAgents" records that the rail hid the block, so unfolding (or adwaita-spaces,
// after it rendered a narrow sidebar) only brings back a block it hid itself.
function agentsBlock(show) {
  const node = find(layout(), "agents");
  if (!node || Boolean(node.hidden) !== show) return;
  if (show && !shared("sidebar.railHidAgents")) return;
  run(show ? "layout.show" : "layout.hide", { id: "agents" });
  setShared("sidebar.railHidAgents", !show);
}
function setSidebarWidth(to, done) {
  run("layout.resize", { id: "sidebar", px: to });
  done?.();
}
function toggleSidebar() {
  const node = find(layout(), "sidebar");
  // A sidebar hidden entirely (Herdr's layout.toggle) comes back as it was, open or the rail.
  if (node?.hidden) { run("layout.show", { id: "sidebar" }); return; }
  const from = node?.size?.px ?? fullWidth();
  const folding = from >= 160;
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", folding);
  if (folding) {
    setShared("sidebar.width", Math.min(SIDEBAR_CEILING, Math.max(SIDEBAR_FLOOR, from)));
    setSidebarWidth(RAIL, () => agentsBlock(false));
  } else {
    agentsBlock(true);
    setSidebarWidth(fullWidth());
  }
}

// The sidebar's content, clipped to the sidebar's box.
function clip(el) {
  return div().size_full().overflow_hidden().child(el.relative().w_full().h_full().flex_none());
}

export default class WorkspaceChrome extends View {
  button(id, label, action) {
    const t = theme();
    return div().id(id).size(34).flex_none().flex().items_center().justify_center().rounded(9).text_color(t.foreground).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  // GNOME's ☰ main menu button; a dot when an update is ready (it's under Preferences).
  menuButton() {
    const t = theme();
    return this.button("main-menu", h_flex().relative().child(svg("mods/adwaita-chrome/open-menu.svg").size(16))
        .when(Boolean(updates().app.ready), b => b.child(div().absolute().top(-2).right(-3).size(6).rounded_full().bg(t.accent))),
      () => openOverlay({ mod: "adwaita-mainmenu", kind: "popup", width: 300, height: 145 }));
  }
  render(cx) {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      const row = (id, icon, label, dim, action) => h_flex().id(id).h(36).px(8).gap(12).items_center().rounded(9)
        .when(collapsed, el => el.relative().w(32).px(0).justify_center().tooltip(label))
        .text_color(dim ? t.dim : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .on_click(action).child(svg(`mods/adwaita-chrome/${icon}.svg`).size(16))
        .when(!collapsed, el => el.child(label));
      return clip(v_flex().size_full().bg(t.chrome).px(8).pt(4).pb(8).text_size(14.67)
        .when(collapsed, el => el.p(0).items_center())
        // The rail: just the ☰ main menu (Preferences is in it); the header has no room for it.
        .when(collapsed, el => el.justify_center().child(this.menuButton()))
        .when(!collapsed, el => el.child(row("machine", "plus", "Add machine", true, () => run("mod.open", { name: "adwaita-machine-add" })))));
    }
    const mac = window()?.platform === "macos";
    const menu = this.menuButton();
    // An AdwHeaderBar: buttons at the ends, 6px from the edges; the title bold at the interface
    // size (11pt = 14.67px), centred on the whole bar, no app icon.
    return clip(h_flex().relative().size_full().bg(t.chrome).px(6).gap(6).items_center()
      .when(mac && !window()?.fullscreen && !collapsed, el => el.pl(76))
      .when(collapsed, el => el.justify_center())
      .when(!collapsed, el => el
        .child(div().absolute().left(0).right(0).top(0).bottom(0).flex().items_center().justify_center()
          .child(div().max_w(140).truncate().font_bold().text_size(14.67).text_color(t.foreground).child("Herdr")))
        .child(this.button("search", svg("mods/adwaita-chrome/search.svg").size(16), () => run("mod.open", { name: "adwaita-picker" })))
        .child(div().flex_1()))
      // The sidebar toggle is at the start of the content header (adwaita-tabs), as in libadwaita;
      // macOS keeps it here, beside the traffic lights (on its rail, the content header's unfolds it).
      .when(mac && !collapsed, el => el.child(this.button("sidebar-toggle", svg("mods/adwaita-chrome/sidebar.svg").size(16), toggleSidebar)))
      // The rail's header: search.
      .when(collapsed && !mac, el => el.child(this.button("search", svg("mods/adwaita-chrome/search.svg").size(16), () => run("mod.open", { name: "adwaita-picker" }))))
      .when(!collapsed, el => el.child(menu)));
  }
}
