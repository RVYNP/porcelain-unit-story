// Headless checks for the explainer (explainer.js / .css / _copy.json) (NODE_MODULES = puppeteer-core):
//   node tools/shoot_explainer.mjs [identity] [shots] [a11y]      -> checks/explainer/*.png, checks/explainer_report.json
// identity: capture URLs (main ?shot&t=12, story ?beat=N&t=12) with the explainer vs the same page with explainer.* stubbed
//           out (empty files), in the same browser at the same moment: must be pixel-identical (tools/story_diff.py).
// shots:    the column open on the main page (PS2, Modern), the story on green, the editor, a phone, ragged / justified, pointing.
// a11y:     ? key, focus on open, Tab trap both ways, Esc, focus return, aria wiring, ? typed into a text field.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const require = createRequire( join( process.env.NODE_MODULES || join( web, 'node_modules' ), 'x.js' ) );
const puppeteer = require( 'puppeteer-core' );
const BASE = process.env.BASE || 'http://localhost:5178/';
const out = join( web, 'checks', 'explainer' );
mkdirSync( join( out, 'identity', 'with' ), { recursive: true } );
mkdirSync( join( out, 'identity', 'without' ), { recursive: true } );
const want = process.argv.slice( 2 );
const run = ( k ) => ! want.length || want.includes( k );
const reportPath = join( web, 'checks', 'explainer_report.json' );
const report = existsSync( reportPath ) ? JSON.parse( readFileSync( reportPath, 'utf8' ) ) : {};

const browser = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
	userDataDir: join( tmpdir(), 'pu3js_chrome_profile_xp' ),
	args: [ '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars' ] } );
const console_ = [];
async function open( url, { w = 1600, h = 1000, dpr = 1, mobile = false, stub = false, tag = url } = {} ) {
	const page = await browser.newPage();
	await page.setViewport( { width: w, height: h, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile } );
	page.on( 'console', ( m ) => { if ( [ 'error', 'warn', 'warning' ].includes( m.type() ) ) console_.push( { tag, stub, type: m.type(), text: m.text() } ); } );
	page.on( 'pageerror', ( e ) => console_.push( { tag, stub, type: 'pageerror', text: e.message } ) );
	page.on( 'requestfailed', ( r ) => console_.push( { tag, stub, type: 'requestfailed', text: r.url() } ) );
	await page.setRequestInterception( true );
	page.on( 'request', ( r ) => {
		const m = stub && r.url().match( /\/explainer(_copy)?\.(js|css|json)(\?|$)/ );
		if ( m ) r.respond( { status: 200, contentType: { js: 'text/javascript', css: 'text/css', json: 'application/json' }[ m[ 2 ] ], body: m[ 2 ] === 'json' ? '{}' : '' } );
		else r.continue();
	} );
	await page.goto( BASE + url, { waitUntil: 'load', timeout: 180000 } );
	if ( /story\.html/.test( url ) ) await page.waitForFunction( () => window.__story?.readyMs, { timeout: 180000, polling: 100 } );
	else await page.waitForFunction( () => window.__app?.loadMs, { timeout: 180000, polling: 100 } );
	if ( ! stub ) await page.waitForFunction( () => document.querySelector( '.xp-launch' ), { timeout: 20000, polling: 50 } );
	await frames( page, 14 );
	return page;
}
const frames = ( page, n ) => page.evaluate( ( n ) => new Promise( ( r ) => { let i = 0; const f = () => ( ++ i >= n ? r() : requestAnimationFrame( f ) ); requestAnimationFrame( f ); } ), n );
const settle = ( page ) => page.evaluate( () => new Promise( ( r ) => setTimeout( r, 450 ) ) ).then( () => frames( page, 6 ) );
// hover a dotted term / glossary entry: scroll the column (not the page) so it shows, move the mouse onto it
async function hoverTerm( page, sel ) {
	const p = await page.evaluate( ( sel ) => {
		const el = document.querySelector( sel ), sc = document.querySelector( '.xp-scroll' );
		const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top;
		if ( top < 60 || top > sc.clientHeight - 80 ) sc.scrollTop += top - sc.clientHeight * 0.45;
		const r = el.getBoundingClientRect();
		return { x: r.left + Math.min( 20, r.width / 2 ), y: r.top + r.height / 2 };
	}, sel );
	await page.mouse.move( p.x, p.y );
	await settle( page );
}

// ------------------------------------------------------------------------------------------------ identity
if ( run( 'identity' ) ) {
	const stops = [ [ 'main_ps2', '?shot&t=12' ], [ 'main_modern', '?shot&t=12&mode=modern' ], [ 'story_b02', 'story.html?beat=2&t=12' ], [ 'story_b05', 'story.html?beat=5&t=12' ], [ 'story_b07', 'story.html?beat=7&t=12' ] ];
	const only = process.env.STOPS ? process.env.STOPS.split( ',' ) : null; // STOPS=story_b07,main_modern: a subset
	for ( const [ name, url ] of stops.filter( ( [ n ] ) => ! only || only.includes( n ) ) ) for ( const stub of [ false, true ] ) {
		const page = await open( url, { stub, tag: name } );
		await page.screenshot( { path: join( out, 'identity', stub ? 'without' : 'with', name + '.png' ) } );
		if ( ! stub ) report[ 'launch_hidden_' + name ] = await page.evaluate( () => document.querySelector( '.xp-launch' ).hidden );
		await page.close();
	}
}

