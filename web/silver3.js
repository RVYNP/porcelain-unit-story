// silver3: the Neural Life material preset (from a three.js playground) as a material for any
// mesh here (skinned, morphed, multi-material), plus its ink outline and, as a separate toggle, its post grade.
// What silver3 actually draws (read off examples/neural-life.js with the preset's values):
//  - shader 'standard' = MeshStandardMaterial, roughness 1, metalness 0, base white x body 1, no environment, no tone
//    mapping (that page renders with NoToneMapping). Colony tint 0, so the body colour is plain white: the stacks'
//    colony colours (top shade, wall shade, second colour, height gradient) are mixed in by tint and drop out at 0.
//    They are ported anyway (tint brings them back), mapped to a character: "top" = surface facing up, "wall" = facing
//    sideways, "height" = the character's own vertical extent (bind pose).
//  - Clearcoat 0.39, sheen 0.86, transmission 0.82 / thickness / ior, hologram rim 3 and scanlines 0.5 are saved in the
//    preset but do nothing there: applyMaterial() returns before them for a MeshStandardMaterial, and rim / scanlines
//    are only compiled into the 'hologram' shader. Back-light 0 and emissive 0 are off as well. So they are inert here too.
//  - its light rig: HemisphereLight #eaf2ff / #384038 x1.35, a white key x1.8 from (90, 170, 110) and a #9db8ff fill
//    x0.55 from (-110, 70, -80). silver3's saved camera (from (-309, -25, 14) towards (-12, 113, 58)) sees the shapes
//    mostly lit by the hemisphere and the blue fill with the key grazing from behind: that is the blue-lavender shading.
//    Here the key and fill keep those directions relative to the camera (they follow every view the way they sit in her
//    saved view); the hemisphere stays world-up. Scene lights / IBL are mixed in by `scene light` (0 = silver3 only).
//  - outline 'ink' (#1b1d1b, opacity 1): Neural Life draws 1 px lines on the stacks' top edges. On a character: an
//    inverted hull (back faces pushed out along the normal by a fixed number of pixels in clip space), a child of each
//    mesh sharing its geometry, skeleton and morph influences, so it follows skinning, morphs and node animation.
//  - post (playground.js setup().post(), 'display' blend space): bloom thr 1.89 str 0.76 rad 0.55; grade +0.89 EV,
//    temperature 0.16, tint 0.48, saturation 1.97, gamma 1.22, gain 1.3; vignette 0.28 soft 0.7; grain 0.159 size 0.5.
//    Applied to the finished canvas frame (Modern, PS2 or ASCII): a copy of the frame, then her final pass.
// Kept as they are: her painted face (composited over the white body by main.js's face patch), the glasses lens, the
// SEALER's LED face and visor. PS2 mode: PS2 replaces lighting by design, so silver3 there is the silver3 surface
// (white, colour tint, face layers) lit by the PS2 Gouraud rig, plus the ink hull drawn into the low-res frame.
import * as THREE from 'three';

// --- notes/silver3_preset.json, as Neural Life uses it
export const SILVER3 = Object.freeze( {
	material: { shader: 'standard', body: 1, base_color: '#ffffff', tint: 0, roughness: 1, metalness: 0, clearcoat: 0.39, clearcoat_rough: 0.1,
		sheen: 0.86, sheen_color: '#ffffff', sheen_tint: 0.59, sheen_rough: 0.5, iridescence: 0, transmission: 0.82, thickness: 15.4, ior: 1.5,
		attenuation: 0, emissive: 0, backlight: 0, env: 'none', env_intensity: 1.44, rim: 3, lines: 0.5, flat: false, top_shade: 1.5,
		wall_shade: 1.5, walls: 'second colour', wall_color: '#2b59c3', gradient: 1, grad_color: '#141414', edge: 'ink', edge_opacity: 1 },
	look: { colour: 'heat', duo_a: '#2b59c3', duo_b: '#ffffff', background: 'paper' },
	post: { bloomThreshold: 1.89, bloomStrength: 0.76, bloomRadius: 0.55, exposure: 0.89, temperature: 0.16, tint: 0.48, contrast: 0,
		saturation: 1.97, lift: 0, gamma: 1.22, gain: 1.3, vignette: 0.28, vignetteSoftness: 0.7, grain: 0.159, grainSize: 0.5 },
	// neural-life.js scene lights and the preset's camera
	rig: { sky: '#eaf2ff', ground: '#384038', hemi: 1.35, key: [ 90, 170, 110 ], keyColour: '#ffffff', keyIntensity: 1.8,
		fill: [ - 110, 70, - 80 ], fillColour: '#9db8ff', fillIntensity: 0.55,
		camera: [ - 308.86670493208686, - 24.91724642443009, 13.665538216667777 ], target: [ - 11.674850632317689, 112.80168218033117, 58.45410870300858 ] },
} );
const INK = 0x1b1d1b; // neural-life.js syncLook(): the 'ink' outline colour
const KEEP = /Visor|LED_Red_BehindVisor/; // SEALER: visor glass + LED keep their own behaviour

