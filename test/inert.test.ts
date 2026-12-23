/** What a hostile name, title or line can do once its meeting is in a vault: nothing. Read back with a real Markdown parser. */
import { HtmlRenderer, type Node, Parser } from "commonmark";
import { describe, expect, it } from "vitest";
import { forVault, meetingIdOf } from "../src/lib/markdown";
import { markdownOf, staged } from "./stand-in";

const bodyOf = (markdown: string) => markdown.slice(markdown.indexOf("\n---\n", 4) + 5);

/** The words a reader sees, and everything in the text that is more than words. */
function read(markdown: string): { words: string; active: string[] } {
  const active: string[] = [];
  let words = "";
  const walker = new Parser().parse(markdown).walker();
  for (let event = walker.next(); event; event = walker.next()) {
    const node: Node = event.node;
    if (!event.entering) continue;
    if (node.type === "text" || node.type === "code") words += node.literal ?? "";
    if (node.type === "softbreak" || node.type === "paragraph") words += "\n";
    if (["image", "html_inline", "html_block", "code_block"].includes(node.type)) active.push(node.type);
    if (node.type === "code" && !/^[a-z\d][\w .-]*$/i.test(node.literal ?? "")) active.push(`code ${node.literal}`);
    if (node.type === "link" && !/^(https?:\/\/|mailto:)/i.test(node.destination ?? "")) active.push(`link ${node.destination}`);
  }
  return { words: words.trim(), active };
}

/** Marks of Obsidian's and Templater's own, which a CommonMark parser does not know. */
const OWN_MARKS = /<%|%%|!\[|(?:^|[^\\])(?:\\\\)*`\s*\$?=|\b(?!https?:)[a-z][a-z\d+.-]*:\/\/|javascript:|~~~/i;

const HOSTILE = [
  "![](https://host/p.gif)",
  "![a][b]",
  "![[Private note]]",
  '<iframe src="https://host/"></iframe>',
  "<img src=x onerror=alert(1)>",
  "</div><!-- gone",
  "<?php x ?>",
  "<javascript:alert(1)>",
  "<obsidian://open?vault=x>",
  "`= this.file.path`",
  "`$= dv.pages()`",
  "` = 1`",
  "``= 1``",
  "```dataviewjs",
  "```query",
  "~~~dataviewjs",
  "%% hidden",
  "a %%%% b",
  "[open](javascript:alert(1))",
  "[open]( JaVaScRiPt:alert(1))",
  "[open](<javascript:alert(1)>)",
  "[open](&#106;avascript:alert(1))",
  "[open](obsidian://open?vault=x)",
  "[open](file:///etc/passwd)",
  "obsidian://advanced-uri?x",
  "$\\href{javascript:alert(1)}{x}$",
  "<%* await tp.user.run() %>",
  "<%% x",
];

