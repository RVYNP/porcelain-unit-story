// The hi-fi jelly: the locked studio jelly (STUDIO_LOCKED stack3) at render level, its exact 192-frame loop, and its
// skin shaders rebuilt live from view-independent UV bakes + the animated reaction-diffusion pattern. See JELLY_HIFI.md.
//
//   import { createJellyHiFi } from './jelly_hifi.js';
//   const jelly = await createJellyHiFi( renderer, { base: './assets/jelly_hifi/' } );
//   scene.add( jelly.group );           // J_StagePivot space, Y-up, metres (the studio has it at x1.4; space.js at x115)
//   jelly.update( t );                  // seconds; runs the GPU evaluation passes for that time (loop = 8 s)
//   jelly.setEnv( pmremTexture );       // reflections (PMREM / cube-UV texture), optional
//   jelly.setMode( 'modern' | 'ps2', ps2Api );   // PS2: per-vertex lit, display space (ps2.js unchanged)
//   jelly.dispose();
//
// Motion: positions are never stored per render vertex and frame. The GPU evaluates them every frame from small driver
// textures (all 192 frames, uint16, frames on rows) with the jelly's own construction rules:
//   bell      34,050 verts straight from the VAT (render level = viewport level), normals from the VAT (oct 8:8)
//   arms      329,912 render verts (Subdivision 1 of Solidify of the pc2 cache) = a fixed linear stencil of the 41,242
//             cache verts and normals (fit_stencils.py, exact to 0.2 mm world) + 1,979 lip verts from their own VAT
//   tentacles 59,216 verts = Curve to Mesh: ring centre + r (cos k45 N + sin k45 B) from 7,402 ring frames
//   gonads, canals  BD2_BindSurface: sum w_i P_bell[i] + d normalize( sum w_i N_bell[i] )
//   rhopalia  BD2_BindFrame: a frame from six bell verts
//   manubrium 13,442 render verts = linear stencil of its 3,330 surface-deformed verts
//   normals of every derived part: Blender's corner-angle-weighted vertex normal, from the evaluated positions
// Frames are interpolated linearly (as the pc2 Mesh Cache does); frame 192 -> 1 closes the loop by construction.
import * as THREE from 'three';

const TW = 4096; // width of every data texture / evaluation target (texel i = ( i % 4096, i / 4096 ))
const NF = 192, FPS = 24;

// ------------------------------------------------------------------------------------------------ loading
async function gunzip( url ) {
	const r = await fetch( url );
	if ( ! r.ok ) throw new Error( `${url}: HTTP ${r.status}` );
	return new Uint8Array( await new Response( r.body.pipeThrough( new DecompressionStream( 'gzip' ) ) ).arrayBuffer() );
}

function decodeVat( bytes, F, S ) { // 2nd-order frame deltas, zigzag, 3 byte planes (build_geom.py) -> Uint16 frames
	const n = F * S, out = new Uint16Array( n ), vel = new Int32Array( S ), pos = new Int32Array( S );
	for ( let f = 0; f < F; f ++ ) {
		const b = f * S;
		for ( let i = 0; i < S; i ++ ) {
			const z = bytes[ b + i ] | ( bytes[ n + b + i ] << 8 ) | ( bytes[ 2 * n + b + i ] << 16 );
			const d = ( z >>> 1 ) ^ - ( z & 1 );
			if ( f === 0 ) pos[ i ] = d;
			else { vel[ i ] = f === 1 ? d : vel[ i ] + d; pos[ i ] += vel[ i ]; }
			out[ b + i ] = pos[ i ];
		}
	}
	return out;
}

// the lite tier's VATs (build_lite.py, codec "d2tree"): positions only, n texels per frame (unpadded), 2nd-order frame
// deltas minus the parent texel's on a spanning tree of the mesh, zigzag, `nb` byte planes -> Uint16 frames (padded rows)
function decodeVatTree( bytes, F, S, n, nb, parent, order ) {
	const C = n * 4, N = F * C, out = new Uint16Array( F * S );
	const d = new Int32Array( C ), vel = new Int32Array( C ), pos = new Int32Array( C );
	for ( let f = 0; f < F; f ++ ) {
		const b = f * C;
		for ( let j = 0; j < C; j ++ ) {
			let z = bytes[ b + j ];
			if ( nb > 1 ) z |= bytes[ N + b + j ] << 8;
			if ( nb > 2 ) z |= bytes[ 2 * N + b + j ] << 16;
			d[ j ] = ( z >>> 1 ) ^ - ( z & 1 );
		}
		for ( let k = 0; k < n; k ++ ) {
			const i = order[ k ], p = parent[ i ];
			if ( p >= 0 ) for ( let c = 0; c < 4; c ++ ) d[ i * 4 + c ] += d[ p * 4 + c ];
		}
		for ( let j = 0; j < C; j ++ ) {
			if ( f === 0 ) pos[ j ] = d[ j ];
			else { vel[ j ] = f === 1 ? d[ j ] : vel[ j ] + d[ j ]; pos[ j ] += vel[ j ]; }
			out[ f * S + j ] = pos[ j ];
		}
	}
	return out;
}

function undelta8( bytes, layerBytes ) { // frame delta mod 256 (build_tex.py)
	for ( let o = layerBytes; o < bytes.length; o ++ ) bytes[ o ] = ( bytes[ o ] + bytes[ o - layerBytes ] ) & 255;
	return bytes;
}

const TYPED = { float32: Float32Array, uint32: Uint32Array, uint16: Uint16Array, int32: Int32Array, uint8: Uint8Array };

function dataTex( arr, comps, kind ) { // 1D array -> TW-wide texture, padded
	const rows = Math.max( 1, Math.ceil( arr.length / comps / TW ) );
	const full = new arr.constructor( rows * TW * comps );
	full.set( arr );
	const F = { 1: [ THREE.RedIntegerFormat, THREE.RedFormat ], 2: [ THREE.RGIntegerFormat, THREE.RGFormat ], 4: [ THREE.RGBAIntegerFormat, THREE.RGBAFormat ] }[ comps ];
	const isInt = kind.endsWith( 'UI' );
	const type = kind.includes( '32F' ) ? THREE.FloatType : kind.includes( '32UI' ) ? THREE.UnsignedIntType : kind.includes( '16UI' ) ? THREE.UnsignedShortType : THREE.UnsignedByteType;
	const t = new THREE.DataTexture( full, TW, rows, isInt ? F[ 0 ] : F[ 1 ], type );
	t.internalFormat = kind;
	t.minFilter = t.magFilter = THREE.NearestFilter;
	t.generateMipmaps = false;
	t.needsUpdate = true;
	return t;
}

// ------------------------------------------------------------------------------------------------ GPU evaluation
const EVAL_VERT = /* glsl */`
in vec3 position;
void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;
const EVAL_HEAD = /* glsl */`
precision highp float; precision highp int; precision highp usampler2D; precision highp sampler2D;
uniform int uN;
ivec2 tc( int i ) { return ivec2( i & 4095, i >> 12 ); }
int vid() { ivec2 p = ivec2( gl_FragCoord.xy ); return p.y * 4096 + p.x; }
vec3 oct8( uint w ) {
	vec2 o = vec2( float( w >> 8u ), float( w & 255u ) ) / 255.0 * 2.0 - 1.0;
	vec3 v = vec3( o, 1.0 - abs( o.x ) - abs( o.y ) );
	float t = max( - v.z, 0.0 ); v.x += v.x >= 0.0 ? - t : t; v.y += v.y >= 0.0 ? - t : t;
	return normalize( v );
}
uniform float uOctMax; // the tube frames' oct range: 65535 (full), 1023 (lite)
vec3 oct16( uint a, uint b ) {
	vec2 o = vec2( float( a ), float( b ) ) / uOctMax * 2.0 - 1.0;
	vec3 v = vec3( o, 1.0 - abs( o.x ) - abs( o.y ) );
	float t = max( - v.z, 0.0 ); v.x += v.x >= 0.0 ? - t : t; v.y += v.y >= 0.0 ? - t : t;
	return normalize( v );
}
uniform int uF0, uF1; uniform float uW;
uvec4 vat( usampler2D t, int rpf, int f, int i ) { return texelFetch( t, ivec2( i & 4095, f * rpf + ( i >> 12 ) ), 0 ); }
`;
const K = {
	// VAT -> position (+ normal): bell, arm cache, manubrium base
	vat: /* glsl */`
uniform usampler2D uVat; uniform int uRPF, uHasN; uniform vec3 uLo, uStep;
layout( location = 0 ) out vec4 oPos; layout( location = 1 ) out vec4 oNrm;
void main() {
	int i = vid(); if ( i >= uN ) { oPos = vec4( 0 ); oNrm = vec4( 0 ); return; }
	uvec4 a = vat( uVat, uRPF, uF0, i ), b = vat( uVat, uRPF, uF1, i );
	oPos = vec4( uLo + mix( vec3( a.xyz ), vec3( b.xyz ), uW ) * uStep, 1.0 );
	oNrm = uHasN == 1 ? vec4( normalize( mix( oct8( a.w ), oct8( b.w ), uW ) ), 0.0 ) : vec4( 0.0 );
}`,
	// linear stencil over driver positions + normals; exceptions from their own VAT
	stencil: /* glsl */`
