/** The properties block at the top of a note, without its fences, or null. */
function properties(markdown: string): { text: string; end: number } | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/.exec(markdown);
  return match ? { text: match[1] ?? "", end: match[0].length } : null;
}

/** The `meeting_id` property Recordist writes in its Markdown, read from the text of a note. */
export function meetingIdOf(markdown: string): string | null {
  const value = /^meeting_id:[ \t]*(.+?)[ \t]*$/m.exec(properties(markdown)?.text ?? "")?.[1];
  return value?.replace(/^(["'])(.*)\1$/, "$2") || null;
}

/**
 * What Markdown, Obsidian or a common plugin would load, run, hide or link, matched left to right. An escape that is
 * already there is matched first and kept, so a backslash added here can never undo one.
 */
const ACTIVE = new RegExp(
  [
    /\\?<%+/, // Templater, which reads "<%" even after a backslash
    /\\?%{2,}/, // an Obsidian comment, which hides what follows
    /\\?!\[\[?/, // an image or an embed, loaded as soon as the note opens
    /\\?~{3,}/, // the other fence for a code block
    /\\[!-/:-@[-`{-~]/, // an escape already in the text
    /`[a-z\d][\w .-]{0,127}`(?!`)/, // plain inline code, such as the SHA-256 in Recordist's own Record section: kept
    /<(?=[a-z/!?])/, // an HTML tag or comment
    /`/, // any other code: inline Dataview, and blocks such as dataviewjs and query
    /\][(:](?!\s*(?:https?:\/\/|mailto:))/, // a link to anything but a web page or an email address
    /(?:[a-z][a-z\d+.-]{0,30}:\/\/|javascript:)/, // an address that opens another app, or runs
  ]
    .map((part) => part.source)
    .join("|"),
  "gi",
);

function inert(found: string): string {
  if (/^\\?<%/.test(found)) return found.replaceAll("%", "\\%");
  if (/^\\?(%%|~~~)/.test(found)) return found.replace("\\", "").replace(/./g, "\\$&");
  if (/^\\?!\[/.test(found)) return found.replaceAll("[", "\\[");
  if (found.startsWith("\\") || /^`.+`$/.test(found) || /^https?:/i.test(found)) return found;
  if (found.startsWith("]")) return `]\\${found.slice(1)}`;
  if (/^[a-z]/i.test(found)) return found.replace(":", "\\:");
  return found.replace(/[<`]/g, "\\$&");
}

/**
 * Recordist's Markdown as the vault gets it. Speaker names and the words said can be anyone's, so outside the
 * properties whatever could act is escaped and reads as the plain words it is. Inside the properties, where every value
 * is quoted, only Templater would run anything: there "<%" is written as the same character's YAML escape.
 */
export function forVault(markdown: string): string {
  const end = properties(markdown)?.end ?? 0;
  return markdown.slice(0, end).replaceAll("<%", "\\u003c%") + markdown.slice(end).replace(ACTIVE, inert);
}
