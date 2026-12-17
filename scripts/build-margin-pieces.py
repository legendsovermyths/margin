#!/usr/bin/env python3
"""Build Margin's own soft piece set from MPChess (Maxime Chupin, GPLv3+).

The silhouettes are MPChess's; the styling is ours: a soft top-to-bottom
gradient, rounded outlines of the same weight on both colours, light detail
lines on the black pieces, and a small drop shadow, for a soft, solid look.

    python3 scripts/build-margin-pieces.py
"""
import pathlib, re

SRC = pathlib.Path('src/renderer/assets/pieces/mpchess')
OUT = pathlib.Path('src/renderer/assets/pieces/margin')
OUT.mkdir(exist_ok=True)

# Both colours are drawn from MPChess's white pieces, so outlines and inner
# lines (drawn as strokes) are identical in shape and weight; only colours differ.
STYLE = {
    #     body top    body bottom  outline     detail lines
    'w': ('#ffffff', '#e2dfd9', '#57534e', '#57534e'),
    'b': ('#5d5a57', '#36332f', '#1d1b19', '#a8a39b'),
}
STROKE_SCALE = 0.8


def build(name: str) -> str:
    color = name[0]
    top, bottom, outline, detail = STYLE[color]
    svg = (SRC / f'w{name[1:]}').read_text()
    svg = re.sub(r'fill:#00000\d', 'fill:#000', svg)
    svg = svg.replace('fill:#fff', 'fill:url(#body)').replace('fill:#000', f'fill:{detail}')
    svg = svg.replace('stroke:#000', f'stroke:{outline}')
    svg = svg.replace('linejoin:miter', 'linejoin:round').replace('linecap:butt', 'linecap:round')
    svg = re.sub(r'stroke-width:([\d.]+)', lambda m: f'stroke-width:{float(m.group(1)) * STROKE_SCALE:.4f}', svg)
    head, body = svg.split('>', 1)
    body = body.rsplit('</svg>', 1)[0]
    # No SVG filters: they make the browser rasterise the piece at its small
    # intrinsic size and blur it when scaled. The shadow is a vector copy of
    # the silhouette, offset down and drawn translucent, so edges stay crisp.
    shadow = re.sub(r'(fill|stroke):(url\(#body\)|#[0-9a-fA-F]{3,6})', r'\1:#000', body)
    head = re.sub(r'width="[^"]*" height="[^"]*"', 'width="90" height="90"', head)
    defs = (
        '<defs>'
        f'<linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bottom}"/></linearGradient>'
        '</defs>'
    )
    # MPChess draws small; scale up about the bottom centre so pieces fill the square like other sets.
    fit = 'translate(5 9.5) scale(1.08) translate(-5 -9.5)'
    return (
        f'{head}>{defs}'
        f'<g transform="translate(0 0.13)" opacity="0.22"><g transform="{fit}">{shadow}</g></g>'
        f'<g transform="{fit}">{body}</g></svg>'
    )


for f in sorted(SRC.glob('*.svg')):
    (OUT / f.name).write_text(build(f.name))
print(f'wrote {len(list(OUT.glob("*.svg")))} pieces to {OUT}')
