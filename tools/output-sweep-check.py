#!/usr/bin/env python3
"""The output sweep's checker — rasterise both backends and compare them.

⚠⚠ THE POINT IS THE ARTIFACT, NOT THE DISPLAY LIST. `plot.test.ts` asserts on
ops, which is the right place for most things and cannot see the class of defect
that shipped on 2026-08-19: an SVG whose ops were all correct and whose DOCUMENT
was invalid XML, and a `dots` pattern whose ops were all present and painted
nothing because a 0.01px segment needs a round cap to exist. Both are only
visible once something actually renders the file.

So this asks three questions no unit test can:

  1. does a real SVG parser accept the document (librsvg — a full XML + SVG
     parse, not a grep);
  2. does a real PDF reader render the file (poppler);
  3. do the two backends put roughly the same amount of ink on the page?

⚠ (3) IS A SMELL TEST, NOT AN ASSERTION, and the threshold is deliberately
loose. The two rasterisers use different fonts — poppler substitutes its own
Helvetica, librsvg uses whatever the system has — so a text-heavy template
differs by several percent while being perfectly correct. What (3) catches is a
whole LAYER present in one backend and missing from the other — the SVG gradient
defect's shape, NOT the dots defect's, which was symmetric across both and is
discussed below.

⚠⚠ WHAT THIS PASS DOES NOT CATCH, PROVED RATHER THAN GUESSED. It compares the
two backends AGAINST EACH OTHER, so a defect that is SYMMETRIC across both is
invisible to it. Re-introducing the `dots` cap defect — the very bug this file
cites above — produces ZERO failures here, and ink numbers identical to nine
decimal places, because a few hundred 1.5px dots are nothing beside a page of
grid and text. Raising the resolution to 2400px and cropping to the plot body
does not rescue it: the delta is 0.03 percentage points against a 0.88 baseline.

  It catches: an invalid document, an unrenderable PDF, a blank page, and a whole
  LAYER present in one backend and missing from the other.
  It does not catch: anything both backends lose together, or any small feature
  that is a minor fraction of a page's ink.

What found the dots defect was a sheet containing ONLY bars, where the pattern is
most of the ink, and then looking at it. If you are changing fills, build that
sheet — do not rely on this.

⚠ MEASURE BOTH THE SAME WAY. A first version of this compared "fraction of
non-white pixels" from one rasteriser against "mean darkness" from the other and
reported an 87% divergence on every case — a number that looked like a finding
about the subject and was a finding about the instrument. Both sides are now the
same metric at the same pixel width, because a thin stroke covers a different
fraction of the page at a different resolution.

Requires: python3-gi with Rsvg 2.0, pycairo, poppler-utils (`pdftoppm`),
ImageMagick (`magick`). Not part of `npm test` — see `output-sweep.mjs`.

Usage:  python3 tools/output-sweep-check.py <outdir>
Exit:   0 all cases parse and render | 1 something failed
"""
import json
import subprocess
import sys
import warnings

warnings.filterwarnings("ignore")
import gi  # noqa: E402

gi.require_version("Rsvg", "2.0")
from gi.repository import GLib, Rsvg  # noqa: E402
import cairo  # noqa: E402

WIDTH = 900
# Above this relative difference a case is worth LOOKING at. Chosen from the
# observed baseline: the text-heavy report family sits near 15-29% on font
# substitution alone, and every shape/fill case sits under 7%.
SUSPECT = 35.0


def ink(png):
    """The fraction of pixels darker than 96% white. One metric, both sides."""
    r = subprocess.run(
        ["magick", png, "-colorspace", "gray", "-threshold", "96%", "-format", "%[fx:100*(1-mean)]", "info:"],
        capture_output=True,
        text=True,
    )
    try:
        return round(float(r.stdout.strip()), 3)
    except ValueError:
        return None


def main(d):
    names = [x["name"] for x in json.load(open(f"{d}/manifest.json"))]
    rows, failures = [], []

    for n in names:
        row = {"name": n, "svg": None, "pdf": None, "rel": None}

        try:
            h = Rsvg.Handle.new_from_file(f"{d}/{n}.svg")
            dim = h.get_dimensions()
            k = WIDTH / dim.width
            height = max(1, int(dim.height * k))
            s = cairo.ImageSurface(cairo.FORMAT_RGB24, WIDTH, height)
            c = cairo.Context(s)
            c.set_source_rgb(1, 1, 1)
            c.paint()
            c.scale(k, k)
            h.render_cairo(c)
            s.write_to_png(f"{d}/{n}.A.png")
        except GLib.Error as e:
            # ⚠ The whole DOCUMENT, not one element: an invalid SVG is refused
            # wholesale, which is why the gradient defect lost entire pages.
            failures.append(f"{n}: SVG will not parse — {e.message}")
            rows.append(row)
            continue

        r = subprocess.run(
            ["pdftoppm", "-r", "150", "-png", "-singlefile", f"{d}/{n}.pdf", f"{d}/{n}.B"],
            capture_output=True,
            text=True,
        )
        if r.returncode != 0 or r.stderr.strip():
            failures.append(f"{n}: PDF will not render — {(r.stderr.strip() or 'exit ' + str(r.returncode))}")
            rows.append(row)
            continue
        subprocess.run(
            ["magick", f"{d}/{n}.B.png", "-resize", f"{WIDTH}x!{height}", f"{d}/{n}.B.png"],
            capture_output=True,
        )

        a, b = ink(f"{d}/{n}.A.png"), ink(f"{d}/{n}.B.png")
        row["svg"], row["pdf"] = a, b
        if a is not None and b is not None:
            row["rel"] = round(abs(a - b) / max(a, b, 0.001) * 100, 1)
            # ⚠ A BLANK page passes every other check in here. It is the shape a
            # missing background or a failed layout takes, and it is silent.
            if a < 0.2 or b < 0.2:
                failures.append(f"{n}: a raster is effectively blank (svg {a}%, pdf {b}%)")
        rows.append(row)

    json.dump(rows, open(f"{d}/report.json", "w"), indent=1)

    suspect = sorted((r for r in rows if (r["rel"] or 0) >= SUSPECT), key=lambda r: -r["rel"])
    print(f"output-sweep: {len(rows)} cases, {len(failures)} failed")
    for f in failures:
        print(f"  ! {f}")
    if suspect:
        print(f"\n  worth looking at (>{SUSPECT}% ink difference between backends):")
        for r in suspect:
            print(f"    ~ {r['name']}: svg {r['svg']}% vs pdf {r['pdf']}%  ({r['rel']}%)")
        print("    ⚠ Look at the pair. Font substitution explains a text-heavy")
        print("      template; it does not explain a shape or fill case.")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "."))
