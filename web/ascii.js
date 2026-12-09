// ASCII render mode: a GPU post-pass over the Modern frame (not three's DOM AsciiEffect: that reads the frame back to
// the CPU and builds a text table every frame, too slow at 2.6 M tris, and it can't feed screenshots or video).
//
//   1. scene -> sceneRT (Modern pipeline, linear HDR, depth texture), same lights / shadows / LED overlay as Modern
//   2. edge pass (full res): Sobel of log depth (silhouettes, creases in depth) and of luminance -> gradient + strength
//   3. cell passes (one texel per character cell, 6 x 6 taps each):
//        A: the cell's average colour + how much of it is geometry (not sky)
//        B: the cell's average sky colour + its edge vote (| _ / \ by the majority gradient orientation, Acerola-style)
//   4. present (screen): tone-map the cell colour, luminance -> contrast / gamma -> glyph from the ramp, or the edge glyph;
//      colour by mode; glyph atlas generated at runtime from a monospace canvas font (blocks drawn as dither patterns)
//
// Knobs live in P (main.js puts them in the "ASCII" GUI folder). Works in both scenes with every sky: it only reads the
// rendered frame (the sky's colour for the two-tone mode comes from setTint2).
import * as THREE from 'three';

export const RAMPS = { classic: ' .:-=+*#%@', blocks: ' ░▒▓█', custom: null };
export const COLOUR_MODES = [ 'green phosphor', 'amber', 'white', 'scene colour', 'two-tone sky' ];
export const BACKGROUNDS = [ 'black', 'sky' ];
const MONO = { 'green phosphor': '#33ff66', amber: '#ffb000', white: '#e8e8e8' };
const EDGE_GLYPHS = [ '|', '_', '/', '\\' ]; // edge vote 1..4
const TILE = 32; // atlas tile (px): mips down to the 6-16 px cells without bleeding between tiles
const TAPS = 6; // per cell, per axis

export const P = {
	cell: 10, ramp: 'classic', customRamp: ' .,:;ox%#@', edges: true, edgeThreshold: 0.3, edgeVotes: 0.2,
	colour: 'green phosphor', background: 'black', contrast: 1.1, gamma: 0.75, brightness: 1.0, skyDim: 0.4,
	scanlines: 0, vignette: 0.25,
	peaks: 0.6, // 0 = cell average, 1 = the cell's brightest tap: small bright things (LED dots, stars, glints) keep their glyphs
	skyGlyphs: 0.55, // glyph density of pure-sky cells (1 = as bright as it is): keeps the characters apart from a busy sky
};

const QUAD_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

const EDGE_FS = /* glsl */`
	uniform sampler2D tColor, tDepth; uniform vec2 uTexel; uniform float uNear, uFar;
	varying vec2 vUv;
	float logZ( vec2 uv ) { float d = texture2D( tDepth, uv ).r; return log( uNear * uFar / ( uFar - d * ( uFar - uNear ) ) ); }
	float lum( vec2 uv ) { float l = dot( texture2D( tColor, uv ).rgb, vec3( 0.2126, 0.7152, 0.0722 ) ); return l / ( 1.0 + l ); }
	void main() {
		vec2 gd = vec2( 0.0 ), gl = vec2( 0.0 );
		for ( int j = - 1; j <= 1; j ++ ) for ( int i = - 1; i <= 1; i ++ ) {
			vec2 uv = vUv + vec2( i, j ) * uTexel;
			vec2 k = vec2( float( i ) * ( j == 0 ? 2.0 : 1.0 ), float( j ) * ( i == 0 ? 2.0 : 1.0 ) ); // Sobel weights
			gd += k * logZ( uv );
			gl += k * lum( uv );
		}
		gd /= max( 1.0, length( gd ) * 2.0 ); // a depth step (silhouette against far geometry / sky) saturates at 0.5
		gd *= 2.0;
		gl *= 0.25; // luminance steps count less than depth steps (the jelly's texture would be all edges)
		vec2 g = length( gd ) > length( gl ) ? gd : gl; // the stronger cue picks the orientation
		gl_FragColor = vec4( g, length( g ), 1.0 );
	}`;

