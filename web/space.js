// The "space" scene: the giant jelly, a procedural star + nebula sky (generated in the shader, nothing downloaded), a
// distant-star key light and the jelly as a light source. See ../NOTES.md "Space scene".
// The jelly: the hi-fi STUDIO_LOCKED stack3 jelly (jelly_hifi.js, tier 'lite' or 'full', see JELLY_HIFI.md), or the
// old GLB ('old': jelly_v3.glb, its 8 s pc2 loop as morph targets).
import * as THREE from 'three';
import { createJellyHiFi } from './jelly_hifi.js';

export const JELLY_SCALE = 115; // the real jelly's bell is 0.26 m across: x115 = a 30 m bell, 168 m to the tentacle tips
export const JELLY_BASE = new THREE.Vector3( 22, 34, - 46 ); // J_StagePivot (near the bell top) in the space scene: tentacles clear of the pair
export const SUN_DIR = new THREE.Vector3( 0.62, 0.38, 0.69 ).normalize(); // toward the distant star (front right, above)
const JELLY_TINT = new THREE.Color( 1.0, 0.55, 0.85 ); // the jelly's light: the pink of the locked studio's spots, a little cyan in it

// ------------------------------------------------------------------------------------------------ procedural sky
// value-noise fbm nebula in two colours along a galactic band, three star layers (hashed cells), the distant star's disc
const SKY_GLSL = /* glsl */`
uniform vec3 uSun;
float h13( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
vec3 h33( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.xxy + p.yxx ) * p.zyx ); }
float vnoise( vec3 p ) {
	vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( h13( i ), h13( i + vec3( 1, 0, 0 ) ), f.x ), mix( h13( i + vec3( 0, 1, 0 ) ), h13( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( h13( i + vec3( 0, 0, 1 ) ), h13( i + vec3( 1, 0, 1 ) ), f.x ), mix( h13( i + vec3( 0, 1, 1 ) ), h13( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
float fbm( vec3 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 6; i ++ ) { s += a * vnoise( p ); p = p * 2.03 + vec3( 1.7, 9.2, 3.1 ); a *= 0.5; } return s; }
vec3 starLayer( vec3 d, float scale, float density, float size, float gain ) {
	vec3 p = d * scale, c = floor( p ), f = fract( p ) - 0.5;
	if ( h13( c + 17.0 ) > density ) return vec3( 0.0 );
	vec3 o = ( h33( c ) - 0.5 ) * 0.6;
	float b = smoothstep( size, 0.0, length( f - o ) ) * ( 0.35 + 3.0 * pow( h13( c + 3.0 ), 8.0 ) );
	return mix( vec3( 1.0, 0.78, 0.62 ), vec3( 0.68, 0.8, 1.0 ), h13( c + 9.0 ) ) * b * gain;
}
vec3 skyColor( vec3 d ) {
	float band = exp( - pow( dot( d, normalize( vec3( 0.32, 0.86, - 0.4 ) ) ) * 2.4, 2.0 ) );
	float n = fbm( d * 2.2 + vec3( 4.1, 1.3, 7.7 ) );
	float m = fbm( d * 4.6 + n * 1.6 );
	vec3 neb = vec3( 0.30, 0.05, 0.36 ) * smoothstep( 0.38, 0.85, m )
		+ vec3( 0.02, 0.15, 0.34 ) * smoothstep( 0.45, 0.9, n ) * 1.2
		+ vec3( 0.6, 0.2, 0.12 ) * pow( smoothstep( 0.5, 0.95, m * n * 1.7 ), 2.0 ) * 1.4;
	neb *= ( 0.12 + 1.0 * band ) * 0.55;
	float dust = smoothstep( 0.55, 0.75, fbm( d * 7.0 + 2.0 ) ) * band; // dark lanes in the band
	neb *= 1.0 - 0.7 * dust;
	vec3 stars = starLayer( d, 140.0, 0.10, 0.22, 1.6 ) + starLayer( d, 330.0, 0.16, 0.25, 0.7 ) * ( 0.4 + band )
		+ starLayer( d, 700.0, 0.22, 0.3, 0.35 ) * ( 0.2 + 1.5 * band );
	float s = max( dot( d, uSun ), 0.0 );
	vec3 sun = vec3( 1.0, 0.93, 0.84 ) * ( smoothstep( 0.99985, 0.99993, s ) * 40.0 + pow( s, 900.0 ) * 2.0 + pow( s, 40.0 ) * 0.05 );
	return neb + stars * ( 1.0 - 0.6 * dust ) + sun;
}`;

