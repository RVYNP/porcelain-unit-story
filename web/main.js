// Porcelain Unit v18 + SEALER R8 in three.js. See ../NOTES.md for how the assets were made and what differs from Blender.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import GUI from 'lil-gui';
import { createPS2, P as PS2, RESOLUTIONS, COLOUR_DEPTHS, INTERLACE } from './ps2.js';
import { createSpace } from './space.js';
import { createSealerAnim, LED_EXPRESSIONS, LED_ANIMS } from './sealer.js';
import { SKIES, DEFAULT_SKY, FLAT_SWATCHES, normHex, buildSky } from './skies.js';
import { createAscii, P as ASCII, RAMPS, COLOUR_MODES, BACKGROUNDS } from './ascii.js';
import { createSilver3 } from './silver3.js';

const query = new URLSearchParams( location.search );
const COMPARE = query.get( 'compare' ); // 'hero' | 'portrait': rebuilds a Blender lookdev shot (camera, pose, lights)
const MASK = query.has( 'mask' ); // compare helper: Porcelain Unit flat white on black
const SHOT = query.has( 'shot' ); // hides the UI for screenshots
const FREEZE_T = query.has( 't' ) ? Number( query.get( 't' ) ) || 0 : null; // ?t=<s>: every clock held at t (repeatable stills)
if ( SHOT ) document.body.classList.add( 'shot' );
const statusEl = document.getElementById( 'status' );
const FPS = 24; // Blender scene fps of the walk
const PU_SCALE = 1.857; // armature scale in every Blender scene: 1.85 m to the cap top
const PU_X = - 0.55, SEALER_X = 0.75;

// Blender (Z up) -> three (Y up): (x, y, z) -> (x, z, -y)
const C = new THREE.Matrix4().set( 1, 0, 0, 0, 0, 0, 1, 0, 0, - 1, 0, 0, 0, 0, 0, 1 );
const Cinv = C.clone().invert();
const blenderMatrix = ( rows ) => new THREE.Matrix4().set( ...rows.flat() );

// ------------------------------------------------------------------------------------------------ renderer + scene
RectAreaLightUniformsLib.init();
// Blender renders her with view AgX + look "AgX - Medium High Contrast" (OCIO: contrast 1.2 in AgX Log space).
// three's AgX has no looks: CustomToneMapping is three's AgX with that contrast applied in its log encoding,
// pivoted on middle grey (0.18), before the sigmoid. An approximation: Blender 5.2's AgX curve also differs.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
	'vec3 CustomToneMapping( vec3 color ) { return color; }', /* glsl */`
vec3 CustomToneMapping( vec3 color ) {
	const mat3 inset = mat3( vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ), vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ), vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 ) );
	const mat3 outset = mat3( vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ), vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ), vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 ) );
	const float minEv = - 12.47393, maxEv = 4.026069;
	const float pivot = ( - 2.473931 - minEv ) / ( maxEv - minEv ); // log2( 0.18 )
	color *= toneMappingExposure;
	color = inset * ( LINEAR_SRGB_TO_LINEAR_REC2020 * color );
	color = clamp( ( log2( max( color, 1e-10 ) ) - minEv ) / ( maxEv - minEv ), 0.0, 1.0 );
	color = clamp( ( color - pivot ) * 1.2 + pivot, 0.0, 1.0 ); // the look
	color = agxDefaultContrastApprox( color );
	color = pow( max( vec3( 0.0 ), outset * color ), vec3( 2.2 ) );
	return clamp( LINEAR_REC2020_TO_LINEAR_SRGB * color, 0.0, 1.0 );
}` );
const renderer = new THREE.WebGLRenderer( { antialias: true, powerPreference: 'high-performance' } );
renderer.setPixelRatio( Math.min( window.devicePixelRatio, 2 ) );
renderer.setSize( innerWidth, innerHeight );
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild( renderer.domElement );
const ps2 = createPS2( renderer ); // the PS2 render mode (ps2.js): materials, stencil shadows, low-res frame + post
const ascii = createAscii( renderer ); // the ASCII render mode (ascii.js): the Modern frame as a glyph grid
const silver3 = createSilver3( renderer, { ps2, query } ); // ?mat=original|silver3 (+ &s3post=1): the playground preset (silver3.js)
{ // ?mode=ascii knobs: &cell=6..16 &ramp=classic|blocks &glyphs=<custom ramp> &colour=green|amber|white|scene|twotone &bg=black|sky &edges=0|1
	const q = new URLSearchParams( location.search ), cell = Number( q.get( 'cell' ) );
	if ( cell >= 6 && cell <= 16 ) ASCII.cell = Math.round( cell );
	if ( q.get( 'ramp' ) in RAMPS ) ASCII.ramp = q.get( 'ramp' );
	if ( q.get( 'glyphs' ) ) Object.assign( ASCII, { ramp: 'custom', customRamp: q.get( 'glyphs' ) } );
	const colour = { green: 'green phosphor', amber: 'amber', white: 'white', scene: 'scene colour', twotone: 'two-tone sky' }[ q.get( 'colour' ) ];
	if ( colour ) ASCII.colour = colour;
	if ( BACKGROUNDS.includes( q.get( 'bg' ) ) ) ASCII.background = q.get( 'bg' );
	if ( q.has( 'edges' ) ) ASCII.edges = q.get( 'edges' ) !== '0';
}

const scene = new THREE.Scene();
const studioBackground = new THREE.Color( 0x1a1a1f );
scene.background = studioBackground;
const camera = new THREE.PerspectiveCamera( 30, innerWidth / innerHeight, 0.05, 100 );
const controls = new OrbitControls( camera, renderer.domElement );
controls.enableDamping = true;
controls.dampingFactor = 0.08;
let followLens = false; // the lens preset rides along with her drift until the view is dragged
let followSealer = false, cameraPresets = {}; // SEALER presets follow it the same way
controls.addEventListener( 'start', () => { followLens = followSealer = false; } );
const stage = new THREE.Group(); // both characters; the turntable spins this
scene.add( stage );
// the space jelly: ?jelly=lite (default: the hi-fi jelly, ~34 MB) | full (~145 MB) | old (jelly_v3.glb); see JELLY_HIFI.md
const JELLY_KIND = [ 'lite', 'full', 'old' ].includes( query.get( 'jelly' ) ) ? query.get( 'jelly' ) : 'lite';
const JELLY_FILL = 0.15; // hi-fi jelly in space: the fill light's radiance at 'jelly fill light' 1 (S.jellyFill)
const space = createSpace( renderer, { jelly: JELLY_KIND } ); // the space scene (space.js): sky, giant jelly, star + jelly lights
scene.add( space.group );

