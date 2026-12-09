// story.html: a scroll story on top of the main scene (main.js runs unchanged underneath: characters, jelly, sky,
// PS2 / Modern / ASCII). Everything the story shows comes from data: story_scene.json (beats, camera rigs, transitions,
// character states, text layers; interpreted by story_core.js), story_copy.json (every string) and story_theatre.json
// (the Theatre.js sheet: keyframed overrides on top of the scene, neutral by default; story_theatre.js). Scroll
// position -> Theatre sequence position (in beats) -> one frame. Seek-safe: everything the story drives is a pure
// function of the position (the characters' float and the jelly loop keep their own clocks; ?t=<s> freezes those).
// ?edit opens the Theatre editor over it (story_editor.js: dev only, not in the public build). See STORY.md.
import './main.js';
import { buildAtlas, SCRAMBLE } from './story_type.js';
import { loadFonts } from './story_fonts.js';
import { createStory, explainerText } from './story_core.js';
import { createStoryTheatre } from './story_theatre.js';
import { syncBeats } from './story_theatre_state.js';

const app = window.__app;
const query = new URLSearchParams( location.search );
const EDIT = query.has( 'edit' ) && [ 'localhost', '127.0.0.1' ].includes( location.hostname ); // the editor never loads on a public host
const REDUCED = query.get( 'motion' ) === 'reduced' || ( query.get( 'motion' ) !== 'full' && matchMedia( '(prefers-reduced-motion: reduce)' ).matches );
const MOBILE = query.has( 'mobile' ) ? query.get( 'mobile' ) !== '0' : Math.min( innerWidth, innerHeight ) < 600;
const FILL = MOBILE || query.get( 'frame' ) === 'full'; // fill the window instead of the 4:3 PS2 picture
// ?film=1: the story as a film (tools/shoot_story_film.mjs): no scroll hint, progress rule or scrollbar; ?hud=0: no HUD at all
document.documentElement.classList.toggle( 'film', query.get( 'film' ) === '1' );
document.documentElement.classList.toggle( 'no-hud', query.get( 'hud' ) === '0' );
const FREEZE = query.has( 't' ) ? Number( query.get( 't' ) ) || 0 : null;
const VH_PER_BEAT = MOBILE ? 110 : 130;
history.scrollRestoration = 'manual';
const clamp01 = ( x ) => Math.min( 1, Math.max( 0, x ) );

