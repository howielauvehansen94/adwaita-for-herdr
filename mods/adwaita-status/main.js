import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, shared } from "herdr";

// Agents for the status bar: Herdr's own and herdr-chat's chats, which run Claude Code without a
// pane (agents() leaves them out; adwaita-tabs shares them as "herdr-chat.chats"), counted only
// while their tab is open. "needs" counts the ones waiting for the person.
function agentCounts(list, chats, sp) {
  const open = new Set((sp ?? []).flatMap((s) => (s.tabs ?? []).map((t) => t.id)));
  const all = [...(list ?? []), ...(chats ?? []).filter((c) => open.has(c.tab))];
  return { total: all.length, needs: all.filter((a) => a.status === "blocked").length };
}

export default class WorkspaceStatus extends View {
  render() {
    const t = theme();
    const space = spaces().find(s => s.active);
    const { total, needs } = agentCounts(agents(), shared("herdr-chat.chats"), spaces());
    // No "Ctrl+Shift+P commands" hint at the end: GNOME apps don't advertise shortcuts in the
    // window (the ☰ menu lists Command Palette with its shortcut).
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/adwaita-chrome/${icon}.svg`).size(13)).child(text);
    const row = h_flex().w_full().h(28).flex_none().px(14).gap(16).items_center().bg(t.background).text_size(13.32).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(label("branch", space.branch)))
      .child(h_flex().gap(6).items_center().child(div().size(6).rounded(3).bg(t.dim)).child(`${total} ${total === 1 ? "agent" : "agents"}`)
        .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`· ${needs} ${needs === 1 ? "needs" : "need"} you`))));
    return div().size_full().overflow_hidden().bg(t.background).child(row);
  }
}
