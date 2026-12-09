// PS2-era render mode for the Porcelain Unit × SEALER demo. Everything happens at runtime: the GLBs and every file
// under assets/ are untouched. Pieces:
//  - materials: per-vertex (Gouraud) lighting in display space (no linear workflow, no PBR), one directional key +
//    a two-colour ambient, a static sphere-map "chrome" for metals / lacquer / lenses, per-vertex linear fog;
//  - textures: downsampled in memory (canvas) to 256 px (face 512), bilinear + mip bias, no anisotropy;
//  - shadows: planar projected "stencil" shadows (hard, one darkening per pixel through the stencil buffer);
//  - frame: rendered at 640×448 (or 512×448 / 320×224 / 448 lines) with no MSAA, a bright-pass glow added on top,
//    video-range gamut crush, RGB565 quantisation with a 4×4 ordered dither, then a soft bilinear upscale to the window
//    (4:3 pillarbox by default) with optional scanlines / field-interlace flicker and a vignette.
import * as THREE from 'three';

export const RESOLUTIONS = { '640×448 (NTSC)': [ 640, 448 ], '512×448': [ 512, 448 ], '320×224 (low)': [ 320, 224 ], '448 lines, fill window': null };
export const COLOUR_DEPTHS = { '16-bit (RGB565)': [ 31, 63, 31 ], '15-bit (RGB555)': [ 31, 31, 31 ], '24-bit (no banding)': [ 255, 255, 255 ] };
export const INTERLACE = [ 'off', 'scanlines', 'field flicker' ];

export const P = {
	resolution: '640×448 (NTSC)', aspect43: true, soft: 0.65, colourDepth: '16-bit (RGB565)', dither: 1.0, crush: 0.6,
	texSize: 256, faceSize: 512, mipBias: 0.75,
	fog: true, fogNear: 6.5, fogFar: 19, fogColour: '#5d6672',
	glow: 0.35, glowThreshold: 0.86, interlace: 'field flicker', interlaceAmount: 0.1, vignette: 0.35,
	cap30: true, shadows: 'stencil', chrome: 1.0, key: 1.0, ambient: 1.0,
};

const raw = ( c ) => c.clone().convertLinearToSRGB(); // Color (linear) -> display-space values used as-is in PS2 shaders
const hexRaw = ( hex ) => new THREE.Color().setStyle( hex, THREE.LinearSRGBColorSpace ); // '#rrggbb' digits kept as display values
const hexVec = ( hex ) => new THREE.Vector3( ...hexRaw( hex ).toArray() );

// ------------------------------------------------------------------------------------------------ shared uniforms
const KEY_DIR = new THREE.Vector3( 2.6, 4.6 - 0.9, 4.2 ).normalize(); // toward the studio key light
const G = {
	uKeyDir: { value: KEY_DIR.clone() },
	uKeyColor: { value: new THREE.Vector3( 0.9, 0.89, 0.86 ) },
	uSkyColor: { value: new THREE.Vector3( 0.52, 0.55, 0.62 ) },
	uGroundColor: { value: new THREE.Vector3( 0.26, 0.24, 0.24 ) },
	uFogColor: { value: hexVec( P.fogColour ) },
	uFogNear: { value: P.fogNear }, uFogFar: { value: P.fogFar }, uFogOn: { value: 1 },
	uMipBias: { value: P.mipBias },
	uEnvMap: { value: null },
	uChrome: { value: P.chrome },
	uFillDir: { value: new THREE.Vector3( 0, 1, 0 ) }, uFillColor: { value: new THREE.Vector3( 0, 0, 0 ) }, // a second, per-scene light (the jelly)
	uJellyCore: { value: 0.35 }, uJellyRim: { value: 1.1 }, // jelly glow (PS2): from within + fresnel rim
	uLensGlint: { value: 0.3 }, // how much of the sphere map the lens shows (space: more, so the jelly reads in it)
};
const BASE_KEY = G.uKeyColor.value.clone(), BASE_SKY = G.uSkyColor.value.clone(), BASE_GROUND = G.uGroundColor.value.clone(), BASE_FILL = new THREE.Vector3();
const STUDIO_LIGHTS = { keyDir: KEY_DIR.clone(), key: BASE_KEY.clone(), sky: BASE_SKY.clone(), ground: BASE_GROUND.clone(), fill: new THREE.Vector3(), fillDir: new THREE.Vector3( 0, 1, 0 ) };

