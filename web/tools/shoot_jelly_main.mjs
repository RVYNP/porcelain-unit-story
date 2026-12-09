// Main-page checks for the hi-fi jelly (?jelly=lite|full|old): cold default loads per tier x mode (console errors, failed
// requests, download MB, load s, GPU ms), SEALER clips + LED face running, ASCII frame sequences (black / NaN frames),
// and the screenshots for checks/main_jelly_hifi.jpg (scripts/jelly_hifi/main_sheet.py).
// Run:  node tools/shoot_jelly_main.mjs [verify] [sheet]
// Env: URL (default http://localhost:5178/), NODE_MODULES (puppeteer-core), CHROME (chrome.exe), TIERS (default lite; `full` needs the full tier, which is not in this repository),
//      SHEET_TAG (file-name tag for the sheet shots, e.g. 'before'), SHEET_Q (extra query for the sheet shots)
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const require = createRequire( join( process.env.NODE_MODULES || join( web, 'node_modules' ), 'x.js' ) );
const puppeteer = require( 'puppeteer-core' );
const URL0 = process.env.URL || 'http://localhost:5178/';
const OUT = join( web, 'checks', 'main_jelly_hifi' );
mkdirSync( OUT, { recursive: true } );
const want = process.argv.slice( 2 );
const TIERS = ( process.env.TIERS || 'lite' ).split( ',' );
const TAG = process.env.SHEET_TAG ? '_' + process.env.SHEET_TAG : '';
const SHEET_Q = process.env.SHEET_Q ?? '';
const REPORT = join( web, 'checks', 'main_jelly_hifi_report.json' );
const report = existsSync( REPORT ) ? JSON.parse( readFileSync( REPORT, 'utf8' ) ) : {};

const browser = await puppeteer.launch( {
	executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
	headless: true,
	userDataDir: join( tmpdir(), 'pu3js_chrome_profile' ),
	args: [ '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars' ],
} );
const wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
async function open( query, w, h, cache = true ) {
	const page = await browser.newPage();
	await page.setViewport( { width: w, height: h, deviceScaleFactor: 1 } );
	await page.setCacheEnabled( cache );
	const log = { errors: [], warnings: [], failed: [] };
	page.on( 'console', ( m ) => {
		if ( m.type() === 'error' ) log.errors.push( m.text() );
		else if ( m.type() === 'warn' || m.type() === 'warning' ) log.warnings.push( m.text() );
	} );
	page.on( 'pageerror', ( e ) => log.errors.push( 'pageerror: ' + e.message ) );
	page.on( 'requestfailed', ( r ) => log.failed.push( r.url() + ' ' + r.failure()?.errorText ) );
	page.on( 'response', ( r ) => { if ( r.status() >= 400 ) log.failed.push( r.url() + ' HTTP ' + r.status() ); } );
	const cdp = await page.createCDPSession();
	await cdp.send( 'Network.enable' );
	const net = { bytes: 0, requests: 0 };
	cdp.on( 'Network.loadingFinished', ( e ) => { net.bytes += e.encodedDataLength; net.requests ++; } );
	const t = Date.now();
	await page.goto( URL0 + query, { waitUntil: 'load', timeout: 240000 } );
	let loadMs = null;
	try { loadMs = await page.evaluate( () => window.__app.ready ); } catch ( e ) { log.errors.push( 'ready: ' + e.message ); }
	return { page, log, loadMs, wallMs: Date.now() - t, net };
}
const settle = ( page, n = 8 ) => page.evaluate( ( k ) => new Promise( ( r ) => { let i = 0; const f = () => ( ++ i >= k ? r() : requestAnimationFrame( f ) ); requestAnimationFrame( f ); } ), n );
const shotTo = async ( page, path ) => { await settle( page ); await page.screenshot( { path } ); return path; };