// ------------------------------------------------------------------------------------------------ shots
if ( run( 'shots' ) ) {
	const shots = [];
	const shot = async ( name, url, opts = {}, act = null ) => {
		const page = await open( url, { ...opts, tag: name } );
		await settle( page );
		if ( act ) await act( page );
		await page.screenshot( { path: join( out, name + '.png' ) } );
		const m = await page.evaluate( () => { // measure: characters per rendered line over the column's body paragraphs (sidenotes excluded)
			const xp = document.querySelector( '.xp' ), ps = [ ...document.querySelectorAll( '.xp-sec p:not(.xp-lede)' ) ].filter( ( x ) => x.offsetWidth ).slice( 0, 6 );
			if ( ! xp || ! ps.length ) return null;
			const lines = [];
			for ( const p of ps ) {
				const top = p.getBoundingClientRect().top, lh = parseFloat( getComputedStyle( p ).lineHeight ) || 27;
				const rows = new Map(), w = document.createTreeWalker( p, NodeFilter.SHOW_TEXT, { acceptNode: ( n ) => ( n.parentElement.closest( '.xp-note, .xp-ref' ) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT ) } );
				for ( let n; ( n = w.nextNode() ); ) for ( let i = 0; i < n.length; i ++ ) {
					const r = document.createRange(); r.setStart( n, i ); r.setEnd( n, i + 1 );
					const rc = r.getClientRects()[ 0 ]; if ( ! rc ) continue;
					const k = Math.floor( ( rc.top + rc.height / 2 - top ) / lh ); rows.set( k, ( rows.get( k ) ?? 0 ) + 1 );
				}
				lines.push( ...[ ...rows.values() ].slice( 0, - 1 ) ); // full lines only
			}
			const p = ps[ 0 ], cs = getComputedStyle( p );
			return { open: xp.classList.contains( 'xp-open' ), panelPx: Math.round( xp.getBoundingClientRect().width ), measurePx: Math.round( p.clientWidth ),
				charsPerLine: { mean: Math.round( lines.reduce( ( a, b ) => a + b, 0 ) / lines.length ), min: Math.min( ...lines ), max: Math.max( ...lines ), lines: lines.length },
				fontPx: parseFloat( cs.fontSize ), align: cs.textAlign, hyphens: cs.hyphens, font: cs.fontFamily.split( ',' )[ 0 ] };
		} );
		shots.push( { name, url, ...m } );
		await page.close();
	};
	await shot( 'main_closed', '', {} );
	await shot( 'main_ps2_open', '?explain=1,ragged&t=12', {}, ( p ) => hoverTerm( p, '#xp-s-looking .xp-term[data-term="three-js"]' ) );
	await shot( 'main_ps2_point_jelly', '?explain=pieces,ragged&t=12', {}, ( p ) => hoverTerm( p, '#xp-s-pieces .xp-term[data-term="jelly"]' ) );
	await shot( 'main_point_gui', '?explain=glossary,ragged&t=12', {}, ( p ) => hoverTerm( p, '#xp-g-dither' ) );
	await shot( 'main_modern_justified', '?mode=modern&explain=justify&t=12', {}, ( p ) => hoverTerm( p, '#xp-s-looking .xp-term[data-term="porcelain-unit"], #xp-s-pieces .xp-term[data-term="porcelain-unit"]' ) );
	await shot( 'story_closed', 'story.html?beat=2', {} );
	await shot( 'story_green_ragged', 'story.html?beat=2&t=12&explain=1,ragged', {}, ( p ) => hoverTerm( p, '#xp-s-story .xp-term[data-term="beat"]' ) );
	await shot( 'story_green_justified', 'story.html?beat=5&t=12&explain=justify', {} );
	await shot( 'editor_open', 'story.html?edit&beat=4&explain=1,ragged', {}, ( p ) => hoverTerm( p, '#xp-g-marker' ) );
	await shot( 'mobile_story_closed', 'story.html?beat=3&mobile=1', { w: 390, h: 844, dpr: 2, mobile: true } );
	await shot( 'mobile_story_open', 'story.html?beat=3&t=12&explain=1,ragged', { w: 390, h: 844, dpr: 2, mobile: true } );
	await shot( 'mobile_main_justified', '?explain=pieces,justify&t=12', { w: 390, h: 844, dpr: 2, mobile: true } );
	report.shots = shots;
}

