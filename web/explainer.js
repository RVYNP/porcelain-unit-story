// explainer.js: the "?" explainer for people who don't know three.js, on index.html, story.html and story.html?edit.
// A reading column that slides over the scene from the left (a full-screen sheet on phones). Every word is in
// explainer_copy.json (its "_howto" lists the marks). Open: the ? button, the ? key, or ?explain=1 in the address
// (?explain=justify sets the text justified, ?explain=<section id> opens at that section). Esc closes.
// It never touches the render: it is DOM only, and it reads window.__app (main.js) only to place its "point at it"
// marker. The button is hidden in capture URLs (?shot, ?t=) unless ?explain is given, so stills stay pixel-identical.
const Q = new URLSearchParams( location.search );
const LOCAL = [ 'localhost', '127.0.0.1' ].includes( location.hostname );
const PAGE = /story\.html$/i.test( location.pathname ) ? ( Q.has( 'edit' ) && LOCAL ? 'editor' : 'story' ) : 'main';
const ASKED = Q.has( 'explain' );
const TOKENS = ( Q.get( 'explain' ) ?? '' ).toLowerCase().split( /[\s,.]+/ ).filter( Boolean );
const CAPTURE = Q.has( 'shot' ) || Q.has( 't' );
const REDUCED = matchMedia( '(prefers-reduced-motion: reduce)' );
const STORE = 'pu3js-explainer-setting';

