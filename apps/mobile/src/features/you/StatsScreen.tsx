import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { CountGroup, StatGroup } from '@margin/core/play/stats';
import type { TimeClass } from '@margin/core/types';
import { yourStats } from '@margin/app/journey/journey';
import { className, winShare } from '@margin/app/journey/words';
import { formatPct } from '@margin/app/lib/format';
import { Choice, Empty } from '../../design/components';
import { Columns, usePage } from '../../design/Page';
import { color, font, space } from '../../design/tokens';
import { Block, p } from './parts';
import { useJourney } from './useJourney';

const PERIODS = [
  { id: 'all', label: 'All time' },
  { id: '90', label: '90 days' },
  { id: '30', label: '30 days' },
  { id: '7', label: '7 days' },
] as const;

/** Your results split every way, with a remark only where it is more than chance. */
export function StatsScreen() {
  const data = useJourney();
  const { two, page } = usePage();
  const [speed, setSpeed] = useState<TimeClass | 'all'>();
  const [days, setDays] = useState<(typeof PERIODS)[number]['id']>('all');
  const at = speed ?? data?.journey.main ?? 'all';
  const stats = useMemo(() => data && yourStats(data.games, data.summaries, data.now, { ...(at === 'all' ? {} : { timeClass: at }), ...(days === 'all' ? {} : { days: Number(days) }) }), [data, at, days]);
  if (!data || !stats) return <View style={s.root} />;
  const blocks = [...stats.groups.map((g) => <Split key={g.id} g={g} />), ...stats.counts.map((c) => <Counts key={c.id} c={c} />)];
  // Down the left column, then down the right, balanced by how many rows each has.
  const sizes = [...stats.groups, ...stats.counts].map((g) => g.rows.length + 3);
  const total = sizes.reduce((a, b) => a + b, 0);
  let sum = 0;
  const half = two ? sizes.findIndex((n) => (sum += n) >= total / 2) + 1 : blocks.length;
  return (
    <ScrollView style={s.root} contentContainerStyle={s.body} testID="stats">
      <View style={page}>
        <View style={s.filters}>
          <Choice label="Speed" value={at} onChange={setSpeed} items={[...data.journey.classes.map((c) => ({ id: c as TimeClass | 'all', label: className(c) })), { id: 'all', label: 'All' }]} />
          <Choice label="Period" value={days} onChange={setDays} items={[...PERIODS]} />
        </View>
        {stats.games ? (
          <>
            <Text style={[p.quiet, s.basis]}>
              {stats.games} {stats.games === 1 ? 'game' : 'games'}, {stats.reviewed} reviewed. Where nothing is said, the difference may be chance.
            </Text>
            <Columns left={blocks.slice(0, half)} right={blocks.slice(half)} />
          </>
        ) : (
          <Empty title="No games in this period" />
        )}
      </View>
    </ScrollView>
  );
}

function Split({ g }: { g: StatGroup }) {
  return (
    <Block title={g.title}>
      <View>
        <View style={s.row}>
          <Text style={[p.quiet, s.label]} />
          <Text style={s.colHead}>Games</Text>
          <Text style={s.colHead}>Won</Text>
          <Text style={s.colHead}>Accuracy</Text>
        </View>
        {g.rows.map((r) => (
          <View key={r.label} style={s.row}>
            <View style={s.label}>
              <Text style={s.name} numberOfLines={2}>
                {r.label}
              </Text>
              <View style={s.bar} accessibilityElementsHidden>
                <View style={[s.won, { flex: r.won }]} />
                <View style={[s.drawn, { flex: r.drawn }]} />
                <View style={[s.lost, { flex: r.lost }]} />
              </View>
            </View>
            <Text style={s.num}>{r.games}</Text>
            <Text style={s.num}>{winShare(r)}</Text>
            <Text style={[s.num, s.dim]}>{formatPct(r.accuracy, 0)}</Text>
          </View>
        ))}
      </View>
      {g.note && <Text style={s.note}>{g.note}</Text>}
    </Block>
  );
}

function Counts({ c }: { c: CountGroup }) {
  const most = Math.max(...c.rows.map((r) => r.count));
  return (
    <Block title={c.title}>
      <View>
        {c.rows.map((r) => (
          <View key={r.label} style={s.row}>
            <View style={s.label}>
              <Text style={s.name}>{r.label}</Text>
              <View style={[s.bar, s.count, { width: `${(100 * r.count) / most}%` }]} />
            </View>
            <Text style={s.num}>{r.count}</Text>
          </View>
        ))}
      </View>
    </Block>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space(5), paddingTop: space(3), paddingBottom: space(16) },
  filters: { gap: space(2) },
  basis: { marginTop: space(3) },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(2), paddingVertical: space(2) },
  label: { flex: 1, gap: 5 },
  name: { fontFamily: font.sans, fontSize: 15, lineHeight: 20, color: color.text },
  num: { width: 62, textAlign: 'right', fontFamily: font.mono, fontSize: 14, color: color.text, fontVariant: ['tabular-nums'] },
  colHead: { width: 62, textAlign: 'right', fontFamily: font.sans, fontSize: 12, lineHeight: 16, color: color.text3 },
  dim: { color: color.text3 },
  bar: { flexDirection: 'row', height: 3, borderRadius: 1.5, overflow: 'hidden', backgroundColor: color.raised },
  won: { backgroundColor: color.text2 },
  drawn: { backgroundColor: color.text3, opacity: 0.6 },
  lost: { backgroundColor: color.raised },
  count: { backgroundColor: color.text3 },
  note: { fontFamily: font.serif, fontSize: 17, lineHeight: 24, color: color.text },
});
