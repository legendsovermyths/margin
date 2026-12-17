#!/usr/bin/env python3
"""Build Margin's own soft piece set from MPChess (Maxime Chupin, GPLv3+).

The silhouettes are MPChess's; the styling is ours: a soft top-to-bottom
three-stop gradient for volume, crisp thin rounded outlines of the same
weight on both colours, and nothing rasterised, so edges stay sharp.

    python3 scripts/build-margin-pieces.py
"""
import pathlib, re

SRC = pathlib.Path('src/renderer/assets/pieces/mpchess')
OUT = pathlib.Path('src/renderer/assets/pieces/margin')
OUT.mkdir(exist_ok=True)

# Both colours are drawn from MPChess's white pieces, so outlines and inner
# lines (drawn as strokes) are identical in shape and weight; only colours differ.
STYLE = {
    #     gradient stops (top, middle, bottom)          outline
    'w': (('#ffffff', '#f3f1ec', '#d3cec6'), '#2e2b28'),
    'b': (('#6d6965', '#4a4642', '#2b2825'), '#100f0e'),
}
STROKE_SCALE = 0.72


def build(name: str) -> str:
    color = name[0]
    (top, mid, bottom), outline = STYLE[color]
    svg = (SRC / f'w{name[1:]}').read_text()
    svg = re.sub(r'fill:#00000\d', 'fill:#000', svg)
    svg = svg.replace('fill:#fff', 'fill:url(#body)').replace('fill:#000', f'fill:{outline}')
    svg = svg.replace('stroke:#000', f'stroke:{outline}')
    svg = svg.replace('linejoin:miter', 'linejoin:round').replace('linecap:butt', 'linecap:round')
    svg = re.sub(r'stroke-width:([\d.]+)', lambda m: f'stroke-width:{float(m.group(1)) * STROKE_SCALE:.4f}', svg)
    head, body = svg.split('>', 1)
    body = body.rsplit('</svg>', 1)[0]
    # Vector only, no filters or shadow copies: filters are rasterised at the
    # SVG's small intrinsic size, and an offset copy reads as a ghosted edge.
    head = re.sub(r'width="[^"]*" height="[^"]*"', 'width="90" height="90" shape-rendering="geometricPrecision"', head)
    defs = (
        '<defs><linearGradient id="body" x1="0" y1="0" x2="0" y2="1">'
        f'<stop offset="0" stop-color="{top}"/><stop offset="0.5" stop-color="{mid}"/><stop offset="1" stop-color="{bottom}"/>'
        '</linearGradient></defs>'
    )
    # MPChess draws small; scale up about the bottom centre so pieces fill the square like other sets.
    return f'{head}>{defs}<g transform="translate(5 9.5) scale(1.08) translate(-5 -9.5)">{body}</g></svg>'


for f in sorted(SRC.glob('*.svg')):
    (OUT / f.name).write_text(build(f.name))
print(f'wrote {len(list(OUT.glob("*.svg")))} pieces to {OUT}')
