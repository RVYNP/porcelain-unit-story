// Sky presets for the space scene (see SKIES.md). Each preset swaps, together: the sky drawn behind everything, the
// environment the characters reflect, the key light (direction + colour), the ambient, an optional fill and the PS2 fog
// colour. Every preset is one GLSL function `vec3 skyColor( vec3 d )` (d = unit direction, linear HDR out), so the same
// function draws the dome per pixel (crisp stars), bakes the 2048×1024 equirect (environment + PS2 sphere map) and
// works in both render modes (uDisplay: Modern tone-maps it, PS2 gets a display-space copy, like space.js's own dome).
//
//   import { SKIES, SKY_IDS, buildSky } from './skies.js';
//   const sky = await buildSky( renderer, 'ringed-planet' );
//   space.dome.material = sky.material;            // the sky (keeps space.capture() / PS2 uDisplay working)
//   scene.environment = sky.environment;           // PMREM of the sky (until the next cube capture)
//   sky.dispose();                                 // when swapping again
//
// Procedural presets are deterministic (fixed seeds, no time input). Image presets load from ./assets/sky/ (sources and
// licences in assets/sky/SOURCES.json; a preset with `credit` must show it on screen).
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const v3 = ( x, y, z ) => new THREE.Vector3( x, y, z ).normalize();
const SUN_DIR = v3( 0.62, 0.38, 0.69 ); // space.js's distant star (front right, above: behind the default cameras)

// ------------------------------------------------------------------------------------------------ shared GLSL
// hash / value noise / fbm / star cells are the ones space.js uses, plus a seed offset and per-preset star tints
const COMMON = /* glsl */`
uniform vec3 uSun, uStarWarm, uStarCool;
uniform float uSeed, uLod, uEnv; // uEnv: 1 while baking the equirect or drawn into a cube capture (reflections), 0 on screen
float h13( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
vec3 h33( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.xxy + p.yxx ) * p.zyx ); }
float vnoise( vec3 p ) {
	vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( h13( i ), h13( i + vec3( 1, 0, 0 ) ), f.x ), mix( h13( i + vec3( 0, 1, 0 ) ), h13( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( h13( i + vec3( 0, 0, 1 ) ), h13( i + vec3( 1, 0, 1 ) ), f.x ), mix( h13( i + vec3( 0, 1, 1 ) ), h13( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
float fbm( vec3 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 6; i ++ ) { s += a * vnoise( p ); p = p * 2.03 + vec3( 1.7, 9.2, 3.1 ); a *= 0.5; } return s; }
float fbm4( vec3 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 4; i ++ ) { s += a * vnoise( p ); p = p * 2.03 + vec3( 1.7, 9.2, 3.1 ); a *= 0.5; } return s; }
vec3 starLayer( vec3 d, float scale, float density, float size, float gain ) {
	vec3 p = d * scale, c = floor( p ), f = fract( p ) - 0.5;
	c += uSeed;
	if ( h13( c + 17.0 ) > density ) return vec3( 0.0 );
	vec3 o = ( h33( c ) - 0.5 ) * 0.6;
	float b = smoothstep( size, 0.0, length( f - o ) ) * ( 0.35 + 3.0 * pow( h13( c + 3.0 ), 8.0 ) );
	return mix( uStarWarm, uStarCool, h13( c + 9.0 ) ) * b * gain;
}
vec3 sunGlare( vec3 d, vec3 col ) { // the key star's disc + glow (where the key light comes from)
	float s = max( dot( d, uSun ), 0.0 );
	return col * ( smoothstep( 0.99985, 0.99993, s ) * 40.0 + pow( s, 900.0 ) * 2.0 + pow( s, 40.0 ) * 0.05 );
}
float sphT( vec3 ro, vec3 rd, vec3 c, float r ) { // nearest ray-sphere hit distance, or -1
	vec3 oc = ro - c; float b = dot( oc, rd ), h = b * b - dot( oc, oc ) + r * r;
	return h < 0.0 ? - 1.0 : - b - sqrt( h );
}
vec2 equirectUv( vec3 d ) { return vec2( atan( d.z, d.x ) * 0.15915494 + 0.5, asin( clamp( d.y, - 1.0, 1.0 ) ) * 0.31830989 + 0.5 ); }
`;

const DOME_VERT = 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }';
const DOME_FRAG = /* glsl */`
uniform float uDisplay; varying vec3 vDir;
void main() {
	vec3 c = skyColor( normalize( vDir ) );
	gl_FragColor = vec4( c, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#ifdef EXACT_SKY
	if ( uDisplay > 0.5 ) gl_FragColor = vec4( pow( c, vec3( 1.0 / 2.2 ) ), 1.0 ); // flat colour: the picked value, untouched
	#else
	if ( uDisplay > 0.5 ) gl_FragColor = vec4( pow( 1.0 - exp( - c * 1.6 ), vec3( 1.0 / 2.2 ) ), 1.0 ); // PS2: display space
	#endif
}`;
// same direction convention as space.js's equirect bake and three's equirectUv
const EQ_FRAG = /* glsl */`
varying vec2 vUv;
void main() {
	float phi = ( vUv.x - 0.5 ) * 6.2831853, lat = ( vUv.y - 0.5 ) * 3.1415927;
	gl_FragColor = vec4( skyColor( vec3( cos( phi ) * cos( lat ), sin( lat ), sin( phi ) * cos( lat ) ) ), 1.0 );
}`;
const QUAD_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

