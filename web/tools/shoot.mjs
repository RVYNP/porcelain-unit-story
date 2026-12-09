// Headless Chrome checks: screenshots, console errors, load time, FPS, compare frames.
// Run:  node tools/shoot.mjs
// Env: URL (default http://localhost:5178/), NODE_MODULES (where puppeteer-core is installed), CHROME (chrome.exe)
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const require = createRequire( join( process.env.NODE_MODULES || join( web, 'node_modules' ), 'x.js' ) );
const puppeteer = require( 'puppeteer-core' );
const URL0 = process.env.URL || 'http://localhost:5178/';
const OUT = join( web, 'checks' );
mkdirSync( OUT, { recursive: true } );
const only = process.argv.slice( 2 );
const want = ( n ) => ! only.length || only.includes( n );

const browser = await puppeteer.launch( {
	executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
	headless: true,
	userDataDir: join( tmpdir(), 'pu3js_chrome_profile' ), // one reused profile
	args: [ '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars' ],
} );
const report = { url: URL0, runs: [] };

async function open( query, w, h, { cache = true } = {} ) {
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
	const t = Date.now();
	await page.goto( URL0 + query, { waitUntil: 'load', timeout: 120000 } );
	const loadMs = await page.evaluate( () => window.__app.ready );
	const gpu = await page.evaluate( () => {
		const gl = document.createElement( 'canvas' ).getContext( 'webgl2' );
		const ext = gl.getExtension( 'WEBGL_debug_renderer_info' );
		return ext ? gl.getParameter( ext.UNMASKED_RENDERER_WEBGL ) : gl.getParameter( gl.RENDERER );
	} );
	return { page, log, loadMs, wallMs: Date.now() - t, gpu };
}
const settle = ( page, frames = 8 ) => page.evaluate( ( n ) => new Promise( ( r ) => { let i = 0; const f = () => ( ++ i >= n ? r() : requestAnimationFrame( f ) ); requestAnimationFrame( f ); } ), frames );
async function shot( page, name, patch ) {
	if ( patch ) await page.evaluate( ( p ) => window.__app.set( p ), patch );
	await settle( page );
	await page.screenshot( { path: join( OUT, name + '.png' ) } );
	return name;
}

// ---- main scene: cold load (cache off), screenshots, controls, FPS
if ( want( 'main' ) ) {
	const { page, log, loadMs, wallMs, gpu } = await open( '?shot&mode=modern&scene=studio', 1600, 1000, { cache: false } );
	const run = { kind: 'main', gpu, loadMs, wallMs, shots: [] };
	const still = { walk: false, frame: 1, blink: false, eyes: 'open', mouth: 'closed', glasses: true, tint: 0.53, turntable: false };
	run.shots.push( await shot( page, 'both_full_body', { ...still, camera: 'both' } ) );
	run.shots.push( await shot( page, 'pu_full_body', { ...still, camera: 'full body (PU)' } ) );
	run.shots.push( await shot( page, 'face_open_closed', { ...still, camera: 'face (PU)' } ) );
	run.shots.push( await shot( page, 'face_closed_A', { ...still, eyes: 'closed', mouth: 'A', camera: 'face (PU)' } ) );
	run.shots.push( await shot( page, 'face_winkL_O', { ...still, eyes: 'wink L', mouth: 'O', camera: 'face (PU)' } ) );
	run.shots.push( await shot( page, 'face_half_tint090', { ...still, eyes: 'half', tint: 0.9, camera: 'face (PU)' } ) );
	run.shots.push( await shot( page, 'face_open_tint015_blue', { ...still, tint: 0.15, lensColour: 'blue-grey (Shield)', camera: 'face (PU)' } ) );
	run.shots.push( await shot( page, 'face_no_glasses', { ...still, glasses: false, camera: 'face (PU)' } ) );
	run.shots.push( await shot( page, 'walk_mid_f15', { ...still, frame: 15, camera: 'full body (PU)' } ) );
	run.shots.push( await shot( page, 'candid', { ...still, frame: 9, camera: 'candid (dressing room)' } ) );
	if ( process.env.SEALER_FULL ) {
		const t = Date.now();
		await page.evaluate( () => window.__app.sealerDetail( 'full' ) );
		run.sealerFullLoadMs = Date.now() - t;
		run.shots.push( await shot( page, 'both_sealer_full', { ...still, camera: 'both' } ) );
		run.sealerFullStats = await page.evaluate( () => window.__app.stats() );
		run.sealerFullBench = await page.evaluate( () => window.__app.bench( 60 ) );
		await page.evaluate( () => window.__app.sealerDetail( 'web' ) );
	}
	// walk plays: sample the clip clock and the driven correctives while it runs
	await page.evaluate( () => window.__app.set( { walk: true, speed: 1, glasses: true, tint: 0.53, lensColour: 'smoke brown (Shielding)', camera: 'both' } ) );
	const samples = [];
	for ( let i = 0; i < 6; i ++ ) {
		await new Promise( ( r ) => setTimeout( r, 250 ) );
		samples.push( await page.evaluate( () => ( { t: window.__app.walkTime(), morphs: window.__app.morphs() } ) ) );
	}
	run.walkSamples = samples;
	run.shots.push( await shot( page, 'walk_playing', null ) );
	// FPS: 5 s of the walk, both characters, 1600x1000
	await page.evaluate( () => { window.__app.frameTimes.length = 0; } );
	await new Promise( ( r ) => setTimeout( r, 5000 ) );
	run.fps = await page.evaluate( () => window.__app.fps() ); // requestAnimationFrame rate (headless caps it)
	run.elbowCheck = await page.evaluate( () => window.__app.elbowCheck( 100 ) ); // Blender: 0.9618 / 0.9582
	run.shots.push( await shot( page, 'elbows_100_bind', { camera: 'full body (PU)' } ) );
	run.shots.push( await shot( page, 'elbows_100_bind_off', { elbowMorphsOff: true } ) );
	await page.evaluate( () => window.__app.set( { elbowMorphsOff: false, bindPose: false, elbow: 0, walk: true, camera: 'both' } ) );
	run.bench = await page.evaluate( () => window.__app.bench( 120 ) ); // GPU-bound: synchronous frames
	run.stats = await page.evaluate( () => window.__app.stats() );
	run.turntable = await shot( page, 'turntable', { turntable: true, turnSpeed: 1.2 } );
	run.console = log;
	report.runs.push( run );
	await page.close();
}

