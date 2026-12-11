import { type App, normalizePath, TFile, TFolder } from "obsidian";
import { meetingIdOf } from "./lib/markdown";
import { folderParts, freeName, sameNameKey } from "./lib/names";

/** The vault could not take the note. `folder` is the one from the settings. */
export class VaultError extends Error {
  readonly folder: string;
  constructor(folder: string) {
    super("The note could not be written.");
    this.name = "VaultError";
    this.folder = folder;
  }
}

const alreadyExists = (error: unknown): boolean => error instanceof Error && /already exists/i.test(error.message);

const childNamed = (folder: TFolder, name: string) => folder.children.find((child) => sameNameKey(child.name) === sameNameKey(name));

/** Obsidian had not finished reading the vault, so nobody could say whether the meeting is already in it. */
export class VaultNotReadError extends Error {
  constructor() {
    super("Obsidian is still reading the vault.");
    this.name = "VaultNotReadError";
  }
}

const LOOK_EVERY_MS = 100;
const LOOKS = 50;
/** A few notes Obsidian has not indexed, such as one added a moment ago, are quicker to read than to wait for. */
const FEW = 20;

const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** Until the layout is ready, Obsidian is still listing the vault's files. */
async function listed(app: App): Promise<void> {
  const ready = new Promise<true>((resolve) => app.workspace.onLayoutReady(() => resolve(true)));
  if (!(await Promise.race([ready, pause(LOOK_EVERY_MS * LOOKS)]))) throw new VaultNotReadError();
}

/**
 * The note in this vault whose `meeting_id` property is that meeting, wherever it has been moved or renamed to. "None"
 * is said only once every note has been looked at: until Obsidian's index covers the vault this waits, for a few
 * seconds at most, and then gives up with VaultNotReadError.
 */
export async function findMeetingNote(app: App, meetingId: string): Promise<TFile | null> {
  await listed(app);
  for (let look = 0; look < LOOKS; look++) {
    const unread: TFile[] = [];
    for (const file of app.vault.getMarkdownFiles()) {
      const cache = app.metadataCache.getFileCache(file);
      if (!cache) unread.push(file);
      else if (cache.frontmatter?.meeting_id === meetingId) return file;
    }
    if (unread.length <= FEW) {
      for (const file of unread) {
        if (meetingIdOf(await app.vault.cachedRead(file)) === meetingId) return file;
      }
      return null;
    }
    await pause(LOOK_EVERY_MS);
  }
  throw new VaultNotReadError();
}

async function openFolder(app: App, parts: string[]): Promise<TFolder> {
  let folder = app.vault.getRoot();
  for (const part of parts) {
    const child = childNamed(folder, part);
    if (child instanceof TFolder) folder = child;
    else folder = await app.vault.createFolder(normalizePath(`${folder.path}/${part}`));
  }
  return folder;
}

/** Writes a new note and never touches one that is there: a taken name gets " (2)", " (3)" and so on. */
export async function createNote(app: App, folderSetting: string, stem: string, markdown: string): Promise<TFile> {
  const parts = folderParts(folderSetting);
  try {
    const folder = await openFolder(app, parts);
    const taken = new Set(folder.children.map((child) => sameNameKey(child.name)));
    for (let tries = 0; tries < 100; tries++) {
      const name = freeName(stem, taken);
      try {
        return await app.vault.create(normalizePath(`${folder.path}/${name}`), markdown);
      } catch (error) {
        // On disk but not in Obsidian's index yet: the next number.
        if (!alreadyExists(error)) throw error;
        taken.add(sameNameKey(name));
      }
    }
  } catch {
    // Reported below in the person's terms.
  }
  throw new VaultError(parts.join("/"));
}
