// In-scene type for story.html: a runtime SDF glyph atlas (the story's self-hosted faces drawn into a canvas, then a
// signed distance field per glyph: the Felzenszwalb-Huttenlocher exact distance transform, with the anti-aliased edge
// read as a fractional distance, the same approach as Mapbox's TinySDF) and warpable text lines.
// A line is one instanced mesh: each glyph a subdivided quad, so the vertex shader can bend it (wave, twist, fisheye
// bulge, scroll-driven tracking, marquee loop) and map it onto a plane, a cylinder or a ribbon along a curve.
// The fragment shader draws fill and / or outline from the distance field, with a hard (PS2) edge and a 4 x 4 Bayer
// screen-door for fades, so the type writes depth like any opaque mesh and the jelly blends over it.
import * as THREE from 'three';

export const FONTS = {
	// canvas font strings ({px} = size); story_fonts.js sets them from story_scene.json "fonts" before the atlas is built.
	// These system stacks are only the defaults for a page that draws an atlas without loading the story's faces.
	display: '{px}px Impact, Haettenschweiler, "Arial Narrow Bold", "Arial Narrow", "Roboto Condensed", "Arial Black", sans-serif',
	mono: 'bold {px}px "Lucida Console", Consolas, "Courier New", ui-monospace, monospace',
};
export const SCRAMBLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*<>/\\=+-?!';
const PX = 96, PAD = 14, SPREAD = 12, ATLAS_W = 2048, INF = 1e20;

// ------------------------------------------------------------------------------------------------ distance field
function edt1d( grid, offset, stride, length, f, v, z ) { // squared distance along one row / column, in place
	v[ 0 ] = 0;
	z[ 0 ] = - INF;
	z[ 1 ] = INF;
	for ( let q = 0; q < length; q ++ ) f[ q ] = grid[ offset + q * stride ];
	for ( let q = 1, k = 0, s = 0; q < length; q ++ ) {
		do {
			const r = v[ k ];
			s = ( f[ q ] - f[ r ] + q * q - r * r ) / ( q - r ) / 2;
		} while ( s <= z[ k ] && -- k > - 1 );
		k ++;
		v[ k ] = q;
		z[ k ] = s;
		z[ k + 1 ] = INF;
	}
	for ( let q = 0, k = 0; q < length; q ++ ) {
		while ( z[ k + 1 ] < q ) k ++;
		const r = v[ k ];
		grid[ offset + q * stride ] = f[ r ] + ( q - r ) * ( q - r );
	}
}
function edt( grid, w, h, f, v, z ) {
	for ( let x = 0; x < w; x ++ ) edt1d( grid, x, w, h, f, v, z );
	for ( let y = 0; y < h; y ++ ) edt1d( grid, y * w, 1, w, f, v, z );
}

