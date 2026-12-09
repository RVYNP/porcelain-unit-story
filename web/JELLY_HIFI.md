# Hi-fi web jelly (`jelly_hifi.js`)

This rebuilds the STUDIO_LOCKED stack3 jelly in three.js with the exact 192-frame loop and stack3 colour baked to UV
textures, shaded live. Preview it in `jelly_lab.html`. Swapping it into the scene is described in `JELLY_HIFI_INTEGRATION.md`.

## Motion

Storing every vertex for every frame at render level would take 0.77–1.5 GB of GPU memory, so the jelly stores only
the moving drivers per frame. The render-level mesh is rebuilt on the GPU each frame by 15 evaluation passes, using
Blender's own construction rules for each part:

| Part | Rule |
|---|---|
| Bell | VAT of 34,050 vertices |
| Arms | The 41,242-vertex cache becomes 329,912 Subsurf+Solidify vertices through a fitted stencil (K ≤ 24). 1,979 lip/rim vertices are stored as an exact VAT. |
| Tentacles | Rings rebuilt from the curve (8-point profile) |
| Gonads, canals | `BD2_BindSurface` |
| Rhopalia | `BD2_BindFrame` |
| Manubrium | Stencil |

Normals use Blender corner-angle weighting.

Error is measured in world space (Blender metres) against Blender's evaluated positions over all 192 frames, after quantisation:

| Part | Error |
|---|---|
| Arms | max 0.200 mm (99.99 % ≤ 0.5 mm) |
| Gonads | 0.134 mm |
| Canals | 0.021 mm |
| Rhopalia | 0.019 mm |
| Manubrium | < 0.001 mm |
| Tentacles | 0.0002 mm |
| Bell | f16-exact VAT |

The old PCA GLB was off by up to 10.3 mm on the arms (p99 2.4 mm) and 8.3 mm on the tentacles.

The mesh renders 498,828 vertices and 1.05 M triangles per layer. Frames are interpolated linearly, and the loop closes by construction.

## Colour

Bakes in a Blender copy cover base, transmission, coat tint and weight, the flush deltas, specular, both normals,
roughness, glow colour × weight, the arms' cream / cream-glow / crinkle normal, and the tentacle skin. The baked pattern
states are S0/SF/SR/SI/SH. The animated mask/flush/fringe pattern plays live from texture arrays (96 layers for
bell/arms, 48 for tentacles). The blend is exact for the linear terms.