uniform sampler2D uDP, uDN; uniform usampler2D uHdr, uTerms, uExc; uniform int uExcRPF; uniform vec3 uExcLo, uExcStep;
layout( location = 0 ) out vec4 oPos;
void main() {
	int i = vid(); if ( i >= uN ) { oPos = vec4( 0 ); return; }
	uint h = texelFetch( uHdr, tc( i ), 0 ).x, cnt = h >> 24u, st = h & 0xFFFFFFu;
	if ( cnt == 0u ) {
		uvec4 a = vat( uExc, uExcRPF, uF0, int( st ) ), b = vat( uExc, uExcRPF, uF1, int( st ) );
		oPos = vec4( uExcLo + mix( vec3( a.xyz ), vec3( b.xyz ), uW ) * uExcStep, 1.0 ); return;
	}
	uvec2 t0 = texelFetch( uTerms, tc( int( st ) ), 0 ).xy;
	ivec2 c0 = tc( int( t0.x ) );
	vec3 ref = texelFetch( uDP, c0, 0 ).xyz;
	vec3 acc = ref + unpackHalf2x16( t0.y ).y * texelFetch( uDN, c0, 0 ).xyz;
	for ( uint k = 1u; k < cnt; k ++ ) {
		uvec2 t = texelFetch( uTerms, tc( int( st + k ) ), 0 ).xy;
		vec2 ab = unpackHalf2x16( t.y );
		ivec2 c = tc( int( t.x ) );
		acc += ab.x * ( texelFetch( uDP, c, 0 ).xyz - ref ) + ab.y * texelFetch( uDN, c, 0 ).xyz;
	}
	oPos = vec4( acc, 1.0 );
}`,
	// Curve to Mesh: 8 profile points per ring frame
	tube: /* glsl */`
uniform usampler2D uVat; uniform sampler2D uRad; uniform int uRPF; uniform vec3 uLo, uStep;
layout( location = 0 ) out vec4 oPos;
void main() {
	int i = vid(); if ( i >= uN ) { oPos = vec4( 0 ); return; }
	int r = i >> 3, k = i & 7;
	uvec4 a0 = vat( uVat, uRPF, uF0, 2 * r ), a1 = vat( uVat, uRPF, uF0, 2 * r + 1 );
	uvec4 b0 = vat( uVat, uRPF, uF1, 2 * r ), b1 = vat( uVat, uRPF, uF1, 2 * r + 1 );
	vec3 C = uLo + mix( vec3( a0.xyz ), vec3( b0.xyz ), uW ) * uStep;
	vec3 N = normalize( mix( oct16( a1.x, a1.y ), oct16( b1.x, b1.y ), uW ) );
	vec3 B = mix( oct16( a1.z, a1.w ), oct16( b1.z, b1.w ), uW ); B = normalize( B - N * dot( N, B ) );
	float rad = texelFetch( uRad, tc( r ), 0 ).x, an = float( k ) * 0.7853981634;
	oPos = vec4( C + rad * ( cos( an ) * N + sin( an ) * B ), 1.0 );
}`,
	// BD2_BindSurface
	bind: /* glsl */`
uniform sampler2D uBP, uBN; uniform usampler2D uBind;
layout( location = 0 ) out vec4 oPos;
void main() {
	int i = vid(); if ( i >= uN ) { oPos = vec4( 0 ); return; }
	uvec4 A = texelFetch( uBind, tc( 2 * i ), 0 ), Wt = texelFetch( uBind, tc( 2 * i + 1 ), 0 );
	ivec4 b = ivec4( A.x & 0xFFFFu, A.x >> 16, A.y & 0xFFFFu, A.y >> 16 );
	vec4 w = uintBitsToFloat( Wt );
	vec3 p = w.x * texelFetch( uBP, tc( b.x ), 0 ).xyz + w.y * texelFetch( uBP, tc( b.y ), 0 ).xyz + w.z * texelFetch( uBP, tc( b.z ), 0 ).xyz + w.w * texelFetch( uBP, tc( b.w ), 0 ).xyz;
	vec3 n = w.x * texelFetch( uBN, tc( b.x ), 0 ).xyz + w.y * texelFetch( uBN, tc( b.y ), 0 ).xyz + w.z * texelFetch( uBN, tc( b.z ), 0 ).xyz + w.w * texelFetch( uBN, tc( b.w ), 0 ).xyz;
	oPos = vec4( p + uintBitsToFloat( A.z ) * normalize( n ), 1.0 );
}`,
	// BD2_BindFrame
	frame: /* glsl */`
uniform sampler2D uBP; uniform usampler2D uFrame;
layout( location = 0 ) out vec4 oPos;
vec3 P( uint k ) { return texelFetch( uBP, tc( int( k ) ), 0 ).xyz; }
void main() {
	int i = vid(); if ( i >= uN ) { oPos = vec4( 0 ); return; }
	uvec4 A = texelFetch( uFrame, tc( 2 * i ), 0 ), Bv = texelFetch( uFrame, tc( 2 * i + 1 ), 0 );
	float g = uintBitsToFloat( A.w ); vec3 fl = uintBitsToFloat( Bv.xyz );
	vec3 c0 = P( A.x & 0xFFFFu ), c1 = P( A.x >> 16 );
	vec3 c = mix( c0, c1, g ), x = normalize( c1 - c0 );
	vec3 d = mix( P( A.z & 0xFFFFu ), P( A.z >> 16 ), g ) - mix( P( A.y & 0xFFFFu ), P( A.y >> 16 ), g );
	vec3 z = normalize( cross( x, d ) ), y = cross( z, x );
	oPos = vec4( c + x * fl.x + y * fl.y + z * fl.z, 1.0 );
}`,
	// Blender's vertex normal: corner angle x corner normal over the vertex's polygon corners
	fan: /* glsl */`