// ------------------------------------------------------------------------------------------------ a11y
if ( run( 'a11y' ) ) {
	const page = await open( '', { tag: 'a11y' } );
	const r = {};
	const st = () => page.evaluate( () => {
		const xp = document.getElementById( 'xp' ), a = document.activeElement;
		return { open: xp.classList.contains( 'xp-open' ), inert: xp.inert, active: a.id || a.className || a.tagName, inside: xp.contains( a ), expanded: document.querySelector( '.xp-launch' ).getAttribute( 'aria-expanded' ) };
	} );
	r.aria = await page.evaluate( () => {
		const xp = document.getElementById( 'xp' ), l = document.querySelector( '.xp-launch' ), c = xp.querySelector( '.xp-close' );
		return { role: xp.getAttribute( 'role' ), modal: xp.getAttribute( 'aria-modal' ), labelledby: document.getElementById( xp.getAttribute( 'aria-labelledby' ) )?.textContent,
			launchLabel: l.getAttribute( 'aria-label' ), launchControls: l.getAttribute( 'aria-controls' ), closeLabel: c.getAttribute( 'aria-label' ),
			setPressed: [ ...xp.querySelectorAll( '[data-set]' ) ].map( ( b ) => b.textContent + '=' + b.getAttribute( 'aria-pressed' ) ), notesRole: xp.querySelectorAll( '[role=note]' ).length,
			navLabel: xp.querySelector( 'nav' ).getAttribute( 'aria-label' ), sections: xp.querySelectorAll( 'section[aria-labelledby]' ).length };
	} );
	r.closed = await st();
	await page.keyboard.type( '?' );
	await settle( page );
	r.afterQuestionKey = await st();
	const n = await page.evaluate( () => [ ...document.querySelectorAll( '#xp a[href], #xp button' ) ].length );
	let escaped = 0;
	for ( let i = 0; i < n + 3; i ++ ) { await page.keyboard.press( 'Tab' ); if ( ! ( await st() ).inside ) escaped ++; }
	r.tabForward = { presses: n + 3, focusables: n, leftThePanel: escaped };
	escaped = 0;
	for ( let i = 0; i < 6; i ++ ) { await page.keyboard.down( 'Shift' ); await page.keyboard.press( 'Tab' ); await page.keyboard.up( 'Shift' ); if ( ! ( await st() ).inside ) escaped ++; }
	r.tabBackward = { presses: 6, leftThePanel: escaped };
	await page.keyboard.press( 'Escape' );
	await settle( page );
	r.afterEsc = await st();
	await page.click( '.xp-launch' );
	await settle( page );
	r.afterClick = await st();
	await page.keyboard.press( 'Escape' );
	await settle( page );
	// ? typed into a lil-gui text field (SEALER -> marquee text) must not open it
	r.typedInField = await page.evaluate( () => {
		const f = [ ...document.querySelectorAll( '.lil-gui input[type=text]' ) ][ 0 ];
		if ( ! f ) return 'no text field';
		f.focus();
		f.dispatchEvent( new KeyboardEvent( 'keydown', { key: '?', bubbles: true } ) );
		const open = document.getElementById( 'xp' ).classList.contains( 'xp-open' );
		f.blur();
		return { opened: open };
	} );
	// does this browser hyphenate English (hyphens: auto needs its dictionary)? a long word in a narrow box wraps only if so
	r.hyphenation = await page.evaluate( () => {
		const box = ( h ) => { const d = document.createElement( 'div' ); d.lang = 'en'; d.style.cssText = `position:absolute;width:70px;font:16px serif;hyphens:${ h };-webkit-hyphens:${ h }`; d.textContent = 'internationalization'; document.body.append( d ); const v = d.offsetHeight; d.remove(); return v; };
		return { autoHeight: box( 'auto' ), manualHeight: box( 'manual' ), works: box( 'auto' ) > box( 'manual' ) };
	} );
	report.a11y = r;
	await page.close();
}
// ------------------------------------------------------------------------------------------------ public (only when asked: BASE = the static dist_public server)
if ( want.includes( 'public' ) ) {
	const page = await open( 'story.html?beat=5&t=12&explain=1,ragged', { tag: 'public' } );
	await settle( page );
	report.public = { base: BASE, ...( await page.evaluate( () => ( { open: document.getElementById( 'xp' )?.classList.contains( 'xp-open' ), sections: document.querySelectorAll( '.xp-sec' ).length, editor: !! document.querySelector( '.story-editor' ) } ) ) ) };
	await page.screenshot( { path: join( out, 'public_story_b05.png' ) } );
	await page.close();
}
await browser.close();
const seen = console_.filter( ( c ) => ! c.stub );
if ( want.length === 1 && want[ 0 ] === 'public' ) report.public.console = seen;
else { report.console = seen; report.consoleStubRuns = console_.filter( ( c ) => c.stub ).length; }
writeFileSync( reportPath, JSON.stringify( report, null, '\t' ) );
console.log( 'EXPLAINER_OK console', seen.length, JSON.stringify( seen.slice( 0, 6 ) ) );
