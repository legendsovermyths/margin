import type { Role } from 'chessops/types';
import type { MotifKind } from '../tactics/motifs';
import { CLASS_WORD, type ExplainFacts } from './facts';
import type { Motif } from '../tactics/motifs';

const PIECE: Record<Role, string> = { pawn: 'pawn', knight: 'knight', bishop: 'bishop', rook: 'rook', queen: 'queen', king: 'king' };

function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Verb phrase describing a motif, e.g. "forks the king and the rook". Only uses motif evidence. */
export function motifPhrase(m: Motif): string | undefined {
  const t = m.targets.map((x) => `the ${PIECE[x.role]}`);
  switch (m.kind) {
    case 'fork':
      return `forks ${list(t)}`;
    case 'pin':
      return t.length >= 2 ? `pins ${t[0]} to ${t[1]}` : undefined;
    case 'skewer':
      return t.length >= 2 ? `skewers ${t[0]} and ${t[1]}` : undefined;
    case 'discovered-attack':
      return m.by && t[0] ? `uncovers an attack by the ${PIECE[m.by.role]} on ${t[0]}` : undefined;
    case 'discovered-check':
      return 'gives a discovered check';
    case 'double-check':
      return 'gives a double check';
    case 'hanging':
      return m.targets[0] ? `wins the ${PIECE[m.targets[0].role]} on ${m.targets[0].square}` : undefined;
    case 'mate':
      return 'delivers checkmate';
    case 'back-rank-mate':
      return 'delivers a back-rank mate';
    case 'mate-threat':
      return m.mateIn ? `starts a forced mate in ${m.mateIn}` : undefined;
    case 'promotion':
      return 'promotes to a queen';
    case 'underpromotion':
      return m.by ? `underpromotes to a ${PIECE[m.by.role]}` : undefined;
  }
}

/** The most instructive motif first. */
const PRIORITY: MotifKind[] = [
  'mate',
  'back-rank-mate',
  'mate-threat',
  'double-check',
  'fork',
  'skewer',
  'discovered-check',
  'discovered-attack',
  'pin',
  'hanging',
  'promotion',
  'underpromotion',
];

export function primaryMotif(ms: readonly Motif[]): Motif | undefined {
  return [...ms].sort((a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind))[0];
}

function bestSentence(f: ExplainFacts): string {
  if (!f.bestSan) return '';
  const m = primaryMotif(f.motifsMissed);
  const phrase = m ? motifPhrase(m) : undefined;
  if (phrase) return ` Best was ${f.bestSan} (${f.bestEval}), which ${phrase}.`;
  if (f.missedMateIn) return ` Best was ${f.bestSan}, with mate in ${f.missedMateIn}.`;
  if (f.fasterMateIn) return ` Best was ${f.bestSan}, with mate in ${f.fasterMateIn}.`;
  return ` Best was ${f.bestSan} (${f.bestEval}).`;
}

/** "After Bc4, exf3 wins the knight on f3, but material was going to be lost either way." */
function eitherWay(f: ExplainFacts): string | undefined {
  if (!f.lostEitherWay || !(f.loses || f.materialLost)) return undefined;
  const reply = f.replyLineSan[0];
  const what = f.loses ? `the ${PIECE[f.loses.role]} on ${f.loses.square}` : 'material';
  return reply
    ? `After ${f.moveSan}, ${reply} wins ${what}, but material was going to be lost either way.`
    : `${f.moveSan} gives up ${what}, but material was going to be lost either way.`;
}

/** A good move that still loses material the best move would have lost too. */
function eitherWayGood(f: ExplainFacts): string | undefined {
  const lead = eitherWay(f);
  if (!lead) return undefined;
  return `${CLASS_WORD[f.cls]}. ${lead}${f.bestSan ? ` ${f.bestSan} (${f.bestEval}) was only slightly better.` : ''}`;
}

function consequence(f: ExplainFacts): string {
  const reply = f.replyLineSan[0];
  if (f.allowsMateIn && reply) return `${f.moveSan} allows a forced mate in ${f.allowsMateIn}, starting with ${reply}.`;
  const either = eitherWay(f);
  if (either) return either;
  // A capture that loses more than it took: name both sides of the trade.
  if (f.loses && reply && f.took) return `${f.moveSan} takes the ${PIECE[f.took]}, but ${reply} wins the ${PIECE[f.loses.role]} for it.`;
  const threat = primaryMotif(f.threats.filter((m) => (m.gain ?? 0) >= 2 || m.kind === 'mate-threat' || m.kind === 'mate'));
  const tp = threat ? motifPhrase(threat) : undefined;
  if (threat && tp && reply) return `${f.moveSan} allows ${reply}, which ${tp}.`;
  if (f.loses && reply) return `${f.moveSan} lets the opponent win the ${PIECE[f.loses.role]} on ${f.loses.square} with ${reply}.`;
  if (f.materialLost && reply) return `After ${f.moveSan}, ${reply} wins material.`;
  if (f.missedMateIn) return `${f.moveSan} misses a forced mate in ${f.missedMateIn}.`;
  return `${f.moveSan} changes the evaluation from ${f.evalBefore} to ${f.evalAfter}.`;
}

