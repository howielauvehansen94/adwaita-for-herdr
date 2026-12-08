// Tests for the mods' logic (node --test tests/). The mods import Herdr's modules, which only exist
// inside Herdr: load() reads a mod's main.js, drops its imports, defines each imported name as an
// inert stand-in (or one from `stubs`), and exports the inner names a test asks for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, readdirSync, existsSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

async function load(mod, names, stubs = {}) {
  const source = readFileSync(join(here, "..", "mods", mod, "main.js"), "utf8");
  const imported = [...source.matchAll(/^import\s*\{([\s\S]*?)\}\s*from/gm)]
    .flatMap((m) => m[1].split(",").map((x) => x.trim()).filter(Boolean));
  globalThis.__stubs = stubs;
  const head = imported.map((n) => n === "View" ? "class View {}"
    : `const ${n} = (...a) => (globalThis.__stubs.${n} ?? (() => undefined))(...a);`).join("\n");
  const body = source.replace(/^import[\s\S]*?from\s+"[^"]+";\s*$/gm, "");
  const dir = mkdtempSync(join(tmpdir(), "adwaita-herdr-test-"));
  const path = join(dir, "main.mjs");
  const own = names.filter((n) => !new RegExp(`^export (function|const) ${n}\\b`, "m").test(body));
  writeFileSync(path, `${head}\nglobalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };\n${body}\n${own.length ? `export { ${own.join(", ")} };` : ""}`);
  try { return await import(path); } finally { rmSync(dir, { recursive: true }); }
}

// ---- adwaita-tabs: herdr-chat's chats, tab-buttons.json -------------------------------------

const tabs = await load("adwaita-tabs", ["CHATS_SCRIPT", "parseChats", "chatTab", "parseButtons", "addPanels", "endControls", "reorderIndex", "panelOpen", "sidebarWidth", "snapPanel"]);

test("a chat whose tab is in a space here is here", () => {
  assert.equal(tabs.chatTab({ space: "s1", tab: "t1" }, [{ id: "s1", tabs: [{ id: "t1" }] }]), "here");
});

test("a chat whose space is here but whose tab is not is gone", () => {
  assert.equal(tabs.chatTab({ space: "s1", tab: "t1" }, [{ id: "s1", tabs: [{ id: "t2" }] }]), "gone");
});

test("a chat in a space this window doesn't show is unknown, never gone", () => {
  assert.equal(tabs.chatTab({ space: "other", tab: "t1" }, [{ id: "s1", tabs: [] }]), "unknown");
  assert.equal(tabs.chatTab({ tab: "t1" }, [{ id: "s1", tabs: [] }]), "unknown");
  assert.equal(tabs.chatTab({ space: "s1", tab: "t1" }, []), "unknown");
});

test("a chat moved to another space here is still here", () => {
  assert.equal(tabs.chatTab({ space: "s1", tab: "t1" }, [{ id: "s1", tabs: [] }, { id: "s2", tabs: [{ id: "t1" }] }]), "here");
});

test("parseChats reads meta and status, skipping what doesn't parse", () => {
  const out = tabs.parseChats('{"tab":"t1"}\t{"state":"idle","pid":1}\nnot json\tx\n\n');
  assert.deepEqual(out, [{ meta: { tab: "t1" }, status: { state: "idle", pid: 1 } }]);
});

