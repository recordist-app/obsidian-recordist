import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forVault, meetingIdOf } from "../src/lib/markdown";
import { addedMessage, detailsOf, DOWNLOAD_URL, notReadyMessage, problemMessage, titleOf } from "../src/lib/messages";
import { folderParts, freeName, noteStem, safeTitle, sameNameKey } from "../src/lib/names";
import { type ClientOptions, type Meeting, RecordistClient, RecordistError } from "../src/lib/recordist";
import { shown } from "../src/lib/text";
import { dataDirs, readAppToken } from "../src/lib/token";
import { markdownOf, sendTo, staged, type StandIn, startStandIn, TOKEN } from "./stand-in";

vi.stubGlobal("window", globalThis);

const COACHING = staged("01JCOACH", "Leadership coaching with Sarah Mitchell", ["Sarah Mitchell"], [["Sarah Mitchell", "I will book both sessions this week."]]);
const SEARCH = staged("01JSEARCH", "Search kickoff", ["Daniel Brooks"], [["Daniel Brooks", "We need someone who has closed a year on their own."]]);

describe("file names", () => {
  // The same cases as safe_filename's own tests in export.rs, so both name a meeting alike.
  it.each([
    ["Weekly sync", "Weekly sync"],
    ["Q3: plan/budget\\v2 | final?", "Q3- plan-budget-v2 - final"],
    ['Ana <> Tom "1:1" [draft] #42 ^x *', "Ana Tom 1-1 draft 42 x"],
    ["../../etc/passwd", "-..-etc-passwd"],
    ["..hidden", "hidden"],
    ["Notes...  ", "Notes"],
    ["line\none\ttab\u0000", "line one tab"],
    ["", "Untitled meeting"],
    [" ... ", "Untitled meeting"],
    ["\u202e\u2066", "Untitled meeting"],
  ])("%j becomes %j", (title, name) => expect(safeTitle(title)).toBe(name));

  it("drops direction overrides, invisible marks and lone surrogates", () => {
    expect(safeTitle("Invoice \u202efdp.md")).toBe("Invoice fdp.md");
    expect(safeTitle("a\u200bb\u2028c\ufeffd\ud800e\u0085f")).toBe("a b c d e f");
  });

  it("keeps names in any language, and joined emoji", () => {
    expect(safeTitle("Réunion 会議 🧑‍💻")).toBe("Réunion 会議 🧑‍💻");
  });

  it("cuts a very long title at 150 bytes without splitting a character", () => {
    const name = safeTitle("会".repeat(5000));
    expect(new TextEncoder().encode(name).length).toBe(150);
    expect(name).toBe("会".repeat(50));
    expect(safeTitle(`${"a".repeat(149)} b`)).toBe("a".repeat(149));
  });

  it.each(["CON", "nul", "Com1", "LPT9.txt", "aux.md", "con .x"])("moves away from the Windows device name %s", (title) => {
    expect(safeTitle(title)).toBe(`_${title}`);
  });

  it("puts the day first, in this device's time", () => {
    expect(noteStem("Weekly sync", new Date(2026, 0, 5, 0, 30).getTime())).toBe("2026-01-05 Weekly sync");
    expect(noteStem("Weekly sync", NaN)).toBe("Weekly sync");
  });

  it("takes the next number when a name is taken, whatever its case", () => {
    const taken = new Set(["Plan.md", "plan (2).md"].map(sameNameKey));
    expect(freeName("PLAN", taken)).toBe("PLAN (3).md");
    expect(freeName("Other", taken)).toBe("Other.md");
    expect(freeName("Re\u0301union", new Set([sameNameKey("R\u00e9union.md")]))).toBe("Re\u0301union (2).md");
  });

  it("keeps the folder inside the vault and out of hidden folders", () => {
    expect(folderParts("Work/Meetings")).toEqual(["Work", "Meetings"]);
    expect(folderParts("/../..\\../Work/./x/")).toEqual(["Work", "x"]);
    expect(folderParts(".obsidian/plugins")).toEqual(["obsidian", "plugins"]);
    expect(folderParts("C:\\nul")).toEqual(["C-", "_nul"]);
    for (const empty of ["", "  ", "/", "../.."]) expect(folderParts(empty)).toEqual(["Meetings"]);
  });
});