uniform sampler2D uP; uniform usampler2D uFanHdr, uCorners;
layout( location = 0 ) out vec4 oNrm;
void main() {
	int i = vid(); if ( i >= uN ) { oNrm = vec4( 0 ); return; }
	uint h = texelFetch( uFanHdr, tc( i ), 0 ).x, cnt = h >> 24u, st = h & 0xFFFFFFu;
	vec3 v = texelFetch( uP, tc( i ), 0 ).xyz, n = vec3( 0.0 );
	for ( uint k = 0u; k < cnt; k ++ ) {
		uvec2 c = texelFetch( uCorners, tc( int( st + k ) ), 0 ).xy;
		vec3 a = texelFetch( uP, tc( int( c.x ) ), 0 ).xyz - v, b = texelFetch( uP, tc( int( c.y ) ), 0 ).xyz - v;
		vec3 cr = cross( a, b ); float lc = length( cr );
		if ( lc > 1e-20 ) n += cr / lc * acos( clamp( dot( a, b ) / max( length( a ) * length( b ), 1e-30 ), - 1.0, 1.0 ) );
	}
	float ln = length( n ); // a vertex whose corners are all degenerate (zero area) has no normal: up, not NaN
	oNrm = vec4( ln > 1e-20 ? n / ln : vec3( 0.0, 0.0, 1.0 ), 0.0 );
}`,
};

// ------------------------------------------------------------------------------------------------ draw shading
// Principled (thin wall) approximated per light; transparent parts are drawn twice: a multiply pass (the background
// x the skin's transmittance) and an additive pass (reflection, diffuse/SSS, translucency, glow).
const SHADE_HEAD = /* glsl */`
#define RECIP_PI 0.3183098862
uniform float uFrame;                 // 0..192 (Blender frame - 1)
uniform float uExposure, uGlow;
uniform float uPointK; // gain on the scene's point lights (space.js's pink glow lights the characters, not the jelly)
uniform sampler2D uHaze; uniform int uHazeOn; uniform vec2 uHazeRes;
uniform int uDbg; // lab diagnostics (?dbg=): 1 transmission, 2 islands, 3 flush, 4 fringe, 5 arms cream, 6 base colour
uniform vec3 uInnerLight; // light reaching the bell's inside (subumbrella, gonads, canals, rhopalia, manubrium) through its wall
uniform vec3 uFill; // a soft all-round fill (radiance; the space scene's, 0 in the lab): diffuse + translucency only
// the set's haze between the lens and the jelly (lab only: Blender's holdout pass, rgb = in-scatter S, a = 1 - T):
// each blended layer maps x -> Tm x + T add + ( 1 - Tm ) S, which composes to the haze over the whole jelly
vec3 hazed( vec3 add, vec3 Tm ) {
	if ( uHazeOn == 0 ) return add;
	vec4 hz = texture2D( uHaze, vec2( gl_FragCoord.x / uHazeRes.x, 1.0 - gl_FragCoord.y / uHazeRes.y ) );
	return ( 1.0 - hz.a ) * add + ( 1.0 - clamp( Tm, 0.0, 1.0 ) ) * hz.rgb;
}
// the multiply pass (background x transmittance): exact on a linear target (the HDR pipeline, cube captures, ASCII);
// drawn straight onto a tone-mapped screen it can only be approximated in display space
vec4 mulOut( vec3 Tm ) {
#ifdef TONE_MAPPING
	return vec4( pow( clamp( Tm, 0.0, 1.0 ), vec3( 1.0 / 2.2 ) ), 1.0 );
#else
	return vec4( clamp( Tm, 0.0, 1.0 ), 1.0 );
#endif
}
uniform samplerCube envMap; uniform float uEnvI, uEnvLod; uniform int uHasEnv;
uniform int uPass;                    // 0 = additive, 1 = multiply (transmittance), 2 = opaque
varying vec3 vViewPos, vNrmV, vWPos, vWNrm;
float layerFacing( float blend, vec3 N, vec3 V ) { // Cycles Layer Weight "Facing"
	float f = abs( dot( N, V ) );
	blend = clamp( blend, 0.0, 0.99999 );
	if ( blend != 0.5 ) f = pow( f, blend < 0.5 ? 2.0 * blend : 0.5 / ( 1.0 - blend ) );
	return 1.0 - f;
}
float D_GGX( float NoH, float a ) { float a2 = a * a; float d = NoH * NoH * ( a2 - 1.0 ) + 1.0; return a2 * RECIP_PI / ( d * d ); }
float V_SmithJ( float NoV, float NoL, float a ) { float a2 = a * a; float gv = NoL * sqrt( NoV * NoV * ( 1.0 - a2 ) + a2 ); float gl = NoV * sqrt( NoL * NoL * ( 1.0 - a2 ) + a2 ); return 0.5 / max( gv + gl, 1e-5 ); }
// Blender's dielectric Fresnel (fresnel_dielectric_cos). Specular IOR Level k scales F0 by 2k by changing the IOR, so a
// rim-cut (k -> 0) also flattens the grazing rise; Schlick with a tiny F0 would still go to 1 at grazing
float fresDiel( float cosi, float eta ) {
	float c = abs( cosi ), g = eta * eta - 1.0 + c * c;
	if ( g <= 0.0 ) return 1.0;
	g = sqrt( g );
	float A = ( g - c ) / ( g + c ), B = ( c * ( g + c ) - 1.0 ) / ( c * ( g - c ) + 1.0 );
	return 0.5 * A * A * ( 1.0 + B * B );
}
float F_Sch1( float f0, float c ) { if ( f0 <= 1e-7 ) return 0.0; float s = sqrt( min( f0, 0.98 ) ); return fresDiel( c, ( 1.0 + s ) / ( 1.0 - s ) ); }
vec3 F_Schlick( vec3 f0, float c ) { float m = max( max( f0.r, f0.g ), f0.b ); return m <= 1e-7 ? vec3( 0.0 ) : f0 / m * F_Sch1( m, c ); }
vec3 perturb( vec3 N, vec3 p, vec2 uv, vec3 m ) { // cotangent frame from screen derivatives (no stored tangents: the mesh deforms)
	vec3 q0 = dFdx( p ), q1 = dFdy( p ); vec2 s0 = dFdx( uv ), s1 = dFdy( uv );
	vec3 q1p = cross( q1, N ), q0p = cross( N, q0 );
	vec3 T = q1p * s0.x + q0p * s1.x, B = q1p * s0.y + q0p * s1.y;
	float det = max( dot( T, T ), dot( B, B ) ); float sc = det == 0.0 ? 0.0 : inversesqrt( det );
	return normalize( T * ( m.x * sc ) + B * ( m.y * sc ) + N * m.z );
}
vec3 envL( vec3 dirV, float rough ) { // view-space dir -> world; r187 PMREM = a cube texture, roughness -> mip as three does
	if ( uHasEnv == 0 ) return vec3( 0.0 );
	vec3 w = inverseTransformDirection( dirV, viewMatrix );
	float r = clamp( rough, 0.0, 1.0 );
	return textureLod( envMap, w, uEnvLod * r * ( 2.0 - r ) ).rgb * uEnvI;
}
// diffuse light from the environment: the roughest PMREM level is the cosine-weighted mean radiance, i.e. irradiance / pi,
// so a Lambert surface reflects base * envD( N ) (three's getIBLIrradiance x BRDF_Lambert); no further 1 / pi
vec3 envD( vec3 nV ) { return envL( nV, 1.0 ); }
// accumulated over the lights
vec3 gDiff, gTrans, gSpec, gCoat; // irradiance-weighted terms
struct Mat { vec3 base; float trans, sss, rough, f0, coat, coatRough, coatF0; vec3 specTint; vec3 N, Nc; };
void lightOne( Mat m, vec3 L, vec3 E, vec3 V ) {
	float NoL = dot( m.N, L );
	float w = m.sss * 0.6;
	gDiff += E * max( ( NoL + w ) / ( 1.0 + w ), 0.0 ) * RECIP_PI;
	gTrans += E * max( - NoL, 0.0 ) * RECIP_PI;
	if ( NoL > 0.0 ) {
		vec3 H = normalize( L + V ); float NoV = max( dot( m.N, V ), 1e-4 ), NoH = max( dot( m.N, H ), 0.0 ), VoH = max( dot( V, H ), 0.0 );
		float a = max( m.rough * m.rough, 0.002 );
		gSpec += E * NoL * D_GGX( NoH, a ) * V_SmithJ( NoV, NoL, a ) * F_Schlick( m.f0 * m.specTint, VoH );
	}
	float NcL = dot( m.Nc, L );
	if ( NcL > 0.0 && m.coat > 0.0 ) {
		vec3 H = normalize( L + V ); float NoV = max( dot( m.Nc, V ), 1e-4 ), NoH = max( dot( m.Nc, H ), 0.0 ), VoH = max( dot( V, H ), 0.0 );
		float a = max( m.coatRough * m.coatRough, 0.002 );
		gCoat += E * NcL * D_GGX( NoH, a ) * V_SmithJ( NoV, NcL, a ) * F_Sch1( m.coatF0, VoH ) * m.coat;
	}
}
void lightAll( Mat m, vec3 V ) {
	gDiff = vec3( 0 ); gTrans = vec3( 0 ); gSpec = vec3( 0 ); gCoat = vec3( 0 );
	IncidentLight il;
#if NUM_DIR_LIGHTS > 0
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) { getDirectionalLightInfo( directionalLights[ i ], il ); lightOne( m, il.direction, il.color, V ); }
#endif
#if NUM_POINT_LIGHTS > 0
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) { getPointLightInfo( pointLights[ i ], vViewPos, il ); if ( il.visible ) lightOne( m, il.direction, il.color * uPointK, V ); }
#endif
#if NUM_SPOT_LIGHTS > 0
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) { getSpotLightInfo( spotLights[ i ], vViewPos, il ); if ( il.visible ) lightOne( m, il.direction, il.color, V ); }
#endif
	vec3 amb = ambientLightColor;
#if NUM_HEMI_LIGHTS > 0
	for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) amb += getHemisphereLightIrradiance( hemisphereLights[ i ], m.N );