// ------------------------------------------------------------------------------------------------ preset GLSL
const NEBULA = /* glsl */`
uniform vec3 uNebA, uNebB, uNebC, uBand, uOff, uSunCol;
uniform float uNebGain, uDust;
vec3 skyColor( vec3 d ) {
	float band = exp( - pow( dot( d, uBand ) * 2.4, 2.0 ) );
	float n = fbm( d * 2.2 + uOff );
	float m = fbm( d * 4.6 + n * 1.6 );
	vec3 neb = uNebA * smoothstep( 0.38, 0.85, m ) + uNebB * smoothstep( 0.45, 0.9, n ) * 1.2
		+ uNebC * pow( smoothstep( 0.5, 0.95, m * n * 1.7 ), 2.0 ) * 1.4;
	neb *= ( 0.12 + 1.0 * band ) * uNebGain;
	float dust = smoothstep( 0.55, 0.75, fbm( d * 7.0 + 2.0 + uOff.zxy ) ) * band;
	neb *= 1.0 - uDust * dust;
	vec3 stars = starLayer( d, 140.0, 0.10, 0.22, 1.6 ) + starLayer( d, 330.0, 0.16, 0.25, 0.7 ) * ( 0.4 + band )
		+ starLayer( d, 700.0, 0.22, 0.3, 0.35 ) * ( 0.2 + 1.5 * band );
	return neb + stars * ( 1.0 - 0.6 * dust ) + sunGlare( d, uSunCol );
}`;

const GALAXY = /* glsl */`
uniform vec3 uGalN, uGalC, uSunCol;
vec3 skyColor( vec3 d ) {
	float b = dot( d, uGalN ); // sin(galactic latitude)
	vec3 e2 = cross( uGalN, uGalC );
	float l = atan( dot( d, e2 ), dot( d, uGalC ) ); // galactic longitude, 0 at the bulge
	float n = fbm( d * 3.0 + 5.3 ), m = fbm( d * 9.0 + n * 1.4 );
	float thick = 0.035 + 0.05 * exp( - l * l / 0.4 );
	float disk = exp( - pow( b / thick, 2.0 ) ) * ( 0.25 + 0.75 * exp( - l * l / 1.6 ) );
	float bulge = exp( - ( l * l / 0.09 + b * b / 0.02 ) );
	float glow = disk * ( 0.45 + 1.1 * m ) + bulge * 2.4;
	// the dark rift: a fragmented dust lane just off the plane, plus mottled dust in the disc
	float lane = exp( - pow( ( b - 0.006 + 0.012 * sin( l * 3.0 + 1.0 ) ) / ( 0.018 + 0.022 * n ), 2.0 ) )
		* smoothstep( 0.3, 0.62, fbm( d * 14.0 + 3.0 ) * 0.7 + n * 0.5 );
	float dust = clamp( lane * 1.25 * ( 0.4 + 0.6 * exp( - l * l / 2.0 ) ) + disk * smoothstep( 0.55, 0.8, fbm( d * 22.0 + 7.0 ) ) * 0.55, 0.0, 0.94 );
	vec3 c = mix( vec3( 0.55, 0.66, 1.0 ), vec3( 1.0, 0.8, 0.55 ), clamp( bulge * 1.6 + exp( - l * l / 0.7 ) * 0.35, 0.0, 1.0 ) ) * glow * 0.075;
	c *= 1.0 - dust;
	c += vec3( 0.95, 0.22, 0.32 ) * pow( smoothstep( 0.6, 0.85, fbm( d * 18.0 + 11.0 ) ), 3.0 ) * disk * 0.35 * ( 1.0 - dust ); // HII knots
	vec3 st = starLayer( d, 140.0, 0.09, 0.22, 1.5 ) + starLayer( d, 330.0, 0.12 + 0.3 * disk, 0.25, 0.7 ) * ( 0.25 + 1.4 * disk )
		+ starLayer( d, 700.0, 0.15 + 0.55 * disk, 0.3, 0.4 ) * ( 0.08 + 2.2 * disk );
	return c + st * ( 1.0 - 0.75 * dust ) + sunGlare( d, uSunCol );
}`;

const DEEP = /* glsl */`
uniform vec3 uSunCol;
vec3 galaxyLayer( vec3 d, float scale, float density, float gain ) { // faint elliptical smudges with a core
	vec3 p = d * scale, c = floor( p ) + uSeed, f = fract( p ) - 0.5;
	if ( h13( c + 41.0 ) > density ) return vec3( 0.0 );
	vec3 q = f - ( h33( c + 5.0 ) - 0.5 ) * 0.5, a = normalize( h33( c + 13.0 ) - 0.5 );
	float qa = dot( q, a ), e = 2.0 + 12.0 * h13( c + 23.0 );
	float r2 = qa * qa + e * ( dot( q, q ) - qa * qa ); // stretched along a
	float s = 0.012 + 0.03 * pow( h13( c + 7.0 ), 2.0 );
	float g = exp( - r2 / ( s * s ) ) * 0.35 + exp( - r2 / ( s * s * 0.06 ) ) * 0.6;
	return mix( vec3( 1.0, 0.82, 0.6 ), vec3( 0.62, 0.74, 1.0 ), h13( c + 2.0 ) ) * g * gain * ( 0.4 + 0.6 * h13( c + 31.0 ) );
}
vec3 skyColor( vec3 d ) {
	vec3 st = starLayer( d, 140.0, 0.035, 0.2, 1.5 ) + starLayer( d, 330.0, 0.04, 0.25, 0.45 );
	vec3 gx = galaxyLayer( d, 40.0, 0.06, 0.09 ) + galaxyLayer( d, 110.0, 0.05, 0.05 );
	return vec3( 0.0004, 0.0004, 0.0007 ) + st + gx + sunGlare( d, uSunCol );
}`;