test("the chats script lists live bridges only, without a process per chat", () => {
  const root = mkdtempSync(join(tmpdir(), "herdr-chat-state-"));
  try {
    const chat = (name, status, meta = { session: name, tab: `t-${name}` }) => {
      mkdirSync(join(root, name));
      writeFileSync(join(root, name, "meta.json"), JSON.stringify(meta));
      // As the bridge writes it: json.dump, one line, ": " between key and value.
      writeFileSync(join(root, name, "status.json"), JSON.stringify(status).replace(/":/g, '": '));
    };
    const dead = spawnSync("sh", ["-c", "exit 0"]).pid; // finished: its pid no longer runs
    chat("live", { state: "idle", pid: process.pid, at: 1 });
    chat("dead", { state: "ended", pid: dead, at: 1 });
    chat("nopid", { state: "idle", at: 1 });
    mkdirSync(join(root, "empty"));
    const out = execFileSync("sh", ["-c", tabs.CHATS_SCRIPT, "sh", root], { encoding: "utf8" });
    assert.deepEqual(tabs.parseChats(out).map((c) => c.meta.session), ["live"]);
    assert.equal(tabs.parseChats(out)[0].status.pid, process.pid);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("the chats script finds nothing in a missing folder", () => {
  const out = execFileSync("sh", ["-c", tabs.CHATS_SCRIPT, "sh", "/nonexistent/herdr-chat"], { encoding: "utf8" });
  assert.deepEqual(tabs.parseChats(out), []);
});

test("tab buttons need a mod name; anything else reads as none", () => {
  assert.deepEqual(tabs.parseButtons('[{"mod":"files"},{"mod":""},{"x":1},null]'), [{ mod: "files" }]);
  assert.deepEqual(tabs.parseButtons("{not json"), []);
  assert.deepEqual(tabs.parseButtons(null), []);
});

test("a panel entry gets a body block and a header block, once", () => {
  const tree = { id: "root", children: [{ id: "panel", children: [
    { id: "panel-head", type: "stack", children: [{ id: "files-head" }] },
    { id: "panel-body", type: "stack", children: [{ id: "files" }] }] }] };
  const entries = [{ mod: "notes", panel: true, label: "Notes" }, { mod: "run-it" }];
  assert.equal(tabs.addPanels(tree, entries), true);
  const [head, body] = tree.children[0].children;
  assert.deepEqual(body.children.map((c) => c.id), ["files", "panel-notes"]);
  assert.deepEqual(head.children.map((c) => c.id), ["files-head", "panel-notes-head"]);
  assert.deepEqual(head.children[1].content, { mod: "adwaita-tabs", props: { panelHead: { title: "Notes" } } });
  assert.equal(tabs.addPanels(tree, entries), false);
});

test("a layout without panel-body gets no panels", () => {
  assert.equal(tabs.addPanels({ id: "root", children: [] }, [{ mod: "notes", panel: true }]), false);
});

test("GNOME's button layout gives the window controls after the colon", () => {
  assert.deepEqual(tabs.endControls("'appmenu:close'\n"), ["close"]);
  assert.deepEqual(tabs.endControls("'close,minimize:appmenu'"), []);
  assert.deepEqual(tabs.endControls("'icon:minimize,maximize,close'"), ["minimize", "maximize", "close"]);
});

test("a tab dropped on its own side of a neighbour stays put", () => {
  assert.equal(tabs.reorderIndex(0, 1, false), null);
  assert.equal(tabs.reorderIndex(0, 1, true), 2);
  assert.equal(tabs.reorderIndex(2, 0, false), 1);
});

test("a panel opens at its 512px floor, never thinner or wider than the layout allows", () => {
  assert.equal(tabs.panelOpen(600, null), 600);
  assert.equal(tabs.panelOpen(368, null), 512);
  assert.equal(tabs.panelOpen(1, null), 512);
  assert.equal(tabs.panelOpen(512, null), 512);
  assert.equal(tabs.panelOpen(120, 150), 512);
  assert.equal(tabs.panelOpen(120, 600), 600);
  assert.equal(tabs.panelOpen(120, 1200), 900);
  assert.equal(tabs.panelOpen(NaN, NaN), 512);
  assert.equal(tabs.panelOpen(600, NaN), 600);
});

test("the sidebar unfolds to exactly its 256px width", () => {
  assert.equal(tabs.sidebarWidth(null), 256);
  assert.equal(tabs.sidebarWidth(204), 256);
  assert.equal(tabs.sidebarWidth(256), 256);
  assert.equal(tabs.sidebarWidth(300), 256);
  assert.equal(tabs.sidebarWidth(500), 256);
  assert.equal(tabs.sidebarWidth(NaN), 256);
  assert.equal(tabs.sidebarWidth(undefined), 256);
});

test("panel-snap snaps the open panel to 512 and remembers it; a hidden panel only remembers", async () => {
  for (const hidden of [false, true]) {
    const calls = [], sharedStore = {};
    const tree = { id: "root", children: [{ id: "panel", hidden, size: { px: 700 } }] };
    const find = (n, id) => { if (n?.id === id) return n; for (const c of n?.children ?? []) { const r = find(c, id); if (r) return r; } return null; };
    const mod = await load("adwaita-tabs", [], {
      layout: () => tree,
      run: (cmd, args) => calls.push([cmd, args]),
      setShared: (k, v) => { sharedStore[k] = v; },
    });
    mod.snapPanel();
    assert.deepEqual(sharedStore["panel.width"], 512);
    if (hidden) assert.deepEqual(calls, []);
    else assert.deepEqual(calls, [["layout.resize", { id: "panel", px: 512 }]]);
  }
});

test("panel-snap with no panel in the layout only remembers the width", async () => {
  const calls = [], sharedStore = {};
  const mod = await load("adwaita-tabs", [], {
    layout: () => ({ id: "root", children: [] }),
    run: (cmd, args) => calls.push([cmd, args]),
    setShared: (k, v) => { sharedStore[k] = v; },
  });
  mod.snapPanel();
  assert.deepEqual(sharedStore["panel.width"], 512);
  assert.deepEqual(calls, []);
});

// ---- adwaita-notify: the detached click handler -------------------------------------------------

const notifyMod = await load("adwaita-notify", ["WAIT_FOR_CLICK"]);

test("a clicked notification runs its action with the title and body never in the script", () => {
  const bin = mkdtempSync(join(tmpdir(), "adwaita-notify-bin-"));
  try {
    // notify-send reports the click; herdr-app prints what it was asked to do.
    writeFileSync(join(bin, "notify-send"), "#!/bin/sh\necho default\n", { mode: 0o755 });
    writeFileSync(join(bin, "herdr-app"), "#!/bin/sh\nprintf '%s|' \"$@\"\n", { mode: 0o755 });
    const title = "$(touch /tmp/adwaita-x) `id`", body = "it's ; rm -rf ~";
    const out = execFileSync("sh", ["-c", notifyMod.WAIT_FOR_CLICK, "sh", title, body, "agent.focus", '{"id":"a1"}', "-u", "normal"],
      { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    assert.equal(out, 'do|agent.focus|{"id":"a1"}|');
  } finally {
    rmSync(bin, { recursive: true });
  }
});

// ---- adwaita-files: sorting and dates -----------------------------------------------------------

const files = await load("adwaita-files", ["sortEntries", "shortDate", "openWithApp"], { shared: () => undefined });

test("open-with.json picks an app by file type, and anything doubtful means the default app", () => {
  const cfg = JSON.stringify({ md: "io.typora.Typora", txt: "x; rm -rf ~", pdf: 5, log: "-x", sh: "org.gnome.TextEditor.desktop" });
  assert.equal(files.openWithApp(cfg, "notes/Plan.MD"), "io.typora.Typora");
  assert.equal(files.openWithApp(cfg, "run.sh"), "org.gnome.TextEditor.desktop");
  assert.equal(files.openWithApp(cfg, "a.md.d/README"), null);
  assert.equal(files.openWithApp(cfg, "a.txt"), null);
  assert.equal(files.openWithApp(cfg, "a.pdf"), null);
  assert.equal(files.openWithApp(cfg, "a.log"), null);
  assert.equal(files.openWithApp(cfg, "a.constructor"), null);
  assert.equal(files.openWithApp("not json", "a.md"), null);
  assert.equal(files.openWithApp(null, "a.md"), null);
});

test("by name, folders come first; by date, newest first", () => {
  const list = () => [{ name: "b", dir: false, modified: 3 }, { name: "a", dir: false, modified: 1 }, { name: "z", dir: true, modified: 2 }];
  assert.deepEqual(files.sortEntries(list(), "name").map((e) => e.name), ["z", "a", "b"]);
  assert.deepEqual(files.sortEntries(list(), "modified").map((e) => e.name), ["b", "z", "a"]);
});

test("a date today shows its time, yesterday its word, this year its day, else its year too", () => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 5);
  assert.equal(files.shortDate(today.getTime() / 1000), "09:05");
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
  assert.equal(files.shortDate(yesterday.getTime() / 1000), "Yesterday");
  assert.equal(files.shortDate(new Date(2001, 0, 2).getTime() / 1000), "2 Jan 2001");
  assert.equal(files.shortDate(0), "");
});

// ---- adwaita-status: the agents count -------------------------------------------------------------
// herdr-chat's chats run Claude Code without a pane, so agents() leaves them out; the status bar
// counted 0 agents while a chat worked (2026-12-02). Chats come from adwaita-tabs' shared list.

const status = await load("adwaita-status", ["agentCounts"]);

test("the status bar counts Herdr's agents and the chats whose tabs are open", () => {
  const sp = [{ id: "s1", tabs: [{ id: "t1" }, { id: "t2" }] }];
  const agents = [{ status: "working" }, { status: "blocked" }];
  const chats = [{ tab: "t1", status: "working" }, { tab: "t2", status: "blocked" }, { tab: "gone", status: "blocked" }];
  assert.deepEqual(status.agentCounts(agents, chats, sp), { total: 4, needs: 2 });
  assert.deepEqual(status.agentCounts([], null, sp), { total: 0, needs: 0 });
});

// ---- adwaita-tabs: the side panels' style, for panel mods from tab-buttons.json -----------------
// Other mods can't be restyled from here, so the style of Adwaita's side panels (Files, Changes) is
// published as shared "panel.style"; a panel mod that reads it (herdr-inbox, 2026-12-04) matches them.

const tabsStyle = await load("adwaita-tabs", ["panelStyle"]);

// The right panels are top-level sidebars at the window's end, siblings of the left one (the layout's
// root row: sidebar, work, panel), so libadwaita gives them the sidebar colour, not the secondary
// one it keeps for a sidebar nested in a content pane (2026-12-05).
test("the panel style: the sidebar colour and its line, as the left sidebar; the theme's own when it has them", () => {
  const dark = tabsStyle.panelStyle({ background: "#1e1e1e" });
  assert.equal(dark.look, "adwaita");
  assert.deepEqual([dark.bg, dark.line], ["#1a2b3c", "#0f1e2f"]);
  const light = tabsStyle.panelStyle({ background: "#fafafa" });
  assert.deepEqual([light.bg, light.line], ["#f3f3f6", "#e0e1e5"]);
  const own = tabsStyle.panelStyle({ background: "#fafafa", chrome: "#123456", sidebar_border: "#654321" });
  assert.deepEqual([own.bg, own.line], ["#123456", "#654321"]);
  const themeDir = join(here, "..", "themes");
  const lay = JSON.parse(readFileSync(join(here, "..", "layouts", "Adwaita.json"), "utf8"));
  const themeFiles = readdirSync(themeDir).filter((f) => /^Adwaita-Bifrost-(Teal|Purple|Pink|Yellow)-(Light|Dark)\.json$/.test(f));
  assert.equal(themeFiles.length, 8, "the four accents, light and dark");
  for (const file of themeFiles) {
    const [bg, line] = file.endsWith("-Dark.json") ? ["#1a2b3c", "#0f1e2f"] : ["#f3f3f6", "#e0e1e5"];
    const colors = JSON.parse(readFileSync(join(themeDir, file), "utf8")).colors;
    assert.deepEqual([colors.chrome, colors.sidebar_border], [bg, line], file);
  }
  for (const id of Object.values(lay.theme)) assert.ok(existsSync(join(themeDir, `${id}.json`)), id);
  // The layout's panel column and Files' and Changes' own drawing use them too.
  const panelCol = (function find(n) { if (n?.id === "panel") return n; for (const c of n?.children ?? []) { const f = find(c); if (f) return f; } return null; })(lay.root ?? lay);
  assert.equal(panelCol.background, "chrome");
  const tabsSrc = readFileSync(join(here, "..", "mods", "adwaita-tabs", "main.js"), "utf8");
  assert.match(tabsSrc, /PANEL_FLOOR = 512/, "panel floor drifts from the layout's panel min");
  assert.equal(panelCol.min, 512);
  assert.match(tabsSrc, /PANEL_CEILING = 900/, "panel ceiling drifts from the layout's panel max");
  assert.equal(panelCol.max, 900);
  const sidebarNode = (function find(n) { if (n?.id === "sidebar") return n; for (const c of n?.children ?? []) { const f = find(c); if (f) return f; } return null; })(lay.root ?? lay);
  assert.match(tabsSrc, /SIDEBAR_CEILING = 256/, "sidebar ceiling drifts from the layout's sidebar max");
  assert.equal(sidebarNode.max, 256);
  assert.equal(sidebarNode.size.px, 256);
  assert.deepEqual([dark.text, dark.caption, dark.small], [14.67, 13.54, 12.41]);
  assert.deepEqual(dark.row, { radius: 9, hover: 0.04, padX: 8 });
  // As the left sidebar (adwaita-spaces, adwaita-agents): its section headings, its separator
  // (GNOME Files': 1px of the text colour at 15%, 8px in from the sides, 6px around), its heading icons,
  // and the list's inset (rows' text 16px in from the edge).
  assert.deepEqual(dark.heading, { size: 12.98, weight: "medium" });
  assert.deepEqual(tabsStyle.panelStyle({ background: "#1e1e1e", foreground: "#ffffff" }).separator, { color: "#ffffff26", mx: 8, my: 6 });
  assert.equal(dark.icon, 14);
  assert.equal(dark.list.padX, 8);
  const agents = readFileSync(join(here, "..", "mods", "adwaita-agents", "main.js"), "utf8");
  assert.match(agents, /h\(1\)\.mx\(8\)\.my\(6\)\.bg\(t\.foreground \+ "26"\)/);
  assert.match(agents, /text_size\(12\.98\)\.font_medium\(\)\.text_color\(t\.dim\)\.child\("Agents"\)/);
  for (const mod of ["adwaita-files", "adwaita-changes", "adwaita-tabs"]) {
    const src = readFileSync(join(here, "..", "mods", mod, "main.js"), "utf8");
    assert.ok(!/secondary_sidebar/.test(src), `${mod} still uses the secondary sidebar colour`);
    assert.match(src, /t\.chrome \?\? \(dark \? "#1a2b3c" : "#f3f3f6"\)/, mod);
    assert.match(src, /t\.sidebar_border \?\? \(dark \? "#0f1e2f" : "#e0e1e5"\)/, mod);
  }
  for (const mod of ["adwaita-tabs", "adwaita-chrome"]) {
    const src = readFileSync(join(here, "..", "mods", mod, "main.js"), "utf8");
    assert.match(src, /SIDEBAR_FLOOR = 256/, `${mod} drifts from the sidebar floor`);
    assert.match(src, /SIDEBAR_CEILING = 256/, `${mod} drifts from the sidebar ceiling`);
    assert.match(src, /Number\.isFinite/, `${mod} drifts from the NaN-safe width pick`);
    assert.doesNotMatch(src, /268/, `${mod} still carries the gone 268 default`);
  }
  for (const dir of readdirSync(join(here, "..", "mods")).filter((d) => existsSync(join(here, "..", "mods", d, "main.js")))) {
    const src = readFileSync(join(here, "..", "mods", dir, "main.js"), "utf8");
    assert.doesNotMatch(src, /\.transition\(|\.loop\(|FADE_IN|PULSE/, `${dir} grew an animation`);
  }
  const agentsSrc = readFileSync(join(here, "..", "mods", "adwaita-agents", "main.js"), "utf8");
  assert.match(agentsSrc, /\.spin\(900\)/, "the working spinner went missing");
});

// ---- adwaita-tabs: a finished chat already looked at stays idle after a reload ----------------------
// The "seen" record lived only in memory, so each reload of adwaita-tabs (Herdr restarts, a mod
// update) put every live chat whose last turn had finished back under Done (2026-12-07; ported from
// herdr-macos-theme #17).

function memoryStorage() {
  const store = new Map();
  return { store, api: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } };
}

test("a chat seen as done stays idle when the tab bar starts again", async () => {
  const { api } = memoryStorage();
  const saved = globalThis.localStorage;
  globalThis.localStorage = api;
  try {
    let shown = "t1";
    const line = `${JSON.stringify({ session: "s1", tab: "t1", space: "sp" })}\t${JSON.stringify({ state: "done", at: 100 })}\n`;
    const shared = {};
    const stubs = {
      exec: async () => ({ stdout: line }),
      home: () => "/h",
      spaces: () => [{ id: "sp", active: true, tabs: [{ id: "t1", active: shown === "t1" }, { id: "t2", active: shown === "t2" }] }],
      setShared: (k, v) => { shared[k] = v; },
    };
    const { default: Tabs } = await load("adwaita-tabs", [], stubs);
    const cx = { notify() {} };
    await new Tabs().pollChats(cx); // its tab is shown: seen
    assert.equal(shared["herdr-chat.chats"][0].status, "idle");
    shown = "t2";
    await new Tabs().pollChats(cx); // a fresh copy, as after a reload, with another tab shown
    assert.equal(shared["herdr-chat.chats"][0].status, "idle");
  } finally { globalThis.localStorage = saved; }
});

test("a chat missing from one check keeps its seen record; ten checks without it drop it", async () => {
  const { store, api } = memoryStorage();
  const saved = globalThis.localStorage;
  globalThis.localStorage = api;
  try {
    let out = `${JSON.stringify({ session: "s1", tab: "t1", space: "sp" })}\t${JSON.stringify({ state: "done", at: 100 })}\n`;
    const stubs = {
      exec: async () => ({ stdout: out }), home: () => "/h", setShared() {},
      spaces: () => [{ id: "sp", active: true, tabs: [{ id: "t1", active: true }] }],
    };
    const { default: Tabs } = await load("adwaita-tabs", [], stubs);
    const bar = new Tabs(), cx = { notify() {} };
    await bar.pollChats(cx);
    out = "";
    await bar.pollChats(cx);
    assert.deepEqual(JSON.parse(store.get("chatSeen")), { s1: 100 });
    for (let i = 0; i < 9; i++) await bar.pollChats(cx);
    assert.deepEqual(JSON.parse(store.get("chatSeen")), {});
  } finally { globalThis.localStorage = saved; }
});

// ---- the status bar toggle (adwaita-tabs.statusbar) --------------------------------------------------