// ------------------------------------------------------------------------------------------------ atlas
// chars: every character any line can show. Returns { texture, glyph( font, ch ), ms }
export function buildAtlas( chars ) {
	const t0 = performance.now();
	const set = [ ...new Set( [ ...chars ].filter( ( c ) => c.trim() ) ) ];
	const meas = document.createElement( 'canvas' ).getContext( '2d' );
	const cells = [];
	const metrics = {};
	for ( const font of Object.keys( FONTS ) ) {
		meas.font = FONTS[ font ].replace( '{px}', PX );
		metrics[ font ] = { space: meas.measureText( ' ' ).width / PX, glyphs: new Map() };
		for ( const ch of set ) {
			const m = meas.measureText( ch );
			const l = Math.ceil( m.actualBoundingBoxLeft ), r = Math.ceil( m.actualBoundingBoxRight );
			const a = Math.ceil( m.actualBoundingBoxAscent ), d = Math.ceil( m.actualBoundingBoxDescent );
			cells.push( { font, ch, adv: m.width, l, r, a, d, w: Math.max( 1, l + r ) + 2 * PAD, h: Math.max( 1, a + d ) + 2 * PAD } );
		}
	}
	// shelf packing, tallest first
	cells.sort( ( p, q ) => q.h - p.h );
	let x = 0, y = 0, shelf = 0;
	for ( const c of cells ) {
		if ( x + c.w > ATLAS_W ) { x = 0; y += shelf; shelf = 0; }
		c.x = x;
		c.y = y;
		x += c.w;
		shelf = Math.max( shelf, c.h );
	}
	const H = THREE.MathUtils.ceilPowerOfTwo( y + shelf );
	const canvas = document.createElement( 'canvas' );
	canvas.width = ATLAS_W;
	canvas.height = H;
	const ctx = canvas.getContext( '2d', { willReadFrequently: true } );
	ctx.fillStyle = '#fff';
	ctx.textBaseline = 'alphabetic';
	for ( const c of cells ) {
		ctx.font = FONTS[ c.font ].replace( '{px}', PX );
		ctx.fillText( c.ch, c.x + PAD + c.l, c.y + PAD + c.a );
	}
	const img = ctx.getImageData( 0, 0, ATLAS_W, H ).data;
	const out = new Uint8Array( ATLAS_W * H );
	const maxDim = Math.max( ...cells.map( ( c ) => Math.max( c.w, c.h ) ) );
	const f = new Float64Array( maxDim ), v = new Uint16Array( maxDim ), z = new Float64Array( maxDim + 1 );
	for ( const c of cells ) {
		const n = c.w * c.h, outer = new Float64Array( n ), inner = new Float64Array( n );
		for ( let j = 0; j < c.h; j ++ ) for ( let i = 0; i < c.w; i ++ ) {
			const a = img[ ( ( c.y + j ) * ATLAS_W + c.x + i ) * 4 + 3 ] / 255, k = j * c.w + i;
			if ( a === 1 ) { outer[ k ] = 0; inner[ k ] = INF; } else if ( a === 0 ) { outer[ k ] = INF; inner[ k ] = 0; } else {
				const d = 0.5 - a; // the AA edge as a fractional distance
				outer[ k ] = d > 0 ? d * d : 0;
				inner[ k ] = d < 0 ? d * d : 0;
			}
		}
		edt( outer, c.w, c.h, f, v, z );
		edt( inner, c.w, c.h, f, v, z );
		for ( let j = 0; j < c.h; j ++ ) for ( let i = 0; i < c.w; i ++ ) {
			const k = j * c.w + i, d = Math.sqrt( outer[ k ] ) - Math.sqrt( inner[ k ] ); // > 0 outside
			out[ ( c.y + j ) * ATLAS_W + c.x + i ] = Math.max( 0, Math.min( 255, Math.round( 255 * ( 0.5 - d / ( 2 * SPREAD ) ) ) ) );
		}
		// texture rows = canvas rows (v grows downward): bottom-left / top-right uv of the cell
		metrics[ c.font ].glyphs.set( c.ch, {
			uv: [ c.x / ATLAS_W, ( c.y + c.h ) / H, ( c.x + c.w ) / ATLAS_W, c.y / H ],
			adv: c.adv / PX, x0: ( - c.l - PAD ) / PX, y0: ( - c.d - PAD ) / PX, w: c.w / PX, h: c.h / PX,
		} );
	}
	const texture = new THREE.DataTexture( out, ATLAS_W, H, THREE.RedFormat, THREE.UnsignedByteType );
	texture.minFilter = THREE.LinearMipmapLinearFilter;
	texture.magFilter = THREE.LinearFilter;
	texture.generateMipmaps = true;
	texture.colorSpace = THREE.NoColorSpace;
	texture.needsUpdate = true;
	return {
		texture, metrics, ms: performance.now() - t0, size: [ ATLAS_W, H ], count: cells.length,
		glyph: ( font, ch ) => metrics[ font ].glyphs.get( ch ) ?? null,
		advance: ( font, ch ) => metrics[ font ].glyphs.get( ch )?.adv ?? metrics[ font ].space,
	};
}