// one texel per cell; mode 0 = colour + coverage, 1 = sky colour + edge vote
const CELL_FS = /* glsl */`
	#define TAPS ${ TAPS }
	uniform sampler2D tColor, tDepth, tEdge; uniform vec2 uSize; uniform float uCell, uThr, uVotes, uPeaks; uniform int uMode;
	void main() {
		vec2 o = floor( gl_FragCoord.xy ) * uCell;
		vec3 all = vec3( 0.0 ), sky = vec3( 0.0 ), peak = vec3( 0.0 ); float nGeo = 0.0, nSky = 0.0, strength = 0.0, peakL = - 1.0;
		vec4 votes = vec4( 0.0 );
		for ( int j = 0; j < TAPS; j ++ ) for ( int i = 0; i < TAPS; i ++ ) {
			vec2 uv = min( o + ( vec2( i, j ) + 0.5 ) * uCell / float( TAPS ), uSize - 0.5 ) / uSize;
			vec3 c = texture2D( tColor, uv ).rgb;
			bool isSky = texture2D( tDepth, uv ).r >= 0.999999;
			all += c;
			float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
			if ( l > peakL ) { peakL = l; peak = c; }
			if ( isSky ) { sky += c; nSky += 1.0; } else nGeo += 1.0;
			if ( uMode == 1 ) {
				vec3 e = texture2D( tEdge, uv ).xyz;
				if ( e.z > uThr ) {
					float a = mod( atan( e.y, e.x ), 3.14159265 ); // gradient orientation, 0..pi
					strength += e.z;
					if ( a < 0.3927 || a > 2.7489 ) votes.x += 1.0;      // gradient across -> vertical edge  |
					else if ( abs( a - 1.5708 ) < 0.3927 ) votes.y += 1.0; // gradient up -> horizontal edge  _
					else if ( a < 1.5708 ) votes.w += 1.0;               // gradient up-right -> edge runs up-left  \\
					else votes.z += 1.0;                                 // gradient up-left -> edge runs up-right  /
				}
			}
		}
		float n = float( TAPS * TAPS );
		if ( uMode == 0 ) { gl_FragColor = vec4( mix( all / n, peak, uPeaks ), nGeo / n ); return; }
		float best = max( max( votes.x, votes.y ), max( votes.z, votes.w ) ), dir = 0.0;
		if ( best >= uVotes * n ) dir = best == votes.x ? 1.0 : best == votes.y ? 2.0 : best == votes.z ? 3.0 : 4.0;
		float s = dir > 0.0 ? min( 0.99, strength / max( 1.0, votes.x + votes.y + votes.z + votes.w ) ) : 0.0;
		gl_FragColor = vec4( nSky > 0.0 ? sky / nSky : vec3( 0.0 ), dir + s );
	}`;

const PRESENT_FS = /* glsl */`
	uniform sampler2D tA, tB, tAtlas; uniform float uCell, uTiles, uRampLen, uEdgeStart, uLod, uEdges;
	uniform int uColour, uBg; uniform vec3 uMono, uTint2; uniform vec2 uRes;
	uniform float uContrast, uGamma, uBright, uSkyDim, uScan, uVig, uSkyGlyphs;
	vec3 display( vec3 hdr ) {
		vec3 c = hdr;
		#ifdef TONE_MAPPING
		c = toneMapping( c );
		#endif
		return sRGBTransferOETF( vec4( clamp( c, 0.0, 1.0 ), 1.0 ) ).rgb;
	}
	void main() {
		vec2 px = gl_FragCoord.xy, cell = floor( px / uCell ), local = ( px - cell * uCell ) / uCell;
		vec4 A = texelFetch( tA, ivec2( cell ), 0 ), B = texelFetch( tB, ivec2( cell ), 0 );
		vec3 col = display( A.rgb );
		float L = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
		L = pow( clamp( ( L - 0.5 ) * uContrast + 0.5, 0.0, 1.0 ), uGamma );
		L *= mix( uSkyGlyphs, 1.0, A.a ); // A.a = share of the cell that is geometry, not sky
		float idx = min( floor( L * uRampLen ), uRampLen - 1.0 ), dir = floor( B.a );
		bool edge = uEdges > 0.5 && dir > 0.5;
		if ( edge ) idx = uEdgeStart + dir - 1.0;
		float g = textureLod( tAtlas, vec2( ( idx + local.x ) / uTiles, local.y ), uLod ).r;
		g = smoothstep( 0.06, 0.5, g ); // re-sharpen strokes the mip thinned out
		float lit = edge ? 1.0 : 0.6 + 0.4 * L; // glyph brightness follows the cell, so the jelly / LED cells glow
		vec3 fg;
		if ( uColour == 3 ) fg = col / max( max( col.r, max( col.g, col.b ) ), 0.12 ); // scene colour, hue kept, lifted
		else if ( uColour == 4 ) fg = mix( uTint2 / max( max( uTint2.r, max( uTint2.g, uTint2.b ) ), 1e-3 ), vec3( 1.0 ), 0.2 );
		else fg = uMono;
		fg *= lit * uBright;
		vec3 bg = uBg == 1 ? display( B.rgb ) * uSkyDim : vec3( 0.0 ); // sky: the cell's sky behind the glyphs, dimmed
		vec3 c = mix( bg, fg, g );
		c *= 1.0 - uScan * mod( floor( px.y ), 2.0 ); // CRT scanlines (ps2.js's line pattern)
		vec2 d = px / uRes - 0.5;
		c *= 1.0 - uVig * dot( d, d ) * 2.0;
		gl_FragColor = vec4( sRGBTransferEOTF( vec4( clamp( c, 0.0, 1.0 ), 1.0 ) ).rgb, 1.0 );
		#include <colorspace_fragment>
	}`;

