// The story as a film, frame-exact: story.html?film=1&hud=0 (no HUD, no scroll hint, no progress rule, no scrollbar),
// the position stepped from 0 to 1 on a fixed schedule while every clock advances 1/30 s per frame in real time
// (app.step; clocks start at ?t=0, so two runs give the same frames). Each beat eases from its start to its resting
// point (the middle), holds, and eases on to its end; the last beat eases straight through to its end, where the end
// card has finished decoding, and holds there. Cuts stay cuts; glides read as camera moves (they happen where the beat
// ends). Frames are 1440 x 1080 JPEGs: the 4:3 PS2 picture fills them.
//   node tools/shoot_story_film.mjs <out dir> [flags]
// Flags: --speed <x> (how fast the moves run: a beat of weight 1 takes 5 s / x to cross, default 1.4),
//   --hold <s> (on each resting point, default 0.8), --endhold <s> (on the settled end card, default 2),
//   --span <f> (show only the middle fraction f of each beat, default 1: the jumps between are cuts; a beat still runs
//   to its end where the next glides / whips in, and from its start where it is glided / whipped into),
//   --min <s> (each beat at least this long on screen: the rest goes to its hold), --open <beat>:<s> (start with s
//   seconds on that beat's resting point: the first frame is the thumbnail on X), --window <beat>:<lo>-<hi>[:<min s>]
//   (repeatable: that beat shows exactly u = lo..hi, resting at the middle; e.g. after a decode has resolved),
//   --hud (keep the HUD labels), --query <extra> (more URL parameters, e.g. "&s05=b"), --fps <n> (default 30).
// Defaults give 1356 frames, 45.2 s. Writes film.json (frames, seconds, the timing, each beat's resting frame).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const require = createRequire( join( process.env.NODE_MODULES || join( web, 'node_modules' ), 'x.js' ) );
const puppeteer = require( 'puppeteer-core' );
const args = process.argv.slice( 2 ), flag = ( k, d ) => { const i = args.indexOf( k ); return i < 0 ? d : args[ i + 1 ]; };
const out = resolve( args[ 0 ] );
const SPEED = Number( flag( '--speed', 1.4 ) ), HOLD = Number( flag( '--hold', 0.8 ) ), END = Number( flag( '--endhold', 2 ) ), FPS = Number( flag( '--fps', 30 ) );
const SPAN = Number( flag( '--span', 1 ) ), MIN = Number( flag( '--min', 0 ) ), [ OPEN_BEAT, OPEN_S ] = flag( '--open', '0:0' ).split( ':' ).map( Number );
const WINDOWS = new Map( args.flatMap( ( a, i ) => ( a === '--window' ? [ args[ i + 1 ] ] : [] ) ).map( ( w ) => {
	const [ b, range, min ] = w.split( ':' ), [ lo, hi ] = range.split( '-' ).map( Number );
	return [ Number( b ) - 1, { lo, hi, min: min === undefined ? null : Number( min ) } ];
} ) );
const query = `film=1&t=0${ args.includes( '--hud' ) ? '' : '&hud=0' }${ flag( '--query', '' ) }`;
const TRAVEL = 5 / SPEED; // s for a beat of weight 1, start to end
mkdirSync( out, { recursive: true } );

const browser = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
	userDataDir: join( tmpdir(), 'pu3js_chrome_profile' ),
	args: [ '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars' ] } );
const page = await browser.newPage();
await page.setViewport( { width: 1440, height: 1080, deviceScaleFactor: 1 } );
const errors = [];
page.on( 'console', ( m ) => { if ( m.type() === 'error' || m.type() === 'warn' ) errors.push( m.text() ); } );
page.on( 'pageerror', ( e ) => errors.push( e.message ) );
page.on( 'requestfailed', ( r ) => errors.push( 'failed ' + r.url() ) );
await page.goto( `http://localhost:5178/story.html?${ query }`, { waitUntil: 'load', timeout: 180000 } );
await page.waitForFunction( () => window.__story?.readyMs, { timeout: 180000, polling: 100 } );
const { starts, total, weights, labels, ins } = await page.evaluate( () => {
	const e = window.__story.engine;
	return { starts: e.starts(), total: e.total(), weights: e.beats.map( ( b ) => b.weight ?? 1 ), labels: window.__story.beats.map( ( b ) => b.label ),
		ins: e.beats.map( ( b ) => b.in?.type ?? 'cut' ) };
} );

