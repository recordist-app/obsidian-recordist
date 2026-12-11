/**
 * A small stand-in for Obsidian, enough to run the built main.js: a vault in memory, an index that can lag behind it,
 * a recorder for notices, lists and opened notes. Its `fs` and `os` see a made-up home folder only, so the real
 * Recordist token on this device cannot be read.
 */
import * as fs from "node:fs";
import { createRequire } from "node:module";
import { join, resolve, sep } from "node:path";
import { meetingIdOf } from "../src/lib/markdown";
import { sendTo } from "./stand-in";

export class FakeEl {
  text = "";
  children: FakeEl[] = [];
  constructor(readonly tag: string, readonly href?: string) {}
  appendText(text: string) {
    this.children.push(Object.assign(new FakeEl("#text"), { text }));
  }
  createEl(tag: string, options: { text?: string; href?: string } = {}) {
    const el = Object.assign(new FakeEl(tag, options.href), { text: options.text ?? "" });
    this.children.push(el);
    return el;
  }
  createDiv(options: { text?: string } = {}) {
    return this.createEl("div", options);
  }
  get all(): string {
    return this.text + this.children.map((c) => c.all).join("");
  }
  get links(): string[] {
    return [...(this.href ? [this.href] : []), ...this.children.flatMap((c) => c.links)];
  }
}

class TAbstractFile {
  constructor(public path: string, public name: string, public parent: TFolder | null) {}
}
export class TFile extends TAbstractFile {
  content = "";
  indexed = false;
}
export class TFolder extends TAbstractFile {
  children: TAbstractFile[] = [];
}

/** Like a Mac or Windows disk, where names that differ only in case are one file. */
export class FakeVault {
  root = new TFolder("/", "", null);
  /** Files on disk that Obsidian has not noticed yet. */
  unseen = new Set<string>();
  writes: string[] = [];
  readOnly = false;

  getRoot = () => this.root;
  private at(path: string): TAbstractFile | null {
    let node: TAbstractFile = this.root;
    for (const part of path.split("/")) {
      const next: TAbstractFile | undefined = node instanceof TFolder ? node.children.find((c) => c.name.toLowerCase() === part.toLowerCase()) : undefined;
      if (!next) return null;
      node = next;
    }
    return node;
  }
  private put<T extends TAbstractFile>(path: string, make: (name: string, parent: TFolder) => T): T {
    if (this.readOnly) throw new Error("EACCES: permission denied");
    if (path !== path.normalize("NFC") || /^\/|\/\/|\/$|(^|\/)\.\.?(\/|$)/.test(path)) throw new Error(`Not a clean path: ${path}`);
    if (this.at(path) || this.unseen.has(path.toLowerCase())) throw new Error(path.endsWith(".md") ? "File already exists." : "Folder already exists.");
    const cut = path.lastIndexOf("/");
    const parent = cut < 0 ? this.root : this.at(path.slice(0, cut));
    if (!(parent instanceof TFolder)) throw new Error(`ENOENT: ${path}`);
    const node = make(path.slice(cut + 1), parent);
    parent.children.push(node);
    this.writes.push(path);
    return node;
  }
  createFolder = async (path: string) => this.put(path, (name, parent) => new TFolder(path, name, parent));
  create = async (path: string, content: string) => Object.assign(this.put(path, (name, parent) => new TFile(path, name, parent)), { content });
  cachedRead = async (file: TFile) => file.content;
  getMarkdownFiles(folder = this.root): TFile[] {
    return folder.children.flatMap((c) => (c instanceof TFolder ? this.getMarkdownFiles(c) : c instanceof TFile && c.name.endsWith(".md") ? [c] : []));
  }
  /** Obsidian's index catches up. */
  index() {
    for (const file of this.getMarkdownFiles()) file.indexed = true;
  }
  remove(path: string) {
    const file = this.at(path);
    if (file?.parent) file.parent.children = file.parent.children.filter((c) => c !== file);
  }
  /** Every note, by path. */
  get notes(): Record<string, string> {
    return Object.fromEntries(this.getMarkdownFiles().map((f) => [f.path, f.content]));
  }
}

interface Picker {
  emptyStateText: string;
  getSuggestions(query: string): Promise<unknown[]>;
  renderSuggestion(item: unknown, el: FakeEl): void;
  onChooseSuggestion(item: unknown): void;
}

interface Definition {
  name: string;
  desc: string;
  control: { type: string; key: string };
}

export interface Harness {
  vault: FakeVault;
  notices: FakeEl[];
  opened: string[];
  pickers: Picker[];
  logs: unknown[][];
  secrets: Map<string, string>;
  saved: () => unknown;
  commands: { id: string; name: string; hotkeys?: unknown }[];
  settingDefinitions: Definition[];
  /** Runs a command and waits until it has told the person something, or opened the list. */
  press: (id: string) => Promise<void>;
  settled: (before: number) => Promise<void>;
}