const VERT = /* glsl */`
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
uniform vec3 uKeyDir, uKeyColor, uSkyColor, uGroundColor, uFillDir, uFillColor;
uniform float uFogNear, uFogFar;
varying vec3 vLight;
varying vec2 vUv, vEnvUv;
varying float vFog;
#ifdef HAS_FACE
	varying vec2 vFaceUv;
#endif
#ifdef HAS_SEAL
	attribute float sealFade;
	varying float vSealFade;
#endif
#ifdef USE_COLOR
	varying vec3 vVColor;
#endif
#ifdef JELLY
	attribute vec4 _trans;
	attribute vec4 _emit;
	varying vec3 vJCol, vJEmit;
	varying float vFres;
#endif
void main() {
	vUv = uv;
	#ifdef HAS_FACE
		vFaceUv = uv1;
	#endif
	#ifdef HAS_SEAL
		vSealFade = sealFade;
	#endif
	#ifdef USE_COLOR
		vVColor = pow( max( color.rgb, 0.0 ), vec3( 1.0 / 2.2 ) ); // glTF vertex colours are linear
	#endif
	#ifdef JELLY
		vJCol = pow( max( JELLY_COL, 0.0 ), vec3( 1.0 / 2.2 ) ); // baked linear colours -> display space
		vJEmit = pow( max( _emit.rgb * 0.25, 0.0 ), vec3( 1.0 / 2.2 ) );
	#endif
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
	vec3 nView = normalize( transformedNormal );
	vec3 nWorld = normalize( ( vec4( nView, 0.0 ) * viewMatrix ).xyz );
	// Gouraud: lighting evaluated per vertex and interpolated
	vLight = mix( uGroundColor, uSkyColor, nWorld.y * 0.5 + 0.5 ) + uKeyColor * max( dot( nWorld, uKeyDir ), 0.0 )
		+ uFillColor * max( dot( nWorld, uFillDir ), 0.0 );
	#ifdef JELLY
		vFres = 1.0 - abs( dot( nView, normalize( - mvPosition.xyz ) ) ); // per-vertex fresnel
	#endif
	// sphere-map reflection coordinates, per vertex (the classic PS2 chrome)
	vec3 r = reflect( normalize( mvPosition.xyz ), nView );
	float m = 2.0 * sqrt( r.x * r.x + r.y * r.y + ( r.z + 1.0 ) * ( r.z + 1.0 ) );
	vEnvUv = r.xy / max( m, 1e-4 ) + 0.5;
	vFog = clamp( ( - mvPosition.z - uFogNear ) / max( uFogFar - uFogNear, 1e-3 ), 0.0, 1.0 );
}`;