const AURORA = /* glsl */`
uniform vec3 uSunCol;
vec3 curtain( vec3 d, float x0, float w, float y0, float h, float seed, float gain ) {
	float x = atan( d.x, - d.z ), y = asin( clamp( d.y, - 1.0, 1.0 ) ); // x: azimuth from -Z (the view), y: elevation
	float dx = x - x0;
	float env = exp( - dx * dx / ( w * w ) );
	if ( env < 0.002 ) return vec3( 0.0 );
	float yb = y0 + 0.08 * sin( dx * 3.3 + seed ) + 0.1 * ( fbm4( vec3( dx * 2.6, seed, 0.0 ) ) - 0.5 );
	float above = y - yb;
	float rays = 0.35 + 0.65 * pow( vnoise( vec3( dx * 150.0, seed * 3.1, 0.0 ) ), 1.6 ) * ( 0.55 + 0.45 * vnoise( vec3( dx * 28.0, seed, 1.0 ) ) );
	float k = above > 0.0 ? exp( - above / h ) : exp( above / 0.02 ) * 0.3; // sharp-ish lower edge, a faint glow under it
	vec3 col = mix( vec3( 0.12, 1.0, 0.42 ), vec3( 0.7, 0.16, 0.62 ), smoothstep( 0.25 * h, 1.7 * h, above ) );
	col = mix( col, vec3( 0.9, 0.4, 0.55 ), smoothstep( 0.0, - 0.015, above ) * 0.5 ); // a pink lower fringe
	return col * k * rays * env * gain;
}
vec3 skyColor( vec3 d ) {
	vec3 st = starLayer( d, 140.0, 0.08, 0.22, 1.3 ) + starLayer( d, 330.0, 0.12, 0.25, 0.5 );
	vec3 a = curtain( d, - 0.35, 0.55, 0.14, 0.22, 1.0, 0.55 ) + curtain( d, 0.25, 0.45, 0.27, 0.16, 4.0, 0.45 )
		+ curtain( d, 0.75, 0.5, 0.05, 0.26, 7.0, 0.35 ) + curtain( d, - 1.1, 0.4, 0.2, 0.2, 9.0, 0.3 );
	vec3 air = vec3( 0.008, 0.028, 0.02 ) * exp( - abs( d.y - 0.05 ) * 3.0 ); // faint green airglow
	return st * ( 1.0 - clamp( length( a ), 0.0, 0.7 ) ) + a + air + sunGlare( d, uSunCol );
}`;

const RINGED = /* glsl */`
uniform vec3 uPlanetC, uPole, uMoonC, uSunCol;
uniform float uPlanetR, uMoonR, uPlanetLight;
float ringDens( float r ) { // r in planet radii
	if ( r < 1.24 || r > 2.36 ) return 0.0;
	float d = 0.55 + 0.25 * sin( r * 57.0 ) + 0.4 * ( vnoise( vec3( r * 90.0, 0.5, 0.5 ) ) - 0.5 ) + 0.2 * ( vnoise( vec3( r * 23.0, 2.5, 0.5 ) ) - 0.5 );
	d *= smoothstep( 1.24, 1.32, r ) * smoothstep( 2.36, 2.26, r );
	d *= 1.0 - 0.92 * ( smoothstep( 1.86, 1.875, r ) - smoothstep( 1.95, 1.965, r ) ); // the big gap
	d *= mix( 0.35, 1.0, smoothstep( 1.4, 1.5, r ) ); // the faint inner ring
	return clamp( d, 0.0, 1.0 );
}
vec3 ringColour( vec3 Q, float r ) {
	float lit = sphT( Q, uSun, uPlanetC, uPlanetR ) > 0.0 ? 0.06 : 1.0; // the planet's shadow on the rings
	vec3 alb = mix( vec3( 0.72, 0.62, 0.5 ), vec3( 0.96, 0.9, 0.78 ), vnoise( vec3( r * 41.0, 1.0, 1.0 ) ) );
	return alb * ( 0.3 + 0.7 * abs( dot( uSun, uPole ) ) ) * lit * uPlanetLight;
}
vec3 skyColor( vec3 d ) {
	vec3 col = starLayer( d, 140.0, 0.1, 0.22, 1.5 ) + starLayer( d, 330.0, 0.15, 0.25, 0.6 ) + sunGlare( d, uSunCol );
	float n0 = fbm4( d * 2.0 + 8.0 );
	col += vec3( 0.03, 0.02, 0.05 ) * smoothstep( 0.4, 0.8, n0 ); // a whisper of nebula
	float tp = sphT( vec3( 0.0 ), d, uPlanetC, uPlanetR );
	float tr = dot( uPlanetC, uPole ) / dot( d, uPole ); // ring plane through the planet's centre
	vec3 Q = d * tr;
	float rr = length( Q - uPlanetC ) / uPlanetR;
	float ring = tr > 0.0 ? ringDens( rr ) : 0.0;
	if ( tp > 0.0 ) {
		vec3 H = d * tp, n = normalize( H - uPlanetC );
		float lat = dot( n, uPole );
		float w = fbm( n * 4.0 + 2.0 );
		vec3 alb = mix( vec3( 0.86, 0.74, 0.55 ), vec3( 0.6, 0.42, 0.28 ), smoothstep( 0.3, 0.7, 0.5 + 0.5 * sin( lat * 24.0 + w * 3.5 ) ) );
		alb = mix( alb, vec3( 0.93, 0.88, 0.8 ), smoothstep( 0.6, 0.9, 0.5 + 0.5 * sin( lat * 61.0 + w * 6.0 ) ) * 0.35 );
		float ndl = dot( n, uSun );
		float lam = clamp( ndl * 1.1 + 0.04, 0.0, 1.0 );
		float ts = dot( uPlanetC - H, uPole ) / dot( uSun, uPole ); // the rings' shadow on the planet
		float rsh = ts > 0.0 ? 1.0 - 0.8 * ringDens( length( H + uSun * ts - uPlanetC ) / uPlanetR ) : 1.0;
		float fr = pow( 1.0 - max( dot( n, - d ), 0.0 ), 3.0 );
		col = alb * lam * rsh * uPlanetLight + vec3( 0.45, 0.6, 1.0 ) * fr * 0.35 * smoothstep( - 0.2, 0.4, ndl ) + alb * 0.003;
		if ( ring > 0.0 && tr < tp ) col = mix( col, ringColour( Q, rr ), ring * 0.92 );
	} else {
		col = mix( col, ringColour( Q, rr ), ring * 0.88 );
		float ang = acos( clamp( dot( d, normalize( uPlanetC ) ), - 1.0, 1.0 ) ) - asin( uPlanetR / length( uPlanetC ) );
		col += vec3( 0.4, 0.55, 1.0 ) * 0.08 * exp( - ang / 0.006 ); // thin atmosphere halo
	}
	float tm = sphT( vec3( 0.0 ), d, uMoonC, uMoonR );
	if ( tm > 0.0 && ( tp < 0.0 || tm < tp ) ) {
		vec3 n = normalize( d * tm - uMoonC );
		float cr = fbm( n * 9.0 + 1.0 );
		col = vec3( 0.62, 0.6, 0.58 ) * ( 0.7 + 0.5 * cr ) * clamp( dot( n, uSun ) * 1.1, 0.0, 1.0 ) * uPlanetLight * 0.9;
	}
	return col;
}`;

