// Headless test of the Theatre story editor (story.html?edit) and its round trip through the files.
// Run:  node tools/shoot_story_editor.mjs
// 1. backs up story_scene.json / story_copy.json / story_theatre.json; 2. opens the editor (console must be clean),
// screenshots it with Theatre's timeline + graph editor; 3. adds a beat (save + reload), keys the camera twice in it,
// adds a warped text layer, saves; 4. screenshots the fly view (frustum + gizmo); 5. reloads story.html (no editor) at
// the new beat and checks it renders the beat, the keyed camera and the layer; 6. restores the three files.
// Writes web/checks/story_editor.png, story_editor_fly.png, story/editor_test_story.png, story_editor_report.json.
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const require = createRequire( join( process.env.NODE_MODULES || join( web, 'node_modules' ), 'x.js' ) );
const puppeteer = require( 'puppeteer-core' );
const URL0 = process.env.URL || 'http://localhost:5178/';
const FILES = [ 'story_scene.json', 'story_copy.json', 'story_theatre.json' ];
const keep = join( tmpdir(), 'story_editor_test_originals' );
mkdirSync( keep, { recursive: true } );
for ( const f of FILES ) copyFileSync( join( web, f ), join( keep, f ) );
const report = { console: [], steps: {} };
const wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
const browser = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
	userDataDir: join( tmpdir(), 'pu3js_chrome_profile' ),
	args: [ '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars' ] } );
