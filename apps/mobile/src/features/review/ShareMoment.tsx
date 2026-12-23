import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View, type ViewInstance } from 'react-native';
import { ImageFormat, makeImageFromView } from '@shopify/react-native-skia';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { Key, Shape } from '../../board';
import { useBoardLook } from '../../data/appearance';
import { showMessage } from '../../design/sheet';
import { color, font, space } from '../../design/tokens';
import { ReviewBoard } from './BoardParts';

export interface SharedMoment {
  fen: string;
  orientation: 'white' | 'black';
  lastMove: [Key, Key];
  shapes: Shape[];
  headline: string;
  text: string;
  /** "FritoBandito – anibitte · 20 Dec 2026". */
  caption: string;
}

const SIZE = 344;
/** Long enough for the board to have drawn itself. */
const SETTLE_MS = 350;

/** A moment as a picture: drawn over the screen for a blink, captured, and handed to the share sheet. */
export function ShareMoment({ moment, onDone }: { moment: SharedMoment; onDone(): void }) {
  const ref = useRef<ViewInstance>(null);
  const look = useBoardLook();
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      void (async () => {
        try {
          const image = await makeImageFromView(ref as unknown as Parameters<typeof makeImageFromView>[0]);
          if (!image) throw new Error('The picture came out empty.');
          const file = new File(Paths.cache, 'margin-moment.png');
          file.create({ overwrite: true });
          await file.write(image.encodeToBytes(ImageFormat.PNG));
          await Sharing.shareAsync(file.uri, { mimeType: 'image/png', dialogTitle: 'Share this moment' });
        } catch (e) {
          void showMessage({ title: 'Could not share the picture', message: (e as Error).message });
        } finally {
          if (alive) onDone();
        }
      })();
    }, SETTLE_MS);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [onDone]);
  return (
    <View style={s.over}>
      <View ref={ref} collapsable={false} style={s.card}>
        <ReviewBoard
          fen={moment.fen}
          orientation={moment.orientation}
          lastMove={moment.lastMove}
          shapes={moment.shapes}
          theme={look.theme}
          pieceSet={look.pieceSet}
          size={SIZE}
          exploring={false}
          onPromote={() => {}}
          onPromoCancel={() => {}}
        />
        <Text style={s.headline}>{moment.headline}</Text>
        <Text style={s.text}>{moment.text}</Text>
        <View style={s.foot}>
          <Text style={s.caption} numberOfLines={1}>
            {moment.caption}
          </Text>
          <Text style={s.mark}>Margin</Text>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  over: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: color.bg, alignItems: 'center', justifyContent: 'center' },
  card: { width: SIZE + 2 * space(5), padding: space(5), backgroundColor: color.bg },
  headline: { marginTop: space(4), fontFamily: font.serifMedium, fontSize: 22, lineHeight: 28, color: color.text },
  text: { marginTop: space(1), fontFamily: font.sans, fontSize: 16, lineHeight: 23, color: color.text },
  foot: { flexDirection: 'row', alignItems: 'baseline', gap: space(3), marginTop: space(4) },
  caption: { flex: 1, fontFamily: font.sans, fontSize: 13, color: color.text3 },
  mark: { fontFamily: font.serif, fontSize: 15, color: color.text3 },
});
