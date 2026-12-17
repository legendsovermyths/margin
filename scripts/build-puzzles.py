#!/usr/bin/env python3
"""Build Margin's puzzle set from the Lichess puzzle database (CC0).

Download https://database.lichess.org/lichess_db_puzzle.csv.zst, decompress it,
then run:  python3 scripts/build-puzzles.py lichess_db_puzzle.csv [count]

Selection:
- only reliably rated puzzles (rating deviation <= 90) that players liked
  (popularity >= 50) and that were played enough (>= 150 plays);
- every theme first gets its best puzzles (up to 2,000), so rare themes exist;
- the rest is spread evenly across 100-point rating bands, best first
  (score = popularity x log(plays)).
Output: resources/puzzles/puzzles.tsv.gz
"""
import csv, gzip, math, sys, collections

src = sys.argv[1]
target = int(sys.argv[2]) if len(sys.argv) > 2 else 500_000
THEME_MIN = 2000

rows = []  # (score, bucket, themes tuple, row index)
data = []
with open(src, newline='') as f:
    r = csv.reader(f)
    next(r)
    for row in r:
        pid, fen, moves, rating, rd, pop, plays, themes, url = row[:9]
        rating, rd, pop, plays = int(rating), int(rd), int(pop), int(plays)
        if rd > 90 or pop < 50 or plays < 150:
            continue
        game = url.replace('https://lichess.org/', '')
        idx = len(data)
        data.append((pid, fen, moves, rating, rd, pop, plays, themes, game))
        rows.append((pop * math.log(plays), min(max(rating, 400), 3300) // 100, themes.split(), idx))
print(f'{len(rows)} qualifying puzzles', file=sys.stderr)

chosen = set()
by_theme = collections.defaultdict(list)
for score, bucket, themes, idx in rows:
    for t in themes:
        by_theme[t].append((score, idx))
for t, items in by_theme.items():
    items.sort(reverse=True)
    for _, idx in items[:THEME_MIN]:
        chosen.add(idx)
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
        start = taken[b]
        take = items[start:start + quota]
        for _, idx in take:
            chosen.add(idx)
        taken[b] += len(take)
        remaining -= len(take)
        if taken[b] >= len(items):
            del open_buckets[b]
        if remaining <= 0:
            break

theme_names = sorted({t for i in chosen for t in data[i][7].split()})
tindex = {t: i for i, t in enumerate(theme_names)}
out = sorted(chosen, key=lambda i: data[i][3])
with gzip.open('resources/puzzles/puzzles.tsv.gz', 'wt', compresslevel=9) as g:
    g.write('#themes\t' + ','.join(theme_names) + '\n')
    for i in out:
        pid, fen, moves, rating, rd, pop, plays, themes, game = data[i]
        t = ','.join(str(tindex[x]) for x in themes.split())
        g.write(f'{pid}\t{fen}\t{moves}\t{rating}\t{rd}\t{pop}\t{plays}\t{t}\t{game}\n')
print(f'wrote {len(out)} puzzles, {len(theme_names)} themes', file=sys.stderr)