#endif
	gDiff += amb * RECIP_PI + uFill; gTrans += amb * RECIP_PI * 0.5 + uFill * 0.5;
}
// the Sanctus "Iridescent" oil film on the black islands: a hue ramp (HSV, FAR: the whole wheel) indexed by
// noise of the reflection vector, saturation x0.8, mixed in by (Layer Weight facing, blend .15)^0.28
float h31( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
float vnoise( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( h31( i ), h31( i + vec3( 1, 0, 0 ) ), f.x ), mix( h31( i + vec3( 0, 1, 0 ) ), h31( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( h31( i + vec3( 0, 0, 1 ) ), h31( i + vec3( 1, 0, 1 ) ), f.x ), mix( h31( i + vec3( 0, 1, 1 ) ), h31( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
vec3 hsv2rgb( vec3 c ) { vec3 p = abs( fract( c.xxx + vec3( 0.0, 2.0 / 3.0, 1.0 / 3.0 ) ) * 6.0 - 3.0 ); return c.z * mix( vec3( 1.0 ), clamp( p - 1.0, 0.0, 1.0 ), c.y ); }
vec3 sanctusColor( vec3 reflW, float scale ) {
	float n = vnoise( reflW * scale * 2.0 ) * 0.65 + vnoise( reflW * scale * 4.1 + 7.3 ) * 0.35;
	float t = clamp( ( n - 0.25 ) / 0.5, 0.0, 1.0 );
	float h = fract( 0.6664 - t * ( 1.0 - 0.0019 ) ); // FAR: 0.6664 -> 0.6683 the long way round
	return hsv2rgb( vec3( h, 0.8, 1.0 ) );
}
`;

function shadeVert( extraDecl = '', extraBody = '' ) {
	return /* glsl */`
uniform highp sampler2D uPosT, uNrmT;
attribute float vid;
varying vec3 vViewPos, vNrmV, vWPos, vWNrm;
${extraDecl}
void main() {
	int id = int( vid + 0.5 );
	ivec2 c = ivec2( id & 4095, id >> 12 );
	vec3 p = texelFetch( uPosT, c, 0 ).xyz, n = texelFetch( uNrmT, c, 0 ).xyz;
	vec4 wp = modelMatrix * vec4( p, 1.0 );
	vWPos = wp.xyz;
	vWNrm = normalize( mat3( modelMatrix ) * n );
	vec4 mv = viewMatrix * wp;
	vViewPos = mv.xyz;
	vNrmV = normalize( mat3( viewMatrix ) * vWNrm );
	${extraBody}
	gl_Position = projectionMatrix * mv;
}`;
}

// the skin parts' fragment: bell (front / back), arms, tentacles
function skinFrag( part, defs ) {
	return /* glsl */`
#include <common>
#include <lights_pars_begin>
${SHADE_HEAD}
uniform sampler2D tA, tB, tC, tD, tE, tF, tG, tH, tI;
uniform vec4 sA, oA, sB, oB, sC, oC, sD, oD, sE, oE, sF, oF, sG, oG, sH, oH;
uniform highp sampler2DArray uPat; uniform vec2 uPatU; // skin: u0, u1 of the UVMap crop
uniform float uPatFPL; uniform int uPatL; // pattern frames per layer (full: skin 2, tentacles 4; lite: 4, 8), layers
uniform vec3 uGlowF, uGlowR, uIslBase, uIslTint;
uniform float uIslAmount, uRimCut, uRimPow, uRimBlend, uIslIri, uIriBlend, uIriScale, uIor, uCoatIor, uIslRough;
uniform float uGelRough, uCoatRoughC, uSide; // uSide 1 = bell subumbrella
varying vec2 vBakeUV, vUvP;
varying vec4 vTent; // tentacles: ringc.xy, strand, arcm
${defs}
vec4 T4( sampler2D t, vec4 s, vec4 o ) { return texture( t, vBakeUV ) * s + o; }
// layer L = flush / fringe / mask of frame F L (rgb) + the mask of frame F L + F / 2 (a); F = uPatFPL
vec3 patAt( vec2 uv ) {
	float lp = uFrame / uPatFPL; int l0 = int( floor( lp ) ) % uPatL; int l1 = ( l0 + 1 ) % uPatL; float w = lp - floor( lp );
	vec4 a = texture( uPat, vec3( uv, float( l0 ) ) ), b = texture( uPat, vec3( uv, float( l1 ) ) );
	float m = w < 0.5 ? mix( a.r, a.a, w * 2.0 ) : mix( a.a, b.r, w * 2.0 - 1.0 );
	return vec3( m, mix( a.g, b.g, w ), mix( a.b, b.b, w ) );
}
vec3 patSkin( vec2 uv ) { return patAt( uv ); }
vec3 patTent() { // the per-strand atlas: 24 strands x ( 8 sides + 2 pad ) columns, rows along the strand
	float th = fract( atan( vTent.y, vTent.x ) / 6.2831853 );
	return patAt( vec2( ( vTent.z * 10.0 + 1.0 + th * 8.0 ) / 240.0, clamp( vTent.w * 2500.0 / 3685.0, 0.0, 1.0 ) ) );
}
float softcap( float x, float cap ) { float knee = 0.6 * cap; return min( x, knee ) + tanh( max( x - knee, 0.0 ) / ( cap - knee ) ) * ( cap - knee ); }
void main() {
	vec3 V = normalize( - vViewPos );
	vec3 Ng = normalize( vNrmV ) * ( gl_FrontFacing ? 1.0 : - 1.0 );
	// ---- the animated pattern -> islands, flush, fringe (as JV3_Skin computes them)
#ifdef TENT
	vec3 pat = patTent();
	float fr0 = vTent.z > 11.5 && vTent.z < 12.5 ? pat.g : softcap( pat.g, 0.45 ); // strand 12 = the pinned hero strand, uncapped
	float fCap = vTent.z > 11.5 && vTent.z < 12.5 ? 1.0 : softcap( 1.0, 0.45 );
#else
	vec3 pat = patSkin( vec2( ( vUvP.x - uPatU.x ) / ( uPatU.y - uPatU.x ), vUvP.y ) );
	float fr0 = pat.g, fCap = 1.0;
#endif
	float islRaw = smoothstep( 0.15, 0.85, pat.r ) * uIslAmount; // the skin computes clear from the mask on both sides
	float isl = islRaw * ( 1.0 - uSide );                          // islands are drawn on the exumbrella only
	float clear = 1.0 - islRaw;
	float fl = clamp( fr0 * clear, 0.0, 1.0 ) / fCap, fg = pat.b * clear;
	// ---- channels (baked at pattern state 0 + the flush deltas), rim shaping live
	vec4 A = T4( tA, sA, oA ), B = T4( tB, sB, oB ), C = T4( tC, sC, oC ), D = T4( tD, sD, oD ), E = T4( tE, sE, oE ), F = T4( tF, sF, oF ), G = T4( tG, sG, oG );
	float rimk = 1.0 - uRimCut * pow( layerFacing( uRimBlend, Ng, V ), uRimPow );
	Mat gel;
	gel.base = max( A.rgb + fl * C.rgb, 0.0 );
	gel.trans = A.a; gel.sss = C.a;
	gel.rough = G_ROUGH; gel.coatRough = G_COATROUGH;
	float ior0 = pow( ( uIor - 1.0 ) / ( uIor + 1.0 ), 2.0 );
	gel.f0 = ior0 * 2.0 * D.a * rimk; gel.specTint = vec3( 1.0 );
	gel.coat = B.a * rimk * ( 1.0 - uSide ); gel.coatF0 = pow( ( uCoatIor - 1.0 ) / ( uCoatIor + 1.0 ), 2.0 );
	vec3 coatTint = clamp( B.rgb + fl * D.rgb, 0.0, 1.0 );
	gel.N = perturb( Ng, vViewPos, vBakeUV, E.rgb * 2.0 - 1.0 ); gel.Nc = gel.N;
	vec3 glow = ( fl * E.a * uGlowF + fg * F.a * uGlowR ) * uGlow;
	// coat absorbs what passes it (in and out ~ tint^2 at grazing, tint at normal incidence)
	vec3 coatAbs = mix( vec3( 1.0 ), coatTint, gel.coat > 0.0 ? B.a : 0.0 );
	lightAll( gel, V );
	float NoV = max( dot( gel.N, V ), 1e-3 );
	vec3 Fv = F_Schlick( vec3( gel.f0 ), NoV ); float Fc = F_Sch1( gel.coatF0, NoV ) * gel.coat;
	vec3 R = reflect( - V, gel.N );
	// Principled: transmission is specular (thin wall: straight through, = the multiply pass); only the subsurface part of
	// the diffuse lobe passes light from behind (translucency)
	vec3 under = ( 1.0 - gel.trans ) * gel.base * ( gDiff + gel.sss * 0.5 * gTrans + envD( gel.N ) + gel.sss * 0.5 * envD( - gel.N ) );
	vec3 add = under * coatAbs * ( 1.0 - Fv ) * ( 1.0 - Fc ) + gSpec * ( 1.0 - Fc ) + gCoat
		+ envL( R, gel.rough ) * Fv * ( 1.0 - Fc ) + envL( reflect( - V, gel.Nc ), gel.coatRough ) * Fc + glow;
	// thin wall: the background through the gel, tinted by the base colour over the path length through the skin
	vec3 Tm = gel.trans * pow( max( gel.base, 1e-4 ), vec3( 0.5 / max( NoV, 0.25 ) ) ) * coatAbs * coatAbs * ( 1.0 - Fv ) * ( 1.0 - Fc );
#ifdef ISLANDS
	if ( isl > 0.001 ) { // oily black islands: opaque dark dielectric, dusty-pink specular, the Sanctus film
		Mat bk = gel;
		bk.base = uIslBase; bk.trans = 0.0; bk.sss = 0.0; bk.rough = uIslRough; bk.coat = 0.0;
		bk.f0 = 0.04 * 2.0 * G_ISLSPEC * rimk; bk.specTint = uIslTint;
		bk.N = perturb( Ng, vViewPos, vBakeUV, F.rgb * 2.0 - 1.0 ); bk.Nc = bk.N;
		lightAll( bk, V );
		float bNoV = max( dot( bk.N, V ), 1e-3 );
		vec3 bR = reflect( - V, bk.N );
		vec3 blk = bk.base * ( gDiff + envD( bk.N ) ) + gSpec + envL( bR, bk.rough ) * F_Schlick( bk.f0 * bk.specTint, bNoV );
		float sf = pow( layerFacing( uIriBlend, bk.N, V ), 0.28 );
		vec3 irc = sanctusColor( inverseTransformDirection( bR, viewMatrix ), uIriScale );
		vec3 glossy = irc * ( envL( bR, bk.rough ) + gSpec / max( bk.f0, 1e-3 ) * 0.04 );
		vec3 san = mix( bk.base * ( gDiff + envD( bk.N ) ), glossy, sf );
		vec3 islC = mix( blk, san, uIslIri );
		add = mix( add, islC, isl );
		Tm *= 1.0 - isl;
	}
#endif
	float dbgCream = 0.0;
#ifdef ARMS
	{ // the cream milk: 0.75 (0.4 diffuse + 0.6 translucent) + 0.25 glossy, opaque
		vec4 Hc = texture( tH, vBakeUV ) * sH + oH;
		float cr = Hc.r; dbgCream = cr;
		Mat cm = gel; cm.base = vec3( 0.96, 0.93, 0.88 ); cm.trans = 0.0; cm.sss = 0.0; cm.rough = 0.12; cm.coat = 0.0;
		cm.f0 = 0.8; cm.specTint = vec3( 1.0 );
		cm.N = perturb( Ng, vViewPos, vBakeUV, texture( tI, vBakeUV ).rgb * 2.0 - 1.0 ); cm.Nc = cm.N;
		lightAll( cm, V );
		vec3 cR = reflect( - V, cm.N );
		vec3 cream = cm.base * 0.75 * ( 0.4 * ( gDiff + envD( cm.N ) ) + 0.6 * ( gTrans + envD( - cm.N ) ) )
			+ 0.25 * 0.8 * ( gSpec / 0.8 + envL( cR, 0.12 ) );
		add = mix( add, cream, cr ) + cm.base * Hc.g * uGlow;
		Tm *= 1.0 - cr;
	}
#endif
#ifdef TENT
	{ float sk = G.g; add *= sk; Tm = mix( vec3( 1.0 ), Tm, sk ); }
#endif
	add = ( add - glow ) * mix( vec3( 1.0 ), uInnerLight, uSide ) + glow; // the subumbrella is lit through the exumbrella
	add *= uExposure;
	if ( uDbg > 0 ) {
		if ( uPass == 1 ) { gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 ); return; }
		gl_FragColor = vec4( uDbg == 1 ? vec3( gel.trans ) : uDbg == 2 ? vec3( isl ) : uDbg == 3 ? vec3( fl ) : uDbg == 4 ? vec3( fg ) : uDbg == 5 ? vec3( dbgCream ) : gel.base, 1.0 );
		return;
	}
	if ( uPass == 1 ) { gl_FragColor = mulOut( Tm ); return; }
	gl_FragColor = vec4( hazed( add, Tm ), 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;
}

// the small inner parts: gonads, canals, rhopalia, manubrium (their own short node graphs, rebuilt)
function innerFrag( part ) {
	const body = {
		gonads: `float n = vnoise( vRest * 60.0 ) * 0.5 + vnoise( vRest * 120.0 ) * 0.25 + vnoise( vRest * 240.0 ) * 0.125;
			n = n / 0.875;
			m.base = mix( vec3( 0.8308, 0.4452, 0.5149 ), vec3( 1.0, 0.8879, 0.855 ), clamp( pow( vA, 0.7 ) + ( n - 0.5 ) * 0.5, 0.0, 1.0 ) );
			m.trans = 0.15 * ( 1.0 - 0.6 * clamp( ( vA - 0.75 ) / 0.25, 0.0, 1.0 ) ); m.sss = 0.8; m.rough = 0.35; m.coat = 0.3; m.coatRough = 0.08;`,
		canals: `m.base = vec3( 0.8632, 0.5457, 0.6172 ); m.trans = 0.4 + 0.35 * abs( vA ); m.sss = 0.5; m.rough = 0.3; m.coat = 0.3; m.coatRough = 0.08;`,
		rhopalia: `m.base = mix( vec3( 0.9047, 0.7913, 0.7605 ), vec3( 0.0423, 0.007, 0.0144 ), clamp( ( vA - 0.72 ) / 0.18, 0.0, 1.0 ) );
			m.trans = 0.15; m.sss = 0.0; m.rough = 0.3; m.coat = 0.6; m.coatRough = 0.08;`,
		manu: `vec4 a = texture( tA, vBakeUV ), b = texture( tB, vBakeUV );
			m.base = vec3( 0.96, 0.93, 0.88 ); m.trans = b.r * sB.x + oB.x; m.sss = a.a * sA.w + oA.w; m.rough = 0.22; m.coat = 0.5; m.coatRough = 0.05;
			glowE = m.base * ( b.g * sB.y + oB.y );
			Nm = a.rgb;`,
	}[ part ];
	return /* glsl */`
#include <common>
#include <lights_pars_begin>
${SHADE_HEAD}
uniform sampler2D tA, tB; uniform vec4 sA, oA, sB, oB;
varying float vA; varying vec3 vRest; varying vec2 vBakeUV;
void main() {
	vec3 V = normalize( - vViewPos );
	vec3 Ng = normalize( vNrmV ) * ( gl_FrontFacing ? 1.0 : - 1.0 );
	Mat m; m.specTint = vec3( 1.0 ); m.f0 = 0.0237; m.coatF0 = 0.04; vec3 glowE = vec3( 0.0 ); vec3 Nm = vec3( 0.5, 0.5, 1.0 );
	${body}
	m.N = ${part === 'manu' ? 'perturb( Ng, vViewPos, vBakeUV, Nm * 2.0 - 1.0 )' : 'Ng'}; m.Nc = m.N;
	lightAll( m, V );
	float NoV = max( dot( m.N, V ), 1e-3 );
	float Fc = F_Sch1( m.coatF0, NoV ) * m.coat;
	vec3 add = ( 1.0 - m.trans ) * m.base * ( gDiff + m.sss * 0.4 * gTrans + envD( m.N ) + m.sss * 0.4 * envD( - m.N ) ) * ( 1.0 - Fc )
		+ gSpec + gCoat + envL( reflect( - V, m.N ), m.rough ) * F_Sch1( m.f0, NoV ) + envL( reflect( - V, m.N ), m.coatRough ) * Fc + glowE * uGlow;
	vec3 Tm = m.trans * m.base * ( 1.0 - Fc );
	add = ( add - glowE * uGlow ) * uInnerLight + glowE * uGlow; // lit through the bell wall
	add *= uExposure;
	if ( uPass == 1 ) { gl_FragColor = mulOut( Tm ); return; }
	gl_FragColor = vec4( hazed( add, Tm ), 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;
}

// PS2: per-vertex lit in display space (ps2.js's Gouraud shared uniforms), the baked base colour / glow, fog
const PS2_FRAG = /* glsl */`
uniform sampler2D tA; uniform vec4 sA, oA; uniform vec3 uFogColor; uniform float uFogOn, uGlow, uKind;
varying vec2 vBakeUV; varying vec3 vLit; varying float vFog, vFres; varying float vA;
uniform int uPass;
void main() {
	vec3 base; float trans;
	if ( uKind < 0.5 ) { vec4 a = texture( tA, vBakeUV ) * sA + oA; base = pow( max( a.rgb, 0.0 ), vec3( 1.0 / 2.2 ) ); trans = a.a; }
	else { base = vec3( 0.95, 0.72, 0.76 ); trans = 0.15; }
	vec3 c = base * vLit * ( 1.0 - 0.6 * trans ) + vec3( 0.55, 0.75, 1.0 ) * vFres * trans * 0.6 * uGlow;
	c = mix( c, uFogColor, vFog * uFogOn );
	if ( uPass == 1 ) { gl_FragColor = vec4( vec3( mix( 1.0, 0.35, 1.0 - trans ) ), 1.0 ); return; }
	gl_FragColor = vec4( clamp( c, 0.0, 1.0 ), 1.0 );
}`;

// ------------------------------------------------------------------------------------------------ the module
export async function createJellyHiFi( renderer, { base = './assets/jelly_hifi/', tier = 'full', onProgress = () => {} } = {} ) {
	const t0 = performance.now();
	base = tier === 'lite' ? base + 'lite/' : base; // lite: build_lite.py (viewport arms, 96 frames, half-res colour)
	const [ G, X ] = await Promise.all( [ fetch( base + 'geom.json' ).then( ( r ) => r.json() ), fetch( base + 'tex.json' ).then( ( r ) => r.json() ) ] );
	const NFK = G.frames; // driver frames stored (full 192, lite 96 = every 2nd)
	const jobs = { geom: gunzip( base + G.geom_file ) };
	for ( const [ k, v ] of Object.entries( G.vats ) ) jobs[ 'vat_' + k ] = gunzip( base + v.file );
	for ( const [ k, v ] of Object.entries( X.textures ) ) jobs[ 'tex_' + k ] = gunzip( base + v.file );
	for ( const [ k, v ] of Object.entries( X.patterns ) ) jobs[ 'pat_' + k ] = gunzip( base + v.file );
	const bin = {};
	let done = 0;
	const keys = Object.keys( jobs );
	await Promise.all( keys.map( async ( k ) => { bin[ k ] = await jobs[ k ]; onProgress( ++ done / keys.length ); } ) );
	const tLoad = performance.now();
	const buf = ( name ) => { const b = G.buffers[ name ]; return new TYPED[ b.dtype ]( bin.geom.buffer, bin.geom.byteOffset + b.offset, b.bytes / TYPED[ b.dtype ].BYTES_PER_ELEMENT ); };
	const uint = ( name ) => { const a = buf( name ); return a instanceof Uint32Array ? a : Uint32Array.from( a ); }; // data textures want 32-bit
	const disposables = [];
	const keep = ( o ) => { disposables.push( o ); return o; };

	// ---- driver textures
	const vatTex = {};
	for ( const [ k, v ] of Object.entries( G.vats ) ) {
		const S = v.rows_per_frame * TW * 4;
		const data = v.codec === 'd2tree' ? decodeVatTree( bin[ 'vat_' + k ], NFK, S, v.texels, v.planes, buf( v.parent ), buf( v.order ) ) : decodeVat( bin[ 'vat_' + k ], NFK, S );
		const t = new THREE.DataTexture( data, TW, v.height, THREE.RGBAIntegerFormat, THREE.UnsignedShortType );
		t.internalFormat = 'RGBA16UI'; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
		vatTex[ k ] = keep( t );
		delete bin[ 'vat_' + k ];
	}
	const tDecode = performance.now();

	// ---- channel textures + pattern arrays
	const chanTex = {}, chanSO = {};
	for ( const [ k, v ] of Object.entries( X.textures ) ) {
		const t = new THREE.DataTexture( bin[ 'tex_' + k ], v.width, v.height, THREE.RGBAFormat, THREE.UnsignedByteType );
		t.colorSpace = v.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; // sRGB rgb + linear alpha (SRGB8_ALPHA8)
		t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
		t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4; t.needsUpdate = true;
		chanTex[ k ] = keep( t );
		const s = new THREE.Vector4( 1, 1, 1, 1 ), o = new THREE.Vector4( 0, 0, 0, 0 );
		v.channels.forEach( ( c, i ) => { if ( c.ch && ! c.srgb ) { s.setComponent( i, c.scale ); o.setComponent( i, c.offset ); } } );
		chanSO[ k ] = { s, o };
	}
	const patTex = {};
	for ( const [ k, v ] of Object.entries( X.patterns ) ) {
		const data = undelta8( bin[ 'pat_' + k ], v.width * v.height * 4 );
		const t = new THREE.DataArrayTexture( data, v.width, v.height, v.layers );
		t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
		t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; t.needsUpdate = true;
		patTex[ k ] = keep( t );
	}

	// ---- evaluation targets + passes
	const quad = new THREE.Mesh( keep( new THREE.BufferGeometry().setAttribute( 'position', new THREE.Float32BufferAttribute( [ - 1, - 1, 0, 3, - 1, 0, - 1, 3, 0 ], 3 ) ) ) );
	quad.frustumCulled = false;
	const qcam = new THREE.OrthographicCamera( - 1, 1, 1, - 1, 0, 1 );
	const frameU = { uF0: { value: 0 }, uF1: { value: 1 }, uW: { value: 0 } };
	const rt = ( n, count = 1 ) => keep( new THREE.WebGLRenderTarget( TW, Math.max( 1, Math.ceil( n / TW ) ), {
		count, type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
		depthBuffer: false, generateMipmaps: false } ) );
	const kernel = ( name, uniforms ) => keep( new THREE.RawShaderMaterial( {
		glslVersion: THREE.GLSL3, vertexShader: EVAL_VERT, fragmentShader: EVAL_HEAD + K[ name ],
		uniforms: { ...frameU, ...uniforms }, depthTest: false, depthWrite: false } ) );
	const passes = []; // [ material, target ]
	const ev = {}; // part -> { pos: texture, nrm: texture }
	const v3 = ( a ) => new THREE.Vector3( ...a );

	// bell: VAT (position + Blender's normal; lite: positions only, normals from the mesh)
	const fanPass = ( name, P, posTex, fan = P.fan, n = P.n ) => {
		const target = rt( n );
		passes.push( [ kernel( 'fan', { uN: { value: n }, uP: { value: posTex }, uFanHdr: { value: dataTex( uint( fan.hdr ), 1, 'R32UI' ) }, uCorners: { value: dataTex( uint( fan.corners ), 2, 'RG32UI' ) } } ), target ] );
		return target.texture;
	};
	{
		const P = G.parts.bell, V = G.vats.bell, target = rt( P.n, 2 );
		passes.push( [ kernel( 'vat', { uN: { value: P.n }, uVat: { value: vatTex.bell }, uRPF: { value: V.rows_per_frame }, uHasN: { value: P.fan ? 0 : 1 }, uLo: { value: v3( P.lo ) }, uStep: { value: v3( P.step ) } } ), target ] );
		ev.bell = { pos: target.textures[ 0 ], nrm: P.fan ? fanPass( 'bell', P, target.textures[ 0 ] ) : target.textures[ 1 ] };
	}
	const stencilPart = ( name, P ) => {
		const V = G.vats[ P.vat ], drv = rt( P.drivers, 2 );
		passes.push( [ kernel( 'vat', { uN: { value: P.drivers }, uVat: { value: vatTex[ P.vat ] }, uRPF: { value: V.rows_per_frame }, uHasN: { value: name === 'arms' && ! P.driver_fan ? 1 : 0 }, uLo: { value: v3( P.lo ) }, uStep: { value: v3( P.step ) } } ), drv ] );
		const drvN = P.driver_fan ? fanPass( name + '_drivers', P, drv.textures[ 0 ], P.driver_fan, P.drivers ) : drv.textures[ 1 ]; // lite: the cache normals from the cache mesh
		const target = rt( P.n );
		const exc = P.exc ? { tex: vatTex[ P.exc.vat ], rpf: G.vats[ P.exc.vat ].rows_per_frame, lo: v3( P.exc.lo ), st: v3( P.exc.step ) } : { tex: vatTex[ P.vat ], rpf: 1, lo: new THREE.Vector3(), st: new THREE.Vector3() };
		passes.push( [ kernel( 'stencil', { uN: { value: P.n }, uDP: { value: drv.textures[ 0 ] }, uDN: { value: drvN },
			uHdr: { value: dataTex( uint( P.stencil.hdr ), 1, 'R32UI' ) }, uTerms: { value: dataTex( uint( P.stencil.terms ), 2, 'RG32UI' ) },
			uExc: { value: exc.tex }, uExcRPF: { value: exc.rpf }, uExcLo: { value: exc.lo }, uExcStep: { value: exc.st } } ), target ] );
		ev[ name ] = { pos: target.texture, nrm: fanPass( name, P, target.texture ) };
	};
	stencilPart( 'arms', G.parts.arms );
	stencilPart( 'manu', G.parts.manu );
	{
		const P = G.parts.tent, V = G.vats.tent, target = rt( P.n );
		passes.push( [ kernel( 'tube', { uN: { value: P.n }, uVat: { value: vatTex.tent }, uRPF: { value: V.rows_per_frame }, uLo: { value: v3( P.lo ) }, uStep: { value: v3( P.step ) }, uOctMax: { value: P.oct_max ?? 65535 },
			uRad: { value: dataTex( buf( P.radius ), 1, 'R32F' ) } } ), target ] );
		ev.tent = { pos: target.texture, nrm: fanPass( 'tent', P, target.texture ) };
	}
	for ( const name of [ 'gonads', 'canals' ] ) {
		const P = G.parts[ name ], target = rt( P.n );
		passes.push( [ kernel( 'bind', { uN: { value: P.n }, uBP: { value: ev.bell.pos }, uBN: { value: ev.bell.nrm }, uBind: { value: dataTex( uint( P.bind ), 4, 'RGBA32UI' ) } } ), target ] );
		ev[ name ] = { pos: target.texture, nrm: fanPass( name, P, target.texture ) };
	}
	{
		const P = G.parts.rhopalia, target = rt( P.n );
		passes.push( [ kernel( 'frame', { uN: { value: P.n }, uBP: { value: ev.bell.pos }, uFrame: { value: dataTex( uint( P.frame ), 4, 'RGBA32UI' ) } } ), target ] );
		ev.rhopalia = { pos: target.texture, nrm: fanPass( 'rhopalia', P, target.texture ) };
	}

	// ---- draw meshes
	const group = new THREE.Group();
	group.name = 'jelly_hifi';
	const inner = new THREE.Group(); // Blender Z-up -> three Y-up
	inner.rotation.x = - Math.PI / 2;
	group.add( inner );
	const shared = {
		uFrame: { value: 0 }, uExposure: { value: 1 }, uGlow: { value: 1 }, envMap: { value: null }, uEnvI: { value: 1 }, uEnvLod: { value: 0 }, uHasEnv: { value: 0 },
		uPointK: { value: 1 }, uHaze: { value: null }, uHazeOn: { value: 0 }, uHazeRes: { value: new THREE.Vector2( 1, 1 ) }, uDbg: { value: 0 },
		// the bell wall's mean transmittance from its bakes (0.73 / 0.82 / 0.74) x ( 1 - the ~16 % of incoming light its
		// oily islands block): what lights the subumbrella and the inner parts from outside
		uInnerLight: { value: new THREE.Vector3( 0.73, 0.82, 0.74 ).multiplyScalar( 0.84 ) }, uFill: { value: new THREE.Vector3() },
	};
	const geomOf = ( d ) => {
		const g = new THREE.BufferGeometry();
		g.setIndex( new THREE.BufferAttribute( buf( d.index ), 1 ) );
		g.setAttribute( 'vid', new THREE.BufferAttribute( buf( d.vid ), 1 ) );
		g.setAttribute( 'position', new THREE.BufferAttribute( new Float32Array( d.verts * 3 ), 3 ) ); // unused (three needs one)
		for ( const [ k, b ] of Object.entries( d.attrs ) ) { const a = buf( b ); g.setAttribute( k, new THREE.BufferAttribute( a, a.length / d.verts ) ); }
		g.boundingSphere = new THREE.Sphere( new THREE.Vector3( 0, 0, - 0.6 ), 1.2 );
		return keep( g );
	};
	const texU = ( part, names ) => {
		const u = {};
		for ( const n of names ) {
			const k = `${part}_${n}`;
			u[ 't' + n ] = { value: chanTex[ k ] ?? null };
			u[ 's' + n ] = { value: chanSO[ k ]?.s ?? new THREE.Vector4( 1, 1, 1, 1 ) };
			u[ 'o' + n ] = { value: chanSO[ k ]?.o ?? new THREE.Vector4() };
		}
		return u;
	};
	const chanIndex = ( part, tex, ch ) => X.textures[ `${part}_${tex}` ].channels.findIndex( ( c ) => c.ch === ch );
	const gSwz = ( part, ch, fallback ) => { const i = chanIndex( part, 'G', ch ); return i < 0 ? fallback : `G.${'xyzw'[ i ]}`; };
	const lightsU = THREE.UniformsLib.lights;
	const cubeDefs = { defs: {} };
	const materials = []; // { mesh, modern: [ add, mul ], ps2: [...] }
	const meshes = {};

	function skinMaterials( part, defs, extraU, vertExtra ) {
		const C = X.consts[ part ];
		const front = Array.isArray( C.glowF[ 0 ] );
		const mk = ( pass, side ) => {
			const u = THREE.UniformsUtils.merge( [ lightsU ] );
			Object.assign( u, shared, texU( part, [ 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I' ] ), {
				uPosT: { value: ev[ part ].pos }, uNrmT: { value: ev[ part ].nrm }, uPass: { value: pass },
				uPat: { value: part === 'tent' ? patTex.tent : patTex.skin },
				uPatFPL: { value: X.patterns[ part === 'tent' ? 'tent' : 'skin' ].frames_per_layer }, uPatL: { value: X.patterns[ part === 'tent' ? 'tent' : 'skin' ].layers },
				uPatU: { value: new THREE.Vector2( X.patterns.skin.u0, X.patterns.skin.u1 ) },
				uGlowF: { value: v3( front ? C.glowF[ side ] : C.glowF ) }, uGlowR: { value: v3( front ? C.glowR[ side ] : C.glowR ) },
				uIslBase: { value: v3( [ 0.009721, 0.006049, 0.007499 ] ) }, uIslTint: { value: v3( [ 0.29614, 0.15293, 0.21586 ] ) },
				uIslAmount: { value: C.isl_amount }, uRimCut: { value: part === 'tent' ? 0.6 : 0.95 }, uRimPow: { value: 1 }, uRimBlend: { value: 0.3 },
				uIslIri: { value: part === 'tent' ? 0 : 0.7 }, uIriBlend: { value: 0.15 }, uIriScale: { value: 2.0 }, uIor: { value: 1.34 }, uCoatIor: { value: 1.38 },
				uIslRough: { value: 0.16 }, uGelRough: { value: 0.08 }, uCoatRoughC: { value: part === 'tent' ? 0.03 : 0.04 }, uSide: { value: side }, ...extraU } );
			const m = new THREE.ShaderMaterial( {
				lights: true, uniforms: u, defines: { ...defs, ...cubeDefs.defs },
				vertexShader: shadeVert( vertExtra.decl, vertExtra.body ),
				fragmentShader: skinFrag( part, `#define G_ROUGH ${gSwz( part, 'rough', 'uGelRough' )}\n#define G_COATROUGH ${gSwz( part, 'coatRough', 'uCoatRoughC' )}\n#define G_ISLSPEC ${gSwz( part, 'islSpec', '0.6' )}` ),
				transparent: true, depthWrite: false,
			} );
			if ( pass === 1 ) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.ZeroFactor; m.blendDst = THREE.SrcColorFactor; } // toneMapped: tells mulOut the target
			else m.blending = THREE.AdditiveBlending;
			return keep( m );
		};
		return mk;
	}
	const VX = {
		skin: { decl: 'attribute vec2 bakeUV, uvP; varying vec2 vBakeUV, vUvP; varying vec4 vTent;', body: 'vBakeUV = bakeUV; vUvP = uvP; vTent = vec4( 0.0 );' },
		tent: { decl: 'attribute vec2 bakeUV, ringc; attribute float strand, arcm; varying vec2 vBakeUV, vUvP; varying vec4 vTent;', body: 'vBakeUV = bakeUV; vUvP = vec2( 0.0 ); vTent = vec4( ringc, strand, arcm );' },
	};
	// order (three draws transparent objects by renderOrder): inner parts, tentacles, the bell's far layers, the arms,
	// the bell's near layers. Each blended layer = multiply pass, then additive pass.
	const RO = { inner: 10, tent: 20, bellFarExu: 30, bellFarSub: 32, armsDepth: 40, arms: 41, bellNearSub: 50, bellNearExu: 52 };
	const addMesh = ( name, geom, mat, ro, side ) => {
		const m = new THREE.Mesh( geom, mat );
		m.frustumCulled = false; m.renderOrder = ro; m.userData.noPs2 = true; m.name = name;
		mat.side = side;
		inner.add( m );
		meshes[ name ] = m;
		return m;
	};
	const layered = ( name, geom, mk, side, ro, matSide ) => { // multiply then add
		const mul = mk( 1, side ), add = mk( 0, side );
		addMesh( name + '_mul', geom, mul, ro, matSide );
		addMesh( name + '_add', geom, add, ro + 0.5, matSide );
		materials.push( { name, mul, add } );
	};
	function build() {
		for ( const m of [ ...inner.children ] ) inner.remove( m );
		materials.length = 0;
		// inner parts
		for ( const name of [ 'gonads', 'canals', 'rhopalia', 'manu' ] ) {
			const P = G.parts[ name ], d = P.draw ?? P.draw;
			const geom = geomOf( d );
			const vd = name === 'gonads' ? { decl: 'attribute float gh; attribute vec3 rest; varying float vA; varying vec3 vRest; varying vec2 vBakeUV;', body: 'vA = gh; vRest = rest; vBakeUV = vec2( 0.0 );' }
				: name === 'canals' ? { decl: 'attribute float cx; varying float vA; varying vec3 vRest; varying vec2 vBakeUV;', body: 'vA = cx; vRest = vec3( 0.0 ); vBakeUV = vec2( 0.0 );' }
					: name === 'rhopalia' ? { decl: 'attribute float rz; varying float vA; varying vec3 vRest; varying vec2 vBakeUV;', body: 'vA = rz; vRest = vec3( 0.0 ); vBakeUV = vec2( 0.0 );' }
						: { decl: 'attribute vec2 bakeUV; varying float vA; varying vec3 vRest; varying vec2 vBakeUV;', body: 'vA = 0.0; vRest = vec3( 0.0 ); vBakeUV = bakeUV;' };
			const mk = ( pass ) => {
				const u = THREE.UniformsUtils.merge( [ lightsU ] );
				Object.assign( u, shared, texU( name, [ 'A', 'B' ] ), { uPosT: { value: ev[ name ].pos }, uNrmT: { value: ev[ name ].nrm }, uPass: { value: pass } } );
				const m = new THREE.ShaderMaterial( { lights: true, uniforms: u, defines: { ...cubeDefs.defs },
					vertexShader: shadeVert( vd.decl, vd.body ), fragmentShader: innerFrag( name ), transparent: true, depthWrite: pass === 1 } );
				if ( pass === 1 ) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.ZeroFactor; m.blendDst = THREE.SrcColorFactor; }
				else { m.blending = THREE.AdditiveBlending; m.depthFunc = THREE.LessEqualDepth; }
				return keep( m );
			};
			const mul = mk( 1 ), add = mk( 0 );
			addMesh( name + '_mul', geom, mul, RO.inner, THREE.FrontSide );
			addMesh( name + '_add', geom, add, RO.inner + 0.5, THREE.FrontSide );
			materials.push( { name, mul, add } );
		}
		// tentacles (closed tubes: front faces only = one layer)
		{
			const geom = geomOf( G.parts.tent.draw );
			layered( 'tent', geom, skinMaterials( 'tent', { TENT: '' }, {}, VX.tent ), 0, RO.tent, THREE.FrontSide );
			for ( const n of [ 'tent_mul', 'tent_add' ] ) meshes[ n ].material.depthWrite = n === 'tent_mul';
		}
		// bell: exumbrella (front material) and subumbrella (back material), far layers then near layers
		const gF = geomOf( G.parts.bell.bell_front ), gB = geomOf( G.parts.bell.bell_back );
		const mkB = skinMaterials( 'bell', { ISLANDS: '' }, {}, VX.skin );
		layered( 'bellFarExu', gF, mkB, 0, RO.bellFarExu, THREE.BackSide );
		layered( 'bellFarSub', gB, mkB, 1, RO.bellFarSub, THREE.FrontSide );
		// arms: depth prepass, then the nearest layer blended (folds behind the nearest sheet are not shown)
		{
			const geom = geomOf( G.parts.arms.draw );
			const dm = keep( new THREE.ShaderMaterial( { uniforms: { uPosT: { value: ev.arms.pos }, uNrmT: { value: ev.arms.nrm } },
				vertexShader: shadeVert(), fragmentShader: 'void main() { gl_FragColor = vec4( 0.0 ); }', colorWrite: false, transparent: true, depthWrite: true, side: THREE.DoubleSide } ) );
			addMesh( 'arms_depth', geom, dm, RO.armsDepth, THREE.DoubleSide );
			layered( 'arms', geom, skinMaterials( 'arms', { ISLANDS: '', ARMS: '' }, {}, VX.skin ), 0, RO.arms, THREE.DoubleSide );
			for ( const n of [ 'arms_mul', 'arms_add' ] ) meshes[ n ].material.depthFunc = THREE.LessEqualDepth;
		}
		layered( 'bellNearSub', gB, mkB, 1, RO.bellNearSub, THREE.BackSide );
		layered( 'bellNearExu', gF, mkB, 0, RO.bellNearExu, THREE.FrontSide );
	}

	// PS2 twins (one simple material per drawn mesh)
	let ps2Api = null, mode = 'modern';
	const ps2Mats = new Map();
	function ps2Material( mesh ) {
		const part = mesh.name.startsWith( 'bell' ) ? 'bell' : mesh.name.split( '_' )[ 0 ];
		const pass = mesh.name.endsWith( '_mul' ) ? 1 : 0;
		const G2 = ps2Api.G;
		const tA = chanTex[ `${part}_A` ] ?? null;
		const m = new THREE.ShaderMaterial( {
			uniforms: { uPosT: { value: ev[ part ].pos }, uNrmT: { value: ev[ part ].nrm }, tA: { value: tA }, sA: { value: chanSO[ `${part}_A` ]?.s ?? new THREE.Vector4( 1, 1, 1, 1 ) }, oA: { value: chanSO[ `${part}_A` ]?.o ?? new THREE.Vector4() },
				uKind: { value: tA && part !== 'manu' ? 0 : 1 }, uPass: { value: pass }, uGlow: shared.uGlow,
				uKeyDir: G2.uKeyDir, uKeyColor: G2.uKeyColor, uSkyColor: G2.uSkyColor, uGroundColor: G2.uGroundColor, uFillDir: G2.uFillDir, uFillColor: G2.uFillColor,
				uFogNear: G2.uFogNear, uFogFar: G2.uFogFar, uFogColor: G2.uFogColor, uFogOn: G2.uFogOn, uFillK: shared.uPointK },
			vertexShader: shadeVert( `attribute vec2 bakeUV; varying vec2 vBakeUV; varying vec3 vLit; varying float vFog, vFres, vA;
				uniform vec3 uKeyDir, uKeyColor, uSkyColor, uGroundColor, uFillDir, uFillColor; uniform float uFogNear, uFogFar, uFillK;`,
			`vBakeUV = bakeUV; vA = 0.0;
				float k = max( dot( vWNrm, uKeyDir ), 0.0 ), f = max( dot( vWNrm, uFillDir ), 0.0 );
				vLit = uKeyColor * k + mix( uGroundColor, uSkyColor, vWNrm.y * 0.5 + 0.5 ) + uFillColor * f * uFillK; // fill: the scene's jelly glow
				vec3 vd = normalize( cameraPosition - vWPos );
				vFres = pow( 1.0 - abs( dot( vWNrm, vd ) ), 2.0 );
				vFog = clamp( ( length( vViewPos ) - uFogNear ) / ( uFogFar - uFogNear ), 0.0, 1.0 );` ),
			fragmentShader: PS2_FRAG, transparent: true, depthWrite: mesh.material.depthWrite, side: mesh.material.side, toneMapped: false,
		} );
		m.blending = mesh.material.blending; m.blendSrc = mesh.material.blendSrc; m.blendDst = mesh.material.blendDst;
		m.depthFunc = mesh.material.depthFunc; m.colorWrite = mesh.material.colorWrite;
		if ( ! mesh.geometry.getAttribute( 'bakeUV' ) ) mesh.geometry.setAttribute( 'bakeUV', new THREE.BufferAttribute( new Float32Array( mesh.geometry.getAttribute( 'vid' ).count * 2 ), 2 ) );
		return keep( m );
	}

	build();
	const fp0 = performance.now();
	const api = {
		group, inner, meshes, passes, shared, ev, tier,
		frame: 0, loopSeconds: NF / FPS,
		timings: { fetchMs: tLoad - t0, decodeMs: tDecode - tLoad, buildMs: fp0 - tDecode },
		// GPU evaluation for a time in seconds (or setFrame for 0..192)
		update( t ) { api.setFrame( ( ( t * FPS ) % NF + NF ) % NF ); },
		setFrame( fp ) {
			fp = ( ( fp % NF ) + NF ) % NF;
			api.frame = fp;
			const fk = fp * NFK / NF, f0 = Math.floor( fk ); // the stored driver frames (lite: every 2nd), blended linearly
			frameU.uF0.value = f0; frameU.uF1.value = ( f0 + 1 ) % NFK; frameU.uW.value = fk - f0;
			shared.uFrame.value = fp;
			const prev = renderer.getRenderTarget(), xr = renderer.xr.enabled, at = renderer.autoClear;
			renderer.xr.enabled = false; renderer.autoClear = false;
			for ( const [ mat, target ] of passes ) {
				quad.material = mat;
				renderer.setRenderTarget( target );
				renderer.render( quad, qcam );
			}
			renderer.setRenderTarget( prev ); renderer.xr.enabled = xr; renderer.autoClear = at;
		},
		// silhouette: every part flat white, opaque (the compare's IoU)
		setMask( on = true ) {
			for ( const [ n, mesh ] of Object.entries( meshes ) ) {
				mesh.userData.modernMat ??= mesh.material;
				mesh.userData.maskVis ??= mesh.visible; // parts hidden before (lab ?hide=) stay hidden
				if ( ! on ) { mesh.material = mesh.userData.modernMat; mesh.visible = mesh.userData.maskVis; continue; }
				const part = n.startsWith( 'bell' ) ? 'bell' : n.split( '_' )[ 0 ];
				mesh.visible = mesh.userData.maskVis && n.endsWith( '_add' );
				mesh.userData.maskMat ??= keep( new THREE.ShaderMaterial( { uniforms: { uPosT: { value: ev[ part ].pos }, uNrmT: { value: ev[ part ].nrm } },
					vertexShader: shadeVert(), fragmentShader: 'void main() { gl_FragColor = vec4( 1.0 ); }', side: THREE.DoubleSide, toneMapped: false } ) );
				mesh.material = mesh.userData.maskMat;
			}
		},
		setEnv( tex, intensity = 1 ) { // a PMREM texture (pmrem.fromEquirectangular / fromCubemap)
			shared.envMap.value = tex; shared.uEnvI.value = intensity; shared.uHasEnv.value = tex ? 1 : 0;
			shared.uEnvLod.value = tex?.mipmaps?.length ? tex.mipmaps.length - 1 : 0;
		},
		set exposure( v ) { shared.uExposure.value = v; }, get exposure() { return shared.uExposure.value; },
		// gain on the scene's point lights in the jelly's shading (0 = the jelly ignores them)
		set pointLights( v ) { shared.uPointK.value = v; }, get pointLights() { return shared.uPointK.value; },
		// lab: the set's haze in front of the jelly, a screen-sized texture (rgb = in-scatter, a = 1 - transmittance), or null
		setHaze( tex, width = 1, height = 1 ) { shared.uHaze.value = tex; shared.uHazeOn.value = tex ? 1 : 0; shared.uHazeRes.value.set( width, height ); },
		set glow( v ) { shared.uGlow.value = v; }, get glow() { return shared.uGlow.value; },
		set debug( v ) { shared.uDbg.value = v; }, // lab diagnostics: the skin channel shown (0 = off), see uDbg
		// light reaching the bell's inside through its wall (rgb, 1 = none lost), see uInnerLight
		setInnerLight( r, g = r, b = r ) { shared.uInnerLight.value.set( r, g, b ); },
		// a soft all-round fill light (linear radiance rgb), e.g. the space scene's; 0 = none
		setFill( r, g = r, b = r ) { shared.uFill.value.set( r, g, b ); },
		setMode( m, ps2 = null ) {
			if ( ps2 ) ps2Api = ps2;
			mode = m === 'ps2' && ps2Api ? 'ps2' : 'modern';
			for ( const mesh of Object.values( meshes ) ) {
				mesh.userData.modernMat ??= mesh.material;
				if ( mode === 'ps2' && ! ps2Mats.has( mesh ) ) ps2Mats.set( mesh, ps2Material( mesh ) );
				mesh.material = mode === 'ps2' ? ps2Mats.get( mesh ) : mesh.userData.modernMat;
			}
		},
		get mode() { return mode; },
		// GPU memory of the jelly's own resources (bytes, estimated from their formats)
		memory() {
			let vat = 0, data = 0, tex = 0, rtB = 0, geo = 0;
			for ( const v of Object.values( G.vats ) ) vat += v.gpu_bytes;
			for ( const v of Object.values( X.textures ) ) tex += v.width * v.height * 4 * 4 / 3;
			for ( const v of Object.values( X.patterns ) ) tex += v.width * v.height * 4 * v.layers;
			for ( const o of disposables ) {
				if ( o.isWebGLRenderTarget ) rtB += o.width * o.height * 16 * o.textures.length;
				else if ( o.isDataTexture && o.internalFormat && /32|16UI/.test( o.internalFormat ) && ! Object.values( vatTex ).includes( o ) ) data += o.image.data.byteLength;
				else if ( o.isBufferGeometry ) for ( const a of Object.values( o.attributes ) ) geo += a.array.byteLength;
			}
			for ( const o of disposables ) if ( o.isBufferGeometry && o.index ) geo += o.index.array.byteLength;
			return { vat, stencil_fan_bind: data, textures: Math.round( tex ), targets: rtB, geometry: geo, total: Math.round( vat + data + tex + rtB + geo ) };
		},
		counts() {
			let tris = 0, verts = 0;
			for ( const p of Object.values( G.parts ) ) verts += p.n;
			for ( const [ n, m ] of Object.entries( meshes ) ) if ( n.endsWith( '_add' ) ) tris += m.geometry.index.count / 3;
			return { renderVerts: verts, trisPerLayer: tris, draws: Object.keys( meshes ).length, evalPasses: passes.length };
		},
		dispose() {
			for ( const o of disposables ) o.dispose?.();
			for ( const m of ps2Mats.values() ) m.dispose();
			group.removeFromParent();
		},
	};
	api.setFrame( 0 );
	return api;
}