// ---- PS2 mode (the page default): same views + face close-ups, mode round trip, frame cap, GPU-bound frame time
if ( want( 'ps2' ) ) {
	const { page, log, loadMs, wallMs } = await open( '?shot&scene=studio', 1600, 1000, { cache: false } );
	const run = { kind: 'ps2', loadMs, wallMs, shots: [] };
	run.defaultMode = await page.evaluate( () => window.__app.stats().mode );
	const still = { walk: false, frame: 1, blink: false, eyes: 'open', mouth: 'closed', glasses: true, tint: 0.53, turntable: false, mode: 'PS2' };
	run.shots.push( await shot( page, 'ps2_both_full_body', { ...still, camera: 'both' } ) );
	run.shots.push( await shot( page, 'ps2_face_open_closed', { ...still, camera: 'face (PU)' } ) );
	run.shots.push( await shot( page, 'ps2_walk_mid_f15', { ...still, frame: 15, camera: 'full body (PU)' } ) );
	run.shots.push( await shot( page, 'ps2_face_closeup', { ...still, camera: 'face close-up (PU)' } ) );
	run.shots.push( await shot( page, 'ps2_face_closeup_closed_A', { ...still, eyes: 'closed', mouth: 'A', camera: 'face close-up (PU)' } ) );
	run.shots.push( await shot( page, 'ps2_face_closeup_winkL_O_tint015', { ...still, eyes: 'wink L', mouth: 'O', tint: 0.15, camera: 'face close-up (PU)' } ) );
	run.shots.push( await shot( page, 'ps2_candid', { ...still, frame: 9, camera: 'candid (dressing room)' } ) );
	run.shots.push( await shot( page, 'modern_face_closeup', { ...still, mode: 'Modern', camera: 'face close-up (PU)' } ) );
	run.shots.push( await shot( page, 'ps2_320x224_555_scanlines', { ...still, mode: 'PS2', camera: 'both', ps2: { resolution: '320×224 (low)', colourDepth: '15-bit (RGB555)', interlace: 'scanlines', texSize: 128 } } ) );
	await page.evaluate( () => window.__app.set( { ps2: { resolution: '640×448 (NTSC)', colourDepth: '16-bit (RGB565)', interlace: 'field flicker', texSize: 256 } } ) );
	await page.evaluate( () => window.__app.set( { walk: true, speed: 1, camera: 'both' } ) );
	const samples = [];
	for ( let i = 0; i < 6; i ++ ) {
		await new Promise( ( r ) => setTimeout( r, 250 ) );
		samples.push( await page.evaluate( () => window.__app.walkTime() ) );
	}
	run.walkSamples = samples;
	await page.evaluate( () => { window.__app.frameTimes.length = 0; } );
	await new Promise( ( r ) => setTimeout( r, 4000 ) );
	run.fpsCapped = await page.evaluate( () => window.__app.fps() ); // 30 fps cap on
	run.bench = await page.evaluate( () => window.__app.bench( 120 ) ); // GPU-bound PS2 path (cap ignored)
	run.stats = await page.evaluate( () => window.__app.stats() );
	run.elbowCheck = await page.evaluate( () => window.__app.elbowCheck( 100 ) );
	run.shots.push( await shot( page, 'ps2_elbows_100_bind', { camera: 'full body (PU)' } ) );
	await page.evaluate( () => window.__app.set( { bindPose: false, elbow: 0 } ) );
	run.console = log;
	report.runs.push( run );
	await page.close();
}