const ECLIPSE = /* glsl */`
uniform vec3 uEcl; // the planet's direction; uSun (the key) sits just behind its limb
uniform float uEclR; // the planet's angular radius (rad)
vec3 skyColor( vec3 d ) {
	vec3 col = starLayer( d, 140.0, 0.1, 0.22, 1.4 ) + starLayer( d, 330.0, 0.15, 0.25, 0.6 ) + starLayer( d, 700.0, 0.2, 0.3, 0.25 );
	col += vec3( 0.02, 0.025, 0.06 ) * smoothstep( 0.45, 0.85, fbm( d * 2.4 + 3.0 ) );
	float a = acos( clamp( dot( d, uEcl ), - 1.0, 1.0 ) ), x = a - uEclR; // > 0 outside the disc
	vec3 tSun = normalize( uSun - uEcl * dot( uSun, uEcl ) ), tD = d - uEcl * dot( d, uEcl );
	float side = dot( normalize( tD + 1e-6 ), tSun ) * 0.5 + 0.5; // 1 on the sun's side of the limb
	vec3 e2 = cross( uEcl, tSun );
	float around = atan( dot( tD, e2 ), dot( tD, tSun ) );
	float as = acos( clamp( dot( d, uSun ), - 1.0, 1.0 ) );
	float streak = 0.55 + 0.9 * pow( fbm4( vec3( around * 2.2, 1.0, 3.0 ) ), 2.0 );
	vec3 corona = vec3( 0.78, 0.86, 1.0 ) * ( 1.2 * exp( - max( x, 0.0 ) / 0.014 ) * ( 0.3 + 0.7 * side ) + 0.22 * exp( - max( x, 0.0 ) / ( 0.045 * streak ) ) * streak + 0.03 * exp( - as / 0.4 ) );
	float ringW = 0.0025 + 0.004 * side;
	vec3 atm = mix( vec3( 1.0, 0.18, 0.05 ), vec3( 1.0, 0.7, 0.4 ), side ) * exp( - abs( x ) / ringW ) * ( 0.25 + 3.0 * pow( side, 6.0 ) );
	vec3 bead = vec3( 1.0, 0.96, 0.9 ) * ( 30.0 * exp( - as / 0.0035 ) + 1.5 * exp( - as / 0.02 ) ) * step( 0.0, x + 0.0015 ); // diamond ring
	if ( x < 0.0 ) {
		col = vec3( 0.003, 0.004, 0.009 ) + vec3( 0.03, 0.05, 0.12 ) * pow( a / uEclR, 6.0 ); // earthshine-dark disc, bluer at the limb
		col += vec3( 1.0, 0.55, 0.2 ) * 0.02 * pow( vnoise( vec3( d * 700.0 ) ), 12.0 ) * step( 0.5, fbm4( d * 30.0 ) ); // a few city lights
	} else col += corona;
	return col + atm + bead;
}`;

const SATARA = /* glsl */`
uniform sampler2D uTex;
uniform mat3 uRot;
uniform float uGain, uCap; // uCap: the crop's span from the zenith (rad)
vec3 capSample( vec3 d ) { // the sky cap stretched over a hemisphere (+0.1 rad past the horizon for the blend)
	float theta = acos( clamp( d.y, - 1.0, 1.0 ) );
	float v = 1.0 - theta / ( 1.5708 + 0.1 ) * ( 1.0 - 0.5 / 340.0 );
	return textureLod( uTex, vec2( atan( d.z, d.x ) * 0.15915494 + 0.5, v ), uLod ).rgb;
}
vec3 skyColor( vec3 d ) {
	d = uRot * d;
	vec3 lo = d * vec3( 1.0, - 1.0, 1.0 ); // the lower hemisphere: the cap again, mirrored and turned 137 degrees
	lo = vec3( lo.x * cos( 2.39 ) - lo.z * sin( 2.39 ), lo.y, lo.x * sin( 2.39 ) + lo.z * cos( 2.39 ) );
	float w = smoothstep( - 0.09, 0.09, d.y );
	return mix( capSample( lo ), capSample( d ), w ) * uGain;
}`;

const EQUIRECT_IMAGE = /* glsl */`
uniform sampler2D uTex;
uniform mat3 uRot;
uniform float uGain;
vec3 skyColor( vec3 d ) { return textureLod( uTex, equirectUv( uRot * d ), uLod ).rgb * uGain; }`;

// on screen: the colour, nothing else. In reflections: the same hue as a soft vertical gradient (x1.6 above, x0.3
// below) with a faint neutral lift up top, so black still gives the chrome a horizon to read against
const FLAT = /* glsl */`
uniform vec3 uFlat;
vec3 skyColor( vec3 d ) {
	if ( uEnv < 0.5 ) return uFlat;
	float g = smoothstep( - 0.9, 0.9, d.y );
	return uFlat * mix( 0.3, 1.6, g ) + vec3( 0.025 ) * smoothstep( 0.3, 1.0, g );
}`;

