import { resolve } from 'node:path';
import { HumanModel } from '../human/node';
import { HERE } from './engine';

const model = new HumanModel(resolve(HERE, '../../../apps/desktop/resources/human/maia3-5m.onnx'));

/** The human model exactly as the desktop app runs it. */
export const humanMoves = model.moves.bind(model);
