# Scroll story (`story.html`)

The scroll story is the public face of the project: a flat colour look, a strong contrast in camera angles, and type
living in the background that can be animated and warped.

Open **http://localhost:5178/story.html** (`npm run dev` in `web/`). Scroll. Ten beats, each a
strongly different camera, with big type living in the 3D scene in front of and behind the jelly. The default look is
the main page's PS2 mode with the flat chroma-green sky, set as on the main page.

**Editor:** **http://localhost:5178/story.html?edit** opens Theatre.js Studio over the live story (see "Editor" below).

## URL parameters

| Param | What |
|---|---|
| `?p=0..1` | jump to a progress (held until you scroll) — screenshots. `?beat=1..10` jumps to the middle of a beat |
| `?t=<s>` | freezes every clock (characters' float, jelly loop, SEALER clip, LED, PS2 field, the type's own motion) at t s |
| `?mode=modern` / `?mode=ascii` | Modern (PBR) or ASCII instead of PS2 (main.js reads it) |
| `?sky=<id>` (`&color=RRGGBB`) | another sky (default here: `flat` `#00ff00`). `?sky=eso-milky-way` shows the ESO CC BY 4.0 credit bottom right, as on the main page |
| `?jelly=lite\|full\|old` | jelly tier (default lite) |
| `?mat=original\|silver3` / `?s3post=0\|1` | the characters' material and silver3's post grade. The story's default is **silver3 + its post grade** (`story_scene.json` → `look.mat` / `look.s3post`, the chosen look); `?mat=original&s3post=0` gives the rounds 1–5 look. The main page (`index.html`) stays `original` unless its own URL asks |
| `?s3exposure=<EV>` / `?s3gain=` / `?s3bloom=` / `?s3grain=` | the story's values for silver3's post grade (default 0 EV, gain 1.0, bloom 0.76 from `look.s3exposure` / `s3gain` / `s3bloom`, grain the preset's 0.159 unless `look.s3grain` says; the playground preset's +0.89 EV / 1.3 blew the white bodies and the jelly out) |
| `?frame=full` | fill the window instead of the 4:3 PS2 picture (448 lines at the window's aspect) |
| `?mobile=1\|0` | force the phone layout on / off (auto below 600 px) |
| `?motion=reduced\|full` | force reduced motion on / off (default: the OS setting) |
| `?edit` | the Theatre editor (localhost only; never loads on a public host, and the public build has no editor files) |
| `?line.<key>=<text>` | preview a copy line without editing story_copy.json, e.g. `?beat=4&line.emoticon=%3E.%3C` (URL-encode `> < ^`) |
| `?mono=<id>` / `?display=<id>` | another face from `story_scene.json` → `fonts.options` (default `ibm-plex-mono` / `anton`), e.g. `?mono=jetbrains-mono`, `?display=impact`; `fonts.html` shows them all |
| `?s05=a\|b` | beat 5's wall: `a` (default) mixed big / small rows, `b` round 3's uniform rows (`story_scene.json` → `variants`) |
| `?film=1` / `?hud=0` | the story as a film (`tools/shoot_story_film.mjs`): no scroll hint, progress rule or scrollbar; `?hud=0` hides the whole HUD (title, counter, caption, end card) |

## How it is built

`story.html` loads `story.js`, which imports `main.js` (the whole existing scene runs underneath, unchanged), waits for
it, applies the look, then drives the camera, the characters' face states, SEALER's LED face and the type every frame
through one hook. The canvas is fixed behind a tall empty scroll track and takes no pointer input (no orbit, no wheel
capture), so the page scrolls natively (wheel, touch, keys, scrollbar).

**Data-driven.** Nothing about the story is in code any more: `story_scene.json` holds the look, the beats (camera rig
and its keys, the transition in, her face, SEALER's LED) and the text layers; `story_copy.json` every string;
`story_theatre.json` the Theatre sheet (keyframed overrides, neutral by default). `story_core.js` interprets the scene
file; `story_theatre.js` maps the sheet. Proof that the move to data changed nothing: fresh loads of
`story.html?beat=1..10&t=12` plus the settled end card (`p=0.985`), 1600×1000, before vs after (`tools/story_beat_stops.mjs`
+ `tools/story_diff.py`): **0 pixels differ** in 6 of 7 after-runs; one run had 14 pixels (max 7/255) differ in the macro
beat and its repeat was 0, so it is run-to-run noise there, not the data. Two before-runs matched each other (0 px).

**One timeline, seek-safe.** Scroll position → progress `p` (0..1, eased toward the scroll position on the wall clock,
so it also settles under `?t=`) → a position `s` in beats (beat weights: a beat of weight 2 takes twice the scroll) →
beat `i`, local `u`. The same `s` is the Theatre sequence position, so scrolling and scrubbing Theatre's timeline are
the same thing. Everything the story drives — camera, lens, roll, LED face, her expression, every type uniform, the
decode / scramble states, visibility — is a pure function of `s` (plus the type's own idle clock, which `?t=` freezes).
Checked: the same scroll position reached from above and from below renders byte-identical frames (`seek` check below).
The characters' float and the jelly loop keep their own clocks, as asked. The scroll → position mapper and the easing
are written for this page (no GSAP).

### The beats (`beats` in story_scene.json; captions in story_copy.json)

| # | Shot | Lens | Camera | Into the next | Her face · SEALER LED | Type |
|---|---|---|---|---|---|---|
| 1 | Extreme wide | 24 mm | 45 m out, slightly low, slow push; the bell held mid-frame left / right at any window shape | eased glide | open · happy arc + blink | PORCELAIN UNIT wall behind the jelly (tracking opens, sine wave, fisheye where the bell sits); a ring round the bell; one centred name line over the pair, `PORCELAIN UNIT ♥ SEALER R8` (kept inside the frame's width on narrow screens) |
| 2 | Worm's-eye | 18 mm | 70 m below, up through the tentacles, roll 10→18°; the bell held mid-frame both ways, the lens widened on narrow screens so the whole bell fits | hard cut | open, O · happy arc | DON'T TOUCH THE JELLY on a ceiling above the bell (the bell crosses it); a ribbon down a tentacle |
| 3 | God view | 28 mm | 100 m straight above, rolls 25° as it sinks; the pair mid-frame left / right | hard cut | half · dot + scan | SHE FLOATS lying under them, decoding, twisting about its baseline; the centred name line (they are dots) |
| 4 | Telephoto profile | 200 mm | 6 m off, on the line to the jelly's arms turned 15° to her profile; slow push | whip (expo) | half, glasses opaque (tint 1, no glint) · happy arc | SHE FLOATS tiled edge to edge in 17 interleaved black / white rows (condensed, tight tracking, row seams clear, odd rows scroll the other way); a big white `:3` with a thin black outline in front of the rows, beside / behind her |
| 5 | Dutch on the visor | 35 mm | 0.9 m in front of the LED, roll 24→18° | eased glide | open · heart, then from mid-beat the marquee `HELLO <3` | `SEALER R8 :3` tiled edge to edge behind its head, black / white row by row: two big rows, a band of six small rows (a third the size, tracking a little more open), one big row, a band of five, and so on (`visorMix`, `variants.s05` `a`); `?s05=b` = round 3's uniform interleaved rows |
| 6 | Over SEALER's shoulder | 50→62 mm | behind its helmet, onto her | hard cut | wink L, A · heart + blink | ARE YOU STILL THERE behind her, decoding from scramble; clean words from 0.42 of the beat on |
| 7 | Macro on her glasses | 85 mm | 0.36→0.26 m from the lens; she turns so the jelly sits in her lens (main.js's lens preset) | hard cut | open, O · happy arc | SIGNAL LOST scrambling beside her head; a ♥ behind the camera that shows only in the lens reflection |
| 8 | Whip round the rim | 20 mm | 26 m from the bell axis, aimed at the bell's centre, 200° in one expo whip; the bell held mid-frame left / right | eased glide | closed, A · X X glitch | the ring (marquee) and the tentacle ribbon |
| 9 | Pull-out | 23→26 mm | from the pair straight back to 220 m on a log distance; from a quarter of the way the camera eases onto the bell (mid-frame left / right) | eased glide | closed · dot + scan | seven rows on a cylinder round the pair and the jelly; the camera backs out through them; the wall again |
| 10 | End card | 28 mm | extreme wide; the camera turns onto the bell and settles with the jelly centred (held mid-frame at any window shape); black sky, all type green | — | open · marquee `SEALER R8 <3` | the wall fades out; a centred PORCELAIN UNIT (`endTitle`) decodes in above the bell, in front of it, tracking closing; `bye now` decoding under the bell on the same axis; DOM end card |

**Reduced motion** (`prefers-reduced-motion: reduce` or `?motion=reduced`): every hand-over is a hard cut (no glides,
no whip), the rim orbit becomes two still views cut mid-beat, the PS2 interlace is still scanlines (no field flicker),
the type's idle motion stops (it only moves with scroll), the SCROLL hint does not blink.

### In-scene type (`story_type.js`)

- **Glyph atlas, built at load (~115 ms, 2048×1024).** The two faces are drawn into a canvas, then each glyph
  becomes a signed distance field (Felzenszwalb–Huttenlocher exact distance transform with the anti-aliased edge read
  as a fractional distance — the same approach as Mapbox's TinySDF; written here, nothing vendored). The faces are
  self-hosted (`story_fonts.js` loads them before the atlas is drawn, so every machine draws the same glyphs):
  **display** = Anton, **mono** = IBM Plex Mono Bold (HUD captions Medium); the characters they lack (Δ → ≤ ▼ ● ♥) come
  from a small Noto Sans Math subset, not from the visitor's system. `story_scene.json` → `fonts` names them; the other
  options are a URL away (`?mono=jetbrains-mono`, `?display=impact`, … — see `fonts.html`). Rounds 1–4 used system
  fonts (Impact, Lucida Console), which macOS / iOS replaced with Courier New: that is what showed up on a MacBook.
- **A line** is one instanced mesh (one draw call): each glyph a 6×4-subdivided quad. The vertex shader does, in
  order: tracking (extra space per character, from scroll), marquee loop (whole glyphs wrap on a closed loop, edges
  fade on planes), per-glyph jitter, a sine wave in-plane and one out of plane, a twist about the line's axis, a
  fisheye bulge (pushed out from a point and toward the viewer; the wall's bulge follows where the camera sees the
  bell), then the shape: **plane**, **cylinder** (the ring, the pull-out rows) or **ribbon** along a curve (24 frames,
  parallel transport; the tentacle ribbon, re-curved each frame so it sways).
- **Fragment:** fill and / or outline from the distance field with a hard edge (no AA, like the rest of the PS2 frame),
  fades as a 4×4 Bayer screen-door, so the type is opaque: it writes depth, the jelly's transparent layers blend over
  the lines behind it, and the lines in front cover the jelly. Being scene geometry it gets the whole PS2 post (low
  internal resolution, glow, RGB565 dither, interlace), and it shows in the twice-a-second jelly cube capture, so it is
  in her lens and the chrome too.
- **Scramble / decode:** characters swap glyphs in place (only the instance attributes change); decode keeps the first
  share of the line true and scrambles the rest.

## Editing the copy

All on-screen text is in **`story_copy.json`**: the in-scene lines (`lines`), the LED marquee strings (`led`), the ten
beat labels and captions (`beats`), the title, the scroll hint, the loading text and the end card. Edit and reload; no
code changes. Notes:
- Keep in-scene lines short; they are drawn huge (the wall is ~30 m per letter height). Any characters work; new
  characters are added to the atlas automatically.
- A `lines` entry can be a **list** of lines: `sealerTexture` (beat 5's small rows) is one. The rows that use it take
  the lines in turn, each row starting at a different one (and a word or two in), so add or rewrite lines freely; with
  more lines there is less repetition across the rows.
- `led` strings scroll on SEALER's 20×6 LED face, whose font only has `S E A L R H I O K 8 < 3 -` and space (sealer.js);
  other characters show as blanks.
- The lens in each caption (`[04] 200MM · …`) comes from the camera, not the copy.
- Screen readers get the title, every beat's label and caption and the in-scene lines of that beat as plain text (a
  visually hidden `<main>`); the visual overlay and the canvas are `aria-hidden`.

## The look (applied on load, from a main-page screenshot)

PS2 mode; sky flat `#00ff00`; fog off; glow 0.35 / threshold 0.86; interlace field flicker 0.1; vignette 0; chrome 1;
key light 0.65; ambient 0.45; stencil shadows; 30 fps cap; glasses tint 0.53 smoke brown; SEALER clip float idle at
speed 2.2; LED face happy arc + blink, marquee text "SEALER R8 <3", LED emission 60, pulse 0.15; exposure −1.05; tone
mapping AgX Medium High; HDRI strength 1; lighting studio. Mobile and `?frame=full` change only the PS2 frame to
"448 lines, fill window".

**The HUD** (title, beat counter, caption, progress rule, end card, scroll hint) is plain white type straight on the
frame, no plates: the condensed display face (Anton) for the title, counter and beat label, the mono (IBM Plex Mono Medium) for captions; a 1 px dark
edge (it has to read on the white rows of beats 4 and 5); every other PS2 line slightly darker inside the glyphs and
colours snapped (no anti-aliased in-between tones), so it sits in the dithered frame. Sizes (with pixel minimums),
tracking (looser than the in-scene type: the HUD is small) and colours are in `story_scene.json` → `hud`. The bars
round the 4:3 frame stay black.

## Scene file (`story_scene.json`)

- **`look`**: applied on load — `sky` `{ id, color }`, `ps2` knobs, `sealerClip` / `sealerSpeed`, `tint`, `lensColour`,
  `exposure`, `toneMapping`, `envIntensity`, `lighting`, `sealerFace` (`expression`, `anim`, `copy` = an `led` line, `strength`, `pulse`).
- **`beats`** in order: `id`, `weight` (scroll length), `in` (`{ type: cut | glide | whip, duration, ease }`: how the
  previous beat hands over, over the last `duration` of it), `camera`, `her` (`eyes`, `mouth`, optional `tint`,
  optional `lensGlint`: how much sky the PS2 lens shows, main page 0.3; `0` with `tint: 1` = opaque glasses),
  `sealer` (`led`, `ledLate` from mid-beat, optional `clip` / `speed` / `emission` / `pulse`), optional `lensPose`
  (she turns so the jelly is in her lens), optional `look` overrides (`mode`, `sky`, `skyColor`, `glow`, `interlace`,
  `exposure`, … and `typeColor`: every text layer in that colour — applied while the beat is on, then back to the
  base look).
  - **Camera rigs:** `keys` (`anchor` world / head / led / glasses / bell, `start` and optional `end` `{ pos, target,
    lens, roll }`, per-channel `ease`, optional `up`) and five character-relative presets with their numbers as fields:
    `tele` (200 mm on the line to the jelly's arms), `visor`, `shoulder`, `macro`, `orbit` (round the bell; the whip),
    `pull` (log-distance pull-out). `captionLens` overrides the lens shown in the caption.
  - **Window shape (any rig):** `centre` `{ at: anchor (e.g. "bell"), axes: "x" | "xy", ramp: [u0, u1] }` turns the
    camera each frame until that point is mid-frame (left / right, or both; `ramp` eases it in over part of the beat),
    whatever the window's shape; `fitRadius` `{ radius (m), margin }` widens the lens until a sphere that size round
    the centred point fits the frame (beat 2: the whole bell); `portraitFit` (0–1, default 0.75): how much of the 4:3
    width a portrait window keeps (1 = all of it, for the beats whose type spans the frame).
  - **Glides** (`in: { type: "glide", duration, ease }`): over the last `duration` of the outgoing beat the camera
    eases from that beat's pose to the next beat's pose *at that moment of the next beat's own time* (rigs extrapolate
    before u = 0), blending position, target, lens, roll, up, the centring weights (left / right and up / down
    separately, and the point), `fitRadius` and `portraitFit` together. So nothing switches at the boundary and the
    camera arrives moving at the next beat's speed (C1: no stop-and-restart). Cuts and the whip are unchanged.
- **`typeDefaults`**: `track` `{ display, mono }` (em) added to every layer of that font, so the type sets tight by
  default, and `wordGap` `{ display, mono }` (× the space width) for those layers, since tight tracking eats word
  spaces (ring / ribbon marquees are left out: tracking would open a seam in their loop; `trackDefault: false` opts a
  layer out; a layer's own `wordGap` wins).
- **`fonts`**: `display` and `mono` (the option ids in use), `symbols` (the fallback subset), `options.display` /
  `options.mono`: `{ name, files: { weight: url }, scene (the weight the in-scene type uses), hud (the HUD captions'
  weight) }` for a self-hosted face, or `{ name, system: "<CSS stack>" }` for a machine's own fonts (compare only).
  The editor's **Fonts** folder sets `display` / `mono` (Save keeps them; the atlas is drawn at load, so reload).
- **`variants`**: alternatives kept side by side; `{ use, options: { id: note } }` per name; a layer with
  `"variant": [ name, option ]` is built only while that option is in use (`?<name>=<option>` overrides). Now one:
  `s05` (beat 5's wall, `a` mixed rows `visorMix` / `b` round 3's `visor` + `visorRow`).
- **`hud`**: the DOM overlay's `size` (fractions of the frame's shorter side), `minPx` (the smallest each may
  get, CSS px), `labelTracking` / `captionTracking` (em), `scanlines` (0–1, inside the type), `schemes` (`type`, `alt`
  colours; now one, `white`), `scheme` (default) and `beats` (a scheme per beat id; none now). Its faces are `fonts`'.
- **`layers`**: `id`, `type` (wall / ring / ribbon / floor / rows / floating / scramble / tag / paragraph — a label), `beat` (the
  owner: `windows` and keyframes count beats from its start, so a layer moves with its beat), `copy` (a `lines` key, or
  a list of keys / literal strings joined, e.g. `[ "sealer", " ", "emoticon", " " ]`), `explainer` (paragraph words
  from explainer_copy.json: `"looking.0"` = section *looking*, body paragraph 0; `"glossary.Dither"`; or a list),
  `paragraph` (`{ width, leading, justify, tracking }` in em: a wrapped body-text block, centred on its place, justified
  or ragged), `wordGap` (× the space width), `reflect` (kept in the environment capture: shows in her lens),
  `font` display / mono, `size` (m per em), `shape` plane / cylinder / ribbon (`radius` for a cylinder), `repeat`, `color`, `fill`, `stroke`
  (outline width in SDF units: the beat-4 `:3` outline is `teleHeartBack`'s `stroke`), `align`, `rows` (> 1: the line tiled in rows centred on its place) with `rowGap` (em, baseline to
  baseline), `stagger` (em, each row shifted sideways so words do not stack) and `alternate` (odd rows scroll the other
  way); `rowPattern` (rows of mixed sizes, repeated over the rows: a scale, `[scale, extra tracking em]`, or
  `{ scale, track, copy }` where `copy` is a `lines` key holding a list of lines that those rows cycle through, each
  row starting at a different line), `rowColors` (`[even rows, odd rows]`), `width` (em: a **block** — every row cut on
  a word, or on whole repeats of the copy, and justified to exactly that width, so the block is a clean rectangle; it
  does not wrap), `edgeFade` (the dithered fade at a marquee row's ends), `rowSep` (between cycled lines, default
  ` · `); `depth` (a note: behind / in front of the jelly …), `desktopOnly`, `windows`
  `[[from, to, fadeIn, fadeOut]]`, `loop` line / ring / ribbon (marquee; a `line` loop follows the tracking, so tight
  tracking leaves no gap at the wrap), `place` (`world` position + `look` + `up` or
  `rotationY`, optional `parent: "jelly"`; `anchor` on a character / the bell / `pair` (midway between her head and the
  LED) with an `axis` tele / ledNormal / fromLed /
  lensView / up / towards (`towards: [x, y, z]`, e.g. a beat's camera), `along`, `side`, `offset`, `look` (a distance
  along the axis, an anchor name or a world point); `billboard` name tags, `keepIn` = margin: the whole line stays
  inside the frame's width, shrinking if it must; `ribbon` down a tentacle), `params` (`track`, `twist`,
  `jitter`, `size`, `scroll` = marquee, `wave` / `waveZ` `[amp, freq, speed, phase]`), `scramble` (`amount` — a value,
  so it can be keyframed —, `rate`, `decode`), `bulge` (`follow: "bell"`, `radius`, `amp`).
  - **A value** is a number, scroll keyframes `{ "keys": [[beat, value, ease], …] }` (eases: linear, smooth, cubic,
    expo, step, sineIn, sineOut), or `{ base, time, scroll, sin: { amp, time, scroll, phase }, pulse: { amp, time } }`
    = base + time·t + scroll·beat (+ a sine, × a pulse).

## Editor (`story.html?edit`, Theatre.js)

**Theatre.js 0.7.2** (`@theatre/core` Apache-2.0 + `@theatre/studio` **AGPL-3.0**, theatre-js/theatre; the project is in
maintenance-only mode). Vendored as browser ES modules by `tools/vendor_theatre.mjs` (esbuild 0.24.0 turns the
CommonJS packages into ESM: `vendor/theatre/core.js` 85 KB, `studio.js` 750 KB with React inside, one shared
`@theatre/dataverse` chunk; licences + `VERSION.txt` next to them). Studio's update check (a request to
updates.theatrejs.com) is switched off in the built file. Studio is only imported under `?edit` on localhost.

One Theatre **sheet** ("PorcelainStory" / "Story"); its sequence is the story: 1 unit = 1 beat of weight 1, 10 units
long, a **marker per beat** (label = beat id). The playhead is the scroll position. Objects:

| Object | Props | Default (= the scene file decides) |
|---|---|---|
| Camera | `rig` scene / keys, `anchor` world / head / led / glasses / bell, `position`, `target` (relative to the anchor), `lens` mm, `roll` ° | `rig` = scene at 0 |
| Her | `override`, `eyes`, `mouth`, `tint` | override off |
| SEALER | `override`, `clip`, `speed`, `expression`, `anim`, `marquee`, `emission`, `pulse` | override off |
| Look | `override`, `mode`, `sky`, `flatColour`, `glow`, `glowThreshold`, `interlace`, `interlaceAmount`, `vignette`, `exposure` | override off |
| Layer / *id* (one per text layer) | `transform` (position / rotation ° / scale offset), `opacity`, `colour` (alpha 0 = the scene's), `outline`, `wave` (amp / freq / speed / ampZ), `bulge` + `bulgeRadius`, `twist`, `tracking`, `scramble`, `marquee` (m/s) | all neutral: added to the scene's values |

Cuts are hold keyframes (`rig`, the overrides and every text prop hold); glides and whips are eased number keyframes
(Theatre's curve / graph editor). The Camera, Her, SEALER and Look props come already sequenced (empty tracks), so
Theatre's keyframe buttons and the panel's "set camera key" write keyframes at the playhead; a layer prop is static
until you right-click it → Sequence.

**The panel** (top centre, PS2-styled lil-gui) does what Theatre does not:
- **Beats:** go to a beat, label + caption (story_copy.json), scroll length (weight), add a beat after this one
  (a copy of it), remove this beat. Text layers keep their place in the story: windows and keyframes are remapped
  (a layer spanning other beats survives, re-owned by the neighbouring beat if it was the removed beat's; one that
  shows at most half a beat outside the removed beat goes with it, after a confirm that lists it). Beat edits save
  and reload; Theatre keyframes after the edited beat move with it (a key at the removed beat's start stays).
- **Camera:** *fly* (drag to orbit, wheel to dolly, WASD / QE to move), the shot camera drawn as a frustum,
  *set camera key at playhead* (rig = keys + the fly view relative to the chosen anchor, lens from the view's field of
  view, the roll slider), *scene camera from playhead* (rig = scene).
- **Text layers:** pick a layer (also follows Theatre's selection), add a layer 8 m in front of the view with a new line
  (written to story_copy.json, all caps) or an existing copy line, duplicate, remove; a move / rotate / scale gizmo on
  the selected layer in fly mode (it writes the Layer's `transform` in Theatre, one undo step per drag).
- **File:** SAVE (Ctrl+S), export JSON (`story_bundle.json` = scene + copy + theatre), import JSON (loads a bundle into
  the editor; Save writes it), open the story at the playhead.
Undo / redo: Theatre's (Ctrl+Z / Ctrl+Shift+Z) for everything on the sheet; scene / copy edits are undone by the
backups below.

**Save** goes to the dev server: `POST /__story/save` (in `serve.mjs`) writes `story_scene.json`, `story_copy.json`,
`story_theatre.json` and first copies the old ones to `_bak/story_saves/<timestamp>/`. It only answers loopback
requests with no Origin or a localhost Origin (the server binds 127.0.0.1); `STORY_SAVE=0` switches it off. There is
no vite here: `serve.mjs` is the dev server, so the endpoint lives there.

**Public build** (`node tools/build_public.mjs` → `../dist_public/`, 79 files, 65.6 MB): the story's modules and data,
three + lil-gui, Theatre **core** only, and the assets of the default load (+ sky images). It leaves out
`story_editor.js`, `vendor/theatre/studio.js`, TransformControls, `serve.mjs`, tools, checks and unused models, then
fails if any file carries studio / editor code (`theatrejs-studio-root`, `Toggle graph editor`, `studio.initialize`,
`TransformControls`, `__story/save`). Checked: the build passes, and served as plain static files it loads with 0
console errors, requests nothing of the editor and renders beat 5 pixel-identically to the dev page.

## Files

| File | What |
|---|---|
| `story.html` | page, HUD styles (the creative's green / black / white, condensed + mono type; values from `story_scene.json` → `hud`), import map (same vendored three as the main page) |
| `story.js` | the page: data + look, scroll → position, Theatre read-out, DOM overlay, checks API (`window.__story`) |
| `story_core.js` | the engine: beats, camera rigs, transitions, character states, text layers from story_scene.json |
| `story_type.js` | SDF glyph atlas + warpable instanced text lines |
| `story_fonts.js` | loads the two faces of `story_scene.json` → `fonts` (and `?display=` / `?mono=`) plus the symbols subset before the atlas is drawn |
| `fonts.css`, `vendor/fonts/` | the self-hosted faces (woff2 + each face's `LICENSE`); `fonts.css` declares the defaults (IBM Plex Mono, Anton) for plain CSS: the loading screen, the editor panel, the main page's PS2 panel and status line, the explainer |
| `fonts.html` | live specimen of every face option with the story's own copy, each linking to the story with it |
| `story_theatre.js`, `story_theatre_state.js` | the Theatre sheet (objects, props, read-out); state helpers (markers, a fresh state) |
| `story_editor.js` | the editor (`?edit` only): Studio, panel, fly / frustum / gizmo, save / export / import |
| `story_scene.json`, `story_copy.json`, `story_theatre.json` | the story's data; `node tools/story_theatre_init.mjs --force` writes a fresh neutral sheet |
| `vendor/theatre/` | Theatre 0.7.2 core + studio (ESM), licences, `VERSION.txt`; `tools/vendor_theatre.mjs` rebuilds it |
| `tools/shoot_story.mjs` | headless checks: `beats` `mobile` `seek` `video` `main` |
| `tools/shoot_story_editor.mjs` | the editor round trip (below) |
| `tools/shoot_story_film.mjs` | the story as a film: `?film=1&hud=0&t=0`, the position stepped 0 → 1 on a fixed schedule (each beat eases to its resting point, holds, eases on; the last beat goes straight to its settled end card and holds it), every clock + 1/30 s per frame (`app.step`); flags `--speed` (default 1.4: a beat crosses in 5 s / 1.4), `--hold` (0.8 s), `--endhold` (2 s), `--hud` (keep the labels), `--query`, `--fps`; 1440×1080 JPEG frames + `film.json` (frames, rests) |
| `tools/story_beat_stops.mjs`, `tools/story_diff.py` | fresh-load beat stops + pixel diff (refactor proof) |
| `tools/build_public.mjs` | the public build + its no-studio gate |
| `tools/story_sheet.py` | the labelled sheets from the check output |
| `checks/story_beats.jpg`, `checks/story_mobile.jpg`, `checks/story_scroll.mp4`, `checks/story_report.json`, `checks/story/*.png` | results |
| `checks/story_editor.png`, `checks/story_editor_fly.png`, `checks/story_editor_report.json` | the editor |

**Changes to existing files** (backup of the original in `_bak/pre_story/main.js`): two lines in `main.js`, nothing else.
1. In `advance()`, after `controls.update()`: `app.beforeRender?.( dt );` — the story's per-frame hook (camera + type)
   before the render. Undefined on the main page, so it does nothing there.
2. `app.internals()` also returns `stage, sealer, sealerAnim, controls`.

No other source file changed in the first pass; no asset changed (sha256 of all 89 files under `assets/` identical before
and after: `_bak/pre_story/assets_sha_before.txt` / `assets_sha_after.txt`).

**Editor pass** (originals in `_bak/pre_editor/`): `serve.mjs` gained the save endpoint (the static serving is
unchanged); `tools/vendor.mjs` also copies three's `TransformControls.js` (0.187.0, the editor's gizmo); `story.js`,
`story.html`, `story_copy.json` (beat captions now keyed by beat id) were reworked as above. main.js and every other
scene file untouched in this pass.

## Libraries and licences

three.js 0.187.0 (MIT, already vendored; plus its TransformControls for the editor), lil-gui 0.21.0 (MIT, through
main.js and the editor panel), **Theatre.js 0.7.2** (core Apache-2.0; studio **AGPL-3.0**, `vendor/theatre/studio.js` with its `LICENSE-studio.txt`, kept in the repo for the local editor only and not part of the public build): core in the story, studio in the editor only. No GSAP,
no troika: the scroll mapper and the SDF text are written for this page. Sky: the default flat green needs no credit; if
a hosted version uses `eso-milky-way`, the ESO credit (CC BY 4.0) is shown by main.js's `#credit`, which story.html keeps.

**Fonts** (self-hosted in `vendor/fonts/<id>/`, each with its licence text as `LICENSE`; woff2 latin subsets from
Fontsource 5.x, the symbols subset made here with fontTools; nothing is fetched from a font CDN at run time). All are
under the **SIL Open Font License 1.1**:

| Face | Use | Files |
|---|---|---|
| **IBM Plex Mono** (IBM; the chosen face) | mono: in-scene 700, HUD captions 500, the main page / explainer / editor 400–700 | `ibm-plex-mono/` 400, 500, 700 |
| **Anton** (Vernon Adams) | display: in-scene display type, HUD labels (the closest match to the old Impact renders) | `anton/` 400 |
| Noto Sans Math (Google), subset `Δ → ← ↑ ↓ ≤ ≥ ▼ ▲ ● ♥ ★` | "PU Symbols": the characters the faces lack | `noto-sans-math/` (3.7 KB) |
| Options (`?mono=` / `?display=`): JetBrains Mono, Space Mono, DM Mono, Fragment Mono, Departure Mono, Share Tech Mono, VT323; Oswald Bold, Bebas Neue, League Gothic | compare only | one folder each |

## Checks (headless Chrome, ANGLE D3D11, RTX 4070 SUPER)

```bash
cd web && \
  node tools/shoot_story.mjs beats mobile seek main video
#   the editor round trip (backs up and restores the three data files itself):
#   node tools/shoot_story_editor.mjs
#   the data-driven proof: node tools/story_beat_stops.mjs <dir>; python tools/story_diff.py <before> <dir>
ffmpeg -framerate 30 -i "$TEMP/story_video/f%04d.jpg" -vf "scale=in_range=pc:out_range=tv,format=yuv420p" \
  -c:v h264_nvenc -preset p6 -cq 21 -movflags +faststart checks/story_scroll.mp4
python tools/story_sheet.py
```

| Check | Result |
|---|---|
| Console errors / warnings / failed requests | **0 / 0 / 0** on every load (desktop PS2, mobile, seek, reduced motion, Modern, ASCII, main page, the editor, the public build) |
| Load (navigation → story ready, cache off, localhost) | **2.15 s** desktop, 2.00 s mobile (silver3 look, grade 0 EV / gain 1.0; fonts loaded before the atlas) |
| Download | **61.2 MB**, 91 requests (jelly lite ~34 MB, her 8.8, SEALER 8.6, studio HDRI 5.7, Theatre core 0.1, the faces ~0.1 MB: Anton, Plex 400 / 500 / 700 and the symbols subset, some fetched twice by name — once through fonts.css for the loading screen, once by story_fonts.js — the second from the cache; the rest small); nothing loads after the first frame |
| GPU frame time per beat, 1600×1000 PS2 (60 synchronous frames, read back) | 5.49 / 2.38 / 2.24 / 2.17 / 2.26 / 2.14 / 2.11 / 2.21 / 2.21 / 2.16 ms (beats 1–10, silver3 + post grade; beat 1 carries the first-frame warm-up) = 180–470 fps |
| Live frame rate while wheel-scrolling | 30.0 fps (the PS2 cap) |
| Seek-safety (`?t=12`, the same position reached from above and below, 3 positions) | **0 pixels differ** (silver3 + grade at 0 EV / gain 1.0; at the preset's +0.89 EV / 1.3 the clipped grade gave 3–11 px at 1 level). Two fresh loads of the 11 stops: 71 px at 1 level |
| Mobile 390×844 DPR 2 | loads, scrolls, all 10 beats render; 3 of 7 pull-out rows; the beat-4 body text is desktop only; the bell centred in the jelly beats |
| Main page default load `?shot&t=12`, 1600×1000 | story files: no effect (the main page loads none of them; fonts.css only changes its PS2 panel / status line, both hidden in `?shot`: the old and new index.html give 0 px difference). Round 5: 990 px differ from the pre-story capture, all on SEALER's arm — main.js / sealer.js were changed by another agent at 17:59 (this round's work does not touch them) |
| Elbow drivers (studio, Modern and PS2) | 0.9618 / 0.9582 (unchanged) |
| compare (`node tools/shoot.mjs hero portrait` + `scripts/compare_sheet.py`) | her ΔE2000 median **3.27** hero / **3.81** portrait; `compare.json` identical to before |
| Video | `checks/story_scroll.mp4`: 1280×720, 30 fps, 600 frames, 20.0 s, H.264 High (h264_nvenc), yuv420p, 29.2 MB; frame-exact (`app.step`) with progress 0 → 1 (silver3 look, grade 0 EV / gain 1.0). The film (below): `checks/film/` |
| Data-driven refactor (fresh loads, `?beat=1..10&t=12` + end card) | 0 px differ vs before in 6 of 7 runs (see "How it is built"); the round-1 engine additions (rows, typeColor, towards, lensGlint, loop follows tracking) were 0 px on the old data |
| Notes round 1 (`tools/story_notes_sheet.py` → `checks/story_notes_r1.jpg`) | beats 4 / 5 / 8 / 10 changed as asked; beats 1, 2, 3, 6, 9 differ only in type pixels (the atlas gained `: b y e n o w`, so packing and scramble picks moved); beat 7 the known ≤ 14 px flake |
| Remove beat (`tools/shoot_story_editor.mjs`, last step) | removing `shoulder` asks first (lists `still`); dismissed = nothing changes; removing `wide` keeps every layer that also shows elsewhere (none shows in `wide` alone now): `wall` [0, 2.15] + [9.15, 10.1] → owned by `worm`, [0, 1.15] + [8.15, 9.1]; `ring`, `field0` keep their place; the 5 Theatre keys at 0 survive |
| Editor round trip (`tools/shoot_story_editor.mjs`) | editor loads with 0 console errors (Theatre outline, properties, sequence + graph editor, the panel); **add beat** after `god` → saved + reloaded, 11 beats, markers at 0…10; **camera keys** in the new beat at 3.0 and 3.9 (35 → 50 mm, roll 8 → −5): at 3.5 Theatre gives lens 44.1, position (−3.41, 15.37, 18.30); **warped layer** "HELLO JELLY" (wave, twist, tracking, bulge, outline, white) at 3.5; **save** wrote the 3 files + a backup; **story.html?beat=4** (no editor, studio not loaded) shows beat 4/11 with the camera at exactly the keyed position, caption `[04] 44MM · GOD VIEW 2` and the layer; the three original files restored byte-identical (`checks/story/editor_test_story.png`, `checks/story_editor_report.json`) |
| Public build (`tools/build_public.mjs`) | no studio / editor code or files; includes `vendor/fonts/`, `fonts.css`, `fonts.html`, `story_fonts.js` (round 5: 117 files, 66.3 MB). Statically served (`python -m http.server`): 0 console errors, 0 failed requests, beats 4 and 10 pixel-identical to the dev server. Node 24 on this box sometimes exits 0xC0000409 when the script writes to the console directly; redirect its output (`> log`) |

Sheets: `checks/story_beats.jpg` (one labelled frame per beat with its GPU ms) and `checks/story_mobile.jpg`.
Extras in `checks/story/`: `reduced_whip.png`, `mode_modern.png`, `mode_ascii.png`, `seek_*_{a,b}.png`, `main_t12_after.png`.

## Known limits / next

- In the extreme wide and the god view the pair is a few pixels tall (by design); the white name tags carry them.
- Her lens reflection of the jelly is subtle in the macro (main.js's lens reflection ×9, a 256² capture).
- The SDF atlas is one channel (not MSDF), so very sharp corners round off slightly at huge sizes; it does not show at
  PS2 resolution.
- Hosting: it is all static files; serve `web/` as it is (the story needs `story.*`, `main.js` and its modules,
  `vendor/` and the assets the main page's default load uses; `sealer_r8.glb`, `sealer_r8_full.glb` and `jelly_v3.glb`
  are never requested by the story).
- Editor: beat add / remove / weight changes save and reload (Theatre markers are set when the sheet is created). A new
  text line with characters the glyph atlas lacks (lower case is upper-cased; odd punctuation) also saves and reloads
  to rebuild the atlas. Theatre camera keys are absolute per key; they do not blend into a scene rig (the switch
  between `scene` and `keys` is a cut). Theatre.js is maintenance-only upstream; 0.7.2 is pinned in `vendor/theatre/`.
- Review notes round 1 (before / after: `checks/story_notes_r1.jpg`) are all in the data files: beat 4 `her.tint` /
  `lensGlint`, tiled `tele0` / `tele1`, copy `emoticon` `:3` (options `>.<` and `^.^` on the sheet); beat 5 tiled
  `visor` / `visorRow`; beat 8 orbit `targetDrop` 0; beat 10 `look` (black flat sky, `typeColor` green) and `endSub`
  "bye now" anchored under the bell. The 8-beat files from the editor test are kept in
  `_bak/pre_notes_r1/eight_beat_files/`.
- Notes round 2 (`checks/story_notes_r2.jpg`): beat 10's `keys` camera gets an `end.target` on the bell (target ease
  cubic), the `wall`'s last window ends at 9.1, the new `endTitle` layer (copy `porcelain`, `align` 0.5, anchored to
  the bell `towards` the end camera, 26 m up, 40 m in front) and `endSub` share that axis; beat 6 `still` scramble
  `amount` 0.06 → 0 and `decode` 0 → 1 by 0.42. Text was already centre-aligned (`align` default 0.5): the wall read
  left-anchored because of where it stands, so the end card has its own title. Beats 4 and 5: condensed display type,
  tiled densely (`rows` / `rowGap` 1.56 em per layer, two layers interleaved, `wordGap` 2, the default tracking);
  beat 5's hearts are the `emoticon` line inline. `typeDefaults` tightens all story type (tracking display −0.09 em,
  mono −0.08 em; word gaps ×2 / ×1.3 to keep words apart). Six `paragraph` layers (beats 1, 3, 4, 7, 8, 9) set
  explainer_copy.json passages as body text in the
  scene; the explainer's side panel and ? button no longer load on story.html (they do on index.html and in the editor).
- Notes round 3 (`checks/story_notes_r3.jpg`): beat 4 `:3` (`teleHeart` white fill + `teleHeartBack` black outline) in
  front of the rows at 8 m, beside her; `paraLens` (+ a white halo `paraLensBack`) on the right; rows `rowGap` 1.72 em;
  beat 7 `paraMaterials` = the glossary's "Environment map", 3.2 mm em (letters ≥ 10 PS2 lines tall); beat 1
  `paraLooking` smaller (3 m em) on the wall's plane, centred under it; all paragraphs leading 1.05–1.1; the HUD
  restyled from `hud` (label tracking +0.015 em, caption −0.02 em, the bars round the frame black).
- HUD round 4 (`checks/story_hud_r4.jpg`): HUD labels half size (`hud.size` title 0.018, label 0.016, caption /
  end 0.013, never below `hud.minPx` 11 px) and plain white type with no plates (one `white` scheme); a 1 px dark
  edge keeps it readable on the white rows of beats 4 and 5. Beat 4: `teleHeartBack` `stroke` 0.4 → 0.12 (the outline
  width), `paraLens` 12 em wide and further in so it sits inside the frame. The texture paragraphs `paraLooking`,
  `paraCamera`, `paraAnimation`, `paraPost` are deleted; `paraLens` / `paraLensBack` (beat 4, desktop only now: on a
  phone they were an unreadable blob) and `paraMaterials` (beat 7) stay — each is one layer entry to delete. The two
  name tags are one centred `tagPair` line ("PORCELAIN UNIT ♥ SEALER R8") on the new `pair` anchor, under the pair.
  Beat 3's camera moved sideways so the pair is mid-frame (SHE FLOATS moved with it). Beat 5 is five composed blocks
  (`visorA`–`visorE`, `width` + `rowPattern` + `rowColors`) with open green round SEALER's head and hand; its small rows
  cycle `sealerTexture` (fresh copy). The jelly beats (1, 2, 8, 9, 10) hold the bell mid-frame at any window shape
  (`camera.centre`; beat 2 both ways with `fitRadius`); the `wall` moved onto the camera's line through the bell so it
  centres with it (this also moves it in beat 9).
- Round 5 (`checks/story_s05_revert.jpg`, `checks/story_fonts.jpg`, `fonts.html`): beat 5 is the tiled wall again —
  `variants.s05` `a` (default, `visorMix`: big rows + bands of small rows, all `SEALER R8 :3`) or `b` (round 3's
  `visor` + `visorRow`, data unchanged; it now draws in Anton, so its rows are a little narrower than in round 3). The
  round-4 blocks are gone from the scene; the block features (`width`, `rowPattern` with `copy`, `rowSep`) stay in the
  engine, and `sealerTexture` stays in story_copy.json, unused. Fonts are self-hosted (above); the main page's PS2
  panel / status line and the explainer use IBM Plex Mono through `fonts.css` (`--pu-mono`). Cross-machine check
  on macOS (Playwright WebKit + Chromium against the dev server): every font file 200,
  Anton + Plex 400/500/700 loaded, the same glyphs as on Windows; headless Chromium on macOS logs GL driver
  "GPU stall due to ReadPixels" performance notes (the jelly's cube capture), not page errors.
- Round 5, follow-ups (`checks/story_b07_cut.jpg`, `checks/story_b04_cut.jpg`): the last paragraph layers are deleted —
  beat 7's glass text (`paraMaterials`) and beat 4's lens text (`paraLens` + `paraLensBack`). No layer uses the
  `paragraph` type now; it stays in the engine (`layoutParagraph`, `explainer` refs into explainer_copy.json, which
  story.js still loads for it).
- Silver3 default + the film: `story_scene.json` → `look.mat: "silver3"`, `look.s3post: true` (the editor's Theatre
  **Look** object has `mat` / `s3post` too; `?mat=original&s3post=0` = the old look). `checks/film/`: the clean film
  (no labels, faster) at 1920×1080 (4:3 on black bars) and 1440×1080 — 1356
  frames, 45.2 s, 30 fps, H.264 High (NVENC, cq 18), no audio; holds 0.8 s, the end card 2 s fully decoded — plus a
  poster frame and a contact sheet (one frame per beat at its resting point, the end card settled). The 68 s A / B
  set is in `_bak/pre_film2/`.
- Exposure (`checks/story_s3exposure.jpg`): the story sets silver3's grade to 0 EV, gain 1.0 (the playground preset
  stays +0.89 EV / 1.3 on the main page). Measured inside character + jelly masks (the frame with the type hidden, the
  sky black, the grade off), beats 1 2 4 6 7 8 9: pixels blown to white (all channels ≥ 250) 25.8 % → 0.4 % (beat 8's
  bell 67.1 % → 1.4 %); any channel ≥ 254 80.5 % → 29.7 % — what is left is the G channel of green-lit surfaces and
  the green showing through the jelly, which only a darker sky would remove (−0.4 EV takes the sky to (0, 239, 0)).
  The green stays (0, 255, 0). The Theatre **Look** object has `s3exposure`, `s3gain`, `s3bloom`.
- Glides (`checks/story_b01_02_glide.jpg`): the 01 → 02 hand-over jumped 20.4° in one step at the boundary (beat 2
  centres the bell up / down as well, and that switched on there) and the camera stopped and restarted. Now the
  centring is blended per axis and the glide eases into where beat 2 already is: one move, peak 5.1° per 1/150 beat
  mid-glide, C1 at the boundary, at 1600×1000, 1280×720, 544×834 and 390×844; every beat's resting framing unchanged
  (0 px; ≤ 16 px at 1 level = the grade's noise). The other glides (05 → 06, 08 → 09, 09 → 10) had no jump: 05 → 06
  swings fast mid-glide (13.5°/step, smooth) because the camera passes behind SEALER's helmet. Cuts (02 → 03,
  03 → 04, 06 → 07, 07 → 08) and the 04 → 05 whip unchanged.
- X cut (`checks/film/x/`): `porcelain_unit_x_1600x900.mp4` and `porcelain_unit_x_1080sq.mp4`, 11.37 s, 341 frames,
  libx264 High two-pass (3.5 / 3 Mbit/s) + silent stereo AAC, +faststart, 5.20 / 4.46 MB; `x_thumb.jpg` (the first
  frame: beat 04's `:3`, q88, 0.51 MB), a strip (thumbnail + each beat's resting frame + last frame), `film_x.json`.
  Made with `shoot_story_film.mjs --speed 5 --hold 0.25 --span 0.3 --min 0.9 --open 4:0.3 --endhold 1.2
  --window 1:0.25-1:1.2 --window 5:0-0.68 --window 6:0.42-0.8`: the windows give the title 1.2 s and show beat 06
  only after ARE YOU STILL THERE has decoded (u 0.42); 05 stops before its glide, so 05 → 06 is a cut here. The
  square keeps the whole 4:3 picture on black bars top and bottom: a centred 1:1 crop would cut the wall / tag-line
  type that spans the frame. The story's grain is kept (dropping it only saved a quarter of the size).