// ------------------------------------------------------------------------------------------------ shaders
const RIBBON_N = 24;
const VERT = /* glsl */`
attribute vec4 aRect; // glyph cell uv: bottom-left, top-right
attribute vec4 aBox; // glyph cell in em: x0, y0 (from the pen / baseline), w, h
attribute float aIdx; // character index in the line (spaces count)
uniform float uSize, uLineW, uCount, uAlign, uTrack, uShape, uRadius, uScroll, uLoop, uTime, uJitter, uTwist, uTwistPhase, uYc;
uniform vec4 uWave, uWaveZ, uBulge;
#ifdef RIBBON
uniform vec3 uRP[ ${ RIBBON_N } ], uRN[ ${ RIBBON_N } ], uRB[ ${ RIBBON_N } ];
uniform float uRibbonLen;
#endif
#ifdef ROWS
attribute float aRow; // tiled rows: the row index (0 = bottom)
uniform float uRowCentre, uRowGap, uStagger, uRowDir;
#endif
#ifdef ROWSCALE
attribute vec4 aRowInfo; // scaled rows: the row's scale, baseline (em), run width (em), characters
uniform float uBlockW, uEdge; // a block: every row justified to this width (em; 0 = each row its own run); the fade at the ends
varying float vRowC;
#endif
varying vec2 vUv;
varying float vI, vEdge;
void main() {
	vec2 q = position.xy;
	vUv = mix( aRect.xy, aRect.zw, q );
	float n = max( uCount, 1.0 );
	// glyph origin in metres: tracking adds space per character, alignment on the tracked width
#ifdef ROWS
	// rows: each row its own copy of the run, offset sideways by the stagger, odd rows scrolling the other way
	float sc = uScroll * ( uRowDir > 0.5 && mod( aRow, 2.0 ) >= 1.0 ? - 1.0 : 1.0 ) + aRow * uStagger * uSize;
#else
	#define sc uScroll
#endif
#ifdef ROWSCALE
	// scaled rows: every row its own size and baseline, a marquee loop of its own run (odd rows the second colour)
	float rs = aRowInfo.x, rn = max( aRowInfo.w, 1.0 ), rl = ( aRowInfo.z + uTrack * ( rn - 1.0 ) ) * uSize * rs;
	n = rn; // the reveal runs along each row's own characters
	float xg = ( aBox.x + uTrack * aIdx ) * uSize * rs;
	if ( uBlockW > 0.0 ) { xg = xg * uBlockW * uSize / rl - uAlign * uBlockW * uSize + sc; rl = uBlockW * uSize; } // a block: justified, slides whole (no wrap)
	else xg = mod( xg + sc, rl ) - uAlign * rl;
	vEdge = uEdge > 0.0 ? smoothstep( 0.0, uEdge, xg / rl + uAlign ) * smoothstep( 1.0, 1.0 - uEdge, xg / rl + uAlign ) : 1.0;
	float x = xg + q.x * aBox.z * uSize * rs;
	float y = ( aBox.y + q.y * aBox.w ) * uSize * rs + aRowInfo.y * uSize;
	vRowC = mod( aRow, 2.0 );
#else
	float xg = ( aBox.x + uTrack * aIdx - uAlign * ( uLineW + uTrack * ( n - 1.0 ) ) ) * uSize;
	vEdge = 1.0;
	if ( uLoop > 0.0 ) { // marquee on a closed loop (cylinder / ribbon length): whole glyphs wrap
		xg = mod( xg + uAlign * ( uLineW + uTrack * ( n - 1.0 ) ) * uSize + sc, uLoop );
		if ( uShape < 0.5 ) { xg -= uAlign * uLoop; vEdge = smoothstep( 0.0, 0.06, xg / uLoop + uAlign ) * smoothstep( 1.0, 0.94, xg / uLoop + uAlign ); }
	} else xg += sc;
	float x = xg + q.x * aBox.z * uSize;
	float y = ( aBox.y + q.y * aBox.w ) * uSize;
#ifdef ROWS
	y += ( aRow - uRowCentre ) * uRowGap * uSize;
#endif
#endif
	float z = 0.0;
	float h = fract( sin( aIdx * 12.9898 + floor( uTime * 9.0 ) * 78.233 ) * 43758.5453 );
	y += uJitter * ( h - 0.5 ) * uSize;
	y += uWave.x * sin( x * uWave.y + uTime * uWave.z + uWave.w );
	z += uWaveZ.x * sin( x * uWaveZ.y + uTime * uWaveZ.z + uWaveZ.w );
	float a = uTwist * x + uTwistPhase; // twist about the line's cap-height centre
	vec2 yz = vec2( y - uYc, z );
	yz = vec2( yz.x * cos( a ) - yz.y * sin( a ), yz.x * sin( a ) + yz.y * cos( a ) );
	y = yz.x + uYc;
	z = yz.y;
	vec2 d = vec2( x, y ) - uBulge.xy; // fisheye bulge: pushed out from a point and toward the viewer
	float fb = exp( - dot( d, d ) / max( uBulge.z * uBulge.z, 1e-6 ) ) * uBulge.w;
	x += d.x * fb;
	y += d.y * fb;
	z += fb * uBulge.z * 0.35;
	vec3 p;
	if ( uShape < 0.5 ) p = vec3( x, y, z );
	else if ( uShape < 1.5 ) { float ang = x / uRadius; float r = uRadius + z; p = vec3( sin( ang ) * r, y, cos( ang ) * r ); }
	else {
#ifdef RIBBON
		float s = clamp( x / uRibbonLen, 0.0, 1.0 ) * ${ RIBBON_N - 1 }.0;
		int i = int( min( floor( s ), ${ RIBBON_N - 2 }.0 ) );
		float f = s - float( i );
		vec3 P = mix( uRP[ i ], uRP[ i + 1 ], f ), N = normalize( mix( uRN[ i ], uRN[ i + 1 ], f ) ), B = normalize( mix( uRB[ i ], uRB[ i + 1 ], f ) );
		p = P + N * y + B * z;
#else
		p = vec3( x, y, z );
#endif
	}
	vI = aIdx / max( n - 1.0, 1.0 );
	gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
}`;
const FRAG = /* glsl */`
uniform sampler2D uAtlas;
uniform vec3 uColor;
uniform float uOpacity, uFill, uStroke, uReveal, uGain;
varying vec2 vUv;
varying float vI, vEdge;
#ifdef ROWSCALE
uniform vec3 uColor2; // scaled rows: odd rows
varying float vRowC;
#endif
float bayer4( vec2 p ) {
	ivec2 i = ivec2( mod( p, 4.0 ) );
	int k = i.x + i.y * 4;
	float m[ 16 ] = float[]( 0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0 );
	return ( m[ k ] + 0.5 ) / 16.0;
}
void main() {
	if ( vI > uReveal + 1e-4 ) discard;
	float d = texture2D( uAtlas, vUv ).r;
	float a = max( step( 0.5, d ) * uFill, uStroke > 0.0 ? 1.0 - step( uStroke, abs( d - 0.5 ) ) : 0.0 );
	if ( a < 0.5 ) discard;
	if ( uOpacity * vEdge < bayer4( gl_FragCoord.xy ) ) discard; // screen-door fade, PS2 style
#ifdef ROWSCALE
	gl_FragColor = vec4( mix( uColor, uColor2, step( 0.5, vRowC ) ) * uGain, 1.0 );
#else
	gl_FragColor = vec4( uColor * uGain, 1.0 );
#endif
}`;

