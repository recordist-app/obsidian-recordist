/**
 * The Recordist app's local API (https://recordist.app/developers/local-api): http://127.0.0.1:47321 while the app
 * runs, loopback only. The token goes to the program answering at that address, which is Recordist when it is open, and
 * nowhere else. No error made here carries it.
 */
export const API_BASE = "http://127.0.0.1:47321";

const TIMEOUT_MS = 8_000;

/** What went wrong, in terms the person can act on. The words are in messages.ts. */
export type Problem =
  | "not-set-up" // Nothing answers and Recordist has left no token: not installed, or never opened.
  | "not-open" // Nothing answers, though Recordist has been opened here before.
  | "too-slow"
  | "no-token" // Recordist answers, but its token could not be read and none is in the settings.
  | "token-refused" // Recordist's own token was refused.
  | "saved-token-refused" // The token from the settings was refused.
  | "not-recordist" // Another program answers at the address.
  | "gone" // The meeting is no longer in Recordist.
  | "bad-answer";

export class RecordistError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem) {
    super(problem);
    this.name = "RecordistError";
    this.problem = problem;
  }
}

export interface Meeting {
  id: string;
  title: string;
  startedAt: number;
  durationMs: number | null;
  status: string;
  people: string[];
}

export interface MeetingWithNotes extends Meeting {
  /** False when Recordist has written no notes: they are queued, switched off, or past the month's limit. */
  hasNotes: boolean;
}

/** Sends one GET and resolves with the whole answer, whatever its status. It rejects when nothing answers. */
export type Transport = (request: { url: string; headers: Record<string, string> }) => Promise<{ status: number; text: string }>;

export interface ClientOptions {
  transport: Transport;
  /** The token from the plugin's settings, or null. */
  savedToken: () => string | null;
  /** The token Recordist keeps for the person's own tools, or null. */
  appToken: () => string | null;
  timeoutMs?: number;
}

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

/** An id goes into an address, so only the characters Recordist uses for one are let through. */
const MEETING_ID = /^[\w-]{1,128}$/;

function parseJson(text: string): Record<string, unknown> {
  try {
    return record(JSON.parse(text));
  } catch {
    return {};
  }
}

function toMeeting(value: unknown): Meeting | null {
  const m = record(value);
  if (typeof m.id !== "string" || !MEETING_ID.test(m.id)) return null;
  const people = Array.isArray(m.attendees) ? m.attendees.map((a) => record(a).name) : [];
  return {
    id: m.id,
    title: typeof m.title === "string" ? m.title : "",
    startedAt: typeof m.started_at === "number" ? m.started_at : NaN,
    durationMs: typeof m.duration_ms === "number" ? m.duration_ms : null,
    status: typeof m.status === "string" ? m.status : "",
    people: people.filter((name): name is string => typeof name === "string"),
  };
}

/** Whether Recordist has written notes, by the rule of its own export: the person's own words and the check's report are not written notes. */
function hasWrittenNotes(notes: unknown): boolean {
  if (!Array.isArray(notes)) return false;
  return notes.map(record).some((n) => n.kind !== "user" && n.kind !== "grounding" && typeof n.content_md === "string" && n.content_md.trim() !== "");
}

/** One client serves one command, so each command looks afresh at whether Recordist is open. */
export class RecordistClient {
  private readonly options: ClientOptions;
  private checked = false;

  constructor(options: ClientOptions) {
    this.options = options;
  }

  /** The timeout covers the whole answer, so an export that stalls midway is never taken for a finished one. */
  private async send(route: string, headers: Record<string, string>): Promise<{ status: number; text: string }> {
    let timer = 0;
    const late = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new RecordistError("too-slow")), this.options.timeoutMs ?? TIMEOUT_MS);
    });
    try {
      return await Promise.race([this.options.transport({ url: `${API_BASE}${route}`, headers }), late]);
    } catch (error) {
      if (error instanceof RecordistError) throw error;
      // The transport's own error is dropped here: it may describe the request, token and all.
      throw new RecordistError(this.options.appToken() ? "not-open" : "not-set-up");
    } finally {
      window.clearTimeout(timer);
    }
  }

  /** Asks, without the token, whether the program at the address answers as Recordist does. This stops a mix-up, not a program set on imitating Recordist. */
  private async check(): Promise<void> {
    if (this.checked) return;
    const answer = await this.send("/v1/health", { Accept: "application/json" });
    const health = parseJson(answer.text);
    if (answer.status !== 200 || health.ok !== true || typeof health.version !== "string") throw new RecordistError("not-recordist");
    this.checked = true;
  }

  private async get(route: string, accept: string): Promise<string> {
    await this.check();
    const saved = this.options.savedToken()?.trim();
    const refused = saved ? "saved-token-refused" : "token-refused";
    const token = saved || this.options.appToken();
    if (!token) throw new RecordistError("no-token");
    // A token is plain visible characters. Anything else could not go in a header.
    if (!/^[\x21-\x7e]+$/.test(token)) throw new RecordistError(refused);
    const { status, text } = await this.send(route, { Accept: accept, Authorization: `Bearer ${token}` });
    if (status === 401 || status === 403) throw new RecordistError(refused);
    if (status === 404) throw new RecordistError("gone");
    if (status !== 200) throw new RecordistError("bad-answer");
    return text;
  }

  /** Recent meetings, newest first, or with `query` those whose words or title match it. */
  async listMeetings(query = "", limit = 50): Promise<Meeting[]> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (query.trim()) params.set("q", query.trim());
    const { meetings } = parseJson(await this.get(`/v1/meetings?${params.toString()}`, "application/json"));
    if (!Array.isArray(meetings)) throw new RecordistError("bad-answer");
    return meetings.map(toMeeting).filter((m): m is Meeting => m !== null);
  }

  /** The newest meeting that has ended. One still being recorded, or that produced no transcript, is passed over. */
  async latestMeeting(): Promise<Meeting | null> {
    const meetings = await this.listMeetings();
    return meetings.find((m) => m.status !== "recording" && m.status !== "failed") ?? null;
  }

  async getMeeting(id: string): Promise<MeetingWithNotes> {
    const answer = parseJson(await this.get(`/v1/meetings/${encodeURIComponent(id)}`, "application/json"));
    const meeting = toMeeting(answer);
    if (meeting?.id !== id) throw new RecordistError("bad-answer");
    return { ...meeting, hasNotes: hasWrittenNotes(answer.notes) };
  }

  /** The meeting as Markdown: properties, notes, action items and transcript. The app's own export adds margin notes and captures, which the API leaves out. */
  getMarkdown(id: string): Promise<string> {
    return this.get(`/v1/meetings/${encodeURIComponent(id)}/transcript?format=md`, "text/markdown");
  }
}
