---
name: self-host-arabic-fonts
description: Choose, subset and self-host Arabic webfonts so pages load faster and work offline with a strict CSP. Use when replacing Google Fonts links, picking an Arabic display and text pairing, or when fonts make a page heavy on phones.
---

# Self-hosted Arabic fonts

- **Choose by rendering, not by name.** Build one specimen page with the site's real headline and a real paragraph in each candidate and screenshot it. Look at the text at small sizes too: ornate kufi (Reem Kufi) is striking above ~36px and tangles below it, so keep it for large headings and numbers and set small headings in the text face.
- **Get sources** from `raw.githubusercontent.com/google/fonts/main/ofl/<family>/` with their `OFL.txt`; ship the licence next to the fonts.
- **Limit and subset:** `fonttools varLib.instancer F.ttf wght=600:700`, then `pyftsubset F.ttf --unicodes="U+0020-007E,U+00A0,U+00A9,U+00AB,U+00BB,U+00D7,U+060C,U+061B,U+061F,U+0621-063A,U+0640-0652,U+0660-066C,U+0670,U+0671,U+200C-200F,U+2010-2014,U+2018,U+2019,U+201C,U+201D,U+2022,U+2026,U+2212" --layout-features='*' --flavor=woff2`. Keep all layout features or letters stop joining. Expect 20–35 KB per file.
- **Serve:** `font-display: swap`, `<link rel="preload" as="font" type="font/woff2" crossorigin>` for the two files used above the fold, `Cache-Control: immutable`, add them to the service worker's core list and bump its version, and tighten the CSP to `font-src 'self'`. Copy the folder in the build script.
- **Measure** before and after: transferred KB, first contentful paint at 4x CPU throttle, layout shift.