// ------------------------------------------------------------------------------------------------ lines
const QUAD = ( () => { // a unit glyph quad, 0..1, subdivided so it can bend
	const g = new THREE.PlaneGeometry( 1, 1, 6, 4 );
	g.translate( 0.5, 0.5, 0 );
	return g;
} )();

// opts: text, font ('display' | 'mono'), size (metres per em), shape ('plane' | 'cylinder' | 'ribbon'), radius,
// repeat (cylinder: copies around the ring; ribbon: copies along it), color, fill (0 / 1), stroke (SDF units, 0 = none),
// align (0 left .. 1 right), rows (> 1: the run tiled in rows, centred on the line; rowGap and stagger in em,
// alternate: odd rows scroll the other way), rowPattern (rows of mixed sizes: a list of scales, or [scale, extra
// tracking em] pairs, repeated over the rows; rowGap is then in em of the row below, and rowColors [even, odd] alternates the
// colour row by row), wordGap (× the font's space width; default 1), paragraph (a text block: { width, leading,
// justify, tracking } in em, see layoutParagraph); everything animatable is a uniform in line.U
export function createLine( atlas, opts ) {
	const o = { font: 'display', size: 1, shape: 'plane', radius: 10, repeat: 1, color: '#000000', fill: 1, stroke: 0, align: 0.5, ...opts };
	const ribbon = o.shape === 'ribbon';
	const U = {
		uAtlas: { value: atlas.texture }, uSize: { value: o.size }, uLineW: { value: 0 }, uCount: { value: 0 }, uAlign: { value: o.align },
		uTrack: { value: 0 }, uShape: { value: { plane: 0, cylinder: 1, ribbon: 2 }[ o.shape ] }, uRadius: { value: o.radius },
		uScroll: { value: 0 }, uLoop: { value: 0 }, uTime: { value: 0 }, uJitter: { value: 0 }, uTwist: { value: 0 }, uTwistPhase: { value: 0 },
		uYc: { value: 0.36 * o.size }, uWave: { value: new THREE.Vector4() }, uWaveZ: { value: new THREE.Vector4() },
		uBulge: { value: new THREE.Vector4( 0, 0, 1, 0 ) },
		uColor: { value: new THREE.Color( o.color ) }, uOpacity: { value: 1 }, uFill: { value: o.fill }, uStroke: { value: o.stroke },
		uReveal: { value: 1 }, uGain: { value: 1 },
	};
	if ( ribbon ) {
		U.uRP = { value: Array.from( { length: RIBBON_N }, () => new THREE.Vector3() ) };
		U.uRN = { value: Array.from( { length: RIBBON_N }, () => new THREE.Vector3( 1, 0, 0 ) ) };
		U.uRB = { value: Array.from( { length: RIBBON_N }, () => new THREE.Vector3( 0, 0, 1 ) ) };
		U.uRibbonLen = { value: 1 };
	}
	const PARA = o.paragraph ? layoutParagraph( atlas, o ) : null;
	const rows = PARA ? PARA.rows : Math.max( 1, Math.round( o.rows ?? 1 ) );
	const PAT = ! PARA && rows > 1 && o.rowPattern?.length ? o.rowPattern.map( ( e ) => ( Array.isArray( e ) ? { s: e[ 0 ], t: e[ 1 ] ?? 0 }
		: typeof e === 'object' ? { s: e.scale ?? 1, t: e.track ?? 0, texts: e.texts } : { s: e, t: 0 } ) ) : null;
	if ( rows > 1 ) Object.assign( U, { uRowCentre: { value: ( rows - 1 ) / 2 }, uRowGap: { value: PARA ? PARA.leading : o.rowGap ?? 1.2 }, uStagger: { value: PARA ? 0 : o.stagger ?? 0 }, uRowDir: { value: ! PARA && o.alternate ? 1 : 0 } } );
	U.uColor.value.setStyle( PAT ? o.rowColors?.[ 0 ] ?? o.color : o.color, THREE.LinearSRGBColorSpace ); // display values, as the PS2 shaders use them
	if ( PAT ) Object.assign( U, { uColor2: { value: new THREE.Color().setStyle( o.rowColors?.[ 1 ] ?? o.color, THREE.LinearSRGBColorSpace ) },
		uBlockW: { value: o.width ?? 0 }, uEdge: { value: o.edgeFade ?? ( o.width ? 0 : 0.06 ) } } );
	const defines = {};
	if ( ribbon ) defines.RIBBON = '';
	if ( rows > 1 ) defines.ROWS = '';
	if ( PAT ) defines.ROWSCALE = '';
	const material = new THREE.ShaderMaterial( { uniforms: U, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, defines } );
	const full = PARA ? o.text : Array( o.repeat ).fill( o.text ).join( '' );
	const chars = [ ...full ];
	let slots = []; // per glyph instance: char index, pen x, advance (layout of the real text)
	let pen = 0;
	const gap = ( ch ) => ( o.wordGap !== undefined && ! ch.trim() ? o.wordGap : 1 );
	const rowInfo = []; // scaled rows: [ scale, baseline (em), run width (em), characters ]
	if ( PARA ) ( { slots, width: pen } = PARA );
	else if ( PAT ) { // every row its own size: small rows carry more text, so they still span the run
		const widthOf = ( cs, t = 0 ) => [ ...cs ].reduce( ( w, ch ) => w + atlas.advance( o.font, ch ) * gap( ch ) + t, 0 );
		const runW = o.width ?? widthOf( full ); // a block (width, em): every row cut to it and justified in the shader
		const sep = o.rowSep ?? ' · ';
		const used = new Map(); // rows with their own lines (texts): each starts further along its list than the last
		let y = 0;
		for ( let r = 0; r < rows; r ++ ) {
			const { s, t, texts } = PAT[ r % PAT.length ];
			if ( r > 0 ) y += ( o.rowGap ?? 1.2 ) * rowInfo[ r - 1 ][ 0 ]; // baseline to baseline: the row below's size sets the step
			let rowChars;
			if ( texts?.length ) { // the lines in turn, from a different one each row, until the row spans the run
				const k = used.get( texts ) ?? 0;
				used.set( texts, k + 1 );
				const n = texts.length, step = n % 3 ? 3 : n % 7 ? 7 : 1;
				rowChars = [];
				for ( let j = 0, w = 0; w * s < runW * ( o.width ? 1.6 : 1 ) || j < 1; j ++ ) {
					const run = [ ...( texts[ ( k * step + j ) % n ] + sep ) ];
					rowChars.push( ...run );
					w += widthOf( run, t );
				}
				if ( o.width ) for ( let m = 0, cut; m < k % 3; m ++ ) { // a block: start a word or two in, so the rows don't line up
					cut = rowChars.indexOf( ' ' );
					if ( cut >= 0 ) rowChars = rowChars.slice( cut + 1 );
				}
			} else rowChars = [ ...Array( o.width ? Math.ceil( runW / ( s * widthOf( o.text, t ) ) ) + 1 : Math.max( 1, Math.round( o.repeat / s ) ) ).fill( o.text ).join( '' ) ];
			if ( o.width ) { // cut at the block's width, on a word (lines) or whole runs (o.text), nothing left hanging at the end
				let w = 0, end = 0;
				for ( const ch of rowChars ) { w += ( atlas.advance( o.font, ch ) * gap( ch ) + t ) * s; if ( w > runW ) break; end ++; }
				if ( ! texts?.length ) { const unit = [ ...o.text ].length; end = Math.max( unit, Math.floor( end / unit ) * unit ); }
				else if ( end < rowChars.length && rowChars[ end ].trim() ) { const sp = rowChars.lastIndexOf( ' ', end ); if ( sp > end * 0.6 ) end = sp; }
				while ( end > 0 && ( ! rowChars[ end - 1 ].trim() || rowChars[ end - 1 ] === '·' ) ) end --;
				rowChars = rowChars.slice( 0, end );
			}
			pen = 0;
			rowChars.forEach( ( ch, i ) => {
				const adv = atlas.advance( o.font, ch ) * gap( ch );
				if ( ch.trim() ) slots.push( { i, ch, pen, adv, row: r } );
				pen += adv + t;
			} );
			rowInfo.push( [ s, y, pen - t, rowChars.length ] );
		}
		for ( const info of rowInfo ) info[ 1 ] -= y / 2; // centred on the layer's place
	} else for ( let r = 0; r < rows; r ++ ) {
		pen = 0;
		chars.forEach( ( ch, i ) => {
			const adv = atlas.advance( o.font, ch ) * gap( ch );
			if ( ch.trim() ) slots.push( { i, ch, pen, adv, row: r } );
			pen += adv;
		} );
	}
	const geo = new THREE.InstancedBufferGeometry();
	geo.index = QUAD.index;
	geo.setAttribute( 'position', QUAD.getAttribute( 'position' ) );
	const glyphCount = slots.length;
	const aRect = new THREE.InstancedBufferAttribute( new Float32Array( glyphCount * 4 ), 4 );
	const aBox = new THREE.InstancedBufferAttribute( new Float32Array( glyphCount * 4 ), 4 );
	const aIdx = new THREE.InstancedBufferAttribute( new Float32Array( glyphCount ), 1 );
	geo.setAttribute( 'aRect', aRect );
	geo.setAttribute( 'aBox', aBox );
	geo.setAttribute( 'aIdx', aIdx );
	const aRow = rows > 1 ? new THREE.InstancedBufferAttribute( new Float32Array( glyphCount ), 1 ) : null;
	if ( aRow ) geo.setAttribute( 'aRow', aRow );
	const aRowInfo = PAT ? new THREE.InstancedBufferAttribute( new Float32Array( glyphCount * 4 ), 4 ) : null;
	if ( aRowInfo ) { geo.setAttribute( 'aRowInfo', aRowInfo ); slots.forEach( ( s, k ) => aRowInfo.setXYZW( k, ...rowInfo[ s.row ] ) ); }
	geo.instanceCount = glyphCount;
	const mesh = new THREE.Mesh( geo, material );
	mesh.frustumCulled = false; // the vertex shader moves everything
	mesh.name = 'story_type_' + ( o.name ?? o.text.slice( 0, 12 ) );
	U.uLineW.value = pen;
	U.uCount.value = PARA ? 1 : chars.length; // a paragraph's tracking is in its layout: the uniform has no effect on it
	const shown = slots.map( ( s ) => s.ch );
	function write( k, ch ) { // glyph ch in slot k, centred in the slot's advance (scramble keeps the layout)
		const s = slots[ k ], g = atlas.glyph( o.font, ch ) ?? atlas.glyph( o.font, s.ch );
		const dx = ( s.adv - g.adv ) / 2;
		aRect.setXYZW( k, ...g.uv );
		aBox.setXYZW( k, s.pen + dx + g.x0, g.y0, g.w, g.h );
		shown[ k ] = ch;
	}
	slots.forEach( ( s, k ) => { aIdx.setX( k, PARA ? 0 : s.i ); aRow?.setX( k, s.row ); write( k, s.ch ); } );
	const lengthM = () => pen * o.size + U.uTrack.value * ( chars.length - 1 ) * o.size;
	const api = {
		mesh, U, opts: o, slots, lengthM,
		// characters to swap: scramble in 0..1 (share of glyphs replaced), seed changes the picks; reveal 0..1 keeps the
		// first share of the line true and scrambles the rest (decode)
		scramble( amount, seed, decode = 1 ) {
			let changed = false;
			slots.forEach( ( s, k ) => {
				const r = fract( Math.sin( ( s.i + 1 ) * 91.17 + seed * 12.73 ) * 43758.5453 );
				const decoded = s.i / Math.max( chars.length - 1, 1 ) <= decode;
				const ch = ! decoded || r < amount ? SCRAMBLE[ Math.floor( fract( r * 977.31 + seed * 0.37 ) * SCRAMBLE.length ) ] : s.ch;
				if ( shown[ k ] !== ch ) { write( k, ch ); changed = true; }
			} );
			if ( changed ) { aRect.needsUpdate = true; aBox.needsUpdate = true; }
		},
		// ribbon: points (Vector3, local space), evenly resampled into RIBBON_N frames (parallel transport from `side`)
		setCurve( curve, side = new THREE.Vector3( 0, 0, 1 ) ) {
			const pts = curve.getSpacedPoints( RIBBON_N - 1 );
			let B = side.clone();
			for ( let i = 0; i < RIBBON_N; i ++ ) {
				const T = curve.getTangentAt( i / ( RIBBON_N - 1 ) );
				const N = B.clone().cross( T ).normalize(); // glyph "up" across the ribbon
				B = T.clone().cross( N ).normalize();
				U.uRP.value[ i ].copy( pts[ i ] );
				U.uRN.value[ i ].copy( N );
				U.uRB.value[ i ].copy( B );
			}
			U.uRibbonLen.value = curve.getLength();
		},
	};
	return api;
}

