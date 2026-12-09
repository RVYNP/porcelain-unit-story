# Porcelain Unit v18 + SEALER R8 in three.js

> Public repository copy. These are the working notes from the build. Paths they mention that are not in this repo (`web/checks/`, `bake/`, `blend/`, `scratch/`, `web/_bak/`, the full jelly tier, `jelly_v3.glb`, `sealer_r8_full.glb`, `jelly_lab.html`) were left out for size or privacy, and so were the Blender sources and the sha256 files. See `README.md` for what is here.

An interactive three.js scene with both characters. Two scenes: **space** (the default since 2026-12-08: the two of them
floating in zero-g beside the giant jelly v3, see "Space scene") and **studio** (side by side on a studio sweep). In the
studio she walks (her real Blender walk); in both her painted face switches expressions, her glasses tint is live, and
the SEALER keeps its keyed pose 1. Everything runs locally; three.js and lil-gui are vendored, so there are no CDN
requests at runtime. Two render modes, in both scenes: **PS2** (the default, a 2001–2004 console look built at
runtime, see "PS2 mode") and **Modern** (PBR, the Blender match).

## Run it

```bash
cd web
npm run dev            # = node serve.mjs -> http://localhost:5178/   (PORT=xxxx to change)
```

Nothing to install for running: the page imports `web/vendor/` through an import map. Only re-vendoring and the checks
need packages: `npm install` (three 0.187.0, lil-gui 0.21.0, puppeteer-core 26.0.0, pinned), then `npm run vendor`.

| URL | What |
|---|---|
| `http://localhost:5178/` | the space scene in PS2 mode, UI on the right (Mode and Scene at the top) |
| `?mode=modern` | open in Modern mode |
| `?mode=ascii` | open in ASCII mode (see "ASCII mode"); knobs: `&cell=6..16` `&ramp=classic\|blocks` `&glyphs=<custom ramp, dark → light>` `&colour=green\|amber\|white\|scene\|twotone` `&bg=black\|sky` `&edges=0\|1` |
| `?scene=studio` | open in the studio (walk on) instead of space; combine: `?scene=studio&mode=modern` |
| `?sealer=frozen` / `cycle` / `float` | SEALER clip: keyed pose 1 / the six-pose cycle / the zero-g idle (default: cycle in the studio, float in space) |
| `?sky=<id>` | space sky preset (12, see "Skies"): `nebula-teal` (default), `nebula-ember`, `nebula-mono`, `galaxy-band`, `deep-field`, `aurora`, `ringed-planet`, `eclipse`, `satara-night`, `eso-milky-way`, `ps2-painted`, `flat` |
| `?sky=flat&color=RRGGBB` | flat colour sky (e.g. `color=00ff00` for keying) |
| `?t=<s>` | freezes every clock at t seconds (floats, jelly loop, SEALER clip, LED face, PS2 field): repeatable stills |
| `?shot` | hides the UI (screenshots) |
| `?mat=silver3` | Material: the **silver3** preset (from a three.js playground) on both characters (see "Material: silver3"); `?mat=original` = the default. Add `&s3post=1` for silver3's post grade on the whole frame. Works in every mode and scene and on `story.html` |
| `?explain=1` | opens the explainer (also the **?** button / `?` key; Esc closes). `?explain=justify` justified, `?explain=<section>` (`looking` `pieces` `origin` `play` `story` `editor` `glossary` `credits`) opens there. Works on `story.html` and `story.html?edit` too |
| `?compare=hero` / `?compare=portrait` | (always Modern) rebuilds the Blender lookdev shot: its camera, frame 15, its 3 area lights, its cyclorama, its world mix |
| `?compare=hero&mask` | her silhouette flat white (used for the compare metrics) |

UI (lil-gui): **Mode** PS2 / Modern / ASCII · **Material** original / silver3, silver3 post grade, silver3 surface + post knobs · **Scene** space / studio · **Space** bell (Modern: transmission / glow additive), jelly glow,
jelly loop on/off, floating pose, drift + tumble, lens reflection × · **PS2** knobs (see "PS2 mode") · **Walk** play/pause,
speed, frame when paused, bend elbows (°) and correctives on/off · **Expression**
eyes (open / half / closed / wink L / wink R), mouth (closed / A / O), blink over the walk (face_pass's demo blink) ·
**Glasses** show, tint 0–1, lens colour (Shielding smoke brown / Shield blue-grey / neutral) · **View** camera presets
(space: wide / pair + bell / under tentacles / face + lens reflection; both / full body / face / face close-up / candid
dressing room / lookdev in compare mode), turntable + speed, show SEALER, SEALER mesh
(web 754k tris / full 4.58M tris) · **Light (Modern)** exposure, tone mapping, HDRI strength.

## Files

| Path | What |
|---|---|
| `web/index.html`, `web/main.js` | the page (import map, PS2 HUD styles) and the scene |
| `web/ps2.js` | the PS2 render mode (materials, stencil shadows, low-res frame, glow, dither, upscale) |
| `web/space.js` | the space scene: procedural sky, jelly materials, star + jelly lights, env cube capture |
| `web/silver3.js` | Material: silver3 (the Neural Life preset) as a material for any mesh, its ink outline, its post grade |
| `web/sealer.js` | the SEALER clips (mixer) and its LED face (glyph texture, expressions, blink / scan / marquee / glitch) |
| `web/assets/sealer_r8_anim.glb` | SEALER animated, the page's SEALER since 2026-12-08: **8.31 MB** (meshopt; 47.2 MB before), 776,921 tris, 113 joints, clips `pose_cycle` (18 s) and `float_idle` (16 s), 14 residual morph targets |
| `web/assets/jelly_v3.glb` | the jelly v3 (stack3): **24.4 MB** (meshopt + quantised; 87.9 MB before), 470,408 tris, 7 meshes, 72 morph targets, clip `loop` (8.0 s, 49 LINEAR keys) |
| `web/serve.mjs` | zero-dependency static server |
| `web/assets/porcelain_unit_v18.glb` | her: **9.21 MB**, 67,258 tris, 7 materials, 92 joints, clip `walk` (29 frames, 1.167 s at 24 fps), 8 morph targets |
| `web/assets/sealer_r8.glb` | SEALER web mesh, static (keyed pose 1): **7.66 MB** (meshopt; 28.5 MB before), 753,737 tris, 23 materials; no longer loaded by the page (kept unchanged) |
| `web/assets/sealer_r8_full.glb` | SEALER undecimated: **22.2 MB** (meshopt; 129 MB before), 4,577,864 tris; loaded on demand from the UI |
| `web/assets/face/*.webp` | her five face layers (2048², straight alpha, FaceProj space), 250 KB together |
| `web/assets/pu_rig.json` | her corrective-shape-key drivers (Blender expressions as data) + face state table + lens values |
| `web/assets/lookdev_{hero,portrait}.json`, `lookdev_cyc.glb` | the Blender lookdev cameras, lights, world strengths and cyclorama for compare mode |
| `web/assets/studio_small_08_2k.hdr` | Poly Haven CC0 HDRI (5.9 MB), same one the lookdev blends pack |
| `web/tools/shoot.mjs` | headless Chrome checks: screenshots, console, load time, FPS, elbow driver check, space scene + jelly loop seam (`node tools/shoot.mjs [main] [ps2] [space] [hero] [portrait]`) |
| `web/checks/` | screenshots, `compare.jpg`, `compare.json`, `space_jelly_sheet.jpg`, `report.json` (full run) / `report_<sections>.json` |
| `bake/pu_body_*.png` | 4096² bakes on the body UV (basecolor, roughness, metallic, orm, coat, normal, plus sheen / specular / subsurface for reference) |
| `bake/face_layers_png/` | the raw face layers as packed in the .blend |
| `blend/` | inspection JSON, export reports, logs, the export scenes `pu_export.blend`, `sealer_r8_export.blend`, `sealer_r8_full_export.blend`, SEALER pose thumbnails; `blend/jelly/` the jelly inspection + `jelly_glb_report.json` |
| `scripts/` | every Blender / Python step (below); jelly: `inspect_jelly.py`, `extract_jelly.py`, `build_jelly_glb.py`, `space_sheet.py`; SEALER animation: `inspect_sealer_anim.py`, `inspect_sealer_led.py`, `export_sealer_anim.py`, `finish_sealer_anim.py`, `sealer_sheet.py` |

Sources were opened read-only; sha256 before and after match (`sources_sha_before.txt`, `sources_sha_after.txt`,
`SOURCES.json`).

## How the assets were made (headless Blender, one instance at a time)

```bash
BLENDER=blender; W=.   # the repo root; the .blend sources are not part of this repo
PU=porcelain_unit_v18_clean.blend
SE=dressing_sealer_final_v5_thighs.blend
"$BLENDER" --background "$PU" --factory-startup --python "$W/scripts/export_pu.py" -- --root "$W" --size 4096        # PU_EXPORT_OK, ~3 min (normal bake 92 s)
"$BLENDER" --background "$SE" --factory-startup --python "$W/scripts/export_sealer.py" -- --root "$W" --frame 1 --dense 1000 \
      [--consts "$W/blend/sealer_consts_probe.json"]                                       # SEALER_EXPORT_OK; without --consts the material probes add ~10 min
"$BLENDER" --background "$SE" --factory-startup --python "$W/scripts/export_sealer.py" -- --root "$W" --frame 1 --dense 1000000000 \
      --consts "$W/blend/sealer_consts_probe.json" --name sealer_r8_full
npx gltf-transform meshopt sealer_r8.glb sealer_r8.glb --level medium                     # same for _full
python scripts/face_webp.py web/assets/face                                               # after export_pu.py wrote the PNG layers
"$BLENDER" --background lacquer_hero.blend --factory-startup --python "$W/scripts/inspect_lookdev.py" -- "$W/blend/lookdev_hero.json"
"$BLENDER" --background lacquer_hero.blend --factory-startup --python "$W/scripts/export_lookdev_set.py" -- "$W/web/assets/lookdev_cyc.glb"
```

Checks (headless Chrome), then the compare sheet:

```bash
cd web && SEALER_FULL=1 \
  node tools/shoot.mjs
python ../scripts/compare_sheet.py .. <folder with the Blender key renders>
```

### Porcelain Unit (`export_pu.py`)

- **Mesh:** the body is picked by name (`tripo_node_01a24c56`). Its stack is Armature → RIG_dqs → RIG_elbow_csmooth →
  RIG_subsurf (viewport 0 / render 1). I export **the render-level subdivided mesh** (subsurf 1 evaluated at rest,
  3,390 → 14,162 verts, 6,643 → 28,066 tris) with the vertex groups Blender's subsurf interpolates. That keeps the
  smooth silhouette Cycles renders and gives the elbows four times the vertices. The 8 corrective shape keys are
  re-captured on the subdivided mesh (each key at 1.0 through subsurf) and exported as morph targets with normals.
- **Weights:** three.js takes 4 influences. 696 of 14,162 verts had more; the 4 largest are kept and renormalised
  (largest dropped share 10.5 %).
- **Walk:** action `Armature|walk.001` spans 1–57, but frames 1 and 29 are the same pose (max channel diff 9e-8), so the
  clip is 1–29: 29 frames, 1.167 s, seamless loop, sampled per frame, root in place.
- **Correctives:** Blender's drivers are smoothsteps of a bone-distance ratio. They are written to `pu_rig.json` and
  evaluated per frame on the three.js skeleton (`updateDrivers`). Checked in the browser on the same pose the export
  measures in Blender (bind pose + both forearms bent 100°): three.js gives `RIG_L_elbow_bend` 0.9618 and
  `RIG_R_elbow_bend` 0.9582. Blender gives 0.9618 and 0.9582.
- **Body material:** `PU Regions` + the detail network baked with Cycles (OptiX) at **4096²** on the Tripo UV at rest pose:
  base colour (the full chain before the face mix, v18 crevice darkening included), roughness, metallic, coat weight,
  and a tangent normal map (seam bump + bevel + region normals). ORM = (1, roughness, metallic). In glTF: base colour,
  metallicRoughness = ORM, normal, `KHR_materials_clearcoat` with the coat map and the constant coat roughness 0.12.
  **4K, not 8K:** v18 has Skin/Face Crackle at 0 (the reason 8K was needed earlier is gone), the region/detail source
  maps are 2048², and the face doesn't come from this bake (next point). 4K WebP in the GLB: base 836 KB, normal
  1.01 MB, ORM 683 KB, coat 514 KB.
- **Face:** her painted face stays exactly Blender's setup instead of a bake. The five 2048² layers ride on the second
  UV (`FaceProj`, TEXCOORD_1), and the shader runs the same gates as the material's driver chain (eyes 0 open,
  1 half, 2 closed, 3 wink L closes FaceProj u > 0.5, 4 wink R; mouth 0 closed / 1 A / 2 O; CLIP outside 0–1). To stay
  under WebGL's 16 texture units per shader, the layers are composited ("over" in linear light, premultiplied) into
  one half-float 2048² render target whenever the expression changes. The body and the mouth seal sample that one
  texture. Same texels per mm as Blender (17 tx/mm on the face).
