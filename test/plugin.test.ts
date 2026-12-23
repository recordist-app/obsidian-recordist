/** The built main.js, run from the command to the note. `npm test` builds it first. */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeEl, type Harness, homeWith, loadPlugin } from "./obsidian-mock";
import { markdownOf, staged, type StandIn, startStandIn, TOKEN } from "./stand-in";

const COACHING = staged("01JCOACH", "Leadership coaching with Sarah Mitchell", ["Sarah Mitchell"], [["Sarah Mitchell", "I will book both sessions this week."]]);
const SEARCH = staged("01JSEARCH", "Search kickoff", ["Daniel Brooks"], [["Daniel Brooks", "We need someone who has closed a year on their own."]]);
const COACHING_NOTE = "Meetings/2026-12-10 Leadership coaching with Sarah Mitchell.md";

let app: StandIn;
let home: string;
let obsidian: Harness;

const load = async (options: { data?: unknown; secrets?: Record<string, string>; token?: string | null; layoutReady?: boolean; fast?: boolean } = {}) => {
  homeWith(home, options.token === undefined ? TOKEN : options.token);
  obsidian = await loadPlugin({ base: () => app.base, home, ...options });
};
const said = () => obsidian.notices.at(-1)?.all ?? "";

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "recordist-obsidian-home-"));
  app = await startStandIn([COACHING, SEARCH]);
});

afterEach(async () => {
  // After every scenario: the token is in no note, file name, notice, log or saved setting, and nothing was logged.
  const out = JSON.stringify([obsidian.vault.notes, obsidian.vault.writes, obsidian.notices.map((n) => [n.all, n.links]), obsidian.logs, obsidian.saved(), obsidian.pickers.map((p) => p.emptyStateText)]);
  expect(out).not.toContain(TOKEN);
  expect(obsidian.logs).toEqual([]);
  await app.close();
  rmSync(home, { recursive: true });
});