function tablebaseSentence(f: ExplainFacts): string {
  const tb = f.tablebase;
  if (!tb) return '';
  const rank = (c: string) => (c === 'win' ? 2 : c === 'draw' || c === 'cursed-win' || c === 'blessed-loss' ? 1 : c === 'loss' ? 0 : -1);
  const b = rank(tb.before);
  const a = rank(tb.after);
  if (b < 0 || a < 0 || a >= b) return '';
  const word = (r: number) => (r === 2 ? 'win' : r === 1 ? 'draw' : 'loss');
  return ` The tablebase confirms this turns a ${word(b)} into a ${word(a)}.`;
}

/** Deterministic explanation built only from facts. This is the default text and the LLM fallback. */
export function templateExplanation(f: ExplainFacts): string {
  const word = CLASS_WORD[f.cls];
  const played = primaryMotif(f.motifsPlayed);
  const playedPhrase = played ? motifPhrase(played) : undefined;
  switch (f.cls) {
    case 'forced':
      return `${word}. ${f.moveSan} was the only legal move.`;
    case 'book':
      return f.openingName ? `${word}. ${f.moveSan} is opening theory (${f.openingName}).` : `${word}. ${f.moveSan} is opening theory.`;
    case 'brilliant': {
      const sac = f.sacrifice ? `sacrifices the ${PIECE[f.sacrifice.role]} on ${f.sacrifice.square}` : 'gives up material';
      const strength = f.bestSan ? 'practically as strong as the best move' : 'the best move';
      return `${word}. ${f.moveSan} ${sac}, and the engine rates it ${strength} (${f.evalAfter}).`;
    }
    case 'great': {
      const tail = playedPhrase ? ` It ${playedPhrase}.` : '';
      return `${word}. ${f.moveSan} is the only move that holds ${f.evalAfter}; the next best move loses about ${f.onlyMoveGap} percentage points of winning chances.${tail}`;
    }
    case 'best':
      if (f.matesIn === 0) return `${word}. ${f.moveSan} ${playedPhrase ?? 'delivers checkmate'}.`;
      if (played?.kind === 'mate-threat' && playedPhrase) return `${word}. ${f.moveSan} ${playedPhrase}.`;
      if (playedPhrase) return `${word}. ${f.moveSan} ${playedPhrase} (${f.evalAfter}).`;
      return `${word}. ${f.moveSan} is the engine’s top choice (${f.evalAfter}).`;
    case 'excellent':
      if (eitherWayGood(f)) return eitherWayGood(f)!;
      if (f.fasterMateIn && f.playedMateIn && f.bestSan)
        return `${word}. ${f.moveSan} mates in ${f.playedMateIn}, but ${f.bestSan} mates faster, in ${f.fasterMateIn}.`;
      return f.bestSan
        ? `${word}. ${f.moveSan} is almost as strong as the best move, ${f.bestSan} (${f.bestEval}).`
        : `${word}. ${f.moveSan} keeps the evaluation at ${f.evalAfter}.`;
    case 'good':
      if (eitherWayGood(f)) return eitherWayGood(f)!;
      return f.bestSan
        ? `${word}. ${f.moveSan} is playable, but ${f.bestSan} was more precise (${f.bestEval}).`
        : `${word}. ${f.moveSan} keeps the evaluation at ${f.evalAfter}.`;
    case 'miss': {
      if (f.bestSan && f.fasterMateIn && f.playedMateIn)
        return `${word}. ${f.moveSan} misses mate in ${f.fasterMateIn} with ${f.bestSan}. It still mates, but in ${f.playedMateIn}.`;
      if (f.bestSan && f.missedMateIn)
        return `${word}. ${f.moveSan} misses mate in ${f.missedMateIn} with ${f.bestSan}. The evaluation after it is ${f.evalAfter}.`;
      if (!f.miss || !f.bestSan) return `${word}. ${consequence(f)}${bestSentence(f)}`;
      const m = primaryMotif(f.motifsMissed);
      const phrase = m ? motifPhrase(m) : undefined;
      const what = phrase ? `${f.bestSan}, which ${phrase},` : f.bestSan;
      return `${word}. After ${f.miss.opponentSan}, ${what} would have taken advantage (${f.bestEval}); ${f.moveSan} lets the chance pass (${f.evalAfter}).`;
    }
    case 'inaccuracy':
    case 'mistake':
    case 'blunder':
      return `${word}. ${consequence(f)}${bestSentence(f)}${tablebaseSentence(f)}`;
  }
}
