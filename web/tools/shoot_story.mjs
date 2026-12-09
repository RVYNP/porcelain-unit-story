// Headless Chrome checks for story.html (see STORY.md). Run:  //   node tools/shoot_story.mjs [beats] [mobile] [seek] [video] [main]
// Env: URL (default http://localhost:5178/), NODE_MODULES (puppeteer-core), CHROME, VIDEO_FRAMES (600 = 20 s at 30 fps)
// Writes web/checks/story/*.png, web/checks/story_report.json; video frames go to %TEMP%\story_video (ffmpeg after).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const require = createRequire( join( process.env.NODE_MODULES || join( web, 'node_modules' ), 'x.js' ) );
const puppeteer = require( 'puppeteer-core' );
const URL0 = process.env.URL || 'http://localhost:5178/';
const OUT = join( web, 'checks', 'story' );
mkdirSync( OUT, { recursive: true } );
const only = process.argv.slice( 2 );
const want = ( n ) => ! only.length || only.includes( n );
const wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
const reportPath = join( web, 'checks', 'story_report.json' );
const report = existsSync( reportPath ) ? JSON.parse( readFileSync( reportPath, 'utf8' ) ) : {};
report.url = URL0;

const browser = await puppeteer.launch( {
	executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
	headless: true,
	userDataDir: join( tmpdir(), 'pu3js_chrome_profile' ),
	args: [ '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars' ],
} );

async function open( path, { w = 1600, h = 1000, mobile = false, cache = false } = {} ) {
	const page = await browser.newPage();
	await page.setViewport( mobile ? { width: w, height: h, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: w, height: h, deviceScaleFactor: 1 } );
	await page.setCacheEnabled( cache );
	const log = { errors: [], warnings: [], failed: [], requests: 0, bytes: 0 };
	page.on( 'console', ( m ) => {
		if ( m.type() === 'error' ) log.errors.push( m.text() );
		else if ( m.type() === 'warn' || m.type() === 'warning' ) log.warnings.push( m.text() );
	} );
	page.on( 'pageerror', ( e ) => log.errors.push( 'pageerror: ' + e.message ) );
	page.on( 'requestfailed', ( r ) => log.failed.push( r.url() + ' ' + r.failure()?.errorText ) );
	page.on( 'response', ( r ) => { if ( r.status() >= 400 ) log.failed.push( r.url() + ' HTTP ' + r.status() ); } );
	const cdp = await page.createCDPSession();
	await cdp.send( 'Network.enable' );
	cdp.on( 'Network.loadingFinished', ( e ) => { log.requests ++; log.bytes += e.encodedDataLength; } );
	const t = Date.now();
	await page.goto( URL0 + path, { waitUntil: 'load', timeout: 180000 } );
	await page.waitForFunction( () => window.__story?.readyMs, { timeout: 180000, polling: 100 } );
	const readyMs = await page.evaluate( () => window.__story.readyMs );
	return { page, log, readyMs, wallMs: Date.now() - t };
}
// frames under the 30 fps cap; state changes land one frame after the beat change
const settle = ( page, frames = 10 ) => page.evaluate( ( n ) => new Promise( ( r ) => { let i = 0; const f = () => ( ++ i >= n ? r() : requestAnimationFrame( f ) ); requestAnimationFrame( f ); } ), frames );
const STOPS = Array.from( { length: 10 }, ( _, k ) => ( k + ( k === 9 ? 0.85 : 0.5 ) ) / 10 ); // the middle of each beat (the end card: settled)