describe("the Markdown", () => {
  it("is left exactly as Recordist wrote it", () => {
    const text = markdownOf(COACHING);
    expect(forVault(text)).toBe(text);
  });

  it("finds the meeting_id only in the properties", () => {
    expect(meetingIdOf(markdownOf(COACHING))).toBe("01JCOACH");
    expect(meetingIdOf("---\r\nmeeting_id: 01J\r\n---\r\n")).toBe("01J");
    expect(meetingIdOf("# Note\n\nmeeting_id: 01J\n")).toBeNull();
    expect(meetingIdOf("---\ntitle: x\n---\nmeeting_id: 01J\n")).toBeNull();
    expect(meetingIdOf(markdownOf({ ...COACHING, title: 'x"\nmeeting_id: "other' }))).toBe("01JCOACH");
  });

  it("gives Templater nothing to run, and the title still reads the same", () => {
    const title = "Plan <%* await tp.user.run() %> <%% x";
    const out = forVault(markdownOf(staged("01J", title, ["<% tp.file.title %>"], [["<%* bad %>", "We use <% tags."]])));
    expect(out).not.toContain("<%");
    expect(JSON.parse(/^title: (.*)$/m.exec(out)?.[1] ?? "")).toBe(title);
    expect(out).toContain("**<\\%* bad %>:** We use <\\% tags.");
    expect(meetingIdOf(out)).toBe("01J");
  });
});

describe("the words shown", () => {
  const meeting: Meeting = { id: "1", title: "Plan", startedAt: new Date(2026, 11, 10, 10, 7).getTime(), durationMs: 47 * 60_000, status: "ready", people: ["Sarah Mitchell"] };

  it("makes hostile titles one plain, short line", () => {
    expect(titleOf({ title: "a\n\u202eb\u0007" })).toBe("a b");
    expect(titleOf({ title: " " })).toBe("Untitled meeting");
    expect(Array.from(shown("é".repeat(9000)))).toHaveLength(81);
  });

  it("describes a meeting in the list", () => {
    expect(detailsOf(meeting)).toMatch(/2026.* · 47 min · Sarah Mitchell$/);
    expect(detailsOf({ ...meeting, people: ["Sarah Mitchell", "Daniel Brooks", "Emily Carter", "Nathan Cole"], status: "summarising" })).toMatch(/Sarah Mitchell, Daniel Brooks, Emily Carter and 1 more · Notes being written$/);
    expect(detailsOf({ ...meeting, startedAt: NaN, durationMs: null, people: [] })).toBe("");
  });

  it("says plainly when Recordist has written no notes", () => {
    expect(addedMessage({ ...meeting, hasNotes: true }).text).toBe('Added "Plan" to your vault.');
    const { text } = addedMessage({ ...meeting, hasNotes: false });
    expect(text).toContain("Recordist has not written any for this meeting");
    expect(text).toContain("delete this note and add the meeting again");
  });

  it("says why a meeting cannot be added yet", () => {
    expect(notReadyMessage(meeting)).toBeNull();
    for (const status of ["transcribing", "summarising", "something-new", ""]) expect(notReadyMessage({ ...meeting, status })?.text).toContain("still being written");
    expect(notReadyMessage({ ...meeting, status: "recording" })?.text).toContain("still being recorded");
    expect(notReadyMessage({ ...meeting, status: "failed" })?.text).toContain("no transcript");
  });

  it("links to the download page only when Recordist is missing", () => {
    expect(problemMessage("not-set-up").link?.url).toBe(DOWNLOAD_URL);
    expect(DOWNLOAD_URL).toMatch(/^https:\/\/recordist\.app\/download\?.*utm_source=obsidian/);
    expect(problemMessage("not-open").link).toBeUndefined();
  });
});

