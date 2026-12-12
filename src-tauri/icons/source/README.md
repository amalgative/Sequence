# Icon sources

Sequence's two brand marks, the input to `node tools/generate-icons.mjs`.

| file | sha256 |
|---|---|
| `amalgative-sequence.svg` | `c1cb89dde8f309ca87366e6f4d985827fdbc973886ecb74b74256fa59fab8059` |
| `amalgative-sequence-small.svg` | `e818b19b710802c1725dcfeb6cf3ad8a4246b836c67c5cd4aed53173d157e782` |

**Copied 2026-09-23 from `amalgative-support` `brand/` at `8d1951a`**, the
repository the published brand assets come from (`amalgative.com/brand/`).
Byte-identical to that commit at the time of copying.

⚠ **`amalgative-sequence.svg` was edited here on 2026-10-10 — COMMENT TEXT ONLY,
not the drawing.** Three XML comments that attributed design decisions to a named
person were reworded to state the decision and its date instead (open-source
release). Every element, path and attribute is unchanged: rasterised old and new
with the generator's own command (`magick -background none -density 1200 … -resize
1024x1024`), 0 of 1,048,576 pixels differ, so the rasters in `src-tauri/icons/` were
not regenerated. The hash above moved from `8c2722dcd806…` for that reason alone.
It is therefore no longer byte-identical to `8d1951a`; a re-copy from
`amalgative-support` should carry the same rewording (or that repository should).

⚠ **These are a COPY, and a copy can fall behind.** If the brand changes in
`amalgative-support`, nothing here will notice — re-copy, update the hashes
above, and re-run the generator. Kept in this repository anyway so that
regenerating Sequence's icons does not depend on a sibling checkout being present.

⛔⛔ **The full mark is used at EVERY size, and `public/favicon.svg` is the full mark,
byte-identical to `amalgative-sequence.svg`** — decided 2026-10-01, reversing the
2026-09-23 rule (small "A" at 32 px and below), after comparing both at 16/24/32 px.
`amalgative-sequence-small.svg` is kept because the generator still diffs to Draft's
by one line (`SMALL_MARK_MAX_PX = 0`); it is no longer written into any image.
