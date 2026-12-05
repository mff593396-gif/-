---
name: css-load-sequence
description: One orchestrated page-load animation for a hero, CSS-only, with no flash of content, no replays when a hash-routed view is shown again, and a below-the-fold part that waits until it is on screen. Use when replacing a scroll-jacked intro, adding an entrance sequence to a landing view, or when a load animation flickers, replays, or finishes before phone users scroll to it.
---

# CSS load sequence for a hero

## Shape

- One sequence, not effects on every section: headline lines rise from a mask, supporting text fades up, then one signature moment (e.g. the logo's mark falling onto the price). Under 2 s total.
- Animate only `transform` and `opacity`; use `animation-fill-mode: both` so each element sits in its start state during its delay.

## No flash, no replay

- Add the gate class from the inline `<head>` script, before first paint: `if (!matchMedia('(prefers-reduced-motion: reduce)').matches) documentElement.classList.add('hero-anim')`. Every animation rule is `@media (prefers-reduced-motion: no-preference) { .hero-anim .hero:not(.done) … }`, so without JS or with reduced motion the final state shows.
- Hash-routed views use `hidden`/`display:none`; showing the view again restarts CSS animations. When the view is first shown, set a timer that adds `.done` once the sequence ends; `:not(.done)` then stops replays.
- Re-hash the CSP after touching the head script.

## Part below the fold

On phones a side card stacks under the headline and its animation would finish unseen. Give that part its own `.play` class added by an `IntersectionObserver` (threshold ~.3), hide it with `.hero-anim .part:not(.play):not(.done) { opacity: 0 }` until then, and add `.done` after it plays. Fall back to playing at once without IntersectionObserver.

## Details that bite

- Masked line reveal (`overflow: hidden` per line) clips Arabic dots and marks: add `padding-block: .06em .16em` and a matching negative `margin-bottom`.
- A keyframe that starts at a visible value (`opacity: .9`) shows during the delay with `both` fill; start such effects at `opacity: 0` and fade in at ~8%.
- `<use href="#symbol">` inside an `<svg>` whose own viewBox has a non-zero origin draws the symbol at 0,0 of that viewBox, i.e. off position. Give the outer svg `viewBox="0 0 w h"` and the `<use>` explicit `width`/`height`.
- A user-triggered replay (value changes): remove the class, read `offsetWidth`, add it again.

## Verify

Playwright screenshots of the hero at fixed times (e.g. 0.4, 0.9, 1.35, 1.65, 2.2 s) on desktop and an iPhone profile; with `reducedMotion: 'reduce'` assert computed `animationName` is `none` and opacity 1.
