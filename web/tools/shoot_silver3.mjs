// silver3 material checks (headless Chrome, ANGLE D3D11). Run:  //   node tools/shoot_silver3.mjs base|after|sheet
// base / after: the default pages (no ?mat) for the pixel-identity proof -> checks/silver3/<base|after>/*.png
// sheet: original vs silver3 (with / without the silver3 post grade) -> checks/silver3/sheet/*.png + silver3_report.json
// Env: URL (default http://localhost:5178/), NODE_MODULES (puppeteer-core), CHROME
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const require = createRequire( join( process.env.NODE_MODULES || join( web, 'node_modules' ), 'x.js' ) );
const puppeteer = require( 'puppeteer-core' );
const URL0 = process.env.URL || 'http://localhost:5178/';
const MODE = process.argv[ 2 ] || 'sheet';
const OUT = join( web, 'checks', 'silver3', MODE === 'sheet' ? 'sheet' : MODE );
mkdirSync( OUT, { recursive: true } );

const browser = await puppeteer.launch( {
	executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
	headless: true,
	userDataDir: join( tmpdir(), 'pu3js_chrome_profile' ),
	args: [ '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars' ],
} );
const report = { url: URL0, mode: MODE, runs: [] };
const settle = ( page, frames = 10 ) => page.evaluate( ( n ) => new Promise( ( r ) => { let i = 0; const f = () => ( ++ i >= n ? r() : requestAnimationFrame( f ) ); requestAnimationFrame( f ); } ), frames );

async function open( path, w = 1600, h = 1000 ) {
	const page = await browser.newPage();
	await page.setViewport( { width: w, height: h, deviceScaleFactor: 1 } );
	const log = { errors: [], warnings: [] };
	page.on( 'console', ( m ) => {
		if ( m.type() === 'error' ) log.errors.push( m.text() );
		else if ( m.type() === 'warn' || m.type() === 'warning' ) log.warnings.push( m.text() );
	} );
	page.on( 'pageerror', ( e ) => log.errors.push( 'pageerror: ' + e.message ) );
	page.on( 'response', ( r ) => { if ( r.status() >= 400 ) log.errors.push( r.url() + ' HTTP ' + r.status() ); } );
	await page.goto( URL0 + path, { waitUntil: 'load', timeout: 180000 } );
	await page.evaluate( () => window.__app.ready );
	if ( path.startsWith( 'story' ) ) await page.waitForFunction( () => window.__story?.readyMs, { timeout: 180000, polling: 100 } );
	await settle( page, 30 );
	return { page, log };
}
async function capture( path, name, { w, h, before } = {} ) {
	const { page, log } = await open( path, w, h );
	if ( before ) { await page.evaluate( before ); await settle( page, 12 ); }
	await page.screenshot( { path: join( OUT, name + '.png' ) } );
	const run = { name, path, console: log };
	report.runs.push( run );
	return { page, run };
}

