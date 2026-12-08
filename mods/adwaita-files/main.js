// A lazy file browser for the focused pane's folder, with bounded read-only previews.
// Adwaita for Herdr (from the macOS theme for Herdr's files mod): sort by name, last modified or
// created (newest first), with the date on each row; dot files can be hidden; and while the panel
// slides open or shut (adwaita-tabs, shared "panel.slide") the list keeps its open width and rides
// the panel's edge instead of re-wrapping every frame. 11pt text, Adwaita icons.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, Popover, ScrollHandle } from "gpui-base";

// A GNOME-style overlay scrollbar. Herdr's built-in bar is a flat, square-ended grey slab that
// can't be styled, so the list scrolls bare (overflow_y_scroll + a ScrollHandle) and this draws
// libadwaita's overlay indicator over its right edge: 3px, fully rounded, 3px from the edge, the
// text colour at 20%, shown at once while scrolling and fading out SCROLLER.holdMs after the last
// scroll. The opacity transition is always on (Herdr animates only changes made while one is in
// place): quick in, slow out. It has no handlers, so clicks pass through.
const SCROLLER = { width: 3, inset: 3, min: 28, holdMs: 1000,
  fadeIn: { duration: 80, easing: "ease-out" }, fadeOut: { duration: 300, easing: "ease-in-out" } };
function scrollerTouch(view, key, cx) {
  (view.scrolledAt ??= {})[key] = Date.now();
  cx.timer.after(16, (cx) => cx.notify()); // the new offset is there on the next frame
  cx.timer.after(SCROLLER.holdMs + 20, (cx) => cx.notify()); // then fade
}
function scroller(view, key, handle, t) {
  let off, content, viewport;
  try { off = handle.offset().y; content = handle.content_size().height; viewport = handle.viewport_size().height; } catch { return null; }
  if (!(viewport > 0) || !(content > viewport + 1)) return null;
  const track = viewport - SCROLLER.inset * 2;
  const h = Math.max(SCROLLER.min, (track * viewport) / content);
  const top = SCROLLER.inset + (track - h) * Math.min(1, Math.max(0, off / (content - viewport)));
  const shown = Date.now() - (view.scrolledAt?.[key] ?? 0) < SCROLLER.holdMs;
  return div().id(`scroller-${key}`).absolute().right(SCROLLER.inset).top(top).w(SCROLLER.width).h(h).rounded(SCROLLER.width / 2)
    .bg(`${String(t.foreground ?? "#000000").slice(0, 7)}33`)
    .opacity(shown ? 1 : 0).transition("opacity", shown ? SCROLLER.fadeIn : SCROLLER.fadeOut);
}

import { spaces, panes, focused, exec, readTextFile, appHome, watchFolder, theme, settings, window, shared, setShared, layout, props, run } from "herdr";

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
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000;

// sorting. "name": folders first, then A–Z (Herdr's order). "modified" / "created": newest
// first, folders and files together, as Finder's date columns do.
const SORTS = [
  { id: "name", label: "Name" },
  { id: "modified", label: "Modified" },
  { id: "created", label: "Created" },
];
// dot files (names starting with "."): shown unless hidden with the eye button; remembered.
// Both live in shared state ("files.sort", "files.showHidden"): the panel's header (this mod with
// props.header, in the top bar) sets them and the list (this mod's other copy) reads them.
// An older choice kept in this mod's localStorage is the fallback.
const hidingDots = () => { const v = shared("files.showHidden"); return typeof v === "boolean" ? !v : localStorage.getItem("hideDots") !== "0"; }; // GNOME Files hides them until asked
const sortOf = () => SORTS.find((x) => x.id === (shared("files.sort") ?? localStorage.getItem("sort"))) ?? SORTS[0];
const stamp = (entry, id) => (id === "created" ? (entry.created > 0 ? entry.created : entry.modified) : entry.modified) ?? 0;
function sortEntries(entries, id) {
  if (id === "name") return entries.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
  return entries.sort((a, b) => stamp(b, id) - stamp(a, id) || a.name.localeCompare(b.name));
}
// the panel's slide (adwaita-tabs): while it's narrower than its open width, the list keeps that
// width (the panel has no padding, so it's the panel's), riding the edge instead of re-wrapping.
function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const hit = findNode(child, id); if (hit) return hit; }
  return null;
}