// ------------------------------------------------------------------------------------------------ data + DOM (before the scene is ready)
const json = ( url ) => fetch( url, { cache: 'no-cache' } ).then( ( r ) => r.json() );
let [ copy, sceneData, theatreFile, explainer ] = await Promise.all( [ json( './story_copy.json' ), json( './story_scene.json' ), json( './story_theatre.json' ), json( './explainer_copy.json' ) ] );
const imported = EDIT && sessionStorage.getItem( 'story-import' ); // the editor's "import JSON": a bundle to edit (Save writes it)
if ( imported ) { sessionStorage.removeItem( 'story-import' ); ( { scene: sceneData, copy, theatre: theatreFile } = JSON.parse( imported ) ); }
const N = sceneData.beats.length;
for ( const [ k, v ] of query ) if ( k.startsWith( 'line.' ) ) copy.lines[ k.slice( 5 ) ] = v; // preview a copy line: ?line.emoticon=%3E.%3C
const $ = ( id ) => document.getElementById( id );
$( 'loading-title' ).textContent = copy.loading;
$( 'hud-title' ).textContent = copy.title;
$( 'hint' ).textContent = copy.scrollHint;
$( 'end' ).innerHTML = copy.endCard.lines.map( esc ).join( '<br>' );
const weights = sceneData.beats.reduce( ( a, b ) => a + ( b.weight ?? 1 ), 0 );
$( 'track' ).style.height = EDIT ? '0' : `${ weights * VH_PER_BEAT + 100 }vh`;
if ( REDUCED ) $( 'hint' ).classList.remove( 'blink' );
function esc( s ) { return String( s ).replace( /[&<>"]/g, ( c ) => ( { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } )[ c ] ); }

// the glyph atlas is built while the models download, once the self-hosted faces are in (story_scene.json "fonts")
const fonts = await loadFonts( sceneData.fonts, query );
const paragraphs = sceneData.layers.filter( ( l ) => l.explainer ).map( ( l ) => explainerText( explainer, l.explainer ) ).join( '' );
const atlas = buildAtlas( Object.values( copy.lines ).join( '' ) + paragraphs + SCRAMBLE + '0123456789·♥' );

await app.ready;
const { renderer, S, controls } = app.internals();
renderer.domElement.setAttribute( 'aria-hidden', 'true' );

// ------------------------------------------------------------------------------------------------ the look (story_scene.json "look": the main page's settings)
const L0 = sceneData.look;
if ( ! query.has( 'sky' ) ) await app.sky( L0.sky.id, L0.sky.color );
const ps2Look = { ...L0.ps2, interlace: REDUCED ? 'scanlines' : L0.ps2.interlace, ...( FILL ? { aspect43: false, resolution: '448 lines, fill window' } : {} ) };
// the characters' material + its post grade: story_scene.json look.mat / look.s3post, unless the URL says (?mat=original, ?s3post=0);
// look.s3exposure (EV) / s3gain / s3bloom / s3grain: the story's own values for silver3's grade (?s3exposure= etc. try others)
const mat = [ 'original', 'silver3' ].includes( query.get( 'mat' ) ) ? query.get( 'mat' ) : L0.mat ?? 'original';
const s3post = query.has( 's3post' ) ? query.get( 's3post' ) === '1' : !! L0.s3post;
const s3num = ( k ) => ( Number.isFinite( Number.parseFloat( query.get( k ) ) ) ? Number( query.get( k ) ) : L0[ k ] );
app.set( {
	ps2: ps2Look, mat,
	sealerClip: L0.sealerClip, sealerSpeed: L0.sealerSpeed, tint: L0.tint, lensColour: L0.lensColour,
	exposure: L0.exposure, toneMapping: L0.toneMapping, envIntensity: L0.envIntensity, lighting: L0.lighting,
	sealerFace: { expression: L0.sealerFace.expression, anim: L0.sealerFace.anim, text: copy.led[ L0.sealerFace.copy ], strength: L0.sealerFace.strength, pulse: L0.sealerFace.pulse },
} );
const s3 = app.silver3.set( Object.fromEntries( [ [ 'post', s3post ], [ 'exposure', s3num( 's3exposure' ) ], [ 'gain', s3num( 's3gain' ) ], [ 'bloomStrength', s3num( 's3bloom' ) ],
	[ 'grain', s3num( 's3grain' ) ] ].filter( ( [ , v ] ) => v !== undefined ) ) );
controls.enabled = false;

// ------------------------------------------------------------------------------------------------ the story + its Theatre sheet
// story_scene.json "variants": the option in use per name (?s05=b tries another)
const variants = Object.fromEntries( Object.entries( sceneData.variants ?? {} ).filter( ( [ k ] ) => k !== '_note' )
	.map( ( [ k, v ] ) => [ k, v.options[ query.get( k ) ] ? query.get( k ) : v.use ] ) );
const engine = createStory( { app, scene: sceneData, copy, explainer, atlas, flags: { REDUCED, MOBILE, variants } } );
engine.setBaseLook( { ...ps2Look, mode: S.mode, exposure: S.exposure, tint: S.tint, sealerClip: S.sealerClip, sealerSpeed: S.sealerSpeed,
	strength: L0.sealerFace.strength, pulse: L0.sealerFace.pulse, sky: S.sky, skyColor: S.skyColor, mat, s3post,
	s3exposure: s3.exposure, s3gain: s3.gain, s3bloom: s3.bloomStrength, s3grain: s3.grain } );
const core = await import( './vendor/theatre/core.js' ); // before studio (the editor), which finds core through it
let editor = null;
if ( EDIT ) {
	try { editor = await import( './story_editor.js' ); } catch ( e ) {
		$( 'status' ).textContent = 'the editor is not part of this build';
		console.warn( 'story editor unavailable:', e.message );
	}
	await editor?.boot();
}
const theatre = await createStoryTheatre( core, { state: syncBeats( theatreFile, sceneData ), layerIds: engine.LAYERS.map( ( l ) => l.id ) } );

// ------------------------------------------------------------------------------------------------ DOM overlay
const capK = $( 'cap-k' ), capT = $( 'cap-t' ), hudBeat = $( 'hud-beat' ), bar = $( 'bar' ).firstElementChild;
const hint = $( 'hint' ), end = $( 'end' ), cap = $( 'cap' ), root = document.documentElement.style;
const beatCopy = ( i ) => copy.beats[ engine.beats[ i ]?.id ] ?? {};
// the beat label: an en space either side of the separator gives the "·" and the brackets air at HUD size
const beatLabel = ( i, mm ) => `[${ String( i + 1 ).padStart( 2, '0' ) }]\u2002${ mm ?? engine.lensOf( engine.beats[ i ] ) }MM\u2002·\u2002${ beatCopy( i ).label ?? '' }`;
// the HUD's look (story_scene.json "hud"): tracking, colours per beat (the bars round the 4:3 frame stay black); its
// faces are the story's own (story_scene.json "fonts")
const HUD = sceneData.hud ?? {};
root.setProperty( '--hud-display', fonts.display.stack );
root.setProperty( '--hud-mono', fonts.mono.stack );
root.setProperty( '--hud-weight', fonts.mono.hud );
root.setProperty( '--trd', ( HUD.labelTracking ?? 0 ) + 'em' );
root.setProperty( '--trm', ( HUD.captionTracking ?? 0 ) + 'em' );
root.setProperty( '--scan', HUD.scanlines ?? 0 );
let shownScheme = null;
function hudScheme( i ) {
	const name = HUD.beats?.[ engine.beats[ i ]?.id ] ?? HUD.scheme, s = HUD.schemes?.[ name ];
	if ( ! s || name === shownScheme ) return;
	shownScheme = name;
	root.setProperty( '--hud-type', s.type );
	root.setProperty( '--hud-alt', s.alt );
}
let shownBeat = - 1;
function updateDom( i, x, p, mm = null ) { // mm: the lens when Theatre keys the camera (else the beat's own)
	const n = engine.beats.length;
	if ( i + ':' + mm !== shownBeat ) {
		shownBeat = i + ':' + mm;
		capK.textContent = beatLabel( i, mm );
		capT.textContent = beatCopy( i ).caption ?? '';
		hudBeat.textContent = `${ String( i + 1 ).padStart( 2, '0' ) }/${ n }`;
		hudScheme( i );
	}
	bar.style.width = ( p * 100 ).toFixed( 2 ) + '%';
	hint.classList.toggle( 'off', x > 0.3 || EDIT );
	end.classList.toggle( 'off', x < n - 0.7 );
	cap.classList.toggle( 'off', x >= n - 0.7 && MOBILE );
}
function layoutFrame() { // the overlay sits on the 4:3 PS2 picture (black pillar / letterbox) or the whole window
	const w = innerWidth, h = innerHeight, four3 = S.mode === 'PS2' && ! FILL;
	let fw = w, fh = h;
	if ( four3 ) { if ( w / h > 4 / 3 ) fw = h * 4 / 3; else fh = w * 3 / 4; }
	const fx = ( w - fw ) / 2, fy = ( h - fh ) / 2, line = fh / 448, base = Math.min( fw, fh ), sz = HUD.size ?? {};
	const px = ( k, d ) => Math.max( HUD.minPx?.[ k ] ?? 0, Math.round( base * ( sz[ k ] ?? d ) ) ) + 'px'; // whole pixels, never below hud.minPx
	Object.entries( { '--fx': fx + 'px', '--fy': fy + 'px', '--fw': fw + 'px', '--fh': fh + 'px', '--line': line + 'px',
		'--m': Math.round( base * ( sz.margin ?? 0.026 ) / line ) * line + 'px', // the margin on whole PS2 lines
		'--fs-title': px( 'title', 0.032 ), '--fs-label': px( 'label', 0.027 ), '--fs-cap': px( 'caption', 0.019 ), '--fs-end': px( 'end', 0.019 ) } )
		.forEach( ( [ k, v ] ) => root.setProperty( k, v ) );
}
addEventListener( 'resize', layoutFrame );
layoutFrame();
// the copy as plain text for screen readers (the overlay itself is aria-hidden)
{
	const inBeat = ( i ) => engine.LAYERS.filter( ( l ) => engine.absWindows( l.def ).some( ( [ a, b ] ) => a < i + 1 && b > i ) ).map( ( l ) => l.text.trim() );
	$( 'sr' ).innerHTML = `<h1>${ esc( copy.title ) }</h1><p>${ esc( copy.subtitle ) }</p>` + engine.beats.map( ( b, i ) =>
		`<section><h2>${ i + 1 }. ${ esc( copy.beats[ b.id ]?.label ?? b.id ) }</h2><p>${ esc( copy.beats[ b.id ]?.caption ?? '' ) }</p><p>On screen: ${ [ ...new Set( inBeat( i ) ) ].map( esc ).join( ' / ' ) }</p></section>` ).join( '' ) +
		`<p>${ copy.endCard.lines.map( esc ).join( '. ' ) }</p>`;
}

// ------------------------------------------------------------------------------------------------ scroll -> position -> frame
const scrollMax = () => Math.max( 1, document.documentElement.scrollHeight - innerHeight );
let pinned = null; // ?p= / ?beat= / setProgress(): held until the reader scrolls
let shown = 0, wallLast = performance.now(), storyT = FREEZE ?? 0;
const beatMiddle = ( k ) => { const st = engine.starts(), b = engine.beats[ k - 1 ]; return b ? ( st[ k - 1 ] + ( b.weight ?? 1 ) / 2 ) / engine.total() : 0; };
if ( query.has( 'p' ) || query.has( 'beat' ) ) pinned = clamp01( query.has( 'p' ) ? Number( query.get( 'p' ) ) || 0 : beatMiddle( Number( query.get( 'beat' ) ) ) );
const unpin = () => { pinned = null; };
for ( const ev of [ 'wheel', 'touchstart', 'keydown', 'pointerdown' ] ) addEventListener( ev, unpin, { passive: true } );
if ( pinned !== null ) { if ( ! EDIT ) scrollTo( 0, pinned * scrollMax() ); shown = pinned; }
if ( EDIT && pinned !== null ) theatre.sheet.sequence.position = pinned * engine.total();
const target = () => ( pinned ?? clamp01( scrollY / scrollMax() ) );
function frame( dt ) {
	const now = performance.now(), wall = Math.min( ( now - wallLast ) / 1000, 0.1 );
	wallLast = now;
	storyT += dt;
	let loc;
	if ( EDIT ) { // the editor: Theatre's playhead is the position
		loc = engine.locate( theatre.sheet.sequence.position );
		shown = loc.s / engine.total();
	} else {
		const goal = target(); // eased toward the scroll position (wall clock, so it also settles under ?t=)
		shown = REDUCED || pinned !== null || Math.abs( goal - shown ) < 1e-5 ? goal : shown + ( goal - shown ) * ( 1 - Math.exp( - wall * 9 ) );
		loc = engine.locate( shown * engine.total() );
	}
	const ov = theatre.read( EDIT ? undefined : loc.s );
	const shot = engine.update( loc, storyT, ov );
	updateDom( loc.i, loc.x, shown, ov.camera?.rig === 'keys' ? Math.round( ov.camera.lens ) : null );
	editor?.frame( loc, shot, ov );
}
app.beforeRender = frame;

// ------------------------------------------------------------------------------------------------ hooks for the checks (tools/shoot_story*.mjs) and the editor
const R = engine.R;
window.__story = {
	N, get beats() { return engine.beats.map( ( b ) => ( { id: b.id, label: copy.beats[ b.id ]?.label, mm: engine.lensOf( b ) } ) ); },
	atlas: { ms: atlas.ms, size: atlas.size, glyphs: atlas.count }, flags: { REDUCED, MOBILE, FILL, EDIT }, fonts: { display: fonts.display.id, mono: fonts.mono.id },
	engine, theatre, copy, scene: sceneData,
	setProgress( p ) { pinned = clamp01( p ); shown = pinned; if ( EDIT ) theatre.sheet.sequence.position = pinned * engine.total(); else scrollTo( 0, pinned * scrollMax() ); },
	progress: () => shown, beat: () => engine.locate( shown * engine.total() ).i,
	layers: () => engine.LAYERS.filter( ( l ) => l.line.mesh.visible ).map( ( l ) => l.id ),
	// GPU-bound frame time at the current progress: n synchronous frames (story + scene + PS2 post), each read back
	bench( n = 60 ) {
		const gl = renderer.getContext(), px = new Uint8Array( 4 );
		app.step( 1 / 30 );
		gl.readPixels( 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px );
		const t0 = performance.now();
		for ( let k = 0; k < n; k ++ ) { app.step( 1 / 30 ); gl.readPixels( 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px ); }
		const ms = ( performance.now() - t0 ) / n;
		app.resume();
		return { ms, fps: 1000 / ms, stats: app.stats(), width: renderer.domElement.width, height: renderer.domElement.height };
	},
	// where her head, SEALER's LED and the bell land on screen (NDC; |x|,|y| <= 1 is in frame, z > 1 behind)
	project: () => Object.fromEntries( [ 'H', 'L', 'B', 'G' ].map( ( k ) => [ k, R[ k ].clone().project( app.internals().camera ).toArray().map( ( v ) => +v.toFixed( 3 ) ) ] ) ),
	refs: () => Object.fromEntries( Object.entries( R ).map( ( [ k, v ] ) => [ k, v.toArray().map( ( n ) => +n.toFixed( 3 ) ) ] ) ),
};
if ( editor ) await editor.start( { app, engine, theatre, copy, scene: sceneData, atlas, query, fonts } );
$( 'loading' ).remove();
window.__story.readyMs = Math.round( performance.now() ); // navigation start -> story ready (scene loaded, type built)
window.__story.ready = Promise.resolve( true );