// ---- space scene (the page default): every space camera in Modern and PS2, jelly loop seam, FPS, GPU-bound frame time
if ( want( 'space' ) ) {
	const { page, log, loadMs, wallMs, gpu } = await open( '?shot', 1600, 1000, { cache: false } );
	const run = { kind: 'space', gpu, loadMs, wallMs, shots: [] };
	run.defaults = await page.evaluate( () => ( { mode: window.__app.stats().mode, scene: window.__app.scene() } ) );
	const wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
	const still = { blink: false, eyes: 'open', mouth: 'closed', glasses: true, tint: 0.53, turntable: false };
	const cams = { wide: 'space: wide', pair: 'space: pair + bell', under: 'space: under tentacles', lens: 'space: face + lens reflection' };
	for ( const mode of [ 'Modern', 'PS2' ] ) {
		for ( const [ slug, camera ] of Object.entries( cams ) ) {
			await page.evaluate( ( p ) => window.__app.set( p ), { ...still, mode, camera } );
			await wait( 1100 ); // two env captures (twice a second) with the jelly in them
			run.shots.push( await shot( page, `space_${mode.toLowerCase()}_${slug}`, null ) );
		}
	}
	run.shots.push( await shot( page, 'space_modern_pair_glowbell', { mode: 'Modern', bellMode: 'glow (additive)', camera: 'space: pair + bell' } ) );
	run.shots.push( await shot( page, 'space_modern_lens_closed_A', { mode: 'Modern', bellMode: 'transmission', eyes: 'closed', mouth: 'A', camera: 'space: face + lens reflection' } ) );
	run.shots.push( await shot( page, 'space_modern_float_pose', { mode: 'Modern', eyes: 'open', mouth: 'closed', camera: 'full body (PU)' } ) );
	await page.evaluate( () => window.__app.set( { eyes: 'open', mouth: 'closed' } ) );
	run.jellySeam = await page.evaluate( () => window.__app.jellySeam() );
	for ( const mode of [ 'Modern', 'PS2' ] ) {
		await page.evaluate( ( m ) => window.__app.set( { mode: m, camera: 'space: pair + bell' } ), mode );
		await page.evaluate( () => { window.__app.frameTimes.length = 0; } );
		await wait( 5000 );
		run[ 'fps' + mode ] = await page.evaluate( () => window.__app.fps() );
		run[ 'bench' + mode ] = await page.evaluate( () => window.__app.bench( 90 ) );
		run[ 'stats' + mode ] = await page.evaluate( () => window.__app.stats() );
	}
	run.jellyTime = await page.evaluate( async () => { const a = window.__app.jellyTime(); await new Promise( ( r ) => setTimeout( r, 500 ) ); return [ a, window.__app.jellyTime() ]; } );
	run.console = log;
	report.runs.push( run );
	await page.close();
}