const PS2_SAMPLE = /* glsl */`
uniform samplerCube uCube;
uniform float uGain;
vec3 skyColor( vec3 d ) { return pow( textureCube( uCube, d ).rgb, vec3( 2.2 ) ) * uGain; } // 8-bit display values -> linear`;

// painted 2002-style skybox, rendered once into a 256 px cube (8-bit, bilinear): banded gradient with an ordered
// dither, posterised clouds, chunky stars, a cel-shaded moon, a posterised sun glow
const PS2_PAINT = /* glsl */`
uniform float uFace;
uniform vec3 uMoon;
varying vec2 vUv;
vec3 faceDir( float f, vec2 uv ) { // GL cube map face addressing: (s, t) -> direction
	vec2 s = uv * 2.0 - 1.0; float sc = s.x, tc = s.y;
	if ( f < 0.5 ) return vec3( 1.0, - tc, - sc );
	if ( f < 1.5 ) return vec3( - 1.0, - tc, sc );
	if ( f < 2.5 ) return vec3( sc, 1.0, tc );
	if ( f < 3.5 ) return vec3( sc, - 1.0, - tc );
	if ( f < 4.5 ) return vec3( sc, - tc, 1.0 );
	return vec3( - sc, - tc, - 1.0 );
}
float bayer2( vec2 a ) { a = floor( a ); return fract( dot( a, vec2( 0.5, a.y * 0.75 ) ) ); }
float bayer4( vec2 a ) { return bayer2( 0.5 * a ) * 0.25 + bayer2( a ); }
void main() {
	vec3 d = normalize( faceDir( uFace, vUv ) );
	float y = d.y;
	vec3 top = vec3( 0.05, 0.06, 0.22 ), mid = vec3( 0.26, 0.11, 0.4 ), hor = vec3( 0.95, 0.42, 0.45 ), low = vec3( 0.12, 0.04, 0.2 );
	vec3 c = y > 0.0 ? mix( mid, top, smoothstep( 0.0, 0.75, y ) ) : mix( mid, low, smoothstep( 0.0, - 0.6, y ) );
	c = mix( c, hor, exp( - pow( ( y + 0.06 ) / 0.13, 2.0 ) ) * 0.8 );
	float n = fbm4( d * 2.3 + 3.0 ), m = fbm4( d * 4.8 + n * 2.2 );
	float cl = smoothstep( 0.5, 0.72, m ) * ( 0.5 + 0.5 * smoothstep( - 0.6, 0.2, y ) );
	c = mix( c, mix( vec3( 0.3, 0.8, 0.95 ), vec3( 1.0, 0.55, 0.85 ), smoothstep( 0.35, 0.65, n ) ), cl * 0.6 );
	float g = max( dot( d, uSun ), 0.0 ); // the sun: flat posterised rings of glow
	c += vec3( 1.0, 0.85, 0.55 ) * ( floor( pow( g, 24.0 ) * 4.0 ) / 4.0 * 0.6 + step( 0.9985, g ) );
	c = floor( c * 9.0 + bayer4( gl_FragCoord.xy ) ) / 9.0; // banded + ordered dither
	c += starLayer( d, 95.0, 0.13, 0.32, 1.3 ) + starLayer( d, 190.0, 0.12, 0.3, 0.5 );
	float tm = sphT( vec3( 0.0 ), d, uMoon, 0.17 );
	if ( tm > 0.0 ) {
		vec3 nn = normalize( d * tm - uMoon );
		float l = dot( nn, normalize( uSun + vec3( 0.0, 0.3, 0.0 ) ) );
		float cel = l > 0.45 ? 1.0 : l > 0.05 ? 0.6 : 0.22; // three-tone
		vec3 alb = mix( vec3( 0.55, 0.85, 0.9 ), vec3( 0.35, 0.55, 0.75 ), step( 0.55, fbm4( nn * 5.0 ) ) );
		c = alb * cel;
		if ( dot( nn, - d ) < 0.22 ) c = vec3( 0.06, 0.03, 0.12 ); // ink outline
	}
	gl_FragColor = vec4( clamp( c, 0.0, 1.0 ), 1.0 );
}`;

// ------------------------------------------------------------------------------------------------ the presets
// light: key direction (toward the light), colour (sRGB hex), intensity (DirectionalLight units; space.js's star is 2.6),
// ambient hemisphere (sky / ground sRGB hex, intensity), optional fill, PS2 fog colour (display hex)
const L = ( keyDir, key, keyIntensity, sky, ground, ambient, fog, fill = null ) => ( { keyDir, key, keyIntensity, sky, ground, ambient, fog, fill } );
const nebula = ( A, B, C, off, gain = 0.55, extra = {} ) => ( {
	uNebA: { value: new THREE.Vector3( ...A ) }, uNebB: { value: new THREE.Vector3( ...B ) }, uNebC: { value: new THREE.Vector3( ...C ) },
	uBand: { value: v3( 0.32, 0.86, - 0.4 ) }, uOff: { value: new THREE.Vector3( ...off ) }, uNebGain: { value: gain }, uDust: { value: 0.7 },
	uSunCol: { value: new THREE.Vector3( 1.0, 0.93, 0.84 ) }, ...extra,
} );

