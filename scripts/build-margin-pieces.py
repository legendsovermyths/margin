#!/usr/bin/env python3
"""Build Margin's own soft piece set from MPChess (Maxime Chupin, GPLv3+).

The silhouettes are MPChess's; the styling is ours: a soft top-to-bottom
gradient, rounded charcoal outlines, warm light detail lines on the black
pieces, and a small drop shadow, for a soft, solid look.

    python3 scripts/build-margin-pieces.py
"""
import pathlib, re

SRC = pathlib.Path('src/renderer/assets/pieces/mpchess')
OUT = pathlib.Path('src/renderer/assets/pieces/margin')
OUT.mkdir(exist_ok=True)

DEFS = {
    'w': ('#ffffff', '#d8d5cf', '#3b3834'),
    'b': ('#6a6764', '#3a3836', '#22201e'),
}
DETAIL_ON_BLACK = '#dcd8d0'

def build(name: str) -> str:
    color = name[0]
    top, bottom, outline = DEFS[color]
    svg = (SRC / name).read_text()
    svg = re.sub(r'fill:#00000\d', 'fill:#000', svg)
    if color == 'w':
        svg = svg.replace('fill:#fff', 'fill:url(#body)').replace('fill:#000', f'fill:{outline}')
        svg = svg.replace('stroke:#000', f'stroke:{outline}')
    else:
        svg = svg.replace('fill:#000', 'fill:url(#body)').replace('fill:#fff', f'fill:{DETAIL_ON_BLACK}')
        svg = svg.replace('stroke:#000', f'stroke:{outline}')
    svg = svg.replace('linejoin:miter', 'linejoin:round').replace('linecap:butt', 'linecap:round')
    head, body = svg.split('>', 1)
    body = body.rsplit('</svg>', 1)[0]
    defs = (
        '<defs>'
        f'<linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bottom}"/></linearGradient>'
        '<filter id="shadow" x="-20%" y="-20%" width="140%" height="150%">'
        '<feDropShadow dx="0" dy="0.14" stdDeviation="0.09" flood-color="#000" flood-opacity="0.32"/></filter>'
        '</defs>'
    )
    # MPChess draws small; scale up about the bottom centre so pieces fill the square like other sets.
    return f'{head}>{defs}<g filter="url(#shadow)"><g transform="translate(5 9.5) scale(1.08) translate(-5 -9.5)">{body}</g></g></svg>'

for f in sorted(SRC.glob('*.svg')):
    (OUT / f.name).write_text(build(f.name))
print(f'wrote {len(list(OUT.glob("*.svg")))} pieces to {OUT}')
