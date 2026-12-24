import { PHONE_MAX_DEPTH } from './engine';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { LiveEvent } from '@margin/core/engine/types';
import type { ExplorerResponse } from '@margin/core/net/types';
import type { TablebaseCategory, TablebaseResult, TimeClass } from '@margin/core/types';
import { formatEval } from '@margin/core/maths/winprob';
import { capitalise, formatDate } from '@margin/app/lib/format';
import { MY_TIMES } from '@margin/core/openings/filters';
import { ENOUGH_GAMES, countsText, noGamesText, scorePct, type MyGames, type MyMoves } from '@margin/core/openings/myGames';
import { Button } from '../../design/components';
import { showMenu } from '../../design/sheet';
import { color, font, space } from '../../design/tokens';
import { LineMoves } from './LineMoves';
import { compact, pct, resultShares } from './logic';
import { useBoard } from './store';
import { setView, useView } from './view';

// The desktop's eval and result-bar colours (tokens.css --eval-white / --eval-black).
const EVAL_WHITE = '#D9D4C7';
const EVAL_BLACK = '#2A2C31';
const DRAW_GREY = '#8A877F';

function Num({ on, label, onPress }: { on: boolean; label: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} hitSlop={4} accessibilityRole="button" accessibilityState={{ selected: on }} style={[s.num, on && s.numOn]}>
      <Text style={[s.numText, on && s.numTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function engineMeta(ev?: LiveEvent): string {
  return ev ? `depth ${ev.depth}${ev.nps ? ` · ${(ev.nps / 1e6).toFixed(1)}M nps` : ''}${ev.done && !ev.terminal ? ' · stopped' : ''}` : 'thinking';
}

const TERMINAL = { checkmate: 'Checkmate', stalemate: 'Stalemate', insufficient: 'Draw by insufficient material', repetition: 'Draw by repetition', 'fifty-moves': 'Draw by the 50-move rule' };
export const terminalText = (t: keyof typeof TERMINAL): string => TERMINAL[t];

/** All engine lines with the line and depth settings; tap a move to see it on the board. */
export function EnginePanel({ ev, fen, threat, compact }: { ev?: LiveEvent; fen: string; threat?: { text?: string; unavailable?: boolean }; compact?: boolean }) {
  const v = useView();
  const base = useBoard((st) => st.path);
  if (!v.engine) {
    return (
      <View style={s.panel}>
        <Text style={s.quietText}>The engine is off.</Text>
        <Button label="Turn on the engine" variant="plain" onPress={() => setView({ engine: true })} style={s.selfStart} />
      </View>
    );
  }
  return (
    <View style={s.panel}>
      {!compact && (
        <View style={s.head}>
          <Text style={s.meta}>{engineMeta(ev)}</Text>
        </View>
      )}
      <View style={s.controls}>
        <Text style={s.controlLabel}>Lines</Text>
        {[1, 2, 3, 4, 5].map((n) => (
          <Num key={n} on={v.lines === n} label={String(n)} onPress={() => setView({ lines: n })} />
        ))}
        <Text style={[s.controlLabel, s.controlGap]}>Depth</Text>
        {(
          [
            [0, String(PHONE_MAX_DEPTH)],
            [20, '20'],
            [30, '30'],
          ] as const
        ).map(([d, l]) => (
          <Num key={d} on={v.depthCap === d} label={l} onPress={() => setView({ depthCap: d })} />
        ))}
      </View>
      {ev?.terminal ? (
        <Text style={s.bodyText}>{terminalText(ev.terminal)}</Text>
      ) : (
        <View>
          {(ev?.lines ?? []).map((l) => (
            <View key={l.rank} style={s.line}>
              <Text style={s.lineEval}>{formatEval(l)}</Text>
              <LineMoves fen={fen} pv={l.pvUci} base={base} rows={2} />
            </View>
          ))}
          {!ev && <Text style={s.quietText}>Starting the engine</Text>}
        </View>
      )}
      {v.threat && threat && (
        <Text style={s.threat}>
          <Text style={s.threatLabel}>Threat </Text>
          {threat.unavailable ? <Text style={s.threatLabel}>none while in check</Text> : <Text style={s.mono}>{threat.text ?? '…'}</Text>}
        </Text>
      )}
      {!compact && <Text style={s.hint}>Tap a move to see it on the board.</Text>}
    </View>
  );
}

function ResultBar({ white, draws, black }: { white: number; draws: number; black: number }) {
  const { w, d, b } = resultShares(white, draws, black);
  return (
    <View style={s.rbar} accessibilityLabel={`White ${w}% · Draw ${d}% · Black ${b}%`}>
      <View style={[s.rseg, { flex: w, backgroundColor: EVAL_WHITE }]}>{w >= 14 && <Text style={[s.rtext, { color: EVAL_BLACK }]}>{w}%</Text>}</View>
      <View style={[s.rseg, { flex: d, backgroundColor: DRAW_GREY }]}>{d >= 14 && <Text style={[s.rtext, { color: color.bg }]}>{d}%</Text>}</View>
      <View style={[s.rseg, { flex: b, backgroundColor: EVAL_BLACK }]}>{b >= 14 && <Text style={[s.rtext, { color: EVAL_WHITE }]}>{b}%</Text>}</View>
    </View>
  );
}

/** What was played from here: by masters, on Lichess, or in your own games. */
export function ExplorerPanel({ data, mine, onOpenGame }: { data: ExplorerResponse | 'loading' | undefined; mine: MyGames | 'failed' | undefined; onOpenGame(id: string, ply: number): void }) {
  const v = useView();
  const play = useBoard((st) => st.play);
  if (!v.explorer) {
    return (
      <View style={s.panel}>
        <Text style={s.quietText}>The opening explorer is off.</Text>
        <Button label="Show the explorer" onPress={() => setView({ explorer: true })} style={s.selfStart} />
      </View>
    );
  }
  const total = data && data !== 'loading' && data.status === 'ok' ? data.result.white + data.result.draws + data.result.black : 0;
  return (
    <View style={s.panel}>
      <View style={s.controls} accessibilityRole="radiogroup" accessibilityLabel="Games database">
        <Num on={!v.myGames && v.explorerDb === 'masters'} label="Masters" onPress={() => setView({ myGames: false, explorerDb: 'masters' })} />
        <Num on={!v.myGames && v.explorerDb === 'lichess'} label="Lichess" onPress={() => setView({ myGames: false, explorerDb: 'lichess' })} />
        <Num on={v.myGames} label="My games" onPress={() => setView({ myGames: true })} />
        <View style={s.fill} />
        {v.myGames && <Num on={false} label={v.myTime === 'all' ? 'All times' : (MY_TIMES.find((t) => t.id === v.myTime)?.label ?? 'All times')} onPress={chooseTime} />}
      </View>
      {v.myGames ? (
        <MyGamesList data={mine} time={v.myTime} onOpenGame={onOpenGame} />
      ) : data === 'loading' || data === undefined ? (
        <Text style={s.quietText}>Loading</Text>
      ) : data.status === 'needs-token' ? (
        <Text style={s.bodyText}>The Lichess players database needs a Lichess token, which the iPhone app can't use yet. It works in Margin on your Mac.</Text>
      ) : data.status === 'error' ? (
        <Text style={s.quietText}>Explorer unavailable: {data.message}</Text>
      ) : !data.result.moves.length ? (
        <Text style={s.quietText}>No {v.explorerDb === 'masters' ? 'master' : 'Lichess'} games from this position</Text>
      ) : (
        <View>
          {data.result.moves.map((m) => {
            const n = m.white + m.draws + m.black;
            return (
              <Pressable key={m.uci} onPress={() => play(m.uci)} style={({ pressed }) => [s.exRow, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel={`${m.san}, ${pct(n, total)}% of games`}>
                <Text style={s.exSan}>{m.san}</Text>
                <Text style={s.exNum}>{pct(n, total)}%</Text>
                <Text style={[s.exNum, s.exCount]}>{compact(n)}</Text>
                <ResultBar white={m.white} draws={m.draws} black={m.black} />
              </Pressable>
            );
          })}
          <View style={[s.exRow, s.exTotal]}>
            <Text style={[s.exSan, s.quiet]}>Total</Text>
            <Text style={s.exNum} />
            <Text style={[s.exNum, s.exCount]}>{compact(total)}</Text>
            <ResultBar white={data.result.white} draws={data.result.draws} black={data.result.black} />
          </View>
          {data.result.topGames.length > 0 && (
            <View style={s.games}>
              <Text style={s.gamesTitle}>Top games</Text>
              {data.result.topGames.map((g) => (
                <Pressable key={g.id} onPress={() => void Linking.openURL(`https://lichess.org/${g.id}`)} style={({ pressed }) => [s.game, pressed && s.pressed]} accessibilityRole="link">
                  <Text style={s.gamePlayers} numberOfLines={1}>
                    {g.white} <Text style={s.rating}>{g.whiteRating}</Text> – {g.black} <Text style={s.rating}>{g.blackRating}</Text>
                  </Text>
                  <Text style={s.gameMeta}>{g.winner === 'white' ? '1–0' : g.winner === 'black' ? '0–1' : '½–½'}</Text>
                  <Text style={s.gameMeta}>{g.year}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function chooseTime() {
  showMenu({ title: 'Your games by time control', items: MY_TIMES.map((t) => ({ label: t.label, onPress: () => setView({ myTime: t.id }) })) });
}

function MyGamesList({ data, time, onOpenGame }: { data: MyGames | 'failed' | undefined; time: TimeClass | 'all'; onOpenGame(id: string, ply: number): void }) {
  if (!data) return <Text style={s.quietText}>Loading</Text>;
  if (data === 'failed') return <Text style={s.quietText}>Your games could not be read</Text>;
  const none = noGamesText(data, time);
  if (none) return <Text style={s.quietText}>{none}</Text>;
  return (
    <View testID="my-games">
      <MyMovesList title="You played" moves={data.yours} />
      <MyMovesList title="Played against you" moves={data.theirs} />
      <Text style={s.gamesTitle}>Latest</Text>
      {data.recent.map((g, i) => (
        <Pressable key={g.id} onPress={() => onOpenGame(g.id, g.ply)} style={({ pressed }) => [s.game, pressed && s.pressed]} accessibilityRole="button" accessibilityHint="Opens the game on the board" testID={`my-game-${i}`}>
          <Text style={s.mineSan}>{g.san}</Text>
          <Text style={s.gamePlayers} numberOfLines={1}>
            {g.opponent}
          </Text>
          <Text style={s.mineOutcome}>{g.outcome ? capitalise(g.outcome) : ''}</Text>
          <Text style={s.mineDate}>{formatDate(g.playedAt)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** One side's moves, with how the games went for you. */
function MyMovesList({ title, moves }: { title: string; moves: MyMoves }) {
  const play = useBoard((st) => st.play);
  if (!moves.games) return null;
  return (
    <View style={s.mine}>
      <Text style={s.gamesTitle}>
        {title} · {moves.games === 1 ? '1 game' : `${moves.games} games`}
        {moves.games >= ENOUGH_GAMES ? ` · you scored ${scorePct(moves)}%` : ''}
      </Text>
      {moves.moves.map((m) => (
        <Pressable key={m.uci} onPress={() => play(m.uci)} style={({ pressed }) => [s.exRow, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel={`${m.san}, ${m.games} games, ${countsText(m)}`}>
          <Text style={s.exSan}>{m.san}</Text>
          <Text style={s.mineCount}>{m.games}</Text>
          {m.games >= ENOUGH_GAMES ? (
            <>
              <View style={s.scoreBar}>
                <View style={[s.scoreFill, { width: `${scorePct(m)}%` }]} />
              </View>
              <Text style={s.exNum}>{scorePct(m)}%</Text>
            </>
          ) : (
            <Text style={s.mineText} numberOfLines={1}>
              {countsText(m)}
            </Text>
          )}
          {m.mistakes ? <Text style={s.mistakes}>{m.mistakes === 1 ? '1 mistake' : `${m.mistakes} mistakes`}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

const TB_LABEL: Record<TablebaseCategory, string> = {
  win: 'Win',
  'cursed-win': 'Win, but 50-move draw',
  'maybe-win': 'Probably win',
  draw: 'Draw',
  unknown: 'Unknown',
  'maybe-loss': 'Probably loss',
  'blessed-loss': 'Loss, but 50-move draw',
  loss: 'Loss',
};

function tbMark(c: TablebaseCategory): string {
  return c === 'win' || c === 'maybe-win' ? color.positive : c === 'loss' || c === 'maybe-loss' ? color.negative : color.text3;
}

export function TablebasePanel({ data, fen }: { data: TablebaseResult | null | 'loading'; fen: string }) {
  const play = useBoard((st) => st.play);
  const side = fen.split(' ')[1] === 'w' ? 'White' : 'Black';
  return (
    <View style={s.panel}>
      <Text style={s.metaSans}>Syzygy, perfect play</Text>
      {data === 'loading' ? (
        <Text style={s.quietText}>Looking up</Text>
      ) : !data ? (
        <Text style={s.quietText}>Tablebase unavailable (offline?)</Text>
      ) : (
        <>
          <Text style={s.bodyText}>
            {data.checkmate ? 'Checkmate' : data.stalemate ? 'Stalemate' : `${side} to move: ${TB_LABEL[data.category].toLowerCase()}`}
            {data.dtz ? <Text style={s.metaInline}> · DTZ {Math.abs(data.dtz)}</Text> : null}
            {data.dtm ? <Text style={s.metaInline}> · mate in {Math.ceil(Math.abs(data.dtm) / 2)}</Text> : null}
          </Text>
          <View>
            {(data.moves ?? []).map((m) => (
              <Pressable key={m.uci} onPress={() => play(m.uci)} style={({ pressed }) => [s.tbMove, { borderLeftColor: tbMark(m.category) }, pressed && s.pressed]} accessibilityRole="button">
                <Text style={s.tbSan}>{m.san}</Text>
                <Text style={s.tbLabel}>{TB_LABEL[m.category]}</Text>
                <Text style={s.tbDtz}>{m.dtz ? `DTZ ${Math.abs(m.dtz)}` : ''}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  panel: { paddingHorizontal: space(4), paddingVertical: space(3), gap: space(3) },
  selfStart: { alignSelf: 'flex-start' },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: space(3) },
  meta: { fontFamily: font.mono, fontSize: 12, color: color.text3, fontVariant: ['tabular-nums'] },
  metaSans: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  metaInline: { fontFamily: font.mono, fontSize: 13, color: color.text3 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: space(1) },
  controlLabel: { fontFamily: font.sans, fontSize: 13, color: color.text3, marginRight: space(1) },
  controlGap: { marginLeft: space(3) },
  num: { minWidth: 30, height: 28, paddingHorizontal: space(2), borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  numOn: { backgroundColor: color.raised },
  numText: { fontFamily: font.sansMedium, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  numTextOn: { color: color.text },
  line: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: space(1.5), gap: space(3) },
  pressed: { backgroundColor: color.raised },
  lineEval: {
    width: 56,
    paddingRight: space(2),
    textAlign: 'right',
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: color.ruleStrong,
    fontFamily: font.monoMedium,
    fontSize: 14,
    lineHeight: 24,
    color: color.text,
    fontVariant: ['tabular-nums'],
  },
  threat: { fontFamily: font.sans, fontSize: 13, color: color.text2 },
  threatLabel: { color: color.text3 },
  mono: { fontFamily: font.mono, color: color.text2 },
  hint: { fontFamily: font.sans, fontSize: 12, color: color.text3 },
  quietText: { fontFamily: font.sans, fontSize: 14, color: color.text3 },
  bodyText: { fontFamily: font.sans, fontSize: 14, lineHeight: 20, color: color.text2 },
  quiet: { color: color.text3 },
  rbar: { flex: 1, flexDirection: 'row', height: 16, borderRadius: 3, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: color.rule },
  rseg: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  rtext: { fontFamily: font.mono, fontSize: 10, fontVariant: ['tabular-nums'] },
  exRow: { flexDirection: 'row', alignItems: 'center', height: 36, gap: space(2) },
  exTotal: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.rule, marginTop: space(1) },
  exSan: { width: 64, fontFamily: font.mono, fontSize: 15, color: color.text },
  exNum: { width: 40, textAlign: 'right', fontFamily: font.mono, fontSize: 13, color: color.text2, fontVariant: ['tabular-nums'] },
  exCount: { width: 48, color: color.text3 },
  games: { marginTop: space(3) },
  gamesTitle: { fontFamily: font.sans, fontSize: 12, color: color.text3, marginBottom: space(1) },
  game: { flexDirection: 'row', alignItems: 'center', height: 36, gap: space(2) },
  gamePlayers: { flex: 1, fontFamily: font.sans, fontSize: 13, color: color.text },
  rating: { fontFamily: font.mono, fontSize: 12, color: color.text3 },
  gameMeta: { width: 36, textAlign: 'right', fontFamily: font.mono, fontSize: 12, color: color.text3 },
  fill: { flex: 1 },
  mine: { marginBottom: space(3) },
  mineCount: { width: 28, textAlign: 'right', fontFamily: font.mono, fontSize: 13, color: color.text3, fontVariant: ['tabular-nums'] },
  mineText: { flex: 1, fontFamily: font.sans, fontSize: 13, color: color.text2 },
  scoreBar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: color.raised, overflow: 'hidden' },
  scoreFill: { height: 4, backgroundColor: color.text2 },
  mistakes: { fontFamily: font.sans, fontSize: 12, color: color.accentInk },
  mineSan: { width: 64, fontFamily: font.mono, fontSize: 14, color: color.text },
  mineOutcome: { fontFamily: font.sans, fontSize: 13, color: color.text3 },
  mineDate: { width: 60, textAlign: 'right', fontFamily: font.mono, fontSize: 12, color: color.text3 },
  tbMove: { flexDirection: 'row', alignItems: 'center', height: 36, gap: space(2), paddingLeft: space(2), borderLeftWidth: 2 },
  tbSan: { width: 64, fontFamily: font.mono, fontSize: 15, color: color.text },
  tbLabel: { flex: 1, fontFamily: font.sans, fontSize: 13, color: color.text2 },
  tbDtz: { fontFamily: font.mono, fontSize: 12, color: color.text3 },
});