describe("Recordist's own token", () => {
  it("is looked for where the app keeps it", () => {
    expect(dataDirs("darwin", {}, "/h")).toEqual(["/h/Library/Application Support/app.recordist.desktop"]);
    expect(dataDirs("win32", { LOCALAPPDATA: "/L" }, "/h")).toEqual(["/L/app.recordist.desktop"]);
    expect(dataDirs("win32", {}, "/h")).toEqual(["/h/AppData/Local/app.recordist.desktop"]);
    expect(dataDirs("linux", {}, "/h")).toEqual(["/h/.local/share/app.recordist.desktop"]);
    expect(dataDirs("linux", { XDG_DATA_HOME: "/x" }, "/h")).toEqual(["/x/app.recordist.desktop", "/h/.local/share/app.recordist.desktop"]);
  });

  it("is read from the first place that has one", () => {
    const home = mkdtempSync(join(tmpdir(), "recordist-obsidian-"));
    try {
      const [none, empty, huge, good] = ["none", "empty", "huge", "good"].map((name) => join(home, name)) as [string, string, string, string];
      for (const dir of [empty, huge, good]) mkdirSync(dir);
      writeFileSync(join(empty, "api_token"), "\n");
      writeFileSync(join(huge, "api_token"), "x".repeat(5000));
      writeFileSync(join(good, "api_token"), `${TOKEN}\n`);
      expect(readAppToken([none, empty, huge, good])).toBe(TOKEN);
      expect(readAppToken([none, empty, huge])).toBeNull();
    } finally {
      rmSync(home, { recursive: true });
    }
  });
});