// glyph atlas: one row of TILE x TILE tiles (ramp glyphs, then the 4 edge glyphs), white on black, red channel used
function makeAtlas( chars ) {
	const canvas = document.createElement( 'canvas' );
	canvas.width = TILE * chars.length;
	canvas.height = TILE;
	const ctx = canvas.getContext( '2d' );
	ctx.fillStyle = '#000';
	ctx.fillRect( 0, 0, canvas.width, canvas.height );
	ctx.fillStyle = '#fff';
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.font = `bold ${ TILE * 0.9 }px Consolas, 'Lucida Console', 'Courier New', monospace`;
	const SHADES = { '░': 0.25, '▒': 0.5, '▓': 0.75, '█': 1 };
	chars.forEach( ( ch, i ) => {
		const x0 = i * TILE;
		if ( ch in SHADES ) { // blocks as ordered-dither patterns (fonts leave gaps between block glyphs)
			const bayer = [ 0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5 ], s = 4; // 4 px dots in a 4 x 4 Bayer
			for ( let y = 0; y < TILE / s; y ++ ) for ( let x = 0; x < TILE / s; x ++ ) {
				if ( ( bayer[ ( y % 4 ) * 4 + ( x % 4 ) ] + 0.5 ) / 16 < SHADES[ ch ] ) ctx.fillRect( x0 + x * s, y * s, s, s );
			}
			return;
		}
		if ( ch === ' ' ) return;
		const w = ctx.measureText( ch ).width || 1;
		ctx.save();
		ctx.beginPath();
		ctx.rect( x0 + 1, 1, TILE - 2, TILE - 2 ); // keep every glyph inside its tile
		ctx.clip();
		ctx.translate( x0 + TILE / 2, TILE / 2 + ( ch === '_' ? TILE * 0.12 : 0 ) );
		ctx.scale( Math.min( 1.6, ( TILE * 0.86 ) / w ), 1 ); // monospace advance stretched to the square cell
		ctx.fillText( ch, 0, 0 );
		ctx.restore();
	} );
	const tex = new THREE.CanvasTexture( canvas );
	tex.colorSpace = THREE.NoColorSpace;
	tex.minFilter = THREE.LinearMipmapLinearFilter;
	tex.magFilter = THREE.LinearFilter;
	tex.generateMipmaps = true;
	return tex;
}