describe("Add the latest meeting", () => {
  it("writes Recordist's Markdown to a new note and opens it", async () => {
    await load();
    await obsidian.press("add-latest-meeting");
    expect(obsidian.vault.notes).toEqual({ [COACHING_NOTE]: markdownOf(COACHING) });
    expect(obsidian.opened).toEqual([COACHING_NOTE]);
    expect(said()).toBe('Added "Leadership coaching with Sarah Mitchell" to your vault.');
  });

  it("opens the note that is there the second time, moved, renamed and edited, and leaves it alone", async () => {
    await load();
    await obsidian.press("add-latest-meeting");
    const note = obsidian.vault.getMarkdownFiles()[0]!;
    note.path = "Clients/Sarah.md";
    note.content += "\nMy own line.\n";
    const before = note.content;
    obsidian.vault.index();
    await obsidian.press("add-latest-meeting");
    expect(obsidian.vault.getMarkdownFiles()).toHaveLength(1);
    expect(note.content).toBe(before);
    expect(obsidian.opened.at(-1)).toBe("Clients/Sarah.md");
    expect(said()).toContain("already in this vault");
  });

  it("makes one note when pressed twice at once, before Obsidian has indexed the first", async () => {
    await load();
    const first = obsidian.press("add-latest-meeting");
    await obsidian.press("add-latest-meeting");
    await first;
    await obsidian.settled(1);
    expect(Object.keys(obsidian.vault.notes)).toEqual([COACHING_NOTE]);
    expect(obsidian.notices).toHaveLength(2);
  });

  it("adds a ready meeting that has no written notes and says so, then brings the notes in once the note is deleted", async () => {
    app.meetings = [{ ...COACHING, summary: null }];
    await load();
    await obsidian.press("add-latest-meeting");
    expect(obsidian.vault.notes[COACHING_NOTE]).toContain("**Sarah Mitchell:** I will book both sessions this week.");
    expect(said()).toContain("without written notes, because Recordist has not written any");
    app.meetings = [COACHING];
    obsidian.vault.index();
    await obsidian.press("add-latest-meeting");
    expect(said()).toContain("already in this vault");
    obsidian.vault.remove(COACHING_NOTE);
    await obsidian.press("add-latest-meeting");
    expect(obsidian.vault.notes).toEqual({ [COACHING_NOTE]: markdownOf(COACHING) });
    expect(said()).toBe('Added "Leadership coaching with Sarah Mitchell" to your vault.');
  });

  describe("just after Obsidian opens", () => {
    /** A vault of many notes, none indexed, with the meeting in one that was moved and renamed. */
    const fill = async () => {
      await obsidian.vault.createFolder("Clients");
      for (let i = 0; i < 60; i++) await obsidian.vault.create(`Clients/${i}.md`, i === 59 ? markdownOf(COACHING) : "x");
      obsidian.vault.writes = [];
    };

    it("waits for the index and finds the moved note", async () => {
      await load();
      await fill();
      setTimeout(() => obsidian.vault.index(), 250);
      await obsidian.press("add-latest-meeting");
      expect(said()).toContain("already in this vault");
      expect(obsidian.opened).toEqual(["Clients/59.md"]);
      expect(obsidian.vault.writes).toEqual([]);
    });

    it.each([{ layoutReady: true }, { layoutReady: false }])("gives up after a few seconds and writes nothing (%j)", async (state) => {
      await load({ ...state, fast: true });
      await fill();
      if (!state.layoutReady) obsidian.vault.index();
      await obsidian.press("add-latest-meeting");
      expect(said()).toBe("Obsidian is still reading this vault, so nothing was added. Try again in a moment.");
      expect(obsidian.vault.writes).toEqual([]);
      expect(obsidian.opened).toEqual([]);
    });

    it("reads the last few unindexed notes itself, wherever they are", async () => {
      await load();
      await fill();
      for (const file of obsidian.vault.getMarkdownFiles()) file.indexed = file.name !== "59.md";
      await obsidian.press("add-latest-meeting");
      expect(obsidian.opened).toEqual(["Clients/59.md"]);
    });
  });

  it("never replaces another note of the same name, seen by Obsidian or not", async () => {
    await load();
    await obsidian.vault.createFolder("Meetings");
    await obsidian.vault.create(COACHING_NOTE.toUpperCase().replace("MEETINGS/", "Meetings/").replace(".MD", ".md"), "mine");
    obsidian.vault.unseen.add(COACHING_NOTE.replace(".md", " (2).md").toLowerCase());
    obsidian.vault.index();
    await obsidian.press("add-latest-meeting");
    expect(Object.keys(obsidian.vault.notes)).toContain(COACHING_NOTE.replace(".md", " (3).md"));
    expect(Object.values(obsidian.vault.notes)).toContain("mine");
  });

  it.each(["transcribing", "summarising"])("writes nothing while the notes are being written (%s)", async (status) => {
    app.meetings = [{ ...COACHING, status }, SEARCH];
    await load();
    await obsidian.press("add-latest-meeting");
    expect(obsidian.vault.writes).toEqual([]);
    expect(obsidian.opened).toEqual([]);
    expect(said()).toContain("still being written");
  });

  it("writes nothing from an answer that is not this meeting's Markdown", async () => {
    await load();
    for (const body of ["<html></html>", markdownOf(SEARCH), ""]) {
      app.override.set("/v1/meetings/01JCOACH/transcript", { status: 200, body });
      await obsidian.press("add-latest-meeting");
      expect(said()).toContain("could not hand over");
    }
    expect(obsidian.vault.writes).toEqual([]);
  });

  it("says when there is nothing to add", async () => {
    app.meetings = [];
    await load();
    await obsidian.press("add-latest-meeting");
    expect(said()).toContain("no finished meetings");
  });

  it("keeps a hostile title inside the folder, short, plain and inert", async () => {
    const title = `../../.obsidian/plugins/x\\..‮\u0000<%* bad() %>[[y]]<img src=x>${"z".repeat(4000)}`;
    app.meetings = [staged("01JBAD", title, ["<%* bad() %>"], [["<%* bad() %>", "Hello."]])];
    await load();
    await obsidian.press("add-latest-meeting");
    const [[path, text]] = Object.entries(obsidian.vault.notes) as [[string, string]];
    expect(path).toMatch(/^Meetings\/2026-12-10 [^/\\:*?"<>|#^[\]\p{Cc}\p{Cf}]+\.md$/u);
    expect(new TextEncoder().encode(path.slice("Meetings/".length)).length).toBeLessThan(200);
    expect(text).not.toContain("<%");
    expect(said().length).toBeLessThan(140);
  });
});

describe("Add a meeting", () => {
  it("searches the words said, and adds the one chosen", async () => {
    await load();
    await obsidian.press("add-meeting");
    const picker = obsidian.pickers[0]!;
    expect(await picker.getSuggestions("")).toHaveLength(2);
    const found = await picker.getSuggestions("closed a year");
    expect(found).toHaveLength(1);
    const row = new FakeEl("div");
    picker.renderSuggestion(found[0], row);
    expect(row.children.map((c) => [c.tag, c.text])).toEqual([["div", "Search kickoff"], ["small", expect.stringContaining("47 min · Daniel Brooks")]]);
    picker.onChooseSuggestion(found[0]);
    await obsidian.settled(1);
    expect(obsidian.vault.notes).toEqual({ "Meetings/2026-12-10 Search kickoff.md": markdownOf(SEARCH) });
    expect(obsidian.opened).toEqual(["Meetings/2026-12-10 Search kickoff.md"]);
  });

  it("sends one search for a burst of typing, and shows its answer every time", async () => {
    await load();
    await obsidian.press("add-meeting");
    const picker = obsidian.pickers[0]!;
    const answers = await Promise.all(["s", "se", "search"].map((q) => picker.getSuggestions(q)));
    expect(answers.map((a) => a.length)).toEqual([1, 1, 1]);
    expect(app.seen.filter((s) => s.path.includes("q="))).toHaveLength(1);
  });

  it("looks at the meeting again when it is chosen", async () => {
    await load();
    await obsidian.press("add-meeting");
    const [first] = await obsidian.pickers[0]!.getSuggestions("");
    app.meetings = [{ ...COACHING, status: "summarising" }];
    obsidian.pickers[0]!.onChooseSuggestion(first);
    await obsidian.settled(1);
    expect(said()).toContain("still being written");
    expect(obsidian.vault.writes).toEqual([]);
  });

  it("says so in the list when Recordist closes while it is open", async () => {
    await load();
    await obsidian.press("add-meeting");
    const picker = obsidian.pickers[0]!;
    expect(await picker.getSuggestions("nothing like this")).toEqual([]);
    expect(picker.emptyStateText).toBe("No meetings match.");
    await app.close();
    expect(await picker.getSuggestions("search")).toEqual([]);
    expect(picker.emptyStateText).toBe("Recordist is not open. Open it, then try again.");
  });
});

describe("when Recordist cannot be reached", () => {
  it.each(["add-meeting", "add-latest-meeting"])("%s says it is closed, missing or refusing, and writes nothing", async (id) => {
    await load();
    app.token = "another";
    await obsidian.press(id);
    expect(said()).toContain("did not accept its access token");
    await app.close();
    await obsidian.press(id);
    expect(said()).toBe("Recordist is not open. Open it, then try again.");
    rmSync(join(home, "Library"), { recursive: true });
    await obsidian.press(id);
    expect(said()).toContain("has not been opened on this device yet");
    expect(obsidian.notices.at(-1)?.links).toEqual(["https://recordist.app/download?from=obsidian&utm_source=obsidian"]);
    expect(obsidian.pickers).toEqual([]);
    expect(obsidian.vault.writes).toEqual([]);
  });

  it("says so when the vault cannot be written", async () => {
    await load();
    obsidian.vault.readOnly = true;
    await obsidian.press("add-latest-meeting");
    expect(said()).toContain('could not be written in "Meetings"');
  });
});

describe("settings and release files", () => {
  it("uses the folder from the settings, inside the vault, whatever it holds", async () => {
    await load({ data: { folder: "../Work//Calls/" } });
    await obsidian.vault.createFolder("work");
    await obsidian.press("add-latest-meeting");
    expect(Object.keys(obsidian.vault.notes)).toEqual(["work/Calls/2026-12-10 Leadership coaching with Sarah Mitchell.md"]);
  });

  it("uses a saved token by its name, and Recordist's own when this device has no such secret", async () => {
    app.token = "saved-token";
    await load({ data: { tokenSecret: "recordist" }, secrets: { recordist: "saved-token" } });
    await obsidian.press("add-latest-meeting");
    expect(said()).toContain("Added");
    expect(JSON.stringify([obsidian.saved(), obsidian.vault.notes])).not.toContain("saved-token");
    app.token = TOKEN;
    obsidian.secrets.clear();
    await obsidian.press("add-latest-meeting");
    expect(said()).toContain("already in this vault");
  });

  it("does nothing until a command is pressed", async () => {
    await load();
    await new Promise((r) => setTimeout(r, 50));
    expect(app.seen).toEqual([]);
    expect(obsidian.vault.writes).toEqual([]);
  });

  it("keeps Obsidian's rules for commands, settings and the manifest", async () => {
    await load();
    const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
    const versions = JSON.parse(readFileSync("versions.json", "utf8"));
    expect(obsidian.commands.map(({ id, name }) => [id, name])).toEqual([["add-meeting", "Add a meeting"], ["add-latest-meeting", "Add the latest meeting"]]);
    for (const command of obsidian.commands) {
      expect(command.id).not.toContain(manifest.id);
      expect(command.hotkeys).toBeUndefined();
    }
    expect(obsidian.settingDefinitions.map((d) => [d.control.type, d.control.key])).toEqual([["text", "folder"], ["secret", "tokenSecret"]]);
    expect(manifest.id).not.toContain("obsidian");
    expect(manifest.description.length).toBeLessThanOrEqual(250);
    expect(manifest.description).toMatch(/^Add [\x20-\x7e]+\.$/);
    expect(manifest.isDesktopOnly).toBe(true);
    // Every version ever released keeps its line, so an older Obsidian is offered the last one it can run.
    expect(versions[manifest.version]).toBe(manifest.minAppVersion);
    expect(Object.keys(versions)).toEqual(["0.1.0", "0.1.1"]);
    expect(JSON.parse(readFileSync("package.json", "utf8")).version).toBe(manifest.version);
  });

  it("keeps the house rules for every word a person reads, and for the code that ships", () => {
    const files = ["README.md", "manifest.json", "src/lib/messages.ts", "src/settings.ts", "src/picker.ts", "src/main.ts"].map((f) => readFileSync(f, "utf8").replace(/^\s*(\/\*\*|\*|\/\/).*$/gm, ""));
    for (const text of files) {
      expect(text).not.toMatch(/[–—]/);
      expect(text).not.toMatch(/\b(laptop|computer|machine|recorder|notetaker|compliant|confidential)\b/i);
      expect(text).not.toMatch(/[a-z]!(\s|"|$)/m);
    }
    const built = readFileSync("main.js", "utf8");
    expect(built).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|\beval\(|new Function|\bfetch\(|XMLHttpRequest|console\./);
    expect(built.match(/https?:\/\/[^\s"'`)]+/g)?.filter((u) => !/^http:\/\/127\.0\.0\.1:47321|^https:\/\/recordist\.app\//.test(u))).toEqual([]);
  });
});
