// Adwaita for Herdr: Herdr's Changes panel built the way GNOME's own apps build an end-side panel
// (Text Editor's Document Properties, Loupe's Image Properties): no header of its own; the
// secondary sidebar colour with a hairline toward the content; an AdwPreferencesPage of groups,
// each a bold heading (6px above) and a boxed list: a card with 12px corners, 1px separators,
// action rows (title, dimmed subtitle) hovering at 4%. Commit is an entry row and a
// suggested-action pill button. 11pt text. Only render() differs from Herdr 0.1.18's changes mod.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, v_virtual_list } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, props, layout, shared, run } from "herdr";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());
// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie):
// the folder watch would see it, and every refresh would start the next one.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const countLines = (text) => text ? text.split("\n").length - Number(text.endsWith("\n")) : 0;
const wideGlyph = /[\p{Ideographic}\p{Emoji_Presentation}\p{Extended_Pictographic}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/gu;

// Keep room for spacing marks and give wide glyphs at least two columns.
function displayColumns(text) {
  let columns = text.length;
  for (const glyph of text.match(wideGlyph) ?? []) {
    if (glyph.length === 1) columns++;
  }
  return columns;
}

// The diff was laid out for 11px text: 20px rows, 7px characters.
const rowHeight = size => Math.ceil(size * 1.8), charWidth = size => size * 0.64;

// Text draws a tab as nothing: pad each to the next 4-column stop.
const untab = (text) => text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4));

// Numbers each diff line once, so a frame only draws the rows on screen.
function diffRows(lines) {
  let old = 0, next = 0;
  return lines.map((line) => {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (match) { old = +match[1]; next = +match[2]; return { kind: "@", text: line }; }
    const kind = line[0];
    if (kind === "-") return { kind, number: old++, text: untab(line.slice(1)) || " " };
    if (kind === "+") return { kind, number: next++, text: untab(line.slice(1)) || " " };
    if (kind === " ") { old++; return { kind, number: next++, text: untab(line.slice(1)) || " " }; }
    return { kind: "", text: line };
  });
}

export default class Changes extends View {
  init(_props, cx) {
    if (props()?.header) return; // the top-bar copy only draws the header (see header())
    this.files = []; this.rows = []; this.longest = 0; this.gutterChars = 4; this.message = ""; this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Commit message" });
    this.input.on("change", (_e, cx) => {
      const hadMessage = Boolean(this.message.trim());
      this.message = this.input.value();
      if (hadMessage !== Boolean(this.message.trim())) cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading || this.busy) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  // One visit to a folder: results from an earlier visit to the same folder are stale too.
  current(context) {
    return this.context === context && key() === context.key;
  }

  refresh(cx, force = false) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      this.context?.watch?.pending?.cancel();
      this.context = { key: next, on, dirtyAt: 0 }; this.root = null; this.files = []; this.open = null;
      this.setLines([]); this.message = ""; this.input.set_value(""); this.error = null; this.note = null; this.closed = false; this.limited = false;
      this.loading = false;
    }
    // A load left behind in another folder (a slow git, a read that never ends) must not hold this one.
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading || this.busy) return;
    if (force || (context.catchUp && !context.dirtyAt)) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: force || visiting || context.catchUp,
      allowInactive: force || visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (!this.current(context)) return;
        if (top.code !== 0) { this.root = null; this.files = []; this.setLines([]); this.open = null; this.error = "Not a git repository"; return; }
        const root = top.stdout.trim(), git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
        this.watch(root, context, cx);
        const scan = await repoStatus(root, on, request, cx, () => this.context === context);
        if (!scan || !this.current(context)) return;
        const { status, started, pollAt, watchAt } = scan;
        context.lastStatus = started;
        context.pollAt = pollAt;
        context.watchAt = watchAt;
        // A failed scan still answers the edit that asked for it: retrying at once would spin.
        if (context.dirtyAt <= started) context.dirtyAt = 0;
        if (scan.error) throw scan.error;
        if (status.code !== 0) throw new Error(status.stderr);
        if (request.urgent && request.after > started) context.catchUp = true;
        const entries = status.stdout.split("\0").filter(Boolean), shown = entries.slice(0, 1000);
        const tracked = shown.some(entry => !entry.startsWith("??"));
        const hasHead = tracked && (await git(["rev-parse", "--verify", "HEAD"])).code === 0;
        const stats = {};
        const results = !tracked ? [] : hasHead ? [await git(["diff", "HEAD", "--numstat", "-z", "--no-renames"])] : [await git(["diff", "--cached", "--numstat", "-z", "--no-renames"]), await git(["diff", "--numstat", "-z", "--no-renames"])];
        for (const result of results) {
          if (result.code !== 0) throw new Error(result.stderr);
          for (const entry of result.stdout.split("\0")) {
            const [a, d, ...parts] = entry.split("\t");
            if (!parts.length) continue;
            const path = parts.join("\t"), old = stats[path] ?? { add: 0, del: 0 };
            stats[path] = { add: old.add + (Number(a) || 0), del: old.del + (Number(d) || 0), binary: a === "-" };
          }
        }
        const files = [];
        for (const entry of shown) {
          const xy = entry.slice(0, 2), path = entry.slice(3), fresh = xy === "??";
          const conflict = xy.includes("U") || xy === "AA" || xy === "DD";
          const s = conflict ? "U" : xy.includes("D") ? "D" : fresh || xy.includes("A") ? "A" : "M";
          const stat = stats[path] ?? { add: 0, del: 0 };
          files.push({ path, status: s, fresh, ...stat });
        }
        if (!this.current(context)) return;
        this.root = root; this.on = on; this.hasHead = hasHead; this.files = files; this.limited = entries.length > 1000; this.error = null;
        if (this.open && !files.some((f) => f.path === this.open)) { this.open = null; this.setLines([]); }
        // The first file's diff shows until you pick another.
        if (!this.open && !this.closed && files.length) this.open = files[0].path;
        if (this.open) {
          try { await this.load(this.open, context); }
          catch { if (this.current(context)) this.setLines(["Cannot preview this diff (too large or unreadable)"]); }
        }
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  async load(path, context) {
    const file = this.files.find((f) => f.path === path), root = this.root, on = this.on;
    if (!file) return;
    let lines;
    if (file.fresh || (!this.hasHead && file.status === "A")) {
      const text = await readTextFile(`${root}/${path}`, { on }).catch(() => null);
      if (text === null) lines = ["Cannot preview this file (binary, too large, or unreadable)"];
      else if (text.includes("\0")) lines = ["Binary file · no text diff"];
      else {
        file.add = countLines(text);
        lines = [`@@ -0,0 +1,${file.add} @@`, ...text.slice(0, 400000).replace(/\n$/, "").split("\n").slice(0, 1500).map(l => `+${l}`)];
      }
    } else {
      const r = await exec("git", [...READ, "diff", ...(this.hasHead ? ["HEAD"] : []), "--no-ext-diff", "--no-textconv", "--no-color", "--", path], { cwd: root, on });
      if (r.code !== 0) throw new Error(r.stderr);
      const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@"));
      lines = first < 0 ? [file.binary ? "Binary file changed" : "No text diff available"] : all.slice(first);
    }
    if (this.current(context) && this.open === path) this.setLines(lines.slice(0, 1500).map(line => line.length > 4000 ? line.slice(0, 4000) + "… (line truncated)" : line));
  }

