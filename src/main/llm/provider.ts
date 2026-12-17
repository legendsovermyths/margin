export type LlmProviderId = 'vertex' | 'gemini';

/** A text model that returns one JSON object matching a simple `{ text: string }` schema. */
export interface LlmProvider {
  readonly id: LlmProviderId;
  /** `credential` is an API key or a service-account JSON, depending on the provider. */
  generateJson(args: {
    system: string;
    user: string;
    model: string;
    credential: string;
    signal?: AbortSignal;
    /** Response schema (Gemini format); defaults to `{ text: string }`. */
    schema?: object;
    temperature?: number;
  }): Promise<string>;
}