// ---- SEALER animation: the six poses of pose_cycle, four float_idle frames, LED face states, Modern + PS2; loop seams
if ( want( 'sealer' ) ) {
	const { page, log, loadMs, wallMs, gpu } = await open( '?shot&scene=studio', 1600, 1000, { cache: false } );
	const run = { kind: 'sealer', gpu, loadMs, wallMs, shots: [] };
	const wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
	const at = async ( name, t, ms = 350 ) => {
		await page.evaluate( ( t ) => window.__app.sealerAt( t ), t );
		await wait( ms );
		run.shots.push( await shot( page, name, null ) );
	};
	run.defaultClipStudio = await page.evaluate( () => window.__app.internals().S.sealerClip );
	for ( const mode of [ 'Modern', 'PS2' ] ) {
		const m = mode.toLowerCase();
		await page.evaluate( ( mode ) => window.__app.set( { mode, scene: 'studio', sealerClip: 'pose cycle', sealerSpeed: 0, camera: 'full body (SEALER)',
			sealerFace: { expression: '> < (source glyph)', anim: 'still' } } ), mode );
		for ( let k = 0; k < 6; k ++ ) await at( `sealer_${m}_pose${k + 1}`, k * 3 + 0.75 );
		await page.evaluate( ( mode ) => window.__app.set( { mode, scene: 'space', drift: false, sealerClip: 'float idle', sealerSpeed: 0, camera: 'full body (SEALER)' } ), mode );
		await wait( 1100 );
		for ( const t of [ 0, 4, 8, 12 ] ) await at( `sealer_${m}_float_t${t}`, t, 600 );
		await page.evaluate( () => window.__app.set( { camera: 'SEALER visor' } ) );
		for ( const [ slug, expression, anim ] of [ [ 'gtlt', '> < (source glyph)', 'still' ], [ 'happy', 'happy arc', 'still' ], [ 'heart', 'heart', 'still' ],
			[ 'xx', 'X X', 'still' ], [ 'marquee', 'U cup', 'marquee' ], [ 'scan', 'open', 'scan' ] ] ) {
			await page.evaluate( ( f ) => window.__app.set( { sealerFace: f } ), { expression, anim } );
			await wait( 350 );
			run.shots.push( await shot( page, `sealer_${m}_face_${slug}`, null ) );
		}
	}
	run.seam = await page.evaluate( () => window.__app.sealerSeam() );
	await page.evaluate( () => window.__app.set( { mode: 'Modern', drift: true, sealerSpeed: 1, camera: 'space: pair + bell', sealerFace: { expression: '> < (source glyph)', anim: 'blink' } } ) );
	run.sealerTime = await page.evaluate( async () => { const a = window.__app.sealerTime(); await new Promise( ( r ) => setTimeout( r, 500 ) ); return [ a, window.__app.sealerTime() ]; } );
	for ( const mode of [ 'Modern', 'PS2' ] ) {
		await page.evaluate( ( m ) => window.__app.set( { mode: m } ), mode );
		await wait( 1500 ); // programs compiled, env captured
		await page.evaluate( () => { window.__app.frameTimes.length = 0; } );
		await wait( 4000 );
		run[ 'fps' + mode ] = await page.evaluate( () => window.__app.fps() );
		run[ 'bench' + mode ] = await page.evaluate( () => window.__app.bench( 90 ) );
		run[ 'stats' + mode ] = await page.evaluate( () => window.__app.stats() );
	}
	run.console = log;
	report.runs.push( run );
	await page.close();
}

// ---- 8 s of the space scene with the SEALER animating: frame-exact (app.step), 30 fps, frames to %TEMP%; ffmpeg after
if ( want( 'video' ) ) {
	const mode = process.env.VIDEO_MODE || 'PS2'; // PS2 / Modern / ASCII
	const frames = Number( process.env.VIDEO_FRAMES || 240 ); // 30 fps
	const dir = join( tmpdir(), `sealer_video_${mode.toLowerCase()}` );
	mkdirSync( dir, { recursive: true } );
	const { page, log, loadMs } = await open( `?shot&mode=${mode.toLowerCase()}${ process.env.VIDEO_QUERY || '' }`, 1280, 720 );
	await page.evaluate( () => window.__app.set( { sealerClip: 'float idle', sealerSpeed: 1, camera: 'space: pair + bell', sealerFace: { expression: '> < (source glyph)', anim: 'blink' } } ) );
	await page.evaluate( () => window.__app.sealerAt( 2 ) );
	for ( let i = 0; i < frames; i ++ ) {
		if ( i === frames / 2 ) await page.evaluate( () => window.__app.set( { camera: 'SEALER visor', sealerFace: { expression: 'U cup', anim: 'marquee' } } ) );
		await page.evaluate( () => window.__app.step( 1 / 30 ) );
		await page.screenshot( { path: join( dir, `f${String( i ).padStart( 4, '0' )}.jpg` ), type: 'jpeg', quality: 95 } );
	}
	await page.evaluate( () => window.__app.resume() );
	report.runs.push( { kind: 'video', mode, loadMs, frames, dir, console: log } );
	await page.close();
}

