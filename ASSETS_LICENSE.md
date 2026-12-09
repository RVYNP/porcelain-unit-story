# Assets, content and third-party licences

The code in this repository is MIT (see `LICENSE`). Everything below is separate.

## Original content: © Ruby Payton, all rights reserved

The characters **Porcelain Unit** and **SEALER R8**, their models, rigs, animation, textures and face art, the
jelly (its geometry, animation data and baked textures), the story (its camera work, type layouts, copy in
`web/story_copy.json` and `web/explainer_copy.json`, Theatre sheet in `web/story_theatre.json`), the renders and
screenshots in `docs/images/`, and the look of the site are © 2026 Ruby Payton. All rights reserved. You may read
them, run the site locally and share links to the hosted site. You may not copy, redistribute, modify or use them in
other work without written permission.

Files covered: `web/assets/porcelain_unit_v18.glb`, `web/assets/sealer_r8.glb`, `web/assets/sealer_r8_anim_v2.glb`,
`web/assets/face/`, `web/assets/pu_rig.json`, `web/assets/lookdev_*`, `web/assets/jelly_hifi/`, `docs/images/`,
`web/story_*.json`, `web/explainer_copy.json`.

How some of these were made (it matters for the flags below):

- **Porcelain Unit** started from an AI multiview mesh and rigged biped generated with **Tripo** (Smart Mesh),
  from concept art made with an image model (Nano Banana Pro), then modelled, rigged, shaded and baked further in
  Blender. Her painted face layers are AI-generated image edits of her own concept art (Nano Banana Pro via fal).
- **The body texture** is baked in Blender (Cycles) from procedural networks plus a few library shader assets
  (see "Unconfirmed" below); only the baked result is shipped, never the library files.
- **The jelly** is baked from a Blender scene; its iridescent film is re-implemented in GLSL in `web/jelly_hifi.js`.

## Third-party assets shipped in this repository

| File(s) | What | Licence | Credit |
|---|---|---|---|
| `web/assets/studio_small_08_2k.hdr` | HDRI "Studio Small 08" (2K) | CC0 1.0 | Sergej Majboroda, Poly Haven, https://polyhaven.com/a/studio_small_08 |
| `web/assets/sky/satara_night_sky_2k.hdr` | crop of HDRI "Satara Night (No Lamps)" | CC0 1.0 | Greg Zaal, Poly Haven, https://polyhaven.com/a/satara_night_no_lamps |
| `web/assets/sky/eso0932a_milky_way_4k.jpg` | Milky Way panorama, downscaled | CC BY 4.0 | **ESO/S. Brunier**, https://www.eso.org/public/images/eso0932a/ (the site shows this credit on screen whenever the sky is used) |
| `web/vendor/three/` | three.js 0.187.0 (+ addons) | MIT | mrdoob and three.js authors (`web/vendor/three/LICENSE`) |
| `web/vendor/three/addons/libs/meshopt_decoder.module.js` | meshoptimizer decoder | MIT | Arseny Kapoulkine (header of the file) |
| `web/vendor/lil-gui/` | lil-gui 0.21.0 | MIT | George Michael Brower (`LICENSE.md`) |
| `web/vendor/theatre/core.js`, `theatre-shared-*.js` | @theatre/core, @theatre/dataverse 0.7.2 | Apache-2.0 | Theatre.js (`LICENSE-core.txt`) |
| `web/vendor/theatre/studio.js` | @theatre/studio 0.7.2, built for the local story editor | **AGPL-3.0** | Theatre.js (`LICENSE-studio.txt`) |
| `web/vendor/fonts/*/` | Anton, IBM Plex Mono, Noto Sans Math (subset), JetBrains Mono, Space Mono, DM Mono, Fragment Mono, Departure Mono, Share Tech Mono, VT323, Oswald, Bebas Neue, League Gothic (woff2 latin subsets from Fontsource) | SIL Open Font License 1.1 | each face's authors, see `web/vendor/fonts/<face>/LICENSE` |

Notes:

- `web/vendor/theatre/studio.js` (Theatre Studio) is licensed under the **GNU AGPL-3.0** (full text next to it in
  `web/vendor/theatre/LICENSE-studio.txt`), unlike Theatre's Apache-2.0 core. It is only the *local editor*
  (`story.html?edit`, localhost only); it is **not** part of the public build (`web/tools/build_public.mjs` leaves it
  out and fails the build if any editor code is present), so the hosted site does not ship or serve it. It is kept in
  the repository as a vendored build (the only change is that its update check is switched off, see
  `web/tools/vendor_theatre.mjs`), under its own licence. If you redistribute or host the editor, AGPL-3.0 applies
  to that file.
- The ESO image requires the credit "ESO/S. Brunier" and a link to the CC BY 4.0 licence whenever it is displayed.
