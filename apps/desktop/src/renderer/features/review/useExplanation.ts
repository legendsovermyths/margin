import { useEffect, useState } from 'react';
import type { ExplainFacts } from '@margin/core/explain/facts';
import { validateExplanation } from '@margin/core/explain/validate';
import { db } from '../../db/schema';
import { useApp } from '../../lib/appState';

export interface ExplanationView {
  text: string;
  /** Set when the text is a validated LLM rephrasing. */
  model?: string;
  pending: boolean;
}

const inflight = new Map<string, Promise<void>>();

/**
 * The template is always available. When the optional LLM layer is configured,
 * fetch a rephrasing, validate it again here, cache it, and show it instead.
 */
export function useExplanation(gameId: string, ply: number | undefined, facts: ExplainFacts | undefined, template: string | undefined): ExplanationView | undefined {
  const llm = useApp((s) => s.settings?.llm);
  const enabled = !!llm?.enabled && !!llm.hasKey;
  const [state, setState] = useState<ExplanationView>();

  useEffect(() => {
    if (ply === undefined || !facts || !template) {
      setState(undefined);
      return;
    }
    setState({ text: template, pending: enabled });
    if (!enabled) return;
    let alive = true;
    const key = `${gameId}#${ply}`;
    const run = async () => {
      const row = await db.explanations.get([gameId, ply]);
      if (row && row.template === template && validateExplanation(row.text, facts).ok) {
        if (alive) setState({ text: row.text, model: row.model, pending: false });
        return;
      }
      if (!inflight.has(key)) {
        inflight.set(
          key,
          (async () => {
            const res = await window.margin.llm.rephrase({ facts: facts as unknown as Record<string, unknown>, template });
            if (res.status === 'ok' && validateExplanation(res.text, facts).ok) {
              await db.explanations.put({ gameId, plyIndex: ply, text: res.text, model: res.model, template, createdAt: Date.now() });
            } else if (res.status === 'rejected') {
              console.info(`[explain] rephrasing rejected for ply ${ply}: ${res.reason}`);
            } else if (res.status === 'error') {
              console.warn(`[explain] ${res.message}`);
            }
          })().finally(() => inflight.delete(key)),
        );
      }
      await inflight.get(key);
      const fresh = await db.explanations.get([gameId, ply]);
      if (!alive) return;
      if (fresh && fresh.template === template) setState({ text: fresh.text, model: fresh.model, pending: false });
      else setState({ text: template, pending: false });
    };
    void run();
    return () => {
      alive = false;
    };
  }, [gameId, ply, facts, template, enabled]);

  return state;
}
