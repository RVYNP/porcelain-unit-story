// Headless checks for the sky lab (sky_lab.html + skies.js): every preset at the wide and pair cameras in Modern and
// PS2, sky build time, GPU-bound frame time per preset, console errors. Writes checks/skies/*.jpg and
// checks/skies_report.json; scripts/skies_sheet.py turns them into checks/skies_sheet.jpg.
// Run:  node tools/shoot_skies.mjs [ids…]
// Env: URL (default http://localhost:5178/), NODE_MODULES (where puppeteer-core is installed), CHROME (chrome.exe)
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const require = createRequire( join( process.env.NODE_MODULES || join( web, 'node_modules' ), 'x.js' ) );
const puppeteer = require( 'puppeteer-core' );
const URL0 = process.env.URL || 'http://localhost:5178/';
const OUT = join( web, 'checks', 'skies' );
mkdirSync( OUT, { recursive: true } );
const T = 12; // frozen scene time for every shot (drift, tumble, jelly loop frame)

const browser = await puppeteer.launch( {
	executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
	headless: true,
	userDataDir: join( tmpdir(), 'pu3js_chrome_profile' ),
	args: [ '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars' ],
} );
const page = await browser.newPage();
await page.setViewport( { width: 1600, height: 1000, deviceScaleFactor: 1 } );
await page.setCacheEnabled( false );
const log = { errors: [], warnings: [], failed: [] };
page.on( 'console', ( m ) => {
	if ( m.type() === 'error' ) log.errors.push( m.text() );
	else if ( m.type() === 'warn' || m.type() === 'warning' ) log.warnings.push( m.text() );
} );
page.on( 'pageerror', ( e ) => log.errors.push( 'pageerror: ' + e.message ) );
page.on( 'requestfailed', ( r ) => log.failed.push( r.url() + ' ' + r.failure()?.errorText ) );
page.on( 'response', ( r ) => { if ( r.status() >= 400 ) log.failed.push( r.url() + ' HTTP ' + r.status() ); } );

const t0 = Date.now();
await page.goto( URL0 + `sky_lab.html?shot&cam=wide&t=${T}`, { waitUntil: 'load', timeout: 120000 } );
const loadMs = await page.evaluate( () => window.__lab.ready );
const report = { url: URL0 + 'sky_lab.html', viewport: [ 1600, 1000 ], frozenT: T, pageLoadMs: loadMs, pageWallMs: Date.now() - t0, presets: [] };
report.gpu = await page.evaluate( () => {
	const gl = document.createElement( 'canvas' ).getContext( 'webgl2' );
	const ext = gl.getExtension( 'WEBGL_debug_renderer_info' );
	return ext ? gl.getParameter( ext.UNMASKED_RENDERER_WEBGL ) : gl.getParameter( gl.RENDERER );
} );
const ids = process.argv.slice( 2 ).length ? process.argv.slice( 2 ) : await page.evaluate( () => window.__lab.skyIds );
const wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
const settle = ( n = 6 ) => page.evaluate( ( k ) => new Promise( ( r ) => { let i = 0; const f = () => ( ++ i >= k ? r() : requestAnimationFrame( f ) ); requestAnimationFrame( f ); } ), n );

const FLAT_COLOURS = [ '#808080', '#00ff00', '#ff2d95' ]; // the flat preset in three colours: studio grey, chroma green, hot pink
const jobs = ids.flatMap( ( id ) => id === 'flat' ? FLAT_COLOURS.map( ( color ) => ( { id, color, key: 'flat-' + color.slice( 1 ) } ) ) : [ { id, key: id } ] );
for ( const { id, color, key } of jobs ) {
	const e0 = log.errors.length + log.failed.length;
	const row = { id, key, shots: {} };
	const tw = Date.now();
	const info = await page.evaluate( ( p ) => window.__lab.set( p ), { sky: id, ...( color ? { color } : {} ), mode: 'Modern', camera: 'wide', freeze: true, t: T } );
	row.swapWallMs = Date.now() - tw; // page.evaluate round trip incl. download + decode + compile + bake
	Object.assign( row, info );
	for ( const mode of [ 'Modern', 'PS2' ] ) {
		for ( const cam of [ 'wide', 'pair' ] ) {
			await page.evaluate( ( p ) => window.__lab.set( p ), { mode, camera: cam } );
			await settle( 4 );
			await wait( 650 ); // an env capture with this sky + the jelly in it
			await settle( 4 );
			const name = `${key}_${mode.toLowerCase()}_${cam}.jpg`;
			await page.screenshot( { path: join( OUT, name ), type: 'jpeg', quality: 92 } );
			row.shots[ `${mode.toLowerCase()}_${cam}` ] = name;
		}
		await page.evaluate( ( p ) => window.__lab.set( p ), { mode, camera: 'pair' } );
		row[ 'bench' + mode ] = await page.evaluate( () => window.__lab.bench( 60 ) );
		row[ 'stats' + mode ] = await page.evaluate( () => window.__lab.stats() );
	}
	row.consoleErrors = log.errors.length + log.failed.length - e0;
	report.presets.push( row );
	console.log( JSON.stringify( { key, buildMs: row.buildMs, swapWallMs: row.swapWallMs, modernMs: row.benchModern.msPerFrame.toFixed( 2 ), ps2Ms: row.benchPS2.msPerFrame.toFixed( 2 ), errors: row.consoleErrors } ) );
}
// the face camera for one preset as a readability spot check
await page.evaluate( ( p ) => window.__lab.set( p ), { sky: ids[ 0 ], mode: 'Modern', camera: 'face' } );
await settle( 4 );
await wait( 650 );
await page.screenshot( { path: join( OUT, `${ids[ 0 ]}_modern_face.jpg` ), type: 'jpeg', quality: 92 } );

await browser.close();
report.console = log;
report.consoleErrors = log.errors.length + log.failed.length;
writeFileSync( join( web, 'checks', 'skies_report.json' ), JSON.stringify( report, null, 1 ) );
console.log( `SKIES_OK presets=${report.presets.length} pageLoadMs=${loadMs} consoleErrors=${report.consoleErrors} warnings=${log.warnings.length}` );
if ( log.errors.length || log.failed.length ) console.log( JSON.stringify( { errors: log.errors.slice( 0, 10 ), failed: log.failed.slice( 0, 10 ) }, null, 1 ) );