function skyDomeMaterial() {
	return new THREE.ShaderMaterial( {
		uniforms: { uSun: { value: SUN_DIR.clone() }, uDisplay: { value: 0 } },
		vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
		fragmentShader: SKY_GLSL + `
			uniform float uDisplay; varying vec3 vDir;
			void main() {
				vec3 c = skyColor( normalize( vDir ) );
				gl_FragColor = vec4( c, 1.0 );
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
				if ( uDisplay > 0.5 ) gl_FragColor = vec4( pow( 1.0 - exp( - c * 1.6 ), vec3( 1.0 / 2.2 ) ), 1.0 ); // PS2: display space
			}`,
		side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
	} );
}

// ------------------------------------------------------------------------------------------------ jelly materials
// MeshPhysicalMaterial + the per-vertex Cycles bakes: diffuseColor from COLOR_0 (diffuse) or _TRANS (transmission colour),
// a glow added to the emission: baked emission + colour x (core + rim x fresnel^p), all scaled by one uGlow
const JELLY = {
	// bell: mostly clear (30 % of its baked transmission tint), pink fresnel rim
	jelly_bell: { col: 'trans', rough: 0.16, rim: 0.55, core: 0.03, tint: 0.3, rimPink: 0.6, ps2: 'jelly:add:trans', bell: true },
	jelly_arms: { col: 'color', rough: 0.55, rim: 0.22, core: 0.05, sheen: 0.6, ps2: 'jelly:solid:color' },
	jelly_tentacles: { col: 'trans', rough: 0.35, rim: 0.45, core: 0.05, ps2: 'jelly:solid:trans' },
	jelly_gonads: { col: 'color', rough: 0.4, rim: 0.3, core: 0.12, ps2: 'jelly:solid:color' },
	jelly_canals: { col: 'color', rough: 0.4, rim: 0.3, core: 0.1, ps2: 'jelly:solid:color' },
	jelly_rhopalia: { col: 'color', rough: 0.4, rim: 0.3, core: 0.2, ps2: 'jelly:solid:color' },
	jelly_manubrium: { col: 'color', rough: 0.5, rim: 0.2, core: 0.05, ps2: 'jelly:solid:color' },
};
const uGlow = { value: 1 };
function jellyMaterial( name, cfg ) {
	const m = new THREE.MeshPhysicalMaterial( { name, color: 0xffffff, roughness: cfg.rough, metalness: 0, side: THREE.DoubleSide, ior: 1.34 } );
	if ( cfg.sheen ) {
		m.sheen = cfg.sheen;
		m.sheenColor = new THREE.Color( 1.0, 0.75, 0.7 );
		m.sheenRoughness = 0.5;
	}
	const u = { uRim: { value: cfg.rim }, uCore: { value: cfg.core }, uRimPow: { value: 2.5 }, uGlow,
		uTint: { value: cfg.tint ?? 1 }, uRimPink: { value: cfg.rimPink ?? 0 }, uPink: { value: JELLY_TINT } };
	m.userData.jelly = u;
	m.onBeforeCompile = ( sh ) => {
		Object.assign( sh.uniforms, u );
		sh.vertexShader = sh.vertexShader
			.replace( '#include <common>', `#include <common>
				attribute vec4 _trans, _emit;${ cfg.col === 'color' ? '\nattribute vec4 color;' : '' }
				varying vec3 vJCol, vJEmit;` )
			.replace( '#include <begin_vertex>', `#include <begin_vertex>
				vJCol = ${ cfg.col === 'color' ? 'color.rgb' : '_trans.rgb' }; vJEmit = _emit.rgb * 0.25;` );
		sh.fragmentShader = sh.fragmentShader
			.replace( '#include <common>', `#include <common>
				varying vec3 vJCol, vJEmit; uniform float uRim, uCore, uRimPow, uGlow, uTint, uRimPink; uniform vec3 uPink;` )
			.replace( '#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.rgb *= mix( vec3( 1.0 ), vJCol, uTint );' )
			// the jelly's light (the only point light in the space scene) lights the characters, not the jelly itself
			// (it sits inside the bell): the jelly's own glow is its emission
			.replace( '#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace( '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0' ) )
			.replace( '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
				float jFr = pow( 1.0 - abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), uRimPow );
				totalEmissiveRadiance += ( vJCol * uCore + mix( vJCol, uPink * 0.5, uRimPink ) * uRim * jFr + vJEmit ) * uGlow;` );
	};
	m.customProgramCacheKey = () => 'jelly_' + cfg.col;
	return m;
}
const present = ( url ) => fetch( url, { method: 'HEAD' } ).then( ( r ) => r.ok, () => false );
// ------------------------------------------------------------------------------------------------ the scene
export function createSpace( renderer, { jelly: jellyKind = 'lite' } = {} ) {
	const group = new THREE.Group();
	group.name = 'space';
	group.visible = false;

	const dome = new THREE.Mesh( new THREE.SphereGeometry( 1, 96, 48 ), skyDomeMaterial() );
	dome.scale.setScalar( 1500 );
	dome.frustumCulled = false;
	dome.renderOrder = - 1000;
	dome.userData.noPs2 = true; // draws itself in both modes (uDisplay)
	group.add( dome );

	const sun = new THREE.DirectionalLight( 0xfff0e0, 2.6 ); // the distant star: key + rim
	sun.position.copy( SUN_DIR ).multiplyScalar( 50 );
	group.add( sun, sun.target );
	const glow = new THREE.PointLight( JELLY_TINT, 900, 0, 2 ); // the jelly lights them (inverse square, from inside the bell)
	group.add( glow );
	const fill = new THREE.HemisphereLight( 0x3a3050, 0x0a0812, 0.35 ); // nebula bounce, very dim
	group.add( fill );

	const jellyRoot = new THREE.Group(); // drift + bob; the GLB inside at JELLY_SCALE
	group.add( jellyRoot );
	let jelly = null, mixer = null, hifi = null, jellyT = 0;

	// the sky as an equirect (env + PS2 sphere map), and a cube capture from her head with the jelly in it
	const eqRT = new THREE.WebGLRenderTarget( 2048, 1024, { type: THREE.HalfFloatType, generateMipmaps: false } );
	eqRT.texture.mapping = THREE.EquirectangularReflectionMapping;
	const cubeRT = new THREE.WebGLCubeRenderTarget( 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter } );
	const cubeCam = new THREE.CubeCamera( 0.3, 3000, cubeRT );
	let envRT = null;

	const api = {
		group, dome, sun, glow, jellyRoot, uGlow, eqRT, cubeRT, jellyKind,
		ambient: fill, // the nebula bounce (HemisphereLight): sky presets recolour it
		get jelly() { return jelly; },
		get hifi() { return hifi; }, // the hi-fi jelly's api (jelly_hifi.js), null for 'old'
		jellyPlay: true,
		// the jelly loop's clock in seconds (8 s loop), for pausing / freezing
		get jellyTime() { return hifi ? jellyT % hifi.loopSeconds : api.action?.time ?? 0; },
		set jellyTime( s ) { if ( hifi ) { jellyT = s; hifi.update( s ); } else if ( api.action ) api.action.time = s % api.action.getClip().duration; },
		bellMode: 'transmission',
		lights: { keyDir: SUN_DIR.clone(), key: new THREE.Vector3( 0.95, 0.9, 0.84 ), sky: new THREE.Vector3( 0.16, 0.13, 0.24 ),
			ground: new THREE.Vector3( 0.05, 0.04, 0.08 ), fill: new THREE.Vector3( 0.45, 0.24, 0.4 ), fillDir: new THREE.Vector3( 0, 1, 0 ) },
		// the built-in nebula sky as created here (dome material, key, ambient, PS2 lights, PS2 fog): restoreSky() goes back to it
		builtIn: {
			material: dome.material, keyDir: SUN_DIR.clone(), keyColor: sun.color.clone(), keyIntensity: sun.intensity,
			ambient: { sky: fill.color.clone(), ground: fill.groundColor.clone(), intensity: fill.intensity }, fog: '#120a1e',
			ps2Lights: { keyDir: SUN_DIR.clone(), key: new THREE.Vector3( 0.95, 0.9, 0.84 ), sky: new THREE.Vector3( 0.16, 0.13, 0.24 ), ground: new THREE.Vector3( 0.05, 0.04, 0.08 ) },
		},
		restoreSky() {
			const b = api.builtIn;
			dome.material = b.material;
			sun.position.copy( b.keyDir ).multiplyScalar( 50 );
			sun.color.copy( b.keyColor );
			sun.intensity = b.keyIntensity;
			fill.color.copy( b.ambient.sky );
			fill.groundColor.copy( b.ambient.ground );
			fill.intensity = b.ambient.intensity;
			for ( const k of [ 'keyDir', 'key', 'sky', 'ground' ] ) api.lights[ k ] = b.ps2Lights[ k ].clone();
		},
		async load( gltfLoader, onProgress ) {
			// sky -> equirect target (same function as the dome)
			const q = new THREE.Mesh( new THREE.PlaneGeometry( 2, 2 ), new THREE.ShaderMaterial( {
				uniforms: { uSun: { value: SUN_DIR.clone() } },
				vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
				fragmentShader: SKY_GLSL + `varying vec2 vUv; void main() {
					float phi = ( vUv.x - 0.5 ) * 6.2831853, lat = ( vUv.y - 0.5 ) * 3.1415927;
					gl_FragColor = vec4( skyColor( vec3( cos( phi ) * cos( lat ), sin( lat ), sin( phi ) * cos( lat ) ) ), 1.0 ); }`,
				depthTest: false,
			} ) );
			q.frustumCulled = false;
			renderer.setRenderTarget( eqRT );
			renderer.render( q, new THREE.OrthographicCamera( - 1, 1, 1, - 1, 0, 1 ) );
			renderer.setRenderTarget( null );
			q.geometry.dispose();
			q.material.dispose();

			// the public repository ships the lite tier only: ?jelly=full / ?jelly=old fall back to it when their files are absent
			if ( ( jellyKind === 'full' && ! await present( './assets/jelly_hifi/geom.json' ) ) || ( jellyKind === 'old' && ! await present( './assets/jelly_v3.glb' ) ) ) {
				console.warn( `jelly "${ jellyKind }" is not part of this build; using "lite"` );
				jellyKind = api.jellyKind = 'lite';
			}
			if ( jellyKind !== 'old' ) {
				hifi = await createJellyHiFi( renderer, { tier: jellyKind, onProgress: ( p ) => onProgress?.( { lengthComputable: true, loaded: p, total: 1 } ) } );
				jelly = hifi.group;
				jelly.scale.setScalar( JELLY_SCALE );
				jellyRoot.position.copy( JELLY_BASE );
				jellyRoot.add( jelly );
				hifi.pointLights = 0; // the pink glow sits inside the bell: it lights the characters, the jelly glows by itself
				hifi.update( 0 );
				return;
			}
			const gltf = await gltfLoader.loadAsync( './assets/jelly_v3.glb', onProgress );
			jelly = gltf.scene;
			jelly.scale.setScalar( JELLY_SCALE );
			jellyRoot.position.copy( JELLY_BASE );
			jellyRoot.add( jelly );
			jelly.traverse( ( o ) => {
				if ( ! o.isMesh ) return;
				const cfg = JELLY[ o.name ];
				o.material = jellyMaterial( o.name, cfg );
				o.userData.ps2Role = cfg.ps2;
				o.frustumCulled = false; // morph targets move it out of its bounds
				if ( cfg.bell ) api.bellMat = o.material; // the Modern material (PS2 swaps o.material)
			} );
			mixer = new THREE.AnimationMixer( jelly );
			api.action = mixer.clipAction( gltf.animations[ 0 ] );
			api.action.play();
			api.setBellMode( api.bellMode );
		},
		// the jelly's PS2 look (the hi-fi jelly picks its own; ps2.js prepares the old GLB's)
		setMode( ps2 ) { hifi?.setMode( ps2.enabled ? 'ps2' : 'modern', ps2 ); },
		// reflections / ambient for the hi-fi jelly's own shaders (a PMREM texture: the sky, then the cube captures)
		setJellyEnv( tex ) { hifi?.setEnv( tex, 1 ); },
		// the bell: real transmission (refracts the stars / arms / tentacles behind it) or an additive fresnel glow
		setBellMode( mode ) {
			api.bellMode = mode;
			if ( ! api.bellMat ) return;
			const m = api.bellMat, u = m.userData.jelly;
			const t = mode === 'transmission';
			m.transmission = t ? 1 : 0;
			m.thickness = t ? 0.03 : 0;
			m.attenuationColor.setRGB( 0.62, 0.86, 0.78 );
			m.attenuationDistance = t ? 40 : Infinity;
			m.transparent = ! t;
			m.depthWrite = t;
			m.blending = t ? THREE.NormalBlending : THREE.AdditiveBlending;
			m.color.setScalar( t ? 1 : 0.1 );
			u.uRim.value = t ? 0.55 : 0.6;
			u.uCore.value = t ? 0.03 : 0.025;
			m.needsUpdate = true;
		},
		bellCentre( v = new THREE.Vector3() ) { // world centre of the bell (for the light and the cameras)
			return v.set( 0, - 0.06, 0.035 ).multiplyScalar( JELLY_SCALE ).applyMatrix4( jellyRoot.matrixWorld );
		},
		update( dt, t, camera ) {
			if ( mixer ) { api.action.paused = ! api.jellyPlay; mixer.update( dt ); }
			if ( hifi ) { if ( api.jellyPlay ) jellyT += dt; hifi.update( jellyT ); }
			jellyRoot.position.set( JELLY_BASE.x + Math.sin( t * 0.05 ) * 3, JELLY_BASE.y + Math.sin( t * 0.13 ) * 2.2, JELLY_BASE.z + Math.cos( t * 0.04 ) * 2.5 );
			jellyRoot.rotation.set( Math.sin( t * 0.07 ) * 0.04, Math.sin( t * 0.021 ) * 0.12, Math.sin( t * 0.09 ) * 0.05 ); // sways, never swings its 168 m of tentacles through the pair
			jellyRoot.updateMatrixWorld( true );
			api.bellCentre( glow.position );
			dome.position.copy( camera.position );
		},
		// a cube capture of the space scene (sky + jelly, characters hidden) from `at`: Modern env and PS2 sphere map
		capture( scene, at, hide, ps2 ) {
			const was = hide.map( ( o ) => o.visible );
			hide.forEach( ( o ) => { o.visible = false; } );
			const ps2On = ps2.enabled;
			if ( ps2On ) { ps2.enabled = false; ps2.applyTo( group ); hifi?.setMode( 'modern' ); }
			dome.material.uniforms.uDisplay.value = 0;
			dome.position.copy( at );
			cubeCam.position.copy( at );
			const tm = renderer.toneMapping;
			renderer.toneMapping = THREE.NoToneMapping;
			cubeCam.update( renderer, scene );
			renderer.toneMapping = tm;
			if ( ps2On ) { ps2.enabled = true; ps2.applyTo( group ); hifi?.setMode( 'ps2' ); }
			dome.material.uniforms.uDisplay.value = ps2On ? 1 : 0;
			hide.forEach( ( o, i ) => { o.visible = was[ i ]; } );
			return cubeRT.texture;
		},
		envFromCube( pmrem ) {
			const old = envRT;
			envRT = pmrem.fromCubemap( cubeRT.texture );
			hifi?.setEnv( envRT.texture, 1 );
			old?.dispose();
			return envRT.texture;
		},
	};
	return api;
}