// ---- sky presets on the main page (?shot&t=12 frozen): four skies x Modern / PS2 at the pair camera, then the URL params
if ( want( 'skies' ) ) {
	const { page, log, loadMs } = await open( '?shot&t=12', 1600, 1000, { cache: false } );
	const run = { kind: 'skies', loadMs, shots: [], builds: {} };
	const wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
	for ( const [ slug, id, color ] of [ [ 'ringed-planet', 'ringed-planet' ], [ 'eso-milky-way', 'eso-milky-way' ], [ 'ps2-painted', 'ps2-painted' ], [ 'flat-ff2d95', 'flat', '#ff2d95' ] ] ) {
		run.builds[ slug ] = await page.evaluate( ( id, color ) => window.__app.sky( id, color ), id, color ?? null );
		for ( const mode of [ 'Modern', 'PS2' ] ) {
			await page.evaluate( ( mode ) => window.__app.set( { mode, camera: 'space: pair + bell' } ), mode );
			await wait( 600 );
			run.shots.push( await shot( page, `main_sky_${ slug }_${ mode.toLowerCase() }`, null ) );
		}
	}
	run.creditEso = await page.evaluate( async () => { await window.__app.sky( 'eso-milky-way' ); return document.getElementById( 'credit' ).textContent; } );
	run.creditStudio = await page.evaluate( () => { window.__app.set( { scene: 'studio' } ); return document.getElementById( 'credit' ).textContent; } );
	await page.evaluate( () => window.__app.set( { scene: 'space' } ) );
	run.creditBack = await page.evaluate( () => document.getElementById( 'credit' ).textContent );
	await page.evaluate( () => window.__app.sky( 'nebula-teal' ) ); // back to the built-in sky
	run.console = log;
	report.runs.push( run );
	await page.close();
	for ( const q of [ '?shot&t=12&sky=aurora', '?shot&t=12&sky=flat&color=00ff00&mode=modern' ] ) { // URL params
		const o = await open( q, 1600, 1000 );
		await wait( 800 );
		const name = 'main_sky_param_' + q.split( 'sky=' )[ 1 ].replace( /[&=]/g, '_' );
		await shot( o.page, name, null );
		report.runs.push( { kind: 'skies-param', q, loadMs: o.loadMs, sky: await o.page.evaluate( () => window.__app.internals().S.sky ), console: o.log } );
		await o.page.close();
	}
}

