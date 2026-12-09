# Sky presets → main page: the hook (not applied)

`skies.js` is self-contained; `sky_lab.html` already runs it against the real `space.js` / `ps2.js` without
changing them, using exactly the calls below. To get a **Sky** dropdown and `?sky=` / `?color=` on `index.html`, add
these lines. Nothing in `space.js` or `ps2.js` has to change.

How it fits: a preset is a drop-in **material for `space.dome`**. `space.capture()` keeps capturing the dome (so her
lens, lacquer and the SEALER's chrome reflect the new sky with the jelly in it) and still flips its `uDisplay` for PS2.
The preset also returns the key / ambient lights, a PMREM environment, an equirect for the PS2 sphere map, the PS2
Gouraud lights and the PS2 fog colour.

## main.js

**1. Import** (next to `import { createSpace } from './space.js';`):

```js
import { SKIES, DEFAULT_SKY, FLAT_SWATCHES, normHex, buildSky } from './skies.js';
```

**2. State**: add to `const S = { … }`:

```js
	sky: SKIES.some( ( s ) => s.id === query.get( 'sky' ) ) ? query.get( 'sky' ) : DEFAULT_SKY, // ?sky=<id>
	skyColor: normHex( query.get( 'color' ) ) ?? '#808080', // ?sky=flat&color=RRGGBB
```

**3. The two functions** (anywhere after `applyScene`):

```js
let skyPreset = null;
const skyFill = new THREE.DirectionalLight( 0xffffff, 0 ); // a preset's optional second light (eclipse)
space.group.add( skyFill, skyFill.target );
async function applySky( id ) {
	const next = await buildSky( renderer, id, { color: S.skyColor } );
	const old = skyPreset;
	skyPreset = next;
	S.sky = id;
	space.dome.material = next.material;
	applySkyLights();
	old?.dispose();
	applyAll(); // re-sets uDisplay, environment, PS2 lights / fog for the current scene and mode
}
function applySkyLights() {
	const k = skyPreset;
	space.sun.position.copy( k.keyLightDir ).multiplyScalar( 50 );
	space.sun.color.copy( k.keyLightColor );
	space.sun.intensity = k.keyIntensity;
	const hemi = space.group.children.find( ( o ) => o.isHemisphereLight );
	hemi.color.copy( k.ambient.sky );
	hemi.groundColor.copy( k.ambient.ground );
	hemi.intensity = k.ambient.intensity;
	skyFill.intensity = k.fill ? k.fill.intensity : 0;
	if ( k.fill ) { skyFill.position.copy( k.fill.dir ).multiplyScalar( 50 ); skyFill.color.copy( k.fill.color ); }
	const { keyDir, key, sky, ground } = k.ps2Lights; // the jelly fill (space.lights.fill / fillDir) stays
	Object.assign( space.lights, { keyDir, key, sky, ground } );
	spaceEnv = k.environment; // until the next cube capture
	spaceEnvPS2 = ps2.makeEnv( k.equirect, spaceEnvPS2 );
	PS2_FOG.space.fogColour = k.fogColor;
	if ( sceneApplied === 'space' ) PS2.fogColour = k.fogColor;
	captureAt = 0;
	document.getElementById( 'credit' ).textContent = k.credit ?? '';
}
```

**4. In `load()`**, replace the two lines inside `if ( ! COMPARE ) { … }` that build `spaceEnv` / `spaceEnvPS2` from
`space.eqRT`:

```js
	if ( ! COMPARE ) {
		ps2.prepare( space.group, ( o ) => o.userData.ps2Role );
		skyPreset = await buildSky( renderer, S.sky, { color: S.skyColor } );
		space.dome.material = skyPreset.material;
		applySkyLights();
	}
```

(`load()` is already `async`. `applyAll()` runs at the end of `load()`, so nothing else is needed there.)

**5. GUI**: in `buildGui()`, inside the `Space` folder (`sp`):

```js
		sp.add( S, 'sky', Object.fromEntries( SKIES.map( ( s ) => [ s.label, s.id ] ) ) ).name( 'sky' ).onChange( applySky ).listen();
		const recolour = () => { if ( skyPreset?.setColor ) { skyPreset.setColor( S.skyColor ); applySkyLights(); applyAll(); } };
		sp.addColor( S, 'skyColor' ).name( 'flat colour' ).onChange( recolour ).listen();
		const sw = sp.addFolder( 'flat colour swatches' ).close();
		for ( const [ name, hex ] of Object.entries( FLAT_SWATCHES ) ) {
			sw.add( { [ name ]: () => { S.skyColor = hex; S.sky === 'flat' ? recolour() : applySky( 'flat' ); } }, name ).name( `${name} ${hex}` );
		}
```

**6. Test hook** (optional, for `tools/shoot.mjs`), next to `app.set`:

```js
app.sky = async ( id, color ) => { if ( color ) S.skyColor = normHex( color ) ?? S.skyColor; await applySky( id ); return skyPreset.buildMs; };
```

## index.html

The ESO sky's licence (CC BY 4.0) needs its credit visible whenever it is on, also in `?shot` captures. Add next to
`<div id="status">`:

```html
<div id="credit"></div>
```

and in the `<style>`:

```css
#credit { position: fixed; right: 12px; bottom: 10px; font-size: 11px; color: #e8e8f0; opacity: .85; text-shadow: 0 0 3px #000, 1px 1px 0 #000; pointer-events: none; }
#credit:empty { display: none; }
```

## What PS2 mode needs

Nothing beyond the lines above. In detail:

- **Chrome sphere map:** `applySkyLights()` rebuilds `spaceEnvPS2` from the preset's equirect
  (`ps2.makeEnv( k.equirect, spaceEnvPS2 )`) for the first frames; after that `tick()` already remakes it every frame
  from `space.cubeRT` (the cube capture of dome + jelly), which now contains the new sky.
- **Lights:** the preset's PS2 key / sky / ground go into `space.lights` (which `applyScene()` hands to
  `ps2.setLights()`); the jelly fill colour and its per-frame direction are untouched.
- **Fog / clear colour:** `PS2_FOG.space.fogColour` (and the live `PS2.fogColour` when in space) becomes the preset's.
- **Sky in display space:** the dome's `uDisplay` is still flipped by `applyScene()` and `space.capture()`. The flat
  preset is exact (no tone mapping in Modern, the picked value in PS2 before the PS2 colour pass).

## Optional clean-up later (space.js)

`space.load()` still bakes its own nebula equirect into `space.eqRT` at load (one 2048×1024 pass). With the presets in
place it is unused and could go; the `nebula-teal` preset reproduces that sky (same GLSL, colours and seed).
