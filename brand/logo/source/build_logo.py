"""Builds the Point G masters: filled symbol, small-size cut, Inter Bold wordmark, lockups."""
import math, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

OUT = sys.argv[1]
FONT = sys.argv[2]
INK = "#000000"

def f(n): return f"{n:.2f}".rstrip("0").rstrip(".")

def symbol_path(R=86, w=28, start=45, bar_end=172, dot_r=16, cx=128, cy=128, dot_cx=None):
    dot_cx = cx if dot_cx is None else dot_cx
    h = w / 2
    a = math.radians(start)
    co, so = math.cos(a), math.sin(a)
    o0 = (cx + (R + h) * co, cy - (R + h) * so)       # outer start
    i0 = (cx + (R - h) * co, cy - (R - h) * so)       # inner start
    xi = cx + math.sqrt((R - h) ** 2 - h ** 2)         # inner circle meets bar bottom
    d = (f"M{f(o0[0])} {f(o0[1])}"
         f"A{f(R+h)} {f(R+h)} 0 1 0 {f(cx+R+h)} {f(cy)}"
         f"A{f(h)} {f(h)} 0 0 0 {f(cx+R)} {f(cy-h)}"
         f"L{f(bar_end)} {f(cy-h)}"
         f"A{f(h)} {f(h)} 0 0 0 {f(bar_end)} {f(cy+h)}"
         f"L{f(xi)} {f(cy+h)}"
         f"A{f(R-h)} {f(R-h)} 0 1 1 {f(i0[0])} {f(i0[1])}"
         f"A{f(h)} {f(h)} 0 0 0 {f(o0[0])} {f(o0[1])}Z"
         f"M{f(dot_cx-dot_r)} {f(cy)}a{f(dot_r)} {f(dot_r)} 0 1 0 {f(2*dot_r)} 0a{f(dot_r)} {f(dot_r)} 0 1 0 {f(-2*dot_r)} 0Z")
    return d

def svg(vb, body, title="Graphifai logo"):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}"><title>{title}</title>{body}</svg>\n'

# Symbol masters
main = symbol_path()
small = symbol_path(R=84, w=34, start=50, bar_end=178, dot_r=15, cx=126, dot_cx=119)
open(f"{OUT}/symbol.svg", "w").write(svg("0 0 256 256", f'<path fill="{INK}" d="{main}"/>'))
open(f"{OUT}/symbol-small.svg", "w").write(svg("0 0 256 256", f'<path fill="{INK}" d="{small}"/>', "Graphifai logo (small sizes)"))

# Wordmark from Inter Bold, tracked -1.5 %, i-tittles replaced by true circles (the data point).
font = TTFont(FONT)
gs, cmap, hmtx = font.getGlyphSet(), font.getBestCmap(), font["hmtx"]
upm, cap = font["head"].unitsPerEm, font["OS/2"].sCapHeight
CAP = 108                      # cap height in lockup units
s = CAP / cap
track = -0.015 * upm
text = "Graphifai"
xh = font["OS/2"].sxHeight

def glyph_d(name, dx, baseline, drop_dot=False, s=s):
    """SVG path of one glyph placed at dx/baseline; optionally drop contours above x-height (the tittle)."""
    from fontTools.pens.recordingPen import DecomposingRecordingPen
    rec = DecomposingRecordingPen(gs); gs[name].draw(rec)
    contours, cur = [], []
    for op, args in rec.value:
        cur.append((op, args))
        if op in ("closePath", "endPath"): contours.append(cur); cur = []
    out, dot = [], None
    for c in contours:
        ys = [p[1] for op, args in c for p in args]
        xs = [p[0] for op, args in c for p in args]
        if drop_dot and ys and min(ys) > xh + 20:
            dot = ((min(xs)+max(xs))/2, (min(ys)+max(ys))/2, (max(xs)-min(xs)), (max(ys)-min(ys)))
            continue
        out.append(c)
    pen = SVGPathPen(None)
    tp = TransformPen(pen, (s, 0, 0, -s, dx, baseline))
    for c in out:
        for op, args in c: getattr(tp, op)(*args)
    return pen.getCommands(), dot

def wordmark(x0, baseline, s=s):
    parts, x = [], x0
    for ch in text:
        name = cmap[ord(ch)]
        d, dot = glyph_d(name, x, baseline, drop_dot=(ch == "i"), s=s)
        parts.append(d)
        if dot:
            cxd, cyd, wd, hd = dot
            r = max(wd, hd) / 2 * s * 1.04            # a perfect circle, a hair larger than the square-ish tittle
            X, Y = x + cxd * s, baseline - cyd * s
            parts.append(f"M{f(X-r)} {f(Y)}a{f(r)} {f(r)} 0 1 0 {f(2*r)} 0a{f(r)} {f(r)} 0 1 0 {f(-2*r)} 0Z")
        x += (hmtx[name][0] + track) * s
    return " ".join(parts), x

# Measure the wordmark's ink box at origin
d0, adv = wordmark(0, 0)
bp = BoundsPen(None)
from fontTools.svgLib.path import parse_path
parse_path(d0, bp)
x_min, y_min, x_max, y_max = bp.bounds   # SVG coords (y down)
wm_w, wm_top, wm_bot = x_max - x_min, y_min, y_max

# Wordmark alone: pad 24 around ink
pad = 24
d, _ = wordmark(pad - x_min, pad - wm_top)
H = (wm_bot - wm_top) + 2 * pad
open(f"{OUT}/wordmark.svg", "w").write(svg(f"0 0 {f(wm_w + 2*pad)} {f(H)}", f'<path fill="{INK}" d="{d}"/>'))

# Horizontal lockup: symbol ink 42..228 wide (x), cap height centred on the symbol's centre line.
gap = 52
baseline = 128 + CAP / 2
tx = 228 + gap - x_min
dh, _ = wordmark(tx, baseline)
W = tx + x_max + 42
open(f"{OUT}/horizontal.svg", "w").write(svg(f"0 0 {f(W)} 256", f'<path fill="{INK}" d="{main}"/><path fill="{INK}" d="{dh}"/>'))

# Stacked lockup: symbol centred above the wordmark.
k = 0.62                                    # stacked wordmark at 62 % of the horizontal one
ss = s * k
SW = max(256, wm_w * k + 84)
sym_x = (SW - 256) / 2
by = 214 + 40 + (-wm_top * k)               # 40 units under the symbol ink
dst, _ = wordmark((SW - wm_w * k) / 2 - x_min * k, by, s=ss)
SH = by + wm_bot * k + 42
open(f"{OUT}/stacked.svg", "w").write(svg(f"0 0 {f(SW)} {f(SH)}", f'<g transform="translate({f(sym_x)} 0)"><path fill="{INK}" d="{main}"/></g><path fill="{INK}" d="{dst}"/>'))
print("ok", round(W), round(SW), round(SH))