// The panel as GNOME's own apps build an end-side panel (Text Editor's Document Properties,
// Loupe's Image Properties: an AdwOverlaySplitView sidebar below the header and tab bars): no
// header of its own (the panel's top strip, level with the tab bar, is adwaita-tabs' panelHeader);
// libadwaita's secondary sidebar colour with its 1px shade toward the content; the content laid out as an AdwPreferencesPage (24px above and
// below, 12px at the sides, 24px between groups), each group a bold heading with an optional
// header-suffix button, 6px above its list.
const tint = (hex, a) => String(hex ?? "#000000").slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");
// A libadwaita flat button: 34px, 9px corners, hover 7% / pressed 16% of the text colour.
function flatButton(t, id, icon, tooltip, onClick) {
  return div().id(id).size(34).flex_none().flex().items_center().justify_center().rounded(9).text_color(t.foreground)
    .hover(st => st.bg(tint(t.foreground, 0.07))).active(st => st.bg(tint(t.foreground, 0.16)))
    .when(Boolean(tooltip), el => el.tooltip(tooltip)).when(Boolean(onClick), el => el.on_click(onClick)).child(svg(icon).size(16));
}

// The window controls sit at the header's end while the panel shows, but adwaita-tabs draws them
// (in a Popup pinned to the window's corner, so they don't move while the panel slides): leave
// their room, the controls (34px each, 3px apart) and 6px before them.
function controlsRoom() {
  const w = window(), panel = findNode(layout(), "panel");
  if (!w?.buttons || !panel || panel.hidden) return [];
  const n = (shared("adwaita.controls") ?? ["close"]).length;
  return n ? [div().w(n * 34 + (n - 1) * 3).flex_none()] : [];
}

// While the panel slides (adwaita-tabs, shared "panel.slide"), a view keeps the panel's open width,
// left-aligned and clipped, so it rides the panel's edge instead of re-laying out every frame; one
// redraw when the slide ends. The list does this in render(); the header copy through ride().
function slidingNow() {
  const slide = shared("panel.slide"), px = findNode(layout(), "panel")?.size?.px;
  return Boolean(slide) && Date.now() < slide.until && typeof px === "number" && px < slide.open;
}
function ride(view, el, cx) {
  const slide = shared("panel.slide");
  if (slide && Date.now() < slide.until && view.slideSeen !== slide.id) {
    view.slideSeen = slide.id;
    cx.timer.after(Math.max(0, slide.until - Date.now()) + 10, (cx) => cx.notify());
  }
  const sliding = slidingNow();
  return div().size_full().overflow_hidden().child(div().h_full().flex_none()
    .when(sliding, (d) => d.w(slide.open)).when(!sliding, (d) => d.w_full()).child(el));
}

// An optional app per file type, from open-with.json in Herdr's folder: on Linux a desktop file
// id ({"md": "io.typora.Typora"}, launched with gtk-launch), on macOS a bundle id ({"md":
// "com.example.editor"}). No file, no entry or a bad one: the default app.
function openWithApp(json, path) {
  const name = path.split("/").pop(), ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
  if (!ext || !json) return null;
  try {
    const id = JSON.parse(json)?.[ext];
    return typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) ? id : null;
  } catch { return null; }
}

