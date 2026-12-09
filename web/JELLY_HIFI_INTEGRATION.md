# Swapping the hi-fi jelly into space.js (applied 2026-12-08: `?jelly=lite|full|old`, see JELLY_HIFI.md → Integration)

`jelly_hifi.js` builds the same jelly (J_StagePivot space, real size, Y-up) that `jelly_v3.glb` holds, so it drops into
`jellyRoot` at the same `JELLY_SCALE`. Nothing else in the scene moves; `bellCentre()` stays valid.

## Steps in `space.js`

1. Import: `import { createJellyHiFi } from './jelly_hifi.js';`
2. In `load( gltfLoader, onProgress )`, replace the GLB block (`loadAsync( './assets/jelly_v3.glb' )` … `api.setBellMode( api.bellMode )`) with:
   ```js
   const hifi = await createJellyHiFi( renderer, { base: './assets/jelly_hifi/', onProgress } );
   jelly = hifi.group;
   jelly.scale.setScalar( JELLY_SCALE );
   jellyRoot.position.copy( JELLY_BASE );
   jellyRoot.add( jelly );
   api.hifi = hifi;
   ```
   Its meshes already have `frustumCulled = false` and `userData.noPs2 = true`. The hi-fi jelly picks its own PS2 look
   through `setMode`, so `ps2.prepare()` must not swap its materials.
3. In `update( dt, t, camera )`, replace `if ( mixer ) mixer.update( dt );` with `if ( api.hifi ) api.hifi.update( t );`.
   The loop is 192 frames at 24 fps (8 s) and wraps by itself. Remove `mixer`, `api.action`, `JELLY`, `jellyMaterial`,
   `setBellMode` and the bell-mode UI in main.js, which only exist for the GLB.
4. Environment: after `envFromCube( pmrem )` builds `envRT`, call `api.hifi.setEnv( envRT.texture, 1.0 )` (r187 PMREM
   cube texture; the jelly reads its last mip for diffuse and the rough lobes). Call it again each time the capture is rebuilt.
5. PS2 toggle in main.js: next to `ps2.applyTo( scene )`, call `space.hifi?.setMode( ps2.enabled ? 'ps2' : 'modern', ps2 )`.
6. Light: the jelly's shaders are lit by the scene lights (`lights: true`). In space.js the pink `glow` PointLight sits
   inside the bell and is meant for the characters only. With the hi-fi jelly it lights the inner parts from inside.
   Either keep that (it reads as an inner glow) or lower it while rendering the jelly. Check it in the scene before deciding.
7. Remove the old asset reference when done. `jelly_v3.glb` stays on disk; nothing under `web/assets` was changed.

## Cost to expect in the space scene

Download ~145 MB (geometry 35.9 MB, motion 54.6 MB, textures/pattern 54.7 MB, all gzip). The GLB is 23 MB.
GPU memory is about 470 MB for the jelly. The per-frame cost is 15 small evaluation passes plus 21 draws; see the
`perf.with_chars` numbers in `checks/jelly_hifi_report.json`, measured in `jelly_lab.html?chars` (both character GLBs
loaded read-only).

## Lab

`jelly_lab.html` URL parameters:

| Parameter | Values |
|---|---|
| `bg` | `studio`, `space`, `plate` |
| `jelly` | `new`, `old` |
| `tier` | `lite` (default `full`) |
| `cam` | `P2_B_4x5`, `P2_B_16x9`, `CamSide`, `CamBelow`, `CamM_*`, `free` |
| `f` | frame 0–191 |
| `mode` | `ps2` |
| `ev` | exposure |
| `pipe` | `direct` (old per-pass tone mapping; default: linear target + one AgX) |
| `haze` / `setenv` / `inner` | `0` turns off Blender's haze in front / the set panorama / light lost through the bell wall |
| `dbg` | `1`–`6`: transmission, islands, flush, fringe, arm cream, base colour |
| other | `mask`, `chars`, `shot`, `hide=<mesh prefixes>` |