// ---- ASCII mode (ascii.js): 4 space cameras x mono / colour / edges, the studio, two skies; frame times per cell size
if ( want( 'ascii' ) ) {
	const { page, log, loadMs, gpu } = await open( '?mode=ascii&shot&t=12', 1600, 1000, { cache: false } );
	const run = { kind: 'ascii', gpu, loadMs, shots: [], bench: {} };
	const wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
	run.defaults = await page.evaluate( () => ( { stats: window.__app.stats(), P: window.__app.ascii( {} ) } ) );
	const looks = {
		mono: { colour: 'green phosphor', background: 'black', edges: false },
		colour: { colour: 'scene colour', background: 'sky', edges: false },
		edges: { colour: 'green phosphor', background: 'black', edges: true },
	};
	const cams = { wide: 'space: wide', pair: 'space: pair + bell', face: 'space: face + lens reflection', visor: 'SEALER visor' };
	for ( const [ slug, camera ] of Object.entries( cams ) ) {
		await page.evaluate( ( camera ) => window.__app.set( { camera } ), camera );
		for ( const [ look, p ] of Object.entries( looks ) ) {
			await page.evaluate( ( p ) => window.__app.ascii( p ), p );
			await wait( 400 );
			run.shots.push( await shot( page, `ascii_${slug}_${look}`, null ) );
		}
	}
	// the SEALER visor at cell 6: enough cells across its LED face for the glyphs to draw it
	await page.evaluate( () => window.__app.set( { camera: 'SEALER visor' } ) );
	for ( const [ look, p ] of Object.entries( looks ) ) {
		await page.evaluate( ( p ) => window.__app.ascii( { ...p, cell: 6 } ), p );
		await wait( 400 );
		run.shots.push( await shot( page, `ascii_visor6_${look}`, null ) );
	}
	await page.evaluate( () => window.__app.ascii( { cell: 10 } ) );
	// skies + two-tone / amber / blocks (sky backgrounds)
	for ( const [ name, sky, color, p ] of [
		[ 'ringed_twotone', 'ringed-planet', null, { colour: 'two-tone sky', background: 'sky', edges: true } ],
		[ 'flat_ff2d95_blocks', 'flat', '#ff2d95', { colour: 'scene colour', background: 'sky', ramp: 'blocks', edges: true } ],
		[ 'eso_amber', 'eso-milky-way', null, { colour: 'amber', background: 'black', ramp: 'classic', edges: true, scanlines: 0.3 } ],
	] ) {
		await page.evaluate( ( s, c ) => window.__app.sky( s, c ), sky, color );
		await page.evaluate( ( p ) => { window.__app.ascii( p ); window.__app.set( { camera: 'space: pair + bell' } ); }, p );
		await wait( 500 );
		run.shots.push( await shot( page, `ascii_sky_${name}`, null ) );
	}
	await page.evaluate( () => { window.__app.ascii( { scanlines: 0, ramp: 'classic', colour: 'green phosphor', background: 'black', edges: true } ); return window.__app.sky( 'nebula-teal' ); } );
	// GPU-bound frame time (synchronous frames, 1-px readback) at the pair camera: Modern vs ASCII at 3 cell sizes
	await page.evaluate( () => window.__app.set( { camera: 'space: pair + bell', mode: 'Modern' } ) );
	await page.evaluate( () => window.__app.bench( 20 ) ); // warm-up (shader / env rebuilds after the sky switches)
	run.bench.modern = await page.evaluate( () => window.__app.bench( 90 ) );
	for ( const cell of [ 6, 10, 16 ] ) {
		await page.evaluate( ( cell ) => { window.__app.set( { mode: 'ASCII' } ); window.__app.ascii( { cell } ); }, cell );
		run.bench[ 'ascii' + cell ] = await page.evaluate( () => window.__app.bench( 90 ) );
	}
	await page.evaluate( () => window.__app.ascii( { cell: 10 } ) );
	await page.evaluate( () => { window.__app.frameTimes.length = 0; } );
	await wait( 4000 );
	run.fps = await page.evaluate( () => window.__app.fps() );
	run.stats = await page.evaluate( () => window.__app.stats() );
	// the studio scene
	await page.evaluate( () => window.__app.set( { scene: 'studio', camera: 'both' } ) );
	for ( const [ look, p ] of Object.entries( looks ) ) {
		await page.evaluate( ( p ) => window.__app.ascii( p ), p );
		await wait( 400 );
		run.shots.push( await shot( page, `ascii_studio_${look}`, null ) );
	}
	run.console = log;
	report.runs.push( run );
	await page.close();
}

