import { answered, dayKey, inPlay, openItem, planLines, planStamp, recapOf, slotLabel, weekMarks, type DayPlan, type PlanItem, type Recap } from '@margin/core/trainer/daily';
import type { Place } from '@margin/core/trainer/puzzles';
import { buildPlan } from './plan';
import type { Pick, PuzzleSource } from './source';

/** Everything the Today card, the session and the recap show. */
export interface Today {
  /** Today's list is chosen. */
  ready: boolean;
  /** It isn't, or a game reviewed since belongs in it: call `prepare`. */
  wanting: boolean;
  /** What the session holds. */
  lines: string[];
  shortLines: string[];
  /** Expected minutes, in full and short. */
  minutes: [number, number];
  week: { day: string; done: boolean; today: boolean }[];
  /** Puzzles answered, and how many there are. */
  done: number;
  total: number;
  /** Their ids, on any device. */
  answered: ReadonlySet<string>;
  started: boolean;
  short: boolean;
  finished: boolean;
  /** The harder puzzle at the end is still open. */
  stretch: boolean;
  /** You were solving a moment ago: go straight back to it. */
  resume: boolean;
  recap?: Recap;
}

/** A puzzle of today's list and where it stands in it. */
export interface DailyPick extends Pick {
  /** "3 of 12", or nothing for the harder one at the end. */
  position?: string;
  /** What kind of puzzle it is, without giving its theme away. */
  label: string;
  /** Why it was chosen, for when it is over. */
  why?: string;
}

const KEY = 'tactics.today';
/** Coming back sooner than this goes straight to the puzzle instead of the start card. */
export const RESUME_MS = 30 * 60_000;
/** How long to wait to hear from other devices before choosing a list here. */
const SYNC_WAIT = 6_000;

/** One app's daily session: today's list, chosen once and kept, and where you are in it. */
export class Daily {
  private preparing?: Promise<void>;
  /** Changes to the kept list, one after another. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly source: PuzzleSource,
    private readonly clock: () => number = Date.now,
  ) {}

  private async plan(): Promise<{ plan?: DayPlan; before?: DayPlan; at: number }> {
    const kept = await this.source.deps.load<DayPlan>(KEY);
    const today = kept?.value.day === dayKey(this.clock());
    return { plan: today ? kept!.value : undefined, before: kept?.value, at: kept?.at ?? 0 };
  }

  /** Change the kept list, reading it again first: another device may have moved on. */
  private update(change: (plan: DayPlan | undefined) => DayPlan | undefined): Promise<void> {
    const run = this.queue.then(async () => {
      const next = change((await this.plan()).plan);
      if (next) await this.source.deps.save(KEY, next, planStamp(next, this.clock()));
    });
    this.queue = run.catch(() => {});
    return run;
  }

  /** Training was opened: catch up with your other devices, and see that there is a list. */
  visit(): Promise<void> {
    void this.source.deps.sync?.().catch(() => {});
    return this.prepare();
  }

  /** Choose today's list, unless it is chosen already here or on another device. */
  prepare(): Promise<void> {
    this.preparing ??= this.choose().finally(() => (this.preparing = undefined));
    return this.preparing;
  }

  private async choose(): Promise<void> {
    if (!(await this.wanting())) return;
    if (!(await this.plan()).plan && this.source.deps.sync) {
      await Promise.race([this.source.deps.sync().catch(() => {}), new Promise((r) => setTimeout(r, SYNC_WAIT))]);
      if (!(await this.wanting())) return;
    }
    const plan = await buildPlan(this.source, this.clock(), (await this.plan()).before);
    await this.update((now) => (now?.started ? undefined : plan));
  }

  /** What to work on was chosen after the list was made. */
  private async refocused(plan: DayPlan): Promise<boolean> {
    return ((await this.source.deps.load('coach.focus'))?.at ?? 0) > plan.builtAt;
  }

  /** There is no list yet, or none of it is done and a game was reviewed or the focus changed since. */
  private async wanting(): Promise<boolean> {
    const { plan } = await this.plan();
    if (!plan) return true;
    return !plan.started && ((await this.refocused(plan)) || (await this.source.deps.games()).some((g) => g.myColor && (g.analysedAt ?? 0) > plan.builtAt));
  }

  async today(): Promise<Today> {
    const now = this.clock();
    const [{ plan, at }, [attempts, , games, summaries]] = await Promise.all([this.plan(), this.source.everything()]);
    const week = weekMarks(attempts, now);
    if (!plan)
      return { ready: false, wanting: true, lines: [], shortLines: [], minutes: [0, 0], week, done: 0, total: 0, answered: new Set(), started: false, short: false, finished: false, stretch: false, resume: false };
    const reviewed = games.filter((g) => g.analysedAt && g.myColor);
    const done = answered(attempts, plan.day);
    const items = inPlay(plan);
    const open = openItem(plan, done);
    const finished = !open && items.every((x) => done.has(x.puzzle.id));
    return {
      ready: true,
      wanting: !plan.started && ((await this.refocused(plan)) || reviewed.some((g) => g.analysedAt! > plan.builtAt)),
      lines: planLines(plan, plan.items, reviewed.length > 0, now),
      shortLines: planLines(plan, plan.items.slice(0, plan.shortSize), reviewed.length > 0, now),
      minutes: plan.minutes,
      week,
      done: items.filter((x) => x !== open && done.has(x.puzzle.id)).length,
      total: items.length,
      answered: done,
      started: !!plan.started,
      short: !!plan.short,
      finished,
      stretch: finished && !plan.short && !!plan.stretch && !done.has(plan.stretch.puzzle.id),
      resume: !!open && now - at < RESUME_MS,
      recap: finished ? recapOf(attempts, summaries, plan.day) : undefined,
    };
  }

  /** The puzzle you are on, or the next one; null once the session is over. `stretch` asks for the harder one at the end. */
  async next(o: { short: boolean; stretch?: boolean }): Promise<DailyPick | null> {
    if (!(await this.plan()).plan || this.preparing) await this.prepare();
    await this.queue;
    const { plan } = await this.plan();
    if (!plan) return null;
    const done = answered(await this.source.deps.attempts(), plan.day);
    const items = inPlay({ ...plan, short: o.short });
    const open = openItem(plan, done);
    const item = open ?? (o.stretch ? plan.stretch : items.find((x) => !done.has(x.puzzle.id)));
    if (!item) return null;
    return this.pick(plan, items, item, o.short, open && plan.open);
  }

  private pick(plan: DayPlan, items: PlanItem[], item: PlanItem, short: boolean, at?: Place): DailyPick {
    const { puzzle, slot, why, ...opts } = item;
    const i = items.indexOf(item);
    return {
      puzzle,
      opts: {
        ...opts,
        daily: { day: plan.day, slot, focus: plan.focus, ...(short ? { short: true } : {}) },
        ...(at ? { at } : {}),
        keep: (place) => void this.keep(plan.day, puzzle.id, place, short),
      },
      ...(i >= 0 ? { position: `${i + 1} of ${items.length}` } : {}),
      label: slotLabel(slot, puzzle.source, this.clock()),
      why,
    };
  }

  private keep(day: string, puzzleId: string, place: Place | null, short: boolean): Promise<void> {
    return this.update((plan) => {
      // Past 4 in the morning, or already on another puzzle.
      if (!plan || plan.day !== day || (!place && plan.open?.puzzleId !== puzzleId)) return undefined;
      return { ...plan, started: true, short, open: place ?? undefined };
    });
  }
}
