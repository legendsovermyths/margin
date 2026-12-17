#!/usr/bin/env python3
"""Build Margin's puzzle set from the Lichess puzzle database (CC0).

Three steps (see docs/ARCHITECTURE.md, "Puzzle set"):

  1. select  – pick a balanced candidate pool from the Lichess CSV
       python3 scripts/build-puzzles.py select lichess_db_puzzle.csv candidates.tsv [count]
  2. verify  – re-check every solver move with Stockfish (scripts/verify-puzzles.py)
  3. pack    – write the verified puzzles, in candidate order, to the app
       python3 scripts/build-puzzles.py pack candidates.tsv verified.tsv [count]

Selection:
- only well-established puzzles: rating deviation <= 80, popularity >= 80
  (players liked it), >= 300 plays;
- every theme first gets its best puzzles (up to 3,000), so rare themes exist;
- the rest is spread evenly across 100-point rating bands, best first
  (score = popularity x log(plays));
- candidates are written in a stable hashed order, so any verified prefix is
  still a balanced sample of the selection.
Output: resources/puzzles/puzzles.tsv.gz
"""
import csv, gzip, hashlib, math, sys, collections

FIELDS = ('id', 'fen', 'moves', 'rating', 'rd', 'pop', 'plays', 'themes', 'game')


def select(src, out, target):
    theme_min = 3000
    rows, data = [], []
    with open(src, newline='') as f:
        r = csv.reader(f)
        next(r)
        for row in r:
            pid, fen, moves, rating, rd, pop, plays, themes, url = row[:9]
            rating, rd, pop, plays = int(rating), int(rd), int(pop), int(plays)
            if rd > 80 or pop < 80 or plays < 300:
                continue
            game = url.replace('https://lichess.org/', '')
            idx = len(data)
            data.append((pid, fen, moves, rating, rd, pop, plays, themes, game))
            rows.append((pop * math.log(plays), min(max(rating, 400), 3300) // 100, themes.split(), idx))
    print(f'{len(rows)} qualifying puzzles', file=sys.stderr)

    chosen = set()
    by_theme = collections.defaultdict(list)
    for score, _, themes, idx in rows:
        for t in themes:
            by_theme[t].append((score, idx))
    for items in by_theme.values():
        items.sort(reverse=True)
        chosen.update(idx for _, idx in items[:theme_min])
    print(f'{len(chosen)} from theme guarantees', file=sys.stderr)

    buckets = collections.defaultdict(list)
    for score, bucket, _, idx in rows:
        if idx not in chosen:
            buckets[bucket].append((score, idx))
    for b in buckets.values():
        b.sort(reverse=True)
    remaining = target - len(chosen)
    open_buckets = dict(buckets)
    taken = collections.Counter()
    while remaining > 0 and open_buckets:
        quota = max(1, remaining // len(open_buckets))
        for b in list(open_buckets):
            items = open_buckets[b]
            take = items[taken[b]:taken[b] + quota]
            chosen.update(idx for _, idx in take)
            taken[b] += len(take)
            remaining -= len(take)
            if taken[b] >= len(items):
                del open_buckets[b]
            if remaining <= 0:
                break

    order = sorted(chosen, key=lambda i: hashlib.sha1(data[i][0].encode()).digest())
    with open(out, 'w') as g:
        for i in order:
            g.write('\t'.join(str(x) for x in data[i]) + '\n')
    print(f'wrote {len(order)} candidates', file=sys.stderr)


def pack(cands, verified, target):
    ok = set()
    with open(verified) as f:
        for line in f:
            pid, status = line.rstrip('\n').split('\t')[:2]
            if status == 'ok':
                ok.add(pid)
    out = []
    with open(cands) as f:
        for line in f:
            row = line.rstrip('\n').split('\t')
            if row[0] in ok:
                out.append(row)
                if len(out) >= target:
                    break
    theme_names = sorted({t for r in out for t in r[7].split()})
    tindex = {t: i for i, t in enumerate(theme_names)}
    out.sort(key=lambda r: int(r[3]))
    with gzip.open('resources/puzzles/puzzles.tsv.gz', 'wt', compresslevel=9) as g:
        g.write('#themes\t' + ','.join(theme_names) + '\n')
        for pid, fen, moves, rating, rd, pop, plays, themes, game in out:
            t = ','.join(str(tindex[x]) for x in themes.split())
            g.write(f'{pid}\t{fen}\t{moves}\t{rating}\t{rd}\t{pop}\t{plays}\t{t}\t{game}\n')
    print(f'wrote {len(out)} verified puzzles ({len(ok)} verified), {len(theme_names)} themes', file=sys.stderr)


if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'select':
        select(sys.argv[2], sys.argv[3], int(sys.argv[4]) if len(sys.argv) > 4 else 1_100_000)
    elif cmd == 'pack':
        pack(sys.argv[2], sys.argv[3], int(sys.argv[4]) if len(sys.argv) > 4 else 1_000_000)
    else:
        sys.exit(__doc__)