export function createAscii( renderer ) {
	const half = { type: THREE.HalfFloatType, depthBuffer: false };
	const sceneRT = new THREE.WebGLRenderTarget( 1, 1, { type: THREE.HalfFloatType } );
	sceneRT.depthTexture = new THREE.DepthTexture( 1, 1, THREE.FloatType );
	const edgeRT = new THREE.WebGLRenderTarget( 1, 1, half );
	const cellA = new THREE.WebGLRenderTarget( 1, 1, { ...half, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } );
	const cellB = cellA.clone();

	const edgeMat = new THREE.ShaderMaterial( { vertexShader: QUAD_VS, fragmentShader: EDGE_FS, toneMapped: false, depthTest: false, depthWrite: false,
		uniforms: { tColor: { value: sceneRT.texture }, tDepth: { value: sceneRT.depthTexture }, uTexel: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 100 } } } );
	const cellUniforms = { tColor: { value: sceneRT.texture }, tDepth: { value: sceneRT.depthTexture }, tEdge: { value: edgeRT.texture },
		uSize: { value: new THREE.Vector2() }, uCell: { value: 8 }, uThr: { value: 0.2 }, uVotes: { value: 0.15 }, uPeaks: { value: 0.6 } };
	const cellMatA = new THREE.ShaderMaterial( { vertexShader: QUAD_VS, fragmentShader: CELL_FS, toneMapped: false, depthTest: false, depthWrite: false,
		uniforms: { ...cellUniforms, uMode: { value: 0 } } } );
	const cellMatB = new THREE.ShaderMaterial( { vertexShader: QUAD_VS, fragmentShader: CELL_FS, toneMapped: false, depthTest: false, depthWrite: false,
		uniforms: { ...cellUniforms, uMode: { value: 1 } } } );
	const U = {
		tA: { value: cellA.texture }, tB: { value: cellB.texture }, tAtlas: { value: null }, uCell: { value: 8 }, uTiles: { value: 1 },
		uRampLen: { value: 1 }, uEdgeStart: { value: 0 }, uLod: { value: 0 }, uEdges: { value: 1 }, uColour: { value: 0 }, uBg: { value: 0 },
		uMono: { value: new THREE.Color() }, uTint2: { value: new THREE.Color( 0x6070ff ) }, uRes: { value: new THREE.Vector2() },
		uContrast: { value: 1 }, uGamma: { value: 1 }, uBright: { value: 1 }, uSkyDim: { value: 0.4 }, uScan: { value: 0 }, uVig: { value: 0 }, uSkyGlyphs: { value: 1 },
	};
	const presentMat = new THREE.ShaderMaterial( { vertexShader: QUAD_VS, fragmentShader: PRESENT_FS, uniforms: U, depthTest: false, depthWrite: false } );
	const quad = new THREE.Mesh( new THREE.PlaneGeometry( 2, 2 ), edgeMat );
	quad.frustumCulled = false;
	const quadScene = new THREE.Scene();
	quadScene.add( quad );
	const quadCam = new THREE.OrthographicCamera( - 1, 1, 1, - 1, 0, 1 );
	const pass = ( mat, target ) => { quad.material = mat; renderer.setRenderTarget( target ); renderer.render( quadScene, quadCam ); };

	let atlasKey = '';
	const size = new THREE.Vector2();
	const api = {
		P, U, enabled: false, sceneRT,
		get grid() { return { cols: cellA.width, rows: cellA.height }; },
		// the sky's colour for the two-tone mode (main.js passes the current scene's / preset's fog colour)
		setTint2( c ) { U.uTint2.value.set( c ); },
		apply() { // knobs -> uniforms (+ the atlas when the ramp changes)
			const ramp = [ ...( P.ramp === 'custom' ? ( P.customRamp || ' ' ) : RAMPS[ P.ramp ] ) ];
			const key = ramp.join( '' );
			if ( key !== atlasKey ) {
				U.tAtlas.value?.dispose();
				U.tAtlas.value = makeAtlas( [ ...ramp, ...EDGE_GLYPHS ] );
				U.uTiles.value = ramp.length + EDGE_GLYPHS.length;
				U.uRampLen.value = ramp.length;
				U.uEdgeStart.value = ramp.length;
				atlasKey = key;
			}
			U.uEdges.value = P.edges ? 1 : 0;
			U.uColour.value = COLOUR_MODES.indexOf( P.colour );
			U.uBg.value = P.background === 'sky' ? 1 : 0;
			U.uMono.value.set( MONO[ P.colour ] ?? '#ffffff' );
			U.uContrast.value = P.contrast;
			U.uGamma.value = P.gamma;
			U.uBright.value = P.brightness;
			U.uSkyDim.value = P.skyDim;
			U.uSkyGlyphs.value = P.skyGlyphs;
			U.uScan.value = P.scanlines;
			U.uVig.value = P.vignette;
			cellUniforms.uThr.value = P.edgeThreshold;
			cellUniforms.uVotes.value = P.edgeVotes;
			cellUniforms.uPeaks.value = P.peaks;
		},
		render( scene, camera ) {
			renderer.getDrawingBufferSize( size );
			const W = size.x, H = size.y, cellPx = Math.max( 2, Math.round( P.cell * renderer.getPixelRatio() ) );
			if ( sceneRT.width !== W || sceneRT.height !== H ) {
				sceneRT.setSize( W, H );
				edgeRT.setSize( W, H );
			}
			const cols = Math.ceil( W / cellPx ), rows = Math.ceil( H / cellPx );
			if ( cellA.width !== cols || cellA.height !== rows ) {
				cellA.setSize( cols, rows );
				cellB.setSize( cols, rows );
			}
			renderer.setRenderTarget( sceneRT );
			renderer.render( scene, camera );
			edgeMat.uniforms.uTexel.value.set( 1 / W, 1 / H );
			edgeMat.uniforms.uNear.value = camera.near;
			edgeMat.uniforms.uFar.value = camera.far;
			cellUniforms.uSize.value.set( W, H );
			cellUniforms.uCell.value = cellPx;
			U.uCell.value = cellPx;
			U.uLod.value = Math.max( 0, Math.log2( TILE / cellPx ) );
			U.uRes.value.set( W, H );
			if ( P.edges ) pass( edgeMat, edgeRT );
			pass( cellMatA, cellA );
			pass( cellMatB, cellB );
			pass( presentMat, null );
		},
	};
	api.apply();
	return api;
}