- **Mouth seal:** its body-material copy, with Blender's `seal_fade` (Mix Shader factor → alpha) exported as custom
  attribute `_SEAL_FADE`, blended, casts no shadow (as in v18).
- **Accessories** (all 7 + glasses + seal): modifiers applied (Bevel, WeightedNormal); the skinned piping keeps its Armature
  modifier (RIG_dqs dropped). Their procedural `TX_Curvature` materials (edge polish / cavity tarnish) are baked to
  per-corner vertex colour (base colour). Roughness becomes the median of the baked roughness (silver and frame 0.165,
  black piping 0.093, piping coat roughness 0.036). Metal, coat and IOR are copied.
- **Glasses lens:** transmission 1, IOR 1.52, roughness 0.015, specular 0.64 tinted (1, .92, .84). Blender's thin film
  (260 nm, IOR 1.38) becomes three.js iridescence with the same thickness and IOR. Blender's "transparent to shadow
  rays" trick becomes `castShadow = false`. **Tint** in the UI: colour = hue × exp(−2.85 t). It reproduces v18's
  Shielding lens (0.221, 0.177, 0.133) at t = 0.53.

### SEALER R8 (`export_sealer.py`)

- **Static, not rigged:** `RIG_SealerWaist` has 184 bones and 131 constraints. 1,592 of its 1,608 meshes ride on bones
  through CHILD_OF constraints, not parenting. 85 cable/bellows curves are shaped by hook modifiers on empties, and
  only the two gloves are skinned. A skinned glTF would mean re-parenting ~1,600 objects to bones and baking the
  hooked curves per frame, so it ships **frozen in keyed pose 1** (the standing pose of the six, pose sheet
  `blend/sealer_poses/sheet.jpg`), in SEALER_root space, stood on the floor by its bounding box in three.js.
