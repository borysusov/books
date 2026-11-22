# Page-curl PoC — notes

## Running

```bash
pnpm --filter @books/poc dev
```

`vite --host` prints a `Network:` URL (e.g. `http://192.168.x.y:5173/`); open it on the phone (same Wi-Fi). The script regenerates the placeholder pages first.

- Real pages: drop JPEG/PNG/WebP/SVG files into `poc/public/pages/` (sorted by name, first = cover). They are git-ignored. When any exist, the book uses them; the panel can switch back to placeholders.
- Reference: drop Books screen recordings (`.mp4`, `.mov`, `.webm`) or frames (images) into `poc/public/reference/`; they appear beside the page (desktop) with a scrubber and an overlay mode.
- Keys: ←/→, PageUp/PageDown. Tap the outer 20% to turn; drag from the right edge (forward) or the left edge (back).

## Reference measurements

`poc/public/reference/` was empty when the prototype was built, so **the default preset is untuned**: every value is the plan's starting value, except where noted in the report (shadows made stronger so they are visible at all, soft start `rSoft`, DPR cap 3). Nothing about the shape or timing of Apple's Curl was measured.

When recordings are available, measure from extracted frames (`ffmpeg -i rec.mov -vf fps=60 f_%04d.png`):

| Quantity | How to measure | Books | PoC parameter |
|---|---|---|---|
| Curl radius / page width | width of the rolled band at mid-turn ÷ page width (rolled band ≈ R) | | `R min`, `R max`, `k` |
| Fold line vs finger | distance finger → fold; does the fold rotate with vertical finger motion? | | (geometry) |
| Back of page whiteness | sample the back's luminance over text vs paper | | `back: white share`, `back: darken` |
| Shadow on page below | extent (px) and darkest value next to the roll | | `under-page shadow`, `softness ×R` |
| Highlight | position and width of the bright band on the roll | | `highlight*` |
| Release timing | frames from finger-up to rest, for complete and return | | `spring ω`, `ζ` |
| Tap turn | duration and the start point of the curl | | (spring; start point fixed at the tap height) |

## Comparison with Apple Books (fill in on devices)

Device / iOS / Books version:
Browser(s) tested:

### Matches

-

### Does not match

-

### Chosen parameter values

Paste the exported preset JSON here.

```json
```

### FPS on devices (panel status line: fps · worst frame · slow frames)

| Device | Browser | fps | worst ms | notes |
|---|---|---|---|---|
| iPhone | Safari | | | |
| Android | Chrome | | | |
| Desktop | | | | |

### Decisions

- Shader (A) or CPU (B):
- `single` or `spread`:
- Cone (`taper`) needed:
- Working parameter values: see above
