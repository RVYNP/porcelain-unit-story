# Skies

Twelve sky presets for the space scene, each swapping the sky, what the characters reflect, the key light, the
ambient and the PS2 fog colour together. Try them at **http://localhost:5178/sky_lab.html** (`npm run dev` in `web/`;
`?sky=<id>&mode=modern|ps2&cam=wide|pair|face`, `?sky=flat&color=RRGGBB`, `&t=<s>` freezes time, `&shot` hides the
UI). They are not on `index.html` yet: `SKIES_INTEGRATION.md` lists the lines to add to `main.js` and `index.html`.

| File | What |
|---|---|
| `skies.js` | The preset registry (`SKIES`) and `buildSky( renderer, id, { color } )` |
| `sky_lab.html`, `sky_lab.js` | The preview page: both characters floating, the jelly, a Sky dropdown, a flat-colour picker with swatches, Modern / PS2, cameras wide / pair / face |
| `tools/shoot_skies.mjs` | Headless checks: every preset at wide and pair in Modern and PS2, build and frame times, console errors → `checks/skies/*.jpg`, `checks/skies_report.json` |
| `../scripts/skies_sheet.py` | `checks/skies_sheet.jpg` from those |
| `../scripts/sky_satara_crop.py` | Makes `assets/sky/satara_night_sky_2k.hdr` from the library HDRI |
| `assets/sky/` | The two image skies + `SOURCES.json` (sources, licences, hashes) |
| `SKIES_INTEGRATION.md` | The hook for the main page (not applied) |

## The presets