const SOURCE = new URL("../main.js", import.meta.url);

export async function loadPlugin(options: { base: () => string; home: string; data?: unknown; secrets?: Record<string, string>; layoutReady?: boolean; fast?: boolean }): Promise<Harness> {
  const vault = new FakeVault();
  const notices: FakeEl[] = [];
  const opened: string[] = [];
  const pickers: Picker[] = [];
  const logs: unknown[][] = [];
  const commands: (Harness["commands"][number] & { callback: () => void })[] = [];
  const secrets = new Map(Object.entries(options.secrets ?? {}));
  let data: unknown = options.data ?? null;
  let definitions: Definition[] = [];

  const app = {
    vault,
    metadataCache: { getFileCache: (file: TFile) => (file.indexed ? { frontmatter: { meeting_id: meetingIdOf(file.content) } } : null) },
    workspace: { onLayoutReady: (then: () => void) => void (options.layoutReady !== false && then()), getLeaf: () => ({ openFile: async (file: TFile) => void opened.push(file.path) }) },
    secretStorage: { getSecret: (id: string) => secrets.get(id) ?? null },
  };

  class Plugin {
    constructor(readonly app: unknown) {}
    loadData = async () => data;
    saveData = async (value: unknown) => void (data = value);
    addCommand = (command: (typeof commands)[number]) => void commands.push(command);
    addSettingTab = (tab: { getSettingDefinitions: () => Definition[] }) => void (definitions = tab.getSettingDefinitions());
  }
  class SuggestModal {
    emptyStateText = "";
    constructor(readonly app: unknown) {}
    setPlaceholder() {}
    open() {
      pickers.push(this as unknown as Picker);
    }
  }
  const obsidian = {
    Plugin,
    SuggestModal,
    PluginSettingTab: class {
      constructor(readonly app: unknown, readonly plugin: unknown) {}
    },
    Notice: class {
      constructor(content: FakeEl) {
        notices.push(content);
      }
    },
    TFile,
    TFolder,
    normalizePath: (path: string) => path.replace(/[\\/]+/g, "/").replace(/^\/+|\/+$/g, "").replace(/ /g, " ").normalize("NFC"),
    requestUrl: (request: { url: string; headers?: Record<string, string>; throw?: boolean }) => {
      if (request.throw !== false) throw new Error("The plugin must read a refusal itself.");
      return sendTo(options.base(), request);
    },
  };

  const inHome = (path: string) => {
    if (!resolve(path).startsWith(resolve(options.home) + sep)) throw new Error(`Outside the made-up home: ${path}`);
    return path;
  };
  const real = createRequire(import.meta.url);
  const require = (name: string): unknown => {
    if (name === "obsidian") return obsidian;
    if (name === "os") return { homedir: () => options.home };
    if (name === "fs") return { statSync: (p: string) => fs.statSync(inHome(p)), readFileSync: (p: string, e: "utf8") => fs.readFileSync(inHome(p), e) };
    if (name === "path") return real("node:path");
    throw new Error(`main.js asked for ${name}`);
  };
  const log = (...args: unknown[]) => void logs.push(args);
  const module = { exports: {} as { default?: new (app: unknown) => { onload: () => Promise<void> } } };
  const createFragment = (fill: (el: FakeEl) => void) => {
    const el = new FakeEl("#fragment");
    fill(el);
    return el;
  };
  const run = new Function("require", "module", "exports", "window", "createFragment", "console", "process", "fetch", fs.readFileSync(SOURCE, "utf8"));
  run(require, module, module.exports, { setTimeout: (then: () => void, ms: number) => setTimeout(then, options.fast ? ms / 50 : ms), clearTimeout }, createFragment, { log, info: log, warn: log, error: log, debug: log }, { platform: "darwin", env: {} }, undefined);
  if (!module.exports.default) throw new Error("main.js has no default export");
  await new module.exports.default(app).onload();

  const settled = async (before: number) => {
    const end = Date.now() + 3_000;
    while (notices.length + pickers.length <= before) {
      if (Date.now() > end) throw new Error("Nothing was shown.");
      await new Promise((r) => setTimeout(r, 2));
    }
  };
  return {
    vault, notices, opened, pickers, logs, secrets, commands, settled,
    saved: () => data,
    settingDefinitions: definitions,
    press: async (id) => {
      const before = notices.length + pickers.length;
      const command = commands.find((c) => c.id === id);
      if (!command) throw new Error(`No command ${id}`);
      command.callback();
      await settled(before);
    },
  };
}

/** A made-up home folder, with Recordist's token in it when one is given. */
export function homeWith(dir: string, token: string | null): string {
  const folder = join(dir, "Library", "Application Support", "app.recordist.desktop");
  fs.mkdirSync(folder, { recursive: true });
  if (token) fs.writeFileSync(join(folder, "api_token"), `${token}\n`);
  return dir;
}