const esc = ( s ) => String( s ).replace( /[&<>"']/g, ( c ) => ( { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } )[ c ] );
const slug = ( s ) => String( s ).toLowerCase().replace( /[^a-z0-9]+/g, '-' ).replace( /^-|-$/g, '' );
const visible = ( el ) => el.getClientRects().length > 0 && getComputedStyle( el ).visibility !== 'hidden';

let copy, gloss, root, launch, scroller, pin, isOpen = false, returnTo = null, noteN = 0;

fetch( new URL( './explainer_copy.json', import.meta.url ), { cache: 'no-cache' } )
	.then( ( r ) => r.json() )
	.then( ( c ) => {
		copy = c;
		gloss = new Map( c.glossary.map( ( g ) => [ g.term.toLowerCase(), g ] ) );
		build();
		if ( ASKED ) show( TOKENS.find( ( t ) => c.sections[ t ] || t === 'glossary' || t === 'credits' ), true );
	} )
	.catch( ( e ) => console.error( 'explainer:', e ) );

// ------------------------------------------------------------------------------------------------ text marks
// `code`, [[Term]] / [[Term|shown]], **bold**, *italic*; ^[sidenote] (handled in inline())
function marks( s ) {
	return String( s ).split( '`' ).map( ( seg, k ) => ( k % 2 ? `<code>${ esc( seg ) }</code>` : esc( seg )
		.replace( /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, ( _, t, shown ) => termLink( t, shown ?? t ) )
		.replace( /\*\*(.+?)\*\*/g, '<strong>$1</strong>' )
		.replace( /\*(.+?)\*/g, '<em>$1</em>' )
		.replace( /(\d) (?=(mm|m|MB|GB|ms|s|fps|px|nm)\b)/g, '$1&nbsp;' ) ) ).join( '' ); // 200 mm stays on one line
}
function termLink( t, shown ) {
	const g = gloss.get( t.trim().toLowerCase().replace( /&amp;/g, '&' ) );
	return g ? `<a class="xp-term" href="#xp-g-${ slug( g.term ) }" data-term="${ slug( g.term ) }">${ shown }</a>` : shown;
}
function inline( s ) {
	let out = '', i = 0;
	for ( ;; ) {
		const k = s.indexOf( '^[', i );
		if ( k < 0 ) return out + marks( s.slice( i ) );
		out += marks( s.slice( i, k ) );
		let depth = 1, j = k + 2;
		for ( ; j < s.length && depth; j ++ ) depth += s[ j ] === '[' ? 1 : s[ j ] === ']' ? - 1 : 0;
		const n = ++ noteN;
		out += `<sup class="xp-ref" aria-hidden="true">${ n }</sup><span class="xp-note" role="note"><span class="xp-note-n" aria-hidden="true">${ n }</span><span class="xp-sr">Note ${ n }: </span>${ marks( s.slice( k + 2, j - 1 ) ) }</span>`;
		i = j;
	}
}
function block( b ) {
	if ( typeof b === 'string' ) return `<p>${ inline( b ) }</p>`;
	if ( b.h ) return `<h3 class="xp-h3">${ marks( b.h ) }</h3>`;
	if ( b.list ) return `<ul class="xp-list">${ b.list.map( ( x ) => `<li>${ inline( x ) }</li>` ).join( '' ) }</ul>`;
	if ( b.steps ) return `<ol class="xp-steps">${ b.steps.map( ( x ) => `<li>${ inline( x ) }</li>` ).join( '' ) }</ol>`;
	if ( b.defs ) return `<dl class="xp-defs">${ b.defs.map( ( [ a, d ] ) => `<dt>${ marks( a ) }</dt><dd>${ inline( d ) }</dd>` ).join( '' ) }</dl>`;
	return '';
}

// ------------------------------------------------------------------------------------------------ DOM
function build() {
	const u = copy.ui, ids = Object.keys( copy.sections );
	const order = ( copy.order?.[ PAGE ] ?? ids ).filter( ( id ) => copy.sections[ id ] );
	const num = ( id ) => String( ids.indexOf( id ) + 1 ).padStart( 2, '0' ); // fixed numbers, so "section 04" in the copy stays true
	noteN = 0;

	launch = document.createElement( 'button' );
	launch.type = 'button';
	launch.className = 'xp-launch';
	launch.setAttribute( 'aria-label', u.launchLabel );
	launch.setAttribute( 'aria-haspopup', 'dialog' );
	launch.setAttribute( 'aria-controls', 'xp' );
	launch.setAttribute( 'aria-expanded', 'false' );
	launch.innerHTML = `<span class="xp-q" aria-hidden="true">${ esc( u.launchShort ) }</span><span class="xp-launch-t" aria-hidden="true">${ esc( u.launch ) }</span>`;
	launch.hidden = CAPTURE && ! ASKED;
	launch.addEventListener( 'click', () => ( isOpen ? hide() : show() ) );

	root = document.createElement( 'aside' );
	root.id = 'xp';
	root.className = `xp xp-page-${ PAGE }`;
	root.setAttribute( 'role', 'dialog' );
	root.setAttribute( 'aria-modal', 'true' );
	root.setAttribute( 'aria-labelledby', 'xp-title' );
	root.inert = true;
	const sections = order.map( ( id, k ) => {
		const s = copy.sections[ id ];
		return `<section class="xp-sec" id="xp-s-${ id }" aria-labelledby="xp-h-${ id }">
			<h2 class="xp-h2" id="xp-h-${ id }" tabindex="-1"><span class="xp-num">${ num( id ) }</span><span>${ marks( s.title ) }</span>${ k === 0 ? `<span class="xp-here">${ esc( u.here ) }</span>` : '' }</h2>
			<p class="xp-lede">${ marks( s.lede ) }</p>${ s.body.map( block ).join( '' ) }</section>`;
	} ).join( '' );
	const glossary = copy.glossary.map( ( g ) => `<dt id="xp-g-${ slug( g.term ) }" data-term="${ slug( g.term ) }" tabindex="-1"${ g.points ? ' class="xp-can-point"' : '' }>${ marks( g.term ) }</dt><dd>${ marks( g.def ) }</dd>` ).join( '' );
	root.innerHTML = `
		<div class="xp-bar">
			<span class="xp-bar-t"><span class="xp-bar-k">${ esc( u.bar ) } · </span><span>${ esc( u.pages?.[ PAGE ] ?? PAGE ) }</span></span>
			<div class="xp-set" role="group" aria-label="${ esc( u.setLabel ) }">
				<button type="button" data-set="ragged">${ esc( u.ragged ) }</button><button type="button" data-set="justify">${ esc( u.justify ) }</button>
			</div>
			<button type="button" class="xp-close" aria-label="${ esc( u.closeLabel ) }"><b aria-hidden="true">×</b><span aria-hidden="true">${ esc( u.close ) }</span></button>
		</div>
		<div class="xp-scroll" tabindex="-1">
			<div class="xp-col">
				<p class="xp-kick">${ esc( u.dialogLabel ) }</p>
				<h1 class="xp-h1" id="xp-title" tabindex="-1">${ marks( copy.title ) }</h1>
				<p class="xp-intro">${ marks( copy.intro ) }</p>
				<nav class="xp-toc" aria-label="${ esc( u.contents ) }"><h2>${ esc( u.contents ) }</h2><ol>
					${ order.map( ( id ) => `<li><a href="#xp-s-${ id }" data-go="xp-h-${ id }"><span class="xp-num">${ num( id ) }</span>${ marks( copy.sections[ id ].title ) }</a></li>` ).join( '' ) }
					<li><a href="#xp-s-glossary" data-go="xp-h-glossary"><span class="xp-num">G</span>${ esc( u.glossary ) }</a></li>
					<li><a href="#xp-s-credits" data-go="xp-h-credits"><span class="xp-num">C</span>${ esc( u.credits ) }</a></li>
				</ol><p class="xp-tip">${ marks( u.pointHint ) }</p></nav>
				${ sections }
				<section class="xp-sec xp-gloss" id="xp-s-glossary" aria-labelledby="xp-h-glossary">
					<h2 class="xp-h2" id="xp-h-glossary" tabindex="-1"><span class="xp-num">G</span><span>${ esc( u.glossary ) }</span></h2>
					<dl>${ glossary }</dl>
				</section>
				<footer class="xp-credits" id="xp-s-credits">
					<h2 id="xp-h-credits" tabindex="-1">${ esc( u.credits ) }</h2>
					<ul>${ copy.credits.map( ( c ) => `<li>${ marks( c ) }</li>` ).join( '' ) }</ul>
				</footer>
			</div>
		</div>`;
	scroller = root.querySelector( '.xp-scroll' );

	pin = document.createElement( 'div' );
	pin.className = 'xp-pin';
	pin.setAttribute( 'aria-hidden', 'true' );
	pin.innerHTML = '<i></i><b></b>';

	document.body.append( launch, root, pin );
	setJustify( TOKENS.includes( 'justify' ) ? true : TOKENS.some( ( t ) => t === 'ragged' || t === 'left' ) ? false : readSetting() );

	root.querySelector( '.xp-close' ).addEventListener( 'click', () => hide() );
	root.querySelector( '.xp-set' ).addEventListener( 'click', ( e ) => {
		const b = e.target.closest( '[data-set]' );
		if ( ! b ) return;
		setJustify( b.dataset.set === 'justify' );
		try { localStorage.setItem( STORE, b.dataset.set ); } catch { /* private mode: the choice lasts this page only */ }
	} );
	root.addEventListener( 'click', onClick );
	root.addEventListener( 'keydown', onPanelKey );
	root.addEventListener( 'pointerover', ( e ) => hover( e.target ) );
	root.addEventListener( 'focusin', ( e ) => hover( e.target ) );
	root.addEventListener( 'pointerout', ( e ) => leave( e.target, e.relatedTarget ) );
	root.addEventListener( 'focusout', ( e ) => leave( e.target, e.relatedTarget ) );
	addEventListener( 'keydown', onGlobalKey );

	if ( PAGE !== 'main' ) { // story / editor: the button sits in the HUD row, right of the title box
		const place = () => {
			const h = document.getElementById( 'hud-title' ), r = h?.getBoundingClientRect();
			if ( ! r || ! r.width ) return;
			launch.style.left = Math.round( r.right + 8 ) + 'px';
			launch.style.top = Math.round( r.top ) + 'px';
			launch.style.height = Math.round( r.height ) + 'px';
		};
		place();
		addEventListener( 'resize', place );
		const ro = new ResizeObserver( place );
		for ( const id of [ 'hud-title', 'frame' ] ) { const el = document.getElementById( id ); if ( el ) ro.observe( el ); }
	}
}
function readSetting() { try { return localStorage.getItem( STORE ) === 'justify'; } catch { return false; } }
function setJustify( on ) {
	root.classList.toggle( 'xp-justify', on );
	for ( const b of root.querySelectorAll( '[data-set]' ) ) b.setAttribute( 'aria-pressed', String( ( b.dataset.set === 'justify' ) === on ) );
}

// ------------------------------------------------------------------------------------------------ open / close
function show( section = null, instant = false ) {
	if ( ! root ) return;
	if ( ! isOpen ) returnTo = document.activeElement !== document.body ? document.activeElement : launch;
	isOpen = true;
	root.inert = false;
	root.classList.toggle( 'xp-instant', instant || REDUCED.matches );
	root.classList.add( 'xp-open' );
	launch.setAttribute( 'aria-expanded', 'true' );
	const target = section ? document.getElementById( `xp-h-${ section }` ) : null;
	if ( target ) goTo( target, false );
	( target ?? root.querySelector( '#xp-title' ) ).focus( { preventScroll: true } );
}
function hide() {
	if ( ! isOpen ) return;
	isOpen = false;
	unpoint();
	root.classList.remove( 'xp-instant' );
	root.classList.toggle( 'xp-instant', REDUCED.matches );
	root.classList.remove( 'xp-open' );
	root.inert = true;
	launch.setAttribute( 'aria-expanded', 'false' );
	const back = returnTo && returnTo.isConnected && visible( returnTo ) ? returnTo : launch;
	if ( visible( back ) ) back.focus( { preventScroll: true } );
	returnTo = null;
}
// scroll the column (never the page: story.html's scroll position is the story)
function goTo( el, smooth = ! REDUCED.matches ) {
	const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 14;
	scroller.scrollTo( { top, behavior: smooth ? 'smooth' : 'auto' } );
}

function typing( e ) { // the real target, also inside shadow roots (Theatre's panels)
	const t = e.composedPath?.()[ 0 ] ?? e.target;
	return t instanceof Element && ( /^(input|textarea|select)$/i.test( t.tagName ) || t.isContentEditable );
}
function onGlobalKey( e ) {
	if ( e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey ) return;
	if ( e.key === '?' && ! typing( e ) ) { e.preventDefault(); isOpen ? hide() : show(); }
	else if ( e.key === 'Escape' && isOpen ) { e.preventDefault(); hide(); }
}
function onPanelKey( e ) {
	if ( e.key === 'Escape' || ( e.key === '?' && ! typing( e ) ) ) { e.preventDefault(); e.stopPropagation(); hide(); return; }
	if ( e.key === 'Tab' ) { // focus trap: Tab cycles inside the column
		const f = [ ...root.querySelectorAll( 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])' ) ].filter( visible );
		const first = f[ 0 ], last = f[ f.length - 1 ], a = document.activeElement;
		if ( e.shiftKey && ( a === first || ! f.includes( a ) ) ) { e.preventDefault(); last.focus(); }
		else if ( ! e.shiftKey && a === last ) { e.preventDefault(); first.focus(); }
	}
	if ( ! e.ctrlKey && ! e.metaKey ) e.stopPropagation(); // reading keys stay here (the editor flies on W A S D)
}
function onClick( e ) {
	const a = e.target.closest( 'a[href^="#"]' );
	if ( ! a ) return;
	e.preventDefault(); // no hash change: the pages read their own address
	const id = a.dataset.go ?? ( a.dataset.term ? `xp-g-${ a.dataset.term }` : null );
	const el = id && document.getElementById( id );
	if ( ! el ) return;
	goTo( el );
	el.focus( { preventScroll: true } );
	if ( el.tagName === 'DT' ) { el.classList.add( 'xp-flash' ); setTimeout( () => el.classList.remove( 'xp-flash' ), 1400 ); }
}

// ------------------------------------------------------------------------------------------------ point at it
// hover / focus a glossary term: flash the matching control-panel entry or page element, ring the object in the frame
const lit = new Set();
let pointing = null, leaveTimer = 0, pinRaf = 0;
function hover( t ) {
	const el = t instanceof Element ? t.closest( '[data-term]' ) : null;
	if ( ! el ) return;
	clearTimeout( leaveTimer );
	if ( pointing !== el.dataset.term ) point( el.dataset.term, el );
}
function leave( t, to ) {
	const el = t instanceof Element ? t.closest( '[data-term]' ) : null;
	if ( ! el || ( to instanceof Element && to.closest( '[data-term]' ) === el ) ) return;
	clearTimeout( leaveTimer );
	leaveTimer = setTimeout( unpoint, 700 );
}
function point( term, from ) {
	unpoint();
	const g = copy.glossary.find( ( x ) => slug( x.term ) === term );
	if ( ! g?.points ) return;
	pointing = term;
	for ( const name of g.points.gui ?? [] ) for ( const el of guiMatches( name ) ) light( el );
	for ( const sel of g.points.el ?? [] ) for ( const el of document.querySelectorAll( sel ) ) if ( ! root.contains( el ) && visible( el ) ) light( el );
	if ( g.points.obj ) ringObject( g.points.obj, g.term, from );
}
function light( el ) { el.classList.add( 'xp-point' ); lit.add( el ); }
function unpoint() {
	pointing = null;
	for ( const el of lit ) el.classList.remove( 'xp-point' );
	lit.clear();
	cancelAnimationFrame( pinRaf );
	pin?.classList.remove( 'xp-on', 'xp-off' );
}
// lil-gui controllers / folders whose label matches; a control inside a closed folder points at that folder's title
function guiMatches( name ) {
	const n = name.trim().toLowerCase(), out = new Set();
	const labels = [ ...document.querySelectorAll( '.lil-gui .lil-controller > .lil-name, .lil-gui > .lil-title' ) ].filter( ( l ) => l.textContent.trim().toLowerCase() === n );
	for ( const l of labels ) {
		let el = l.classList.contains( 'lil-title' ) ? l : l.parentElement;
		if ( ! visible( el ) ) { // the outermost closed folder holding it
			let f = el.closest( '.lil-gui.lil-closed' ), top = null;
			while ( f ) { top = f; f = f.parentElement?.closest( '.lil-gui.lil-closed' ); }
			el = top?.querySelector( ':scope > .lil-title' ) ?? null;
		}
		if ( el && visible( el ) ) out.add( el );
	}
	return out;
}
let ledMesh;
function objectPoint( which ) { // world position of her glasses / SEALER's LED face / the bell centre, or null
	const app = window.__app;
	if ( ! app?.loadMs || ! app.internals ) return null;
	const { THREE, camera, space, pu, sealer, renderer } = app.internals();
	const shown = ( o ) => { for ( ; o; o = o.parent ) if ( ! o.visible ) return false; return true; };
	const v = new THREE.Vector3();
	if ( which === 'jelly' ) {
		if ( ! space?.bellCentre || ! shown( space.group ) ) return null;
		v.copy( space.bellCentre() );
	} else if ( which === 'her' ) {
		if ( ! shown( pu ) ) return null;
		const g = pu.getObjectByName( 'glasses' );
		g ? new THREE.Box3().setFromObject( g ).getCenter( v ) : pu.getWorldPosition( v );
	} else if ( which === 'sealer' ) {
		if ( ! shown( sealer ) ) return null;
		if ( ledMesh === undefined ) { ledMesh = null; sealer.traverse( ( o ) => { if ( ! ledMesh && o.isMesh && /led/i.test( o.name ) ) ledMesh = o; } ); }
		ledMesh ? new THREE.Box3().setFromObject( ledMesh ).getCenter( v ) : sealer.getWorldPosition( v );
	} else return null;
	v.project( camera );
	if ( v.z < - 1 || v.z > 1 || Math.abs( v.x ) > 1 || Math.abs( v.y ) > 1 ) return { off: true };
	// the picture has the camera's aspect, centred in the canvas (PS2's 4:3 frame is pillarboxed)
	const r = renderer.domElement.getBoundingClientRect();
	let w = r.width, h = r.height;
	if ( w / h > camera.aspect ) w = h * camera.aspect; else h = w / camera.aspect;
	return { x: r.left + ( r.width - w ) / 2 + ( v.x + 1 ) / 2 * w, y: r.top + ( r.height - h ) / 2 + ( 1 - v.y ) / 2 * h };
}
function ringObject( which, label, from ) {
	const b = pin.querySelector( 'b' );
	const tick = () => {
		const p = objectPoint( which ), pr = root.getBoundingClientRect();
		const behind = p && ! p.off && innerWidth > 600 && p.x < pr.right + 30; // in the frame, but under this column
		if ( p && ! p.off && ! behind ) {
			b.textContent = label;
			pin.classList.add( 'xp-on' );
			pin.classList.remove( 'xp-off' );
			pin.style.transform = `translate( ${ p.x.toFixed( 1 ) }px, ${ p.y.toFixed( 1 ) }px )`;
		} else { // not in the frame, or hidden by the column: say so, beside the column
			b.textContent = `${ behind ? '◂ ' : '' }${ label } · ${ behind ? copy.ui.behindColumn : copy.ui.notInShot }`;
			pin.classList.add( 'xp-on', 'xp-off' );
			const fr = from?.getBoundingClientRect(), y = behind ? p.y : fr ? fr.top + fr.height / 2 : 0;
			pin.style.transform = innerWidth > 600 && ( behind || fr )
				? `translate( ${ Math.round( pr.right + 14 ) }px, ${ Math.round( y ) }px )`
				: `translate( 12px, ${ Math.round( innerHeight - 30 ) }px )`;
		}
		pinRaf = requestAnimationFrame( tick ); // follows the object while it drifts
	};
	tick();
}
