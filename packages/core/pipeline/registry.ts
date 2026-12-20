import type { AnalysisPass } from './types';

export class PassRegistry {
  private readonly passes = new Map<string, AnalysisPass>();

  register(...passes: AnalysisPass[]): this {
    for (const p of passes) {
      if (this.passes.has(p.id)) throw new Error(`Duplicate pass id: ${p.id}`);
      this.passes.set(p.id, p);
    }
    return this;
  }

  get(id: string): AnalysisPass | undefined {
    return this.passes.get(id);
  }

  all(): AnalysisPass[] {
    return [...this.passes.values()];
  }

  /**
   * Dependency order (Kahn's algorithm, stable by registration order).
   * When `targets` is given, only those passes and their dependencies are returned.
   */
  order(targets?: readonly string[]): AnalysisPass[] {
    const wanted = new Set<string>();
    const visit = (id: string, path: string[]) => {
      const p = this.passes.get(id);
      if (!p) throw new Error(`Unknown pass "${id}"${path.length ? ` required by ${path[path.length - 1]}` : ''}`);
      if (path.includes(id)) throw new Error(`Pass dependency cycle: ${[...path, id].join(' → ')}`);
      if (wanted.has(id)) return;
      for (const r of p.requires) visit(r, [...path, id]);
      wanted.add(id);
    };
    for (const id of targets ?? [...this.passes.keys()]) visit(id, []);

    const ordered: AnalysisPass[] = [];
    const done = new Set<string>();
    const pending = [...this.passes.values()].filter((p) => wanted.has(p.id));
    while (pending.length) {
      const idx = pending.findIndex((p) => p.requires.every((r) => done.has(r)));
      if (idx < 0) throw new Error(`Pass dependency cycle among: ${pending.map((p) => p.id).join(', ')}`);
      const [p] = pending.splice(idx, 1);
      ordered.push(p!);
      done.add(p!.id);
    }
    return ordered;
  }
}
