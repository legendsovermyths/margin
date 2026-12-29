// The story of a game, told by the model from facts alone: it never sees a move.
import { ask, HttpError, MODEL } from "./write.ts";

export interface StoryInput {
  you: boolean;
  headline: string;
  story: { id: string; text: string }[];
  /** Why the last answer was refused, when asking again. */
  retry?: string;
}

const ID = /^(?:c\d{1,2}|end)$/;
const line = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max && !/[\n\r]/.test(v);

export const isStory = (raw: unknown): boolean => Array.isArray((raw as { story?: unknown } | null)?.story);

/** Only what a story needs gets through, so the function is no use for anything else. */
export function readStory(raw: unknown): StoryInput {
  const r = raw as Record<string, unknown>;
  const story = r.story as StoryInput["story"];
  if (typeof r.you !== "boolean" || !line(r.headline, 120)) throw new HttpError(400, "Bad story");
  if (!story.length || story.length > 12 || story.some((f) => !f || !ID.test(f.id) || !line(f.text, 300))) throw new HttpError(400, "Bad facts");
  if (r.retry !== undefined && !line(r.retry, 240)) throw new HttpError(400, "Bad retry");
  return { you: r.you, headline: r.headline, story: story.map(({ id, text }) => ({ id, text })), retry: r.retry as string | undefined };
}

const SYSTEM = `You are the coach who tells a casual chess player how their game went, at the top of its review. You talk like a friend who watched it: warm when they earned it, straight when they didn't.

You get FACTS about the game in order, each with an id, and a plain HEADLINE. A chess engine has checked them. They are all you know.

Write:
- headline: one sentence, at most 80 characters, with what this game was really about. Say the same thing as HEADLINE, in your own words or in those.
- sentences: two to four sentences that tell how it went, in order. With each, list the ids of the facts it rests on.

Rules:
- Everything you say must be in the facts you list for that sentence. Add no reasons, plans, feelings or guesses.
- Name no move, square, move number, percentage or evaluation. No digits. A count such as "two pawns" only when the fact has it.
- Name an opening, middlegame or endgame, or a piece, only when a fact you list for that sentence does.
- Say "mistake" only where the fact does. Where it says no single move was a big mistake, say so.
- Speak of the players exactly as the facts do. Never mix up who was ahead, who slipped or who won.
- No chess jargon: no attack, plan, tactic, fork, pin, position, exchange, sacrifice, initiative, and so on.
- Tell what mattered most and leave the rest out. If they fought back, say so with respect. If they gave up a winning game, say so plainly.
- Don't repeat the headline in the sentences. Vary your verbs.
- At most 420 characters in all sentences together. No exclamation marks, quotes, lists, markdown or emoji.`;

const SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    sentences: {
      type: "array",
      items: {
        type: "object",
        properties: { text: { type: "string" }, from: { type: "array", items: { type: "string" } } },
        required: ["text", "from"],
        additionalProperties: false,
      },
    },
  },
  required: ["headline", "sentences"],
  additionalProperties: false,
};

function prompt(i: StoryInput): string {
  return [
    i.you ? "The reader played this game: they are “you”." : "The reader played neither side: the players are White and Black.",
    `HEADLINE: ${i.headline}`,
    `FACTS:\n${i.story.map((f) => `[${f.id}] ${f.text}`).join("\n")}`,
    i.retry ? `Your last answer was refused: ${i.retry}. Write it again without that.` : "",
  ].filter(Boolean).join("\n\n");
}

interface Told {
  headline: string;
  sentences: { text: string; from: string[] }[];
}

function read(text: string): Told | undefined {
  try {
    const t = JSON.parse(text) as Partial<Told>;
    const ok = typeof t.headline === "string" && t.headline.trim() && Array.isArray(t.sentences) && t.sentences.length &&
      t.sentences.every((s) => typeof s?.text === "string" && Array.isArray(s.from) && s.from.every((x) => typeof x === "string"));
    return ok ? (t as Told) : undefined;
  } catch {
    return undefined;
  }
}

export async function writeStory(i: StoryInput): Promise<Told & { model: string }> {
  const input = prompt(i);
  let why = "";
  for (let n = 0; n < 2; n++) {
    const r = await ask({ system: SYSTEM, input, name: "story", schema: SCHEMA });
    if ("text" in r) {
      const told = read(r.text);
      if (told) return { ...told, model: MODEL };
      why = "no usable answer";
    } else {
      why = r.why;
      if (!r.again) break;
    }
  }
  throw new HttpError(502, `The model did not answer (${why})`);
}