export const SKIES = [
	{
		id: 'nebula-teal', label: 'Nebula · teal / violet (the current sky)', kind: 'procedural',
		note: 'space.js\'s sky, same colours and seed', glsl: NEBULA,
		uniforms: () => nebula( [ 0.30, 0.05, 0.36 ], [ 0.02, 0.15, 0.34 ], [ 0.6, 0.2, 0.12 ], [ 4.1, 1.3, 7.7 ] ),
		light: L( SUN_DIR, 0xfff0e0, 2.6, 0x3a3050, 0x0a0812, 0.35, '#120a1e' ),
	},
	{
		id: 'nebula-ember', label: 'Nebula · hot magenta / orange', kind: 'procedural', glsl: NEBULA, seed: 11,
		uniforms: () => nebula( [ 0.5, 0.03, 0.26 ], [ 0.32, 0.08, 0.02 ], [ 1.0, 0.42, 0.08 ], [ 9.4, 3.2, 0.6 ], 0.62,
			{ uBand: { value: v3( - 0.25, 0.9, - 0.35 ) }, uSunCol: { value: new THREE.Vector3( 1.0, 0.78, 0.55 ) } } ),
		starWarm: [ 1.0, 0.72, 0.5 ], starCool: [ 1.0, 0.86, 0.8 ],
		light: L( v3( 0.5, 0.48, 0.72 ), 0xffc8a0, 2.4, 0x4a1e34, 0x140806, 0.42, '#1e0a12' ),
	},
	{
		id: 'nebula-mono', label: 'Nebula · monochrome', kind: 'procedural', glsl: NEBULA, seed: 23,
		uniforms: () => nebula( [ 0.24, 0.24, 0.26 ], [ 0.07, 0.07, 0.08 ], [ 0.55, 0.55, 0.57 ], [ 2.2, 6.1, 4.4 ], 0.5,
			{ uBand: { value: v3( 0.55, 0.7, - 0.45 ) }, uSunCol: { value: new THREE.Vector3( 1, 1, 1 ) }, uDust: { value: 0.9 } } ),
		starWarm: [ 1, 1, 1 ], starCool: [ 0.85, 0.85, 0.88 ],
		light: L( v3( 0.7, 0.32, 0.64 ), 0xf2f4fa, 2.6, 0x34363c, 0x0b0b0d, 0.35, '#101114' ),
	},
	{
		id: 'galaxy-band', label: 'Galaxy band (Milky Way style)', kind: 'procedural', glsl: GALAXY, seed: 5,
		uniforms: () => {
			const N = v3( 0.42, 0.86, 0.28 ), C = v3( - 0.05, 0.22, - 1 );
			C.addScaledVector( N, - C.dot( N ) ).normalize(); // the bulge, in the plane, ahead and a little up
			return { uGalN: { value: N }, uGalC: { value: C }, uSunCol: { value: new THREE.Vector3( 1.0, 0.95, 0.88 ) } };
		},
		light: L( v3( 0.58, 0.42, 0.7 ), 0xfff2e2, 2.5, 0x302c3a, 0x0c0a08, 0.35, '#0f0d14' ),
	},
	{
		id: 'deep-field', label: 'Deep field (sparse, black)', kind: 'procedural', glsl: DEEP, seed: 37,
		uniforms: () => ( { uSunCol: { value: new THREE.Vector3( 1, 0.97, 0.94 ) } } ),
		light: L( SUN_DIR, 0xffffff, 3.0, 0x1a1c26, 0x050506, 0.2, '#040407' ),
	},
	{
		id: 'aurora', label: 'Aurora (ionised gas curtains)', kind: 'procedural', glsl: AURORA, seed: 53,
		uniforms: () => ( { uSunCol: { value: new THREE.Vector3( 0.85, 0.9, 1.0 ) } } ),
		light: L( v3( 0.5, 0.5, 0.7 ), 0xdce8ff, 1.9, 0x1d4a38, 0x0a0614, 0.55, '#06160f' ),
	},
	{
		id: 'ringed-planet', label: 'Ringed planet + moon', kind: 'procedural', glsl: RINGED, seed: 71,
		uniforms: () => ( {
			uPlanetC: { value: v3( - 0.2, 0.03, - 0.97 ) }, uPlanetR: { value: 0.3 }, uPole: { value: v3( 0.3, 1, 0.42 ) },
			uMoonC: { value: v3( 0.13, 0.25, - 0.96 ) }, uMoonR: { value: 0.022 }, uPlanetLight: { value: 1.1 },
			uSunCol: { value: new THREE.Vector3( 1.0, 0.93, 0.84 ) },
		} ),
		light: L( v3( 0.75, 0.35, 0.56 ), 0xfff0dc, 2.7, 0x3c3428, 0x0c0a10, 0.4, '#14100c' ),
	},
	{
		id: 'eclipse', label: 'Eclipse (rim-lit planet)', kind: 'procedural', glsl: ECLIPSE, seed: 89,
		uniforms: () => ( { uEcl: { value: v3( - 0.22, 0.2, - 0.95 ) }, uEclR: { value: 0.16 } } ),
		// the key is the sun just behind the limb (a red rim); a cool fill keeps the faces readable
		keyFrom: ( u ) => { // the sun: 0.92 of the disc radius off the centre, up and to the right
			const e = u.uEcl.value, t = new THREE.Vector3( 0.6, 0.8, 0 ).addScaledVector( e, - e.dot( new THREE.Vector3( 0.6, 0.8, 0 ) ) ).normalize();
			return e.clone().applyAxisAngle( new THREE.Vector3().crossVectors( e, t ).normalize(), 0.16 * 0.92 );
		},
		light: L( null, 0xff7a48, 1.5, 0x1c2648, 0x08060c, 0.6, '#0a0c1a', { dir: v3( 0.25, 0.35, 0.9 ), color: 0x9fb6ff, intensity: 0.9 } ),
	},
	{
		id: 'satara-night', label: 'Satara night sky (Poly Haven HDRI)', kind: 'image', glsl: SATARA,
		file: './assets/sky/satara_night_sky_2k.hdr',
		note: 'the sky above the treeline of satara_night_no_lamps (CC0): the 60° cap over each hemisphere',
		uniforms: () => ( { uGain: { value: 0.38 }, uRot: { value: new THREE.Matrix3().setFromMatrix4( new THREE.Matrix4().makeRotationY( 2.2 ) ) } } ),
		light: L( v3( 0.3, 0.75, 0.58 ), 0xdfe6ff, 1.6, 0x4a4458, 0x141018, 0.45, '#16141c' ),
	},
	{
		id: 'eso-milky-way', label: 'Milky Way panorama (ESO)', kind: 'image', glsl: EQUIRECT_IMAGE,
		file: './assets/sky/eso0932a_milky_way_4k.jpg', srgb: true,
		credit: 'Sky: ESO/S. Brunier (CC BY 4.0) · eso.org/public/images/eso0932a',
		note: 'galactic-coordinate panorama, tilted so the plane crosses the frame behind the jelly',
		uniforms: () => { // scene direction -> panorama direction: the galactic centre (+X in the panorama) ahead, left of
			// the jelly and a little up, the plane rolled ~26 degrees so it crosses the frame on a diagonal
			const q = new THREE.Quaternion().setFromUnitVectors( v3( - 0.05, 0.3, - 0.95 ), new THREE.Vector3( 1, 0, 0 ) );
			const m = new THREE.Matrix4().makeRotationX( 0.45 ).multiply( new THREE.Matrix4().makeRotationFromQuaternion( q ) );
			return { uGain: { value: 0.6 }, uRot: { value: new THREE.Matrix3().setFromMatrix4( m ) } };
		},
		light: L( SUN_DIR, 0xfff4e8, 2.4, 0x2a2a34, 0x080808, 0.32, '#0c0c10' ),
	},
	{
		id: 'ps2-painted', label: 'PS2 painted skybox (256 px cube)', kind: 'ps2', glsl: PS2_SAMPLE, seed: 3,
		uniforms: () => ( { uGain: { value: 1.0 }, uMoon: { value: v3( - 0.38, 0.3, - 0.87 ) } } ),
		light: L( v3( 0.55, 0.45, 0.7 ), 0xfff0d0, 2.6, 0x463470, 0x201020, 0.5, '#2a1840' ),
	},
	{
		// a solid colour behind them (exact on screen: no tone mapping, so #00ff00 stays #00ff00 for keying); what they
		// reflect is a soft gradient of the same hue (lighter above, darker below) so chrome and lacquer still read
		id: 'flat', label: 'Flat colour', kind: 'flat', glsl: FLAT, exact: true, defaultColor: '#808080',
		uniforms: () => ( { uFlat: { value: new THREE.Color() } } ),
		lightFor: ( hex ) => {
			const c = new THREE.Color( hex ), white = new THREE.Color( 1, 1, 1 );
			return L( SUN_DIR, 0xffffff, 2.4, c.clone().lerp( white, 0.35 ), c.clone().multiplyScalar( 0.35 ), 0.55, hex );
		},
	},
];
export const SKY_IDS = SKIES.map( ( s ) => s.id );
export const DEFAULT_SKY = 'nebula-teal';
// quick picks for the flat colour (sky_lab swatches; any '#rrggbb' works)
export const FLAT_SWATCHES = { black: '#000000', 'studio grey': '#808080', 'PS2 menu blue': '#1d2f86', 'hot pink': '#ff2d95', cream: '#f3ead2', 'chroma green': '#00ff00' };
export const normHex = ( s ) => { const m = /^#?([0-9a-f]{6})$/i.exec( String( s ?? '' ).trim() ); return m ? '#' + m[ 1 ].toLowerCase() : null; };

// ------------------------------------------------------------------------------------------------ build
const quad = new THREE.Mesh( new THREE.PlaneGeometry( 2, 2 ) );
quad.frustumCulled = false;
const quadCam = new THREE.OrthographicCamera( - 1, 1, 1, - 1, 0, 1 );
const texCache = new Map(); // image presets keep their decoded texture between swaps (they are a few MB of GPU each)

async function loadImage( renderer, p ) {
	if ( texCache.has( p.file ) ) return texCache.get( p.file );
	const tex = p.file.endsWith( '.hdr' ) ? await new HDRLoader().loadAsync( p.file ) : await new THREE.TextureLoader().loadAsync( p.file );
	if ( p.srgb ) tex.colorSpace = THREE.SRGBColorSpace;
	tex.generateMipmaps = true;
	tex.minFilter = THREE.LinearMipmapLinearFilter;
	tex.magFilter = THREE.LinearFilter;
	tex.wrapS = THREE.RepeatWrapping;
	tex.wrapT = THREE.ClampToEdgeWrapping;
	tex.needsUpdate = true;
	renderer.initTexture( tex );
	texCache.set( p.file, tex );
	return tex;
}

function paintCube( renderer, uniforms ) {
	const rt = new THREE.WebGLCubeRenderTarget( 256, { type: THREE.UnsignedByteType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false } );
	const mat = new THREE.ShaderMaterial( { uniforms: { ...uniforms, uFace: { value: 0 } }, vertexShader: QUAD_VERT, fragmentShader: COMMON + PS2_PAINT, depthTest: false, depthWrite: false } );
	quad.material = mat;
	for ( let f = 0; f < 6; f ++ ) {
		mat.uniforms.uFace.value = f;
		renderer.setRenderTarget( rt, f );
		renderer.render( quad, quadCam );
	}
	mat.dispose();
	return rt;
}

// PS2 Gouraud lights (display-space values, the shape of space.js's `space.lights`) from the Modern ones; the fill is
// the jelly's (main.js points it at the jelly every frame)
const srgbVec = ( hex ) => { const c = new THREE.Color( hex ); return new THREE.Vector3( ...c.convertLinearToSRGB().toArray() ); };
function ps2LightsFor( light, keyDir ) {
	const sky = srgbVec( light.sky ).multiplyScalar( light.ambient * 2 ), ground = srgbVec( light.ground ).multiplyScalar( light.ambient * 3.5 );
	if ( light.fill ) sky.addScaledVector( srgbVec( light.fill.color ), light.fill.intensity * 0.25 );
	return {
		keyDir: keyDir.clone(), key: srgbVec( light.key ).multiplyScalar( Math.min( light.keyIntensity / 2.6, 1.25 ) * 0.95 ),
		sky, ground, fill: new THREE.Vector3( 0.45, 0.24, 0.4 ), fillDir: new THREE.Vector3( 0, 1, 0 ),
	};
}

/**
 * Build one preset. Resolves to:
 *   material      ShaderMaterial for a BackSide sphere around the camera (uniform uDisplay: 0 Modern, 1 PS2);
 *                 drop-in for space.dome.material
 *   background    = material (the sky is drawn by the dome, not scene.background)
 *   equirect      2048×1024 half-float equirect of the same sky (linear): PMREM source, PS2 ps2.makeEnv() source
 *   environment   PMREM texture of the sky for scene.environment
 *   keyLightDir   unit vector toward the key light; keyLightColor (THREE.Color, linear); keyIntensity
 *   ambient       { sky: Color, ground: Color, intensity } for a HemisphereLight
 *   fill          null or { dir, color: Color, intensity } (a second DirectionalLight)
 *   fogColor      PS2 fog / clear colour ('#rrggbb', display values)
 *   ps2Lights     { keyDir, key, sky, ground, fill, fillDir } for ps2.setLights()
 *   credit        null or the on-screen credit line the image licence asks for
 *   buildMs       time spent here (image download + decode + shader compile + bake)
 *   color         flat only: the current '#rrggbb'; setColor( hex ) recolours it in place (re-bakes the environment
 *                 and updates the light fields above: re-apply them after calling it)
 *   dispose()     frees the material, equirect, PMREM and cube (shared image textures stay cached)
 */
export async function buildSky( renderer, id, { color } = {} ) {
	const t0 = performance.now();
	const p = SKIES.find( ( s ) => s.id === id );
	if ( ! p ) throw new Error( `unknown sky "${id}" (have: ${SKY_IDS.join( ', ' )})` );
	const own = p.uniforms();
	const keyDir = ( p.keyFrom ? p.keyFrom( own ) : ( p.light ?? p.lightFor( p.defaultColor ) ).keyDir ).clone().normalize();
	const uniforms = {
		uSun: { value: keyDir }, uDisplay: { value: 0 }, uLod: { value: 0 }, uEnv: { value: 0 }, uSeed: { value: p.seed ?? 0 },
		uStarWarm: { value: new THREE.Vector3( ...( p.starWarm ?? [ 1.0, 0.78, 0.62 ] ) ) },
		uStarCool: { value: new THREE.Vector3( ...( p.starCool ?? [ 0.68, 0.8, 1.0 ] ) ) },
		...own,
	};
	let cube = null;
	if ( p.kind === 'image' ) uniforms.uTex = { value: await loadImage( renderer, p ) };
	const prevRT = renderer.getRenderTarget();
	if ( p.kind === 'ps2' ) {
		cube = paintCube( renderer, uniforms );
		uniforms.uCube = { value: cube.texture };
	}
	const material = new THREE.ShaderMaterial( {
		name: 'sky:' + p.id, uniforms, vertexShader: DOME_VERT, fragmentShader: COMMON + p.glsl + DOME_FRAG,
		side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
		toneMapped: ! p.exact, defines: p.exact ? { EXACT_SKY: '' } : {},
	} );
	// cube captures (space.capture(): her reflections) see the environment version of the sky, the screen the plain one
	material.onBeforeRender = ( r ) => { uniforms.uEnv.value = r.getRenderTarget()?.isWebGLCubeRenderTarget ? 1 : 0; };
	// the equirect bake: same function; image skies sample one mip down (4K -> 2K)
	const eqRT = new THREE.WebGLRenderTarget( 2048, 1024, { type: THREE.HalfFloatType, generateMipmaps: false, depthBuffer: false } );
	eqRT.texture.mapping = THREE.EquirectangularReflectionMapping;
	const eqMat = new THREE.ShaderMaterial( {
		uniforms: { ...uniforms, uEnv: { value: 1 }, uLod: { value: p.kind === 'image' && uniforms.uTex.value.image.width > 2048 ? 1 : 0 } },
		vertexShader: QUAD_VERT, fragmentShader: COMMON + p.glsl + EQ_FRAG, depthTest: false, depthWrite: false,
	} );
	const pmrem = new THREE.PMREMGenerator( renderer );
	let envRT = null;
	const bake = () => {
		const prev = renderer.getRenderTarget();
		quad.material = eqMat;
		renderer.setRenderTarget( eqRT );
		renderer.render( quad, quadCam );
		const old = envRT;
		envRT = pmrem.fromEquirectangular( eqRT.texture );
		old?.dispose();
		renderer.setRenderTarget( prev );
		return envRT.texture;
	};
	const lightFields = ( lt ) => ( {
		keyLightDir: keyDir, keyLightColor: new THREE.Color( lt.key ), keyIntensity: lt.keyIntensity,
		ambient: { sky: new THREE.Color( lt.sky ), ground: new THREE.Color( lt.ground ), intensity: lt.ambient },
		fill: lt.fill ? { dir: lt.fill.dir.clone(), color: new THREE.Color( lt.fill.color ), intensity: lt.fill.intensity } : null,
		fogColor: lt.fog, ps2Lights: ps2LightsFor( lt, keyDir ),
	} );
	const sky = {
		id: p.id, label: p.label, kind: p.kind, credit: p.credit ?? null,
		material, background: material, equirect: eqRT.texture,
		dispose() {
			material.dispose();
			eqMat.dispose();
			eqRT.dispose();
			envRT.dispose();
			pmrem.dispose();
			cube?.dispose();
		},
	};
	if ( p.kind === 'flat' ) {
		sky.setColor = ( hex ) => {
			hex = normHex( hex ) ?? p.defaultColor;
			uniforms.uFlat.value.set( hex ); // sRGB hex -> linear
			return Object.assign( sky, lightFields( p.lightFor( hex ) ), { color: hex, environment: bake() } );
		};
		sky.setColor( color );
	} else Object.assign( sky, lightFields( p.light ), { environment: bake() } );
	renderer.setRenderTarget( prevRT );
	sky.buildMs = performance.now() - t0;
	return sky;
}