These terms are rebuilt in GLSL:
- rim shaping (rim cut, with Blender's dielectric Fresnel)
- SanctusIridescent (approximate: 4D FBM, not Blender's Perlin)
- coat
- the translucency approximation

Render order: inner parts → tentacles → far bell (exumbrella, then subumbrella) → arms (depth prepass) → near
subumbrella → near exumbrella. Each pass is multiplicative transmission plus additive light.

Lighting terms added in the colour pass (2026-12-08):
- **Environment diffuse:** the roughest PMREM level is the cosine-weighted mean radiance, so a diffuse surface
  reflects base × env with no further 1/π (three's own `getIBLIrradiance` × `BRDF_Lambert`). The shaders had divided
  by π again (and the cream by 3 more), so the set / sky barely lit the diffuse and translucent parts. Translucent
  parts now also take the environment from behind.
- **Light through the bell wall** (`uInnerLight`, `setInnerLight()`): the subumbrella and the inner parts are lit from
  outside through the exumbrella, so their light is × the wall's mean transmittance (0.73 / 0.82 / 0.74 from the bakes)
  × (1 − the ~16 % its islands block) = 0.61 / 0.69 / 0.62. Glow is not attenuated. Lab `?inner=0` turns it off.
- **Fill** (`setFill()`, 0 by default): a soft all-round light on the diffuse + translucent terms. The space scene sets
  it (lavender, Space → jelly fill light); the lab leaves it at 0.

## Tiers and sizes

| | full | lite (default on the main page) |
|---|---|---|
| Download (gzip) | ~145 MB: geometry 35.9, motion 54.6, textures + pattern 54.7 | 33.7 MB: geometry 9.2, motion 11.0, pattern 9.6, textures 3.9 |
| Arms | 329,912-vert render mesh (stencil + lip VAT) | 82,484-vert viewport mesh pushed out along the cache normal |
| Motion | all 192 frames | every 2nd frame, positions only, 0.05 mm steps |
| Pattern / textures | full | half resolution, half the layers |
| GPU memory (`memory()`) | ~474 MB | ~159 MB |

Lite error (world mm, `scripts/jelly_hifi/lite_report.json`): arms vs Blender's viewport mesh median 0.011 / p99 0.27 /
max 1.19; dropping every 2nd frame: arms p99 0.58 / max 2.8, tentacles p99 0.49 / max 3.5, bell max 1.06. On the
compare shots lite differs from full by a median ΔE2000 of 0.46–0.53.

## Integration (main page)

`space.js` builds the jelly with `createSpace( renderer, { jelly: 'lite' | 'full' | 'old' } )`; `main.js` reads
`?jelly=` (Space → jelly (reloads)). In space with the hi-fi jelly, Modern renders linear into a half-float target and
applies AgX once; the jelly gets the cube-capture environment, its own PS2 materials, the pause / `?t=` clocks, and
the lavender fill (`?jellyfill=`, Space → jelly fill light). The pink glow light lights only the characters unless
`?jellylit=1`. Numbers and sheets: NOTES.md → Space scene → The hi-fi jelly.

## Checks (headless Chrome, 4070 SUPER, 1600×1000)

Lab (`node tools/shoot_jelly.mjs perf`, `checks/jelly_hifi_report.json`), GPU ms per frame, 0 console errors and 0 failed
requests in every run:

| Scene | full Modern / PS2 | lite Modern / PS2 | old GLB Modern |
|---|---|---|---|
| Jelly alone | 3.08 / 1.39 | 2.93 / 0.79 | 2.90–3.19 |
| Space sky | 3.34 / 1.44 | 2.67 / 0.86 | 2.96–3.26 |
| With both characters | 3.45 / 1.67 | 2.97 / 1.10 | 3.42–3.53 |

Lab cold load: full 2.8–4.5 s, lite 1.1–1.6 s. rAF runs at 100 fps (the headless vsync cap).

### Compare (`checks/jelly_hifi_compare.jpg` / `.json`, `scripts/jelly_hifi/compare_sheet.py`)

Blender | full | lite | old at P2_B_4x5 / P2_B_16x9, frames 1 and 64. Like with like: Blender is its linear render
(`prep_linear.py` "full" layer) through three's AgX, before its compositor; the web jellies are drawn over the linear
Blender plate with Blender's own haze in front (holdout layer), lit by the set's 19 lamps and the set panorama from the
bell centre (`prep_pano.py`), one AgX. Blender's compositor adds a bloom (threshold 1.0, strength 0.7, size 0.4) and a
blurred ellipse vignette (fitted: ≈ ×0.85 in the middle, ×0.3 or less in the corners); neither side has them in the metrics. Metrics on the jelly
(Blender silhouette eroded 2 px):

| Shot | IoU full / lite / old | median ΔE2000 full / lite / old | C*ab Blender / full | L* Blender / full |
|---|---|---|---|---|
| 4x5 f1 | 0.836 / 0.838 / 0.820 | 13.9 / 13.9 / 14.4 | 16.3 / 8.3 | 57.7 / 64.2 |
| 4x5 f64 | 0.838 / 0.840 / 0.818 | 12.5 / 12.6 / 14.7 | 15.8 / 8.6 | 56.9 / 59.0 |
| 16x9 f1 | 0.809 / 0.812 / 0.798 | 13.8 / 13.8 / 14.3 | 16.2 / 8.3 | 57.7 / 64.3 |
| 16x9 f64 | 0.809 / 0.813 / 0.792 | 12.5 / 12.5 / 14.6 | 15.8 / 8.6 | 57.0 / 59.1 |

p90 ΔE is 21–22 (full / lite), 23 (old). The earlier numbers (10.4–12.6) came from a −2 EV / 0.6 veil fit that faded
the jelly into the haze; the haze in front is thin (~97 % of the jelly's light gets through), so that fit was
compensating for per-pass tone mapping, not haze. Until this pass the lab's old-GLB column was itself a lite jelly
(`createSpace` had started defaulting to lite); fixed.

### What the colour pass found

- three's AgX on Blender's linear render matches Blender's PNG at a median ΔE of 2.1 on the jelly.
- The set panorama is oriented right: for each of the 17 stand lamps, the direction three samples (bell centre → lamp,
  `studio_lights.json`) lands on that lamp's head in `pano.bin` (peaks 2–233 vs ≤ 1 for the 180°-turned or mirrored
  reading). `?setenv=0` falls back to the studio HDRI; the panorama moves the median ΔE by ~1.5 (14.4 → 12.9, 4x5 f64).
- **Bell:** close in lightness now (P2_B_4x5 f64 bell region L*a*b* 59 / 4 / −7 vs Blender 55 / 5 / −12). Blender's
  bell shows a darker band of oily islands with green / orange film near the margin; the web bell is lighter and pinker.
- **Arms, tentacles: still missing their blue.** Blender's arms are linear 0.32 / 0.25 / 0.58 (L*a*b* 63 / 8 / −16), the
  web's 59 / 4 / −6; Blender's tentacles read blue, the web's nearly vanish. Ruled out: env weighting (fixed, ~no change
  in the lab), the set panorama, the glow terms (glow 0 moves a* by 1), lamp strength (×0.5 moves L only), the arm
  skin group (same pattern UVs, MIRROR, Non-Color masks as the bell; islands cover ~80–90 % of the arms in both), and
  the Sanctus film (ramp HSV FAR blue → blue, as rebuilt). Drawing every arm fold (back folds behind the nearest sheet,
  then the nearest sheet over them) made the arms read as a milky mass like Cycles but whiter, and ΔE worse by 1–3, so
  it is not kept. Most likely cause: Cycles' light through many thin-wall layers and the volume haze (spectral, multiple
  scattering) colouring the light that reaches the arms; the web has one sheet and no volume.
- Lab diagnostics: `?dbg=1..6` shows transmission / islands / flush / fringe / arm cream / base colour;
  `?hide=<mesh prefixes>`; `?inner=0`; `?setenv=0`; `?haze=0`; `?pipe=direct`.

## Still different

- Arm and tentacle colour (above): Blender's chroma C* is ~16 on the jelly, the web's ~8.5.
- No volume, subsurface scattering or real refraction; arms show only their nearest sheet.
- Iridescence is an approximation (4D FBM, not Blender's Perlin). Normal maps use derivative tangents.

## Rebuild

Run the Blender steps headless (`blender --background STUDIO_LOCKED.blend --python …`), all scripts under `scripts/jelly_hifi/`. The
working data lives in `threejs_v18\scratch\jelly_hifi\` (`src\` from step 1, `bake\` from step 4; 4.6 GB, moved off
`%TEMP%` on 2026-12-08, every file hash-checked):

1. `export_vat_src.py` → `scratch\jelly_hifi\src`
2. `pattern_seq.py`
3. `fit_stencils.py`
4. `bake_channels.py` (bell rebake with both materials) → `scratch\jelly_hifi\bake`
5. `dump_params.py`
6. `dump_lights.py`
7. `build_geom.py`
8. `build_tex.py`
9. Copy `web_out` to `assets/jelly_hifi/`
10. Lite: `python build_lite.py ROOT ROOT\scratch\jelly_hifi\src ROOT\scratch\jelly_hifi\bake` → `assets/jelly_hifi/lite/`

Compare inputs: `prep_linear.py` (linear multilayer EXRs, rendered in Blender Cycles) + `exr_prep.py` → `checks/jelly_hifi/lin/`;
`prep_pano.py` (set panorama) + `exr_prep.py` → `lin/pano.bin`.

Then the checks, headless:
- `node tools/shoot_jelly.mjs smoke compare views perf`, then `python scripts/jelly_hifi/compare_sheet.py ROOT`
- `node tools/shoot_jelly_main.mjs verify sheet`, then `python scripts/jelly_hifi/main_sheet.py ROOT`
