import { useMemo } from 'react';
import { StyleSheet, Text } from 'react-native';
import type { Path } from '@margin/core/analysis/tree';
import { lineMoves } from '@margin/core/analysis/variation';
import { color, font } from '../../design/tokens';
import { usePreview } from './store';

/** A line of moves: tap one to see its position on the board. `prefix` are preview moves already on the board before it. */
export function LineMoves({ fen, pv, base, prefix = [], max = 14, rows = 1 }: { fen: string; pv: readonly string[]; base: Path; prefix?: readonly string[]; max?: number; rows?: number }) {
  const moves = useMemo(() => lineMoves(fen, pv.slice(0, max)), [fen, pv, max]);
  const pin = usePreview((st) => st.pin);
  return (
    <Text style={s.line} numberOfLines={rows}>
      {moves.map((m, i) => {
        const [, turn, , , , full] = m.fenBefore.split(' ');
        const number = turn === 'w' ? `${full}. ` : i === 0 ? `${full}… ` : '';
        return (
          <Text key={i} onPress={() => pin({ base, ucis: [...prefix, ...moves.map((x) => x.uci)], at: prefix.length + i + 1 })} suppressHighlighting={false} accessibilityRole="button">
            {number}
            <Text style={i === 0 && s.first}>{m.san}</Text>{' '}
          </Text>
        );
      })}
    </Text>
  );
}

const s = StyleSheet.create({
  line: { flex: 1, fontFamily: font.mono, fontSize: 14, lineHeight: 24, color: color.text2 },
  first: { color: color.text },
});