// key / fill as seen from silver3's saved camera: view-space directions (constant: they ride with any camera)
function rigDirs() {
	const R = SILVER3.rig, eye = new THREE.Vector3( ...R.camera );
	const basis = new THREE.Matrix4().lookAt( eye, new THREE.Vector3( ...R.target ), new THREE.Vector3( 0, 1, 0 ) ); // columns: view x, y, z in world
	const toView = basis.clone().transpose();
	return [ R.key, R.fill ].map( ( p ) => new THREE.Vector3( ...p ).normalize().transformDirection( toView ) );
}

export function createSilver3( renderer, { ps2, query = new URLSearchParams() } = {} ) {
	const M = SILVER3.material, R = SILVER3.rig;
	const num = ( k, d ) => ( query.has( k ) && Number.isFinite( Number( query.get( k ) ) ) ? Number( query.get( k ) ) : d );
	const { tint: wbTint, ...grade } = SILVER3.post;
	// live knobs (GUI "Material"); defaults = the preset
	const P = {
		mat: query.get( 'mat' ) === 'silver3' ? 'silver3' : 'original', // ?mat=original|silver3
		post: query.get( 's3post' ) === '1', // ?s3post=1: silver3's post grade on the whole frame
		tint: num( 's3tint', M.tint ), topShade: M.top_shade, wallShade: M.wall_shade, walls: M.walls, wallColour: M.wall_color,
		gradient: M.gradient, gradBase: M.grad_color, outline: M.edge, outlineOpacity: M.edge_opacity, outlinePx: num( 's3edge', 1.2 ),
		outlineBack: num( 's3back', 0.02 ), // m: the hull's push back along the view ray (see the hull shader)
		sceneLight: num( 's3scene', 0 ),
		lensTint: num( 's3lens', 0.35 ), // main.js: her glasses tint x this while silver3 is on (her eyes read through the lens)
		...grade, wbTint, // the grade's tint (white balance), not the colour tint above
	};
	const [ keyDir, fillDir ] = rigDirs();
	const lin = ( hex, k = 1 ) => new THREE.Color( hex ).multiplyScalar( k ); // '#rrggbb' -> linear (ColorManagement), as three's lights take them
	const U = { // shared by every silver3 surface
		uS3Tint: { value: P.tint }, uS3Body: { value: lin( M.base_color, M.body ) },
		uS3TopShade: { value: P.topShade }, uS3WallShade: { value: P.wallShade }, uS3Walls: { value: 1 }, uS3WallCol: { value: lin( P.wallColour ) },
		uS3Grad: { value: P.gradient }, uS3GradCol: { value: lin( P.gradBase ) },
		uS3Scene: { value: P.sceneLight }, uS3Mark: { value: 0 },
		uS3KeyDir: { value: keyDir }, uS3KeyCol: { value: lin( R.keyColour, R.keyIntensity ) },
		uS3FillDir: { value: fillDir }, uS3FillCol: { value: lin( R.fillColour, R.fillIntensity ) },
		uS3Sky: { value: lin( R.sky, R.hemi ) }, uS3Ground: { value: lin( R.ground, R.hemi ) },
	};

	// ------------------------------------------------------------------------------------------------ surface
	const VERT_PARS = 'uniform mat4 uS3RootInv;\nvarying vec3 vS3P;\nvarying float vS3Ny;\n';
	const VERT_MAIN = `
	vS3P = ( uS3RootInv * modelMatrix * vec4( transformed, 1.0 ) ).xyz;
	vS3Ny = inverseTransformDirection( transformedNormal, viewMatrix ).y;`;
	const FRAG_PARS = `
	uniform vec3 uS3Body, uS3WallCol, uS3GradCol, uS3KeyDir, uS3KeyCol, uS3FillDir, uS3FillCol, uS3Sky, uS3Ground;
	uniform float uS3Tint, uS3TopShade, uS3WallShade, uS3Walls, uS3Grad, uS3Scene, uS3Mark;
	uniform vec2 uS3YRange;
	varying vec3 vS3P;
	varying float vS3Ny;`;
	// Neural Life: diffuse = base x body x mix( 1, colony, tint ); a stack's colony colour is the top colour x top shade on
	// caps, the wall colour x wall shade on walls, fading down the wall to the gradient base by 'height gradient'
	const FRAG_COLOUR = `
	{
		float s3H = clamp( ( vS3P.y - uS3YRange.x ) / max( uS3YRange.y - uS3YRange.x, 1e-4 ), 0.0, 1.0 );
		vec3 s3Side = mix( diffuseColor.rgb, uS3WallCol, uS3Walls ) * uS3WallShade;
		vec3 s3Wall = mix( mix( s3Side, uS3GradCol, uS3Grad ), s3Side, s3H );
		vec3 s3Colony = max( mix( s3Wall, diffuseColor.rgb * uS3TopShade, smoothstep( 0.35, 0.75, vS3Ny ) ), 0.0 );
		diffuseColor.rgb = uS3Body * mix( vec3( 1.0 ), s3Colony, uS3Tint );
	}`;
	// the silver3 rig, after three's own lights (scaled by 'scene light'; 0 = silver3's lights only)
	const FRAG_LIGHTS = `
	{
		reflectedLight.directDiffuse *= uS3Scene;
		reflectedLight.directSpecular *= uS3Scene;
		irradiance *= uS3Scene;
		iblIrradiance *= uS3Scene;
		radiance *= uS3Scene;
		material.multiScatteringCompensation = 1.0 + material.specularColorBlended * ( 1.0 / max( material.dfg.x + material.dfg.y, 1e-4 ) - 1.0 );
		IncidentLight s3Light;
		s3Light.visible = true;
		s3Light.color = uS3KeyCol;
		s3Light.direction = uS3KeyDir;
		RE_Direct( s3Light, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		s3Light.color = uS3FillCol;
		s3Light.direction = uS3FillDir;
		RE_Direct( s3Light, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		vec3 s3Up = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
		irradiance += mix( uS3Ground, uS3Sky, 0.5 * dot( geometryNormal, s3Up ) + 0.5 );
	}
	#include <lights_fragment_end>`;

	function hookSurface( m, rootU, opaque, face ) {
		const faceHook = face ? m.onBeforeCompile : null; // main.js's face patch (set before this)
		const key = 's3' + ( face ? '-' + m.customProgramCacheKey() : '' ) + ( opaque ? '' : '-t' );
		m.onBeforeCompile = ( sh, r ) => {
			// face first: it appends the face layers right after <color_fragment>; the silver3 colour goes in between, so the
			// own colour (colour x map x vertex colour, the "colony" colour) is replaced and the painted face stays on top
			faceHook?.( sh, r );
			Object.assign( sh.uniforms, U, rootU );
			sh.vertexShader = sh.vertexShader
				.replace( '#include <common>', `#include <common>\n${ VERT_PARS }` )
				.replace( '#include <project_vertex>', `#include <project_vertex>${ VERT_MAIN }` );
			sh.fragmentShader = sh.fragmentShader
				.replace( '#include <common>', `#include <common>\n${ FRAG_PARS }` )
				.replace( '#include <color_fragment>', `#include <color_fragment>${ FRAG_COLOUR }` )
				.replace( '#include <lights_fragment_end>', FRAG_LIGHTS )
				// Modern space renders linear into a half-float target and tone-maps it once (AgX): silver3 is not tone-mapped
				// (NoToneMapping in the playground), so its opaque pixels carry alpha < 0 there and main.js's present pass skips
				// AgX for them (uS3Mark is -1 only during that render)
				.replace( '#include <opaque_fragment>', opaque ? '#include <opaque_fragment>\nif ( uS3Mark < 0.0 ) gl_FragColor.a = uS3Mark;' : '#include <opaque_fragment>' );
		};
		m.customProgramCacheKey = () => key;
		m.needsUpdate = true;
	}

	function makeSurface( src, rootU, face ) {
		const m = new THREE.MeshStandardMaterial( {
			name: 's3_' + src.name, color: src.color ? src.color.clone() : 0xffffff, map: src.map ?? null, alphaMap: src.alphaMap ?? null,
			normalMap: src.normalMap ?? null, side: src.side, transparent: src.transparent, opacity: src.opacity, depthWrite: src.depthWrite,
			alphaTest: src.alphaTest, vertexColors: src.vertexColors, roughness: M.roughness, metalness: M.metalness,
			envMapIntensity: 1, toneMapped: false, // environment 'none' / NoToneMapping; scene IBL only through 'scene light'
		} );
		if ( src.normalMap ) { m.normalScale.copy( src.normalScale ); m.normalMapType = src.normalMapType; }
		if ( m.transparent ) { // premultiplied colour, destination alpha untouched (keeps the opaque body's mark under the seal)
			m.premultipliedAlpha = true;
			m.blending = THREE.CustomBlending;
			m.blendSrc = THREE.OneFactor;
			m.blendDst = THREE.OneMinusSrcAlphaFactor;
			m.blendSrcAlpha = THREE.ZeroFactor;
			m.blendDstAlpha = THREE.OneFactor;
		}
		face?.( m );
		hookSurface( m, rootU, ! m.transparent, !! face );
		return m;
	}

	// PS2 twin: ps2.js builds it from a stand-in white material (its lighting replaces silver3's; face layers kept by role)
	const _white = new THREE.Color( 1, 1, 1 );
	function makePS2( src, role ) {
		const stand = new THREE.MeshStandardMaterial( { name: 's3_' + src.name, color: 0xffffff, roughness: 1, metalness: 0, side: src.side,
			transparent: src.transparent, opacity: src.opacity, depthWrite: src.depthWrite } );
		const dummy = new THREE.Mesh( new THREE.BufferGeometry(), stand );
		ps2.prepare( dummy, () => role );
		const m = dummy.userData.ps2Mat;
		m.userData.s3Src = src.color ? src.color.clone().convertLinearToSRGB() : _white.clone(); // display-space colour for 'colour tint'
		return m;
	}

	// ------------------------------------------------------------------------------------------------ ink hull
	const hullU = { uRes: { value: new THREE.Vector2( 1, 1 ) }, uPx: { value: P.outlinePx }, uBack: { value: P.outlineBack }, uInk: { value: new THREE.Color( INK ) },
		uOpacity: { value: P.outlineOpacity }, uS3Mark: U.uS3Mark };
	const hullMat = new THREE.ShaderMaterial( {
		name: 's3_ink_hull', uniforms: hullU, side: THREE.BackSide, toneMapped: false,
		vertexShader: /* glsl */`
			#include <common>
			#include <morphtarget_pars_vertex>
			#include <skinning_pars_vertex>
			uniform vec2 uRes;
			uniform float uPx, uBack;
			void main() {
				#include <morphinstance_vertex>
				#include <beginnormal_vertex>
				#include <morphnormal_vertex>
				#include <skinbase_vertex>
				#include <skinnormal_vertex>
				#include <defaultnormal_vertex>
				#include <begin_vertex>
				#include <morphtarget_vertex>
				#include <skinning_vertex>
				#include <project_vertex>
				// pushed back along the view ray (same screen position): the ink shows at the silhouette and where parts sit
				// apart in depth, not in every seam of tightly packed parts (the SEALER) that a plain hull fills with ink
				mvPosition.xyz *= 1.0 + uBack / max( length( mvPosition.xyz ), 1e-4 );
				gl_Position = projectionMatrix * mvPosition;
				vec3 n = transformedNormal;
				#ifdef FLIP_SIDED
					n = - n; // back faces: three flips the normal; push along the surface's own outward normal
				#endif
				vec2 c = ( projectionMatrix * vec4( n, 0.0 ) ).xy;
				float l = length( c );
				if ( l > 1e-6 ) gl_Position.xy += c / l * uPx * 2.0 / uRes * gl_Position.w;
			}`,
		fragmentShader: /* glsl */`
			uniform vec3 uInk;
			uniform float uOpacity, uS3Mark;
			void main() {
				gl_FragColor = vec4( uInk, uOpacity );
				#include <colorspace_fragment>
				if ( uS3Mark < 0.0 && uOpacity >= 1.0 ) gl_FragColor.a = uS3Mark;
			}`,
	} );
	const _vp = new THREE.Vector4(), inkLinear = new THREE.Color( INK ), inkDisplay = new THREE.Color( INK ).convertLinearToSRGB();
	function hullBefore( r ) {
		r.getCurrentViewport( _vp );
		hullU.uRes.value.set( Math.max( _vp.z, 1 ), Math.max( _vp.w, 1 ) );
		hullU.uPx.value = P.outlinePx * Math.max( 1, _vp.w / 1080 ); // same share of the frame at any size, >= outline px
		// the PS2 low-res frame is display-space values written as-is; everywhere else three encodes linear for the target
		hullU.uInk.value.copy( ps2 && r.getRenderTarget() === ps2.lowRT ? inkDisplay : inkLinear );
	}
	function makeHull( o ) {
		let h;
		if ( o.isSkinnedMesh ) {
			h = new THREE.SkinnedMesh( o.geometry, hullMat );
			h.bind( o.skeleton, o.bindMatrix );
			h.bindMode = o.bindMode;
		} else h = new THREE.Mesh( o.geometry, hullMat );
		if ( o.morphTargetInfluences ) { // shared: driven correctives / morph clips move the outline too
			h.morphTargetInfluences = o.morphTargetInfluences;
			h.morphTargetDictionary = o.morphTargetDictionary;
		}
		h.name = 's3_hull';
		h.frustumCulled = false;
		h.castShadow = h.receiveShadow = false;
		h.raycast = () => {};
		h.userData.noPs2 = true;
		h.userData.s3Hull = true;
		h.onBeforeRender = hullBefore;
		h.visible = false;
		o.add( h ); // identity transform under the mesh: same world matrix (rigid node animation included)
		return h;
	}

	// ------------------------------------------------------------------------------------------------ registry
	const entries = []; // { o, role, rootU, orig: { modern, ps2 }, s3: { modern, ps2 } | null, hull }
	const roots = [];
	const _box = new THREE.Box3(), _inv = new THREE.Matrix4();
	let buildMs = 0;
	const api = {
		P, U, SILVER3,
		// register the meshes under root (after ps2.prepare): roleOf as for ps2 ('body' | 'seal' | 'lens' | 'led' | null);
		// face( material, role ) patches the face layers into a new body / seal material
		prepare( root, roleOf = () => null, face = null ) {
			if ( roots.some( ( r ) => r.root === root ) ) return api.apply();
			root.updateMatrixWorld( true );
			_inv.copy( root.matrixWorld ).invert();
			_box.makeEmpty();
			// measured on a fresh Box3: the geometries' own boundingBox stays untouched (main.js frames cameras with it)
			root.traverse( ( o ) => { if ( o.isMesh && ! o.userData.s3Hull && ! o.userData.ps2Shadow && o.geometry.attributes.position ) _box.union( new THREE.Box3().setFromBufferAttribute( o.geometry.attributes.position ).applyMatrix4( o.matrixWorld ) ); } );
			_box.applyMatrix4( _inv ); // the root's own frame: height = its own vertical extent, in bind pose
			const rootU = { uS3RootInv: { value: new THREE.Matrix4() }, uS3YRange: { value: new THREE.Vector2( _box.min.y, _box.max.y ) } };
			const rec = { root, rootU };
			roots.push( rec );
			root.traverse( ( o ) => {
				if ( ! o.isMesh || o.userData.s3Hull || o.userData.ps2Shadow || o.userData.noPs2 ) return;
				const role = roleOf( o );
				const mats = Array.isArray( o.material ) ? o.material : [ o.material ];
				if ( role === 'lens' || role === 'led' || mats.some( ( m ) => KEEP.test( m.name ) ) ) return;
				entries.push( { o, role, rootU, face, orig: { modern: o.userData.modernMat ?? o.material, ps2: o.userData.ps2Mat ?? null }, s3: null, hull: null } );
			} );
			api.apply();
		},
		build( e ) {
			const t = performance.now();
			const { o, role, rootU, face, orig } = e;
			const one = ( src ) => makeSurface( src, rootU, role === 'body' || role === 'seal' ? ( m ) => face?.( m, role ) : null );
			e.s3 = {
				modern: Array.isArray( orig.modern ) ? orig.modern.map( one ) : one( orig.modern ),
				ps2: orig.ps2 && ps2 ? ( Array.isArray( orig.modern ) ? orig.modern.map( ( s ) => makePS2( s, role ) ) : makePS2( orig.modern, role ) ) : null,
			};
			if ( role !== 'seal' && ! [ orig.modern ].flat().some( ( m ) => m.transparent ) ) e.hull = makeHull( o );
			o.onBeforeRender = () => { if ( P.mat === 'silver3' ) rootU.uS3RootInv.value.copy( rec( rootU ).root.matrixWorld ).invert(); };
			buildMs += performance.now() - t;
		},
		// swap every registered mesh to the current material (Modern + PS2 twins), then push the knobs
		apply() {
			const on = P.mat === 'silver3';
			for ( const e of entries ) {
				if ( on && ! e.s3 ) api.build( e );
				const set = on ? e.s3 : e.orig;
				if ( e.orig.ps2 ) {
					e.o.userData.modernMat = set.modern;
					e.o.userData.ps2Mat = set.ps2;
					e.o.material = ps2?.enabled ? set.ps2 : set.modern;
				} else e.o.material = set.modern;
				if ( e.hull ) e.hull.visible = on && P.outline !== 'off';
			}
			U.uS3Tint.value = P.tint;
			U.uS3TopShade.value = P.topShade;
			U.uS3WallShade.value = P.wallShade;
			U.uS3Walls.value = P.walls === 'second colour' ? 1 : 0;
			U.uS3WallCol.value.set( P.wallColour );
			U.uS3Grad.value = P.gradient;
			U.uS3GradCol.value.set( P.gradBase );
			U.uS3Scene.value = P.sceneLight;
			hullU.uOpacity.value = P.outlineOpacity;
			hullU.uBack.value = P.outlineBack;
			const seeThrough = P.outlineOpacity < 1;
			if ( hullMat.transparent !== seeThrough ) { hullMat.transparent = seeThrough; hullMat.needsUpdate = true; }
			for ( const e of entries ) for ( const m of [ e.s3?.ps2 ?? [] ].flat() ) m.uniforms.uColor.value.copy( _white ).lerp( m.userData.s3Src, P.tint );
		},
		set( patch ) { Object.assign( P, patch ); api.apply(); return { ...P }; },
		// Modern space renders into a half-float target that is tone-mapped once: mark silver3 pixels during that render
		mark( on ) { U.uS3Mark.value = on && P.mat === 'silver3' ? - 1 : 0; },
		info() {
			const on = entries.filter( ( e ) => e.s3 );
			return { mat: P.mat, post: P.post, meshes: entries.length, built: on.length, hulls: on.filter( ( e ) => e.hull ).length,
				buildMs: Math.round( buildMs * 10 ) / 10, kept: 'lens, LED, visor' };
		},
		post: null, gui: null,
	};
	const rec = ( rootU ) => roots.find( ( r ) => r.rootU === rootU );

	// ------------------------------------------------------------------------------------------------ post grade
	// playground.js POST_DOWN / POST_FINAL in 'display' space (silver3's blend space): the canvas frame is copied, its
	// bright parts blurred (bloom), then exposure / white balance / vignette in linear light, sRGB, gain-lift / gamma /
	// contrast / saturation, grain
	const QUAD_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
	const quad = new THREE.Mesh( new THREE.PlaneGeometry( 2, 2 ) );
	quad.frustumCulled = false;
	const quadScene = new THREE.Scene().add( quad ), quadCam = new THREE.OrthographicCamera( - 1, 1, 1, - 1, 0, 1 );
	const pass = ( mat, target ) => { quad.material = mat; renderer.setRenderTarget( target ); renderer.render( quadScene, quadCam ); };
	const half = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
	const bloomA = new THREE.WebGLRenderTarget( 1, 1, half ), bloomB = new THREE.WebGLRenderTarget( 1, 1, half );
	let frameTex = null;
	const downMat = new THREE.ShaderMaterial( { vertexShader: QUAD_VS, depthTest: false, depthWrite: false, toneMapped: false,
		uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 }, uKnee: { value: 0.5 } },
		fragmentShader: /* glsl */`
			uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold, uKnee; varying vec2 vUv;
			float maxc( vec3 c ) { return max( c.r, max( c.g, c.b ) ); }
			void main() { // her first bloom downsample: firefly-weighted 5 taps, soft-knee bright pass
				vec2 o = uTexel;
				vec3 m = texture2D( tSrc, vUv ).rgb, a = texture2D( tSrc, vUv + o ).rgb, b = texture2D( tSrc, vUv - o ).rgb;
				vec3 e = texture2D( tSrc, vUv + vec2( o.x, - o.y ) ).rgb, f = texture2D( tSrc, vUv + vec2( - o.x, o.y ) ).rgb;
				float km = 4.0 / ( 1.0 + maxc( m ) ), ka = 1.0 / ( 1.0 + maxc( a ) ), kb = 1.0 / ( 1.0 + maxc( b ) ), ke = 1.0 / ( 1.0 + maxc( e ) ), kf = 1.0 / ( 1.0 + maxc( f ) );
				vec3 c = ( m * km + a * ka + b * kb + e * ke + f * kf ) / ( km + ka + kb + ke + kf );
				float br = maxc( c ), soft = clamp( br - uThreshold + uKnee, 0.0, 2.0 * uKnee );
				soft = soft * soft / ( 4.0 * uKnee + 1e-5 );
				c *= max( soft, br - uThreshold ) / max( br, 1e-5 );
				gl_FragColor = vec4( c, 1.0 );
			}` } );
	const blurMat = new THREE.ShaderMaterial( { vertexShader: QUAD_VS, depthTest: false, depthWrite: false, toneMapped: false,
		uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } },
		fragmentShader: /* glsl */`
			uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
			void main() {
				vec3 c = texture2D( tSrc, vUv ).rgb * 0.2270;
				c += ( texture2D( tSrc, vUv + uDir * 1.3846 ).rgb + texture2D( tSrc, vUv - uDir * 1.3846 ).rgb ) * 0.3162;
				c += ( texture2D( tSrc, vUv + uDir * 3.2308 ).rgb + texture2D( tSrc, vUv - uDir * 3.2308 ).rgb ) * 0.0703;
				gl_FragColor = vec4( c, 1.0 );
			}` } );
	const finalU = { tSrc: { value: null }, tBloom: { value: bloomA.texture }, uRes: { value: new THREE.Vector2() }, uSeed: { value: new THREE.Vector2() },
		uRect: { value: new THREE.Vector4( 0, 0, 1, 1 ) },
		uBloom: { value: 0 }, uVignette: { value: 0 }, uSoft: { value: 1 }, uGrain: { value: 0 }, uGrainPx: { value: 1 }, uScale: { value: new THREE.Vector3( 1, 1, 1 ) },
		uContrast: { value: 0 }, uSaturation: { value: 1 }, uLift: { value: 0 }, uGamma: { value: 1 }, uGain: { value: 1 } };
	const finalMat = new THREE.ShaderMaterial( { vertexShader: QUAD_VS, depthTest: false, depthWrite: false, toneMapped: false, uniforms: finalU,
		fragmentShader: /* glsl */`
			uniform sampler2D tSrc, tBloom; uniform vec2 uRes, uSeed; uniform vec4 uRect;
			uniform float uBloom, uVignette, uSoft, uGrain, uGrainPx, uContrast, uSaturation, uLift, uGamma, uGain;
			uniform vec3 uScale;
			varying vec2 vUv;
			float pLuma( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
			vec3 pToLinear( vec3 c ) { return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, c ) ); }
			vec3 pToSRGB( vec3 c ) { return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) ); }
			float pHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
			float pNoise( vec2 p ) {
				vec2 i = floor( p ), f = fract( p );
				f = f * f * ( 3.0 - 2.0 * f );
				return mix( mix( pHash( i ), pHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( pHash( i + vec2( 0.0, 1.0 ) ), pHash( i + 1.0 ), f.x ), f.y );
			}
			void main() {
				vec2 q = ( vUv - uRect.xy ) / uRect.zw; // outside the picture (ps2.js's black bars, same test): stay pure black
				if ( any( lessThan( q, vec2( 0.0 ) ) ) || any( greaterThan( q, vec2( 1.0 ) ) ) ) { gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 ); return; }
				vec2 c = vUv - 0.5, ac = c * vec2( uRes.x / uRes.y, 1.0 );
				vec3 col = texture2D( tSrc, vUv ).rgb + texture2D( tBloom, vUv ).rgb * uBloom;
				col = pToLinear( max( col, 0.0 ) ) * uScale; // exposure x white balance
				float r = length( ac ) / length( vec2( uRes.x / uRes.y, 1.0 ) * 0.5 );
				col *= 1.0 - uVignette * smoothstep( 1.0 - uSoft, 1.0 + 0.25 * uSoft, r );
				col = pToSRGB( clamp( col, 0.0, 1.0 ) );
				col = uGain * ( col + uLift * ( 1.0 - col ) );
				col = pow( max( col, 0.0 ), vec3( 1.0 / uGamma ) );
				col = ( col - 0.5 ) * ( 1.0 + uContrast ) + 0.5;
				col = mix( vec3( pLuma( col ) ), col, uSaturation );
				if ( uGrain > 0.0 ) {
					vec2 p = gl_FragCoord.xy / uGrainPx + uSeed;
					col += ( pNoise( p ) + pNoise( p + 71.3 ) - 1.0 ) * uGrain * mix( 1.4, 0.6, clamp( pLuma( col ), 0.0, 1.0 ) );
				}
				gl_FragColor = vec4( clamp( col, 0.0, 1.0 ), 1.0 );
			}` } );
	const _size = new THREE.Vector2(), _full = new THREE.Vector4( 0, 0, 1, 1 );
	// after the frame is on the canvas: grade it in place. t = loop time (grain seed: same t, same grain); rect = the
	// picture's uv rect when the canvas has black bars around it (PS2 4:3): grain / bloom / vignette never touch the bars
	api.post = ( t, rect = null ) => {
		if ( ! P.post ) return;
		renderer.getDrawingBufferSize( _size );
		const w = _size.x, h = _size.y;
		if ( ! frameTex || frameTex.image.width !== w || frameTex.image.height !== h ) {
			frameTex?.dispose();
			frameTex = new THREE.FramebufferTexture( w, h );
			frameTex.minFilter = frameTex.magFilter = THREE.LinearFilter;
			bloomA.setSize( Math.max( 1, w >> 2 ), Math.max( 1, h >> 2 ) );
			bloomB.setSize( Math.max( 1, w >> 2 ), Math.max( 1, h >> 2 ) );
		}
		renderer.setRenderTarget( null );
		renderer.copyFramebufferToTexture( frameTex );
		const bloom = P.bloomStrength > 0;
		if ( bloom ) {
			const du = downMat.uniforms;
			du.tSrc.value = frameTex;
			du.uThreshold.value = P.bloomThreshold;
			du.uKnee.value = Math.max( P.bloomThreshold * 0.5, 1e-3 );
			downMat.uniforms.uTexel.value.set( 1 / w, 1 / h );
			pass( downMat, bloomA );
			const taps = 1 + Math.round( P.bloomRadius * 2 ); // radius 0..1 -> 1..3 blur rounds at quarter size
			for ( let i = 0; i < taps; i ++ ) {
				blurMat.uniforms.tSrc.value = bloomA.texture;
				blurMat.uniforms.uDir.value.set( 1 / bloomA.width, 0 );
				pass( blurMat, bloomB );
				blurMat.uniforms.tSrc.value = bloomB.texture;
				blurMat.uniforms.uDir.value.set( 0, 1 / bloomA.height );
				pass( blurMat, bloomA );
			}
		}
		const wb = [ 1 + 0.2 * P.temperature, 1 - 0.2 * P.wbTint, 1 - 0.2 * P.temperature ];
		const wbLuma = 0.2126 * wb[ 0 ] + 0.7152 * wb[ 1 ] + 0.0722 * wb[ 2 ], ex = 2 ** P.exposure;
		const n = Math.round( t * 240 );
		finalU.tSrc.value = frameTex;
		finalU.uRes.value.set( w, h );
		finalU.uRect.value.copy( rect ?? _full );
		finalU.uSeed.value.set( ( ( n * 61 ) % 1009 ) + 0.37, ( ( n * 113 ) % 1013 ) + 0.71 );
		finalU.uBloom.value = bloom ? P.bloomStrength : 0;
		finalU.uVignette.value = P.vignette;
		finalU.uSoft.value = Math.max( P.vignetteSoftness, 1e-3 );
		finalU.uGrain.value = P.grain;
		finalU.uGrainPx.value = Math.max( P.grainSize, 0.05 ) * ( h / 1080 );
		finalU.uScale.value.set( ...wb.map( ( c ) => ( c / wbLuma ) * ex ) );
		finalU.uContrast.value = P.contrast;
		finalU.uSaturation.value = P.saturation;
		finalU.uLift.value = P.lift;
		finalU.uGamma.value = Math.max( P.gamma, 0.01 );
		finalU.uGain.value = P.gain;
		pass( finalMat, null );
	};

	// ------------------------------------------------------------------------------------------------ GUI ("Material")
	api.gui = ( gui, onMaterial ) => {
		const f = gui.addFolder( 'Material' );
		f.add( P, 'mat', [ 'original', 'silver3' ] ).name( 'material' ).onChange( onMaterial ).listen();
		f.add( P, 'post' ).name( 'silver3 post grade' ).listen();
		const s = f.addFolder( 'silver3 surface' ).close();
		const on = () => api.apply();
		s.add( P, 'tint', 0, 1, 0.01 ).name( 'colour tint (preset 0)' ).onChange( on ).listen();
		s.add( P, 'sceneLight', 0, 1, 0.01 ).name( 'scene light (0 = rig only)' ).onChange( on ).listen();
		s.add( P, 'lensTint', 0, 1, 0.01 ).name( 'glasses tint ×' ).onChange( () => onMaterial( P.mat ) );
		s.add( P, 'topShade', 0, 1.5, 0.01 ).name( 'top shade' ).onChange( on );
		s.add( P, 'wallShade', 0, 1.5, 0.01 ).name( 'wall shade' ).onChange( on );
		s.add( P, 'walls', [ 'colony', 'second colour' ] ).name( 'wall colour' ).onChange( on );
		s.addColor( P, 'wallColour' ).name( 'second colour' ).onChange( on );
		s.add( P, 'gradient', 0, 1, 0.01 ).name( 'height gradient' ).onChange( on );
		s.addColor( P, 'gradBase' ).name( 'gradient base' ).onChange( on );
		s.add( P, 'outline', [ 'ink', 'off' ] ).onChange( on ).listen();
		s.add( P, 'outlineOpacity', 0, 1, 0.01 ).name( 'outline opacity' ).onChange( on );
		s.add( P, 'outlinePx', 0.5, 4, 0.05 ).name( 'outline px @1080' ).listen();
		s.add( P, 'outlineBack', 0, 0.2, 0.001 ).name( 'outline depth push (m)' ).onChange( on );
		const g = f.addFolder( 'silver3 post' ).close();
		g.add( P, 'bloomThreshold', 0, 4, 0.01 ).name( 'bloom threshold' );
		g.add( P, 'bloomStrength', 0, 2, 0.01 ).name( 'bloom strength' );
		g.add( P, 'bloomRadius', 0, 1, 0.01 ).name( 'bloom radius' );
		g.add( P, 'exposure', - 3, 3, 0.01 ).name( 'exposure (EV)' );
		g.add( P, 'temperature', - 1, 1, 0.01 );
		g.add( P, 'wbTint', - 1, 1, 0.01 ).name( 'tint' );
		g.add( P, 'saturation', 0, 2, 0.01 );
		g.add( P, 'gamma', 0.4, 2.5, 0.01 );
		g.add( P, 'gain', 0.5, 1.5, 0.01 );
		g.add( P, 'contrast', - 1, 1, 0.01 );
		g.add( P, 'vignette', 0, 1, 0.01 );
		g.add( P, 'vignetteSoftness', 0, 1, 0.01 ).name( 'vignette softness' );
		g.add( P, 'grain', 0, 0.2, 0.001 );
		g.add( P, 'grainSize', 0.5, 4, 0.05 ).name( 'grain size (px @1080)' );
		return f;
	};
	return api;
}
