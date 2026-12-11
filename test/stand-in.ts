/**
 * A stand-in for the Recordist app on a spare port of this device, with made-up people. The tests never call
 * 127.0.0.1:47321, where a real Recordist may be running.
 */
import { createServer, get, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";

export const TOKEN = "stand-in-token-4f1d9c";

export interface Staged {
  id: string;
  title: string;
  started_at: number;
  ended_at: number | null;
  duration_ms: number | null;
  status: string;
  attendees: { name: string }[];
  said: [speaker: string, words: string][];
  /** The written summary, or null when Recordist has written no notes. */
  summary: string | null;
}

export function staged(id: string, title: string, people: string[], said: Staged["said"], over: Partial<Staged> = {}): Staged {
  const started_at = new Date(2026, 11, 10, 10, 7).getTime();
  return { id, title, started_at, ended_at: started_at + 47 * 60_000, duration_ms: 47 * 60_000, status: "ready", attendees: people.map((name) => ({ name })), said, summary: "- \"This week.\"", ...over };
}

/** The shape of Recordist's own Markdown export. */
export function markdownOf(m: Staged): string {
  const q = (text: string) => JSON.stringify(text);
  return [
    "---",
    `title: ${q(m.title.split(/\s+/).join(" ").trim())}`,
    "date: 2026-12-10",
    'start_time: "10:07"',
    "duration_minutes: 47",
    m.attendees.length ? `attendees:\n${m.attendees.map((a) => `  - ${q(a.name)}`).join("\n")}` : "attendees: []",
    "tags: []",
    'template: "General"',
    "source: recordist",
    `meeting_id: ${q(m.id)}`,
    "---",
    "",
    "> Notes are drafts. Check them against the transcript.",
    "",
    "## Summary",
    "",
    m.summary ?? "_Nothing noted._",
    "",
    "## Action items",
    "",
    "- [ ] Book both sessions (Sarah Mitchell)",
    "- [x] Send the question set",
    "",
    "## Record",
    "",
    "- Audio SHA-256, audio/mic.wav: `9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08` (1024 bytes, recorded 2026-12-10 10:55).",
    "",
    "## Transcript",
    "",
    m.said.map(([who, words], i) => `[00:00:${String(i * 8).padStart(2, "0")}] **${who}:** ${words}`).join("\n\n"),
    "",
  ].join("\n");
}

export interface Seen {
  path: string;
  authorization: string | undefined;
  headers: IncomingHttpHeaders;
}

export interface StandIn {
  base: string;
  seen: Seen[];
  meetings: Staged[];
  token: string;
  /** Answers instead of the usual one, by path prefix: a status and body, or "stall" for a body that never ends. */
  override: Map<string, { status: number; body: string; headers?: Record<string, string> } | "stall">;
  close: () => Promise<void>;
}

export async function startStandIn(meetings: Staged[]): Promise<StandIn> {
  const standIn: StandIn = { base: "", seen: [], meetings, token: TOKEN, override: new Map(), close: async () => {} };
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://stand-in");
    standIn.seen.push({ path: `${url.pathname}${url.search}`, authorization: req.headers.authorization, headers: req.headers });
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    for (const [prefix, answer] of standIn.override) {
      if (!`${url.pathname}${url.search}`.startsWith(prefix)) continue;
      if (answer === "stall") {
        res.writeHead(200, { "content-type": "text/markdown" });
        res.write("---\ntitle: ");
        return;
      }
      res.writeHead(answer.status, answer.headers ?? {});
      res.end(answer.body);
      return;
    }
    const [, , part, id, tail] = url.pathname.split("/");
    if (part === "health") return json(200, { ok: true, version: "1.1.7" });
    // The refusal repeats the token, the worst a server could do, to show that it never reaches the person.
    if (req.headers.authorization !== `Bearer ${standIn.token}`) return json(401, { error: { code: 401, message: `refused ${req.headers.authorization}` } });
    if (part !== "meetings") return json(404, { error: { code: 404, message: "Not found" } });
    const wire = ({ said: _said, summary: _summary, ...m }: Staged) => m;
    if (!id) {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const hits = standIn.meetings.filter((m) => `${m.title} ${m.said.map((s) => s[1]).join(" ")}`.toLowerCase().includes(q));
      return json(200, { meetings: hits.map(wire) });
    }
    const m = standIn.meetings.find((x) => x.id === decodeURIComponent(id));
    if (!m) return json(404, { error: { code: 404, message: "Not found" } });
    if (tail === "transcript" && url.searchParams.get("format") === "md") {
      res.writeHead(200, { "content-type": "text/markdown" });
      res.end(markdownOf(m));
      return;
    }
    return json(200, { ...wire(m), notes: [{ kind: "user", content_md: "Mine." }, { kind: "grounding", content_md: "Checked." }, ...(m.summary ? [{ kind: "summary", content_md: m.summary }] : [])], action_items: [] });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  if (port === 47321) throw new Error("The stand-in must not take Recordist's own port.");
  standIn.base = `http://127.0.0.1:${port}`;
  standIn.close = () =>
    new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  return standIn;
}

const API = "http://127.0.0.1:47321/";

/** Sends what the plugin meant for Recordist to the stand-in, and refuses any other address. */
export function sendTo(base: string, request: { url: string; headers?: Record<string, string> }): Promise<{ status: number; text: string }> {
  if (!request.url.startsWith(API)) return Promise.reject(new Error(`An address outside Recordist: ${request.url}`));
  return new Promise((resolve, reject) => {
    get(`${base}/${request.url.slice(API.length)}`, { headers: request.headers, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
      // As Obsidian's own error could, this one names the request it was making, token and all.
    }).on("error", (error) => reject(new Error(`${error.message} ${JSON.stringify(request)}`)));
  });
}