// the schedule: [ seconds, from position, to position ] segments (positions in beat units), eased in and out
const ease = ( x ) => x * x * x * ( x * ( x * 6 - 15 ) + 10 ); // smootherstep: still at both ends
const segs = [], rests = [];
const smooth = ( i ) => i < starts.length && ins[ i ] !== 'cut'; // beat i is glided / whipped into
if ( OPEN_BEAT ) segs.push( [ OPEN_S, starts[ OPEN_BEAT - 1 ] + weights[ OPEN_BEAT - 1 ] / 2, starts[ OPEN_BEAT - 1 ] + weights[ OPEN_BEAT - 1 ] / 2 ] );
let t = OPEN_BEAT ? OPEN_S : 0;
starts.forEach( ( s, i ) => {
	const w = weights[ i ], last = i === starts.length - 1, win = WINDOWS.get( i );
	const lo = s + w * ( win ? win.lo : smooth( i ) ? 0 : ( 1 - SPAN ) / 2 ), hi = s + w * ( win ? win.hi : last || smooth( i + 1 ) ? 1 : ( 1 + SPAN ) / 2 );
	const mid = win ? ( lo + hi ) / 2 : s + w / 2;
	if ( last ) { // the end card: straight to its end, then hold it settled
		segs.push( [ TRAVEL * ( hi - lo ), lo, hi ], [ END, hi, hi ] );
		rests.push( { beat: i + 1, label: labels[ i ], frame: Math.round( ( t + TRAVEL * ( hi - lo ) + END / 2 ) * FPS ) } );
		return;
	}
	const hold = Math.max( HOLD, ( win?.min ?? MIN ) - TRAVEL * ( hi - lo ) );
	segs.push( [ TRAVEL * ( mid - lo ), lo, mid ], [ hold, mid, mid ], [ TRAVEL * ( hi - mid ), mid, hi ] );
	rests.push( { beat: i + 1, label: labels[ i ], frame: Math.round( ( t + TRAVEL * ( mid - lo ) + hold / 2 ) * FPS ), seconds: TRAVEL * ( hi - lo ) + hold } );
	t += TRAVEL * ( hi - lo ) + hold;
} );
const pos = []; // one position per frame
for ( const [ d, a, b ] of segs ) { const n = Math.round( d * FPS ); for ( let k = 0; k < n; k ++ ) pos.push( a + ( b - a ) * ease( k / n ) ); }
pos.push( total );

await page.evaluate( () => window.__story.setProgress( 0 ) );
for ( let i = 0; i < pos.length; i ++ ) {
	await page.evaluate( ( p, dt ) => { window.__story.setProgress( p ); window.__app.step( dt ); }, pos[ i ] / total, 1 / FPS );
	await page.screenshot( { path: join( out, `f${ String( i ).padStart( 5, '0' ) }.jpg` ), type: 'jpeg', quality: 95 } );
}
await browser.close();
const info = { frames: pos.length, fps: FPS, seconds: pos.length / FPS, speed: SPEED, travel: TRAVEL, hold: HOLD, endHold: END, span: SPAN, min: MIN,
	open: OPEN_BEAT ? { beat: OPEN_BEAT, seconds: OPEN_S } : null, windows: Object.fromEntries( [ ...WINDOWS ].map( ( [ i, v ] ) => [ i + 1, v ] ) ), rests, errors, query };
writeFileSync( join( out, 'film.json' ), JSON.stringify( info, null, '\t' ) );
console.log( 'FILM_OK', out, pos.length, 'frames', ( pos.length / FPS ).toFixed( 2 ), 's', 'errors', errors.length, errors.slice( 0, 5 ).join( ' | ' ) );
