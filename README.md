# Porcelain Unit × SEALER R8: a scroll story in three.js

An interactive three.js piece with two characters, **Porcelain Unit** and **SEALER R8**, floating in zero-g beside a
giant jelly. The headline is a ten-beat scroll story in which big type lives inside the 3D scene and the camera cuts
and whips between very different angles; the same engine also runs a free-look scene with a PS2-era renderer,
Modern (PBR) and ASCII modes, a dozen skies, and an editor for the story. No CDN requests at runtime: three.js, fonts
and everything else are vendored and served from the same origin.

**Live:** https://porcelain-unit-story.vercel.app (the site opens straight on the scroll story)

![The ten beats of the story](docs/images/story_beats.jpg)

| | |
|---|---|
| ![Mobile layout](docs/images/story_mobile.jpg) | ![Film contact sheet](docs/images/film_contact_sheet.jpg) |

## Run it locally

Node 20 or newer. Nothing to install: the page imports `web/vendor/` through an import map.

```bash
node web/serve.mjs          # or: npm run dev   (PORT=xxxx to change the port, default 5178)
```

- http://localhost:5178/story.html: the scroll story
- http://localhost:5178/story.html?edit: the Theatre.js editor over the live story (localhost only)
- http://localhost:5178/: the free-look scene (PS2 / Modern / ASCII, skies, characters)
- http://localhost:5178/sky_lab.html: the sky presets

URL parameters are listed in [`web/STORY.md`](web/STORY.md) (`?beat=5`, `?p=0.5`, `?t=12`, `?mode=modern`, `?sky=…`, …).
Needs a browser with WebGL 2. Full detail on how everything was built is in [`NOTES.md`](NOTES.md),
[`web/STORY.md`](web/STORY.md), [`web/JELLY_HIFI.md`](web/JELLY_HIFI.md) and [`web/SKIES.md`](web/SKIES.md).

The editor writes `web/story_scene.json`, `story_copy.json` and `story_theatre.json` through a save endpoint in
`serve.mjs` that answers only loopback requests with no Origin or a localhost Origin, and that exists only in this
dev server.

## The public build

`node web/tools/build_public.mjs` (or `npm run build`) writes plain static files to `dist_public/`:

- only what the story loads: its modules and data, three.js + lil-gui, Theatre.js **core**, the default-load assets, the
  lite jelly and the sky images;
- **no editor**: `story_editor.js`, Theatre Studio, `TransformControls`, `serve.mjs` and the tools are left out, and the
  build fails if any output file contains studio / editor code, if the localhost-only guard around `?edit` has
  gone from `story.js`, or if a listed file is missing or spelled with the wrong case;
- `BUILD_OUT=<dir>` writes somewhere else.

### Deploying on Vercel

Import the GitHub repo in Vercel with no framework preset; `vercel.json` does the rest: build command
`node web/tools/build_public.mjs`, output directory `dist_public`, `/` rewritten to `/story.html`.
The jelly's data files (`*.bin.gz`) are decompressed in JavaScript, so they are served as `application/octet-stream`
with no `Content-Encoding`. Assets and vendor files are cached for a year (rename a file when you change it); html, js,
css and json revalidate.

## What is in the repository

| Path | What |
|---|---|
| `web/` | the site: `story.html` (the scroll story), `index.html` (free-look scene), engine modules, data (`story_*.json`), `assets/`, `vendor/`, `serve.mjs`, `tools/` |
| `web/assets/` | Porcelain Unit and SEALER R8 as GLBs, her face layers, the lite jelly (`jelly_hifi/lite`), skies, HDRI |
| `web/tools/` | the public build, vendoring scripts, headless-Chrome check scripts (`shoot*.mjs`, puppeteer-core) |
| `scripts/` | the Blender / Python pipeline that made the assets (export, bake, compress), read-only on the sources |
| `NOTES.md`, `web/*.md` | the working notes: how it was built, measured, and the decisions |
| `SOURCES.json`, `web/assets/sky/SOURCES.json` | provenance of the assets |
| `docs/images/` | screenshots and contact sheets |

**Not in the repository** (too large or only needed to rebuild): the Blender sources, the bakes, the full-size jelly
tier (145 MB) and the old jelly GLB, the 22 MB full-detail SEALER mesh, check renders and films. The notes mention
them. `?jelly=full`, `?jelly=old` and the "full" SEALER mesh option fall back to what is shipped (the lite jelly, the
web SEALER mesh), and the jelly lab page (`jelly_lab.html`) is left out for the same reason.

## Credits

- [three.js](https://threejs.org) (MIT), [lil-gui](https://lil-gui.georgealways.com) (MIT),
  [Theatre.js](https://www.theatrejs.com) (core: Apache-2.0; Studio, local editor only: AGPL-3.0),
  [meshoptimizer](https://github.com/zeux/meshoptimizer) decoder (MIT).
- Fonts (SIL OFL 1.1): Anton, IBM Plex Mono, Noto Sans Math, and the comparison faces JetBrains Mono, Space Mono,
  DM Mono, Fragment Mono, Departure Mono, Share Tech Mono, VT323, Oswald, Bebas Neue, League Gothic.
- HDRIs by [Poly Haven](https://polyhaven.com) (CC0): *Studio Small 08* by Sergej Majboroda, *Satara Night (No Lamps)*
  by Greg Zaal.
- Milky Way panorama: **ESO/S. Brunier**, [eso.org/public/images/eso0932a](https://www.eso.org/public/images/eso0932a/)
  (CC BY 4.0), shown on screen whenever that sky is used.

## Licence

- **Code** (JavaScript, HTML, CSS, Python, build scripts): MIT, © 2026 Ruby Payton, see [`LICENSE`](LICENSE).
- **Theatre Studio** (`web/vendor/theatre/studio.js`, the local story editor): AGPL-3.0, see
  `web/vendor/theatre/LICENSE-studio.txt`. It is kept in the repository for local editing only and is **not part of the
  public build** or the hosted site.
- **Characters, models, textures, face art, the jelly, story copy, renders and screenshots:** © 2026 Ruby Payton, all
  rights reserved. Third-party assets keep their own licences. See [`ASSETS_LICENSE.md`](ASSETS_LICENSE.md).
