#!/usr/bin/env python3
"""Re-check every solver move of every candidate puzzle with Stockfish.

  python3 scripts/verify-puzzles.py candidates.tsv verified.tsv [nodes] [workers]

A puzzle is kept only if, at every solver move, Stockfish (MultiPV 2, fixed
node budget, fresh hash per puzzle) agrees the puzzle move is the one clear
answer:
- it is the engine's top move, and
- the runner-up is clearly worse: at least 15 win-% points below, or the
  top move mates and the runner-up does not, or mates strictly slower;
- equal-length mates are only tolerated on the final move (the trainer
  accepts any checkmate there);
- on the final move, a different top move is fine when the puzzle move also
  mates in one.
A fast pass runs at the given node budget; any puzzle it rejects is checked
again at ten times the budget, so search noise never discards a good puzzle
(the deeper verdict is final). Results are appended (id, ok|reason) so the run
can be stopped and resumed.
"""
import math, multiprocessing as mp, os, subprocess, sys, time

ENGINE = os.environ.get('STOCKFISH', '/opt/homebrew/bin/stockfish')
MIN_GAP = 15.0
_eng = None
_nodes = 80_000


def win(score):
    kind, v = score
    if kind == 'mate':
        return 100.0 if v > 0 else 0.0
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * v)) - 1)


class Engine:
    def __init__(self):
        self.p = subprocess.Popen([ENGINE], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)
        self.send('uci'); self.wait('uciok')
        self.send('setoption name Threads value 1')
        self.send('setoption name Hash value 32')
        self.send('setoption name MultiPV value 2')
        self.ready()

    def send(self, s):
        self.p.stdin.write(s + '\n')

    def wait(self, token):
        while True:
            line = self.p.stdout.readline()
            if not line:
                raise RuntimeError('engine died')
            if line.startswith(token):
                return line

    def ready(self):
        self.send('isready'); self.wait('readyok')

    def search(self, fen, moves, nodes, searchmove=None):
        self.send(f'position fen {fen}' + (' moves ' + ' '.join(moves) if moves else ''))
        self.send(f'go nodes {nodes}' + (f' searchmoves {searchmove}' if searchmove else ''))
        lines = {}
        while True:
            line = self.p.stdout.readline()
            if not line:
                raise RuntimeError('engine died')
            if line.startswith('bestmove'):
                return [lines[k] for k in sorted(lines)]
            if not line.startswith('info') or ' pv ' not in line or ' score ' not in line:
                continue
            t = line.split()
            if 'lowerbound' in t or 'upperbound' in t:
                continue
            k = int(t[t.index('multipv') + 1]) if 'multipv' in t else 1
            si = t.index('score')
            lines[k] = ((t[si + 1], int(t[si + 2])), t[t.index('pv') + 1])


def check(row):
    pid, status = check_at(row, _nodes)
    if status != 'ok' and not status.startswith('error'):
        pid, status = check_at(row, _nodes * 10)
    return pid, status


def check_at(row, nodes):
    global _eng
    pid, fen, moves = row[0], row[1], row[2].split()
    try:
        if _eng is None:
            _eng = Engine()
        _eng.send('ucinewgame'); _eng.ready()
        for i in range(1, len(moves), 2):
            final = i >= len(moves) - 2
            exp = moves[i]
            res = _eng.search(fen, moves[:i], nodes)
            if not res:
                return pid, 'nolines'
            (s1, m1) = res[0]
            if m1 != exp:
                if final:
                    mate = next((s for s, m in res if m == exp), None)
                    if mate is None:
                        mate = _eng.search(fen, moves[:i], 2000, exp)[0][0]
                    if mate == ('mate', 1):
                        continue
                return pid, f'notbest@{i}'
            if len(res) < 2:
                continue  # only legal move
            s2 = res[1][0]
            if s1[0] == 'mate' and s1[1] > 0:
                if s2[0] == 'mate' and s2[1] > 0:
                    if s2[1] > s1[1] or (final and s2[1] == s1[1]):
                        continue
                    return pid, f'twomates@{i}'
                continue
            if win(s1) - win(s2) < MIN_GAP:
                return pid, f'gap@{i}'
        return pid, 'ok'
    except Exception as e:  # restart the engine on the next puzzle
        _eng = None
        return pid, f'error:{e}'


def init(nodes):
    global _nodes
    _nodes = nodes


if __name__ == '__main__':
    cands, out = sys.argv[1], sys.argv[2]
    nodes = int(sys.argv[3]) if len(sys.argv) > 3 else 40_000
    workers = int(sys.argv[4]) if len(sys.argv) > 4 else max(1, os.cpu_count() - 1)
    done = set()
    if os.path.exists(out):
        with open(out) as f:
            done = {l.split('\t', 1)[0] for l in f}
    rows = []
    with open(cands) as f:
        for line in f:
            r = line.rstrip('\n').split('\t')
            if r[0] not in done:
                rows.append(r)
    print(f'{len(done)} done, {len(rows)} to verify, {nodes} nodes, {workers} workers', flush=True)
    t0, n, ok = time.time(), 0, 0
    with open(out, 'a') as g, mp.Pool(workers, initializer=init, initargs=(nodes,)) as pool:
        for pid, status in pool.imap(check, rows, chunksize=32):
            g.write(f'{pid}\t{status}\n')
            n += 1
            ok += status == 'ok'
            if n % 5000 == 0:
                g.flush()
                rate = n / (time.time() - t0)
                print(f'{n}/{len(rows)} ok={ok / n:.1%} {rate:.1f}/s eta {(len(rows) - n) / rate / 3600:.1f}h', flush=True)