const FRAG = /* glsl */`
uniform vec3 uColor, uEmissive, uFogColor;
uniform float uOpacity, uMipBias, uEnvAmount, uEnvTint, uDiffuse, uFogOn, uChrome, uLensGlint;
uniform sampler2D uEnvMap;
#ifdef HAS_MAP
	uniform sampler2D uMap;
#endif
#ifdef HAS_COAT
	uniform sampler2D uCoatMap;
	uniform float uCoatEnv;
#endif
#ifdef HAS_FACE
	uniform sampler2D uFace;
	varying vec2 vFaceUv;
#endif
#ifdef HAS_SEAL
	varying float vSealFade;
#endif
#ifdef USE_COLOR
	varying vec3 vVColor;
#endif
#ifdef JELLY
	varying vec3 vJCol, vJEmit;
	varying float vFres;
	uniform float uJellyCore, uJellyRim;
#endif
#ifdef IS_LED
	uniform sampler2D uLedTex;
	uniform float uLedStrength, uLedGhost, uLedVisor;
	uniform vec3 uLedColA, uLedColB;
#endif
varying vec3 vLight;
varying vec2 vUv, vEnvUv;
varying float vFog;
void main() {
	vec3 base = uColor;
	#ifdef HAS_MAP
		base *= texture2D( uMap, vUv, uMipBias ).rgb;
	#endif
	#ifdef USE_COLOR
		base *= vVColor;
	#endif
	#ifdef HAS_FACE
		if ( all( greaterThanEqual( vFaceUv, vec2( 0.0 ) ) ) && all( lessThanEqual( vFaceUv, vec2( 1.0 ) ) ) ) {
			vec4 f = texture2D( uFace, vFaceUv, uMipBias * 0.5 ); // premultiplied, display space
			base = base * ( 1.0 - f.a ) + f.rgb;
		}
	#endif
	vec3 c = base * vLight * uDiffuse;
	float env = uEnvAmount;
	#ifdef HAS_COAT
		env += uCoatEnv * texture2D( uCoatMap, vUv, uMipBias ).r;
	#endif
	c += texture2D( uEnvMap, vEnvUv ).rgb * mix( vec3( 1.0 ), base, uEnvTint ) * env * uChrome;
	c += uEmissive;
	float a = uOpacity;
	#ifdef HAS_SEAL
		a *= vSealFade;
	#endif
	#ifdef JELLY
		// the jelly: baked colour lit per vertex + its own glow (core + per-vertex fresnel rim)
		vec3 glow = vJCol * ( uJellyCore + uJellyRim * vFres * vFres ) + vJEmit;
		#ifdef JELLY_ADD
			c = glow * 0.4 + texture2D( uEnvMap, vEnvUv ).rgb * 0.15 * vFres * uChrome; // additive bell
			gl_FragColor = vec4( clamp( c * ( 1.0 - vFog * uFogOn ), 0.0, 1.0 ), 1.0 ); // additive: haze fades it out
			return;
		#else
			c = vJCol * vLight * 0.8 + glow * 0.5;
		#endif
	#endif
	#ifdef IS_LED
		// the SEALER's LED face: one glyph texel per dot (closest), red, bright enough to feed the glow pass
		vec2 ledT = ( floor( vec2( vUv.x, 1.0 - vUv.y ) * vec2( 20.0, 18.0 ) ) + 0.5 ) / vec2( 20.0, 18.0 );
		float lit = texture2D( uLedTex, ledT ).r;
		// drawn additively after the visor: only the dots' light, through the visor's transmittance, haze applied
		c = pow( mix( uLedColA, uLedColB, lit * lit * lit * lit ) * mix( uLedGhost, 1.0, lit ) * uLedStrength * uLedVisor, vec3( 1.0 / 2.2 ) );
		gl_FragColor = vec4( clamp( c * ( 1.0 - vFog * uFogOn ), 0.0, 1.0 ), 1.0 );
		return;
	#endif
	#ifdef IS_LENS
		// tinted lens as a multiply (dst x transmittance): uColor is the transmittance, the env glint lightens it
		c = min( uColor + texture2D( uEnvMap, vEnvUv ).rgb * uLensGlint * uChrome, vec3( 1.0 ) );
		c = mix( c, vec3( 1.0 ), vFog * uFogOn );
		gl_FragColor = vec4( c, 1.0 );
		return;
	#endif
	c = mix( c, uFogColor, vFog * uFogOn );
	gl_FragColor = vec4( clamp( c, 0.0, 1.0 ), a );
}`;

const SHADOW_VERT = /* glsl */`
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
uniform vec3 uKeyDir;
uniform float uFogNear, uFogFar;
varying float vFog;
void main() {
	#include <morphinstance_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinbase_vertex>
	#include <skinning_vertex>
	vec4 wp = modelMatrix * vec4( transformed, 1.0 );
	vec3 d = - uKeyDir; // the light travels down along -uKeyDir: flatten onto the floor (y = 0) along it
	wp.xyz += d * ( wp.y / max( - d.y, 0.05 ) );
	wp.y = 0.004;
	vec4 mv = viewMatrix * wp;
	gl_Position = projectionMatrix * mv;
	vFog = clamp( ( - mv.z - uFogNear ) / max( uFogFar - uFogNear, 1e-3 ), 0.0, 1.0 );
}`;
const SHADOW_FRAG = /* glsl */`
uniform float uFogOn;
varying float vFog;
void main() { gl_FragColor = vec4( 0.05, 0.05, 0.08, 0.55 * ( 1.0 - vFog * uFogOn ) ); }`;

