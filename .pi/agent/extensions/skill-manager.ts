import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { matchesKey, Key, parseKey, truncateToWidth } from "@earendil-works/pi-tui";
import * as fs from "node:fs";
import * as path from "node:path";

// Types
type SkillInfo = {
  name: string;
  description: string;
  location: string;
};

// Config – always enabled default skills
const DEFAULT_ENABLED = ["context7", "firecrawl", "grill-me", "handoff", "html-doc", "youtube-transcript"];

// Per-directory defaults, resolved like AGENTS.md: pi walks from cwd up to the
// filesystem root, then applies every `.pi/skill-manager.json` from the root
// down to cwd. A closer directory overrides a farther one.
// Shape: { "enable": ["skill-name", ...], "disable": ["skill-name", ...] }
// Precedence, lowest to highest: DEFAULT_ENABLED, then the root config through
// the cwd config, then any session-only toggles.
const PROJECT_CONFIG = path.join(".pi", "skill-manager.json");
type DirConfig = { enable: string[]; disable: string[] };
type Layer = DirConfig & { dir: string; file: string };

let baseCwd = process.cwd();

// Returns cwd first and the filesystem root last.
function ancestorDirs(): string[] {
  const dirs: string[] = [];
  let dir = path.resolve(baseCwd);
  while (true) {
    dirs.push(dir);
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return dirs;
}
function configFile(dir: string): string {
  return path.join(dir, PROJECT_CONFIG);
}
function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((n): n is string => typeof n === "string") : [];
}
// Returns undefined if the file is missing. Throws if the file is malformed,
// so a write never overwrites a file it could not parse.
function readConfigJson(file: string): Record<string, unknown> | undefined {
  if (!fs.existsSync(file)) return undefined;
  const data = JSON.parse(fs.readFileSync(file, "utf-8"));
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`${file} is not a JSON object`);
  }
  return data as Record<string, unknown>;
}
// Returns layers from the root to cwd, in the order they are applied.
function dirLayers(): Layer[] {
  const layers: Layer[] = [];
  for (const dir of ancestorDirs().reverse()) {
    const file = configFile(dir);
    let data: Record<string, unknown> | undefined;
    try {
      data = readConfigJson(file);
    } catch {
      continue;
    }
    if (!data) continue;
    layers.push({ dir, file, enable: stringList(data.enable), disable: stringList(data.disable) });
  }
  return layers;
}
// If a name appears in both lists of one file, "enable" wins.
function dirSetting(layer: DirConfig, name: string): boolean | undefined {
  if (layer.enable.includes(name)) return true;
  if (layer.disable.includes(name)) return false;
  return undefined;
}
function defaultEnabled(layers: Layer[] = dirLayers()): Set<string> {
  const set = new Set(DEFAULT_ENABLED);
  for (const layer of layers) {
    for (const n of layer.disable) set.delete(n);
    for (const n of layer.enable) set.add(n);
  }
  return set;
}
// Sets, or clears if value is undefined, one skill in `<dir>/.pi/skill-manager.json`.
// Keeps any other keys in the file and deletes the file if it ends up empty.
function writeDirSetting(dir: string, name: string, value: boolean | undefined): string {
  const file = configFile(dir);
  const data = readConfigJson(file) ?? {};
  const enable = stringList(data.enable).filter((n) => n !== name);
  const disable = stringList(data.disable).filter((n) => n !== name);
  if (value === true) enable.push(name);
  if (value === false) disable.push(name);
  if (enable.length) data.enable = enable.sort();
  else delete data.enable;
  if (disable.length) data.disable = disable.sort();
  else delete data.disable;
  if (Object.keys(data).length === 0) {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    return file;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  return file;
}
// True if this process can create or update `<dir>/.pi/skill-manager.json`.
// Directories owned by root, such as / and /Users, fail this check.
function canWriteConfig(dir: string): boolean {
  const file = configFile(dir);
  const target = fs.existsSync(file) ? file : fs.existsSync(path.dirname(file)) ? path.dirname(file) : dir;
  try {
    fs.accessSync(target, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}
function tildePath(p: string): string {
  const home = process.env.HOME ?? "";
  if (home && (p === home || p.startsWith(`${home}/`))) return `~${p.slice(home.length)}`;
  return p;
}

// State
let catalog: SkillInfo[] = [];
// Session-only toggles, layered on top of the directory defaults.
let sessionOverrides = new Map<string, boolean>();
let enabledNames: Set<string> = defaultEnabled();

function recompute() {
  enabledNames = defaultEnabled();
  for (const [name, on] of sessionOverrides) {
    if (on) enabledNames.add(name);
    else enabledNames.delete(name);
  }
}
// Reports a skill's effective state and the setting that decided it.
function resolveSkill(name: string): { value: boolean; from: string } {
  const override = sessionOverrides.get(name);
  if (override !== undefined) return { value: override, from: "this session" };
  for (const layer of dirLayers().reverse()) {
    const v = dirSetting(layer, name);
    if (v !== undefined) return { value: v, from: tildePath(layer.file) };
  }
  return { value: DEFAULT_ENABLED.includes(name), from: "built-in default" };
}

// Helpers
function parseSkillsFromPrompt(prompt: string): SkillInfo[] {
  const skills: SkillInfo[] = [];
  const regex = /<skill\s+name="([^"]+)"\s+description="([^"]*?)">[\s\S]*?<location>([^<]+)<\/location>[\s\S]*?<\/skill>/g;
  let m;
  while ((m = regex.exec(prompt)) !== null) {
    skills.push({ name: m[1], description: m[2], location: m[3] });
  }
  return skills;
}
function xmlAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
function renderSkillBlock(skills: SkillInfo[]): string {
  const inner = skills
    .map(
      (s) =>
        `  <skill name="${xmlAttr(s.name)}" description="${xmlAttr(s.description)}">\n` +
        `    <location>${s.location}</location>\n` +
        `  </skill>`
    )
    .join("\n");
  return `<available_skills>\n${inner}\n</available_skills>`;
}
// Rebuilds the block from the enabled set: removes disabled skills AND adds
// enabled skills pi's own loader never saw (disk-scanned catalog entries).
function filterPromptSkills(prompt: string, enabled: Set<string>): string {
  const byName = new Map<string, SkillInfo>();
  for (const s of parseSkillsFromPrompt(prompt)) {
    byName.set(s.name, { ...s, location: normalizeLocation(s.location) });
  }
  for (const s of catalog) {
    const existing = byName.get(s.name);
    if (!existing || !existing.location || !fs.existsSync(existing.location)) {
      if (s.location && fs.existsSync(s.location)) byName.set(s.name, s);
      else if (!existing) byName.set(s.name, s);
    }
  }
  const selected = Array.from(byName.values())
    .filter((s) => enabled.has(s.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const block = renderSkillBlock(selected);
  if (/<available_skills>[\s\S]*?<\/available_skills>/.test(prompt)) {
    return prompt.replace(/<available_skills>[\s\S]*?<\/available_skills>/, block);
  }
  if (selected.length === 0) return prompt;
  return `${prompt}\n\n${block}`;
}
function cleanArgs(args: string): string {
  return args.trim().replace(/^['"]|['"]$/g, "").trim();
}
function normalizeLocation(location: string): string {
  if (!location) return "";
  const home = process.env.HOME ?? "";
  if (location === "~") return home;
  if (location.startsWith("~/")) return path.join(home, location.slice(2));
  return path.isAbsolute(location) ? location : path.resolve(location);
}
function configDir(): string {
  const home = process.env.HOME ?? "";
  return process.env.PI_CODING_AGENT_DIR ?? path.join(home, ".pi", "agent");
}
function scanSkillDirectories(): SkillInfo[] {
  const home = process.env.HOME ?? "";
  const dirs = [
    path.join(configDir(), "skills"),
    path.join(home, ".agents", "skills"),
    path.join(baseCwd, ".pi", "skills"),
    path.join(baseCwd, ".agents", "skills"),
  ];
  const byName = new Map<string, SkillInfo>();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const skillMd = path.join(dir, entry.name, "SKILL.md");
      if (!fs.existsSync(skillMd)) continue;
      try {
        const content = fs.readFileSync(skillMd, "utf-8");
        const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n/);
        if (!fmMatch) continue;
        const fm = fmMatch[1];
        const nameMatch = fm.match(/^name:\s*(.+)$/m);
        const descMatch = fm.match(/^description:\s*(.+)$/m);
        const unquote = (s?: string) => s?.trim().replace(/^(["'])(.*)\1$/, "$2").trim();
        // Without a name line, use the folder name.
        const name = unquote(nameMatch?.[1]) || entry.name;
        const description = unquote(descMatch?.[1]);
        if (name && description && !byName.has(name)) {
          byName.set(name, { name, description, location: skillMd });
        }
      } catch {}
    }
  }
  return Array.from(byName.values());
}
// Groups off skills by where they are installed. Lower order is listed first.
type SkillSource = { order: number; label: string };

// Returns the root of the git repo that contains file, or undefined.
function gitRoot(file: string): string | undefined {
  let dir = path.dirname(file);
  while (true) {
    if (fs.existsSync(path.join(dir, ".git"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}
// Reads the origin URL from the repo's git config and returns "owner/repo".
// Returns undefined if the repo has no origin remote.
function gitRemoteName(root: string): string | undefined {
  try {
    let gitDir = path.join(root, ".git");
    // In a linked worktree, .git is a file that points at the real git dir.
    if (fs.statSync(gitDir).isFile()) {
      const m = fs.readFileSync(gitDir, "utf-8").match(/^gitdir:\s*(.+)$/m);
      if (!m) return undefined;
      gitDir = path.resolve(root, m[1].trim());
      const common = path.join(gitDir, "commondir");
      if (fs.existsSync(common)) gitDir = path.resolve(gitDir, fs.readFileSync(common, "utf-8").trim());
    }
    const config = fs.readFileSync(path.join(gitDir, "config"), "utf-8");
    const url = config.match(/\[remote "origin"\][^[]*?\n\s*url\s*=\s*(\S+)/)?.[1];
    const parts = url?.replace(/\.git$/, "").split(/[/:]/).filter(Boolean);
    return parts && parts.length >= 2 ? parts.slice(-2).join("/") : undefined;
  } catch {
    return undefined;
  }
}
// Skill locations do not change during a session, so cache each lookup.
const sourceCache = new Map<string, SkillSource>();
function skillSource(location: string): SkillSource {
  const key = normalizeLocation(location);
  let src = sourceCache.get(key);
  if (!src) {
    src = computeSkillSource(key);
    sourceCache.set(key, src);
  }
  return src;
}
// Follows symlinks to the real SKILL.md and groups by the git repo that holds
// it. Skills outside any repo fall back to where they are installed.
function computeSkillSource(location: string): SkillSource {
  if (!location || !fs.existsSync(location)) return { order: 5, label: "Location unknown" };
  let loc = location;
  try {
    loc = fs.realpathSync(location);
  } catch {}
  const pkg = loc.match(/\/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
  if (pkg) return { order: 3, label: `Package · ${pkg[1]}` };
  const root = gitRoot(loc);
  if (root) {
    const remote = gitRemoteName(root);
    return { order: 1, label: remote ? `${remote} · ${tildePath(root)}` : tildePath(root) };
  }
  const home = process.env.HOME ?? "";
  const under = (dir: string) => loc.startsWith(dir + path.sep);
  const personal = path.join(configDir(), "skills");
  if (under(personal)) return { order: 1, label: `Personal · ${tildePath(personal)}` };
  const shared = path.join(home, ".agents", "skills");
  if (under(shared)) return { order: 2, label: `Shared · ${tildePath(shared)}` };
  for (const dir of ancestorDirs()) {
    for (const sub of [path.join(".pi", "skills"), path.join(".agents", "skills")]) {
      const d = path.join(dir, sub);
      if (under(d)) return { order: 0, label: `Project · ${tildePath(d)}` };
    }
  }
  return { order: 4, label: `Other · ${tildePath(path.dirname(path.dirname(loc)))}` };
}
// On skills first, by name. Then off skills grouped by source, by name within a group.
function groupSkills(skills: SkillInfo[]): Array<{ label: string; skills: SkillInfo[] }> {
  const byName = (a: SkillInfo, b: SkillInfo) => a.name.localeCompare(b.name);
  const on = skills.filter((s) => enabledNames.has(s.name)).sort(byName);
  const offGroups = new Map<string, { order: number; skills: SkillInfo[] }>();
  for (const s of skills) {
    if (enabledNames.has(s.name)) continue;
    const src = skillSource(s.location);
    const g = offGroups.get(src.label) ?? { order: src.order, skills: [] };
    g.skills.push(s);
    offGroups.set(src.label, g);
  }
  const groups: Array<{ label: string; skills: SkillInfo[] }> = [];
  if (on.length) groups.push({ label: `On (${on.length})`, skills: on });
  const off = [...offGroups.entries()].sort((a, b) => a[1].order - b[1].order || a[0].localeCompare(b[0]));
  for (const [label, g] of off) groups.push({ label: `Off · ${label} (${g.skills.length})`, skills: g.skills.sort(byName) });
  return groups;
}
function hydrateCatalogLocations() {
  const diskByName = new Map(scanSkillDirectories().map((s) => [s.name, s]));
  catalog = catalog.map((skill) => {
    const normalized = normalizeLocation(skill.location);
    if (normalized && fs.existsSync(normalized)) {
      return { ...skill, location: normalized };
    }
    const disk = diskByName.get(skill.name);
    return disk
      ? { ...skill, description: skill.description || disk.description, location: disk.location }
      : { ...skill, location: normalized };
  });
}
function ensureCatalog(
  skills?: Array<{ name: string; description: string; location?: string }>,
  prompt?: string
) {
  if (catalog.length > 0) {
    hydrateCatalogLocations();
    return;
  }
  const byName = new Map<string, SkillInfo>();
  if (skills) {
    for (const s of skills) {
      byName.set(s.name, {
        name: s.name,
        description: s.description,
        location: normalizeLocation(s.location ?? ""),
      });
    }
  }
  if (prompt) {
    for (const s of parseSkillsFromPrompt(prompt)) {
      if (!byName.has(s.name)) {
        byName.set(s.name, { ...s, location: normalizeLocation(s.location) });
      }
    }
  }
  for (const s of scanSkillDirectories()) {
    const existing = byName.get(s.name);
    if (!existing) {
      byName.set(s.name, s);
    } else if (!existing.location || !fs.existsSync(existing.location)) {
      byName.set(s.name, {
        ...existing,
        description: existing.description || s.description,
        location: s.location,
      });
    }
  }
  catalog = Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
}
// Stores only session-only toggles, so later directory changes still apply
// when the session is resumed.
function saveState(pi: ExtensionAPI) {
  pi.appendEntry("skill-manager-state", { overrides: Object.fromEntries(sessionOverrides) });
}

export default function (pi: ExtensionAPI) {
  function restoreFromBranch(ctx: ExtensionContext) {
    if (ctx.cwd) baseCwd = ctx.cwd;
    type Saved = { enabledNames?: string[]; overrides?: Record<string, unknown> };
    let last: Saved | undefined;
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === "custom" && entry.customType === "skill-manager-state") {
        last = entry.data as Saved;
      }
    }
    sessionOverrides = new Map();
    if (last?.overrides) {
      for (const [name, on] of Object.entries(last.overrides)) {
        if (typeof on === "boolean") sessionOverrides.set(name, on);
      }
    } else if (last?.enabledNames) {
      // Older sessions saved a full snapshot. Convert it to the differences
      // from today's directory defaults, so the effective set is unchanged.
      const snapshot = new Set(last.enabledNames);
      const defaults = defaultEnabled();
      for (const n of snapshot) if (!defaults.has(n)) sessionOverrides.set(n, true);
      for (const n of defaults) if (!snapshot.has(n)) sessionOverrides.set(n, false);
    }
    recompute();
  }
  pi.on("session_start", async (_event, ctx) => {
    restoreFromBranch(ctx);
    if (ctx.mode === "tui") {
      const layers = dirLayers().length;
      const extra = layers ? `, ${layers} dir config${layers === 1 ? "" : "s"}` : "";
      ctx.ui.notify(`Skill manager: ${enabledNames.size} enabled${extra}`, "info");
    }
  });
  pi.on("session_tree", async (_event, ctx) => {
    restoreFromBranch(ctx);
  });
  pi.on("before_agent_start", async (event, _ctx) => {
    ensureCatalog(event.systemPromptOptions?.skills, event.systemPrompt);
    // Re-read the directory configs each turn so edits made elsewhere apply.
    recompute();
    const filtered = filterPromptSkills(event.systemPrompt, enabledNames);
    return { systemPrompt: filtered };
  });

  // Only keep the skill-list command (the UI for browsing/toggling skills)
  pi.registerCommand("skill-list", {
    description: "List all skills — / search • ↑↓ navigate • Enter set on/off by directory • → view • Esc close",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") {
        ctx.ui.notify("/skill-list requires TUI mode", "error");
        return;
      }
      ensureCatalog(ctx.getSystemPromptOptions?.().skills, ctx.getSystemPrompt?.());
      await ctx.ui.custom<void>((tui, theme, _kb, done) => {
        let selected = 0;
        let mode: "list" | "detail" | "scope" = "list";
        // Directory picker for one on/off change. dirs runs from the root to cwd;
        // index === dirs.length selects the "this session only" row.
        let scope: { skill: SkillInfo; value: boolean; dirs: string[]; writable: boolean[]; index: number } | undefined;
        let flash = "";
        let detailContent = "";
        let detailSkill: SkillInfo | undefined;
        let detailScroll = 0;
        let searchMode = false;
        let searchQuery = "";
        const cache = new Map<string, string>();
        const LIST_VISIBLE = 16;
        const wrapText = (text: string, width: number) => {
          const w = Math.max(1, width);
          const words = text.trim().split(/\s+/).filter(Boolean);
          const lines: string[] = [];
          let cur = "";
          for (const word of words) {
            if (word.length > w) {
              if (cur) { lines.push(cur); cur = ""; }
              for (let i = 0; i < word.length; i += w) lines.push(word.slice(i, i + w));
            } else if (!cur) cur = word;
            else if (cur.length + 1 + word.length > w) { lines.push(cur); cur = word; }
            else cur = `${cur} ${word}`;
          }
          if (cur) lines.push(cur);
          return lines;
        };
        const readSkillContent = (skill: SkillInfo) => {
          const key = skill.location || skill.name;
          if (cache.has(key)) return cache.get(key)!;
          try { const c = fs.readFileSync(skill.location, "utf-8"); cache.set(key, c); return c; }
          catch { cache.set(key, ""); return ""; }
        };
        const filteredSkills = () => {
          const q = searchQuery.trim().toLowerCase();
          const matches = q
            ? catalog.filter((s) => s.name.toLowerCase().includes(q) || readSkillContent(s).toLowerCase().includes(q))
            : catalog;
          return groupSkills(matches).flatMap((g) => g.skills);
        };
        // Keeps the cursor on a skill after it moves to another group.
        const followSkill = (name: string) => {
          const idx = filteredSkills().findIndex((s) => s.name === name);
          if (idx >= 0) selected = idx;
        };
        const selectedSkill = () => {
          const list = filteredSkills();
          selected = Math.min(Math.max(0, selected), list.length - 1);
          return list[selected];
        };
        const renderList = (width: number) => {
          const header = [
            truncateToWidth(
              theme.fg("accent", theme.bold(searchMode ? `Search: /${searchQuery}` : "Skills — / search • ↑↓ navigate • Enter set on/off • → view/v • Esc close")),
              width
            ),
            flash ? truncateToWidth(theme.fg("warning", flash), width) : "",
          ];
          const list = filteredSkills();
          selected = Math.min(Math.max(0, selected), list.length - 1);
          const nameWidth = Math.min(32, Math.max(...catalog.map((s) => s.name.length), 0));
          // Rows mix group headers and skills; only skill rows can be selected.
          type Row = { header: string } | { skill: SkillInfo; idx: number };
          const rows: Row[] = [];
          let idx = 0;
          for (const g of groupSkills(list)) {
            rows.push({ header: g.label });
            for (const skill of g.skills) rows.push({ skill, idx: idx++ });
          }
          const selRow = Math.max(0, rows.findIndex((r) => "skill" in r && r.idx === selected));
          const maxStart = Math.max(0, rows.length - LIST_VISIBLE);
          const start = Math.min(Math.max(0, selRow - Math.floor(LIST_VISIBLE / 2)), maxStart);
          const end = Math.min(rows.length, start + LIST_VISIBLE);
          const items = rows.slice(start, end).map((row) => {
            if ("header" in row) return truncateToWidth(theme.fg("accent", `── ${row.header} `), width, "…");
            const { skill } = row;
            const prefix = row.idx === selected ? "> " : "  ";
            const status = enabledNames.has(skill.name) ? "✓" : " ";
            const name = skill.name.length > nameWidth ? `${skill.name.slice(0, nameWidth - 1)}…` : skill.name.padEnd(nameWidth);
            const oneLine = skill.description.replace(/\s+/g, " ").trim();
            return truncateToWidth(`${prefix}[${status}] ${name}  ${theme.fg("dim", oneLine)}`, width, "…");
          });
          // Every section below has a fixed line count, so the view keeps the
          // same height and the list does not move as the cursor does.
          while (items.length < LIST_VISIBLE) items.push("");
          const scrollInfo = [
            truncateToWidth(theme.fg("dim", `  ${list.length ? selected + 1 : 0} of ${list.length}${searchQuery.trim() ? ` matches for /${searchQuery}` : ""}`), width)
          ];
          const sel = list[selected];
          const DESC_LINES = 5;
          const wrapped = sel ? wrapText(sel.description, Math.max(1, width - 2)) : [];
          const desc = wrapped.slice(0, DESC_LINES);
          if (wrapped.length > DESC_LINES) desc[DESC_LINES - 1] += " …";
          while (desc.length < DESC_LINES) desc.push("");
          const source = sel ? resolveSkill(sel.name) : undefined;
          const sourceLine = source
            ? truncateToWidth(theme.fg("dim", `  ${source.value ? "on" : "off"} — set by ${source.from}`), width)
            : "";
          const descArea = [
            "",
            truncateToWidth(theme.fg("dim", "─".repeat(width)), width),
            ...desc.map((l) => truncateToWidth(theme.fg("muted", `  ${l}`), width, "…")),
            sourceLine,
          ];
          return [...header, ...items, ...scrollInfo, ...descArea];
        };
        const openScope = (skill: SkillInfo) => {
          const dirs = ancestorDirs().reverse();
          const writable = dirs.map(canWriteConfig);
          // Start on the closest writable level, or on "This session only" if none is.
          let index = dirs.length;
          for (let i = dirs.length - 1; i >= 0; i--) if (writable[i]) { index = i; break; }
          scope = { skill, value: !enabledNames.has(skill.name), dirs, writable, index };
          mode = "scope";
        };
        // Moves the picker cursor by step, skipping levels that cannot be written.
        // Index dirs.length is the "This session only" row, which is always allowed.
        const moveScope = (step: number) => {
          const s = scope!;
          for (let i = s.index + step; i >= 0 && i <= s.dirs.length; i += step) {
            if (i === s.dirs.length || s.writable[i]) { s.index = i; return; }
          }
        };
        const renderScope = (width: number) => {
          const s = scope!;
          const name = s.skill.name;
          const layers = new Map(dirLayers().map((l) => [l.dir, l]));
          const tag = (v: boolean | undefined) =>
            v === undefined ? "" : v ? theme.fg("success", "on") : theme.fg("error", "off");
          const verb = s.value ? theme.fg("success", "ON") : theme.fg("error", "OFF");
          const lines = [
            truncateToWidth(theme.fg("accent", theme.bold(`Turn `)) + verb + theme.fg("accent", theme.bold(` ${name} for…`)), width),
            truncateToWidth(theme.fg("dim", "↑ parent • ↓ child • Space flip on/off • Enter save • x clear level • Esc cancel"), width),
            "",
          ];
          s.dirs.forEach((dir, i) => {
            const layer = layers.get(dir);
            const current = layer ? dirSetting(layer, name) : undefined;
            const prefix = i === s.index ? "> " : "  ";
            const label = tildePath(dir) + (i === s.dirs.length - 1 ? " (cwd)" : "");
            if (!s.writable[i]) {
              const text = `${prefix}${label}  ${theme.fg("dim", "(read-only)")}  ${tag(current)}`;
              lines.push(truncateToWidth(theme.fg("dim", text), width, "…"));
              return;
            }
            const text = `${prefix}${label}  ${tag(current)}`;
            lines.push(truncateToWidth(i === s.index ? theme.bold(text) : text, width, "…"));
          });
          const sessionPrefix = s.index === s.dirs.length ? "> " : "  ";
          const sessionText = `${sessionPrefix}This session only  ${tag(sessionOverrides.get(name))}`;
          lines.push(truncateToWidth(s.index === s.dirs.length ? theme.bold(sessionText) : sessionText, width));
          const target = s.index < s.dirs.length
            ? `Writes ${tildePath(configFile(s.dirs[s.index]))} (applies here and in all subdirectories)`
            : "Not saved to disk";
          const now = resolveSkill(name);
          lines.push(
            "",
            truncateToWidth(theme.fg("dim", target), width),
            truncateToWidth(theme.fg("dim", `Now ${now.value ? "on" : "off"} — set by ${now.from}`), width),
          );
          return lines;
        };
        // Saves the picked level. value undefined clears that level so it inherits.
        const applyScope = (value: boolean | undefined) => {
          const s = scope!;
          const name = s.skill.name;
          const label = value === undefined ? "cleared" : value ? "on" : "off";
          if (s.index === s.dirs.length) {
            sessionOverrides.delete(name);
            // Store an override only if it differs from the directory default.
            if (value !== undefined && defaultEnabled().has(name) !== value) sessionOverrides.set(name, value);
            recompute();
            saveState(pi);
            flash = `${name}: ${label} for this session`;
          } else {
            let file: string;
            try {
              file = writeDirSetting(s.dirs[s.index], name, value);
            } catch (err) {
              flash = `Could not save: ${err instanceof Error ? err.message : String(err)}`;
              mode = "list";
              return;
            }
            // A session toggle would hide the saved directory default.
            if (sessionOverrides.delete(name)) saveState(pi);
            recompute();
            const now = resolveSkill(name);
            flash = `${name}: ${label} in ${tildePath(file)}`;
            if (value !== undefined && now.value !== value) flash += ` — but ${now.from} overrides it`;
            else if (value === undefined) flash += ` — now ${now.value ? "on" : "off"} (${now.from})`;
          }
          scope = undefined;
          mode = "list";
          followSkill(name);
        };
        const renderDetail = (width: number) => {
          const lines = detailContent.split("\n").map(l=>truncateToWidth(l, width));
          const header = [
            theme.fg("accent", theme.bold(truncateToWidth(`← Back  •  ${detailSkill?.name ?? "skill"}  •  ↑↓ scroll`, width))),
            "",
          ];
          const footer = ["", theme.fg("dim", `line ${detailScroll + 1}-${Math.min(detailScroll + 25, lines.length)} of ${lines.length}`)];
          const visible = lines.slice(detailScroll, detailScroll + 25);
          return [...header, ...visible, ...footer];
        };
        const render = (width: number) =>
          mode === "list" ? renderList(width) : mode === "scope" ? renderScope(width) : renderDetail(width);
        const handleInput = (data: string) => {
          const key = parseKey(data);
          if (mode === "scope") {
            const s = scope!;
            if (matchesKey(data, Key.up)) moveScope(-1);
            else if (matchesKey(data, Key.down)) moveScope(1);
            else if (matchesKey(data, Key.space) || matchesKey(data, Key.tab) || key === "space") s.value = !s.value;
            else if (matchesKey(data, Key.enter)) applyScope(s.value);
            else if (key === "x" || matchesKey(data, Key.delete) || matchesKey(data, Key.backspace)) applyScope(undefined);
            else if (matchesKey(data, Key.escape) || matchesKey(data, Key.left)) { scope = undefined; mode = "list"; }
            tui.requestRender();
            return;
          }
          flash = "";
          if (mode === "list") {
            if (searchMode) {
              if (matchesKey(data, Key.up)) selected = Math.max(0, selected - 1);
              else if (matchesKey(data, Key.down)) selected = Math.min(filteredSkills().length - 1, selected + 1);
              else if (matchesKey(data, Key.escape)) { searchMode = false; searchQuery = ""; selected = 0; }
              else if (matchesKey(data, Key.enter)) searchMode = false;
              else if (matchesKey(data, Key.backspace)) { searchQuery = searchQuery.slice(0, -1); selected = 0; }
              else if (key && key.length === 1) { searchQuery += key; selected = 0; }
              else if (key === "space") { searchQuery += " "; selected = 0; }
              tui.requestRender();
              return;
            }
            if (matchesKey(data, Key.up)) selected = Math.max(0, selected - 1);
            else if (matchesKey(data, Key.down)) selected = Math.min(filteredSkills().length - 1, selected + 1);
            else if (matchesKey(data, Key.slash) || key === "/") { searchMode = true; searchQuery = ""; selected = 0; }
            else if (matchesKey(data, Key.enter)) {
              const skill = selectedSkill();
              if (!skill) return;
              openScope(skill);
            } else if (matchesKey(data, Key.right) || key === "right" || key === "v") {
              const skill = selectedSkill();
              if (!skill) return;
              detailSkill = skill;
              detailContent = readSkillContent(skill) || `Error: could not read ${skill.location || "SKILL.md"}`;
              detailScroll = 0;
              mode = "detail";
            } else if (matchesKey(data, Key.escape)) {
              if (searchQuery.trim()) { searchQuery = ""; selected = 0; }
              else { done(undefined); return; }
            }
          } else {
            if (matchesKey(data, Key.left) || key === "left" || key === "v" || matchesKey(data, Key.escape)) mode = "list";
            else if (matchesKey(data, Key.up)) detailScroll = Math.max(0, detailScroll - 1);
            else if (matchesKey(data, Key.down)) {
              const lines = detailContent.split("\n");
              const max = Math.max(0, lines.length - 25);
              detailScroll = Math.min(max, detailScroll + 1);
            }
          }
          tui.requestRender();
        };
        const invalidate = () => {};
        return { render, invalidate, handleInput };
      });
    },
  });
}
