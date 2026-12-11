import type { Meeting, MeetingWithNotes, Problem } from "./recordist";
import { shown } from "./text";

/** `from` is the tag recordist.app counts for this plugin's listing. It is the same for everyone. */
export const DOWNLOAD_URL = "https://recordist.app/download?from=obsidian&utm_source=obsidian";

export interface Message {
  text: string;
  link?: { text: string; url: string };
  /** Stays on screen longer. */
  long?: boolean;
}

const PROBLEMS: Record<Problem, Message> = {
  "not-set-up": {
    text: "Recordist has not been opened on this device yet. Install it, open it once, then try again.",
    link: { text: "Get Recordist", url: DOWNLOAD_URL },
  },
  "not-open": { text: "Recordist is not open. Open it, then try again." },
  "too-slow": { text: "Recordist is taking a while to answer. Give it a moment, then try again." },
  "no-token": { text: "Recordist is open, but its access token could not be read. Make a token in Recordist under Settings, Integrations, and add it in this plugin's settings." },
  "token-refused": { text: "Recordist did not accept its access token. Quit Recordist, open it again, then try once more." },
  "saved-token-refused": { text: "Recordist did not accept the access token in this plugin's settings. Clear it there, or add a new one from Recordist under Settings, Integrations." },
  "not-recordist": { text: "Another program is answering where Recordist should be. Quit that program, open Recordist again, then try once more." },
  gone: { text: "That meeting is no longer in Recordist." },
  "bad-answer": { text: "Recordist could not hand over that meeting. Make sure Recordist is up to date, then try again." },
};

export const problemMessage = (problem: Problem): Message => PROBLEMS[problem];

export const titleOf = (meeting: Pick<Meeting, "title">): string => shown(meeting.title) || "Untitled meeting";

export function addedMessage(meeting: MeetingWithNotes): Message {
  const added = `Added "${titleOf(meeting)}" to your vault`;
  if (meeting.hasNotes) return { text: `${added}.` };
  return { text: `${added} without written notes, because Recordist has not written any for this meeting. If it writes them later, delete this note and add the meeting again to bring them in.`, long: true };
}

/** Why a meeting cannot be added now, or null when its notes are ready. */
export function notReadyMessage(meeting: Meeting): Message | null {
  const title = titleOf(meeting);
  if (meeting.status === "ready") return null;
  if (meeting.status === "recording") return { text: `"${title}" is still being recorded. Add it once it has ended.` };
  if (meeting.status === "failed") return { text: `"${title}" has no transcript, so there is nothing to add.` };
  return { text: `The notes for "${title}" are still being written. Add it again in a few minutes.` };
}

/** The line under a title in the list: when, how long, who, and where the notes stand. */
export function detailsOf(meeting: Meeting): string {
  const parts: string[] = [];
  const start = new Date(meeting.startedAt);
  if (!Number.isNaN(start.getTime())) parts.push(start.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }));
  if (meeting.durationMs && meeting.durationMs >= 60_000) parts.push(`${Math.round(meeting.durationMs / 60_000)} min`);
  const people = meeting.people.map((name) => shown(name, 40)).filter(Boolean);
  if (people.length > 0) parts.push(people.slice(0, 3).join(", ") + (people.length > 3 ? ` and ${people.length - 3} more` : ""));
  if (meeting.status === "recording") parts.push("Still recording");
  else if (meeting.status === "failed") parts.push("No transcript");
  else if (meeting.status !== "ready") parts.push("Notes being written");
  return parts.join(" · ");
}