// ------------------------------------------------------------------------------------------------ studio set
function sweepGeometry( width = 40, depthFront = 12, radius = 1.8, wall = 14, back = - 2.6, seg = 48 ) {
	// profile in (z, y): flat floor from +depthFront to `back`, quarter circle up, then a wall
	const prof = [];
	for ( let i = 0; i <= 12; i ++ ) prof.push( [ depthFront + ( back - depthFront ) * i / 12, 0 ] );
	for ( let i = 1; i <= seg; i ++ ) {
		const a = ( i / seg ) * Math.PI / 2;
		prof.push( [ back - Math.sin( a ) * radius, radius - Math.cos( a ) * radius ] );
	}
	for ( let i = 1; i <= 8; i ++ ) prof.push( [ back - radius, radius + wall * i / 8 ] );
	const nx = 8, pos = [], idx = [];
	for ( const [ z, y ] of prof ) for ( let i = 0; i <= nx; i ++ ) pos.push( - width / 2 + width * i / nx, y, z );
	for ( let j = 0; j < prof.length - 1; j ++ ) for ( let i = 0; i < nx; i ++ ) {
		const a = j * ( nx + 1 ) + i, b = a + nx + 1;
		idx.push( a, a + 1, b, a + 1, b + 1, b ); // faces up / toward the camera
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
	g.setIndex( idx );
	g.computeVertexNormals();
	return g;
}
const floorMat = new THREE.MeshStandardMaterial( { color: 0x8a8a92, roughness: 0.55, metalness: 0 } );
const sweep = new THREE.Mesh( sweepGeometry(), floorMat );
sweep.receiveShadow = true;
scene.add( sweep );

// studio lights (default look): HDRI for reflections, a soft key that casts the shadow, a cool rim, an overhead softbox
const studio = new THREE.Group();
const key = new THREE.SpotLight( 0xfff4ea, 90, 0, THREE.MathUtils.degToRad( 32 ), 0.85, 2 );
key.position.set( 2.6, 4.6, 4.2 );
key.target.position.set( 0, 0.9, 0 );
key.castShadow = true;
key.shadow.mapSize.set( 2048, 2048 );
key.shadow.radius = 6;
key.shadow.bias = - 0.0002;
key.shadow.normalBias = 0.02;
key.shadow.camera.near = 2;
key.shadow.camera.far = 14;
const rim = new THREE.SpotLight( 0xc9d6ff, 60, 0, THREE.MathUtils.degToRad( 28 ), 0.9, 2 );
rim.position.set( - 3.2, 3.6, - 3.4 );
rim.target.position.set( 0, 1.1, 0 );
const softbox = new THREE.RectAreaLight( 0xffffff, 6, 3.2, 1.4 );
softbox.position.set( 0, 3.6, 2.6 );
softbox.lookAt( 0, 1.2, 0 );
studio.add( key, key.target, rim, rim.target, softbox );
scene.add( studio );
const lacquer = new THREE.Group(); // Blender lookdev lights, filled from assets/lookdev_*.json
scene.add( lacquer );

// ------------------------------------------------------------------------------------------------ face shader (PU Regions face layers)
const texLoader = new THREE.TextureLoader();
const faceTex = ( name ) => texLoader.loadAsync( `./assets/face/${name}.webp` ).then( ( t ) => {
	t.colorSpace = THREE.SRGBColorSpace;
	t.flipY = false; // glTF UV convention, like the GLB textures
	t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
	t.anisotropy = 8;
	return t;
} );
// Exactly the node chain of tripo_mat_01a24c56 (face_pass.py): straight-alpha layers mixed over the base colour in
// linear space, sampled at FaceProj (TEXCOORD_1) with CLIP extension; eyes 0 open 1 half 2 closed 3 wink L 4 wink R
// (wink L closes FaceProj u > 0.5); mouth 0 closed 1 A 2 O.
// The five layers are composited ("over" is associative) into one half-float texture whenever the expression changes,
// so the body shader samples one texture instead of five (WebGL has 16 texture units per shader).
const faceUniforms = {
	faceBase: { value: null }, faceEyesHalf: { value: null }, faceEyesClosed: { value: null }, faceMouthA: { value: null }, faceMouthO: { value: null },
	faceEyes: { value: 0 }, faceMouth: { value: 0 },
	encode: { value: 0 }, // 1: PS2 copy, premultiplied display-space values
};
const faceRT = new THREE.WebGLRenderTarget( 2048, 2048, {
	type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
	wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, depthBuffer: false,
} );
faceRT.texture.anisotropy = 8;
const faceComposite = new THREE.Mesh( new THREE.PlaneGeometry( 2, 2 ), new THREE.ShaderMaterial( {
	uniforms: faceUniforms, toneMapped: false, depthTest: false, depthWrite: false,
	vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
	fragmentShader: /* glsl */`
		uniform sampler2D faceBase, faceEyesHalf, faceEyesClosed, faceMouthA, faceMouthO;
		uniform float faceEyes, faceMouth, encode;
		varying vec2 vUv;
		float isState( float v, float s ) { return abs( v - s ) <= 0.25 ? 1.0 : 0.0; }
		vec4 acc = vec4( 0.0 ); // premultiplied colour, coverage
		void over( sampler2D t, float gate ) {
			vec4 l = texture2D( t, vUv );
			float a = l.a * gate;
			acc = vec4( acc.rgb * ( 1.0 - a ) + l.rgb * a, acc.a * ( 1.0 - a ) + a );
		}
		void main() {
			over( faceBase, 1.0 );
			over( faceEyesHalf, isState( faceEyes, 1.0 ) );
			float closedL = max( isState( faceEyes, 2.0 ), isState( faceEyes, 3.0 ) );
			float closedR = max( isState( faceEyes, 2.0 ), isState( faceEyes, 4.0 ) );
			over( faceEyesClosed, vUv.x > 0.5 ? closedL : closedR );
			over( faceMouthA, isState( faceMouth, 1.0 ) );
			over( faceMouthO, isState( faceMouth, 2.0 ) );
			if ( encode > 0.5 ) {
				vec3 s = acc.a > 0.0 ? acc.rgb / acc.a : vec3( 0.0 );
				acc.rgb = pow( s, vec3( 1.0 / 2.2 ) ) * acc.a;
			}
			gl_FragColor = acc;
		}`,
} ) );
const faceCam = new THREE.OrthographicCamera();
faceComposite.frustumCulled = false;
let faceState = '';
function updateFaceComposite() {
	const key = faceUniforms.faceEyes.value + '/' + faceUniforms.faceMouth.value + ( ps2.enabled ? '/ps2/' + PS2.faceSize : '' );
	if ( key === faceState || ! faceUniforms.faceBase.value ) return;
	faceState = key;
	const prev = renderer.getRenderTarget();
	faceUniforms.encode.value = 0;
	renderer.setRenderTarget( faceRT );
	renderer.render( faceComposite, faceCam );
	if ( ps2.enabled ) { // the PS2 face: same layers, composited at PS2.faceSize (512 by default) in 8 bits
		faceUniforms.encode.value = 1;
		renderer.setRenderTarget( ps2.faceRT );
		renderer.render( faceComposite, faceCam );
	}
	renderer.setRenderTarget( prev );
}
const FACE_PARS = /* glsl */`
	uniform sampler2D faceComp;
	varying vec2 vFaceUv;
	vec3 faceMix( vec3 c, vec2 uv ) {
		if ( any( lessThan( uv, vec2( 0.0 ) ) ) || any( greaterThan( uv, vec2( 1.0 ) ) ) ) return c; // CLIP
		vec4 f = texture2D( faceComp, uv );
		return c * ( 1.0 - f.a ) + f.rgb;
	}
`;
function patchFace( mat, seal ) {
	mat.defines = { ...( mat.defines || {} ), USE_UV1: '' }; // declares the uv1 attribute
	mat.onBeforeCompile = ( sh ) => {
		sh.uniforms.faceComp = { value: faceRT.texture };
		sh.vertexShader = sh.vertexShader
			.replace( '#include <common>', `#include <common>\nvarying vec2 vFaceUv;\n${seal ? 'attribute float sealFade;\nvarying float vSealFade;' : ''}` )
			.replace( '#include <uv_vertex>', `#include <uv_vertex>\nvFaceUv = uv1;\n${seal ? 'vSealFade = sealFade;' : ''}` );
		sh.fragmentShader = sh.fragmentShader
			.replace( '#include <common>', `#include <common>\n${FACE_PARS}\n${seal ? 'varying float vSealFade;' : ''}` )
			.replace( '#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb = faceMix( diffuseColor.rgb, vFaceUv );\n${seal ? 'diffuseColor.a *= vSealFade;' : ''}` );
	};
	mat.customProgramCacheKey = () => seal ? 'pu-face-seal' : 'pu-face';
	mat.needsUpdate = true;
}

// ------------------------------------------------------------------------------------------------ glasses lens
const LENS_HUES = { 'smoke brown (Shielding)': [ 1.0, 0.8, 0.6 ], 'blue-grey (Shield)': [ 0.78, 0.86, 1.0 ], 'neutral grey': [ 1, 1, 1 ] };
let lensMat = null;
function updateLens() {
	if ( ! lensMat ) return;
	// Blender's Shielding lens at tint 0.53 has base colour (0.221, 0.177, 0.133): hue (1, 0.8, 0.6) x exp(-2.85 t)
	// silver3 lights her face as display values ~5x below the AgX-mapped original: its lens tint is scaled down
	// (silver3.P.lensTint) so her painted eyes still read through the glasses
	const t = S.tint * ( S.mat === 'silver3' ? silver3.P.lensTint : 1 );
	const hue = LENS_HUES[ S.lensColour ], k = Math.exp( - 2.85 * t ), h = Math.min( 1, t / 0.3 );
	lensMat.color.setRGB( ...hue.map( ( c ) => ( 1 - h + h * c ) * k ) );
	ps2.setLens( lensMat.color );
}

// ------------------------------------------------------------------------------------------------ state + loading
const S = {
	walk: true, speed: 1, frame: 1, eyes: 'open', mouth: 'closed', blink: false,
	glasses: true, tint: 0.53, lensColour: 'smoke brown (Shielding)',
	turntable: false, turnSpeed: 0.35, camera: 'both', lighting: 'studio',
	exposure: 0, toneMapping: 'AgX Medium High Contrast', envIntensity: 1.0, sealer: true,
	elbow: 0, bindPose: false, elbowMorphsOff: false, // elbow bend in degrees on top of the walk; correctives on/off
	sealerDetail: 'web',
	mat: COMPARE ? 'original' : silver3.P.mat, // Material: 'original' | 'silver3' (?mat=silver3)
	mode: COMPARE ? 'Modern' : { modern: 'Modern', ascii: 'ASCII' }[ query.get( 'mode' )?.toLowerCase() ] ?? 'PS2', // ?mode=modern|ascii
	scene: COMPARE || query.get( 'scene' ) === 'studio' ? 'studio' : 'space', // ?scene=studio
	bellMode: 'transmission', jellyGlow: 1, jellyPlay: true, floatPose: true, drift: true, // space scene
	jellyLit: query.get( 'jellylit' ) === '1', // hi-fi jelly: lit by its own pink glow light too (off: the glow lights only the characters)
	// hi-fi jelly in space: a soft lavender fill (the locked studio's lamp colour) so it reads against the sky as it does in
	// the studio; 0 = lit by the star + sky only. ?jellyfill=<0..3>
	jellyFill: query.has( 'jellyfill' ) ? Number( query.get( 'jellyfill' ) ) || 0 : 1,
	lensReflect: 9, // space: lens env reflection x9 so the jelly reads in it (physically ~4 % at this angle)
	// SEALER: clip 'frozen' (keyed pose 1) / 'pose cycle' / 'float idle'; ?sealer=frozen|cycle|float
	sealerClip: { frozen: 'frozen', cycle: 'pose cycle', float: 'float idle' }[ query.get( 'sealer' ) ] ?? null, sealerSpeed: 1,
	// space sky (skies.js, see SKIES.md): ?sky=<id>, ?sky=flat&color=RRGGBB; nebula-teal is space.js's own built-in sky
	sky: SKIES.some( ( s ) => s.id === query.get( 'sky' ) ) ? query.get( 'sky' ) : DEFAULT_SKY,
	skyColor: normHex( query.get( 'color' ) ) ?? '#808080',
};
const SEALER_CLIP_FIXED = !! S.sealerClip;
if ( S.scene === 'space' ) {
	S.walk = false; // floating: the walk is off, a calm pose is held (floatPose)
	S.camera = 'space: pair + bell';
}
S.sealerClip ??= S.scene === 'space' ? 'float idle' : 'pose cycle';
const sealerAnim = createSealerAnim(); // sealer.js: SEALER clips + LED face
ps2.ledUniforms = sealerAnim.U;
let sealerT = 0;
const EYES = { open: 0, half: 1, closed: 2, 'wink L': 3, 'wink R': 4 };
const MOUTH = { closed: 0, A: 1, O: 2 };
const app = window.__app = { ready: null, loadMs: null, frameTimes: [], errors: [] };
addEventListener( 'error', ( e ) => app.errors.push( String( e.message ) ) );

let pu, puBody, puSeal, puSkeleton, mixer, walkAction, drivers = [], sealer, pmrem, envTex, lookdev = null;
let studioEnvPS2, spaceEnvPS2, spaceEnv; // PS2 sphere maps (studio HDRI / space cube capture), Modern space env
const gltfLoader = new GLTFLoader().setMeshoptDecoder( MeshoptDecoder ); // sealer_r8.glb is meshopt-compressed
const progress = {};
const track = ( name ) => ( e ) => {
	if ( e.lengthComputable ) progress[ name ] = e.loaded / e.total;
	statusEl.textContent = 'loading ' + Object.entries( progress ).map( ( [ k, v ] ) => `${k} ${Math.round( v * 100 )}%` ).join( ' · ' );
};

async function load() {
	const [ hdr, puGltf, sealerGltf, rig, ...faces ] = await Promise.all( [
		new HDRLoader().loadAsync( './assets/studio_small_08_2k.hdr' ),
		gltfLoader.loadAsync( './assets/porcelain_unit_v18.glb', track( 'Porcelain Unit' ) ),
		gltfLoader.loadAsync( './assets/sealer_r8_anim_v2.glb', track( 'SEALER' ) ).then( ( g ) => { g.scene.userData.animations = g.animations; return g; } ),
		fetch( './assets/pu_rig.json' ).then( ( r ) => r.json() ),
		...[ 'face_base', 'face_eyes_half', 'face_eyes_closed', 'face_mouth_a', 'face_mouth_o' ].map( faceTex ),
		COMPARE ? fetch( `./assets/lookdev_${COMPARE}.json` ).then( ( r ) => r.json() ).then( ( j ) => { lookdev = j; } ) : null,
		COMPARE ? null : space.load( gltfLoader, track( 'jelly' ) ),
	] );
	[ faceUniforms.faceBase.value, faceUniforms.faceEyesHalf.value, faceUniforms.faceEyesClosed.value, faceUniforms.faceMouthA.value, faceUniforms.faceMouthO.value ] = faces;
	if ( COMPARE ) {
		// Blender's lookdev world lights glossy rays with the HDRI at 0.8 and diffuse rays at 0.05 (Light Path mix):
		// scale the diffuse image-based light by their ratio in every shader (environmentIntensity = glossy strength)
		THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace(
			'iblIrradiance += getIBLIrradiance( geometryNormal );',
			`iblIrradiance += ${( lookdev.env_diffuse / lookdev.env_glossy ).toFixed( 5 )} * getIBLIrradiance( geometryNormal );` );
		const cyc = ( await gltfLoader.loadAsync( './assets/lookdev_cyc.glb' ) ).scene;
		cyc.traverse( ( o ) => { if ( o.isMesh ) o.receiveShadow = true; } );
		scene.add( cyc );
		if ( MASK ) cyc.visible = false;
	}

	pmrem = new THREE.PMREMGenerator( renderer );
	hdr.mapping = THREE.EquirectangularReflectionMapping;
	envTex = pmrem.fromEquirectangular( hdr ).texture;
	studioEnvPS2 = ps2.makeEnv( hdr ); // the PS2 chrome sphere map comes from the same HDRI
	ps2.setEnv( studioEnvPS2.texture );
	hdr.dispose();
	scene.environment = envTex;

	// --- Porcelain Unit
	pu = puGltf.scene;
	pu.scale.setScalar( PU_SCALE );
	pu.rotation.y = PU_YAW; // she faces +X in Blender (= +X here): -pi/2 turns her to the camera (+Z)
	pu.position.x = PU_X;
	stage.add( pu );
	pu.traverse( ( o ) => {
		if ( ! o.isMesh ) return;
		o.castShadow = o.receiveShadow = true;
		o.frustumCulled = false; // skinned bounds don't follow the walk
		const m = o.material;
		if ( m.name === 'PU_body' ) {
			puBody = o;
			puSkeleton = o.skeleton;
			patchFace( m, false );
		} else if ( m.name === 'PU_seal' ) {
			puSeal = o;
			o.geometry.setAttribute( 'sealFade', o.geometry.getAttribute( '_seal_fade' ) );
			m.transparent = true;
			m.depthWrite = false;
			o.castShadow = false; // Blender: visible_shadow = False
			o.renderOrder = 1;
			patchFace( m, true );
		} else if ( m.name === 'glasses_lens_web' ) {
			lensMat = m;
			m.thickness = 0;
			m.iridescence = 1; // Blender: thin film 260 nm, IOR 1.38 on the lens
			m.iridescenceIOR = rig.lens.thin_film_ior;
			m.iridescenceThicknessMinimum = m.iridescenceThicknessMaximum = rig.lens.thin_film_nm;
			o.castShadow = false; // Blender's lens is transparent to shadow rays
		}
	} );
	mixer = new THREE.AnimationMixer( pu );
	walkAction = mixer.clipAction( puGltf.animations.find( ( a ) => a.name === 'walk' ) );
	walkAction.play();
	drivers = rig.drivers.map( ( d ) => ( {
		...d, index: puBody.morphTargetDictionary[ d.key ],
		bones: [ ...d.d, ...d.u ].map( ( n ) => puSkeleton.getBoneByName( n ) ),
	} ) );
	updateLens();

	// --- SEALER R8 (animated: sealer.js)
	sealer = new THREE.Group();
	sealer.position.x = SEALER_X;
	sealer.rotation.y = SEALER_YAW;
	stage.add( sealer );
	placeSealer( sealerGltf.scene );
	const ROLES = { PU_body: 'body', PU_seal: 'seal', glasses_lens_web: 'lens' };
	ps2.prepare( pu, ( o ) => ROLES[ o.material.name ] );
	silver3.prepare( pu, ( o ) => ROLES[ ( o.userData.modernMat ?? o.material ).name ], ( m, role ) => patchFace( m, role === 'seal' ) );
	ps2.prepare( sweep, () => 'floor' );
	if ( ! COMPARE ) {
		ps2.prepare( space.group, ( o ) => o.userData.ps2Role );
		spaceEnv = builtInSpaceEnv = pmrem.fromEquirectangular( space.eqRT.texture ).texture; // until the first cube capture
		spaceEnvPS2 = ps2.makeEnv( space.eqRT.texture );
		if ( S.sky !== DEFAULT_SKY ) await setSky( S.sky ); // applyAll() below picks the lights / fog up
	}

	buildLacquerLights();
	if ( COMPARE ) setupCompare();
	applyAll();
	setCamera( COMPARE ? 'lookdev' : S.camera );
}

// SEALER faces +Y in Blender (-Z here): turn it to the camera and 23 degrees toward her; she turns 22 degrees toward it
const SEALER_YAW = Math.PI - 0.4, PU_YAW = - Math.PI / 2 + 0.38;
// stand the SEALER on the floor in its group: the export is in SEALER_root space, where the robot stands ~1.2 m off the origin
function placeSealer( mesh ) {
	sealer.clear();
	if ( ! mesh.userData.placeOffset && mesh.userData.sealerPlaceOffset ) { // v2: v1's floor offset, so the robot stands where it always did
		mesh.userData.placeOffset = new THREE.Vector3().fromArray( mesh.userData.sealerPlaceOffset );
	}
	if ( ! mesh.userData.placeOffset ) { // stand it on the floor by its pose-1 (bind) bounds, measured once
		mesh.position.set( 0, 0, 0 );
		const box = new THREE.Box3().setFromObject( mesh );
		mesh.userData.placeOffset = new THREE.Vector3( - ( box.min.x + box.max.x ) / 2, - box.min.y, - ( box.min.z + box.max.z ) / 2 );
	}
	mesh.position.copy( mesh.userData.placeOffset );
	sealer.add( mesh );
	mesh.traverse( ( o ) => {
		if ( ! o.isMesh ) return;
		o.castShadow = o.receiveShadow = true;
		if ( ! o.userData.modernMat && ! o.userData.sealerMat ) {
			o.material = Array.isArray( o.material ) ? o.material.map( sealerMaterial ) : sealerMaterial( o.material );
			o.userData.sealerMat = true;
		}
	} );
	sealerAnim.attach( mesh ); // clips + LED face material (no-op for the static full mesh)
	ps2.prepare( mesh, ( o ) => o.userData.ps2Role );
	silver3.prepare( mesh, ( o ) => o.userData.ps2Role ); // LED + visor keep theirs
	sealerAnim.play( S.sealerClip, S.sealerSpeed );
}
const SEALER_FILES = { web: './assets/sealer_r8_anim_v2.glb', full: './assets/sealer_r8_full.glb' }; // v2: gloves on a fitted finger skeleton (scripts/build_sealer_gloves_v2.py)
const sealerCache = {};
let sealerDetailCtl = null; // the "SEALER mesh" control, so a failed swap can put it back
async function setSealerDetail( which ) {
	statusEl.textContent = `loading SEALER (${which})…`;
	if ( ! sealerCache.web ) sealerCache.web = sealer.children[ 0 ];
	try {
		sealerCache[ which ] ??= await gltfLoader.loadAsync( SEALER_FILES[ which ] ).then( ( g ) => { g.scene.userData.animations = g.animations; return g.scene; } );
	} catch ( e ) { // the 22 MB full mesh is not part of the public repository
		statusEl.textContent = `SEALER: the "${ which }" mesh is not available in this build`;
		if ( which !== 'web' ) { S.sealerDetail = 'web'; sealerDetailCtl?.updateDisplay(); }
		return;
	}
	placeSealer( sealerCache[ which ] );
	statusEl.textContent = `SEALER: ${which} · ${app.stats().triangles.toLocaleString()} triangles drawn`;
}
function toPhysical( m ) {
	if ( m.isMeshPhysicalMaterial ) return m;
	const p = new THREE.MeshPhysicalMaterial();
	THREE.MeshStandardMaterial.prototype.copy.call( p, m );
	p.name = m.name;
	return p;
}
function sealerMaterial( m ) {
	// SEALER materials are constants measured from Blender's node graphs (export_sealer.py); finishes glTF can't carry are set here
	if ( /Nacre|Pearl/.test( m.name ) ) {
		m = toPhysical( m );
		m.iridescence = 1;
		m.iridescenceIOR = 1.45;
		m.iridescenceThicknessMinimum = 250;
		m.iridescenceThicknessMaximum = 650;
		m.clearcoat = Math.max( m.clearcoat, 0.8 );
		m.clearcoatRoughness = 0.04;
	} else if ( /Resin|Silicone/.test( m.name ) ) {
		m = toPhysical( m );
		m.transmission = 1;
		m.thickness = 0.01;
	}
	return m;
}

// Blender lookdev lights: area -> RectAreaLight (luminance W / (pi A)), point/spot -> W / (4 pi), sun -> strength
function buildLacquerLights() {
	lacquer.clear();
	if ( ! lookdev ) return;
	for ( const L of lookdev.lights ) {
		const m = C.clone().multiply( blenderMatrix( L.matrix ) );
		const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
		m.decompose( p, q, s );
		const col = new THREE.Color( ...L.color );
		let l;
		if ( L.type === 'AREA' ) {
			const w = L.size * s.x, h = ( L.shape === 'RECTANGLE' || L.shape === 'ELLIPSE' ? L.size_y : L.size ) * s.y;
			const area = ( L.shape === 'DISK' || L.shape === 'ELLIPSE' ? Math.PI / 4 : 1 ) * w * h;
			l = new THREE.RectAreaLight( col, L.energy / ( Math.PI * area ), w, h );
		} else if ( L.type === 'SUN' ) {
			l = new THREE.DirectionalLight( col, L.energy );
			l.target.position.copy( new THREE.Vector3( 0, 0, - 1 ).applyQuaternion( q ).add( p ) );
			lacquer.add( l.target );
		} else {
			l = L.type === 'SPOT' ? new THREE.SpotLight( col, L.energy / ( 4 * Math.PI ), 0, L.spot / 2, 0.5, 2 ) : new THREE.PointLight( col, L.energy / ( 4 * Math.PI ), 0, 2 );
			if ( L.type === 'SPOT' ) {
				l.target.position.copy( new THREE.Vector3( 0, 0, - 1 ).applyQuaternion( q ).add( p ) );
				lacquer.add( l.target );
			}
		}
		l.position.copy( p );
		l.quaternion.copy( q );
		l.name = L.name;
		lacquer.add( l );
	}
	// RectAreaLights cast no shadows: the strongest area light gives half its power to a soft shadow-casting spot
	// (a flat Lambertian emitter of power P has intensity P / pi along its normal)
	const strongest = lookdev.lights.map( ( L, i ) => [ L, lacquer.children.filter( ( c ) => c.isLight )[ i ] ] )
		.filter( ( [ L ] ) => L.type === 'AREA' ).sort( ( a, b ) => b[ 0 ].energy - a[ 0 ].energy )[ 0 ];
	if ( strongest ) {
		const [ L, rect ] = strongest;
		rect.intensity *= 0.5;
		const sp = new THREE.SpotLight( rect.color, 0.5 * L.energy / Math.PI, 0, THREE.MathUtils.degToRad( 70 ), 1, 2 );
		sp.position.copy( rect.position );
		sp.target.position.copy( new THREE.Vector3( 0, 0, - 1 ).applyQuaternion( rect.quaternion ).add( rect.position ) );
		sp.castShadow = true;
		sp.shadow.mapSize.set( 2048, 2048 );
		sp.shadow.radius = 10;
		sp.shadow.bias = - 0.0002;
		sp.shadow.normalBias = 0.02;
		sp.name = L.name + ' (shadow half)';
		lacquer.add( sp, sp.target );
	}
}

// ------------------------------------------------------------------------------------------------ Blender lookdev shot (compare mode)
function setupCompare() {
	S.sealer = false;
	S.walk = false;
	S.lighting = 'lacquer';
	S.camera = 'lookdev';
	S.frame = lookdev.frame;
	S.exposure = lookdev.view[ 2 ];
	S.envIntensity = lookdev.env_glossy;
	if ( lookdev.armature?.props ) {
		S.eyes = Object.keys( EYES ).find( ( k ) => EYES[ k ] === ( lookdev.armature.props.face_eyes ?? 0 ) );
		S.mouth = Object.keys( MOUTH ).find( ( k ) => MOUTH[ k ] === ( lookdev.armature.props.face_mouth ?? 0 ) );
	}
	// her armature's Blender world matrix (scale included) replaces the stage placement
	const m = C.clone().multiply( blenderMatrix( lookdev.armature.matrix ) ).multiply( Cinv );
	m.decompose( pu.position, pu.quaternion, pu.scale );
	sweep.visible = false; // the lookdev's own cyclorama is loaded instead
	scene.background = new THREE.Color( ...( lookdev.background ?? [ 0.02, 0.02, 0.025 ] ) ); // linear, like Blender's world colour
	if ( MASK ) {
		scene.overrideMaterial = new THREE.MeshBasicMaterial( { color: 0xffffff } );
		scene.background = new THREE.Color( 0x000000 );
		S.toneMapping = 'none';
	}
}

// ------------------------------------------------------------------------------------------------ cameras
function headPosition() {
	const v = new THREE.Vector3();
	puSkeleton.getBoneByName( 'Head' ).getWorldPosition( v );
	return v;
}
function setCamera( name ) {
	S.camera = name;
	if ( S.scene === 'space' ) {
		// she turns to the jelly for the lens shot (its reflection needs it in front of her) and leans back so the
		// mirror line comes out level with her face; else she faces the camera
		spaceYaw = PU_YAW;
		spacePitch = 0;
		floatCharacters( spaceT );
		if ( name === 'space: face + lens reflection' ) {
			// camera 50 degrees around from the bell (seen from her lens); she turns so the lens normal is the bisector,
			// so the bell's mirror image in the lens points straight at the camera (solved on the measured normal)
			const l = lensCentre(), j = space.bellCentre().sub( l ).normalize();
			lensView = j.clone().applyAxisAngle( _up, 0.87 );
			const n = j.add( lensView ).normalize();
			spaceYaw = Math.atan2( - n.z, n.x ); // first guess: her facing on the bisector, then refine on the lens itself
			spacePitch = THREE.MathUtils.clamp( Math.asin( n.y ) - HEAD_TILT, - 0.6, 1.0 );
			floatCharacters( spaceT );
			for ( let k = 0; k < 6; k ++ ) {
				poseElbows();
				stage.updateMatrixWorld( true );
				const N = lensNormal();
				if ( ! N ) break;
				spaceYaw += THREE.MathUtils.euclideanModulo( Math.atan2( - n.z, n.x ) - Math.atan2( - N.z, N.x ) + Math.PI, 2 * Math.PI ) - Math.PI;
				spacePitch = THREE.MathUtils.clamp( spacePitch + Math.asin( n.y ) - Math.asin( N.y ), - 0.6, 1.0 );
				floatCharacters( spaceT );
			}
		}
		poseElbows();
	}
	stage.updateMatrixWorld( true );
	const presets = cameraPresets = {
		both: () => [ 0.12, 1.1, 5.4, 0.12, 1.0, 0, 32 ],
		'full body (PU)': () => {
			if ( S.scene !== 'space' ) return [ PU_X + 0.05, 1.0, 4.2, PU_X, 0.93, 0, 30 ];
			const p = puSkeleton.getBoneByName( 'Hip' ).getWorldPosition( new THREE.Vector3() ); // floating: frame her where she is
			return [ p.x + 0.05, p.y + 0.05, p.z + 4.4, p.x, p.y, p.z, 30 ];
		},
		'face (PU)': () => {
			const h = headPosition();
			return [ h.x, h.y + 0.12, h.z + 1.05, h.x, h.y + 0.07, h.z, 24 ];
		},
		'face close-up (PU)': () => {
			const h = headPosition();
			return [ h.x, h.y + 0.05, h.z + 0.62, h.x, h.y + 0.03, h.z, 22 ];
		},
		'candid (dressing room)': () => {
			const h = headPosition();
			return [ PU_X - 1.35, 1.32, 2.15, ( h.x + SEALER_X ) / 2 - 0.15, h.y - 0.25, 0, 40 ];
		},
		// space scene (bell 30 m across, its top ~38 m up and 46 m back; the characters float around the origin)
		'space: wide': () => [ - 6, 0.5, 9, 10, 13, - 34, 60 ],
		'space: pair + bell': () => [ - 1.0, 0.0, 3.8, 1.6, 3.4, - 6, 55 ],
		'space: under tentacles': () => [ 17, - 42, - 34, 22, 27, - 42, 62 ],
		'full body (SEALER)': () => { // from the front of its body (its group's facing; the head turns), centred under its face
			const h = sealerAnim.ledWorldPosition();
			if ( ! h ) return [ SEALER_X, 1.0, 4.4, SEALER_X, 0.95, 0, 32 ];
			const n = new THREE.Vector3( 0, 0, - 1 ).applyQuaternion( sealer.getWorldQuaternion( new THREE.Quaternion() ) );
			n.y = 0;
			n.normalize();
			const c = h.clone().add( new THREE.Vector3( 0, - 0.78, 0 ) );
			const p = c.clone().addScaledVector( n, 4.6 ).add( new THREE.Vector3( 0, 0.15, 0 ) );
			return [ p.x, p.y, p.z, c.x, c.y, c.z, 32 ];
		},
		'SEALER visor': () => { // its LED face from the front, wherever the clip has put its head
			const h = sealerAnim.ledWorldPosition(), n = sealerAnim.ledWorldNormal();
			if ( ! h ) return [ SEALER_X, 1.7, 1.2, SEALER_X, 1.6, 0, 26 ];
			const p = h.clone().addScaledVector( n, 0.55 ).add( new THREE.Vector3( 0, 0.03, 0 ) );
			return [ p.x, p.y, p.z, h.x, h.y - 0.01, h.z, 26 ];
		},
		'space: face + lens reflection': () => {
			const l = lensCentre(), p = l.clone().addScaledVector( lensView, 0.6 );
			return [ p.x, p.y, p.z, l.x, l.y, l.z, 24 ];
		},
		lookdev: () => {
			const m = C.clone().multiply( blenderMatrix( lookdev.camera.matrix ) );
			const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
			m.decompose( p, q, s );
			const [ rw, rh ] = lookdev.res;
			const [ sw, sh, fit ] = lookdev.camera.sensor;
			const vertFit = fit === 'VERTICAL' || ( fit === 'AUTO' && rh > rw );
			const half = ( fit === 'AUTO' ? sw : vertFit ? sh : sw ) / 2;
			const vfov = vertFit ? 2 * Math.atan( half / lookdev.camera.lens ) : 2 * Math.atan( ( half / lookdev.camera.lens ) * rh / rw );
			const target = new THREE.Vector3( 0, 0, - 1 ).applyQuaternion( q ).multiplyScalar( 3 ).add( p );
			return [ p.x, p.y, p.z, target.x, target.y, target.z, THREE.MathUtils.radToDeg( vfov ) ];
		},
	};
	const [ x, y, z, tx, ty, tz, fov ] = presets[ name ]();
	followLens = name === 'space: face + lens reflection';
	followSealer = name === 'SEALER visor' || name === 'full body (SEALER)';
	camera.position.set( x, y, z );
	controls.target.set( tx, ty, tz );
	camera.fov = fov;
	camera.updateProjectionMatrix();
	controls.update();
}

// ------------------------------------------------------------------------------------------------ apply state
const TONE = { 'AgX Medium High Contrast': THREE.CustomToneMapping, AgX: THREE.AgXToneMapping, 'ACES Filmic': THREE.ACESFilmicToneMapping, Neutral: THREE.NeutralToneMapping, none: THREE.NoToneMapping };
function applyAll() {
	renderer.toneMapping = TONE[ S.toneMapping ];
	renderer.toneMappingExposure = Math.pow( 2, S.exposure );
	scene.environmentIntensity = S.envIntensity;
	faceUniforms.faceEyes.value = EYES[ S.eyes ];
	faceUniforms.faceMouth.value = MOUTH[ S.mouth ];
	walkAction.paused = false;
	if ( ! S.walk ) mixer.setTime( ( S.frame - 1 ) / FPS );
	pu.getObjectByName( 'glasses' ).visible = S.glasses;
	sealer.visible = S.sealer;
	applyScene();
	sealerAnim.play( S.sealerClip, S.sealerSpeed ); // after applyScene: a scene switch picks the scene's clip
	updateLens();
	silver3.set( { mat: S.mat } ); // before applyMode: it swaps the Modern / PS2 twins that applyMode picks from
	applyMode();
	ascii.setTint2( PS2_FOG[ S.scene ].fogColour ); // two-tone ASCII: the current sky's colour (preset fog colour)
}

// ------------------------------------------------------------------------------------------------ scenes: studio / space
// PS2 fog is per scene (studio: the sweep's haze; space: a faint purple haze far out); user tweaks are kept per scene
const PS2_FOG = { studio: { fogColour: PS2.fogColour, fogNear: PS2.fogNear, fogFar: PS2.fogFar }, space: { fogColour: '#120a1e', fogNear: 60, fogFar: 700 } };
let sceneApplied = null, spaceYaw = PU_YAW, spacePitch = 0, spaceT = 0, captureAt = 0;
const HEAD_TILT = THREE.MathUtils.degToRad( 13 ); // the floating pose tips her head back (spine 4 + neck 9 degrees)
const _up = new THREE.Vector3( 0, 1, 0 );
let lensView = new THREE.Vector3( 0, 0, 1 );
// the lens's outward normal where the camera's line of sight hits it (raycast; the lens is a two-sided shell, so
// averaged normals cancel), world space
let lensMesh = null;
const _rc = new THREE.Raycaster();
function lensNormal() {
	if ( ! lensMesh ) pu.traverse( ( o ) => { if ( o.material === lensMat || o.userData.modernMat === lensMat ) lensMesh = o; } );
	const l = lensCentre(), from = l.clone().addScaledVector( lensView, 0.6 );
	_rc.set( from, l.sub( from ).normalize() );
	const hit = _rc.intersectObject( lensMesh, false )[ 0 ];
	if ( ! hit ) return null;
	const N = hit.face.normal.clone().transformDirection( lensMesh.matrixWorld );
	return N.dot( _rc.ray.direction ) > 0 ? N.negate() : N;
}
function lensCentre() {
	pu.updateMatrixWorld( true );
	return new THREE.Box3().setFromObject( pu.getObjectByName( 'glasses' ) ).getCenter( new THREE.Vector3() );
}
// ------------------------------------------------------------------------------------------------ sky presets (skies.js)
// A preset is a drop-in material for space.dome (so the cube capture and the PS2 uDisplay switch keep working) plus its
// key / ambient / optional fill lights, PMREM environment, PS2 sphere-map source, PS2 Gouraud lights and PS2 fog.
// nebula-teal is space.js's built-in sky, used as created (pixel-identical to before the presets).
let skyPreset = null, builtInSpaceEnv = null, skyToken = 0;
const skyFill = new THREE.DirectionalLight( 0xffffff, 0 ); // a preset's optional second light (eclipse)
skyFill.visible = false; // not counted as a light unless a preset uses it
space.group.add( skyFill, skyFill.target );
const creditEl = document.getElementById( 'credit' );
async function setSky( id ) {
	const token = ++ skyToken;
	const next = id === DEFAULT_SKY ? null : await buildSky( renderer, id, { color: S.skyColor } );
	if ( token !== skyToken ) { next?.dispose(); return; } // a newer pick won
	const old = skyPreset;
	skyPreset = next;
	S.sky = id;
	if ( next ) space.dome.material = next.material;
	else space.restoreSky();
	applySkyLights();
	old?.dispose();
}
async function applySky( id ) {
	await setSky( id );
	applyAll(); // uDisplay, environment, PS2 lights / fog for the current scene and mode
}
function applySkyLights() {
	const k = skyPreset;
	if ( k ) {
		space.sun.position.copy( k.keyLightDir ).multiplyScalar( 50 );
		space.sun.color.copy( k.keyLightColor );
		space.sun.intensity = k.keyIntensity;
		space.ambient.color.copy( k.ambient.sky );
		space.ambient.groundColor.copy( k.ambient.ground );
		space.ambient.intensity = k.ambient.intensity;
		const { keyDir, key, sky, ground } = k.ps2Lights; // the jelly fill (space.lights.fill / fillDir) stays
		Object.assign( space.lights, { keyDir, key, sky, ground } );
		spaceEnv = k.environment; // until the next cube capture
		spaceEnvPS2 = ps2.makeEnv( k.equirect, spaceEnvPS2 );
	} else { // the built-in sky (restoreSky() put its dome / lights back)
		spaceEnv = builtInSpaceEnv;
		spaceEnvPS2 = ps2.makeEnv( space.eqRT.texture, spaceEnvPS2 );
	}
	skyFill.visible = !! k?.fill;
	if ( k?.fill ) {
		skyFill.intensity = k.fill.intensity;
		skyFill.position.copy( k.fill.dir ).multiplyScalar( 50 );
		skyFill.color.copy( k.fill.color );
	}
	PS2_FOG.space.fogColour = k ? k.fogColor : space.builtIn.fog;
	if ( sceneApplied === 'space' ) PS2.fogColour = PS2_FOG.space.fogColour;
	captureAt = 0;
	creditEl.textContent = S.scene === 'space' ? k?.credit ?? '' : '';
}
function applyScene() {
	const sp = S.scene === 'space' && !! space.jelly;
	if ( sceneApplied !== S.scene ) {
		if ( sceneApplied ) {
			PS2_FOG[ sceneApplied ] = { fogColour: PS2.fogColour, fogNear: PS2.fogNear, fogFar: PS2.fogFar };
			S.walk = ! sp;
			if ( ! SEALER_CLIP_FIXED ) S.sealerClip = sp ? 'float idle' : 'pose cycle';
			if ( ! sp ) mixer.setTime( ( S.frame - 1 ) / FPS );
		}
		Object.assign( PS2, PS2_FOG[ S.scene ] );
		const leavingSpace = sceneApplied === 'space' && ! sp;
		sceneApplied = S.scene;
		if ( leavingSpace ) { // back on the floor
			stage.position.set( 0, 0, 0 );
			pu.position.set( PU_X, 0, 0 );
			pu.rotation.set( 0, PU_YAW, 0 );
			sealer.position.set( SEALER_X, 0, 0 );
			sealer.rotation.set( 0, SEALER_YAW, 0 );
		}
		captureAt = 0;
	}
	space.group.visible = sp;
	creditEl.textContent = sp ? skyPreset?.credit ?? '' : ''; // an image sky's licence credit, only while it is on screen
	if ( ! COMPARE ) {
		sweep.visible = ! sp;
		scene.background = sp ? null : studioBackground;
	}
	studio.visible = ! sp && S.lighting === 'studio';
	lacquer.visible = ! sp && S.lighting === 'lacquer';
	scene.environment = sp ? spaceEnv : envTex;
	if ( sp ) space.setJellyEnv( spaceEnv );
	if ( space.hifi ) {
		space.hifi.pointLights = S.jellyLit ? 1 : 0; space.hifi.glow = S.jellyGlow;
		const k = S.jellyFill * JELLY_FILL;
		space.hifi.setFill( 0.72 * k, 0.71 * k, k );
	}
	ps2.setEnv( sp ? spaceEnvPS2.texture : studioEnvPS2.texture );
	ps2.shadowsAllowed = ! sp; // nothing to cast on in space
	ps2.setLights( sp ? space.lights : undefined );
	camera.far = sp ? 3000 : 100;
	camera.updateProjectionMatrix();
	space.dome.material.uniforms.uDisplay.value = S.mode === 'PS2' ? 1 : 0;
	space.uGlow.value = S.jellyGlow;
	ps2.G.uJellyCore.value = 0.35 * S.jellyGlow;
	ps2.G.uJellyRim.value = 1.1 * S.jellyGlow;
	ps2.G.uLensGlint.value = sp ? 0.3 * S.lensReflect / 3 : 0.3;
	space.glow.intensity = 900 * S.jellyGlow;
	if ( space.bellMode !== S.bellMode ) space.setBellMode( S.bellMode );
	if ( lensMat ) lensMat.envMapIntensity = sp ? S.lensReflect : 1;
	space.jellyPlay = S.jellyPlay;
}
// zero-g: the pair drifts and bobs, she hovers with a slow sway, the SEALER tumbles slowly about its middle
const PU_PIVOT = new THREE.Vector3( 0, 0.95, 0 ), SEALER_PIVOT = new THREE.Vector3( 0, 0.8, 0 ), _p = new THREE.Vector3();
function floatCharacters( t ) {
	const a = S.drift ? 1 : 0;
	stage.position.set( 0, 0.6 + a * Math.sin( t * 0.21 ) * 0.18, 0 );
	pu.rotation.set( a * Math.sin( t * 0.23 ) * 0.05, spaceYaw + a * Math.sin( t * 0.11 ) * 0.1, spacePitch + 0.05 + a * Math.sin( t * 0.19 ) * 0.06, 'YXZ' );
	pu.position.set( PU_X + a * Math.sin( t * 0.17 ) * 0.06, a * Math.sin( t * 0.29 ) * 0.1, a * Math.sin( t * 0.13 ) * 0.08 );
	pu.position.add( PU_PIVOT ).sub( _p.copy( PU_PIVOT ).applyQuaternion( pu.quaternion ) ); // turn about her middle
	sealer.rotation.set( 0.2 + a * Math.sin( t * 0.05 ) * 0.25, SEALER_YAW + a * Math.sin( t * 0.06 ) * 0.3, 0.15 + a * t * 0.03, 'YXZ' );
	sealer.position.set( SEALER_X + 0.1 + a * Math.sin( t * 0.15 + 1 ) * 0.08, 0.45 + a * Math.sin( t * 0.25 + 1 ) * 0.12, - 0.4 + a * Math.sin( t * 0.12 ) * 0.1 );
	sealer.position.add( SEALER_PIVOT ).sub( _p.copy( SEALER_PIVOT ).applyQuaternion( sealer.quaternion ) );
}
// a calm floating pose on the bind pose: each bone swung toward a direction in her frame (x forward, y up, z her
// right), small angles well inside the rig's range, breathing slowly; the elbow / arm correctives follow (drivers)
const FLOAT_POSE = [
	[ 'Spine02', 'NeckTwist01', [ - 1, 0.2, 0 ], 4, 1 ],
	[ 'NeckTwist01', 'Head', [ - 1, 0, 0 ], 9, 2 ],
	[ 'L_Upperarm', 'L_Forearm', [ 0.3, - 0.5, - 1 ], 22, 3 ],
	[ 'R_Upperarm', 'R_Forearm', [ 0.3, - 0.5, 1 ], 18, 3 ],
	[ 'L_Forearm', 'L_Hand', [ 1, 0.4, 0 ], 34, 4 ],
	[ 'R_Forearm', 'R_Hand', [ 1, 0.4, 0 ], 26, 4 ],
	[ 'L_Thigh', 'L_Calf', [ 1, 0, 0 ], 16, 2 ],
	[ 'R_Thigh', 'R_Calf', [ 1, 0, 0 ], 5, 2 ],
	[ 'L_Calf', 'L_Foot', [ - 1, 0, 0 ], 36, 3 ],
	[ 'R_Calf', 'R_Foot', [ - 1, 0, 0 ], 20, 3 ],
	[ 'L_Foot', 'L_ToeBase', [ 0, - 1, 0 ], 22, 0 ],
	[ 'R_Foot', 'R_ToeBase', [ 0, - 1, 0 ], 22, 0 ],
];
const _w = new THREE.Vector3(), _axis = new THREE.Vector3(), _pq = new THREE.Quaternion(), _rq = new THREE.Quaternion();
function floatPose( t ) {
	FLOAT_POSE.forEach( ( [ bn, en, dir, deg, breathe ], i ) => {
		const bone = puSkeleton.getBoneByName( bn ), end = puSkeleton.getBoneByName( en );
		const b = bone.getWorldPosition( _a ), e = end.getWorldPosition( _b ).sub( b ).normalize();
		_w.set( dir[ 0 ], dir[ 1 ], - dir[ 2 ] ).transformDirection( pu.matrixWorld ); // her right = -Z of the GLB
		_axis.crossVectors( e, _w );
		if ( _axis.lengthSq() < 1e-10 ) return;
		_axis.normalize();
		const ang = Math.min( THREE.MathUtils.degToRad( deg + breathe * Math.sin( t * 0.5 + i ) ), e.angleTo( _w ) );
		bone.parent.getWorldQuaternion( _pq );
		_rq.setFromAxisAngle( _axis, ang ).premultiply( _pq.clone().invert() ).multiply( _pq ); // world rotation -> parent space
		bone.quaternion.premultiply( _rq );
		bone.updateMatrixWorld( true );
	} );
}

// Modern (PBR, the Blender match), PS2 (ps2.js) or ASCII (ascii.js: the Modern frame as glyphs)
function applyMode() {
	const on = S.mode === 'PS2';
	if ( ps2.enabled !== on ) faceState = '';
	ps2.enabled = on;
	ps2.apply();
	ps2.applyTo( scene );
	space.setMode( ps2 ); // the hi-fi jelly's own PS2 look
	ascii.enabled = S.mode === 'ASCII';
	ascii.apply();
	renderer.shadowMap.enabled = ! on; // PS2 mode draws planar stencil shadows instead
	document.body.classList.toggle( 'ps2', on );
	updateAspect();
}
function updateAspect() {
	camera.aspect = ps2.enabled ? ps2.cameraAspect() : innerWidth / innerHeight;
	camera.updateProjectionMatrix();
}
// Modern in space with the hi-fi jelly: the scene renders linear into a half-float target and AgX is applied once, so the
// jelly's transparent layers multiply and add in linear light (as in Blender); the studio renders straight to the screen
const hdrRT = new THREE.WebGLRenderTarget( 1, 1, { type: THREE.HalfFloatType, samples: 4 } );
const present = new THREE.Mesh( new THREE.PlaneGeometry( 2, 2 ), new THREE.ShaderMaterial( {
	uniforms: { t: { value: hdrRT.texture } }, depthWrite: false, depthTest: false,
	vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
	// silver3 surfaces (silver3.js) carry alpha < 0 here: they are not tone-mapped (the playground renders them without)
	fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main() { vec4 s = texture2D( t, vUv ); gl_FragColor = s;\n#include <tonemapping_fragment>\nif ( s.a < 0.0 ) gl_FragColor.rgb = mix( gl_FragColor.rgb, s.rgb, min( - s.a, 1.0 ) );\n#include <colorspace_fragment>\n}',
} ) );
present.frustumCulled = false;
const presentScene = new THREE.Scene().add( present ), presentCam = new THREE.OrthographicCamera( - 1, 1, 1, - 1, 0, 1 ), _dbs = new THREE.Vector2();
function renderFrame() {
	if ( ps2.enabled ) ps2.render( scene, camera );
	else if ( ascii.enabled ) ascii.render( scene, camera );
	else if ( space.hifi && space.group.visible ) {
		renderer.getDrawingBufferSize( _dbs );
		if ( hdrRT.width !== _dbs.x || hdrRT.height !== _dbs.y ) hdrRT.setSize( _dbs.x, _dbs.y );
		renderer.setRenderTarget( hdrRT );
		silver3.mark( true );
		renderer.render( scene, camera );
		silver3.mark( false );
		renderer.setRenderTarget( null );
		renderer.render( presentScene, presentCam );
	} else {
		renderer.setRenderTarget( null );
		renderer.render( scene, camera );
	}
	// the silver3 post grade on the finished frame (off unless chosen); in PS2 only on the picture, the bars stay black
	silver3.post( FREEZE_T ?? performance.now() / 1000, ps2.enabled ? ps2.rect : null );
}

// elbow / arm correctives: Blender drivers (smoothstep of a bone-distance ratio) evaluated on the posed skeleton
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
// optional pose on top of the clip: bind pose (Blender rest) and/or both forearms bent about their local X axis,
// the hinge Blender's elbow correctives were built for; the sign that bends the elbow is found once at load
const _q = new THREE.Quaternion(), _x = new THREE.Vector3( 1, 0, 0 );
let elbowSign = 0;
function poseElbows() {
	const floating = S.scene === 'space' && S.floatPose && ! S.walk && !! space.jelly;
	if ( S.bindPose || floating ) puSkeleton.pose();
	if ( floating ) floatPose( spaceT );
	if ( ! S.elbow ) return;
	if ( ! elbowSign ) {
		const dr = drivers.find( ( d ) => d.key === 'RIG_L_elbow_bend' ), fa = puSkeleton.getBoneByName( 'L_Forearm' );
		const trial = ( s ) => {
			const q0 = fa.quaternion.clone();
			fa.quaternion.multiply( _q.setFromAxisAngle( _x, s * Math.PI / 2 ) );
			pu.updateMatrixWorld( true );
			const v = dr.bones.map( ( b ) => b.getWorldPosition( new THREE.Vector3() ) );
			fa.quaternion.copy( q0 );
			return v[ 0 ].distanceTo( v[ 1 ] ); // shoulder-hand distance: the bend shortens it
		};
		elbowSign = trial( 1 ) < trial( - 1 ) ? 1 : - 1;
	}
	for ( const n of [ 'L_Forearm', 'R_Forearm' ] ) puSkeleton.getBoneByName( n ).quaternion.multiply( _q.setFromAxisAngle( _x, elbowSign * THREE.MathUtils.degToRad( S.elbow ) ) );
}
function updateDrivers() {
	for ( const dr of drivers ) {
		const [ d0, d1, u0, u1 ] = dr.bones;
		const d = d0.getWorldPosition( _a ).distanceTo( d1.getWorldPosition( _b ) );
		const u = u0.getWorldPosition( _c ).distanceTo( u1.getWorldPosition( _d ) );
		const s = THREE.MathUtils.clamp( ( dr.c - d / u ) / dr.w, 0, 1 );
		puBody.morphTargetInfluences[ dr.index ] = S.elbowMorphsOff ? 0 : s * s * ( 3 - 2 * s );
	}
}

// demo blink over the walk, as face_pass.py --demo-blink keys it: open to 9, half 10, closed 11-12, half 13, open 14+
function blinkEyes( t ) {
	const f = 1 + Math.floor( ( t * FPS ) % 28 );
	return f === 10 || f === 13 ? 1 : f === 11 || f === 12 ? 2 : 0;
}

// ------------------------------------------------------------------------------------------------ loop
const timer = new THREE.Timer();
let last = performance.now(), pending = 0, nextFrameAt = 0;
function tick() {
	timer.update();
	pending += Math.min( timer.getDelta(), 0.1 );
	if ( ps2.enabled && PS2.cap30 ) { // PS2: 30 fps cap, paced on a 1/30 s grid so the average is exactly 30
		const now = performance.now();
		if ( now < nextFrameAt - 2 ) return;
		nextFrameAt = Math.max( nextFrameAt + 1000 / 30, now - 1000 / 30 );
	}
	const dt = Math.min( pending, 0.1 );
	pending = 0;
	const now = performance.now();
	app.frameTimes.push( now - last );
	if ( app.frameTimes.length > 240 ) app.frameTimes.shift();
	last = now;
	advance( FREEZE_T === null ? dt : 0 );
}
// one frame of everything (also driven directly by app.step for frame-exact video capture)
function advance( dt ) {
	if ( S.walk ) mixer.update( dt * S.speed );
	else mixer.setTime( ( S.frame - 1 ) / FPS );
	if ( space.group.visible ) {
		spaceT += dt;
		space.update( dt, spaceT, camera );
		floatCharacters( spaceT );
	}
	poseElbows();
	sealerT += dt;
	sealerAnim.update( dt, sealerT );
	if ( S.blink ) faceUniforms.faceEyes.value = blinkEyes( walkAction.time );
	updateFaceComposite();
	if ( S.turntable ) stage.rotation.y += dt * S.turnSpeed;
	stage.updateMatrixWorld( true );
	if ( space.group.visible ) {
		const h = headPosition();
		ps2.G.uFillDir.value.copy( space.glow.position ).sub( h ).normalize(); // PS2: the jelly as a second light
		if ( spaceT >= captureAt ) { // twice a second: env with the jelly in it, from her head (lens / lacquer / chrome)
			captureAt = spaceT + 0.5;
			space.capture( scene, h, [ stage ], ps2 );
			spaceEnv = space.envFromCube( pmrem );
			scene.environment = spaceEnv;
		}
	}
	updateDrivers();
	if ( followLens && space.group.visible ) {
		const l = lensCentre();
		camera.position.copy( l ).addScaledVector( lensView, 0.6 );
		controls.target.copy( l );
	}
	if ( followSealer ) { // SEALER presets ride along with its clip / drift until the view is dragged
		const [ x, y, z, tx, ty, tz ] = cameraPresets[ S.camera ]();
		camera.position.set( x, y, z );
		controls.target.set( tx, ty, tz );
	}
	controls.update();
	app.beforeRender?.( dt ); // story.html (story.js): its camera + in-scene type, after the controls, before the render
	// PS2 in space: the sphere map is re-made every frame for the current view from the latest cube capture (one
	// 256 x 256 pass), so her lens / the chrome reflect the jelly where it is
	if ( space.group.visible && ps2.enabled ) {
		camera.updateMatrixWorld();
		ps2.makeEnv( space.cubeRT.texture, spaceEnvPS2, camera );
	}
	renderFrame();
}

addEventListener( 'resize', () => {
	renderer.setSize( innerWidth, innerHeight );
	if ( pu ) applyMode();
	else updateAspect();
} );

// ------------------------------------------------------------------------------------------------ UI
function buildGui() {
	const gui = new GUI( { title: 'Porcelain Unit × SEALER' } );
	gui.add( S, 'mode', [ 'PS2', 'Modern', 'ASCII' ] ).name( 'Mode' ).onChange( applyAll ).listen();
	if ( ! COMPARE ) silver3.gui( gui, ( v ) => { S.mat = v; applyAll(); } );
	if ( ! COMPARE ) {
		gui.add( S, 'scene', [ 'space', 'studio' ] ).name( 'Scene' ).onChange( () => {
			applyAll();
			setCamera( S.scene === 'space' ? 'space: pair + bell' : 'both' );
		} ).listen();
		const sp = gui.addFolder( 'Space' );
		if ( ! space.hifi ) sp.add( S, 'bellMode', [ 'transmission', 'glow (additive)' ] ).name( 'bell (Modern)' ).onChange( applyAll ).listen();
		sp.add( { jelly: JELLY_KIND }, 'jelly', { 'hi-fi lite (34 MB)': 'lite', 'hi-fi full (145 MB)': 'full', 'old GLB (24 MB)': 'old' } ).name( 'jelly (reloads)' ).onChange( ( v ) => {
			const u = new URL( location.href );
			u.searchParams.set( 'jelly', v );
			location.href = u.href;
		} );
		sp.add( S, 'jellyGlow', 0, 3, 0.05 ).name( 'jelly glow' ).onChange( applyAll ).listen();
		if ( space.hifi ) sp.add( S, 'jellyLit' ).name( 'glow light on the jelly' ).onChange( applyAll ).listen();
		if ( space.hifi ) sp.add( S, 'jellyFill', 0, 3, 0.05 ).name( 'jelly fill light' ).onChange( applyAll ).listen();
		sp.add( S, 'jellyPlay' ).name( 'jelly loop' ).onChange( applyAll ).listen();
		sp.add( S, 'floatPose' ).name( 'floating pose' ).listen();
		sp.add( S, 'drift' ).name( 'drift + tumble' ).listen();
		sp.add( S, 'lensReflect', 0, 12, 0.5 ).name( 'lens reflection ×' ).onChange( applyAll ).listen();
		sp.add( S, 'sky', Object.fromEntries( SKIES.map( ( s ) => [ s.label, s.id ] ) ) ).name( 'sky' ).onChange( applySky ).listen();
		const recolour = () => { // flat: recoloured in place (re-bakes its environment only); other skies switch to flat
			if ( S.sky !== 'flat' ) return applySky( 'flat' );
			skyPreset.setColor( S.skyColor );
			applySkyLights();
			applyAll();
		};
		sp.addColor( S, 'skyColor' ).name( 'flat colour' ).onChange( recolour ).listen();
		const sw = sp.addFolder( 'flat colour swatches' ).close();
		for ( const [ name, hex ] of Object.entries( FLAT_SWATCHES ) ) sw.add( { [ name ]: () => { S.skyColor = hex; recolour(); } }, name ).name( `${ name } ${ hex }` );
	}
	if ( ! COMPARE ) {
		const a = gui.addFolder( 'ASCII' ).close();
		const on = () => ascii.apply();
		a.add( ASCII, 'cell', 6, 16, 1 ).name( 'cell size (px)' ).onChange( on ).listen();
		a.add( ASCII, 'ramp', Object.keys( RAMPS ) ).name( 'ramp' ).onChange( on ).listen();
		a.add( ASCII, 'customRamp' ).name( 'custom ramp (dark → light)' ).onFinishChange( on );
		a.add( ASCII, 'edges' ).name( 'edges / | \\ _' ).onChange( on ).listen();
		a.add( ASCII, 'edgeThreshold', 0.02, 1, 0.01 ).name( 'edge threshold' ).onChange( on ).listen();
		a.add( ASCII, 'edgeVotes', 0.05, 0.6, 0.01 ).name( 'edge votes (share of cell)' ).onChange( on ).listen();
		a.add( ASCII, 'colour', COLOUR_MODES ).name( 'colour' ).onChange( on ).listen();
		a.add( ASCII, 'background', BACKGROUNDS ).name( 'background' ).onChange( on ).listen();
		a.add( ASCII, 'skyDim', 0, 1, 0.01 ).name( 'sky background dim' ).onChange( on ).listen();
		a.add( ASCII, 'contrast', 0.5, 3, 0.01 ).name( 'contrast' ).onChange( on ).listen();
		a.add( ASCII, 'gamma', 0.3, 2.5, 0.01 ).name( 'gamma' ).onChange( on ).listen();
		a.add( ASCII, 'brightness', 0.2, 2.5, 0.01 ).name( 'glyph brightness' ).onChange( on ).listen();
		a.add( ASCII, 'peaks', 0, 1, 0.01 ).name( 'highlights (cell max)' ).onChange( on ).listen();
		a.add( ASCII, 'skyGlyphs', 0, 1, 0.01 ).name( 'sky glyph density' ).onChange( on ).listen();
		a.add( ASCII, 'scanlines', 0, 0.6, 0.01 ).name( 'CRT scanlines' ).onChange( on ).listen();
		a.add( ASCII, 'vignette', 0, 1, 0.01 ).name( 'vignette' ).onChange( on ).listen();
	}
	const p = gui.addFolder( 'PS2' );
	const ps2Apply = () => applyMode();
	p.add( PS2, 'resolution', Object.keys( RESOLUTIONS ) ).onChange( ps2Apply ).listen();
	p.add( PS2, 'aspect43' ).name( '4:3 (NTSC) frame' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'soft', 0, 1, 0.05 ).name( 'soft upscale' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'colourDepth', Object.keys( COLOUR_DEPTHS ) ).name( 'colour depth' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'dither', 0, 2, 0.05 ).onChange( ps2Apply ).listen();
	p.add( PS2, 'crush', 0, 1, 0.05 ).name( 'gamut crush' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'texSize', [ 64, 128, 256, 512, 1024 ] ).name( 'texture size' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'faceSize', [ 256, 512, 1024 ] ).name( 'face texture' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'mipBias', 0, 4, 0.25 ).name( 'mip bias (mush)' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'fog' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'fogNear', 0, 200, 0.5 ).name( 'fog near' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'fogFar', 1, 1000, 0.5 ).name( 'fog far' ).onChange( ps2Apply ).listen();
	p.addColor( PS2, 'fogColour' ).name( 'fog colour' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'glow', 0, 1.5, 0.05 ).onChange( ps2Apply ).listen();
	p.add( PS2, 'glowThreshold', 0.3, 1, 0.01 ).name( 'glow threshold' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'interlace', INTERLACE ).onChange( ps2Apply ).listen();
	p.add( PS2, 'interlaceAmount', 0, 0.5, 0.01 ).name( 'interlace amount' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'vignette', 0, 1, 0.05 ).onChange( ps2Apply ).listen();
	p.add( PS2, 'chrome', 0, 2, 0.05 ).onChange( ps2Apply ).listen();
	p.add( PS2, 'key', 0, 2, 0.05 ).name( 'key light' ).onChange( ps2Apply ).listen();
	p.add( PS2, 'ambient', 0, 2, 0.05 ).onChange( ps2Apply ).listen();
	p.add( PS2, 'shadows', [ 'stencil', 'off' ] ).onChange( ps2Apply ).listen();
	p.add( PS2, 'cap30' ).name( '30 fps cap' ).listen();
	const a = gui.addFolder( 'Walk' );
	a.add( S, 'walk' ).name( 'play walk' ).onChange( applyAll ).listen();
	a.add( S, 'speed', 0, 2, 0.05 );
	a.add( S, 'frame', 1, 29, 1 ).name( 'frame (paused)' ).onChange( () => { S.walk = false; applyAll(); } ).listen();
	a.add( S, 'elbow', 0, 120, 1 ).name( 'bend elbows °' ).listen();
	a.add( S, 'elbowMorphsOff' ).name( 'correctives off' ).listen();
	const e = gui.addFolder( 'Expression' );
	e.add( S, 'eyes', Object.keys( EYES ) ).onChange( () => { S.blink = false; applyAll(); } ).listen();
	e.add( S, 'mouth', Object.keys( MOUTH ) ).onChange( applyAll ).listen();
	e.add( S, 'blink' ).name( 'blink over walk' ).onChange( applyAll ).listen();
	const g = gui.addFolder( 'Glasses' );
	g.add( S, 'glasses' ).name( 'show' ).onChange( applyAll ).listen();
	g.add( S, 'tint', 0, 1, 0.01 ).onChange( updateLens ).listen();
	g.add( S, 'lensColour', Object.keys( LENS_HUES ) ).name( 'lens colour' ).onChange( updateLens ).listen();
	const v = gui.addFolder( 'View' );
	const SPACE_CAMS = COMPARE ? [] : [ 'space: wide', 'space: pair + bell', 'space: under tentacles', 'space: face + lens reflection' ];
	v.add( S, 'camera', [ ...SPACE_CAMS, 'both', 'full body (PU)', 'face (PU)', 'face close-up (PU)', 'full body (SEALER)', 'SEALER visor', 'candid (dressing room)', ...( COMPARE ? [ 'lookdev' ] : [] ) ] ).onChange( setCamera ).listen();
	v.add( S, 'turntable' ).listen();
	v.add( S, 'turnSpeed', - 1.5, 1.5, 0.05 ).name( 'turn speed' );
	v.add( S, 'sealer' ).name( 'show SEALER' ).onChange( applyAll ).listen();
	sealerDetailCtl = v.add( S, 'sealerDetail', [ 'web', 'full' ] ).name( 'SEALER mesh' ).onChange( setSealerDetail );
	const sf = gui.addFolder( 'SEALER' );
	sf.add( S, 'sealerClip', [ 'frozen', 'pose cycle', 'float idle' ] ).name( 'clip' ).onChange( applyAll ).listen();
	sf.add( S, 'sealerSpeed', 0, 3, 0.05 ).name( 'speed' ).onChange( applyAll ).listen();
	sf.add( sealerAnim.S, 'expression', LED_EXPRESSIONS ).name( 'face (LED)' ).listen();
	sf.add( sealerAnim.S, 'anim', LED_ANIMS ).name( 'face animation' ).listen();
	sf.add( sealerAnim.S, 'text' ).name( 'marquee text' ).listen();
	sf.add( sealerAnim.S, 'strength', 0, 60, 0.5 ).name( 'LED emission' ).listen();
	sf.add( sealerAnim.S, 'pulse', 0, 1, 0.05 ).name( 'emission pulse' ).listen();
	const l = gui.addFolder( 'Light (Modern)' );
	l.add( S, 'exposure', - 3, 3, 0.05 ).onChange( applyAll ).listen();
	l.add( S, 'toneMapping', Object.keys( TONE ) ).name( 'tone mapping' ).onChange( applyAll ).listen();
	l.add( S, 'envIntensity', 0, 3, 0.05 ).name( 'HDRI strength' ).onChange( applyAll ).listen();
	l.add( S, 'lighting', COMPARE ? [ 'studio', 'lacquer' ] : [ 'studio' ] ).onChange( applyAll ).listen();
	if ( SHOT ) gui.hide();
	return gui;
}

// test hook for the headless checks (tools/shoot.mjs)
app.set = ( patch ) => {
	const { ps2: pp, sealerFace, ...rest } = patch;
	Object.assign( S, rest );
	if ( pp ) Object.assign( PS2, pp );
	if ( sealerFace ) Object.assign( sealerAnim.S, sealerFace );
	applyAll();
	if ( patch.camera ) setCamera( patch.camera );
};
app.silver3 = silver3; // silver3.set( { post, tint, ... } ), silver3.info()
// SEALER hooks for the checks: clip time (s) and a still frame at a clip time
app.sealerTime = () => sealerAnim.time();
app.sealerAt = ( t ) => { sealerAnim.setTime( t ); };
app.sealerSeam = () => sealerAnim.seam();
// sky preset (+ flat colour) for the checks; resolves when it is built and applied
app.sky = async ( id, color ) => { if ( color ) S.skyColor = normHex( color ) ?? S.skyColor; await applySky( id ); return skyPreset?.buildMs ?? 0; };
// one frame of everything at a fixed dt, rendered, with the live loop paused (frame-exact video capture)
app.step = ( dt ) => { renderer.setAnimationLoop( null ); advance( dt ); };
app.resume = () => renderer.setAnimationLoop( tick );
app.fps = () => {
	const t = app.frameTimes.slice( 30 );
	return t.length ? 1000 / ( t.reduce( ( x, y ) => x + y, 0 ) / t.length ) : null;
};
app.stats = () => ps2.enabled ? { mode: 'PS2', ...ps2.sceneInfo, internal: ps2.internalSize() } : ascii.enabled ? { mode: 'ASCII', ...ascii.grid, cellPx: ascii.U.uCell.value } : { mode: 'Modern', calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries };
// ASCII knobs for the checks (same names as the GUI folder's: ascii.js P)
app.ascii = ( patch ) => { Object.assign( ASCII, patch ); ascii.apply(); return { ...ASCII }; };
// GPU-bound frame time: n synchronous frames (walk advancing), each finished with a 1-pixel readback
app.bench = ( n = 120 ) => {
	renderer.setAnimationLoop( null );
	const gl = renderer.getContext(), px = new Uint8Array( 4 );
	const t0 = performance.now();
	for ( let i = 0; i < n; i ++ ) {
		mixer.update( 1 / FPS );
		sealerT += 1 / 30;
		sealerAnim.update( 1 / 30, sealerT );
		if ( space.group.visible ) {
			spaceT += 1 / 30;
			space.update( 1 / 30, spaceT, camera );
			floatCharacters( spaceT );
			poseElbows();
		}
		stage.updateMatrixWorld( true );
		updateDrivers();
		renderFrame();
		gl.readPixels( 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px );
	}
	const ms = ( performance.now() - t0 ) / n;
	renderer.setAnimationLoop( tick );
	return { msPerFrame: ms, fps: 1000 / ms, width: renderer.domElement.width, height: renderer.domElement.height };
};
app.sealerDetail = ( which ) => { S.sealerDetail = which; return setSealerDetail( which ); };
app.internals = () => ( { THREE, scene, camera, renderer, space, pu, lensMat, ps2, S, stage, sealer, sealerAnim, controls } ); // headless checks / console / story.js
app.walkTime = () => walkAction.time;
app.morphs = () => Object.fromEntries( drivers.map( ( d ) => [ d.key, puBody.morphTargetInfluences[ d.index ] ] ) );
app.scene = () => ( S.scene === 'space' && space.group.visible ? 'space' : 'studio' );
app.jellyTime = () => ( space.jelly ? space.jellyTime : null );
app.jellyKind = () => space.jellyKind; // the tier actually loaded (full / old fall back to lite when not shipped)
// jelly loop seam: frame 192 -> frame 1 (the wrap) against frame 1 -> 2, on the morph-blended positions as three
// evaluates them (every 4th vertex, jelly metres)
app.jellySeam = () => {
	if ( space.hifi ) return { hifi: space.hifi.tier, note: 'driver frames wrap cyclically (frame 192 blends to frame 1): closed by construction, see JELLY_HIFI.md' };
	const act = space.action, mx = act.getMixer(), was = act.time;
	const at = ( time, mesh, idx ) => {
		act.time = time;
		mx.update( 0 );
		const g = mesh.geometry, base = g.attributes.position, tg = g.morphAttributes.position, w = mesh.morphTargetInfluences;
		const out = new Float32Array( idx.length * 3 ), v = new THREE.Vector3();
		idx.forEach( ( i, k ) => {
			v.fromBufferAttribute( base, i );
			for ( let t = 0; t < tg.length; t ++ ) v.addScaledVector( _c.fromBufferAttribute( tg[ t ], i ), w[ t ] );
			v.applyMatrix4( mesh.matrix );
			out.set( [ v.x, v.y, v.z ], k * 3 );
		} );
		return out;
	};
	const res = {};
	space.jelly.traverse( ( o ) => {
		if ( ! o.isMesh ) return;
		const idx = [];
		for ( let i = 0; i < o.geometry.attributes.position.count; i += 4 ) idx.push( i );
		const f192 = at( 191 / 24, o, idx ), f1 = at( 0, o, idx ), f2 = at( 1 / 24, o, idx ), end = at( 8 - 1e-6, o, idx );
		const d = ( a, b ) => { let s = 0, m = 0; for ( let k = 0; k < a.length; k += 3 ) { const x = Math.hypot( a[ k ] - b[ k ], a[ k + 1 ] - b[ k + 1 ], a[ k + 2 ] - b[ k + 2 ] ); s += x; m = Math.max( m, x ); } return [ s / ( a.length / 3 ) * 1000, m * 1000 ]; };
		const [ seam, seamMax ] = d( f192, f1 ), [ step, stepMax ] = d( f1, f2 ), [ wrap ] = d( end, f1 );
		res[ o.name ] = { seamMeanMm: seam, seamMaxMm: seamMax, stepMeanMm: step, stepMaxMm: stepMax, ratio: seam / step, endVsStartMm: wrap };
	} );
	act.time = was;
	mx.update( 0 );
	return res;
};
// bind pose + both forearms bent: the same test export_pu.py measures in Blender (driver values there: 0.9618 / 0.9582)
app.elbowCheck = async ( deg = 100 ) => {
	app.set( { walk: false, bindPose: true, elbow: deg } );
	await new Promise( ( r ) => setTimeout( r, 150 ) ); // a few rendered frames, also under the 30 fps cap
	return app.morphs();
};

app.ready = load().then( () => {
	buildGui();
	if ( FREEZE_T !== null ) { // all clocks to t, then held: floats, jelly loop, SEALER clip, LED face, PS2 field
		spaceT = sealerT = FREEZE_T;
		if ( space.jelly ) space.jellyTime = FREEZE_T;
		const sc = sealerAnim.actions[ { 'pose cycle': 'pose_cycle', 'float idle': 'float_idle' }[ S.sealerClip ] ];
		if ( sc ) sealerAnim.setTime( FREEZE_T % sc.getClip().duration );
		ps2.freezeField = true;
	}
	renderer.setAnimationLoop( tick );
	return new Promise( ( r ) => requestAnimationFrame( () => requestAnimationFrame( r ) ) );
} ).then( () => {
	app.loadMs = Math.round( performance.now() );
	statusEl.textContent = `loaded in ${( app.loadMs / 1000 ).toFixed( 2 )} s · drag to orbit`;
	return app.loadMs;
} ).catch( ( err ) => {
	console.error( err );
	statusEl.textContent = 'load failed: ' + err.message;
	throw err;
} );
