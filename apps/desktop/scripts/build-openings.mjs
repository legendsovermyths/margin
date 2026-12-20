// Compiles the lichess chess-openings TSVs into a position → opening map.
// Every position along every named line is "book"; named positions carry their name.
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chessops/chess';
import { makeFen, INITIAL_FEN, parseFen } from 'chessops/fen';
import { parseSan } from 'chessops/san';

const fenKey = (fen) => fen.split(' ').slice(0, 4).join(' ');
const names = [];
const positions = {};

for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const lines = readFileSync(new URL(`../resources/openings/${f}.tsv`, import.meta.url), 'utf8').trim().split('\n').slice(1);
  for (const line of lines) {
    const [eco, name, pgn] = line.split('\t');
    const pos = Chess.fromSetup(parseFen(INITIAL_FEN).unwrap()).unwrap();
    const sans = pgn.replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/);
    let ok = true;
    for (const san of sans) {
      const mv = parseSan(pos, san);
      if (!mv) {
        ok = false;
        console.warn('bad line', eco, name, pgn);
        break;
      }
      pos.play(mv);
      const k = fenKey(makeFen(pos.toSetup()));
      if (!(k in positions)) positions[k] = -1;
    }
    if (!ok) continue;
    const k = fenKey(makeFen(pos.toSetup()));
    // Prefer the first (shortest, most general) name when transpositions collide.
    if (positions[k] === -1) {
      names.push([eco, name]);
      positions[k] = names.length - 1;
    }
  }
}

writeFileSync(new URL('../../../packages/core/openings/openings.json', import.meta.url), JSON.stringify({ names, positions }));
console.log(`${names.length} named positions, ${Object.keys(positions).length} book positions`);