- **Geometry:** 1,666 visible parts (meshes plus 58 curve objects converted), 4,594,828 tris. **Hidden parts
  dropped:** 25 parts (16,964 tris) that no ray escapes from (48 surface samples × 32 hemisphere rays against all opaque
  parts; transmissive parts don't block). Examples: shoulder rotary rings and screws inside the mounts, neck ball,
  thigh PCB. **Decimation:** every visible part over 1,000 tris is welded (0.01 mm; several panels were triangle
  soups, e.g. the collar rim: 417,734 verts → 2,245 after the weld) and decimated at the lowest ratio that keeps the
  surface error p99 ≤ 0.25 mm and max ≤ 1.5 mm. 367 parts went from 4.10 M to 281 k tris (worst p99 0.249 mm, worst
  max 1.15 mm), and 13 were kept because no ratio met the bound. Result: **753,973 tris** (web) or **4,577,864**
  (full, only hidden parts dropped), with weighted normals re-done (30° sharp) on decimated parts.
- **Materials:** 30 node materials, 23 used. Each was probed with small Cycles bakes on a sphere: diffuse / glossy /
  transmission colour passes, roughness, emission, plus emission bakes of each linked Principled input. That gives one
  constant PBR material each. Group shaders (Polished Metal, galvanized, polyethylene, chrome, plastic, rubber, rope)
  are read from the passes: transmission colour → clear, no diffuse + glossy albedo > 0.05 → metal, else dielectric.
  In three.js the nacre/pearl materials get iridescence + clearcoat (Blender: iridescent Fresnel ramp), and resin and
  silicone get transmission. The LED keeps its emission (`KHR_materials_emissive_strength`).

## Measured (headless Chrome via puppeteer-core 26 / ANGLE D3D11, RTX 4070 SUPER, 1600×1000)

| Check | Result |
|---|---|
| Console errors / failed requests | **0** in all 5 page loads of the last run (main, 2 compare, 2 mask), 0 warnings |
| Load time (navigation → first frame, cache off) | **1.2–5.4 s** across runs (last run 1.50 s; 9.2 s on the first ever load) |
| SEALER full mesh swap (22 MB, cached page) | 0.41 s |
| Frame time, GPU-bound (120 synchronous frames, walk running, both characters) | **3.6 ms → ~278 fps** (web SEALER), 3.54 ms with the full SEALER |
| requestAnimationFrame rate | 100 fps (headless Chrome's cap; not the GPU limit) |
| Per frame | 105 draw calls, 2.46 M triangles (main + shadow + transmission passes); 13.9 M with the full SEALER |
| Walk plays | clip time sampled every 250 ms: 0.258, 0.518, 0.768, 1.028, 0.121 (wrapped at 1.167), 0.381 |
| Elbow driver values vs Blender | 0.9618 / 0.9582 both |

Screenshots in `web/checks/`: `both_full_body.png`, `pu_full_body.png`, `walk_mid_f15.png`, `walk_playing.png`,
`turntable.png`, `candid.png`, `both_sealer_full.png`. Expressions: `face_open_closed.png` (open, mouth closed),
`face_closed_A.png` (closed, A), `face_winkL_O.png` (wink L, O), `face_half_tint090.png` (half, tint 0.9). Glasses:
`face_open_tint015_blue.png` (tint 0.15, Shield blue-grey), `face_no_glasses.png`; all six cropped in `expressions.jpg`. Elbows:
`elbows_100_bind.png` / `elbows_100_bind_off.png` (correctives on / off).

## What's lost vs Blender, and why

Deformation, measured in Blender on the same vertices (at her 1.857 m scene scale). "three.js" = the exported mesh,
4 weights, linear skinning, correctives driven. "Full" = the v18 stack (linear + DQS mix + corrective smooth + subsurf).

| Pose | three.js vs full: max / p99 / mean | Blender linear-only vs full: max |
|---|---|---|
| walk (15 frames) | **12.8 / 5.4 / 0.5 mm** | 8.7 mm |
| bind + elbows 100° | **37.3 / 25.3 / 0.8 mm**, 585 of 14,162 verts > 2 mm | 34.4 mm |

- **DQS** (`RIG_dqs`, preserve volume) → three.js skins linearly. **Corrective Smooth** (`RIG_elbow_csmooth`) can't
  export (it is a mesh relaxation every frame). Together they are the difference above. In the walk it is millimetres
  and doesn't show. On deep elbow bends the inner elbow is up to ~2.5 cm off Blender. The elbow correctives still fire
  (morphs driven from bone positions, values identical), so the joint keeps its volume, but without the smoothing.
  The 4-weight limit accounts for walk max 12.8 vs 8.7 mm.
- **Render subsurf:** not lost; exported pre-subdivided (above).
- **Shading:** `PU Regions` + detail are baked, so the editable region colours are gone from the web copy. Rebake to
  recolour. Lost: Principled subsurface/translucency (skin 0.18; three.js has no SSS), sheen (felt, ≤ 0.13; glTF sheen
  not exported), the Specular IOR Level map (constant used), coat normal separate from the base normal. Patent grain
  and felt fibre are only as fine as a 4K normal map on the Tripo UV. Accessories lost their roughness breakup and
  micro bump (curvature colour kept). SEALER: all procedural texture (PCB traces, stitching, fabric noise, galvanized
  pattern, polish) is now flat per-material colour; PCB aluminium anisotropy dropped.
- **Lens:** three.js transmission is screen-space (refracts the opaque scene behind it, no lens-in-lens), and the
  thin-film model differs from Cycles'.
- **Lighting:** Cycles path tracing vs real-time PBR: area lights don't cast shadows in three.js (one shadow-casting
  spot takes half the key's power), no ray-traced reflections of the set in the lacquer, no GI bounce.

### Compare (`web/checks/compare.jpg`, `compare.json`)

Blender Cycles `renders_key/v18_{hero,portrait}.png` next to three.js with the same camera (70 / 105 mm), frame 15,
pose, the three lookdev area lights, the cyclorama and world (HDRI 0.8 in glossy rays, 0.05 in diffuse) and AgX +
"Medium High Contrast". three.js AgX has no looks, so the page emulates it (contrast 1.2 in AgX log, as Blender's
OCIO config does). Metrics are on her pixels only (silhouette mask, eroded 3 px):

| Shot | CIEDE2000 median / p90 | mean luma, Blender → three.js | silhouette |
|---|---|---|---|
| hero | **3.27** / 15.4 (plain AgX 3.93) | 160 → 172 | same pose and framing |
| portrait | **3.81** / 21.3 (plain AgX 5.54) | 143 → 157 | same pose and framing |

Visible differences:
1. three.js is 8–10 % brighter on her overall, and the cyclorama floor and left wall read brighter and flatter. Blender
   has a darker falloff toward the frame edges (real area-light falloff, plus GI that three.js lacks).
2. Lacquer reflections: in Blender the black collar, shoulder plates and suit show sharp reflections of the dark set
   and the bright window of the cyc. three.js reflects the prefiltered HDRI instead, so the plates have broader, softer
   highlights and less black-on-black depth.
3. Hair: Blender's pink bob has translucency and a hotter rim. In three.js it is flatter and more matte at the ends (no
   SSS).
4. Silver parts (medallion, cap crest, piping, cuff rims) are whiter in three.js. The cavity tarnish survives as vertex
   colour, but the roughness breakup does not.
5. Glasses: both show the warm Shielding tint with her eyes through it. three.js adds a pink/magenta thin-film edge
   where Cycles shows a peach reflection of the cyc, and the lens interior reflection is simpler.
6. Shadows: Blender has two soft contact shadows under the boots (two lights). three.js has one, from the
   shadow-casting half of the key.
7. Skin and suit: matching base colours. The skin is a touch cooler and less translucent in three.js. The joint seams,
   crack line, cream/violet split and painted face read the same.
8. No visible elbow or knee difference at this walk frame (deformation within a few mm, see above).

## PS2 mode (default; `web/ps2.js`, added 2026-12-08)

The brief: make the demo read like early-2000s console graphics while preserving the final models. It is a render mode on top of the same scene. **Nothing on disk changed.** The GLBs and every file under
`web/assets/` are byte-identical before and after: sha256 of all 13 files in `assets_sha_before_ps2.txt` /
`assets_sha_after_ps2.txt`, no diff. For example, `porcelain_unit_v18.glb` is `56220da4…a60cb427` and `sealer_r8.glb` is
`33052dd8…42f83fd5`. No re-export or decimation: the same meshes, skin, walk, morphs and face layers are drawn. The swap
happens at runtime per mesh (`userData.modernMat` / `userData.ps2Mat`). Switch with **Mode** at the top of the UI, or
open with `?mode=modern`.

Effects, in pipeline order (each with its knob in the **PS2** folder):

| Effect | What it does | Knob (default) |
|---|---|---|
| Gouraud lighting | Custom vertex-lit shader. One directional key (from the studio key's direction) plus a two-colour sky/ground ambient, evaluated **per vertex** and interpolated. Done in display (gamma) space, like the hardware; no PBR, no roughness, no normal maps | key light (1.0), ambient (1.0) |
| Base colour | The baked base colour / vertex colours / constant colours from the GLBs | — |
| Textures | Downsampled **in memory** (canvas) from the GLB images. Bilinear with a mip bias so they go mushy at distance, no anisotropic filtering | texture size (256 px), mip bias (0.75) |
| Face | The same five face layers and expression logic, composited into an 8-bit **512²** texture (instead of the 2048² half-float one) | face texture (512) |
| Chrome | One static **sphere map** made from the studio HDRI at load, looked up per vertex from the reflected view vector (the classic PS2 shiny chrome, fixed to the camera). Metals (SEALER, glasses frame, cap crest, piping, medallion) get it tinted by their colour; lacquer gets it from the coat map; clear parts get a glint | chrome (1.0) |
| Lens | Multiply-blended: the frame buffer × the lens transmittance (the Modern lens colour, so **tint** and **lens colour** still work) + a sphere-map glint | Glasses → tint |
| Fog | Linear, per vertex, flat colour; the background is cleared to the fog colour | fog on, near 6.5 m, far 19 m, #5d6672 |
| Shadows | Hard **planar stencil shadows**: every character mesh is drawn a second time flattened onto the floor along the key light. The stencil buffer darkens each pixel once. Skinned and morphed like the real mesh | shadows (stencil / off) |
| Low internal resolution | The scene renders to a 640×448 target with **no MSAA**, so edges stay jaggy | resolution (640×448 NTSC / 512×448 / 320×224 / 448 lines filling the window) |
| Glow | Bright pass at ¼ resolution, two separable blur passes, added on top: the MGS2 / ICO halo smear | glow (0.35), glow threshold (0.86) |
| Colour | Video-range gamut crush (lifted blacks, dimmer whites, −15 % saturation), then **RGB565** quantisation with a 4×4 ordered (Bayer) dither: banding plus a dither pattern | colour depth (16-bit RGB565 / 15-bit RGB555 / 24-bit), dither (1.0), gamut crush (0.6) |
| Upscale | To the window, pillarboxed **4:3**, mixed nearest/bilinear for a slightly soft TV look | 4:3 (NTSC) frame (on), soft upscale (0.65) |
| Interlace | Alternate lines darkened. "field flicker" swaps the field every frame; "scanlines" keeps it still | interlace (field flicker / scanlines / off), amount (0.1) |
| Vignette | Darkens toward the corners | vignette (0.35) |
| 30 fps | The frame loop runs on a 1/30 s grid; animation time still advances in real time | 30 fps cap (on) |
| HUD | lil-gui restyled in PS2 mode: monospace uppercase, dark-blue menu panel, square widgets (system fonts, nothing downloaded) | — |

Walk, expressions, blink, glasses show / tint / colour, elbow bend and correctives, camera presets, turntable, the
SEALER web/full swap and its visibility all work in both modes. The planar shadows share the morph weights, so the
correctives move the shadow too.

Checks (same headless Chrome, `node tools/shoot.mjs`, run `ps2` in `web/checks/report.json`):

| Check | Result |
|---|---|
| Console errors / warnings / failed requests | **0 / 0 / 0** in all 6 page loads (Modern main, PS2, 2 compare, 2 mask) |
| Default mode | PS2 |
| Frame rate with the 30 fps cap | **30.0 fps** (requestAnimationFrame) |
| Frame time, GPU-bound, PS2 path (scene at 640×448 + glow + quantise + present at 1600×1000) | **2.7 ms** (~365 fps); scene pass 69 draw calls, 1.64 M triangles incl. planar shadows |
| Walk plays in PS2 | clip time 0.26, 0.50, 0.76, 1.03, 0.13 (wrapped), 0.39 s |
| Elbow correctives in PS2 | 0.9618 / 0.9582 (same as Modern and Blender) |
| Modern unchanged | compare.json identical to before: her ΔE2000 median 3.27 hero / 3.81 portrait |

Images: `web/checks/ps2_vs_modern.jpg` (Modern | PS2 for both characters, the face, walk frame 15 and a face close-up).
`ps2_face_closeups.jpg` (PS2 close-ups: open + tint 0.53, closed + A, wink L + O + tint 0.15; eyes, lashes, crack and
mouth stay readable through the lens). `ps2_320x224_555_scanlines.png` (the crunchiest settings), `ps2_candid.png`,
`ps2_elbows_100_bind.png`, `ps2_ui.png` (the PS2 HUD). No game reference crop is included: none was available locally,
and copyrighted screenshots were not downloaded.

Not done, on purpose: PS1-style vertex snapping and affine texture warping (that is the PS1, not the PS2), and
texture-palette (CLUT) quantisation (the GLB textures are true-colour and the 256 px downsample + RGB565 output already
bands).

## Space scene (default; `web/space.js` + `web/assets/jelly_v3.glb`, added 2026-12-08)

The two characters float in space beside a giant jelly. Scene **space** (the default,
`?scene=studio` for the old one) works in Modern and PS2. The 13 earlier asset files are byte-identical
(`assets_sha_after_ps2.txt` re-checked); the only new asset is `jelly_v3.glb`. The jelly source,
`STUDIO_LOCKED.blend`, was opened read-only: sha256 `02a76de9…d4af650fb`
before and after (`jelly_src_sha_before.txt` / `jelly_src_sha_after.txt`).

### The jelly export (`extract_jelly.py` in Blender, then `build_jelly_glb.py` in plain Python)

```bash
"$BLENDER" --background STUDIO_LOCKED.blend --factory-startup \
  --python "$W/scripts/extract_jelly.py" -- "$TEMP/jelly_x" --step 4          # 105 s; prints JELLY_EXTRACT_OK
python scripts/build_jelly_glb.py "$TEMP/jelly_x" "$TEMP/jelly_x/jelly_raw.glb" blend/jelly/jelly_glb_report.json --k-big 16 --k-small 8
gltf-transform meshopt "$TEMP/jelly_x/jelly_raw.glb" web/assets/jelly_v3.glb --level medium   # 87.9 MB -> 24.4 MB
```

- **What:** the seven visible J_* meshes as the locked stack renders them at viewport level (pc2 MeshCache, solidify,
  GN tube / lobes / bind-surface): bell, oral arms, tentacles, gonads, canals, rhopalia, manubrium. Not exported: the set,
  the two J_StageSpot lights, the hidden J_ManubriumBind. Coordinates: J_StagePivot space, real size (bell 0.26 m across).
- **Motion, the method:** every frame of the 192-frame pc2 loop was evaluated in Blender (topology constant on all
  frames, checked). Every 4th frame (48 frames) per mesh was centred on its mean and decomposed with an SVD (PCA). The
  first K components are glTF **morph targets** (POSITION + NORMAL deltas: K = 16 for arms and tentacles, 8 for the
  rest, 72 in total), and the per-frame coefficients are a **LINEAR weights animation** with 49 keys over 8.0 s, the
  last key a copy of the first, so it loops exactly. This is lighter than VAT (one texture per frame) at the same frame
  count, and three.js plays it with a stock AnimationMixer.
- **Errors** (jelly metres; ×115 in the scene). "Fit" = PCA vs the 48 exact frames. "In between" = the linear blend vs
  every one of the 192 frames, on 4,000 probe vertices per mesh. "Seam" = frame 192 → 1 against a normal frame step
  (Blender's own loop).

| Mesh | Verts | Tris | K | Variance kept % | Fit max / p99 mm | In between max / p99 mm | Normal p99 ° | Motion max mm | Seam / step mean mm |
|---|---|---|---|---|---|---|---|---|---|
| J_Bell | 34,050 | 68,096 | 8 | 99.998 | 0.19 / 0.12 | 1.74 / 0.65 | 0.4 | 29 | 0.32 / 0.64 |
| J_Arms | 82,484 | 164,952 | 16 | 99.833 | 10.32 / 2.37 | 10.79 / 2.51 | 7.2 | 88 | 1.29 / 1.31 |
| J_Tentacles | 59,216 | 118,336 | 16 | 99.945 | 8.31 / 2.23 | 9.01 / 2.41 | 13.6 | 119 | 1.39 / 1.52 |
| J_BD2_Gonads | 49,280 | 91,312 | 8 | 100.000 | 0.09 / 0.03 | 0.36 / 0.15 | 0.3 | 11 | 0.26 / 0.30 |
| J_BD2_Canals | 11,200 | 17,792 | 8 | 99.999 | 0.12 / 0.09 | 1.46 / 0.62 | 0.6 | 27 | 0.33 / 0.77 |
| J_BD2_Rhopalia | 1,728 | 3,264 | 8 | 100.000 | 0.03 / 0.02 | 1.76 / 1.65 | 0.5 | 29 | 0.49 / 1.34 |
| J_Manubrium | 3,330 | 6,656 | 8 | 99.999 | 0.17 / 0.03 | 0.20 / 0.11 | 1.1 | 5 | 0.25 / 0.22 |

  The arms and tentacles, which move up to 9–12 cm, keep a worst-vertex error of ~1 cm (p99 2.4 mm). K = 24 would give
  ~4 mm for about +9 MB. **Loop closure:** frame 192 → 1 moves the same as any other frame step (ratio 0.4–1.1 per
  mesh), so the source loop is seamless. In three.js (`app.jellySeam()`, measured on the decoded GLB) t = 8 s equals
  t = 0 to < 0.0001 mm, and the wrap step is 0.75–1.33 × a normal step.
- **File:** 241,288 verts, 470,408 tris, 7 materials. `gltf-transform meshopt` quantises positions, normals and morph
  deltas (KHR_mesh_quantization) and compresses (EXT_meshopt_compression): 87.9 MB → **24.4 MB**.
- **Colours, baked:** each mesh's frame-1 copy was Cycles-baked to point colours (OptiX, 16 samples): diffuse colour,
  glossy colour, transmission colour and emission. They ride along as `COLOR_0` (diffuse), `_TRANS` and `_EMIT`
  (RGBA8). This captures the node-group look per vertex: the bell's mask / flush / fringe pattern and SanctusIridescent
  tint, the cream / coral arms, the root-to-tip tentacle colour (from their `u` attribute), the gonad and canal pinks.
  Lost: anything finer than a vertex (the bell has 34k), the view-dependent iridescence, and the arms' anisotropic gloss.

### The look in three.js

- **Jelly materials** (`space.js`, MeshPhysicalMaterial + a shader patch): base colour from `COLOR_0` or `_TRANS`, plus
  a glow added to the emission: baked emission + colour × (core + rim × fresnel^2.5).
  - **Bell:** two modes under Space → bell. **transmission** (default) is real refraction (IOR 1.34, 30 % of the
    baked tint, pale-green attenuation), so the stars, arms and gonads show through. **glow (additive)** is an
    additive fresnel shell: lighter, more neon.
  - **Arms:** cream, with sheen. **Tentacles:** baked root-to-tip colour plus a rim. **Gonads and canals:** glow a
    little from within.
- **Scale and motion:** ×115, so the bell is **30 m** across and the tentacle tips hang 168 m down. The bell top sits
  ~38 m up and 46 m back from the pair. The loop plays at its real 8 s. The whole jelly drifts (±3 m) and bobs
  (±2.2 m), and sways ±7°.
- **Sky:** procedural GLSL, generated in `space.js` (nothing downloaded): three hashed star layers with warm/cool
  tints and brightness spread, a two-colour value-noise fbm nebula along a galactic band with dust lanes, and the
  distant star's disc. The same function draws the sky dome and a 2048×1024 equirect at load (the first env map).
- **Lights:**
  - The distant star is the key and rim (DirectionalLight from the sky's star direction).
  - The **jelly lights them:** a pink PointLight (inverse square, 900 cd × jelly glow) sits at the bell centre and
    follows the drift. The jelly's own shader skips it, so it lights only the characters.
  - A very dim nebula hemisphere fill.
  - Twice a second a 256² cube camera at her head captures sky + jelly (characters hidden). It becomes the
    PMREM environment, so her lacquer, the SEALER's chrome and her lens reflect the jelly.
- **Zero-g:**
  - The pair drifts and bobs. She hovers with a slow sway about her middle. The SEALER tumbles slowly (one turn per
    ~3.5 min) about its middle.
  - The walk is off; a **floating pose** is set every frame from her bind pose by bone rotations, each swung toward a
    direction in her frame: chest open 4°, head tipped back 9°, arms out 18–22°, elbows 26–34°, hip flexion 5–16°,
    knees 20–36°, toes pointed 22°. A slow breathing wobble of 1–4° is added.
  - These are small angles, inside the rig's range. Her elbow and arm corrective drivers run on the pose as usual.
- **Cameras:**
  - **wide:** the jelly dwarfing them, 11 m behind the pair.
  - **pair + bell:** the pair, with the bell behind and above them.
  - **under tentacles:** 42 m below, looking up the tentacles to the bell.
  - **face + lens reflection:** the camera is placed 50° around from the bell, as seen from her lens. She then turns
    and leans back until the lens normal is the bisector of the two directions. This is solved on the lens itself
    (raycast normal, 6 iterations; 2.5° from exact). The camera follows her drift until the view is dragged.
  - The lens reflection is boosted (Space → lens reflection ×9). Physically a dielectric lens reflects ~4 % at that
    angle, and the mostly clear bell would barely read.
- **PS2 mode in space:**
  - **Fog** becomes a faint purple space haze far out (near 60 m, far 700 m, `#120a1e`). It is kept per scene, so the
    studio fog comes back.
  - **Stencil shadows** are off; there is no floor.
  - **Lights:** the Gouraud key is the star. A second per-vertex light comes from the jelly's direction, in its pink.
    The ambient is dim violet.
  - **The jelly:** the bell is additive with a per-vertex fresnel, and the other parts are lit per vertex plus their
    glow. The bright parts feed the PS2 glow pass.
  - **Chrome:** the sphere map is made from the jelly cube capture and re-made every frame for the current view (one
    256² pass), so the chrome and her lens show the jelly where it is. The studio keeps its static sphere map.
  - **Sky:** the dome draws itself in display space.

### Checks (headless Chrome, `node tools/shoot.mjs space`, run `space` in `web/checks/report.json`)

| Check | Result |
|---|---|
| Console errors / warnings / failed requests | **0 / 0 / 0**, and 0 across all 7 page loads of the full run (studio Modern, studio PS2, space, 2 compare, 2 mask) |
| Default | scene space, mode PS2 |
| Load (navigation → first frame, cache off, localhost, all 3 GLBs + HDRI) | **1.1–1.4 s** |
| Frame rate | Modern 100 fps (headless rAF cap), PS2 **30.0 fps** (its cap) |
| Frame time, GPU-bound (90 synchronous frames, 1600×1000) | Modern **4.1 ms** (~245 fps): 86 draw calls, 2.60 M tris incl. the transmission pass. PS2 **2.9–3.1 ms**: 43 calls, 1.30 M tris |
| Jelly plays | clip time 5.04 → 5.38 s over ~0.34 s of wall time |
| Loop seam (three.js) | see above: t = 8 s ≡ t = 0, wrap step 0.75–1.33 × a normal step |
| Studio unchanged | elbow drivers 0.9618 / 0.9582; compare.json her ΔE2000 median 3.27 hero / 3.81 portrait (same as before) |

Images in `web/checks/`:

- **`space_jelly_sheet.jpg`:** every space camera in Modern | PS2, plus the glow bell, eyes closed + mouth A, the
  floating pose, and the seam / performance numbers.
- Singles: `space_{modern,ps2}_{wide,pair,under,lens}.png`, `space_modern_pair_glowbell.png`,
  `space_modern_lens_closed_A.png`, `space_modern_float_pose.png`.

What differs from the Blender jelly, and why:

- **Subsurface / volume:** the bell is a thin transmissive shell; three.js has no volume scattering or translucency.
  The baked colours stand in.
- **Iridescence:** baked at one view, so it does not shift as the camera moves.
- **Mesh detail:** it is at the viewport level. Render-level subsurf is not exported: the arms would double to 330k tris.
- **Motion:** the PCA residual (≤ 1 cm on 2 m of jelly, before ×115).
- **Shadows:** the studio's pink / cyan spots are replaced by the space lighting, and the jelly casts no shadows.

Decided here; say if you want them changed:

- **Size:** a 30 m bell (the brief was 20–40 m).
- **Lens reflection:** boosted ×9.
- **Bell mode:** transmission is the default (glow is one click).
- **Tentacles:** solid in PS2 (only the bell is additive).

### The hi-fi jelly (`?jelly=lite` default | `full` | `old`; `web/jelly_hifi.js`, see `web/JELLY_HIFI.md`)

Since 2026-12-08 the space jelly is the hi-fi STUDIO_LOCKED jelly (exact 192-frame loop, stack3 colour baked to UV
textures, shaded live) instead of `jelly_v3.glb`. Space → **jelly (reloads)** switches tier; `old` brings the GLB back
with everything above unchanged. The 18 original `web/assets` files are untouched; the new assets sit under
`web/assets/jelly_hifi/` (full) and `web/assets/jelly_hifi/lite/`.

- **Tiers:** **lite** (default) is 33.7 MB gzip: viewport-level arms, every 2nd frame, positions only, half-size
  pattern and textures; it differs from full by a median ΔE2000 of 0.5 on the compare shots. **full** is 145 MB.
- **Modern:** in space with the hi-fi jelly the frame renders linear into a half-float target and AgX is applied once
  (the jelly's layers multiply and add in linear light). The studio scene and the compare pages render as before.
- **Lighting in space:** the star, the dim nebula hemisphere, the cube-capture environment (sky + jelly), and a soft
  lavender **fill** (the locked studio's lamp colour, Space → **jelly fill light**, default 1, `?jellyfill=`) so it
  reads against every sky as it does in the studio. The pink glow light still lights only the characters (Space →
  **glow light on the jelly** / `?jellylit=1` adds it). `web/checks/main_jelly_space_before_after.jpg` shows the
  jelly before the colour pass, with the fill at 0 and at 1.
- **PS2:** the jelly brings its own per-vertex PS2 materials (fog, glow pass). **ASCII** reads it like any scene.

Checks (headless Chrome, `node tools/shoot_jelly_main.mjs verify sheet`, report
`web/checks/main_jelly_hifi_report.json`, sheet `web/checks/main_jelly_hifi.jpg` from `scripts/jelly_hifi/main_sheet.py`):

| Default page, cold (cache off), 1600×1000 | lite | full | old |
|---|---|---|---|
| Download, whole page | 60.4 MB | 171.9 MB | 51.1 MB |
| Load s, Modern / PS2 / ASCII | 2.19 / 1.97 / 2.43 | 3.31 / 3.02 / 3.27 | 1.66 / 1.49 / 1.78 |
| GPU ms/frame at the pair camera, Modern / PS2 / ASCII | 4.07 / 2.19 / 3.77 | 4.28 / 2.26 / 4.40 | 3.99 / 1.58 / 4.05 |
| Console errors + failed requests | 0 | 0 | 0 |

- The jelly loop and both SEALER clips advance (0.5 s per 0.5 s), the LED face animates, and the ASCII frame
  sequences (12 per tier) have no black or NaN frames.
- Studio unchanged: elbow drivers 0.9618 / 0.9582; compare her ΔE2000 median 3.27 hero / 3.81 portrait.
- Every sky reads with it (the sheet has ringed-planet, eso-milky-way, ps2-painted and flat `#ff2d95`).

## SEALER animation (`web/sealer.js` + `web/assets/sealer_r8_anim.glb`, added 2026-12-08)

Animating the mask and the pose. The SEALER now moves: clip **pose cycle** (the six
keyed poses of the dressing-room file), **float idle** (a new zero-g loop) or **frozen** (keyed pose 1, as before). Its
face animates too. GUI folder **SEALER**: clip, speed, face (LED), face animation, marquee text, LED emission, emission
pulse. View presets **full body (SEALER)** and **SEALER visor** follow it. URL: `?sealer=frozen|cycle|float`. Works in
Modern and PS2, studio and space. The 13 earlier asset files are byte-identical (re-checked); the source
`dressing_sealer_final_v5_thighs.blend` was opened read-only, sha256 `ad54e3ac…7393a22d` before and after
(`sealer_src_sha_before_anim.txt` / `sealer_src_sha_after_anim.txt`). Nothing was saved into it; the export scene is
`blend/sealer_r8_anim_export.blend`.

### What drives the SEALER (inspected: `scripts/inspect_sealer_anim.py` -> `blend/inspect_sealer_anim.json`)

- **Rig:** `RIG_SealerWaist`, 184 bones (Rigify-style FK/IK arms and legs, IK on, limit-rotation on neck / head / arms /
  hands / legs), plus `CTRL_SealerWaist` whose `flex` / `side` / `twist` custom props drive the spine through 42 drivers.
  The six poses are keys on frames 1–6 (CONSTANT), with markers `F01_01_ref_mirror_visor`, `F02_02_vanity_lean`,
  `F03_03_context_halfsit_wide`, `F04_04_rack_reach`, `F05_05_visor_chin_cradle`, `F06_06_hero_visor_finger`.
- **Parts:** 1,640 of 1,678 visible parts ride on bones through CHILD_OF constraints. 64 are deformed: 38 hooked curves
  (cables; 14 of them also have geometry nodes: the spine bundles and leads), 12 thorax tubes with geometry nodes, and
  14 parts with Armature modifiers (gloves, bellows, body, torso suit).
- **Mask / visor:** **there is no visor hinge, no visor bone and no shape key.** `SM_HELMET_Visor` (M_Visor_Smoke,
  alpha 0.82) is a rigid CHILD_OF part on the head (`DEF-spine.006`, like the rest of the helmet), with no shape keys
  and no drivers or actions on any material. What the mask does have is the **LED face**: `SM_HELMET_LED.L/.R`,
  60 dots each, a 20 × 6 matrix behind the visor. Their material `M_LED_Red_BehindVisor` reads either the 20 × 18 glyph
  image `T_LED_Glyph.png` (packed from `T_LED_Glyph_gtlt.png`, closest filtering, a "> <" pair) at each dot's `uv_led`
  texel, offset by a "row block" value (labelled "0 U cup, 1 happy arc"), or the per-dot `led_on` attribute
  (source mode value: 1 = image). Emission strength 20, colour mixing (1, 0.035, 0.03) → (1, 0.1, 0.08) by lit^4, unlit
  dots at 0.004. The same graph is rebuilt in `sealer.js`; the glyph is a 20 × 18 DataTexture that JS rewrites.
  The ear pucks' sensor faces share the LED material (static). Visor open / close is therefore not offered.

### Export (`export_sealer_anim.py` in Blender, `finish_sealer_anim.py` in Python, then `gltf-transform meshopt`)

```bash
"$BLENDER" --background "$SE" --factory-startup --python "$W/scripts/export_sealer_anim.py" -- --root "$W"   # ~6 min; SEALER_ANIM_OK
python scripts/finish_sealer_anim.py blend/sealer_r8_anim_raw.glb blend/sealer_r8_anim_flex.npz "$TEMP\sealer_anim_fin.glb"
gltf-transform meshopt "$TEMP\sealer_anim_fin.glb" web/assets/sealer_r8_anim.glb --level medium    # 47.2 MB -> 8.31 MB
```

- **Clips, keyed in memory on the rig (rig and CTRL channels, 365 of them):**
  - **pose_cycle:** poses 1→6→1. Each pose is held 1.5 s, then eased 1.5 s to the next (auto-clamped Bézier), 18 s.
  - **float_idle:** 16 s of blends of the authored poses, so every value stays inside the rig's own constraint
    limits. It goes pose 1 → 45 % rack reach (head turned 17°) → 85 % hero visor finger (hand to the visor) → 60 %
    visor chin cradle (head the other way) → pose 1. The legs stay drifting between pose 1 and the half-sit's bent legs
    (24–38 %), no ground.
  - The root's place and facing are held at pose 1's in both clips. In the source each pose stands somewhere else in
    the dressing room; its height is kept.
- **Baked at 12 samples/s** (410 samples), every 3rd one also evaluating the deforming parts.
- **Rigid parts:** grouped by their motion over all samples (equal within 0.2 mm). That gives **45 groups** for 1,589
  rigid parts, each one bone. Each group is named after the rig bone it matches (or `G_<first part>`).
- **Deforming parts:** fitted to linear blend skinning. For every vertex the 4 bones whose rigid motion follows it best
  are picked (from the 45 groups plus 93 other distinct rig-bone motions), with sum-to-one least-squares weights, and
  vertices that one bone carries within 0.3 mm stay rigid. 113 bones end up used.
  - Result over 52 deformers: 6 follow one bone exactly. Most cables are within 1–3 mm p99; the worst cables are
    ~3.5 mm p99 (shin, neck front, right arm TopF / BotR, spine bundles 1 / 4), max 8.8 mm (neck cable front L).
  - 5 arm cables change vertex count by one ring in a few frames (2910 ↔ 2920); they were fitted on the frames that
    keep the frame-1 topology (133–136 of 137).
- **Residual morphs** where 4-bone skinning can't follow (p99 > 5 mm): Glove.R (p99 52 mm: the middle finger),
  Glove.L (5.6 mm), right elbow bellows top / bottom (10.8 / 12.5 mm).
  - The leftover, taken into bind space through each vertex's blended skin matrix, is PCA-compressed into 6 / 4 / 2 / 2
    morph targets, with weights keyed at every sample in both clips.
  - After that the error is: Glove.R p99 0.65 mm (max 4.2), Glove.L p99 0.74 mm (max 5.3), bellows p99 0.04 mm.
  - These four parts are kept undecimated in their own mesh (`SEALER_FLEX`, 37,072 tris).
- **Everything else:** the same hidden-part drop (25 parts), weld and decimation ratios as the static web export, and
  the same probed material constants.
- **Bind pose:** pose 1, so **frozen** = the skeleton's bind pose.
- **Clean-up in `finish_sealer_anim.py`:**
  - The exporter also wrote the source rig's two leftover actions; they are dropped.
  - Clip times start at 0.
  - The residual morph targets are added to `SEALER_FLEX`. They are matched to the exported vertices by rest position;
    the largest match distance is 0.0 m.
- **File:** 8.31 MB, 776,921 tris = body 738,889 (30 materials) + flex 37,072 (2) + LED 960 (1). That is 33 draw
  primitives (the static web GLB: 753,737 tris).

### In three.js

- **Clips:** `sealer.js` plays them on an AnimationMixer. **speed** sets the mixer time scale.
  - In space the group's zero-g drift / tumble (from the space scene) still runs on top of float idle.
  - Scene switches pick the scene's default clip unless `?sealer=` fixed one.
- **LED face:**
  - Each dot reads its texel of the 20 × 18 glyph texture, using the same lookup, colours and ghost level as the
    Blender material, plus the `led_on` mode.
  - **Expressions:** `> <` (the source glyph), `led_on attribute` (the source's attribute pattern), U cup,
    happy arc, open, half, closed, X X, heart, dot.
  - **Animations:**
    - still
    - blink: half / closed / half every 4.2 s
    - scan: a two-column bar sweeping both eyes
    - marquee: scrolling text in a 3 × 5 font; the text is editable in the GUI
    - glitch: random dots flipping at 10 Hz
  - **emission:** the strength; **pulse:** a slow 2.4 rad/s swell.
- **Why the LED is drawn additively:**
  - In Blender the dots sit behind the alpha-0.82 visor and composite in linear HDR: 18 % of a strength-20 LED is
    still 3.6.
  - three blends transparent surfaces after tone mapping, so behind the visor the LED became invisible (checked: it
    only showed with the visor hidden).
  - So the LED is drawn after the visor, additively: its light × the visor's transmittance (0.18), depth-tested
    against everything opaque. PS2 mode does the same in its own shader, and the haze fades it.
  - Default strength is **8**, not the source's 20: at 20, AgX turns the red dots near-white. The slider goes to 60.
- **PS2:** the SEALER gets PS2 materials like before; the LED face has its own branch, feeding the glow pass.

### Checks (headless Chrome; `node tools/shoot.mjs sealer`, `report_sealer.json`)

| Check | Result |
|---|---|
| Console errors / warnings / failed requests | **0 / 0 / 0** in the sealer run, both video runs and the regression runs (studio Modern, studio PS2, space, 2 compare, 2 mask) |
| Loop seams (three.js, every bone, end vs start) | pose_cycle **0.011 mm**, float_idle **0.010 mm** max (a normal 1/12 s step at the ends: 9.3 / 8.2 mm max, 1.0 / 0.44 mm mean) |
| SEALER plays | clip time 12.00 → 12.54 s over ~0.5 s |
| Load (cold, space scene, all GLBs) | 1.31 s |
| Space, Modern | 100 fps (headless cap); GPU-bound **4.3 ms**; 105 calls, 2.65 M tris |
| Space, PS2 | **30.0 fps** (cap); GPU-bound **4.0 ms**; 53 calls, 1.32 M tris |
| Studio unchanged | elbow drivers 0.9618 / 0.9582; compare her ΔE2000 median 3.27 / 3.81 |

Images and video in `web/checks/`:

- **`sealer_anim_sheet.jpg`:** the six poses of pose_cycle in Modern and PS2, float_idle at 0 / 4 / 8 / 12 s in both
  modes, the LED face in six states in both modes, and the seam / performance numbers.
- Singles: `sealer_{modern,ps2}_pose1..6.png`, `sealer_*_float_t*.png`, `sealer_*_face_*.png`.
- **`sealer_space_ps2.mp4`** and **`sealer_space_modern.mp4`:** 8.0 s, 1280×720, 30 fps, 240 frames, H.264 High
  (NVENC, CQ 19), yuv420p tv range, about 9.7 / 10.8 MB.
  - Shot frame-exact (`app.step(1/30)`, not real time): 4 s of the pair + bell with the SEALER in float idle and
    blinking, then 4 s on its visor with the marquee scrolling.

Limits:

- Cables follow 4-bone skinning, so they bend at most a few mm off Blender's hooks (numbers above).
- The half-sit and other poses keep pose 1's place, so in the studio they don't line up with the dressing-room props
  they were posed against.
- The visor can't open: the source has no mechanism for it. If wanted, the cheapest believable option is a keyed
  rotation of `SM_HELMET_Visor` about a hinge axis chosen at the brow, added as one more bone. That would be a new
  design, not the source.

### Fingers: v2 (`web/assets/sealer_r8_anim_v2.glb`, 2026-12-08)

Fix: the SEALER's fingers. In story beat 05, the hand raised to the visor read as a melted mitten: the fingers
fused into one blob, with one long stretched digit.

**Cause: the source glove, not the export.** Measured against Blender's own evaluated gloves (re-keyed exactly as the
export does, every 1/8 s of both clips, `probe_sealer_fingers.py`), v1 put the vertices where Blender has them: p99
0.2–1.4 mm on the 12 Hz samples, 4–6 mm between them, which is the 12 Hz keying of the whole rig. Blender renders the
same mitten from the same camera (`sealer_fingers_before.jpg`, Blender column).
- The glove's fingers are weighted to DEF finger chains whose knuckles are 42–69 mm from the glove's own knuckles. The
  paint also gives fingertip vertices weight on DEF-hand, at up to 164° of relative rotation in the fist.
- When the rig curls the fingers (pose 1 "ref mirror visor", pose 5, pose 6 "hero visor finger", float idle 6–10 s),
  they swing about pivots outside the glove. The right middle finger stretches to 3.2× (p99 edge length) and up to
  4.6×, and 17 % of its edges go past 1.5×.
- On top of that, v1 lost the normals. Its glove residual morphs (PCA, positions only) moved finger surfaces that
  kept the 4-bone fit's normals: p99 136° (right glove), max 180°. That is the dark, inside-out shading, worst in PS2.
- Ruled out:
  - DQS and Corrective Smooth: the Armature modifier is plain linear blend, no preserve volume, and the stack is
    Armature → Mask only.
  - Wrong finger bone mapping: positions match Blender.
  - Interpolation between keys: the same 4–6 mm as the rigid parts.

**Fix (motion unchanged; existing assets byte-identical; v2 is a new file).**
1. `probe_sealer_handbones.py` reads the hand-chain bones (34; the source glove used 30, with no pinky.02 / thumb.02)
   at the 410 export samples.
2. `glove_retarget.py` finds the glove's own fingers from its geometry. It uses geodesic distance from the cuff, takes
   the five persistent fingertip maxima, and takes each finger as its merge-tree branch above the crotch.
   - Each source chain is turned onto that finger's centreline, its knuckle placed below the crotch, and it is scaled
     to the tip (scale 0.42 thumb – 0.85 index).
   - Every finger bone keeps the source's local rotation at every sample. DEF-hand and DEF-forearm are unchanged.
   - New weights: one finger per vertex, smooth bands across each joint (knuckle ±12 mm, finger joints ±45 % of the
     shorter bone), palm vertices take the nearest finger's knuckle band, and forearm → hand across the wrist (±12 mm).
     At most 4 influences.
3. `build_sealer_gloves_v2.py` takes the gloves out of `SEALER_FLEX` (it keeps the two bellows' 4 morphs).
   - Adds `SEALER_GLOVE_L` / `_R` with their own skin: 34 joints keyed at the same samples, bind = the glove's rest.
   - Adds 8 / 12 normal morph targets (PCA), so three's skinned normals equal the deformed surface's own normals: p99
     0.6 / 1.4° at the samples (59° without them). They carry zero POSITION deltas because three only enables morph
     normals when POSITION targets exist.
   - Writes `sealerPlaceOffset` (v1's measured floor offset) into the scene extras, so the robot stands exactly where
     it did.
4. Then `gltf-transform prune --keep-attributes true` (plain prune strips the LED's UV and `_LED_ON`) and
   `meshopt --level medium`.

```bash
"$BLENDER" --background "$SE" --factory-startup --python scripts/probe_sealer_fingers.py -- --root "$W"   # + --renders-only for the EEVEE hands
"$BLENDER" --background "$SE" --factory-startup --python scripts/probe_sealer_handbones.py -- --root "$W"
python scripts/finish_sealer_anim.py blend/sealer_r8_anim_raw.glb blend/sealer_r8_anim_flex.npz "$TEMP/sealer_anim_fin.glb"
python scripts/glove_retarget.py blend/sealer_fingers/probe.npz blend/sealer_fingers/handbones.npz blend/sealer_fingers/retarget.npz
python scripts/build_sealer_gloves_v2.py "$TEMP/sealer_anim_fin.glb" blend/sealer_fingers/probe.npz blend/sealer_fingers/retarget.npz "$TEMP/v2.glb"
gltf-transform prune "$TEMP/v2.glb" "$TEMP/v2p.glb" --keep-attributes true --keep-leaves true --keep-solid-textures true
gltf-transform meshopt "$TEMP/v2p.glb" web/assets/sealer_r8_anim_v2.glb --level medium
python scripts/fingers_report.py . && python scripts/fingers_sheet.py . before && python scripts/fingers_sheet.py . after
```

Stretch per finger, every sample (edge length / rest length, edges over 1 mm; `fingers_report.json`):

| | source = Blender = v1: p99 / max / edges > 1.5× | v2 |
|---|---|---|
| R middle | 3.20× / 4.60× / 17.0 % | 1.47× / 3.85× / 0.9 % |
| R ring | 1.65× / 3.14× / 1.6 % | 1.43× / 1.71× / 0.6 % |
| R hand | 2.23× / 4.19× / 7.9 % | 2.05× / 3.23× / 3.9 % |
| L middle | 1.78× / 2.54× / 2.9 % | 1.21× / 1.60× / 0.04 % |
| L ring | 1.53× / 1.93× / 1.1 % | 1.25× / 1.38× / 0 % |
| pinky L / R | 1.05× / 1.09× p99 (it barely bent: no pinky.02 weight) | 1.53× / 1.78× p99, 1.1 / 2.5 % (it now curls) |
| thumb, index | ≤ 1.31× p99 | ≤ 1.30× p99 |
| wrist (forearm band) | 1.92× p99 | 2.15–2.18× p99 (same wrist bend, same 24 mm band as the source's) |

- v2 deviates from the source by design, because it no longer melts: per finger over all samples, p50 5–22 mm
  (thumb, index, middle) and 38–75 mm (ring, pinky, which the source dragged along with the hand), max 93 mm. The
  palm is 5 mm, the forearm 0. Every vertex has at most 3 influences.
- The glove loops close: glove joints end vs start 0.000 mm in both clips. `frozen` now holds pose_cycle's first key,
  because the gloves' skin binds at the rig's rest; `sealer.js` has the one-line change.
- **Size:** 8.61 MB (v1 8.31 MB, +0.31 MB). Gloves are 2 × 7,769 verts / 15,488 tris, the same mesh as before.

Checks (`node tools/shoot.mjs fingers` with `FINGERS_TAG=before|after`, `report_fingers.json`; regression run
`main ps2 sealer hero portrait`):
- 0 console errors / warnings / failed requests, including the story page at beat 05.
- Elbow 0.9618 / 0.9582; compare 3.27 / 3.81. SEALER 30.0 fps in PS2; body loop seams 0.011 / 0.010 mm.
- The LED face works in every state.
- Main page default (`?shot&t=12`, 1600×1000):
  - PS2: 990 pixels change, all in the hands' box.
  - Modern: three hand clusters, 767 px, plus scattered single pixels in the jelly. The jelly pixels also differ
    between two v1 loads (232 px), so they are not from this change.
- Sheets: **`web/checks/sealer_fingers_before.jpg`** and **`sealer_fingers_after.jpg`**.
  - 22 check times × both hands, Blender (same camera) next to three.js Modern on flat #808080.
  - PS2 at the hand-to-visor frames, the SEALER visor camera, and story beat 05.
  - Singles are in `web/checks/fingers/`.
- `tools/build_public.mjs` (not mine) still lists `assets/sealer_r8_anim.glb`; whoever owns it should switch it to v2.

## Skies (`web/skies.js`, on the main page since 2026-12-08)

The twelve sky presets made in the sky lab (`SKIES.md` has the presets, their lights, licences, build / frame times;
`sky_lab.html` is still the preview page) are on `index.html`. Space → **sky** (dropdown), **flat colour** (picker)
and **flat colour swatches** (black, `#808080`, `#1d2f86`, `#ff2d95`, `#f3ead2`, `#00ff00`); URL `?sky=<id>`,
`?sky=flat&color=RRGGBB`. The studio's environment is unchanged; skies apply to the space scene only.

- How: a preset becomes `space.dome.material` (the cube capture from her head keeps reflecting it with the jelly in it,
  and the PS2 display-space switch keeps working). Its key light goes to the star, its ambient to `space.ambient` (now
  on space.js's API, `sky_lab.js` uses it too), its optional second light (eclipse) to a fill that only counts when on,
  its PMREM environment to `scene.environment` until the next capture, its equirect to the PS2 chrome sphere map (then
  rebuilt per frame from the capture as before), its PS2 lights to `space.lights` (the jelly fill stays) and its fog
  colour to the space PS2 fog.
- **`nebula-teal` is space.js's own built-in sky, used as created** (dome, lights, environment, fog): `space.restoreSky()`
  goes back to it. The default page is therefore unchanged: a load with no `?sky` is **pixel-identical** to before the
  presets (Modern and PS2, 1600×1000, `?shot&t=12`, 0 differing pixels against a capture taken before the change).
- The ESO sky's credit line (`ESO/S. Brunier, CC BY 4.0`) shows bottom right whenever that sky is on screen, also in
  `?shot` captures; it hides in the studio.
- `?t=<s>` (new) holds every clock at t, so stills repeat exactly.

Checks (`node tools/shoot.mjs skies`, `report_skies.json`): 0 console errors / warnings / failed requests on the main
page (four presets switched live in Modern and PS2, plus `?sky=aurora` and `?sky=flat&color=00ff00&mode=modern`
loads) and on `sky_lab.html` (ringed-planet Modern, eclipse PS2). Build times on the main page (shaders already cached):
ringed-planet 4 ms, eso-milky-way 104 ms (image), ps2-painted 4 ms, flat 2 ms. Regression: elbow drivers
0.9618 / 0.9582, compare 3.27 / 3.81, SEALER 30.0 fps in PS2 and its loops still close. Sheet:
**`web/checks/main_skies.jpg`** (ringed-planet, eso-milky-way, ps2-painted, flat `#ff2d95` × Modern / PS2 at the pair
camera, plus the two URL loads). Every asset file byte-identical (the 13 earlier ones plus `jelly_v3.glb` and
`sealer_r8_anim.glb`).

## ASCII mode (`web/ascii.js`, `?mode=ascii`, added 2026-12-08)

A third Mode next to Modern and PS2. It is a GPU post-pass over the Modern frame. three's `AsciiEffect` was not used:
it reads every frame back to the CPU and rebuilds a DOM text table, which is far too slow at 2.6 M tris and can't feed
`?shot` screenshots or video. The Modern pipeline is untouched: same materials, lights, shadows, skies, LED overlay.

1. The scene renders into a half-float target with a depth texture, linear HDR, before tone mapping.
2. **Edge pass** (full resolution): Sobel of log depth (silhouettes, steps in depth) and of luminance. Luminance counts ¼,
   or the jelly's texture would be all edges. The stronger cue gives the gradient direction.
3. **Cell passes**: one texel per character cell, 6×6 taps each.
   - Pass A: the cell's colour, mixed toward its brightest tap ("highlights"), so LED dots, stars and glints keep
     their glyphs; plus the share of the cell that is geometry rather than sky.
   - Pass B: the cell's average sky colour, plus an edge vote. The majority gradient orientation picks `|` `_` `/` `\`
     (Acerola-style) when at least "edge votes" of the taps are over the threshold.
4. **Present**: tone-maps the cell colour with the page's tone mapping and exposure. Luminance then goes through
   contrast and gamma; pure-sky cells are thinned by "sky glyph density". The result indexes the ramp; edge cells use
   their edge glyph instead. Glyphs come from an atlas made at load from a monospace canvas font (Consolas / Lucida
   Console / Courier New, bold, stretched to square 32 px tiles, sampled at the mip for the cell size). The block
   ramp `░▒▓█` is drawn as 4×4 Bayer dot patterns because fonts leave gaps between block glyphs.

GUI **ASCII** folder:
- cell size 6–16 px
- ramp: classic ` .:-=+*#%@`, blocks ` ░▒▓█`, or a custom text field (dark → light)
- edges on/off, edge threshold, edge votes
- colour: green phosphor, amber, white, scene colour (cell hue, lifted), or two-tone sky (glyphs in the current sky's
  colour: the preset's fog colour)
- background: black, or sky (each cell's own sky colour behind the glyphs, dimmed by "sky background dim")
- contrast, gamma, glyph brightness, highlights (cell max), sky glyph density
- CRT scanlines (ps2.js's alternate-line pattern), vignette

It works in both scenes and with every sky. The jelly glow reads as dense bright cells. SEALER's LED face reads as
glyph strokes at the visor camera: at cell 6 the `> <` shapes are drawn in glyphs; at cell 10 each eye is a few
bright cells.

Checks (`node tools/shoot.mjs ascii`, `report_ascii.json`; 1600×1000, `?mode=ascii&shot&t=12`):
- Console: 0 errors, warnings or failed requests. Load 1.69 s.
- Frame time, GPU-bound (synchronous frames with a 1-px readback, pair camera):
  - Modern 4.76 ms
  - ASCII 4.05 ms at cell 6, 4.06 ms at cell 10, 4.05 ms at cell 16
  - ASCII is slightly cheaper because its scene target has no MSAA, where Modern draws to the 4× MSAA canvas. The
    three extra passes cost well under 1 ms.
  - The live loop holds 100 fps, headless Chrome's cap.
- Sheet: **`web/checks/ascii_sheet.jpg`**.
  - wide, pair, face + lens, SEALER visor, SEALER visor at cell 6, and the studio, each in mono / scene colour on
    the sky / mono + edges
  - plus ringed-planet two-tone, flat `#ff2d95` with blocks, and eso-milky-way amber + scanlines
- Video: **`web/checks/ascii_space.mp4`**: 6 s at 30 fps, 1280×720, h264_nvenc, 180 frames, 4.8 MB. Frame-exact
  through `app.step`: pair camera, then the SEALER visor (`VIDEO_MODE=ASCII VIDEO_FRAMES=180 VIDEO_QUERY='&cell=8'
  node tools/shoot.mjs video`, then ffmpeg).
- Modern and PS2 unchanged:
  - the default load is pixel-identical to the pre-ASCII capture (0 differing pixels, Modern and PS2, `t=12`)
  - elbow 0.9618 / 0.9582, compare 3.27 / 3.81
  - every asset file byte-identical
- Known limit: the bright studio cyclorama fills the whole frame with dense glyphs. ASCII reads best on the dark
  space scene; the studio's look is busy but correct.

## Explainer (`web/explainer.js`, `.css`, `explainer_copy.json`, added 2026-12-08)

An explainer for visitors unfamiliar with three.js, set as text aligned left or justified. A reading column that slides over the scene from the
left (a full-screen sheet below 600 px), on `index.html`, `story.html` and the editor: Palatino-style serif at 17 px,
~65 characters a line, numbered sections, monospace sidenotes in the margin (inline on narrow screens), small-caps
glossary terms, PS2-menu chrome. **Ragged / Justified** toggle in its bar (remembered in localStorage; justified uses
`hyphens: auto`, which needs the browser's English hyphenation dictionary). The section for the page comes first
(main: what you're looking at; story: the scroll story; editor: Theatre). Hover or tab to a dotted term: its control
in the panel flashes, or a ring marks her / SEALER / the jelly in the frame ("behind this column" / "not in shot" when
hidden).

- **Copy:** every word is in `web/explainer_copy.json` (`_howto` at its top: `**bold**`, `*italic*`, `` `code` ``,
  `[[Term]]` glossary links, `^[sidenote]`, blocks `h` / `list` / `steps` / `defs`; `order` per page; glossary
  `points`). Edit, reload.
- **Integration:** one `<link>` + one `<script type="module">` in `index.html` and `story.html` (originals in
  `web/_bak/pre_explainer/`); `tools/build_public.mjs` ships the three files. DOM only, no render changes. The
  button is hidden on capture URLs (`?shot`, `?t=`) unless `?explain` is given.
- **Checks** (`node tools/shoot_explainer.mjs identity shots a11y`, then `python tools/explainer_sheet.py` →
  `web/checks/explainer_sheet.jpg`, `explainer_report.json`): 0 console errors / warnings / failed requests; closed,
  main PS2 `?shot&t=12` and story `?beat=2|5|7&t=12` are pixel-identical to the same pages with the explainer files
  stubbed out (main Modern differs by its own run-to-run noise, ~230 px at 1/255, also between two no-explainer runs);
  Tab stays in the column both ways, Esc closes and returns focus, `?` typed into a field doesn't open it; contrast
  ≥ 11:1 for body text, ≥ 5.3:1 for the smallest blue labels, over the worst backdrop (white). Public build passes and
  the explainer opens there with 0 errors (`BASE=http://127.0.0.1:<port>/ node tools/shoot_explainer.mjs public`
  against a static server on `dist_public`).

## Material: silver3 (`web/silver3.js`, `?mat=silver3`, added 2026-12-08)

The **silver3** preset (from a three.js playground, a
Neural Life material look) on Porcelain Unit and the SEALER. Default stays `original`: nothing changes unless it is
chosen (`?mat=silver3`, or **Material** › material in the UI, live).

**What silver3 is.** These values come from `examples/neural-life.js` with the preset's settings, not from the GUI
labels.

- Its shader is **standard**: a MeshStandardMaterial, roughness 1, metalness 0, white × body 1, no environment and no
  tone mapping (that page renders with NoToneMapping).
- **Colony tint is 0**, so the body is plain white. Top shade 1.5, wall shade 1.5, second colour `#2b59c3`, height
  gradient 1 and gradient base `#141414` only reach the colour through that tint, so at 0 they show nothing.
  - They are ported anyway, mapped onto a character: "top" means facing up, "wall" means facing sideways, "height" is
    the character's own vertical extent.
  - **colour tint** (UI, or `?s3tint=`) brings them back, along with each part's own colour.
- The saved clearcoat 0.39, sheen 0.86, transmission 0.82, thickness, ior, hologram rim 3 and scanlines 0.5 do nothing
  in silver3 itself.
  - Neural Life's `applyMaterial()` returns before them for a standard material.
  - Rim and scanlines are only compiled into its `hologram` shader.
  - So they stay inert here too.
- **The look is its light rig.** A hemisphere `#eaf2ff` / `#384038` ×1.35, a white key ×1.8 from (90, 170, 110) and a
  `#9db8ff` fill ×0.55 from (−110, 70, −80).
  - Silver3's saved camera looks up from (−309, −25, 14). From there the key grazes from behind, and the shapes are
    lit mostly by the hemisphere and the blue fill: that is the blue-lavender shading.
  - Here the key and fill keep those directions relative to the camera, so every view is lit the way her saved view
    is. The hemisphere stays world-up.
  - The scene's own lights and HDRI are mixed in by **scene light** (`?s3scene=0..1`, default 0 = silver3's rig only).
- **Outline: ink** `#1b1d1b`, opacity 1. Neural Life draws 1 px lines on the stacks' top edges. On a character it is an
  **inverted hull**.
  - The hull is the back faces, pushed out 1.2 px (at 1080 lines) in clip space.
  - It is also pushed back 2 cm along the view ray, so packed SEALER parts don't fill with ink. A plain hull did,
    and moving it on z alone shifted it off the silhouette at close range.
  - It is a child of each mesh and shares its geometry, skeleton and morph influences, so it follows the walk, the
    driven correctives, the SEALER clips and node animation.
  - Knobs: `outline` ink / off, opacity, px, depth push (`?s3edge=`, `?s3back=`).
  - A screen-space edge pass was the alternative. It would need a normal/depth pre-pass in all three render paths.
- **Post grade** (separate toggle, `&s3post=1` or **silver3 post grade**). These are her `setup().post()` settings in
  'display' blend space:
  - bloom: threshold 1.89, strength 0.76, radius 0.55
  - grade: +0.89 EV, temperature 0.16, tint 0.48, saturation 1.97, gamma 1.22, gain 1.3
  - lens: vignette 0.28 (softness 0.7), grain 0.159 (size 0.5)
  - It runs on the finished canvas frame in any mode: a copy of the frame, then her final pass.
  - On an 8-bit frame her 1.89 bloom threshold is never reached, so bloom adds ~0. In hers it adds a few per cent
    on the brightest tops, which reach ~1.6 in a half-float target.
  - DOF (lens, f/9.9) is not ported: it is tied to her scene's scale.
  - The grade can also be used with `original`.

**What keeps its own look.**
- **Her painted face.** The face layers are composited over the white body after the silver3 colour, so her eyes,
  brows and mouth stay on top. The seal (`PU_seal`) is silver3 white with the face, keeping its fade.
- **The glasses.** The frame goes silver3; the lens keeps its tinted iridescent glass. While silver3 is on, the lens
  tint is ×0.35 (**glasses tint ×**, `?s3lens=`). Silver3 lights her face at display values about 5× below the
  AgX-mapped original, so at the full tint her eyes went black behind the lens.
- **The SEALER.** The LED face (it still glows) and the smoked visor keep theirs. Every other part goes silver3,
  including the clear resin and silicone, which become white.

**How the modes combine.**
- **Modern, studio:** the silver3 materials are not tone-mapped, as in the playground.
- **Modern, space:** the scene renders linear into a half-float target that AgX maps once.
  - Silver3's opaque pixels carry alpha −1 during that render, and the present pass skips AgX for them. Its
    transparent seal leaves the destination alpha alone.
  - Default pages never write negative alpha, so they are unaffected.
- **PS2:** PS2 replaces lighting by design. Each silver3 mesh gets a PS2 twin, made by `ps2.prepare` from a white
  stand-in material (face layers kept by role). It is lit by the PS2 Gouraud rig, and the ink hull is drawn into the
  640×448 frame (1 px there).
- **ASCII:** the Modern frame as glyphs, as usual.
- Switching material swaps `userData.modernMat` / `ps2Mat`, which the mode switch already picks from. A SEALER mesh
  swap (web ↔ full) is registered and converted when it arrives.

**Hooks in `main.js`.** Backup: `web/_bak/pre_silver3/main.js`.
- the import and `createSilver3( renderer, { ps2, query } )`
- `S.mat`
- `silver3.prepare(...)` after each `ps2.prepare` of her and of the SEALER
- `silver3.set( { mat } )` in `applyAll` before `applyMode`
- the lens tint factor in `updateLens`
- the present shader: skip AgX where alpha < 0
- `silver3.mark()` around the half-float render
- `silver3.post()` at the end of `renderFrame`
- the GUI folder
- `app.silver3`

`story.html` needs no change: it runs `main.js`, so `?mat=silver3` and `&s3post=1` work there too.

**Checks** (headless Chrome, ANGLE D3D11, RTX 4070 SUPER, 1600×1000; `node tools/shoot_silver3.mjs
base|after|sheet|bench`, then `python tools/silver3_sheet.py`):
- **Sheet: `web/checks/silver3_sheet.jpg`.** It has the playground reference crop, three more skies, and studio,
  space Modern, space PS2, face close-up, ASCII, story beats 4 and 6 (flat green, PS2) and beat 4 Modern, each as
  original / silver3 / silver3 + post. Frames: `web/checks/silver3/sheet/`.
- **Console:** 0 errors and 0 warnings in all 28 sheet runs. The same holds for the live toggles: original ↔ silver3
  in Modern, PS2 and ASCII, post on/off, and the SEALER full mesh (4.58M tris) loaded with silver3 on: 62 meshes,
  61 hulls.
- **Default unchanged.** Fresh loads before vs after the hook (`checks/silver3/default_diff.json`):
  - main `?shot&t=12` (PS2), ASCII and `story.html?beat=4` / `beat=6` `&t=12`: **0 pixels differ**.
  - Modern studio and Modern space differ by at most 1/255 on 15 and ~220 pixels.
  - Two captures of the *same* code (`checks/silver3/after` vs `after_repeat`) differ just as much (12 and 229
    pixels, max 1), in the same places (SEALER visor; jelly), so this is run-to-run noise.
- **Regression:** elbow drivers **0.9618 / 0.9582**; compare her ΔE2000 median **3.27 hero / 3.81 portrait**
  (`compare.json` identical). Every asset file is byte-identical (`checks/silver3/assets_sha_{before,after}.txt`).
- **GPU ms per frame** (`app.bench`, mean of 2 × 200 frames on one page, warmed up):

| View | original | silver3 | silver3 + post |
|---|---|---|---|
| studio, Modern | 2.55 | 2.68 | 2.80 |
| space, Modern | 3.54 | 4.00 | 3.99 |
| space, PS2 | 2.44 | 3.25 | 3.36 |
| space, ASCII | 3.52 | 3.77 | 3.92 |

- The ink hull draws every silver3 mesh a second time: about 0.84M more triangles, mostly the SEALER web mesh's
  777k. The post grade adds about 0.1–0.15 ms.

## Notes

- The scene layout is mine: she turns 22° toward the SEALER, which turns 23° toward her. The "candid (dressing room)"
  camera is a low 40 mm three-quarter over her shoulder, not a reconstruction of a specific candid camera.
- `web/serve.mjs` binds 127.0.0.1 only.