// ---- beats: one frame per beat (?t=12 clocks frozen), GPU ms per beat, load time, download size, console
if ( want( 'beats' ) ) {
	const { page, log, readyMs, wallMs } = await open( 'story.html?t=12' );
	const run = { readyMs, wallMs, beats: [] };
	run.meta = await page.evaluate( () => ( { beats: window.__story.beats, atlas: window.__story.atlas, flags: window.__story.flags } ) );
	run.download = { requests: log.requests, MB: +( log.bytes / 1e6 ).toFixed( 2 ) };
	for ( const [ k, p ] of STOPS.entries() ) {
		await page.evaluate( ( p ) => window.__story.setProgress( p ), p );
		await settle( page, 12 );
		const name = `beat_${ String( k + 1 ).padStart( 2, '0' ) }`;
		await page.screenshot( { path: join( OUT, name + '.png' ) } );
		const info = await page.evaluate( () => ( { beat: window.__story.beat(), layers: window.__story.layers(), cap: document.getElementById( 'cap-k' ).textContent } ) );
		run.beats.push( { p, name, ...info } );
	}
	for ( const [ k, p ] of STOPS.entries() ) { // benches advance the clocks: after all screenshots
		await page.evaluate( ( p ) => window.__story.setProgress( p ), p );
		await settle( page, 4 );
		run.beats[ k ].bench = await page.evaluate( () => window.__story.bench( 60 ) );
	}
	// live loop: real frame rate under the 30 fps cap while scrolling with the wheel
	await page.evaluate( () => window.__story.setProgress( 0 ) );
	await settle( page, 4 );
	await page.mouse.move( 800, 500 );
	await page.evaluate( () => { window.__app.frameTimes.length = 0; } );
	for ( let k = 0; k < 20; k ++ ) { await page.mouse.wheel( { deltaY: 400 } ); await wait( 100 ); }
	await wait( 800 );
	run.wheel = await page.evaluate( () => ( { progress: window.__story.progress(), beat: window.__story.beat(), scrollY, fps: window.__app.fps() } ) );
	run.console = log;
	report.beats = run;
	await page.close();
}

// ---- mobile: 390 x 844 (DPR 2, touch), the same stops, plus a plain scroll
if ( want( 'mobile' ) ) {
	const { page, log, readyMs } = await open( 'story.html?t=12', { w: 390, h: 844, mobile: true } );
	const run = { readyMs, shots: [], download: { requests: log.requests, MB: +( log.bytes / 1e6 ).toFixed( 2 ) } };
	run.flags = await page.evaluate( () => window.__story.flags );
	for ( const [ k, p ] of STOPS.entries() ) {
		await page.evaluate( ( p ) => window.__story.setProgress( p ), p );
		await settle( page, 12 );
		const name = `mobile_${ String( k + 1 ).padStart( 2, '0' ) }`;
		await page.screenshot( { path: join( OUT, name + '.png' ) } );
		run.shots.push( { p, name, layers: await page.evaluate( () => window.__story.layers() ) } );
	}
	run.bench = await page.evaluate( () => { window.__story.setProgress( 0.45 ); return window.__story.bench( 30 ); } );
	await page.evaluate( () => { window.dispatchEvent( new Event( 'touchstart' ) ); window.scrollTo( 0, document.documentElement.scrollHeight * 0.3 ); } );
	await wait( 1500 );
	run.scroll = await page.evaluate( () => ( { scrollY, progress: window.__story.progress(), beat: window.__story.beat() } ) );
	run.console = log;
	report.mobile = run;
	await page.close();
}