Each preset is one GLSL function `vec3 skyColor( vec3 d )`. The same function draws the dome per pixel (so stars
stay sharp), bakes a 2048×1024 half-float equirect (the PMREM environment and the PS2 sphere map), and works in both
modes. `space.js`'s cube capture from her head keeps working, so her lens, lacquer and the SEALER's chrome reflect each
sky with the jelly in it. Key light is a DirectionalLight (space.js's star is 2.6); ambient is the scene's hemisphere.

| id | Sky | Key light | Ambient (sky / ground, ×) | PS2 fog |
|---|---|---|---|---|
| `nebula-teal` | **The current sky**: space.js's nebula, same GLSL, colours and seed. Violet / blue fbm nebula on a galactic band, dust lanes, three star layers | warm white 2.6, front right above (the star) | `#3a3050` / `#0a0812` 0.35 | `#120a1e` |
| `nebula-ember` | Same nebula in hot magenta / orange, warmer stars, another seed and band | peach 2.4 | `#4a1e34` / `#140806` 0.42 | `#1e0a12` |
| `nebula-mono` | Same nebula in silver greys, neutral stars, heavier dust | neutral 2.6 | `#34363c` / `#0b0b0d` 0.35 | `#101114` |
| `galaxy-band` | A Milky Way: thin disc and bright bulge (in view, behind and left of the jelly), a fragmented dark rift, pink HII knots, star density rising toward the plane | warm white 2.5 | `#302c3a` / `#0c0a08` 0.35 | `#0f0d14` |
| `deep-field` | Nearly black: sparse stars and faint elliptical galaxies (two cell scales). The jelly's glow reads best here | white 3.0 | `#1a1c26` / `#050506` 0.2 | `#040407` |
| `aurora` | Four green → violet curtains with vertical rays, a pink lower fringe and faint green airglow, over stars | cool white 1.9 | `#1d4a38` / `#0a0614` 0.55 | `#06160f` |
| `ringed-planet` | A big banded gas giant low on the left (analytic sphere), rings with a gap, the planet's shadow on the rings and the rings' shadow on it, a small cratered moon. Lit by the key, so it reads gibbous | warm white 2.7, from the right | `#3c3428` / `#0c0a10` 0.4 | `#14100c` |
| `eclipse` | A dark planet over the sun: thin red-to-gold atmosphere ring brightest on the sun's side, diamond-ring bead, streaked corona | orange rim 1.5 from the sun behind the limb, plus a cool fill 0.9 from the front so faces stay readable | `#1c2648` / `#08060c` 0.6 | `#0a0c1a` |
| `satara-night` | Image: the sky above the treeline of Poly Haven's `satara_night_no_lamps` (CC0), the 60° cap stretched over each hemisphere (the lower one mirrored and turned, blended at the horizon) | cool 1.6 from above | `#4a4458` / `#141018` 0.45 | `#16141c` |
| `eso-milky-way` | Image: ESO's 360° Milky Way panorama (ESO/S. Brunier, CC BY 4.0), turned so the galactic centre sits left of the jelly and the plane crosses on a diagonal. **The credit shows on screen while it is on** | warm white 2.4 | `#2a2a34` / `#080808` 0.32 | `#0c0c10` |
| `ps2-painted` | A 2002-style skybox: painted once into a **256 px cube** (8-bit, bilinear) with a banded gradient and ordered dither, posterised clouds, chunky stars, a cel-shaded moon with an ink outline, a posterised sun | warm 2.6 | `#463470` / `#201020` 0.5 | `#2a1840` |
| `flat` | **Flat colour**: a solid background (exact: not tone-mapped, so `#00ff00` stays `#00ff00` for keying). Reflections get a soft gradient of the same hue (×1.6 above, ×0.3 below, a faint neutral lift up top) so chrome and lacquer still read. No stars. Picker + swatches: black, studio grey `#808080`, PS2 menu blue `#1d2f86`, hot pink `#ff2d95`, cream `#f3ead2`, chroma green `#00ff00` | neutral white 2.4 | the colour lightened 35 % / the colour ×0.35, 0.55 | the colour |

PS2 lights are derived from the Modern ones (key colour × intensity / 2.6, ambient × 2 sky / × 3.5 ground, a fill
folded into the ambient); the jelly stays the second PS2 light. In PS2 mode the dome is drawn in display space like
space.js's (`1 − exp(−1.6 c)`, gamma 2.2), except `flat`, which shows the picked value before the PS2 colour pass.

## Checks (headless Chrome, `node tools/shoot_skies.mjs`, 1600×1000, RTX 4070 SUPER / ANGLE D3D11)

| Check | Result |
|---|---|
| Console errors / warnings / failed requests | **0 / 0 / 0** over 14 preset runs (12 presets, flat in 3 colours) |
| Page load (navigation → first frame, cache off, both GLBs + jelly + default sky) | **1.29–1.51 s** |
| Contact sheet | `checks/skies_sheet.jpg`: every preset × Modern / PS2 × wide / pair, with times. Singles in `checks/skies/` |

Per preset (time frozen at t = 12 s; frame time = 60 synchronous frames at the pair camera, each finished with a
1-pixel readback; every preset draws 86 calls / 2.60 M tris in Modern, 43 / 1.30 M in PS2, the sky is one draw):

| id | Build, cold (ms) | Build, warm (ms) | Frame Modern (ms) | Frame PS2 (ms) |
|---|---|---|---|---|
| nebula-teal | 9 | 10 | 3.58 | 1.46 |
| nebula-ember | 1 | 1 | 4.02 | 1.40 |
| nebula-mono | 1 | 1 | 3.91 | 1.39 |
| galaxy-band | 910 | 3 | 3.94 | 1.44 |
| deep-field | 78 | 3 | 3.63 | 1.35 |
| aurora | 489 | 476 | 4.31 | 3.27 (1.36–1.49 in the other runs) |
| ringed-planet | 744 | 3 | 4.30 | 1.31 |
| eclipse | 639 | 3 | 4.03 | 1.36 |
| satara-night | 108 | 85 | 3.45 | 1.34 |
| eso-milky-way | 102 | 87 | 3.77 | 1.26 |
| ps2-painted | 472 | 4 | 3.61 | 1.27 |
| flat (#808080 / #00ff00 / #ff2d95) | 2 | 2 | 2.89 / 2.84 / 3.26 | 1.27 / 1.28 / 1.29 |

"Build" is `buildSky()` on the JS side: download + decode (image skies), shader compile, equirect bake, PMREM.
**Cold** is the first time a shader is seen (the first run); **warm** is with Chrome's shader cache (the same profile,
second run); aurora was recompiled in the second run because it had just been edited. Recolouring `flat` re-bakes
the environment only. Frame times sit in the 2.8–4.3 ms (Modern) and 1.3–1.5 ms (PS2) noise band of the scene itself:
the sky costs no measurable time.

## Sources and sizes

New files only, all under `assets/sky/` (every earlier file under `assets/` is byte-identical: sha256 of all 14 checked
before and after). Details, hashes and licence checks in `assets/sky/SOURCES.json`.

| File | Bytes | Source | Licence |
|---|---|---|---|
| `satara_night_sky_2k.hdr` (2048×340, RGBE) | 2,353,914 | Poly Haven, *Satara Night (No Lamps)* by Greg Zaal, from `satara_night_no_lamps_2k.hdr`, rows 0–339 (90° → 30.2° elevation), pixels unchanged | CC0 |
| `eso0932a_milky_way_4k.jpg` (4096×2048) | 2,589,338 | ESO, *The Milky Way panorama* (eso0932a), the 6000×3000 large JPEG downscaled | CC BY 4.0, credit **ESO/S. Brunier** |

The library's other HDRIs (studio, fields, dusk cities, interiors) have no usable star field. NASA SVS Deep Star Maps
were skipped: they mix public-domain NASA work with ESA Gaia data under separate terms. Everything else is procedural.
No paid calls.

## Adding a preset

1. Write a GLSL `vec3 skyColor( vec3 d )` (unit direction in, linear HDR out). `COMMON` gives you `h13` / `h33` /
   `vnoise` / `fbm` / `fbm4`, `starLayer( d, scale, density, size, gain )`, `sunGlare( d, colour )` (a disc at the key
   light), `sphT()` (ray-sphere hit), `equirectUv()`, and the uniforms `uSun` (= the key direction), `uSeed`,
   `uStarWarm` / `uStarCool`, `uLod`, `uEnv` (1 when drawing reflections: the equirect bake and cube captures).
2. Add an entry to `SKIES`: `{ id, label, kind: 'procedural' | 'image' | 'ps2' | 'flat', glsl, seed, uniforms: () => ({…}),
   light: L( keyDir, keyHex, keyIntensity, skyHex, groundHex, ambient, '#fog' [, fill] ) }`. Image skies add
   `file` (under `assets/sky/`, equirect, `srgb: true` for LDR) and `credit` if the licence asks for one; record the
   source in `assets/sky/SOURCES.json`. `keyFrom( uniforms )` can compute the key from the sky (as `eclipse` does).
3. Look at it in `sky_lab.html?sky=<id>`, then run the checks:
   `node tools/shoot_skies.mjs` and
   `python ../scripts/skies_sheet.py` (set NODE_MODULES to the folder holding puppeteer-core if it is not in `web/node_modules`).

## Decided here; say if you want them changed

- **Placement:** the planet, the eclipse, the galactic centre and the PS2 moon all sit in the frame of the wide and pair
  cameras, left of the jelly. The ESO panorama is turned the same way.
- **Satara:** the sky cap is stretched 1.5× vertically over each hemisphere (stars are slightly taller near the
  horizon); the trees are cropped out.
- **Eclipse lighting:** the real key is a red rim from behind; the front fill is not physical, it keeps the faces
  readable.
- **Aurora:** the curtains' wavy lower edges, stacked, read a little like hills in the wide shot.
- **Sky lab copies, not imports, main.js pieces** (face base layer only: eyes open, mouth closed; lens at tint 0.53;
  the floating pose and its correctives; the AgX look), because `main.js` runs the app on import.