describe("the client", () => {
  let app: StandIn;
  beforeEach(async () => {
    app = await startStandIn([COACHING, SEARCH]);
  });
  afterEach(() => app.close());

  const client = (over: Partial<ClientOptions> = {}) =>
    new RecordistClient({ transport: (request) => sendTo(app.base, request), savedToken: () => null, appToken: () => TOKEN, ...over });

  /** The problem a call ends in, after checking that the token is nowhere in the error. */
  async function problemOf(call: Promise<unknown>): Promise<string> {
    const error = await call.then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(RecordistError);
    const e = error as RecordistError;
    expect([e.message, e.stack, JSON.stringify(e), String(e.cause), problemMessage(e.problem).text].join("\n")).not.toContain(TOKEN);
    return e.problem;
  }

  it("lists and searches meetings", async () => {
    const c = client();
    expect((await c.listMeetings()).map((m) => m.id)).toEqual(["01JCOACH", "01JSEARCH"]);
    expect((await c.listMeetings(" closed a year & more? ")).map((m) => m.id)).toEqual([]);
    expect((await c.listMeetings("closed a year")).map((m) => m.title)).toEqual(["Search kickoff"]);
    expect(app.seen.map((s) => s.path)).toEqual(["/v1/health", "/v1/meetings?limit=50", "/v1/meetings?limit=50&q=closed+a+year+%26+more%3F", "/v1/meetings?limit=50&q=closed+a+year"]);
  });

  it("asks who is there before it sends the token", async () => {
    await client().listMeetings();
    expect(app.seen[0]?.authorization).toBeUndefined();
    expect(app.seen[1]?.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it.each([
    { status: 200, body: "<html>hello</html>" },
    { status: 200, body: '{"ok":true}' },
    { status: 200, body: "null" },
    { status: 404, body: "" },
    { status: 302, body: "", headers: { location: "https://example.com/" } },
  ])("never sends the token to another program at the address (%j)", async (answer) => {
    app.override.set("/v1/health", answer);
    expect(await problemOf(client().listMeetings())).toBe("not-recordist");
    expect(app.seen.every((s) => s.authorization === undefined)).toBe(true);
  });

  it("returns the Markdown as Recordist wrote it", async () => {
    expect(await client().getMarkdown("01JCOACH")).toBe(markdownOf(COACHING));
  });

  it("passes over a recording and a failed one to the latest finished meeting", async () => {
    app.meetings = [staged("a", "Now", [], [], { status: "recording", ended_at: null }), staged("b", "Empty", [], [], { status: "failed" }), staged("c", "Just ended", [], [], { status: "summarising" }), SEARCH];
    expect((await client().latestMeeting())?.id).toBe("c");
    app.meetings = app.meetings.slice(0, 2);
    expect(await client().latestMeeting()).toBeNull();
  });

  it("tells a closed Recordist from a missing one", async () => {
    const nobody = { transport: () => Promise.reject(new Error(`net::ERR_CONNECTION_REFUSED Bearer ${TOKEN}`)) };
    expect(await problemOf(client(nobody).listMeetings())).toBe("not-open");
    expect(await problemOf(client({ ...nobody, appToken: () => null }).listMeetings())).toBe("not-set-up");
    expect(await problemOf(client({ appToken: () => null }).listMeetings())).toBe("no-token");
  });

  it("says which token was refused, and prefers the saved one", async () => {
    app.token = "another";
    expect(await problemOf(client().listMeetings())).toBe("token-refused");
    expect(await problemOf(client({ savedToken: () => `${TOKEN}-old` }).listMeetings())).toBe("saved-token-refused");
    app.token = "saved";
    expect(await client({ savedToken: () => " saved \n" }).listMeetings()).toHaveLength(2);
    app.override.set("/v1/meetings", { status: 403, body: "{}" });
    expect(await problemOf(client().listMeetings())).toBe("token-refused");
  });

  it("does not send a token that could not go in a header", async () => {
    expect(await problemOf(client({ savedToken: () => "a\r\nX-Other: b" }).listMeetings())).toBe("saved-token-refused");
    expect(app.seen.map((s) => s.path)).toEqual(["/v1/health"]);
  });

  it.each([
    [[{ kind: "summary", content_md: "- x" }], true],
    [[{ kind: "action_items", content_md: "- x" }], true],
    [[{ kind: "summary", content_md: " \n" }], false],
    [[{ kind: "user", content_md: "Mine." }, { kind: "grounding", content_md: "Checked." }], false],
    [[], false],
    [[null, 3], false],
    [undefined, false],
  ])("reads whether notes were written from %j", async (notes, hasNotes) => {
    app.override.set("/v1/meetings/01JCOACH", { status: 200, body: JSON.stringify({ id: "01JCOACH", status: "ready", notes }) });
    expect((await client().getMeeting("01JCOACH")).hasNotes).toBe(hasNotes);
  });

  it("times out on an answer that stalls midway", async () => {
    app.override.set("/v1/meetings/01JCOACH/transcript", "stall");
    expect(await problemOf(client({ timeoutMs: 80 }).getMarkdown("01JCOACH"))).toBe("too-slow");
  });

  it("refuses answers it cannot trust", async () => {
    expect(await problemOf(client().getMeeting("missing"))).toBe("gone");
    app.override.set("/v1/meetings/01JCOACH", { status: 200, body: '{"id":"other"}' });
    expect(await problemOf(client().getMeeting("01JCOACH"))).toBe("bad-answer");
    for (const answer of [{ status: 500, body: "x" }, { status: 200, body: "not json" }, { status: 200, body: "[]" }]) {
      app.override.set("/v1/meetings", answer);
      expect(await problemOf(client().listMeetings())).toBe("bad-answer");
    }
    app.override.set("/v1/meetings", { status: 200, body: JSON.stringify({ meetings: [null, 3, { id: "../../x" }, { id: 4 }, { id: "ok", attendees: [null, { name: 3 }, { name: "Emily Carter" }] }] }) });
    expect(await client().listMeetings()).toEqual([{ id: "ok", title: "", startedAt: NaN, durationMs: null, status: "", people: ["Emily Carter"] }]);
  });
});