// ---- cold default loads (no ?shot, clocks running): tier x mode
if ( want.includes( 'verify' ) ) {
	const seqDir = join( tmpdir(), 'jelly_main_seq' );
	mkdirSync( seqDir, { recursive: true } );
	const runs = [];
	for ( const tier of [ ...TIERS, 'old' ] ) for ( const mode of [ 'modern', 'ps2', 'ascii' ] ) {
		const { page, log, loadMs, wallMs, net } = await open( `?jelly=${tier}&mode=${mode}`, 1600, 1000, false );
		await wait( 1500 );
		const r = { tier, mode, loadMs, wallMs, downloadMB: +( net.bytes / 1e6 ).toFixed( 1 ), requests: net.requests };
		r.kind = await page.evaluate( () => window.__app.jellyKind() );
		r.scene = await page.evaluate( () => window.__app.scene() );
		r.stats = await page.evaluate( () => window.__app.stats() );
		r.jellyTime = await page.evaluate( async () => { const a = window.__app.jellyTime(); await new Promise( ( r ) => setTimeout( r, 500 ) ); return [ a, window.__app.jellyTime() ]; } );
		// SEALER clips: each clip's time advances; LED face animates (visor shots 400 ms apart differ)
		r.sealer = {};
		for ( const clip of [ 'pose cycle', 'float idle' ] ) {
			await page.evaluate( ( c ) => window.__app.set( { sealerClip: c, sealerSpeed: 1 } ), clip );
			r.sealer[ clip ] = await page.evaluate( async () => { const a = window.__app.sealerTime(); await new Promise( ( r ) => setTimeout( r, 500 ) ); return [ a, window.__app.sealerTime() ]; } );
		}
		if ( mode !== 'ascii' ) {
			await page.evaluate( () => window.__app.set( { camera: 'SEALER visor', sealerFace: { expression: 'U cup', anim: 'marquee' } } ) );
			await wait( 300 );
			r.ledShots = [ await shotTo( page, join( seqDir, `led_${tier}_${mode}_a.png` ) ) ];
			await wait( 400 );
			r.ledShots.push( await shotTo( page, join( seqDir, `led_${tier}_${mode}_b.png` ) ) );
			await page.evaluate( () => window.__app.set( { sealerFace: { expression: '> < (source glyph)', anim: 'blink' } } ) );
		}
		// frame sequence at the jelly cameras (ASCII: the NaN normals used to black out whole frames)
		r.seq = [];
		for ( const [ slug, camera ] of [ [ 'pair', 'space: pair + bell' ], [ 'wide', 'space: wide' ] ] ) {
			await page.evaluate( ( c ) => window.__app.set( { camera: c } ), camera );
			await wait( 600 );
			for ( let i = 0; i < 6; i ++ ) { r.seq.push( await shotTo( page, join( seqDir, `seq_${tier}_${mode}_${slug}_${i}.png` ) ) ); await wait( 250 ); }
		}
		await page.evaluate( () => window.__app.set( { camera: 'space: pair + bell' } ) );
		await page.evaluate( () => window.__app.bench( 20 ) );
		r.bench = await page.evaluate( () => window.__app.bench( 90 ) );
		r.errors = log.errors; r.failed = log.failed; r.warnings = log.warnings.slice( 0, 8 );
		runs.push( r );
		console.log( JSON.stringify( { tier, mode, loadMs, downloadMB: r.downloadMB, kind: r.kind, ms: r.bench.msPerFrame.toFixed( 2 ), errors: r.errors.length, failed: r.failed.length, jellyTime: r.jellyTime, sealer: r.sealer } ) );
		await page.close();
	}
	report.verify = { seqDir, runs };
}

// ---- sheet shots (?shot&t=12 frozen): pair + wide, Modern / PS2 / ASCII x tier, default sky; pair Modern on 4 skies
if ( want.includes( 'sheet' ) ) {
	const shots = [];
	for ( const tier of TIERS ) {
		const { page, log } = await open( `?shot&t=12&jelly=${tier}${SHEET_Q}`, 1600, 1000 );
		for ( const mode of [ 'Modern', 'PS2', 'ASCII' ] ) for ( const [ slug, camera ] of [ [ 'pair', 'space: pair + bell' ], [ 'wide', 'space: wide' ] ] ) {
			await page.evaluate( ( p ) => window.__app.set( p ), { mode, camera } );
			await wait( 1100 );
			shots.push( await shotTo( page, join( OUT, `${tier}_${mode.toLowerCase()}_${slug}${TAG}.png` ) ) );
		}
		for ( const [ slug, id, color ] of [ [ 'ringed-planet', 'ringed-planet' ], [ 'eso-milky-way', 'eso-milky-way' ], [ 'ps2-painted', 'ps2-painted' ], [ 'flat-ff2d95', 'flat', '#ff2d95' ] ] ) {
			await page.evaluate( ( id, color ) => window.__app.sky( id, color ), id, color ?? null );
			await page.evaluate( () => window.__app.set( { mode: 'Modern', camera: 'space: pair + bell' } ) );
			await wait( 1100 );
			shots.push( await shotTo( page, join( OUT, `${tier}_sky_${slug}${TAG}.png` ) ) );
		}
		report[ 'sheet' + TAG + '_' + tier ] = { errors: log.errors, failed: log.failed, warnings: log.warnings.slice( 0, 8 ) };
		console.log( tier, 'errors', log.errors.length, 'failed', log.failed.length );
		await page.close();
	}
}
writeFileSync( REPORT, JSON.stringify( report, null, 1 ) );
await browser.close();
console.log( 'SHOOT_MAIN_OK' );