const FS_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

export function createPS2( renderer ) {
	const fsMesh = new THREE.Mesh( new THREE.PlaneGeometry( 2, 2 ) );
	fsMesh.frustumCulled = false;
	const fsCam = new THREE.OrthographicCamera( - 1, 1, 1, - 1, 0, 1 );
	const pass = ( material, target ) => {
		fsMesh.material = material;
		renderer.setRenderTarget( target );
		renderer.render( fsMesh, fsCam );
	};
	const rtOpts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false };
	const lowRT = new THREE.WebGLRenderTarget( 640, 448, { ...rtOpts, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, stencilBuffer: true } );
	const quantRT = new THREE.WebGLRenderTarget( 640, 448, rtOpts );
	const glowA = new THREE.WebGLRenderTarget( 160, 112, rtOpts ), glowB = glowA.clone();
	const faceRT = new THREE.WebGLRenderTarget( P.faceSize, P.faceSize, {
		generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
		wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
	} );

	const brightMat = new THREE.ShaderMaterial( {
		uniforms: { tSrc: { value: null }, uThreshold: { value: P.glowThreshold } }, vertexShader: FS_VERT, depthTest: false,
		fragmentShader: `uniform sampler2D tSrc; uniform float uThreshold; varying vec2 vUv;
			void main() { vec3 c = texture2D( tSrc, vUv ).rgb; float l = max( c.r, max( c.g, c.b ) );
				gl_FragColor = vec4( c * smoothstep( uThreshold, 1.0, l ), 1.0 ); }`,
	} );
	const blurMat = new THREE.ShaderMaterial( {
		uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } }, vertexShader: FS_VERT, depthTest: false,
		fragmentShader: `uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
			void main() { vec3 c = texture2D( tSrc, vUv ).rgb * 0.2270;
				c += ( texture2D( tSrc, vUv + uDir * 1.3846 ).rgb + texture2D( tSrc, vUv - uDir * 1.3846 ).rgb ) * 0.3162;
				c += ( texture2D( tSrc, vUv + uDir * 3.2308 ).rgb + texture2D( tSrc, vUv - uDir * 3.2308 ).rgb ) * 0.0703;
				gl_FragColor = vec4( c, 1.0 ); }`,
	} );
	const quantMat = new THREE.ShaderMaterial( {
		uniforms: { tSrc: { value: lowRT.texture }, tGlow: { value: glowA.texture }, uGlow: { value: P.glow }, uLevels: { value: new THREE.Vector3( 31, 63, 31 ) },
			uDither: { value: P.dither }, uCrush: { value: P.crush } },
		vertexShader: FS_VERT, depthTest: false,
		fragmentShader: `uniform sampler2D tSrc, tGlow; uniform float uGlow, uDither, uCrush; uniform vec3 uLevels; varying vec2 vUv;
			const float bayer[16] = float[16]( 0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5. );
			void main() {
				vec3 c = texture2D( tSrc, vUv ).rgb + texture2D( tGlow, vUv ).rgb * uGlow;  // MGS2/ICO glow smear
				c = clamp( c, 0.0, 1.0 );
				float l = dot( c, vec3( 0.299, 0.587, 0.114 ) );
				c = mix( c, mix( vec3( l ), c, 0.85 ), uCrush );                         // a little less saturation
				c = mix( c, 16.0 / 255.0 + c * ( 219.0 / 255.0 ), uCrush );              // video range: lifted blacks, dim whites
				int i = int( mod( gl_FragCoord.y, 4.0 ) ) * 4 + int( mod( gl_FragCoord.x, 4.0 ) );
				float b = ( bayer[ i ] + 0.5 ) / 16.0 - 0.5;                              // 4x4 ordered dither
				c = floor( c * uLevels + 0.5 + b * uDither ) / uLevels;                   // RGB565 / 555
				gl_FragColor = vec4( clamp( c, 0.0, 1.0 ), 1.0 );
			}`,
	} );
	const presentMat = new THREE.ShaderMaterial( {
		uniforms: { tSrc: { value: quantRT.texture }, uSrcRes: { value: new THREE.Vector2( 640, 448 ) }, uRect: { value: new THREE.Vector4( 0, 0, 1, 1 ) },
			uSoft: { value: P.soft }, uScan: { value: 0 }, uField: { value: 0 }, uVignette: { value: P.vignette } },
		vertexShader: FS_VERT, depthTest: false,
		fragmentShader: `uniform sampler2D tSrc; uniform vec2 uSrcRes; uniform vec4 uRect; uniform float uSoft, uScan, uField, uVignette; varying vec2 vUv;
			void main() {
				vec2 p = ( vUv - uRect.xy ) / uRect.zw;
				if ( any( lessThan( p, vec2( 0.0 ) ) ) || any( greaterThan( p, vec2( 1.0 ) ) ) ) { gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 ); return; }
				vec2 px = p * uSrcRes;
				vec3 c = mix( texture2D( tSrc, ( floor( px ) + 0.5 ) / uSrcRes ).rgb, texture2D( tSrc, p ).rgb, uSoft ); // soft upscale
				c *= 1.0 - uScan * mod( floor( px.y ) + uField, 2.0 );                    // scanlines / alternating fields
				vec2 q = p - 0.5;
				c *= 1.0 - uVignette * dot( q, q ) * 1.6;
				gl_FragColor = vec4( c, 1.0 );
			}`,
	} );
	const shadowMat = new THREE.ShaderMaterial( {
		uniforms: { uKeyDir: G.uKeyDir, uFogNear: G.uFogNear, uFogFar: G.uFogFar, uFogOn: G.uFogOn },
		vertexShader: SHADOW_VERT, fragmentShader: SHADOW_FRAG, transparent: true, depthWrite: false,
		stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
	} );
	const ENV_BODY = `vec2 p = vUv * 2.0 - 1.0; float r2 = dot( p, p );
		vec3 n = vec3( p, sqrt( max( 1.0 - r2, 0.0 ) ) ); vec3 r = uViewRot * reflect( vec3( 0.0, 0.0, - 1.0 ), n );`;
	const ENV_TAIL = `vec3 c = 1.0 - exp( - e * 1.8 );
		c = clamp( ( pow( c, vec3( 1.0 / 2.2 ) ) - 0.5 ) * 1.3 + 0.5, 0.0, 1.0 );
		gl_FragColor = vec4( c, 1.0 ); }`;
	const envMats = [
		new THREE.ShaderMaterial( { uniforms: { tSrc: { value: null }, uViewRot: { value: new THREE.Matrix3() } }, vertexShader: FS_VERT, depthTest: false,
			fragmentShader: `uniform sampler2D tSrc; uniform mat3 uViewRot; varying vec2 vUv; void main() { ${ ENV_BODY }
				vec2 uv = vec2( atan( r.z, r.x ) * 0.15915494 + 0.5, asin( clamp( r.y, - 1.0, 1.0 ) ) * 0.31830989 + 0.5 );
				vec3 e = texture2D( tSrc, uv ).rgb; ${ ENV_TAIL }` } ),
		new THREE.ShaderMaterial( { uniforms: { tSrc: { value: null }, uViewRot: { value: new THREE.Matrix3() } }, vertexShader: FS_VERT, depthTest: false,
			fragmentShader: `uniform samplerCube tSrc; uniform mat3 uViewRot; varying vec2 vUv; void main() { ${ ENV_BODY }
				vec3 e = textureCube( tSrc, r ).rgb; ${ ENV_TAIL }` } ),
	];

	const mats = []; // { mat, src } for texture-size changes
	const texCache = new Map();
	function downsample( tex, size ) {
		const key = tex.uuid + '/' + size;
		if ( texCache.has( key ) ) return texCache.get( key );
		const img = tex.image;
		const c = document.createElement( 'canvas' );
		c.width = c.height = Math.min( size, img.width || size );
		const g = c.getContext( '2d' );
		g.imageSmoothingEnabled = true;
		g.imageSmoothingQuality = 'high';
		g.drawImage( img, 0, 0, c.width, c.height );
		const t = new THREE.CanvasTexture( c );
		t.flipY = tex.flipY;
		t.colorSpace = THREE.NoColorSpace; // sample the stored (display-space) values: PS2 lighting is in display space
		t.wrapS = tex.wrapS;
		t.wrapT = tex.wrapT;
		t.anisotropy = 1;
		t.minFilter = THREE.LinearMipmapLinearFilter;
		t.magFilter = THREE.LinearFilter;
		texCache.set( key, t );
		return t;
	}

	function makeMaterial( src, role ) {
		const defines = {};
		const metal = src.metalnessMap ? 0 : ( src.metalness ?? 0 );
		const rough = src.roughnessMap ? 0.3 : ( src.roughness ?? 0.5 );
		const coat = src.clearcoat ?? 0;
		const trans = src.transmission ?? 0;
		const u = {
			...G,
			uColor: { value: src.color ? raw( src.color ) : new THREE.Color( 1, 1, 1 ) },
			uEmissive: { value: src.emissive ? raw( src.emissive.clone().multiplyScalar( src.emissiveIntensity ?? 1 ) ) : new THREE.Color( 0, 0, 0 ) },
			uOpacity: { value: src.transparent ? src.opacity : 1 },
			uEnvAmount: { value: metal * ( 1.0 - 0.5 * rough ) + coat * 0.22 },
			uEnvTint: { value: metal > 0.5 ? 1 : 0 },
			uDiffuse: { value: 1.0 - 0.8 * metal },
		};
		if ( src.map ) {
			defines.HAS_MAP = '';
			u.uMap = { value: downsample( src.map, P.texSize ) };
		}
		if ( role === 'body' || role === 'seal' ) {
			defines.HAS_FACE = '';
			defines.USE_UV1 = '';
			u.uFace = { value: faceRT.texture };
			u.uEnvAmount.value = 0;
			if ( src.clearcoatMap ) {
				defines.HAS_COAT = '';
				u.uCoatMap = { value: downsample( src.clearcoatMap, P.texSize ) };
				u.uCoatEnv = { value: 0.18 };
			}
		}
		if ( role === 'seal' ) defines.HAS_SEAL = '';
		if ( role === 'lens' ) defines.IS_LENS = '';
		if ( role === 'led' && api.ledUniforms ) { // the SEALER LED face shares its glyph texture / strength with the Modern material
			defines.IS_LED = '';
			const { uLedTex, uLedStrength, uLedGhost, uLedColA, uLedColB, uLedVisor } = api.ledUniforms;
			Object.assign( u, { uLedTex, uLedStrength, uLedGhost, uLedColA, uLedColB, uLedVisor } );
		}
		const jelly = role && role.startsWith( 'jelly' ) ? role.split( ':' ) : null; // jelly:<add|solid>:<color|trans>
		if ( jelly ) {
			defines.JELLY = '';
			defines.JELLY_COL = jelly[ 2 ] === 'trans' ? '_trans.rgb' : 'color.rgb';
			if ( jelly[ 1 ] === 'add' ) defines.JELLY_ADD = '';
		}
		const see = trans > 0.5 || role === 'seal' || role === 'lens' || role === 'led' || ( jelly && jelly[ 1 ] === 'add' );
		const m = new THREE.ShaderMaterial( {
			name: 'ps2_' + src.name, uniforms: u, defines, vertexShader: VERT, fragmentShader: FRAG,
			side: src.side, vertexColors: src.vertexColors || !! jelly, transparent: src.transparent || see,
			depthWrite: ! see && src.depthWrite,
		} );
		if ( ( jelly && jelly[ 1 ] === 'add' ) || role === 'led' ) m.blending = THREE.AdditiveBlending;
		if ( trans > 0.5 && role !== 'lens' ) { // resin / silicone / clear plastic: see-through with a glint
			u.uOpacity.value = 0.35;
			u.uEnvAmount.value = 0.5;
		}
		if ( role === 'lens' ) { // multiply blending: result = framebuffer x lens transmittance
			m.blending = THREE.CustomBlending;
			m.blendSrc = THREE.DstColorFactor;
			m.blendDst = THREE.ZeroFactor;
		}
		mats.push( { mat: m, src } );
		return m;
	}

	function addShadow( o ) {
		let c;
		if ( o.isSkinnedMesh ) {
			c = new THREE.SkinnedMesh( o.geometry, shadowMat );
			c.bind( o.skeleton, o.bindMatrix );
			c.bindMode = o.bindMode;
		} else c = new THREE.Mesh( o.geometry, shadowMat );
		if ( o.morphTargetInfluences ) {
			c.morphTargetInfluences = o.morphTargetInfluences; // shared: the driven correctives move the shadow too
			c.morphTargetDictionary = o.morphTargetDictionary;
		}
		c.position.copy( o.position );
		c.quaternion.copy( o.quaternion );
		c.scale.copy( o.scale );
		c.frustumCulled = false;
		c.visible = false;
		c.userData.ps2Shadow = true;
		o.parent.add( c );
		o.userData.ps2ShadowMesh = c;
	}

	const api = {
		P, G, enabled: false, faceRT, lowRT, field: 0,
		rect: presentMat.uniforms.uRect.value, // the picture on the canvas (uv x, y, w, h; the rest is black bars), set each render
		// make PS2 twins for every mesh under root (idempotent): material + planar shadow clone
		prepare( root, roleOf = () => null ) {
			const meshes = [];
			root.traverse( ( o ) => { if ( o.isMesh && ! o.userData.ps2Shadow && ! o.userData.ps2Mat && ! o.userData.noPs2 ) meshes.push( o ); } );
			for ( const o of meshes ) {
				const role = roleOf( o );
				o.userData.modernMat = o.material;
				o.userData.ps2Mat = makeMaterial( o.material, role );
				if ( role === 'lens' ) api.lensMat = o.userData.ps2Mat;
				if ( o.castShadow && role !== 'floor' ) addShadow( o );
			}
			api.applyTo( root );
		},
		applyTo( root ) {
			root.traverse( ( o ) => {
				if ( o.userData.ps2Mat ) o.material = api.enabled ? o.userData.ps2Mat : o.userData.modernMat;
				if ( o.userData.ps2ShadowMesh ) o.userData.ps2ShadowMesh.visible = api.enabled && api.shadowsAllowed && P.shadows === 'stencil' && o.visible;
			} );
		},
		// a sphere map (the PS2 chrome) from an equirect texture or a cube render target. Without a camera it is made
		// as seen from one looking down -Z and never moves (studio); with one it is re-made for that view (space)
		makeEnv( src, rt = null, cam = null ) {
			rt ??= new THREE.WebGLRenderTarget( 256, 256, rtOpts );
			const m = envMats[ src.isCubeTexture ? 1 : 0 ];
			m.uniforms.tSrc.value = src;
			if ( cam ) m.uniforms.uViewRot.value.setFromMatrix4( cam.matrixWorld );
			else m.uniforms.uViewRot.value.identity();
			pass( m, rt );
			renderer.setRenderTarget( null );
			return rt;
		},
		setEnv( tex ) { G.uEnvMap.value = tex; },
		// per-scene lights for the Gouraud shader: key (direction toward it), sky/ground ambient, a fill (direction toward it)
		setLights( L = STUDIO_LIGHTS ) {
			G.uKeyDir.value.copy( L.keyDir ).normalize();
			BASE_KEY.copy( L.key );
			BASE_SKY.copy( L.sky );
			BASE_GROUND.copy( L.ground );
			BASE_FILL.copy( L.fill );
			G.uFillDir.value.copy( L.fillDir ).normalize();
			api.apply();
		},
		shadowsAllowed: true,
		ledUniforms: null,
		setLens( linearColour ) { // the Modern lens colour already encodes the tint: its display value is the transmittance
			if ( api.lensMat ) api.lensMat.uniforms.uColor.value.copy( raw( linearColour ) );
		},
		// size of the internal frame and the display rectangle for the current window
		internalSize() {
			const r = RESOLUTIONS[ P.resolution ];
			const aspect = P.aspect43 ? 4 / 3 : innerWidth / innerHeight;
			return r ? r : [ Math.round( 448 * aspect ), 448 ];
		},
		cameraAspect() { return P.aspect43 ? 4 / 3 : innerWidth / innerHeight; },
		apply() { // push P into uniforms / targets
			const [ w, h ] = api.internalSize();
			if ( lowRT.width !== w || lowRT.height !== h ) {
				lowRT.setSize( w, h );
				quantRT.setSize( w, h );
				glowA.setSize( Math.ceil( w / 4 ), Math.ceil( h / 4 ) );
				glowB.setSize( Math.ceil( w / 4 ), Math.ceil( h / 4 ) );
			}
			if ( faceRT.width !== P.faceSize ) faceRT.setSize( P.faceSize, P.faceSize );
			presentMat.uniforms.uSrcRes.value.set( w, h );
			presentMat.uniforms.uSoft.value = P.soft;
			presentMat.uniforms.uVignette.value = P.vignette;
			presentMat.uniforms.uScan.value = P.interlace === 'off' ? 0 : P.interlaceAmount;
			quantMat.uniforms.uGlow.value = P.glow;
			quantMat.uniforms.uDither.value = P.dither;
			quantMat.uniforms.uCrush.value = P.crush;
			quantMat.uniforms.uLevels.value.set( ...COLOUR_DEPTHS[ P.colourDepth ] );
			brightMat.uniforms.uThreshold.value = P.glowThreshold;
			G.uFogOn.value = P.fog ? 1 : 0;
			G.uFogNear.value = P.fogNear;
			G.uFogFar.value = P.fogFar;
			G.uFogColor.value.copy( hexVec( P.fogColour ) );
			G.uMipBias.value = P.mipBias;
			G.uChrome.value = P.chrome;
			G.uKeyColor.value.copy( BASE_KEY ).multiplyScalar( P.key );
			G.uSkyColor.value.copy( BASE_SKY ).multiplyScalar( P.ambient );
			G.uGroundColor.value.copy( BASE_GROUND ).multiplyScalar( P.ambient );
			G.uFillColor.value.copy( BASE_FILL ).multiplyScalar( P.key );
			for ( const { mat, src } of mats ) {
				if ( mat.uniforms.uMap ) mat.uniforms.uMap.value = downsample( src.map, P.texSize );
				if ( mat.uniforms.uCoatMap ) mat.uniforms.uCoatMap.value = downsample( src.clearcoatMap, P.texSize );
			}
		},
		render( scene, camera ) {
			const [ w, h ] = api.internalSize();
			const bg = scene.background;
			scene.background = null;
			renderer.setClearColor( hexRaw( P.fogColour ), 1 );
			renderer.setRenderTarget( lowRT );
			renderer.render( scene, camera );
			api.sceneInfo = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
			scene.background = bg;
			if ( P.glow > 0 ) {
				brightMat.uniforms.tSrc.value = lowRT.texture;
				pass( brightMat, glowA );
				for ( let i = 0; i < 2; i ++ ) {
					blurMat.uniforms.tSrc.value = glowA.texture;
					blurMat.uniforms.uDir.value.set( 1 / glowA.width, 0 );
					pass( blurMat, glowB );
					blurMat.uniforms.tSrc.value = glowB.texture;
					blurMat.uniforms.uDir.value.set( 0, 1 / glowA.height );
					pass( blurMat, glowA );
				}
			}
			pass( quantMat, quantRT );
			const cw = innerWidth, ch = innerHeight;
			const rect = presentMat.uniforms.uRect.value;
			if ( P.aspect43 ) {
				const a = cw / ch;
				if ( a > 4 / 3 ) rect.set( ( 1 - ( 4 / 3 ) / a ) / 2, 0, ( 4 / 3 ) / a, 1 );
				else rect.set( 0, ( 1 - a / ( 4 / 3 ) ) / 2, 1, a / ( 4 / 3 ) );
			} else rect.set( 0, 0, 1, 1 );
			api.field = P.interlace === 'field flicker' && ! api.freezeField ? 1 - api.field : 0;
			presentMat.uniforms.uField.value = api.field;
			pass( presentMat, null );
			renderer.setClearColor( 0x000000, 1 );
			return [ w, h ];
		},
	};
	return api;
}
