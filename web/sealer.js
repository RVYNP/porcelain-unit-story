// SEALER R8 animation + LED face (sealer_r8_anim_v2.glb: export_sealer_anim.py + finish_sealer_anim.py + build_sealer_gloves_v2.py).
// Clips: pose_cycle (the six keyed poses of the dressing-room file, eased holds, 18 s) and float_idle (a zero-g idle
// keyed on the same rig from blends of those poses, 16 s). Both loop: their last key is their first.
// The face: SM_HELMET_LED.L/.R are a 20 x 6 matrix of red LED dots behind the smoked visor. In Blender each dot reads a
// 20 x 18 glyph image (T_LED_Glyph_gtlt.png, closest filtering) at its uv_led texel, or the led_on attribute. Here the
// same lookup reads a 20 x 18 DataTexture that JS rewrites: still expressions, blink, scan and a scrolling marquee.
import * as THREE from 'three';

const W = 20, H = 18; // glyph texture; the face uses rows 0..5 (Blender image rows, bottom up)
// the source glyph (T_LED_Glyph_gtlt.png rows 0..5, bottom up): a > < pair
const GTLT = [ [ 1, 2, 17, 18 ], [ 3, 4, 15, 16 ], [ 5, 6, 13, 14 ], [ 5, 6, 13, 14 ], [ 3, 4, 15, 16 ], [ 1, 2, 17, 18 ] ];
// one eye is 10 x 6; rows listed top to bottom as strings, '#' lit (R eye = cols 0..9, L eye = cols 10..19)
const EYE = {
	'U cup': [ '..........', '.#......#.', '.#......#.', '..#....#..', '...####...', '..........' ],
	'happy arc': [ '..........', '...####...', '..#....#..', '.#......#.', '..........', '..........' ],
	open: [ '...####...', '..######..', '..######..', '..######..', '..######..', '...####...' ],
	half: [ '..........', '..........', '..######..', '..######..', '...####...', '..........' ],
	closed: [ '..........', '..........', '..........', '.########.', '..........', '..........' ],
	'X X': [ '.##....##.', '..##..##..', '...####...', '...####...', '..##..##..', '.##....##.' ],
	heart: [ '.##...##..', '#######...', '#######...', '.#####....', '..###.....', '...#......' ].map( ( r ) => '.' + r.slice( 0, 9 ) ),
	dot: [ '..........', '..........', '....##....', '....##....', '..........', '..........' ],
};
export const LED_EXPRESSIONS = [ '> < (source glyph)', 'led_on attribute (source)', 'U cup', 'happy arc', 'open', 'half', 'closed', 'X X', 'heart', 'dot' ];
export const LED_ANIMS = [ 'still', 'blink', 'scan', 'marquee', 'glitch' ];
// 3 x 5 font for the marquee
const FONT = {
	S: [ '###', '#..', '###', '..#', '###' ], E: [ '###', '#..', '##.', '#..', '###' ], A: [ '.#.', '#.#', '###', '#.#', '#.#' ],
	L: [ '#..', '#..', '#..', '#..', '###' ], R: [ '##.', '#.#', '##.', '#.#', '#.#' ], H: [ '#.#', '#.#', '###', '#.#', '#.#' ],
	I: [ '###', '.#.', '.#.', '.#.', '###' ], O: [ '###', '#.#', '#.#', '#.#', '###' ], K: [ '#.#', '##.', '#..', '##.', '#.#' ],
	'8': [ '###', '#.#', '###', '#.#', '###' ], '<': [ '..#', '.#.', '#..', '.#.', '..#' ], '3': [ '###', '..#', '.##', '..#', '###' ],
	' ': [ '...', '...', '...', '...', '...' ], '-': [ '...', '...', '###', '...', '...' ],
};

