// Sky lab: the space scene (both characters floating, the giant jelly) with a sky preset dropdown (skies.js), Modern /
// PS2 and three cameras. Reuses space.js (jelly, star + jelly lights, cube capture) and ps2.js as they are; main.js
// runs the app on import, so the few pieces of it needed here (face base layer, lens, SEALER materials, the floating
// pose and its correctives, the AgX look) are copied below, trimmed. See SKIES.md.
//   http://localhost:5178/sky_lab.html?sky=<id>&mode=modern|ps2&cam=wide|pair|face[&t=<s> freezes time][&shot]
//   flat colour: ?sky=flat&color=RRGGBB
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import GUI from 'lil-gui';
import { createPS2, P as PS2 } from './ps2.js';
import { createSpace } from './space.js';
import { SKIES, SKY_IDS, DEFAULT_SKY, FLAT_SWATCHES, normHex, buildSky } from './skies.js';

const query = new URLSearchParams( location.search );
const SHOT = query.has( 'shot' );
if ( SHOT ) document.body.classList.add( 'shot' );
const statusEl = document.getElementById( 'status' ), creditEl = document.getElementById( 'credit' );
const PU_SCALE = 1.857, PU_X = - 0.55, SEALER_X = 0.75;
const SEALER_YAW = Math.PI - 0.4, PU_YAW = - Math.PI / 2 + 0.38;
const S = {
	sky: SKY_IDS.includes( query.get( 'sky' ) ) ? query.get( 'sky' ) : DEFAULT_SKY,
	mode: query.get( 'mode' )?.toLowerCase() === 'ps2' ? 'PS2' : 'Modern',
	camera: [ 'wide', 'pair', 'face' ].includes( query.get( 'cam' ) ) ? query.get( 'cam' ) : 'pair',
	drift: true, freeze: query.has( 't' ), t: Number( query.get( 't' ) ?? 0 ), exposure: 0, jellyGlow: 1,
	color: normHex( query.get( 'color' ) ) ?? '#808080', // the flat preset's colour
};
const lab = window.__lab = { ready: null, loadMs: null, errors: [], skyIds: SKY_IDS, sky: null };
addEventListener( 'error', ( e ) => lab.errors.push( String( e.message ) ) );

// ------------------------------------------------------------------------------------------------ renderer (as main.js)
// main.js's "AgX - Medium High Contrast" (three's AgX + contrast 1.2 in log space), copied
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
	'vec3 CustomToneMapping( vec3 color ) { return color; }', /* glsl */`
vec3 CustomToneMapping( vec3 color ) {
	const mat3 inset = mat3( vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ), vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ), vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 ) );
	const mat3 outset = mat3( vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ), vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ), vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 ) );
	const float minEv = - 12.47393, maxEv = 4.026069;
	const float pivot = ( - 2.473931 - minEv ) / ( maxEv - minEv );
	color *= toneMappingExposure;
	color = inset * ( LINEAR_SRGB_TO_LINEAR_REC2020 * color );
	color = clamp( ( log2( max( color, 1e-10 ) ) - minEv ) / ( maxEv - minEv ), 0.0, 1.0 );
	color = clamp( ( color - pivot ) * 1.2 + pivot, 0.0, 1.0 );
	color = agxDefaultContrastApprox( color );
	color = pow( max( vec3( 0.0 ), outset * color ), vec3( 2.2 ) );
	return clamp( LINEAR_REC2020_TO_LINEAR_SRGB * color, 0.0, 1.0 );
}` );
const renderer = new THREE.WebGLRenderer( { antialias: true, powerPreference: 'high-performance' } );
renderer.setPixelRatio( Math.min( window.devicePixelRatio, 2 ) );
renderer.setSize( innerWidth, innerHeight );
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.CustomToneMapping;
document.body.appendChild( renderer.domElement );
const ps2 = createPS2( renderer );
ps2.shadowsAllowed = false; // nothing to cast on in space
const pmrem = new THREE.PMREMGenerator( renderer );

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera( 55, innerWidth / innerHeight, 0.05, 3000 );
const controls = new OrbitControls( camera, renderer.domElement );
controls.enableDamping = true;
controls.dampingFactor = 0.08;
const stage = new THREE.Group();
scene.add( stage );
const space = createSpace( renderer );
space.group.visible = true;
scene.add( space.group );
const fillLight = new THREE.DirectionalLight( 0xffffff, 0 ); // a sky's optional second light (skies.js `fill`)
scene.add( fillLight, fillLight.target );

