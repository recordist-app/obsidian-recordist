import { type App, SuggestModal } from "obsidian";
import { detailsOf, titleOf } from "./lib/messages";
import type { Meeting } from "./lib/recordist";

const TYPING_PAUSE_MS = 150;

/** The searchable list of meetings. `search` is Recordist's own, over titles and the words said. */
export class MeetingPicker extends SuggestModal<Meeting> {
  private latest: Promise<Meeting[]>;
  private run = 0;

  constructor(
    app: App,
    private readonly recent: Meeting[],
    private readonly search: (query: string) => Promise<Meeting[]>,
    private readonly explain: (error: unknown) => string,
    private readonly choose: (meeting: Meeting) => void,
  ) {
    super(app);
    this.latest = Promise.resolve(recent);
    this.setPlaceholder("Search by title or by what was said");
    this.emptyStateText = "No meetings match.";
  }

  getSuggestions(query: string): Promise<Meeting[]> {
    this.run += 1;
    this.latest = this.find(query.trim(), this.run);
    return this.latest;
  }

  /** An answer that a later keystroke has overtaken gives way to the later one, so the list always fits the words typed. */
  private async find(query: string, run: number): Promise<Meeting[]> {
    if (!query) return this.recent;
    await new Promise((resolve) => window.setTimeout(resolve, TYPING_PAUSE_MS));
    if (run !== this.run) return this.latest;
    let found: Meeting[] = [];
    let empty = "No meetings match.";
    try {
      found = await this.search(query);
    } catch (error) {
      empty = this.explain(error);
    }
    if (run !== this.run) return this.latest;
    this.emptyStateText = empty;
    return found;
  }

  renderSuggestion(meeting: Meeting, el: HTMLElement): void {
    el.createDiv({ text: titleOf(meeting) });
    el.createEl("small", { text: detailsOf(meeting) });
  }

  onChooseSuggestion(meeting: Meeting): void {
    this.choose(meeting);
  }
}