// A row's date, as GNOME Files writes it: the time today, "Yesterday", the day and month this
// year, else with the year too. Spelled out here: Herdr's JavaScript ignores toLocaleDateString's
// options and printed "11/26/2026".
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function shortDate(seconds) {
  if (!seconds) return "";
  const d = new Date(seconds * 1000), now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days === 0) return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (days === 1) return "Yesterday";
  const dm = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? dm : `${dm} ${d.getFullYear()}`;
}
// Modified and created times (seconds) of a folder's entries, by name: one find + stat for the
// whole folder (BSD stat on macOS, GNU elsewhere; GNU's %W is 0 where the filesystem keeps no
// birth time). Empty on Windows or when it fails: the list then sorts as by name within dates of 0.
async function times(path, on) {
  if (!on && window()?.platform === "windows") return new Map();
  const script = 'if stat -f %m . >/dev/null 2>&1; then find "$1" -mindepth 1 -maxdepth 1 ! -name .git -exec stat -f "%m %B %N" {} +; else find "$1" -mindepth 1 -maxdepth 1 ! -name .git -exec stat -c "%Y %W %n" {} +; fi';
  const r = await exec("sh", ["-c", script, "files", path], { on }).catch(() => null);
  const out = new Map();
  for (const line of String(r?.stdout ?? "").split("\n")) {
    const m = /^(\d+) (-?\d+) (.*)$/.exec(line);
    if (m) out.set(m[3].slice(m[3].lastIndexOf("/") + 1), { modified: Number(m[1]), created: Number(m[2]) });
  }
  return out;
}

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    if (props()?.header) return; // the top-bar copy only draws the header (see header())
    this.scroll = ScrollHandle.new(); // for the GNOME-style scroller
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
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

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const full = path ? `${root}/${path}` : root, sort = sortOf().id;
    // by date, the dates come with the listing (one more exec per folder).
    const [entries, dates] = await Promise.all([directory(full, on), sort === "name" ? null : times(full, on)]);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    if (dates) for (const entry of entries) Object.assign(entry, dates.get(entry.name) ?? {});
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, sortEntries(entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))), sort));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders, file: this.file });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.show(null); this.error = null; this.limited = false;
      this.loading = false;
      if (saved?.file) this.show(saved.file, cx);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[`${root}/${entry.slice(3)}`] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  // Hands a local file to the system's opener (xdg-open on Linux, open on macOS, start on
  // Windows), or to the app open-with.json names for its type (gtk-launch on Linux, open -b on
  // macOS). Files on another machine, and any the opener refuses, fall back to the preview here.
  openExternally(path, cx) {
    const root = this.root, on = this.on;
    if (on || !root) return this.show(path, cx);
    const abs = `${root}/${path}`, platform = window()?.platform;
    const opener = () => /^[A-Za-z]:/.test(root)
      ? exec("cmd", ["/c", "start", "", abs.replace(/\//g, "\\")], { timeout: 10000 })
      : exec("sh", ["-c", 'if command -v xdg-open >/dev/null 2>&1; then exec xdg-open "$1"; else exec open "$1"; fi', "files", abs], { timeout: 10000 });
    cx.spawn(async cx => {
      let r = null;
      if (platform === "macos" || platform === "linux") {
        const app = openWithApp(await readTextFile(`${appHome()}/open-with.json`).catch(() => null), path);
        if (app) r = await (platform === "macos" ? exec("open", ["-b", app, "--", abs], { timeout: 10000 })
          : exec("gtk-launch", [app.replace(/\.desktop$/, ""), abs], { timeout: 10000 })).catch(() => null);
      }
      if (r?.code !== 0) r = await opener().catch(() => null);
      if (r?.code !== 0) { this.show(path, cx); cx.notify(); }
    });
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null;
    if ((shared("files.file") ?? null) !== (path ?? null)) setShared("files.file", path ?? null); // for the header
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(`${root}/${path}`, { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true,
          value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
      } catch { if (this.file === path && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      if (hidingDots() && entry.name.startsWith(".")) continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[`${this.root}/${path}`];
      // A .navigation-sidebar row (GNOME Files' sidebar, Builder's project tree): 36px, 9px corners,
      // hover 7%, the shown file's row selected at 10%; GtkTreeExpander's 16px arrow (a 16px gap for
      // files), indented 16px per level; the icon at 70% (.sidebar-icon).
      out.push(h_flex().id(`file-${path}`).h(36).flex_none().pl(8 + depth * 16).pr(8).gap(8).items_center().rounded(9).cursor_pointer()
        .when(this.file === path, el => el.bg(tint(t.foreground, 0.10)))
        .hover(s => s.bg(tint(t.foreground, this.file === path ? 0.13 : 0.07)))
        // A row drags as its file or folder. Herdr's drag reaches terminals only (they type the path);
        // herdr-chat can't hear it, so the pressed row is also shared under "herdr-chat.panel-drag"
        // and the chat takes a release over it as the drop. A click (released on the row) clears it.
        // A click opens a file in its app (GNOME Files' activation); Alt-click previews it here,
        // as do files on another machine.
        .drag_paths([`${this.root}/${path}`], { on: this.on ?? null })
        .on_mouse_down("left", () => setShared("herdr-chat.panel-drag", { paths: [`${this.root}/${path}`], on: this.on ?? null, at: Date.now() }))
        .on_click((e, cx) => { setShared("herdr-chat.panel-drag", null); entry.dir ? this.toggle(path, cx) : e?.modifiers?.alt ? this.show(path, cx) : this.openExternally(path, cx); })
        .child(entry.dir ? svg(`mods/adwaita-chrome/chevron-${open ? "down" : "right"}.svg`).size(16).flex_none().text_color(tint(t.foreground, 0.55)) : div().w(16).flex_none())
        .child(svg(`mods/adwaita-chrome/${entry.dir ? "folder" : "file-text"}.svg`).size(16).flex_none().text_color(tint(t.foreground, 0.70)))
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(sortOf().id !== "name" && Boolean(stamp(entry, sortOf().id)), el => el.child(div().flex_none().text_size(12.41).text_color(t.dim).child(shortDate(stamp(entry, sortOf().id)))))
        .when(Boolean(mark), el => el.child(div().text_size(12.41).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    if (props()?.header) return ride(this, this.header(theme(), cx), cx);
    // Tell the header what it titles ("files.root"); the shown file is in "files.file" (set by
    // show()), and the header's Back button clears it: then close the file here too.
    const name = this.root?.split(/[\\/]/).pop() || "Files";
    if (shared("files.root") !== name) setShared("files.root", name);
    if (this.file && shared("files.file") !== this.file) this.show(null);
    // A choice made before the header moved to the top bar is in this copy's own localStorage, which
    // the header copy doesn't see: carry it over into the shared state once.
    if (shared("files.sort") == null && localStorage.getItem("sort")) setShared("files.sort", localStorage.getItem("sort"));
    if (typeof shared("files.showHidden") !== "boolean" && localStorage.getItem("hideDots")) setShared("files.showHidden", localStorage.getItem("hideDots") === "0");
    // The header changed the sort: list the loaded folders again.
    if (this.sorted !== sortOf().id) { const first = this.sorted === undefined; this.sorted = sortOf().id; if (!first) this.resort(cx); }
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme();
    const font = this.code ? settings() : null;
    // during the panel's slide, keep the open width.
    const slide = shared("panel.slide"), px = findNode(layout(), "panel")?.size?.px;
    const sliding = Boolean(slide) && Date.now() < slide.until && typeof px === "number" && px < slide.open;
    if (slide && Date.now() < slide.until && this.slideSeen !== slide.id) {
      this.slideSeen = slide.id; // one redraw after the slide ends, not one per frame
      cx.timer.after(Math.max(0, slide.until - Date.now()) + 10, (cx) => cx.notify());
    }
    // The same elements during and outside a slide (switching structure mid-slide rebuilt the list
    // and stuttered); only the inner width changes.
    return div().id("files-frame").size_full().overflow_hidden()
      .child(div().id("files-ride").h_full().flex_none()
        .when(sliding, (d) => d.w(slide.open)).when(!sliding, (d) => d.w_full())
        .child(this.panel(t, font)));
  }

  // the panel itself, as Herdr's render drew it.
  // The view menu: a libadwaita menu popover (rows 32px, 9px corners, hover 10%, pressed 19%,
  // 6px around): a "Sort By" section of radio items, then "Show Hidden Files" as a check item, as in
  // GNOME Files (off by default).
  viewMenu(t) {
    const close = () => { this.menuOpen = false; };
    const pick = (id) => (_e, cx) => { close(); setShared("files.sort", id); cx.notify(); };
    const item = (id, label, mark, onClick) => h_flex().id(`files-menu-${id}`).h(32).px(12).gap(8).rounded(9).items_center().flex_none()
      .hover(st => st.bg(tint(t.foreground, 0.10))).active(st => st.bg(tint(t.foreground, 0.19))).on_click(onClick)
      .child(div().flex_1().min_w(0).truncate().child(label))
      .child(mark ?? div().w(16).flex_none());
    // GTK's radio and check indicators in a menu: a dot in a 14px ring, a check in a 14px box.
    const radio = (on) => div().size(14).flex_none().rounded_full().border_2().border_color(on ? t.accent : tint(t.foreground, 0.3))
      .flex().items_center().justify_center().when(on, el => el.child(div().size(6).rounded_full().bg(t.accent)));
    const check = (on) => div().size(14).flex_none().rounded(4).border_2().border_color(on ? t.accent : tint(t.foreground, 0.3)).when(on, el => el.bg(t.accent))
      .flex().items_center().justify_center().when(on, el => el.child(svg("mods/adwaita-files/object-select-symbolic.svg").size(10).text_color(t.accent_foreground)));
    return v_flex().w(240).p(6).rounded(12).bg(t.popover).border_1().border_color(tint(t.foreground, 0.12)).shadow_lg().text_size(14.67).text_color(t.foreground)
      .child(div().px(12).py(6).text_size(12.41).font_bold().text_color(t.dim).child("Sort By"))
      .children(SORTS.map((x) => item(x.id, x.label, radio(sortOf().id === x.id), pick(x.id))))
      .child(div().flex_none().h(1).mx(0).my(6).bg(tint(t.foreground, 0.15)))
      .child(item("hidden", "Show Hidden Files", check(!hidingDots()), (_e, cx) => { close(); setShared("files.showHidden", hidingDots()); cx.notify(); }));
  }

  // Lists loaded folders again in the current order (dates are fetched only when needed).
  resort(cx) {
    const context = this.context;
    if (!context) return;
    cx.spawn(async (cx) => {
      for (const path of [...this.entries.keys()]) {
        try { await this.loadFolder(path, context); } catch { /* the next refresh tries again */ }
      }
      cx.notify();
    });
  }

  // The panel's header bar, in the window's top bar (the layout's panel-head stack, level with the
  // tab bar; window_drag): an AdwHeaderBar with the title centred (the folder, or the shown file),
  // Back at the start while a file is shown, the ⋮ view menu at the end, then the window controls
  // while the panel is open (they move here from the tab bar: the window's corner). Buttons stop
  // the press so it doesn't start a window drag.
  header(t, cx) {
    const dark = parseInt(String(t.background ?? "#000000").slice(1, 3), 16) < 128;
    const line = t.sidebar_border ?? (dark ? "#0f1e2f" : "#e0e1e5");
    const file = shared("files.file") ?? null;
    const stop = (_e, cx) => cx.stop_propagation();
    const menu = Popover.new("files-view-menu").anchor("top_right")
      .open(Boolean(this.menuOpen)).on_open_change((open, cx) => { this.menuOpen = open; cx.notify(); })
      // The button opens it itself: its press is stopped (so it doesn't start a window drag in the
      // top bar), which also keeps the press from the popover's own trigger handling.
      .trigger(flatButton(t, "files-view", "mods/adwaita-files/view-more-symbolic.svg", "View Options",
        (_e, cx) => { this.menuOpen = !this.menuOpen; cx.notify(); }).on_mouse_down("left", stop))
      .content(this.viewMenu(t));
    // The title centred on the header, as in an AdwHeaderBar (Back at the start while a file is shown).
    return h_flex().relative().size_full().min_w(0).px(6).gap(6).items_center().border_l(1).border_color(line).text_color(t.foreground).text_size(14.67)
      .child(div().absolute().left(0).right(0).top(0).bottom(0).flex().items_center().justify_center().px(90)
        // Hidden while the panel slides (it would pass under the window controls), faded in after.
        .child(div().max_w_full().truncate().font_bold().opacity(slidingNow() ? 0 : 1).transition("opacity", { duration: 180, easing: "ease-out" })
          .child(file ? file.split("/").pop() : shared("files.root") ?? "Files")))
      .when(Boolean(file), el => el.child(flatButton(t, "files-back", "mods/adwaita-files/go-previous-symbolic.svg", "Back to Files",
        (_e, cx) => { setShared("files.file", null); cx.notify(); }).on_mouse_down("left", stop)))
      .child(div().flex_1())
      // Hidden while the panel slides (it would pass under the window controls), faded in after.
      .when(!file, el => el.child(div().flex_none().opacity(slidingNow() ? 0 : 1).transition("opacity", { duration: 180, easing: "ease-out" }).child(menu)))
      .children(controlsRoom());
  }

  panel(t, font) {
    // libadwaita's sidebar colour and its dark 1px shade toward the content (sidebar_border_color), as
    // the left sidebar and adwaita-changes: the panel is a top-level sidebar at the window's end, not
    // one nested in the content (that one would take the secondary sidebar colour; 2026-12-05).
    const dark = parseInt(String(t.background ?? "#000000").slice(1, 3), 16) < 128;
    const bg = t.chrome ?? (dark ? "#1a2b3c" : "#f3f3f6"), line = t.sidebar_border ?? (dark ? "#0f1e2f" : "#e0e1e5");
    const caption = (text) => div().px(12).pt(6).text_size(13.54).text_color(t.dim).child(text);
    // The page: 24px above and below, the list rows 6px from the panel's sides (.navigation-sidebar).
    const page = this.file
      ? v_flex().flex_1().min_h(0).px(12).pt(6).pb(12)
          // The preview in a card (12px corners) on the view background.
          .child(div().flex_1().min_h(0).rounded(12).overflow_hidden().bg(t.background).border_1().border_color(tint(t.foreground, 0.08))
            .child(this.code
              ? Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).size_full()
              : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")))
      // The tree scrolls bare; the GNOME-style scroller is drawn over it (see scroller).
      : div().relative().flex_1().min_h(0).child(v_flex().id("files-tree").size_full().overflow_y_scroll().track_scroll(this.scroll).pt(6).pb(24)
          .on_scroll_wheel((_e, cx) => scrollerTouch(this, "files", cx))
          .child(v_flex().px(6).gap(2).children(this.rows("", 0, [], t)))
          .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(caption(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
          .when(this.limited, el => el.child(caption("File list limited to 500 entries per folder and 5,000 total"))))
          .child(scroller(this, "files", this.scroll, t) ?? div());
    return v_flex().id("files").size_full().min_h(0).overflow_hidden().bg(bg).border_l(1).border_color(line).text_color(t.foreground).text_size(14.67)
      .child(page);
  }

}
