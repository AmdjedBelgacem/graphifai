# Graphifai logo guidelines

## 1. The logo

**Idea.** A G whose bar reaches out to a single data point: the model meeting real data. The same round dot returns as the tittles of the two i's in the wordmark.

| Version | File (in `final/`) | Use it for |
|---|---|---|
| Horizontal (primary) | `horizontal.svg` | Site header, documents, README |
| Stacked | `stacked.svg` | Square spaces, splash screens, slides |
| Symbol | `symbol.svg` | Avatars, app chrome, anywhere the name is already nearby |
| Symbol, small cut | `symbol-small.svg` | 32 px and below: heavier strokes, wider gap between dot and bar |
| Wordmark | `wordmark.svg` | Only where the symbol already appears nearby |
| App icon | `symbol-app-icon.svg` | White symbol on a Graphifai Blue rounded square |
| Web icons | `web/` | `favicon.ico`, `favicon.svg`, PNG icons, `site.webmanifest`, `head-snippet.html` |

Each version comes in black (`-black`), white (`-white`) and Graphifai Blue (`-mono-0071e3`), as SVG plus PNG.

## 2. Clear space

The unit is **the diameter of the dot** (1/8 of the symbol's height). Keep **2 dots** clear on every side, and **1 dot** for the app icon tile. The clear space scales with the logo.

## 3. Minimum size

| Version | Screen | Print |
|---|---|---|
| Horizontal | 96 px wide | 25 mm wide |
| Stacked | 64 px wide | 18 mm wide |
| Symbol | 24 px (16–32 px: use `symbol-small.svg` / `favicon.svg`) | 6 mm |

## 4. Colour

| Name | HEX | RGB | CMYK | Pantone (nearest) |
|---|---|---|---|---|
| Graphifai Blue | `#0071E3` | 0 113 227 | 100 50 0 11 | 2175 C |
| Blue on dark | `#0A84FF` | 10 132 255 | 96 48 0 0 | 2172 C |
| Ink | `#1D1D1F` | 29 29 31 | 6 6 0 88 | Black 6 C |
| Paper | `#F5F5F7` | 245 245 247 | 1 1 0 3 | — |

The CMYK and Pantone values are conversions. Check them against a printed swatch book before the first print run.

**Approved pairs:**
- Blue or ink on white or paper.
- White on Graphifai Blue.
- White or `#0A84FF` on ink or the dark app window (`#0F0F10`).
- Black on white for one-colour print.

On photos, use the white or black version on a calm area.

## 5. Typography

- **Wordmark:** Inter Bold (weight 700, optical size 32). Tracking is −1.5 %, and the i-dots are replaced with true circles. The letters are converted to outlines, so the wordmark never needs the font installed. Don't retype it.
- **Product type:** the system stack (SF Pro on Apple devices), falling back to Inter.
- **Licence:** Inter is free under the SIL Open Font License, which allows logo use.

## 6. Don'ts

Don't do any of the following:
- stretch, squash or rotate the logo
- recolour it outside the palette
- add shadows, outlines, gradients or glows
- move the dot or close the gap between the dot and the bar
- rearrange or resize the parts of a lockup
- use the large symbol below 24 px (use the small cut instead)
- place it on a busy background without a calm area around it

## 7. Files and source

- **`final/`**: the masters and every colour version.
- **`final/web/`**: the browser and PWA icon set. Paste `head-snippet.html` into the page `<head>`.
- **`board/presentation.html`**: the presentation, with mockups in use.
- **`source/build_logo.py`**: rebuilds every master from the geometry. The symbol is an 86-unit ring with a 28-unit stroke, open from −45° to 0°. The bar ends at x = 172, and the dot has radius 16 at the centre. The wordmark comes from Inter.
- **`exploration/`**: the three first-round concepts.

## 8. Open items

- **Trademark:** run a professional search (trademark databases and a reverse image search) before public launch. G-with-dot marks exist, so check them specifically.
- **Reversed version:** white-on-dark versions look slightly heavier. For large reversed uses (signage), thin the stroke by about 1 unit.
- **Print masters:** produce PDF/EPS files when a printer needs them. The SVGs are the masters.
