#!/usr/bin/env python3
"""Build Margin's own piece sets (Margin and Margin Soft) from MPChess (Maxime Chupin, GPLv3+).

The silhouettes are MPChess's; the styling is ours: a soft top-to-bottom
three-stop gradient for volume, crisp thin rounded outlines of the same
weight on both colours, and nothing rasterised, so edges stay sharp.

    python3 scripts/build-margin-pieces.py
"""
import pathlib, re

SRC = pathlib.Path('src/renderer/assets/pieces/mpchess')

# Both colours are drawn from MPChess's white pieces, so outlines and inner
# lines (drawn as strokes) are identical in shape and weight; only colours differ.
VARIANTS = {
    # Crisp: thin near-black outlines, top-to-bottom shading.
    'margin': {
        'w': (('#ffffff', '#f3f1ec', '#d3cec6'), '#2e2b28'),
        'b': (('#6d6965', '#4a4642', '#2b2825'), '#100f0e'),
        'stroke': 0.72,
        'gradient': ('0', '0', '0', '1'),
        'fit': (1.08, 9.5),
    },
    # Soft: bigger pieces, light from the top left, gentle outlines.
    'margin-soft': {
        'w': (('#ffffff', '#f1f0ee', '#c9c6c1'), '#5a5754'),
        'b': (('#6b6865', '#55524f', '#3a3835'), '#2a2826'),
        'stroke': 0.78,
        'gradient': ('0.15', '0', '0.85', '1'),
        'fit': (1.07, 9.75),
    },
}


def build(name: str, v: dict) -> str:
    color = name[0]
    (top, mid, bottom), outline = v[color]
    svg = (SRC / f'w{name[1:]}').read_text()
    svg = re.sub(r'fill:#00000\d', 'fill:#000', svg)
    svg = svg.replace('fill:#fff', 'fill:url(#body)').replace('fill:#000', f'fill:{outline}')
    svg = svg.replace('stroke:#000', f'stroke:{outline}')
    svg = svg.replace('linejoin:miter', 'linejoin:round').replace('linecap:butt', 'linecap:round')
    svg = re.sub(r'stroke-width:([\d.]+)', lambda m: f'stroke-width:{float(m.group(1)) * v["stroke"]:.4f}', svg)
    head, body = svg.split('>', 1)
    body = body.rsplit('</svg>', 1)[0]
    # Vector only, no filters or shadow copies: filters are rasterised at the
    # SVG's small intrinsic size, and an offset copy reads as a ghosted edge.
    head = re.sub(r'width="[^"]*" height="[^"]*"', 'width="90" height="90" shape-rendering="geometricPrecision"', head)
    x1, y1, x2, y2 = v['gradient']
    defs = (
        f'<defs><linearGradient id="body" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">'
        f'<stop offset="0" stop-color="{top}"/><stop offset="0.5" stop-color="{mid}"/><stop offset="1" stop-color="{bottom}"/>'
        '</linearGradient></defs>'
    )
    # MPChess draws small; scale up about the bottom centre so pieces fill the square.
    k, base = v['fit']
    return f'{head}>{defs}<g transform="translate(5 {base}) scale({k}) translate(-5 -{base})">{body}</g></svg>'


for variant, v in VARIANTS.items():
    out = pathlib.Path('src/renderer/assets/pieces') / variant
    out.mkdir(exist_ok=True)
    for f in sorted(SRC.glob('*.svg')):
        (out / f.name).write_text(build(f.name, v))
    print(f'wrote {variant}')
