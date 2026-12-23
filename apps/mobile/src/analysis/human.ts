import { humanMoveProbabilities, type HumanQuery } from '@margin/core/human/run';
import { logits } from '../../modules/margin-human';

/** What players of a given rating would play (Maia-3 on Core ML). */
export const humanMoves = (items: readonly HumanQuery[]) => humanMoveProbabilities(items, (x) => logits(x.tokens, x.self, x.opponent));