if ( MODE !== 'sheet' && MODE !== 'bench' ) { // base | after | after2 ...: the default pages
	const list = [
		[ '?shot&t=12', 'main_default' ],
		[ '?shot&t=12&mode=modern', 'main_modern_space' ],
		[ '?shot&t=12&mode=modern&scene=studio', 'main_modern_studio' ],
		[ '?shot&t=12&mode=ascii', 'main_ascii' ],
		[ 'story.html?beat=4&t=12', 'story_beat4' ],
		[ 'story.html?beat=6&t=12', 'story_beat6' ],
	];
	for ( const [ path, name ] of list ) { const { page } = await capture( path, name ); await page.close(); }
} else if ( MODE === 'bench' ) {
	// GPU-bound frame time (app.bench: synchronous frames + 1-px readback), one page per view, after a warm-up:
	// original -> silver3 -> silver3 + post, twice, so the three are measured on the same page in the same state
	for ( const [ name, path ] of [ [ 'studio_modern', '?shot&t=12&mode=modern&scene=studio' ], [ 'space_modern', '?shot&t=12&mode=modern' ], [ 'space_ps2', '?shot&t=12' ], [ 'space_ascii', '?shot&t=12&mode=ascii' ] ] ) {
		const { page, log } = await open( path );
		const out = await page.evaluate( async () => {
			const app = window.__app, r = { orig: [], s3: [], s3post: [] };
			for ( let k = 0; k < 2; k ++ ) for ( const tag of [ 'orig', 's3', 's3post' ] ) {
				app.set( { mat: tag === 'orig' ? 'original' : 'silver3' } );
				app.silver3.set( { post: tag === 's3post' } );
				app.bench( 40 ); // warm-up (shader compile)
				r[ tag ].push( Math.round( app.bench( 200 ).msPerFrame * 100 ) / 100 );
			}
			return r;
		} );
		report.runs.push( { name, path, console: log, msPerFrame: out } );
		await page.close();
	}
} else {
	// silver3 sheet: each view as original / silver3 / silver3 + post grade
	const views = [
		[ 'studio_modern', '?shot&t=12&mode=modern&scene=studio' ],
		[ 'space_modern', '?shot&t=12&mode=modern' ],
		[ 'space_ps2', '?shot&t=12' ],
		[ 'face_modern', '?shot&t=12&mode=modern&scene=studio', { camera: 'face close-up (PU)' } ],
		[ 'ascii', '?shot&t=12&mode=ascii' ],
		[ 'story4', 'story.html?beat=4&t=12' ],
		[ 'story6', 'story.html?beat=6&t=12' ],
		[ 'story4_modern', 'story.html?beat=4&t=12&mode=modern' ],
	];
	for ( const [ name, path, patch ] of views ) {
		for ( const [ tag, q ] of [ [ 'orig', '' ], [ 's3', '&mat=silver3' ], [ 's3post', '&mat=silver3&s3post=1' ] ] ) {
			const before = patch ? `window.__app.set(${ JSON.stringify( patch ) })` : null;
			const { page, run } = await capture( path + q, `${ name }_${ tag }`, { before } );
			if ( tag !== 'orig' ) run.silver3 = await page.evaluate( () => window.__app.silver3?.info() );
			if ( tag !== 'orig' && name === 'face_modern' ) run.lens = await page.evaluate( () => window.__app.internals().lensMat?.color.toArray() );
			await page.close();
		}
	}
	// other skies with silver3 (+ post), Modern space
	for ( const sky of [ 'nebula-ember', 'eso-milky-way', 'flat' ] ) {
		const { page } = await capture( `?shot&t=12&mode=modern&sky=${ sky }&mat=silver3`, `sky_${ sky }_s3` );
		await page.close();
	}
	// live toggles: original -> silver3 -> original on one page (no reload), every mode, and a SEALER detail swap
	{
		const { page, log } = await open( '?shot&t=12&mode=modern&scene=studio' );
		const out = await page.evaluate( async () => {
			const app = window.__app, r = {};
			for ( const mode of [ 'Modern', 'PS2', 'ASCII' ] ) for ( const mat of [ 'silver3', 'original' ] ) { app.set( { mode, mat } ); await new Promise( ( k ) => requestAnimationFrame( () => requestAnimationFrame( k ) ) ); }
			app.set( { mode: 'Modern', mat: 'silver3', scene: 'space' } );
			app.silver3.set( { post: true } );
			await new Promise( ( k ) => setTimeout( k, 300 ) );
			app.silver3.set( { post: false } );
			await app.sealerDetail( 'full' ); // 4.58M-tri SEALER loaded while silver3 is on: registered + converted on arrival
			await new Promise( ( k ) => requestAnimationFrame( () => requestAnimationFrame( k ) ) );
			r.full = app.silver3.info();
			await app.sealerDetail( 'web' );
			app.set( { mat: 'original' } );
			r.info = app.silver3.info();
			return r;
		} );
		report.runs.push( { name: 'toggles', console: log, out } );
		await page.close();
	}
}
writeFileSync( join( OUT, '..', `report_${ MODE }.json` ), JSON.stringify( report, null, 1 ) );
const errs = report.runs.reduce( ( n, r ) => n + r.console.errors.length, 0 );
console.log( `${ MODE }: ${ report.runs.length } runs, ${ errs } console errors -> ${ OUT }` );
await browser.close();
