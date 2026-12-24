import { recapSentences, type RecapFacts } from './recap';

export const RECAP_SCHEMA = { type: 'OBJECT', properties: { text: { type: 'STRING' } }, required: ['text'] };

export const RECAP_SYSTEM = `You write the two or three line summary at the top of a chess game review.

You receive FACTS: plain statements about one game, in order, all true. Retell them the way a friend who watched the game would: natural, plain and lively, so the reader feels how the game went. For example: "It was level out of the opening until one capture turned the game, and you never looked back."

Rules:
- Two or three sentences, at most 300 characters.
- Say only what FACTS say. Add no reasons, plans, chess ideas, feelings, speed, or judgements of how big a mistake was or how easy the win was.
- Name no move, square, number or evaluation. A piece may be named only if FACTS name it.
- Speak of the players exactly as FACTS do. Never swap who won, who was ahead or who made the mistake.
- Do not leave out how the game ended.
- Plain text: no exclamation marks, quotes, markdown or emoji.
Return JSON: {"text": "..."}.`;

export const recapPrompt = (f: RecapFacts, rejected?: { text: string; reason: string }): string =>
  JSON.stringify({ FACTS: recapSentences(f), ...(rejected ? { REJECTED: rejected.text, BECAUSE: rejected.reason } : {}) });
