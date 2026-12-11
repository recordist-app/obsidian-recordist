import { Notice, Plugin, requestUrl, type TFile } from "obsidian";
import { forVault, meetingIdOf } from "./lib/markdown";
import { addedMessage, type Message, notReadyMessage, problemMessage, titleOf } from "./lib/messages";
import { noteStem } from "./lib/names";
import { type Meeting, RecordistClient, RecordistError } from "./lib/recordist";
import { shown } from "./lib/text";
import { readAppToken } from "./lib/token";
import { MeetingPicker } from "./picker";
import { readSettings, type RecordistSettings, RecordistSettingTab } from "./settings";
import { createNote, findMeetingNote, VaultError, VaultNotReadError } from "./vault";

const NO_MEETINGS: Message = { text: "There are no finished meetings in Recordist yet. Record one, then add it here." };

function explain(error: unknown): Message {
  if (error instanceof RecordistError) return problemMessage(error.problem);
  if (error instanceof VaultError) return { text: `The note could not be written in "${shown(error.folder)}". Choose another folder in this plugin's settings, then try again.` };
  if (error instanceof VaultNotReadError) return { text: "Obsidian is still reading this vault, so nothing was added. Try again in a moment." };
  return { text: "The meeting could not be added. Try again." };
}

function tell({ text, link, long }: Message): void {
  const content = createFragment((fragment) => {
    fragment.appendText(text);
    if (link) {
      fragment.appendText(" ");
      fragment.createEl("a", { text: link.text, href: link.url });
    }
  });
  new Notice(content, link || long ? 12_000 : 6_000);
}

export default class RecordistPlugin extends Plugin {
  settings: RecordistSettings = readSettings(null);
  /** One meeting is added at a time, so pressing twice cannot make two notes. */
  private adding: Promise<void> = Promise.resolve();

  async onload(): Promise<void> {
    this.settings = readSettings(await this.loadData());
    this.addSettingTab(new RecordistSettingTab(this.app, this));
    this.addCommand({ id: "add-meeting", name: "Add a meeting", callback: () => void this.pickMeeting() });
    this.addCommand({ id: "add-latest-meeting", name: "Add the latest meeting", callback: () => void this.addLatest() });
  }

  private client(): RecordistClient {
    const { tokenSecret } = this.settings;
    return new RecordistClient({
      transport: async ({ url, headers }) => {
        const { status, text } = await requestUrl({ url, headers, method: "GET", throw: false });
        return { status, text };
      },
      savedToken: () => (tokenSecret ? this.app.secretStorage.getSecret(tokenSecret) : null),
      appToken: () => readAppToken(),
    });
  }

  private async pickMeeting(): Promise<void> {
    const client = this.client();
    try {
      const recent = await client.listMeetings();
      if (recent.length === 0) return tell(NO_MEETINGS);
      new MeetingPicker(
        this.app,
        recent,
        (query) => client.listMeetings(query),
        (error) => explain(error).text,
        (meeting) => void this.add(client, () => Promise.resolve(meeting)),
      ).open();
    } catch (error) {
      tell(explain(error));
    }
  }

  private addLatest(): Promise<void> {
    const client = this.client();
    return this.add(client, () => client.latestMeeting());
  }

  private add(client: RecordistClient, find: () => Promise<Meeting | null>): Promise<void> {
    this.adding = this.adding.then(async () => {
      try {
        const meeting = await find();
        tell(meeting ? await this.bringIn(client, meeting) : NO_MEETINGS);
      } catch (error) {
        tell(explain(error));
      }
    });
    return this.adding;
  }

  private async bringIn(client: RecordistClient, listed: Meeting): Promise<Message> {
    const existing = await findMeetingNote(this.app, listed.id);
    if (existing) {
      await this.show(existing);
      return { text: `"${titleOf(listed)}" is already in this vault. Your note is open, just as you left it.` };
    }
    // The list may have been open for a while, so the meeting is looked at again before anything is written.
    const meeting = await client.getMeeting(listed.id);
    const notReady = notReadyMessage(meeting);
    if (notReady) return notReady;
    const markdown = await client.getMarkdown(meeting.id);
    if (meetingIdOf(markdown) !== meeting.id) throw new RecordistError("bad-answer");
    const note = await createNote(this.app, this.settings.folder, noteStem(meeting.title, meeting.startedAt), forVault(markdown));
    await this.show(note);
    return addedMessage(meeting);
  }

  private async show(file: TFile): Promise<void> {
    await this.app.workspace.getLeaf(false).openFile(file);
  }
}
