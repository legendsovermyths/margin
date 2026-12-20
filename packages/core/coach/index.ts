import type { CoachFacts } from './facts';
import { templateStory } from './template';
import { validateMomentComment, validateStory, type MomentComment, type StorySentence } from './validate';

export * from './facts';
export * from './principles';
export * from './prompt';
export * from './template';
export * from './validate';

export interface CoachResult {
  story: StorySentence[];
  /** 'coach' when the model's story passed validation, otherwise the fact template. */
  storySource: 'coach' | 'template';
  /** Validated comments by ply. */
  moments: Record<number, { text: string; principle?: string }>;
  rejected: { where: string; reason: string; text: string }[];
}

/** The coach's story is used when at least this many of its sentences pass. */
const MIN_STORY = 3;

/**
 * Turn raw model output into what the user may see. Anything that fails
 * validation is dropped; if too little of the story survives, the template
 * synopsis is used instead.
 */
export function acceptCoachOutput(raw: unknown, f: CoachFacts): CoachResult {
  const rejected: CoachResult['rejected'] = [];
  const obj = (raw && typeof raw === 'object' ? raw : {}) as { story?: unknown; moments?: unknown };
  const sentences: StorySentence[] = Array.isArray(obj.story)
    ? obj.story.filter((s): s is StorySentence => !!s && typeof s.ref === 'string' && typeof s.text === 'string')
    : [];
  const v = validateStory(sentences, f);
  for (const r of v.rejected) rejected.push({ where: `story ${r.ref}`, reason: r.reason, text: r.text });
  // Rejected sentences are dropped, not the whole story; the ending comes from the facts if the coach's was dropped.
  const useCoach = v.kept.length >= MIN_STORY;
  if (useCoach && !v.kept.some((s) => s.ref === 'result')) {
    const ending = templateStory(f).find((s) => s.ref === 'result');
    if (ending) v.kept.push(ending);
  }
  const moments: CoachResult['moments'] = {};
  const comments: MomentComment[] = Array.isArray(obj.moments)
    ? obj.moments.filter((c): c is MomentComment => !!c && typeof c.ply === 'number' && typeof c.text === 'string')
    : [];
  for (const c of comments) {
    if (moments[c.ply]) continue;
    const principle = c.principle || undefined;
    const r = validateMomentComment({ ...c, principle }, f);
    if (r.ok) moments[c.ply] = { text: c.text.trim(), principle };
    else rejected.push({ where: `moment ${c.ply}`, reason: r.reason, text: c.text });
  }
  return { story: useCoach ? v.kept : templateStory(f), storySource: useCoach ? 'coach' : 'template', moments, rejected };
}
