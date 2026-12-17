/** A text model that returns one JSON object matching a simple `{ text: string }` schema. */
export interface LlmProvider {
  readonly id: string;
  generateJson(args: { system: string; user: string; model: string; apiKey: string; signal?: AbortSignal }): Promise<string>;
}