// ------------------------------------------------------------------------------------------------ face (base layer only: eyes open, mouth closed)
const faceRT = new THREE.WebGLRenderTarget( 2048, 2048, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false } );
faceRT.texture.anisotropy = 8;
function compositeFace( base ) { // straight alpha -> premultiplied (Modern, linear) and the PS2 8-bit display-space copy
	const mat = new THREE.ShaderMaterial( {
		uniforms: { t: { value: base }, encode: { value: 0 } }, toneMapped: false, depthTest: false, depthWrite: false,
		vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
		fragmentShader: `uniform sampler2D t; uniform float encode; varying vec2 vUv;
			void main() { vec4 l = texture2D( t, vUv ); gl_FragColor = vec4( ( encode > 0.5 ? pow( l.rgb, vec3( 1.0 / 2.2 ) ) : l.rgb ) * l.a, l.a ); }`,
	} );
	const q = new THREE.Mesh( new THREE.PlaneGeometry( 2, 2 ), mat );
	q.frustumCulled = false;
	const cam = new THREE.OrthographicCamera();
	renderer.setRenderTarget( faceRT );
	renderer.render( q, cam );
	mat.uniforms.encode.value = 1;
	renderer.setRenderTarget( ps2.faceRT );
	renderer.render( q, cam );
	renderer.setRenderTarget( null );
	mat.dispose();
	q.geometry.dispose();
}
function patchFace( mat, seal ) { // main.js patchFace, unchanged
	mat.defines = { ...( mat.defines || {} ), USE_UV1: '' };
	mat.onBeforeCompile = ( sh ) => {
		sh.uniforms.faceComp = { value: faceRT.texture };
		sh.vertexShader = sh.vertexShader
			.replace( '#include <common>', `#include <common>\nvarying vec2 vFaceUv;\n${seal ? 'attribute float sealFade;\nvarying float vSealFade;' : ''}` )
			.replace( '#include <uv_vertex>', `#include <uv_vertex>\nvFaceUv = uv1;\n${seal ? 'vSealFade = sealFade;' : ''}` );
		sh.fragmentShader = sh.fragmentShader
			.replace( '#include <common>', `#include <common>
				uniform sampler2D faceComp; varying vec2 vFaceUv;
				vec3 faceMix( vec3 c, vec2 uv ) {
					if ( any( lessThan( uv, vec2( 0.0 ) ) ) || any( greaterThan( uv, vec2( 1.0 ) ) ) ) return c;
					vec4 f = texture2D( faceComp, uv ); return c * ( 1.0 - f.a ) + f.rgb;
				}
				${seal ? 'varying float vSealFade;' : ''}` )
			.replace( '#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb = faceMix( diffuseColor.rgb, vFaceUv );\n${seal ? 'diffuseColor.a *= vSealFade;' : ''}` );
	};
	mat.customProgramCacheKey = () => seal ? 'pu-face-seal' : 'pu-face';
	mat.needsUpdate = true;
}

// ------------------------------------------------------------------------------------------------ SEALER materials (main.js)
function toPhysical( m ) {
	if ( m.isMeshPhysicalMaterial ) return m;
	const p = new THREE.MeshPhysicalMaterial();
	THREE.MeshStandardMaterial.prototype.copy.call( p, m );
	p.name = m.name;
	return p;
}
function sealerMaterial( m ) {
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

// ------------------------------------------------------------------------------------------------ load
let pu, puBody, puSkeleton, sealer, lensMat, drivers = [];
const gltfLoader = new GLTFLoader().setMeshoptDecoder( MeshoptDecoder );
async function load() {
	const faceLoad = new THREE.TextureLoader().loadAsync( './assets/face/face_base.webp' ).then( ( t ) => {
		t.colorSpace = THREE.SRGBColorSpace;
		t.flipY = false;
		return t;
	} );
	const [ puGltf, sealerGltf, rig, faceBase ] = await Promise.all( [
		gltfLoader.loadAsync( './assets/porcelain_unit_v18.glb' ),
		gltfLoader.loadAsync( './assets/sealer_r8.glb' ),
		fetch( './assets/pu_rig.json' ).then( ( r ) => r.json() ),
		faceLoad,
		space.load( gltfLoader ),
	] );
	compositeFace( faceBase );
	faceBase.dispose();

	pu = puGltf.scene;
	pu.scale.setScalar( PU_SCALE );
	stage.add( pu );
	pu.traverse( ( o ) => {
		if ( ! o.isMesh ) return;
		o.frustumCulled = false;
		const m = o.material;
		if ( m.name === 'PU_body' ) {
			puBody = o;
			puSkeleton = o.skeleton;
			patchFace( m, false );
		} else if ( m.name === 'PU_seal' ) {
			o.geometry.setAttribute( 'sealFade', o.geometry.getAttribute( '_seal_fade' ) );
			m.transparent = true;
			m.depthWrite = false;
			o.renderOrder = 1;
			patchFace( m, true );
		} else if ( m.name === 'glasses_lens_web' ) {
			lensMat = m;
			m.thickness = 0;
			m.iridescence = 1;
			m.iridescenceIOR = rig.lens.thin_film_ior;
			m.iridescenceThicknessMinimum = m.iridescenceThicknessMaximum = rig.lens.thin_film_nm;
			// main.js's default lens: smoke brown (1, 0.8, 0.6) x exp(-2.85 x tint 0.53); env reflection x9 in space
			const k = Math.exp( - 2.85 * 0.53 );
			m.color.setRGB( k, 0.8 * k, 0.6 * k );
			m.envMapIntensity = 9;
		}
	} );
	drivers = rig.drivers.map( ( d ) => ( { ...d, index: puBody.morphTargetDictionary[ d.key ], bones: [ ...d.d, ...d.u ].map( ( n ) => puSkeleton.getBoneByName( n ) ) } ) );

	sealer = new THREE.Group();
	stage.add( sealer );
	const mesh = sealerGltf.scene;
	const box = new THREE.Box3().setFromObject( mesh );
	mesh.position.set( - ( box.min.x + box.max.x ) / 2, - box.min.y, - ( box.min.z + box.max.z ) / 2 );
	sealer.add( mesh );
	mesh.traverse( ( o ) => { if ( o.isMesh ) o.material = Array.isArray( o.material ) ? o.material.map( sealerMaterial ) : sealerMaterial( o.material ); } );

	const ROLES = { PU_body: 'body', PU_seal: 'seal', glasses_lens_web: 'lens' };
	ps2.prepare( pu, ( o ) => ROLES[ o.material.name ] );
	ps2.prepare( mesh );
	ps2.prepare( space.group, ( o ) => o.userData.ps2Role );
	ps2.setLens( lensMat.color );
	// main.js applyScene() values for space
	ps2.G.uJellyCore.value = 0.35 * S.jellyGlow;
	ps2.G.uJellyRim.value = 1.1 * S.jellyGlow;
	ps2.G.uLensGlint.value = 0.3 * 9 / 3;

	await setSky( S.sky );
	applyMode();
	floatAll( S.t );
	setCamera( S.camera );
}

// ------------------------------------------------------------------------------------------------ zero-g (main.js floatCharacters / floatPose / correctives)
const PU_PIVOT = new THREE.Vector3( 0, 0.95, 0 ), SEALER_PIVOT = new THREE.Vector3( 0, 0.8, 0 ), _p = new THREE.Vector3();
function floatCharacters( t ) {
	const a = S.drift ? 1 : 0;
	stage.position.set( 0, 0.6 + a * Math.sin( t * 0.21 ) * 0.18, 0 );
	pu.rotation.set( a * Math.sin( t * 0.23 ) * 0.05, PU_YAW + a * Math.sin( t * 0.11 ) * 0.1, 0.05 + a * Math.sin( t * 0.19 ) * 0.06, 'YXZ' );
	pu.position.set( PU_X + a * Math.sin( t * 0.17 ) * 0.06, a * Math.sin( t * 0.29 ) * 0.1, a * Math.sin( t * 0.13 ) * 0.08 );
	pu.position.add( PU_PIVOT ).sub( _p.copy( PU_PIVOT ).applyQuaternion( pu.quaternion ) );
	sealer.rotation.set( 0.2 + a * Math.sin( t * 0.05 ) * 0.25, SEALER_YAW + a * Math.sin( t * 0.06 ) * 0.3, 0.15 + a * t * 0.03, 'YXZ' );
	sealer.position.set( SEALER_X + 0.1 + a * Math.sin( t * 0.15 + 1 ) * 0.08, 0.45 + a * Math.sin( t * 0.25 + 1 ) * 0.12, - 0.4 + a * Math.sin( t * 0.12 ) * 0.1 );
	sealer.position.add( SEALER_PIVOT ).sub( _p.copy( SEALER_PIVOT ).applyQuaternion( sealer.quaternion ) );
}
const FLOAT_POSE = [
	[ 'Spine02', 'NeckTwist01', [ - 1, 0.2, 0 ], 4, 1 ], [ 'NeckTwist01', 'Head', [ - 1, 0, 0 ], 9, 2 ],
	[ 'L_Upperarm', 'L_Forearm', [ 0.3, - 0.5, - 1 ], 22, 3 ], [ 'R_Upperarm', 'R_Forearm', [ 0.3, - 0.5, 1 ], 18, 3 ],
	[ 'L_Forearm', 'L_Hand', [ 1, 0.4, 0 ], 34, 4 ], [ 'R_Forearm', 'R_Hand', [ 1, 0.4, 0 ], 26, 4 ],
	[ 'L_Thigh', 'L_Calf', [ 1, 0, 0 ], 16, 2 ], [ 'R_Thigh', 'R_Calf', [ 1, 0, 0 ], 5, 2 ],
	[ 'L_Calf', 'L_Foot', [ - 1, 0, 0 ], 36, 3 ], [ 'R_Calf', 'R_Foot', [ - 1, 0, 0 ], 20, 3 ],
	[ 'L_Foot', 'L_ToeBase', [ 0, - 1, 0 ], 22, 0 ], [ 'R_Foot', 'R_ToeBase', [ 0, - 1, 0 ], 22, 0 ],
];
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _w = new THREE.Vector3(), _axis = new THREE.Vector3(), _pq = new THREE.Quaternion(), _rq = new THREE.Quaternion();
function floatPose( t ) {
	puSkeleton.pose();
	FLOAT_POSE.forEach( ( [ bn, en, dir, deg, breathe ], i ) => {
		const bone = puSkeleton.getBoneByName( bn ), end = puSkeleton.getBoneByName( en );
		const b = bone.getWorldPosition( _a ), e = end.getWorldPosition( _b ).sub( b ).normalize();
		_w.set( dir[ 0 ], dir[ 1 ], - dir[ 2 ] ).transformDirection( pu.matrixWorld );
		_axis.crossVectors( e, _w );
		if ( _axis.lengthSq() < 1e-10 ) return;
		_axis.normalize();
		const ang = Math.min( THREE.MathUtils.degToRad( deg + breathe * Math.sin( t * 0.5 + i ) ), e.angleTo( _w ) );
		bone.parent.getWorldQuaternion( _pq );
		_rq.setFromAxisAngle( _axis, ang ).premultiply( _pq.clone().invert() ).multiply( _pq );
		bone.quaternion.premultiply( _rq );
		bone.updateMatrixWorld( true );
	} );
}
function updateDrivers() {
	for ( const dr of drivers ) {
		const [ d0, d1, u0, u1 ] = dr.bones;
		const s = THREE.MathUtils.clamp( ( dr.c - d0.getWorldPosition( _a ).distanceTo( d1.getWorldPosition( _b ) ) / u0.getWorldPosition( _c ).distanceTo( u1.getWorldPosition( _d ) ) ) / dr.w, 0, 1 );
		puBody.morphTargetInfluences[ dr.index ] = s * s * ( 3 - 2 * s );
	}
}
function floatAll( t ) {
	floatCharacters( t );
	stage.updateMatrixWorld( true );
	floatPose( t );
	stage.updateMatrixWorld( true );
	updateDrivers();
}
const headPosition = () => puSkeleton.getBoneByName( 'Head' ).getWorldPosition( new THREE.Vector3() );

// ------------------------------------------------------------------------------------------------ cameras (main.js space presets)
const CAMERAS = {
	wide: () => [ - 6, 0.5, 9, 10, 13, - 34, 60 ], // the jelly dwarfing them
	pair: () => [ - 1.0, 0.0, 3.8, 1.6, 3.4, - 6, 55 ], // the pair, the bell behind and above
	face: () => { const h = headPosition(); return [ h.x, h.y + 0.12, h.z + 1.05, h.x, h.y + 0.07, h.z, 24 ]; },
};
function setCamera( name ) {
	S.camera = name;
	const [ x, y, z, tx, ty, tz, fov ] = CAMERAS[ name ]();
	camera.position.set( x, y, z );
	controls.target.set( tx, ty, tz );
	camera.fov = fov;
	camera.updateProjectionMatrix();
	controls.update();
	captureAt = 0;
}

// ------------------------------------------------------------------------------------------------ sky + mode
let sky = null, ps2Env = null, captureAt = 0, skyToken = 0;
async function setSky( id ) {
	const token = ++ skyToken;
	statusEl.textContent = `building sky ${id}…`;
	const next = await buildSky( renderer, id, { color: S.color } );
	if ( token !== skyToken ) { next.dispose(); return null; } // a newer pick won
	const old = sky;
	sky = next;
	S.sky = id;
	space.dome.material = sky.material; // the hook: the sky lives in space.js's dome (capture + PS2 uDisplay keep working)
	sky.material.uniforms.uDisplay.value = S.mode === 'PS2' ? 1 : 0;
	applySkyLights();
	creditEl.textContent = sky.credit ?? '';
	old?.dispose();
	lab.sky = { id: sky.id, label: sky.label, buildMs: Math.round( sky.buildMs ), credit: sky.credit, color: sky.color ?? null };
	statusEl.textContent = `${sky.label} · built in ${Math.round( sky.buildMs )} ms · drag to orbit`;
	updateUrl();
	return sky;
}
// everything a sky sets besides the dome: key / ambient / fill lights, environment, PS2 sphere map, lights and fog
function applySkyLights() {
	space.sun.position.copy( sky.keyLightDir ).multiplyScalar( 50 );
	space.sun.color.copy( sky.keyLightColor );
	space.sun.intensity = sky.keyIntensity;
	const hemi = space.ambient; // space.js's nebula fill
	hemi.color.copy( sky.ambient.sky );
	hemi.groundColor.copy( sky.ambient.ground );
	hemi.intensity = sky.ambient.intensity;
	fillLight.intensity = sky.fill ? sky.fill.intensity : 0;
	if ( sky.fill ) {
		fillLight.position.copy( sky.fill.dir ).multiplyScalar( 50 );
		fillLight.color.copy( sky.fill.color );
	}
	scene.environment = sky.environment; // until the next cube capture (sky + jelly from her head)
	ps2Env = ps2.makeEnv( sky.equirect, ps2Env );
	ps2.setEnv( ps2Env.texture );
	Object.assign( PS2, { fogColour: sky.fogColor, fogNear: 60, fogFar: 700 } );
	ps2.setLights( sky.ps2Lights ); // also pushes PS2 (fog) into the uniforms
	captureAt = 0;
}
// the flat preset's colour: recoloured in place (no rebuild)
function setFlatColor( hex ) {
	S.color = normHex( hex ) ?? S.color;
	if ( sky?.setColor ) {
		sky.setColor( S.color );
		applySkyLights();
		lab.sky.color = sky.color;
		updateUrl();
	}
}
function updateUrl() {
	if ( SHOT ) return;
	const q = { ...Object.fromEntries( query ), sky: S.sky };
	if ( S.sky === 'flat' ) q.color = S.color.slice( 1 );
	else delete q.color;
	history.replaceState( null, '', '?' + new URLSearchParams( q ) );
}
function applyMode() {
	const on = S.mode === 'PS2';
	ps2.enabled = on;
	ps2.apply();
	ps2.applyTo( scene );
	if ( sky ) sky.material.uniforms.uDisplay.value = on ? 1 : 0;
	renderer.toneMappingExposure = Math.pow( 2, S.exposure );
	space.uGlow.value = S.jellyGlow;
	space.glow.intensity = 900 * S.jellyGlow;
	document.body.classList.toggle( 'ps2', on );
	updateAspect();
	captureAt = 0;
}
function updateAspect() {
	camera.aspect = ps2.enabled ? ps2.cameraAspect() : innerWidth / innerHeight;
	camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------------------------------------ loop
const timer = new THREE.Timer();
function step( dt ) {
	if ( ! S.freeze ) S.t += dt;
	space.update( S.freeze ? 0 : dt, S.t, camera );
	floatAll( S.t );
	const h = headPosition();
	ps2.G.uFillDir.value.copy( space.glow.position ).sub( h ).normalize(); // PS2: the jelly as the second light
	const now = performance.now();
	if ( now >= captureAt ) { // twice a second (wall clock, so a frozen frame still gets one): env with the jelly in it
		captureAt = now + 500;
		space.capture( scene, h, [ stage ], ps2 );
		scene.environment = space.envFromCube( pmrem );
	}
	controls.update();
	if ( ps2.enabled ) {
		camera.updateMatrixWorld();
		ps2.makeEnv( space.cubeRT.texture, ps2Env, camera );
		ps2.render( scene, camera );
	} else {
		renderer.setRenderTarget( null );
		renderer.render( scene, camera );
	}
}
function tick() {
	timer.update();
	step( Math.min( timer.getDelta(), 0.1 ) );
}
addEventListener( 'resize', () => {
	renderer.setSize( innerWidth, innerHeight );
	if ( pu ) applyMode();
} );

// ------------------------------------------------------------------------------------------------ UI
function buildGui() {
	const gui = new GUI( { title: 'Sky lab' } );
	const labels = Object.fromEntries( SKIES.map( ( s ) => [ s.label, s.id ] ) );
	gui.add( S, 'sky', labels ).name( 'Sky' ).onChange( ( id ) => setSky( id ) ).listen();
	const flat = gui.addFolder( 'Flat colour' );
	flat.addColor( S, 'color' ).name( 'colour' ).onChange( ( c ) => ( S.sky === 'flat' ? setFlatColor( c ) : null ) ).listen();
	const picks = {};
	for ( const [ name, hex ] of Object.entries( FLAT_SWATCHES ) ) {
		picks[ name ] = async () => {
			S.color = hex;
			if ( S.sky === 'flat' ) setFlatColor( hex );
			else await setSky( 'flat' );
		};
		flat.add( picks, name ).name( `${name} ${hex}` );
	}
	gui.add( S, 'mode', [ 'Modern', 'PS2' ] ).name( 'Mode' ).onChange( applyMode ).listen();
	gui.add( S, 'camera', Object.keys( CAMERAS ) ).name( 'Camera' ).onChange( setCamera ).listen();
	gui.add( S, 'drift' ).name( 'drift + tumble' ).listen();
	gui.add( S, 'freeze' ).name( 'freeze time' ).listen();
	gui.add( S, 'exposure', - 3, 3, 0.05 ).onChange( applyMode ).listen();
	gui.add( S, 'jellyGlow', 0, 3, 0.05 ).name( 'jelly glow' ).onChange( applyMode ).listen();
	if ( SHOT ) gui.hide();
}

// ------------------------------------------------------------------------------------------------ test hooks (tools/shoot_skies.mjs)
lab.set = async ( patch ) => {
	const { sky: id, color, ...rest } = patch;
	Object.assign( S, rest );
	if ( 'freeze' in patch || 't' in patch ) {
		if ( S.freeze && space.action ) space.action.time = S.t % space.action.getClip().duration; // jelly loop frame for t
	}
	if ( color ) S.color = normHex( color ) ?? S.color;
	if ( id && id !== S.sky ) await setSky( id );
	else if ( color && S.sky === 'flat' ) setFlatColor( S.color );
	if ( 'mode' in patch || 'exposure' in patch || 'jellyGlow' in patch ) applyMode();
	floatAll( S.t );
	if ( 'camera' in patch ) setCamera( S.camera );
	captureAt = 0;
	return lab.sky;
};
lab.stats = () => ps2.enabled ? { mode: 'PS2', ...ps2.sceneInfo, internal: ps2.internalSize() } : { mode: 'Modern', calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
// GPU-bound frame time: n synchronous frames, each finished with a 1-pixel readback (main.js app.bench)
lab.bench = ( n = 60 ) => {
	renderer.setAnimationLoop( null );
	const gl = renderer.getContext(), px = new Uint8Array( 4 );
	const t0 = performance.now();
	for ( let i = 0; i < n; i ++ ) {
		step( 1 / 30 );
		gl.readPixels( 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px );
	}
	const ms = ( performance.now() - t0 ) / n;
	renderer.setAnimationLoop( tick );
	return { msPerFrame: ms, fps: 1000 / ms, width: renderer.domElement.width, height: renderer.domElement.height };
};
lab.internals = () => ( { THREE, scene, camera, renderer, space, ps2, S, sky } );

lab.ready = load().then( () => {
	buildGui();
	renderer.setAnimationLoop( tick );
	return new Promise( ( r ) => requestAnimationFrame( () => requestAnimationFrame( r ) ) );
} ).then( () => {
	lab.loadMs = Math.round( performance.now() );
	return lab.loadMs;
} ).catch( ( err ) => {
	console.error( err );
	statusEl.textContent = 'load failed: ' + err.message;
	throw err;
} );