// ---- seek-safety: the same scroll position reached from both directions renders the same frame (?t= frozen)
if ( want( 'seek' ) ) {
	const { page, log } = await open( 'story.html?t=12', { cache: true } );
	const run = { pairs: [] };
	const go = async ( y ) => { await page.evaluate( ( y ) => { window.dispatchEvent( new Event( 'wheel' ) ); window.scrollTo( 0, y * ( document.documentElement.scrollHeight - innerHeight ) ); }, y ); await wait( 2500 ); };
	for ( const y of [ 0.13, 0.47, 0.83 ] ) {
		await go( y - 0.1 );
		await go( y );
		const a = await page.screenshot( { encoding: 'base64' } );
		await go( Math.min( 1, y + 0.12 ) );
		await go( y );
		const b = await page.screenshot( { encoding: 'base64' } );
		writeFileSync( join( OUT, `seek_${ y }_a.png` ), Buffer.from( a, 'base64' ) );
		writeFileSync( join( OUT, `seek_${ y }_b.png` ), Buffer.from( b, 'base64' ) );
		run.pairs.push( { y, progress: await page.evaluate( () => window.__story.progress() ) } );
	}
	// reduced motion: cuts instead of the whip, scanlines instead of field flicker
	const r = await open( 'story.html?t=12&motion=reduced', { cache: true } );
	await r.page.evaluate( () => window.__story.setProgress( 0.73 ) );
	await settle( r.page, 12 );
	await r.page.screenshot( { path: join( OUT, 'reduced_whip.png' ) } );
	run.reduced = { flags: await r.page.evaluate( () => window.__story.flags ), interlace: await r.page.evaluate( () => window.__app.internals().ps2 && document.body.className ), console: r.log };
	await r.page.close();
	for ( const mode of [ 'modern', 'ascii' ] ) {
		const m = await open( `story.html?t=12&mode=${ mode }`, { cache: true } );
		await m.page.evaluate( () => window.__story.setProgress( 0.05 ) );
		await settle( m.page, 12 );
		await m.page.screenshot( { path: join( OUT, `mode_${ mode }.png` ) } );
		run[ mode ] = { console: m.log };
		await m.page.close();
	}
	run.console = log;
	report.seek = run;
	await page.close();
}

// ---- scroll-through video: frame-exact (app.step), progress 0 -> 1 over VIDEO_FRAMES at 30 fps, 1280 x 720
if ( want( 'video' ) ) {
	const frames = Number( process.env.VIDEO_FRAMES || 600 );
	const dir = join( tmpdir(), 'story_video' );
	mkdirSync( dir, { recursive: true } );
	const { page, log } = await open( 'story.html', { w: 1280, h: 720, cache: true } );
	await page.evaluate( () => window.__story.setProgress( 0 ) );
	await settle( page, 6 );
	for ( let i = 0; i < frames; i ++ ) {
		const s = i / ( frames - 1 );
		await page.evaluate( ( p ) => { window.__story.setProgress( p ); window.__app.step( 1 / 30 ); }, s );
		await page.screenshot( { path: join( dir, `f${ String( i ).padStart( 4, '0' ) }.jpg` ), type: 'jpeg', quality: 92 } );
	}
	await page.evaluate( () => window.__app.resume() );
	report.video = { frames, dir, console: log };
	await page.close();
}

// ---- main page regression: default load ?shot&t=12 (compared with the pre-story capture), elbow drivers
if ( want( 'main' ) ) {
	const page = await browser.newPage();
	await page.setViewport( { width: 1600, height: 1000, deviceScaleFactor: 1 } );
	const errors = [];
	page.on( 'console', ( m ) => { if ( m.type() === 'error' ) errors.push( m.text() ); } );
	page.on( 'pageerror', ( e ) => errors.push( e.message ) );
	await page.goto( URL0 + '?shot&t=12', { waitUntil: 'load', timeout: 120000 } );
	await page.evaluate( () => window.__app.ready );
	await wait( 1500 );
	await page.screenshot( { path: join( OUT, 'main_t12_after.png' ) } );
	await page.goto( URL0 + '?shot&mode=modern&scene=studio', { waitUntil: 'load', timeout: 120000 } );
	await page.evaluate( () => window.__app.ready );
	const modern = await page.evaluate( () => window.__app.elbowCheck( 100 ) );
	await page.goto( URL0 + '?shot&scene=studio', { waitUntil: 'load', timeout: 120000 } );
	await page.evaluate( () => window.__app.ready );
	const ps2 = await page.evaluate( () => window.__app.elbowCheck( 100 ) );
	report.main = { errors, elbowModern: modern, elbowPS2: ps2 };
	await page.close();
}

await browser.close();
writeFileSync( reportPath, JSON.stringify( report, null, '\t' ) );
console.log( JSON.stringify( report, ( k, v ) => ( k === 'layers' || k === 'stats' ? undefined : v ), 1 ).slice( 0, 6000 ) );
