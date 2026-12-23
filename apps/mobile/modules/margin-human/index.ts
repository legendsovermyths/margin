import { requireNativeModule } from 'expo';

declare class MarginHumanNative {
  /** Positions scored per call of the model; shorter batches are padded. */
  batch: number;
  /** All three are the bytes of Float32Arrays; so is the result, 4352 numbers for each position. */
  logits(tokens: Uint8Array, self: Uint8Array, opponent: Uint8Array): Promise<Uint8Array>;
}

let native: MarginHumanNative | undefined;

const bytes = (a: Float32Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

/** The model's raw output for a batch of positions (see @margin/core/human/encode). */
export async function logits(tokens: Float32Array, self: Float32Array, opponent: Float32Array): Promise<Float32Array> {
  native ??= requireNativeModule<MarginHumanNative>('MarginHuman');
  const out = await native.logits(bytes(tokens), bytes(self), bytes(opponent));
  // A copy: the result may not start on a 4-byte boundary.
  return new Float32Array(out.slice().buffer);
}
