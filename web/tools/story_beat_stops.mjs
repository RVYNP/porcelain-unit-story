// Fresh loads of story.html?beat=1..10&t=12 (plus the settled end card, p=0.985), one screenshot each, 1600 x 1000.
// node tools/story_beat_stops.mjs <out dir> [extra query]   (NODE_MODULES = puppeteer-core)
// Used to prove a refactor renders pixel-identically: run before and after, then tools/story_diff.py.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const require = createRequire( join( process.env.NODE_MODULES || join( web, 'node_modules' ), 'x.js' ) );
const puppeteer = require( 'puppeteer-core' );
const out = resolve( process.argv[ 2 ] );
const extra = process.argv[ 3 ] || '';
mkdirSync( out, { recursive: true } );
const browser = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
	userDataDir: join( tmpdir(), 'pu3js_chrome_profile' ),
	args: [ '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars' ] } );
const stops = [ ...Array.from( { length: 10 }, ( _, k ) => [ `b${ String( k + 1 ).padStart( 2, '0' ) }`, `beat=${ k + 1 }` ] ), [ 'p0985', 'p=0.985' ] ];
const errors = [];
for ( const [ name, q ] of stops ) {
	const page = await browser.newPage();
	await page.setViewport( { width: 1600, height: 1000, deviceScaleFactor: 1 } );
	page.on( 'console', ( m ) => { if ( m.type() === 'error' || m.type() === 'warn' ) errors.push( `${ name }: ${ m.text() }` ); } );
	page.on( 'pageerror', ( e ) => errors.push( `${ name }: ${ e.message }` ) );
	await page.goto( `http://localhost:5178/story.html?${ q }&t=12${ extra }`, { waitUntil: 'load', timeout: 180000 } );
	await page.waitForFunction( () => window.__story?.readyMs, { timeout: 180000, polling: 100 } );
	await page.evaluate( () => new Promise( ( r ) => { let i = 0; const f = () => ( ++ i >= 14 ? r() : requestAnimationFrame( f ) ); requestAnimationFrame( f ); } ) );
	await page.screenshot( { path: join( out, name + '.png' ) } );
	await page.close();
}
await browser.close();
console.log( 'STOPS_OK', out, 'errors', errors.length, errors.slice( 0, 5 ).join( ' | ' ) );