try {
	const page = await browser.newPage();
	await page.setViewport( { width: 1600, height: 1000, deviceScaleFactor: 1 } );
	const log = ( kind ) => ( m ) => report.console.push( `${ kind }: ${ typeof m === 'string' ? m : m.text?.() ?? m.message }` );
	page.on( 'console', ( m ) => { if ( m.type() === 'error' || m.type() === 'warn' ) log( m.type() )( m ); } );
	page.on( 'pageerror', ( e ) => report.console.push( 'pageerror: ' + e.message ) );
	page.on( 'requestfailed', ( r ) => report.console.push( 'failed: ' + r.url() ) );
	const ready = () => page.waitForFunction( () => window.__story?.readyMs && window.__editor, { timeout: 180000, polling: 100 } );
	// Theatre's sequence editor renders in a shadow root; the graph-editor toggle sits ~36 px right of a prop's name:
	// click it for the first three rows named x / y / z in the left column (Camera → position x, y, z)
	const graphToggles = async () => {
		const at = await page.evaluate( () => {
			const root = document.querySelector( '#theatrejs-studio-root' ).shadowRoot;
			return [ ...root.querySelectorAll( '*' ) ].filter( ( e ) => ! e.children.length && [ 'x', 'y', 'z' ].includes( e.textContent.trim() ) && e.getBoundingClientRect().x < 420 && e.getBoundingClientRect().y > 500 )
				.map( ( e ) => { const r = e.getBoundingClientRect(); return [ r.right, r.y + r.height / 2 ]; } ).sort( ( a, b ) => a[ 1 ] - b[ 1 ] ).slice( 0, 3 );
		} );
		for ( const [ x, y ] of at ) { await page.mouse.click( x + 36, y ); await wait( 150 ); }
		return at.length;
	};

	// ---- open the editor at beat 2, Camera selected: properties + sequence editor; the graph editor for the camera
	await page.goto( URL0 + 'story.html?edit&beat=2&t=12', { waitUntil: 'load', timeout: 180000 } );
	await ready();
	report.steps.open = await page.evaluate( () => ( { beats: window.__story.beats.length, position: window.__story.theatre.sheet.sequence.position, layers: window.__story.layers() } ) );

	// ---- add a beat after 'god' (saves + reloads)
	await Promise.all( [ page.waitForNavigation( { timeout: 180000 } ), page.evaluate( () => { window.__editor.addBeat( 'god' ); } ) ] );
	await ready();
	report.steps.addBeat = await page.evaluate( () => ( { beats: window.__story.beats.map( ( b ) => b.id ), markers: window.__editor.files().theatre.sheetsById.Story.sequence.markers.map( ( m ) => [ m.label, m.position ] ) } ) );

	// ---- camera keys in the new beat (index 3: 3.0 .. 4.0), then a warped text layer at 3.5, then save
	report.steps.keys = await page.evaluate( async () => {
		const E = window.__editor, seq = window.__story.theatre.sheet.sequence;
		seq.position = 3.0;
		E.setCameraKey( [ 10, 30, 25 ], [ 0, 2, 0 ], { anchor: 'world', lens: 35, roll: 8 } );
		seq.position = 3.9;
		E.setCameraKey( { x: - 12, y: 6, z: 14 }, { x: 0, y: 2, z: 0 }, { anchor: 'world', lens: 50, roll: - 5 } );
		seq.position = 3.5;
		await new Promise( ( r ) => setTimeout( r, 500 ) ); // a few 30 fps frames: the keyed camera is applied
		const cam = window.__story.theatre.objects.camera.value;
		const def = E.addLayer( { text: 'Hello jelly', font: 'display', distance: 8 } );
		E.setLayer( def.id, { wave: { amp: 0.35, freq: 0.9, speed: 2, ampZ: 0.25 }, twist: 0.05, tracking: 0.15, bulge: 0.4, bulgeRadius: 2, outline: 0.12, colour: { r: 1, g: 1, b: 1, a: 1 } } );
		E.select( def.id );
		const saved = await E.save();
		const { camera } = window.__app.internals();
		return { camAt35: cam, cameraWhenAdded: camera.position.toArray(), layer: def.id, place: def.place, size: def.size, text: window.__story.copy.lines[ def.copy ], saved };
	} );
	await wait( 600 );
	await page.evaluate( () => window.__editor.studio.setSelection( [ window.__story.theatre.objects.camera ] ) );
	await wait( 800 );
	report.steps.graphToggles = await graphToggles();
	await wait( 1200 );
	await page.screenshot( { path: join( web, 'checks', 'story_editor.png' ) } );

	// ---- fly view: the shot camera's frustum and the gizmo on the new layer
	report.steps.fly = await page.evaluate( async ( id ) => {
		const E = window.__editor, { camera, controls } = window.__app.internals();
		E.studio.setSelection( [ window.__story.theatre.objects.layers.get( id ) ] );
		const S = camera.position.clone(); // the keyed shot camera, before flying off
		E.setFly( true );
		E.gui.close(); // the panel folded to its title, so the view shows
		const m = window.__story.engine.LAYERS.find( ( l ) => l.id === id ).line.mesh.position.clone();
		const mid = m.clone().add( S ).multiplyScalar( 0.5 ), side = S.clone().sub( m ).cross( camera.up.clone().set( 0, 1, 0 ) ).normalize();
		camera.position.copy( mid ).addScaledVector( side, 13 ).add( side.set( 0, 2.5, 0 ) ); // side-on to the shot: layer, gizmo, frustum
		controls.target.copy( mid ).add( side.set( 0, - 3.5, 0 ) ); // aimed low: they sit above Theatre's sequence editor
		controls.update();
		await new Promise( ( r ) => setTimeout( r, 600 ) );
		return { frustum: E.frustum.visible, gizmoOn: !! E.gizmo.object, gizmoOnLayer: E.gizmo.object?.name };
	}, report.steps.keys.layer );
	await page.screenshot( { path: join( web, 'checks', 'story_editor_fly.png' ) } );
	await page.close();

	// ---- the plain story (no editor, core only) at the new beat: beat count, keyed camera, the layer
	const story = await browser.newPage();
	await story.setViewport( { width: 1600, height: 1000, deviceScaleFactor: 1 } );
	story.on( 'console', ( m ) => { if ( m.type() === 'error' || m.type() === 'warn' ) report.console.push( `story ${ m.type() }: ${ m.text() }` ); } );
	story.on( 'pageerror', ( e ) => report.console.push( 'story pageerror: ' + e.message ) );
	await story.goto( URL0 + 'story.html?beat=4&t=12', { waitUntil: 'load', timeout: 180000 } );
	await story.waitForFunction( () => window.__story?.readyMs, { timeout: 180000, polling: 100 } );
	await story.evaluate( () => new Promise( ( r ) => { let i = 0; const f = () => ( ++ i >= 14 ? r() : requestAnimationFrame( f ) ); requestAnimationFrame( f ); } ) );
	report.steps.story = await story.evaluate( () => {
		const { camera } = window.__app.internals();
		const l = window.__story.engine.LAYERS.find( ( x ) => x.id === 'text' ), U = l?.line.U;
		return { layer: l && { pos: l.line.mesh.position.toArray(), opacity: U.uOpacity.value, size: U.uSize.value, colour: U.uColor.value.toArray(), stroke: U.uStroke.value, fill: U.uFill.value, ndc: l.line.mesh.position.clone().project( camera ).toArray() },
			beats: window.__story.beats.map( ( b ) => b.id ), beat: window.__story.beat(), layers: window.__story.layers(), studioLoaded: !! document.querySelector( '#theatrejs-studio-root' ),
			camera: camera.position.toArray().map( ( v ) => +v.toFixed( 3 ) ), caption: document.getElementById( 'cap-k' ).textContent };
	} );
	await story.screenshot( { path: join( web, 'checks', 'story', 'editor_test_story.png' ) } );
	await story.close();

	// ---- remove beats: the first beat (owns wall, ring, ceiling, ribbon, tags: they also show later, so they stay) and
	// 'shoulder' (its own 'still' only shows there: a confirm first; dismissed = nothing changes)
	const ed = await browser.newPage();
	await ed.setViewport( { width: 1600, height: 1000, deviceScaleFactor: 1 } );
	const dialogs = [];
	ed.on( 'dialog', ( d ) => { dialogs.push( d.message() ); d.dismiss(); } );
	ed.on( 'console', ( m ) => { if ( m.type() === 'error' || m.type() === 'warn' ) report.console.push( `remove ${ m.type() }: ${ m.text() }` ); } );
	ed.on( 'pageerror', ( e ) => report.console.push( 'remove pageerror: ' + e.message ) );
	const edReady = () => ed.waitForFunction( () => window.__editor && window.__story?.readyMs, { timeout: 180000, polling: 100 } );
	await ed.goto( URL0 + 'story.html?edit&beat=1&t=12', { waitUntil: 'load', timeout: 180000 } );
	await edReady();
	const snap = () => ed.evaluate( () => {
		const f = window.__editor.files(), keys0 = [];
		for ( const o of Object.values( f.theatre.sheetsById.Story.sequence.tracksByObject ) ) for ( const t of Object.values( o.trackData ) ) keys0.push( ...t.keyframes.filter( ( k ) => k.position === 0 ).map( () => 1 ) );
		return { beats: f.scene.beats.map( ( b ) => b.id ), layers: Object.fromEntries( f.scene.layers.map( ( l ) => [ l.id, [ l.beat, l.windows.map( ( w ) => w.slice( 0, 2 ) ) ] ] ) ), keysAt0: keys0.length };
	} );
	const before = await snap();
	await ed.evaluate( () => window.__editor.removeBeat( 'shoulder' ) ); // dialog dismissed
	const dismissed = await snap();
	await Promise.all( [ ed.waitForNavigation( { timeout: 180000 } ), ed.evaluate( () => { window.__editor.removeBeat( 'wide', true ); } ) ] );
	await edReady();
	const afterWide = await snap();
	report.steps.removeBeat = {
		dialog: dialogs[ 0 ], dismissedUnchanged: JSON.stringify( dismissed ) === JSON.stringify( before ),
		before: { beats: before.beats, wall: before.layers.wall, ring: before.layers.ring, field0: before.layers.field0, keysAt0: before.keysAt0, layers: Object.keys( before.layers ).length },
		afterWide: { beats: afterWide.beats, wall: afterWide.layers.wall, ring: afterWide.layers.ring, field0: afterWide.layers.field0, keysAt0: afterWide.keysAt0, layers: Object.keys( afterWide.layers ).length,
			gone: Object.keys( before.layers ).filter( ( id ) => ! afterWide.layers[ id ] ) },
		live: await ed.evaluate( () => window.__story.layers() ),
	};
	await ed.close();
} finally {
	await browser.close();
	for ( const f of FILES ) copyFileSync( join( keep, f ), join( web, f ) ); // restore the originals
	report.restored = FILES.every( ( f ) => readFileSync( join( keep, f ), 'utf8' ) === readFileSync( join( web, f ), 'utf8' ) );
	writeFileSync( join( web, 'checks', 'story_editor_report.json' ), JSON.stringify( report, null, '\t' ) );
	console.log( JSON.stringify( report, null, 1 ).slice( 0, 5000 ) );
}
