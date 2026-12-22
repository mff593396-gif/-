---
name: arabic-outline-headline
description: Set a fixed Arabic headline as SVG outlines shaped with HarfBuzz, so it fills its width identically on every device, paints before any webfont loads, and one letter's dot can be swapped for a brand mark at an exact, percentage-based position. Use for a hero headline with fixed text, when a letter's dot becomes a drop or logo, or when display type must scale to the container.
---

# Arabic headline as outlines

Use it only for text that never changes at runtime; everything else stays live text.

1. Make a static instance of the font (`fontTools.varLib.instancer`), then run `outline.py FONT.ttf 'line 1' 'line 2'` (this folder). It shapes with HarfBuzz, so joins, ligatures and mark positions are right, and reports the last line's first `dotabove-ar` separately. Check the glyph names of the chosen font first: fonts that draw the dot inside the letter need the contour split by hand.
2. One `<svg>` per line, all with the same viewBox width (the longest advance) and the same height; shift shorter lines with `translate(longest - advance)` so they align right. `fill="currentColor"`.
3. Put real text in the `h1` as `.sr-only` and `aria-hidden="true"` on the svgs.
4. Place the replacement mark absolutely inside the line's wrapper, in percent: `left = (dot centre + shift) / width - mark width / 2`, `top` from the line box. It holds at every size with no measuring in JS.
5. For a masked line reveal, clip only the svg's own wrapper (`overflow: hidden`); keep the mark outside it so it can fall in from above.

If the headline text changes, rerun the script and recompute the percentages. When the text is dynamic, use skill `arabic-glyph-dot` instead.