  setLines(lines) {
    this.rows = diffRows(lines);
    this.longest = Math.max(0, ...this.rows.map(row => displayColumns(row.text)));
    this.gutterChars = Math.max(4, String(Math.max(0, ...this.rows.map(row => row.number ?? 0))).length);
  }

  pick(path, cx) {
    this.open = this.open === path ? null : path; this.setLines([]); this.note = null;
    this.closed = !this.open;
    const context = this.context;
    if (this.open) cx.spawn(async (cx) => {
      try { await this.load(path, context); }
      catch (e) { if (this.current(context) && this.open === path) this.note = `Cannot preview this diff (too large or unreadable): ${e}`; }
      cx.notify();
    });
    cx.notify();
  }

  commit(cx) {
    if (!this.message.trim() || !this.root || this.busy || this.loading || this.context?.key !== key()) return;
    const root = this.root, on = this.on, context = this.context, message = this.message.trim();
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        for (const args of [["add", "-A"], ["commit", "-m", message]]) {
          const r = await exec("git", args, { cwd: root, on });
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        }
        if (this.current(context)) { this.message = ""; this.input.set_value(""); }
      } catch (e) { if (this.current(context)) this.note = `Commit failed: ${e}`; }
      finally { this.busy = false; this.refresh(cx, true); cx.notify(); }
    });
    cx.notify();
  }

  gutter(size) { return Math.ceil(this.gutterChars * charWidth(size)) + 2; }

  diffRow({ kind, number, text }, t, size) {
    const height = rowHeight(size);
    if (kind === "@") return div().w_full().px(12).h(height).flex_none().truncate().bg(t.raised).text_color(t.dim).child(text);
    return h_flex().w_full().h(height).flex_none().gap(10).when(kind === "+", (e) => e.bg(t.ansi2 + "18")).when(kind === "-", (e) => e.bg(t.ansi1 + "18"))
      .child(div().w(this.gutter(size)).flex_none().text_right().text_color(t.dim).child(number === undefined ? "" : String(number)))
      .child(div().flex_1().min_w(0).truncate().child(text));
  }

  // The panel's header bar in the window's top bar (the layout's panel-head stack, level with the
  // tab bar; window_drag): the title centred, and room at the end for the window controls, which
  // adwaita-tabs draws there (GNOME's button layout, shared as "adwaita.controls").
  header(t, sliding) {
    const tint = (hex, a) => String(hex ?? "#000000").slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");
    const dark = parseInt(String(t.background ?? "#000000").slice(1, 3), 16) < 128;
    const line = t.sidebar_border ?? (dark ? "#0f1e2f" : "#e0e1e5");
    const find = (n, id) => { if (n?.id === id) return n; for (const c of n?.children ?? []) { const r = find(c, id); if (r) return r; } return null; };
    const w = window(), panel = find(layout(), "panel");
    const open = Boolean(w?.buttons) && panel && !panel.hidden;
    return h_flex().relative().size_full().min_w(0).px(6).gap(6).items_center().justify_end().border_l(1).border_color(line).text_color(t.foreground).text_size(14.67)
      .child(div().absolute().left(0).right(0).top(0).bottom(0).flex().items_center().justify_center().px(90)
        // Hidden while the panel slides (it would pass under the window controls), faded in after.
        .child(div().max_w_full().truncate().font_bold().opacity(sliding ? 0 : 1).transition("opacity", { duration: 180, easing: "ease-out" }).child("Changes")))
      // Room for the window controls, which adwaita-tabs draws pinned to the window's corner.
      .when(open, el => { const n = (shared("adwaita.controls") ?? ["close"]).length; return el.child(div().w(n * 34 + (n - 1) * 3).flex_none()); });
  }

  render(cx) {
    if (props()?.header) {
      // While the panel slides (adwaita-tabs' "panel.slide"), keep the open width and ride the edge.
      const slide = shared("panel.slide"), find = (n, id) => { if (n?.id === id) return n; for (const c of n?.children ?? []) { const r = find(c, id); if (r) return r; } return null; };
      const px = find(layout(), "panel")?.size?.px;
      const sliding = Boolean(slide) && Date.now() < slide.until && typeof px === "number" && px < slide.open;
      if (slide && Date.now() < slide.until && this.slideSeen !== slide.id) { this.slideSeen = slide.id; cx.timer.after(Math.max(0, slide.until - Date.now()) + 10, (cx) => cx.notify()); }
      return div().size_full().overflow_hidden().child(div().h_full().flex_none()
        .when(sliding, (d) => d.w(slide.open)).when(!sliding, (d) => d.w_full()).child(this.header(theme(), sliding)));
    }
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme(), size = settings().font_size, add = this.files.reduce((n, f) => n + f.add, 0), del = this.files.reduce((n, f) => n + f.del, 0);
    const enabled = Boolean(this.message.trim() && this.root && !this.busy && !this.loading);
    const tint = (hex, a) => String(hex ?? "#000000").slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");
    const dark = parseInt(String(t.background ?? "#000000").slice(1, 3), 16) < 128;
    const bg = t.chrome ?? (dark ? "#1a2b3c" : "#f3f3f6"), line = t.sidebar_border ?? (dark ? "#0f1e2f" : "#e0e1e5");
    const card = t.raised ?? (dark ? "#243242" : "#ffffff"), cardLine = tint(t.foreground, dark ? 0 : 0.08), sep = tint(t.foreground, 0.12);
    const heading = (title, suffix) => h_flex().min_h(34).flex_none().px(12).gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().font_bold().child(title)).when(Boolean(suffix), el => el.child(suffix));
    const boxed = (el) => el.rounded(12).overflow_hidden().bg(card).border_1().border_color(cardLine);
    const counts = (a, d, size) => h_flex().flex_none().gap(6).text_size(size)
      .when(a > 0, el => el.child(div().text_color(t.ansi2).child(`+${a}`))).when(d > 0, el => el.child(div().text_color(t.ansi1).child(`\u2212${d}`)));
    const status = (f) => div().w(16).flex_none().text_size(13.54).font_bold()
      .text_color(f.status === "A" ? t.ansi2 : f.status === "D" || f.status === "U" ? t.ansi1 : t.blocked).child(f.status);
    // An action row: 50px, title and dimmed subtitle, 12px padding; the open file's at 10%.
    const fileRow = (f, i) => {
      const parts = f.path.split("/"), name = parts.pop(), on = this.open === f.path;
      return h_flex().id(`change-${f.path}`).min_h(50).flex_none().px(12).gap(12).items_center().cursor_pointer()
        .when(i > 0, el => el.border_t(1).border_color(sep))
        .when(on, el => el.bg(tint(t.foreground, 0.10))).hover((st) => st.bg(tint(t.foreground, on ? 0.13 : 0.04))).active((st) => st.bg(tint(t.foreground, 0.08)))
        .on_click((_e, cx) => this.pick(f.path, cx))
        .child(status(f))
        .child(v_flex().flex_1().min_w(0).py(8)
          .child(div().truncate().child(name))
          .when(parts.length > 0, el => el.child(div().truncate().text_size(13.54).text_color(t.dim).child(parts.join("/")))))
        .child(counts(f.add, f.del, 13.54));
    };
    const caption = (text, color) => div().px(12).pt(6).text_size(13.54).text_color(color ?? t.dim).child(text);
    // Nothing to show: an AdwStatusPage (.compact, as in a sidebar): a dimmed 64px icon, a title
    // (title-2, 20px bold) and a dimmed description, centred.
    if (!this.files.length) {
      const [title, description] = this.loading ? ["Loading Changes", ""]
        : this.error ? ["Not a Git Repository", "The focused terminal's folder isn't under version control"]
        : this.root ? ["No Changes", "Everything in this repository is committed"] : ["No Folder", "Focus a terminal to see its repository"];
      return v_flex().id("changes").size_full().min_h(0).overflow_hidden().bg(bg).border_l(1).border_color(line).text_color(t.foreground).text_size(14.67)
        .items_center().justify_center().px(24).gap(12)
        .child(svg("mods/adwaita-tabs/document-edit-symbolic.svg").size(64).text_color(tint(t.foreground, 0.5)))
        .child(div().text_size(20).font_bold().text_center().child(title))
        .when(Boolean(description), el => el.child(div().text_center().text_color(t.dim).child(description)));
    }
    return v_flex().id("changes").size_full().min_h(0).overflow_hidden().bg(bg).border_l(1).border_color(line).text_color(t.foreground).text_size(14.67).track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.typing) { this.typing = false; this.handle.focus(); cx.stop_propagation(); cx.notify(); }
      })
      // The page: 24px above and below, 12px at the sides, 24px between groups.
      .child(v_flex().flex_1().min_h(0).pt(18).pb(12).px(12).gap(18)
        // Changed Files: the list scrolls inside its card when long.
        .child(v_flex().flex_none().gap(6)
          .child(heading("Changed Files", add || del ? counts(add, del, 13.54) : null))
          .when(this.files.length > 0, el => el.child(boxed(div().relative().h(Math.min(this.files.length, 5) * 50 + 2))
            .child(v_flex().id("changes-list").absolute().inset_0().overflow_y_scroll().children(this.files.map(fileRow)))
            .child(Scrollbar.vertical("changes-list").absolute().inset_0())))
          .when(this.limited, el => el.child(caption("Showing the first 1,000 changed files"))))
        // Diff: Herdr's virtual list in a card on the terminals' background.
        .when(this.files.length > 0, el => el.child(v_flex().flex_1().min_h(120).gap(6)
          .child(heading(this.open ? this.open.split("/").pop() : "Diff"))
          .child(div().flex_1().min_h(0).relative().rounded(12).overflow_hidden().bg(t.background).border_1().border_color(tint(t.foreground, 0.08))
            .font_family(settings().font_family ?? "JetBrains Mono").text_size(size)
            .child(div().id("changes-diff-x").size_full().overflow_x_scrollbar()
              .child(div().w_full().min_w(Math.max(300, this.longest * charWidth(size) + this.gutter(size) + 20)).h_full().child(v_virtual_list("changes-diff", this.rows.length, rowHeight(size), (i) => String(i),
                (range) => this.rows.slice(range.start, range.end).map((row) => this.diffRow(row, t, size))).size_full())))
            .child(Scrollbar.vertical("changes-diff").viewport_from_layout().absolute().inset_0())
            .when(!this.open, (e) => e.child(div().absolute().top(10).px(12).font_family("Adwaita Sans").text_size(13.54).text_color(t.dim).child("Select a file to view its changes"))))))
        // Commit: an entry row in a boxed list (an accent ring while typing, as AdwEntryRow) and a
        // suggested-action pill button under it.
        .child(v_flex().flex_none().gap(6)
          .child(heading("Commit"))
          .child(boxed(h_flex().id("commit-message").h(50).px(12).items_center().cursor_text())
            .when(this.typing, el => el.border_2().border_color(tint(t.accent, 0.5)))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.input).h_full().flex_1().text_size(14.67).text_color(t.foreground)))
          .when(Boolean(this.note), (e) => e.child(caption(this.note, t.ansi1)))
          .child(h_flex().pt(6).justify_end()
            .child(div().id("commit").h(34).px(24).flex().items_center().rounded_full().font_bold().bg(t.solid).text_color(t.solid_foreground)
              .when(!enabled, (e) => e.opacity(0.5)).when(enabled, (e) => e.cursor_pointer().hover((st) => st.opacity(0.9)))
              .on_click((_e, cx) => this.commit(cx)).child(this.busy ? "Committing…" : "Commit")))));
  }

}
