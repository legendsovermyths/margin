import { useState } from 'react';
import type { Bubble } from '@margin/core/explain/bubble';
import { REPORTS_KEY, addReport, buildReport, type Report } from '@margin/core/guide/report';
import { isError } from '@margin/core/classify/classify';
import { Button } from '../../design/components';
import { db } from '../../db/schema';
import { useApp } from '../../lib/appState';
import { formatDate } from '../../lib/format';
import { copyMoment } from './momentImage';
import type { ReviewData } from './useReviewData';

/** Quiet extras for a move: copy it as a picture, or say the review got it wrong. */
export function MoveTools({ data, index, bubble, orientation }: { data: ReviewData; index: number; bubble: Bubble; orientation: 'white' | 'black' }) {
  const [copied, setCopied] = useState<'done' | 'failed'>();
  const [report, setReport] = useState<'asking' | 'saved'>();
  const [note, setNote] = useState('');
  const pieceSet = useApp((s) => s.settings?.pieceSet ?? 'margin');
  const level = useApp((s) => s.settings?.level ?? 'auto');
  const { game } = data;
  const ply = data.plies[index]!;
  const cls = data.classify!.moves[index]!;
  const best = data.evals[index]?.lines[0]?.pvUci[0];

  const copy = () =>
    copyMoment({
      fen: ply.fenAfter,
      orientation,
      played: ply.uci,
      better: isError(cls.cls) && best !== ply.uci ? best : undefined,
      headline: bubble.headline,
      text: bubble.sentence,
      caption: `${game.white.name} – ${game.black.name}${game.playedAt ? ` · ${formatDate(game.playedAt, true)}` : ''}`,
      pieceSet,
    }).then(
      () => setCopied('done'),
      () => setCopied('failed'),
    );

  const save = async () => {
    const r = buildReport({ game, ply, index, text: `${bubble.headline}. ${bubble.sentence}`, classification: cls, before: data.evals[index], after: data.evals[index + 1], level, note });
    await db.transaction('rw', db.meta, async () => {
      const saved = ((await db.meta.get(REPORTS_KEY))?.value as Report[] | undefined) ?? [];
      await db.meta.put({ key: REPORTS_KEY, value: addReport(saved, r) });
    });
    setReport('saved');
  };

  if (report === 'asking')
    return (
      <form
        className="mp-report"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input className="field-input" autoFocus placeholder="What’s wrong with it? (optional)" aria-label="What’s wrong with it?" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setReport(undefined)} />
        <Button size="sm" type="submit">
          Save
        </Button>
      </form>
    );
  return (
    <>
      <button className="mp-link" onClick={() => void copy()}>
        {copied === 'done' ? 'Copied' : copied === 'failed' ? 'Could not copy' : 'Copy as image'}
      </button>
      {report === 'saved' ? (
        <span className="mp-time t-3">Saved in Settings, under Reports</span>
      ) : (
        <button className="mp-link" onClick={() => setReport('asking')}>
          This looks wrong
        </button>
      )}
    </>
  );
}