// a paragraph block: words wrapped greedily to `width` em, rows `leading` em apart (baseline to baseline), `tracking`
// em after every character, word gaps = the font's space × wordGap; `justify`: every row but the last stretches its
// word gaps to the full width (else ragged right). Row 0 of the slots is the bottom row (the shader's rows count up).
function layoutParagraph( atlas, o ) {
	const { width = 30, leading = 1.3, justify = false, tracking = 0 } = o.paragraph;
	const adv = ( ch ) => atlas.advance( o.font, ch ) + tracking;
	const space = atlas.advance( o.font, ' ' ) * ( o.wordGap ?? 1 ) + tracking;
	const words = [];
	let i = 0;
	for ( const m of o.text.matchAll( /\S+/g ) ) { // i: the word's first character index (code points, as `chars`)
		i += [ ...o.text.slice( words.length ? words.at( - 1 ).end : 0, m.index ) ].length;
		const w = [ ...m[ 0 ] ];
		words.push( { w, i, end: m.index + m[ 0 ].length, l: w.reduce( ( s, c ) => s + adv( c ), 0 ) - tracking } );
		i += w.length;
	}
	const lines = [];
	let cur = [], cw = 0;
	for ( const wd of words ) {
		if ( cur.length && cw + space + wd.l > width ) { lines.push( { words: cur, w: cw } ); cur = []; cw = 0; }
		cw += ( cur.length ? space : 0 ) + wd.l;
		cur.push( wd );
	}
	if ( cur.length ) lines.push( { words: cur, w: cw } );
	const slots = [];
	lines.forEach( ( ln, r ) => {
		const stretch = justify && r < lines.length - 1 && ln.words.length > 1 ? ( width - ln.w ) / ( ln.words.length - 1 ) : 0;
		let pen = 0;
		for ( const wd of ln.words ) {
			wd.w.forEach( ( ch, j ) => { slots.push( { i: wd.i + j, ch, pen, adv: atlas.advance( o.font, ch ), row: lines.length - 1 - r } ); pen += adv( ch ); } );
			pen += space - tracking + stretch;
		}
	} );
	return { slots, rows: lines.length, width, leading };
}
const fract = ( x ) => x - Math.floor( x );