/** CommonMark drops the backslash of an escape and reads an entity as its character. Both were so before the plugin touched the text. */
const asRead = (text: string) => text.replace(/\\([!-/:-@[-`{-~])/g, "$1").replace("&#106;", "j");

describe.each(HOSTILE)("%j", (hostile) => {
  it("is plain words as a speaker's name", () => {
    const text = bodyOf(forVault(markdownOf(staged("01J", "Plan", [hostile], [[hostile, "Hello."]]))));
    expect(read(text).active).toEqual([]);
    expect(text).not.toMatch(OWN_MARKS);
    // A "*" in a name meets the label's own bold marks, as it did before.
    const bare = (words: string) => words.replaceAll("*", "");
    expect(bare(read(text).words)).toContain(bare(`[00:00:00] ${asRead(hostile)}: Hello.`));
  });

  it("is plain words in a transcript line, and hides no line after it", () => {
    const text = bodyOf(forVault(markdownOf(staged("01J", "Plan", [], [["Sarah Mitchell", hostile], ["Daniel Brooks", "The next line."]]))));
    expect(read(text).active).toEqual([]);
    expect(text).not.toMatch(OWN_MARKS);
    expect(read(text).words).toContain(`Sarah Mitchell: ${asRead(hostile)}`);
    expect(read(text).words).toContain("Daniel Brooks: The next line.");
  });

  it("is plain words at the start of a line in the notes", () => {
    const text = bodyOf(forVault(markdownOf(staged("01J", "Plan", [], [], { summary: `${hostile}\n\n- ${hostile}\n\nAfter.` }))));
    expect(read(text).active).toEqual([]);
    expect(text).not.toMatch(OWN_MARKS);
    expect(read(text).words).toContain("After.");
  });

  it("stays a quoted value in the properties as a title, and leaves the body alone", () => {
    const plain = markdownOf(staged("01J", "Plan", [], [["Sarah Mitchell", "Hello."]]));
    const out = forVault(markdownOf(staged("01J", hostile, [hostile], [["Sarah Mitchell", "Hello."]])));
    expect(JSON.parse(/^title: (.*)$/m.exec(out)?.[1] ?? "")).toBe(hostile);
    expect(JSON.parse(/^ {2}- (.*)$/m.exec(out)?.[1] ?? "")).toBe(hostile);
    expect(out).not.toContain("<%");
    expect(meetingIdOf(out)).toBe("01J");
    expect(bodyOf(out)).toBe(bodyOf(plain));
  });
});

describe("the plain text", () => {
  it("cannot be made active again by a backslash already there", () => {
    for (const hostile of HOSTILE) {
      for (const before of ["\\", "\\\\", "\\\\\\", "`", "`\\", "!", "<", "]", "%", "~"]) {
        const text = forVault(`${before}${hostile} and ${before}${hostile}`);
        expect(read(text).active, text).toEqual([]);
        expect(text).not.toMatch(/<%|%%/);
      }
    }
  });

  it("holds for thousands of random mixtures", () => {
    const pieces = [...HOSTILE, "\\", "`", "``", "!", "[", "]", "(", ")", "<", ">", "%", "~", "=", "$=", ":", "a", " ", "\n", "\n\n", "javascript:x", "img", "https://ok.example/", "`npm ci`", "[ok](https://ok.example/)"];
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 5000; i++) {
      const source = Array.from({ length: 1 + next(9) }, () => pieces[next(pieces.length)]).join("");
      const text = forVault(source);
      expect(read(text).active, JSON.stringify([source, text])).toEqual([]);
      expect(text, JSON.stringify(source)).not.toMatch(/<%|%%|~~~/);
    }
  });

  it("stays quick on a very long line", () => {
    const start = Date.now();
    for (const unit of ["a", "`a", "<", "![", "](", "\\", "%"]) forVault(unit.repeat(200_000));
    expect(Date.now() - start).toBeLessThan(2_000);
  });

  it("keeps everything Recordist writes itself, character for character", () => {
    const own = [
      "> Notes are drafts.\n\n> Reviewed by you on 2026-12-10 11:02.",
      "## Action items\n\n- [ ] Send the plan (You, Friday)\n- [x] Book the room",
      "- Audio SHA-256, audio/mic.wav: `9f86d081` (1024 bytes, recorded 2026-12-10 10:55).",
      "  - 2026-12-10 11:00 · Ollama · qwen3:8b (these notes)",
      "- [00:01:04] pricing",
      "[00:00:02] **Sarah Mitchell:** It is 5 < 6, a 20% rise, $40, R&D: yes! [laughs] (edited)",
      "_Nothing noted._\n\n*Check these against the transcript.*",
      "See https://example.com/a?b=1, [the plan](https://example.com) and `npm ci`.",
    ].join("\n\n");
    expect(forVault(own)).toBe(own);
    expect(new HtmlRenderer().render(new Parser().parse(forVault(own)))).toContain("<strong>Sarah Mitchell:</strong>");
  });
});

describe("names as Recordist's desktop export escapes them", () => {
  /** The transcript lines export.rs writes for hostile names, as its test names_from_an_invitation_read_as_written expects. */
  const DESKTOP = [
    String.raw`[00:00] **Ana \[\[Lopez\]\]:** Hello.`,
    String.raw`[00:01] **R\&D \| Q4:** Q4 numbers.`,
    String.raw`[00:02] **\#launch:** Ship it.`,
    `[00:03] **Tom: "the boss":** Fine.`,
    String.raw`[00:04] **\*bold\*:** Yes.`,
    String.raw`[00:05] **\- Ana:** Agreed.`,
    String.raw`[00:06] **\!\[x\](https://evil.example/p.gif):** Hi.`,
    String.raw`[00:07] **\<\%\* tp.user.run() \%\>:** See !\[](https://evil.example/p.gif) and [open]\(obsidian\://open?vault=x).`,
  ].join("\n\n");

  it("reach the vault as they are", () => {
    expect(forVault(DESKTOP)).toBe(DESKTOP);
  });

  it("read as written, with nothing active and no link, tag or bold of their own", () => {
    const { words, active } = read(DESKTOP);
    expect(active).toEqual([]);
    expect(DESKTOP).not.toMatch(OWN_MARKS);
    for (const name of ["Ana [[Lopez]]", "R&D | Q4", "#launch", 'Tom: "the boss"', "*bold*", "- Ana", "![x](https://evil.example/p.gif)", "<%* tp.user.run() %>"]) {
      expect(words).toContain(`${name}:`);
    }
    const html = new HtmlRenderer().render(new Parser().parse(DESKTOP));
    expect(html).not.toMatch(/<(em|img|ul|li|a href="obsidian)/);
    expect(html).toContain("<strong>*bold*:</strong>");
  });
});