export function createSealerAnim() {
	const data = new Uint8Array( W * H * 4 );
	const tex = new THREE.DataTexture( data, W, H );
	tex.magFilter = tex.minFilter = THREE.NearestFilter;
	tex.generateMipmaps = false;
	tex.colorSpace = THREE.NoColorSpace;
	tex.needsUpdate = true;
	// shared by the Modern and PS2 LED materials
	const U = {
		uLedTex: { value: tex }, uLedStrength: { value: 8 }, uLedGhost: { value: 0.004 },
		uLedColA: { value: new THREE.Color( 1.0, 0.035, 0.03 ) }, uLedColB: { value: new THREE.Color( 1.0, 0.1, 0.08 ) }, uLedMode: { value: 0 },
		uLedVisor: { value: 1 - 0.8197 }, // the visor's transmittance (M_Visor_Smoke alpha 0.8197)
	};
	// strength: the source file uses 20 behind the visor (18 % gets through); three's AgX turns that red near-white on the
	// dots, so the default is 8 (reads red); the slider goes to 60
	const S = { expression: '> < (source glyph)', anim: 'blink', strength: 8, pulse: 0.15, text: 'SEALER R8 <3 ' };
	let frame = '', mixer = null, actions = {}, current = null, skinned = [], ledMesh = null;

	function set( c, r, on ) {
		if ( c < 0 || c >= W || r < 0 || r >= H ) return;
		data[ ( r * W + c ) * 4 ] = on ? 255 : 0;
	}
	function clear() { for ( let i = 0; i < data.length; i += 4 ) data[ i ] = 0; }
	function eyes( pat ) { // pat: 6 strings top to bottom; mirrored onto both eyes (R eye flipped so they face each other)
		for ( let y = 0; y < 6; y ++ ) {
			const row = pat[ 5 - y ]; // Blender rows are bottom up
			for ( let x = 0; x < 10; x ++ ) {
				const on = row[ x ] === '#';
				set( x, y, on ); // R eye (cols 0..9)
				set( 19 - x, y, on ); // L eye, mirrored
			}
		}
	}
	function marquee( t ) {
		const cols = [];
		for ( const ch of S.text.toUpperCase() ) {
			const g = FONT[ ch ] ?? FONT[ ' ' ];
			for ( let x = 0; x < 3; x ++ ) cols.push( g.map( ( row ) => row[ x ] === '#' ) );
			cols.push( [ false, false, false, false, false ] );
		}
		const off = Math.floor( t * 8 ) % cols.length;
		for ( let x = 0; x < W; x ++ ) {
			const col = cols[ ( x + off ) % cols.length ];
			for ( let y = 0; y < 5; y ++ ) set( x, 5 - y, col[ y ] ); // rows 5..1 (top down), row 0 off
		}
	}
	function draw( t ) {
		let key = S.expression + '|' + S.anim;
		let pat = null;
		if ( S.anim === 'blink' ) {
			const p = t % 4.2; // a blink every 4.2 s: half / closed / half
			const b = p > 3.9 ? ( p < 3.98 || p > 4.12 ? 'half' : 'closed' ) : null;
			if ( b ) { pat = EYE[ b ]; key += '|' + b; }
		} else if ( S.anim === 'scan' ) {
			key += '|' + Math.floor( t * 12 ) % 18;
		} else if ( S.anim === 'marquee' ) {
			key += '|' + Math.floor( t * 8 );
		} else if ( S.anim === 'glitch' ) {
			key += '|' + Math.floor( t * 10 );
		}
		if ( key === frame ) return;
		frame = key;
		clear();
		U.uLedMode.value = S.expression.startsWith( 'led_on' ) && S.anim === 'still' ? 1 : 0;
		if ( S.anim === 'marquee' ) marquee( t );
		else if ( pat ) eyes( pat );
		else if ( S.expression.startsWith( '>' ) || S.expression.startsWith( 'led_on' ) ) GTLT.forEach( ( cols, y ) => cols.forEach( ( c ) => set( c, y, true ) ) );
		else eyes( EYE[ S.expression ] );
		if ( S.anim === 'scan' ) { // a bright bar sweeping across both eyes, over the expression
			const i = Math.floor( t * 12 ) % 18, x = i < 10 ? i : 18 - i;
			for ( let y = 0; y < 6; y ++ ) { set( x * 2, y, true ); set( x * 2 + 1, y, true ); }
		} else if ( S.anim === 'glitch' ) {
			let s = Math.floor( t * 10 ) * 9301 + 49297;
			for ( let k = 0; k < 7; k ++ ) { s = ( s * 233280 + 12345 ) % 1e6; const c = s % W, y = Math.floor( s / W ) % 6; set( c, y, ! data[ ( y * W + c ) * 4 ] ); }
		}
		tex.needsUpdate = true;
	}

	// LED dots: emission = mix(ghost, 1, lit) x strength, colour mix(A, B, lit^4), as M_LED_Red_BehindVisor does
	// The dots sit behind the smoked visor (alpha 0.82). Blender composites that in linear HDR: 18 % of a strength-20 LED is
	// still 3.6, bright. three blends transparent surfaces after tone mapping, so the LED behind an alpha visor would come out
	// at 18 % of an already clipped value (invisible). So the LED is drawn after the visor, additively, as its own light
	// times the visor's transmittance (uLedVisor = 1 - alpha), depth-tested against everything opaque in front of it.
	function ledMaterial( src ) {
		const m = new THREE.MeshStandardMaterial( { name: src.name, color: 0x000000, roughness: 1, metalness: 0, envMapIntensity: 0,
			transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } );
		m.onBeforeCompile = ( sh ) => {
			Object.assign( sh.uniforms, U );
			sh.vertexShader = sh.vertexShader
				.replace( '#include <common>', '#include <common>\nattribute float _led_on;\nvarying vec2 vLedUv;\nvarying float vLedOn;' )
				.replace( '#include <begin_vertex>', '#include <begin_vertex>\nvLedUv = uv;\nvLedOn = _led_on;' );
			sh.fragmentShader = sh.fragmentShader
				.replace( '#include <common>', `#include <common>
					varying vec2 vLedUv; varying float vLedOn;
					uniform sampler2D uLedTex; uniform float uLedStrength, uLedGhost, uLedMode, uLedVisor; uniform vec3 uLedColA, uLedColB;` )
				.replace( '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
					vec2 ledTexel = ( floor( vec2( vLedUv.x, 1.0 - vLedUv.y ) * vec2( ${ W }.0, ${ H }.0 ) ) + 0.5 ) / vec2( ${ W }.0, ${ H }.0 );
					float lit = uLedMode > 0.5 ? step( 0.01, vLedOn ) : texture2D( uLedTex, ledTexel ).r;
					totalEmissiveRadiance = mix( uLedColA, uLedColB, pow( lit, 4.0 ) ) * mix( uLedGhost, 1.0, lit ) * uLedStrength * uLedVisor;` );
		};
		m.customProgramCacheKey = () => 'sealer_led';
		return m;
	}

	const api = {
		S, U, tex, LED_EXPRESSIONS, LED_ANIMS,
		get mixer() { return mixer; }, get actions() { return actions; },
		// scene = the loaded glTF scene (animations in scene.userData.animations)
		attach( scene ) {
			skinned = [];
			ledMesh = null;
			scene.traverse( ( o ) => {
				if ( o.isSkinnedMesh ) { skinned.push( o ); o.frustumCulled = false; }
				if ( o.isMesh && o.name.startsWith( 'SEALER_LED' ) ) ledMesh = o;
			} );
			if ( ledMesh && ! ledMesh.userData.ledReady ) { // once per mesh (a cached SEALER is attached again on detail swaps)
				ledMesh.material = ledMaterial( ledMesh.material );
				ledMesh.userData.ps2Role = 'led';
				ledMesh.userData.ledReady = true;
				ledMesh.castShadow = false;
				ledMesh.renderOrder = 10; // after the visor
			}
			const anims = scene.userData.animations ?? [];
			mixer = anims.length ? new THREE.AnimationMixer( scene ) : null;
			actions = Object.fromEntries( anims.map( ( a ) => [ a.name, mixer.clipAction( a ) ] ) );
			current = null;
			frame = '';
			return !! mixer;
		},
		// clip: 'frozen' (pose 1: pose_cycle's first key, held) | 'pose cycle' | 'float idle'
		play( clip, speed = 1 ) {
			if ( ! mixer ) return;
			const name = { 'pose cycle': 'pose_cycle', 'float idle': 'float_idle' }[ clip ];
			const next = name ? actions[ name ] : null;
			if ( next !== current ) {
				mixer.stopAllAction();
				if ( next ) next.reset().play();
				else if ( actions.pose_cycle ) { // the gloves' own skin binds at the rig's rest, so pose 1 comes from the clip
					actions.pose_cycle.reset().play().paused = true;
					mixer.update( 0 );
				} else for ( const s of skinned ) s.skeleton.pose();
				current = next;
			}
			mixer.timeScale = speed;
		},
		setTime( t ) { if ( current ) { current.time = t; mixer.update( 0 ); } },
		time() { return current ? current.time : null; },
		update( dt, t ) {
			if ( mixer && current ) mixer.update( dt );
			U.uLedStrength.value = S.strength * ( 1 + S.pulse * Math.sin( t * 2.4 ) );
			draw( t );
		},
		ledWorldPosition( v = new THREE.Vector3() ) {
			if ( ! ledMesh ) return null;
			// the LED is rigid on one bone: its bind-space centre carried by that bone
			const g = ledMesh.geometry;
			g.computeBoundingBox();
			g.boundingBox.getCenter( v );
			const bone = ledMesh.skeleton.bones[ g.attributes.skinIndex.getX( 0 ) ];
			const bi = ledMesh.skeleton.boneInverses[ g.attributes.skinIndex.getX( 0 ) ];
			ledMesh.updateMatrixWorld( true );
			v.applyMatrix4( ledMesh.bindMatrix ).applyMatrix4( bi ).applyMatrix4( bone.matrixWorld );
			return v;
		},
		ledMesh: () => ledMesh,
		// the face's forward direction: the SEALER faces -Z in its export space (Blender +Y); its head bone carries that
		ledWorldNormal( v = new THREE.Vector3() ) {
			if ( ! ledMesh ) return null;
			const j = ledMesh.geometry.attributes.skinIndex.getX( 0 );
			const m = new THREE.Matrix4().multiplyMatrices( ledMesh.skeleton.bones[ j ].matrixWorld, ledMesh.skeleton.boneInverses[ j ] ).multiply( ledMesh.bindMatrix );
			return v.set( 0, 0, - 1 ).transformDirection( m ); // mesh space -> world, through the bind and the bone
		},
		// loop seam of each clip: bone positions at the end vs the start, against one 1/12 s step (mm)
		seam() {
			if ( ! mixer ) return null;
			const bones = skinned[ 0 ].skeleton.bones, root = skinned[ 0 ].parent;
			const was = current, wasT = current?.time ?? 0, out = {};
			const at = ( act, t ) => {
				act.time = t;
				mixer.update( 0 );
				root.updateMatrixWorld( true );
				return bones.map( ( b ) => b.getWorldPosition( new THREE.Vector3() ) );
			};
			const d = ( a, b ) => { let m = 0, s = 0; a.forEach( ( p, i ) => { const x = p.distanceTo( b[ i ] ); m = Math.max( m, x ); s += x; } ); return [ m * 1000, s / a.length * 1000 ]; };
			for ( const [ name, act ] of Object.entries( actions ) ) {
				mixer.stopAllAction();
				act.reset().play();
				const len = act.getClip().duration;
				const p0 = at( act, 0 ), pe = at( act, len - 1e-4 ), p1 = at( act, 1 / 12 ), pm = at( act, len - 1 / 12 );
				const [ seamMax, seamMean ] = d( pe, p0 ), [ stepMax, stepMean ] = d( p1, p0 ), [ lastMax, lastMean ] = d( pe, pm );
				out[ name ] = { length_s: len, endVsStartMaxMm: seamMax, endVsStartMeanMm: seamMean, firstStepMaxMm: stepMax, firstStepMeanMm: stepMean, lastStepMaxMm: lastMax, lastStepMeanMm: lastMean };
			}
			mixer.stopAllAction();
			current = null;
			if ( was ) { was.reset().play(); was.time = wasT; current = was; mixer.update( 0 ); }
			return out;
		},
	};
	draw( 0 );
	return api;
}
