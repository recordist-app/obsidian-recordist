import { oneLine } from "./text";

export const DEFAULT_FOLDER = "Meetings";
const UNTITLED = "Untitled meeting";
const MAX_BYTES = 150;

/** Names Windows keeps for devices, with or without an extension. A vault may be synced to Windows from anywhere. */
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])\s*(\..*)?$/i;

function cutToBytes(text: string, max: number): string {
  const encoder = new TextEncoder();
  let bytes = 0;
  let out = "";
  for (const char of text) {
    bytes += encoder.encode(char).length;
    if (bytes > max) break;
    out += char;
  }
  return out;
}

/** A file or folder name that works on macOS, Windows and Linux and as an Obsidian link, or "" when nothing is left. The rules are those of Recordist's own Markdown export. */
function safeName(text: string): string {
  const mapped = text.replace(/[/\\:|]/g, "-").replace(/[*?"<>#^[\]]/g, " ");
  const name = cutToBytes(oneLine(mapped).replace(/^[. ]+/, ""), MAX_BYTES).replace(/[. ]+$/, "");
  return RESERVED.test(name) ? `_${name}` : name;
}

export const safeTitle = (title: string): string => safeName(title) || UNTITLED;

/** "2026-12-10 Title", the day the meeting started where this device is: the note's name without its extension. */
export function noteStem(title: string, startedAt: number): string {
  const day = new Date(startedAt);
  if (Number.isNaN(day.getTime())) return safeTitle(title);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())} ${safeTitle(title)}`;
}

/** The folder setting as folder names inside the vault. "..", hidden folders and characters a file system refuses never get through. */
export function folderParts(setting: string): string[] {
  const parts = setting.split(/[/\\]+/).map(safeName).filter(Boolean);
  return parts.length > 0 ? parts : [DEFAULT_FOLDER];
}

/** How two names are compared: macOS and Windows treat "Notes.md" and "notes.md" as one file. */
export const sameNameKey = (name: string): string => name.normalize("NFC").toLowerCase();

/** The first free name: "Title.md", then "Title (2).md" and so on. `taken` holds sameNameKey values. */
export function freeName(stem: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${stem}.md` : `${stem} (${n}).md`;
    if (!taken.has(sameNameKey(name))) return name;
  }
}
