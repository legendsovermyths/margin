// Asks the model. The prompts and the key live here, never in the apps. The summary
// in this file is for app versions from before stories (story.ts).

const OPENAI_URL = Deno.env.get("OPENAI_URL") ??
  "https://margin-chess-analyser-resource.services.ai.azure.com/openai/v1/responses";
export const MODEL = Deno.env.get("SUMMARY_MODEL") ?? "gpt-6.2-sol";
const TIMEOUT_MS = 45_000;
const MAX_PLIES = 600;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface Input {
  white: string;
  black: string;
  facts: string[];
  events: string[];
  moves: { san: string; white: number; grade?: string }[];
  /** Why the last answer was refused, when asking again. */
  retry?: string;
}

const NAMES = new Set(["you", "your opponent", "White", "Black"]);
const SAN = /^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?$/;
const GRADES = new Set(["inaccuracy", "mistake", "miss", "blunder"]);

function bad(what: string): never {
  throw new HttpError(400, `Bad ${what}`);
}

function lines(v: unknown, max: number, what: string): string[] {
  if (!Array.isArray(v) || v.length > max || v.some((s) => typeof s !== "string" || s.length > 240)) bad(what);
  return v as string[];
}

/** Only what a summary needs gets through, so the function is no use for anything else. */
export function readInput(raw: unknown): Input {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (!NAMES.has(r.white as string) || !NAMES.has(r.black as string)) bad("players");
  const moves = r.moves as Input["moves"];
  if (!Array.isArray(moves) || !moves.length || moves.length > MAX_PLIES) bad("moves");
  for (const m of moves) {
    if (typeof m?.san !== "string" || !SAN.test(m.san)) bad("move");
    if (typeof m.white !== "number" || !(m.white >= 0 && m.white <= 100)) bad("winning chances");
    if (m.grade !== undefined && !GRADES.has(m.grade)) bad("grade");
  }
  if (r.retry !== undefined && (typeof r.retry !== "string" || r.retry.length > 240)) bad("retry");
  const facts = lines(r.facts, 6, "facts");
  if (!facts.length) bad("facts");
  return {
    white: r.white as string,
    black: r.black as string,
    facts,
    events: lines(r.events, 8, "events"),
    moves,
    retry: r.retry as string | undefined,
  };
}

const SYSTEM = `You write the short summary at the top of a chess game review, for someone who plays casually.

You get the whole game: its moves with White's winning chances after each one, the TURNING POINTS in words, and FACTS about how it went. The review has checked FACTS and TURNING POINTS; trust them over your own reading of the moves.

Tell the story of the game in two or three sentences, the way a friend who watched it would. Plain everyday words. Make this game sound like itself: pick what mattered most and leave the rest out.

Rules:
- Name no move, square, move number, percentage or evaluation. No digits.
- No chess jargon: no attack, plan, tactic, fork, pin, position, exchange, sacrifice, initiative, and so on. A piece may be named only if FACTS or TURNING POINTS say it was lost.
- Everything you say must be in FACTS or TURNING POINTS. Add no reasons, feelings, or guesses about what anyone was thinking.
- Speak of the players exactly as FACTS do. Never mix up who won, who was ahead or who made a mistake.
- Say how the game ended, once.
- Don't repeat yourself, and don't copy FACTS word for word. Vary how you put a big mistake: a slip, gave it back, let it get away.
- At most 300 characters. No exclamation marks, quotes, lists, markdown or emoji.

Examples of the tone:
"You were in trouble early after losing a knight, but your opponent gave it all back in the endgame. From there you never looked back, and finished with checkmate."
"Nothing between you until the middlegame, when a big mistake cost you a rook. Your opponent stayed ahead from there and you resigned."`;

function prompt(i: Input): string {
  const moves = i.moves
    .map((m, k) => `${k % 2 ? "" : `${k / 2 + 1}. `}${m.san}${m.grade ? ` (${m.grade})` : ""} ${Math.round(m.white)}%`)
    .join(" ");
  return [
    `White is ${i.white}. Black is ${i.black}.`,
    `FACTS:\n${i.facts.map((f) => `- ${f}`).join("\n")}`,
    i.events.length ? `TURNING POINTS, in order:\n${i.events.map((f) => `- ${f}`).join("\n")}` : "TURNING POINTS: none stood out.",
    `MOVES, each with White's winning chances after it:\n${moves}`,
    i.retry ? `Your last answer was refused: ${i.retry}. Write it again without that.` : "",
  ].filter(Boolean).join("\n\n");
}

// deno-lint-ignore no-explicit-any
function outputText(r: any): string {
  for (const item of r?.output ?? []) {
    if (item?.type !== "message") continue;
    for (const part of item.content ?? []) if (part?.type === "output_text") return part.text;
  }
  return "";
}

const SCHEMA = {
  type: "object",
  properties: { text: { type: "string" } },
  required: ["text"],
  additionalProperties: false,
};

/** One question to the model: its answer as JSON text, or why there is none. */
export async function ask(q: { system: string; input: string; name: string; schema: unknown }): Promise<{ text: string } | { why: string; again: boolean }> {
  const key = Deno.env.get("OPENAI_API_KEY");
  if (!key) throw new HttpError(500, "Summaries are not configured");
  const res = await fetch(OPENAI_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": key },
    body: JSON.stringify({
      model: MODEL,
      instructions: q.system,
      input: q.input,
      reasoning: { effort: "low" },
      max_output_tokens: 3000,
      store: false,
      text: { format: { type: "json_schema", name: q.name, strict: true, schema: q.schema } },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    console.error("model error", res.status, (await res.text()).slice(0, 500));
    return { why: `status ${res.status}`, again: res.status >= 500 };
  }
  const r = await res.json();
  const text = outputText(r);
  if (text) return { text };
  const why = r?.incomplete_details?.reason ?? r?.error?.code ?? r?.status ?? "empty";
  console.error("no usable answer", why);
  return { why: `no text, ${why}`, again: true };
}

export async function writeSummary(i: Input): Promise<{ text: string; model: string }> {
  const q = { system: SYSTEM, input: prompt(i), name: "summary", schema: SCHEMA };
  let r = await ask(q);
  if ("why" in r && r.again) r = await ask(q);
  if ("why" in r) throw new HttpError(502, `The model did not answer (${r.why})`);
  let text = "";
  try {
    text = String((JSON.parse(r.text) as { text?: unknown }).text ?? "").trim();
  } catch { /* told below */ }
  if (!text) throw new HttpError(502, "The model did not answer (no text)");
  return { text, model: MODEL };
}