// ---- SEALER hands: the probe's cameras (Blender root space, scripts/probe_sealer_fingers.py) on both gloves at every
// check time, Modern on a flat neutral sky, plus PS2 at the hand-to-visor frames, the SEALER visor camera and story
// beat 05. FINGERS_TAG names the set (before / after) -> checks/fingers/<tag>_*.png
if ( want( 'fingers' ) ) {
	const tag = process.env.FINGERS_TAG || 'after';
	const dir = join( OUT, 'fingers' );
	mkdirSync( dir, { recursive: true } );
	const cams = JSON.parse( readFileSync( join( web, '..', 'blend', 'sealer_fingers', 'probe.json' ), 'utf8' ) ).cams;
	const { page, log, loadMs } = await open( '?mode=modern&sky=flat&color=808080&t=0&shot&sealer=float', 640, 640, { cache: false } );
	const run = { kind: 'fingers', tag, loadMs, shots: [] };
	const wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
	const view = ( c ) => page.evaluate( ( c ) => {
		const app = window.__app, { camera, controls, sealer } = app.internals();
		app.set( { sealerClip: c.clip === 'pose_cycle' ? 'pose cycle' : 'float idle' } );
		app.sealerAt( c.t );
		const arm = sealer.getObjectByName( 'SEALER_ANIM' );
		arm.updateWorldMatrix( true, true );
		const w = ( p ) => camera.position.clone().set( p[ 0 ], p[ 2 ], - p[ 1 ] ).applyMatrix4( arm.matrixWorld ); // Blender root -> world
		camera.position.copy( w( c.pos ) );
		controls.target.copy( w( c.target ) );
		camera.fov = 2 * Math.atan( 18 / 50 ) * 180 / Math.PI;
		camera.near = 0.01;
		camera.updateProjectionMatrix();
		controls.update();
	}, c );
	for ( const [ key, c ] of Object.entries( cams ) ) {
		await view( c );
		await wait( 250 );
		await page.screenshot( { path: join( dir, `${tag}_modern_${key}.png` ) } );
		run.shots.push( key );
	}
	await page.evaluate( () => window.__app.set( { mode: 'PS2' } ) );
	for ( const key of [ 'cyc_p1_R', 'cyc_p6_R', 'idle_08_0_R', 'idle_07_0_R', 'cyc_p5_R', 'cyc_p2_L' ] ) {
		await view( cams[ key ] );
		await wait( 300 );
		await page.screenshot( { path: join( dir, `${tag}_ps2_${key}.png` ) } );
	}
	for ( const mode of [ 'Modern', 'PS2' ] ) { // the SEALER visor preset, float idle with the hand at the visor
		await page.evaluate( ( mode ) => { window.__app.set( { mode, sealerClip: 'float idle', camera: 'SEALER visor' } ); window.__app.sealerAt( 8 ); }, mode );
		await wait( 500 );
		await page.screenshot( { path: join( dir, `${tag}_visorcam_${mode.toLowerCase()}.png` ) } );
	}
	run.console = log;
	report.runs.push( run );
	await page.close();
	const st = await browser.newPage(); // story beat 05 (dutch 35 mm on SEALER's visor)
	await st.setViewport( { width: 1280, height: 720, deviceScaleFactor: 1 } );
	const slog = { errors: [], warnings: [], failed: [] };
	st.on( 'console', ( m ) => { if ( m.type() === 'error' ) slog.errors.push( m.text() ); } );
	st.on( 'pageerror', ( e ) => slog.errors.push( e.message ) );
	st.on( 'requestfailed', ( r ) => slog.failed.push( r.url() ) );
	await st.goto( URL0 + 'story.html?beat=5&t=12', { waitUntil: 'load' } );
	await st.waitForFunction( () => window.__story?.readyMs, { timeout: 120000 } );
	await wait( 2500 );
	await st.screenshot( { path: join( dir, `${tag}_story_beat05.png` ) } );
	report.runs.push( { kind: 'fingers-story', tag, console: slog } );
	await st.close();
}

// ---- Blender lookdev shots rebuilt in three.js (same camera, frame, lights) for compare.jpg
for ( const which of [ 'hero', 'portrait' ] ) {
	if ( ! want( which ) ) continue;
	const { page, log, loadMs } = await open( `?compare=${which}&shot`, 1080, 1350 );
	await shot( page, `three_${which}`, null );
	await shot( page, `three_${which}_agx_plain`, { toneMapping: 'AgX' } ); // without the look emulation
	report.runs.push( { kind: 'compare', which, loadMs, console: log } );
	await page.close();
	const m = await open( `?compare=${which}&shot&mask`, 1080, 1350 );
	await shot( m.page, `three_${which}_mask`, null );
	report.runs.push( { kind: 'compare-mask', which, loadMs: m.loadMs, console: m.log } );
	await m.page.close();
}

await browser.close();
report.consoleErrors = report.runs.reduce( ( n, r ) => n + r.console.errors.length + r.console.failed.length, 0 );
writeFileSync( join( OUT, only.length ? `report_${only.join( '_' )}.json` : 'report.json' ), JSON.stringify( report, null, 1 ) );
console.log( JSON.stringify( report.runs.map( ( r ) => ( { kind: r.kind, which: r.which, gpu: r.gpu, loadMs: r.loadMs, fps: r.fps, bench: r.bench, stats: r.stats, errors: r.console.errors, failed: r.console.failed, warnings: r.console.warnings.slice( 0, 5 ) } ) ), null, 1 ) );
console.log( 'SHOOT_OK consoleErrors=' + report.consoleErrors );
