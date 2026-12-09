// The story engine: story_scene.json (beats, camera rigs, transitions, character states, text layers) + story_copy.json
// -> one frame at a story position. Used by story.html (story.js) and its Theatre editor (story_editor.js, ?edit).
// Position units: a scroll value s in 0..sum(weights) is located to beat index i and beat-local u (0..1); x = i + u
// ("beats"). Layer windows / keyframes are in beats counted from the layer's own beat. Theatre values (story_theatre.js)
// arrive as overrides `ov` and are neutral by default, so the scene renders exactly as the JSON says.
import * as THREE from 'three';
import { createLine } from './story_type.js';

export const V = ( x = 0, y = 0, z = 0 ) => new THREE.Vector3( x, y, z );
const Y = V( 0, 1, 0 );
const clamp01 = ( x ) => Math.min( 1, Math.max( 0, x ) );
const lerp = THREE.MathUtils.lerp;
export const EASE = {
	linear: ( s ) => s,
	smooth: ( s ) => s * s * ( 3 - 2 * s ),
	cubic: ( s ) => ( s < 0.5 ? 4 * s * s * s : 1 - Math.pow( - 2 * s + 2, 3 ) / 2 ),
	expo: ( s ) => ( s <= 0 ? 0 : s >= 1 ? 1 : s < 0.5 ? Math.pow( 2, 20 * s - 10 ) / 2 : ( 2 - Math.pow( 2, - 20 * s + 10 ) ) / 2 ),
	step: ( s ) => ( s >= 1 ? 1 : 0 ),
	sineIn: ( s ) => 1 - Math.cos( s * Math.PI / 2 ),
	sineOut: ( s ) => Math.sin( s * Math.PI / 2 ),
};
const ease = ( name ) => EASE[ name ?? 'linear' ] ?? EASE.linear;

// a number, scroll keyframes { keys: [[x, value, ease]] }, or base + time * t + scroll * x (+ sin, x pulse)
export function evalParam( p, x, t ) {
	if ( typeof p === 'number' ) return p;
	if ( p.keys ) return evalKeys( p.keys, x );
	let v = ( p.base ?? 0 ) + ( p.time ?? 0 ) * t + ( p.scroll ?? 0 ) * x;
	if ( p.sin ) v += p.sin.amp * Math.sin( ( p.sin.time ?? 0 ) * t + ( p.sin.scroll ?? 0 ) * x + ( p.sin.phase ?? 0 ) );
	if ( p.pulse ) v = v * ( 1 + p.pulse.amp * Math.sin( ( p.pulse.time ?? 0 ) * t + ( p.pulse.scroll ?? 0 ) * x + ( p.pulse.phase ?? 0 ) ) );
	return v;
}
export function evalKeys( keys, x ) {
	if ( x <= keys[ 0 ][ 0 ] ) return keys[ 0 ][ 1 ];
	for ( let k = 1; k < keys.length; k ++ ) {
		const [ p1, v1, e ] = keys[ k ];
		if ( x > p1 ) continue;
		const [ p0, v0 ] = keys[ k - 1 ];
		if ( v0 === v1 ) return v0;
		return lerp( v0, v1, ease( e )( clamp01( ( x - p0 ) / ( p1 - p0 ) ) ) );
	}
	return keys[ keys.length - 1 ][ 1 ];
}

// the words of a paragraph layer, from explainer_copy.json: a ref "looking.0" (section looking, body paragraph 0),
// "glossary.Dither" (that glossary entry, "Term: definition"), or a list of refs (joined). Explainer marks
// (**bold**, *italic*, `code`, [[Term|shown]], ^[sidenote]) are dropped: in the scene it is plain body text
export function explainerText( xp, ref ) {
	if ( Array.isArray( ref ) ) return ref.map( ( r ) => explainerText( xp, r ) ).join( ' ' );
	const [ head, ...rest ] = String( ref ).split( '.' ), key = rest.join( '.' );
	const block = ( b ) => ( typeof b === 'string' ? b : b.h ?? ( b.list ?? b.steps )?.join( ' ' ) ?? b.defs?.map( ( [ t, d ] ) => `${ t }: ${ d }` ).join( ' ' ) ?? '' );
	let s;
	if ( head === 'glossary' ) { const g = xp.glossary.find( ( e ) => e.term.toLowerCase() === key.toLowerCase() ); s = g ? `${ g.term }: ${ g.def }` : ''; }
	else s = block( xp.sections[ head ]?.body?.[ + key ] ?? '' );
	return s.replace( /\^\[[^\]]*\]/g, '' ).replace( /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, ( _, t, shown ) => shown ?? t )
		.replace( /\*\*(.+?)\*\*/g, '$1' ).replace( /\*(.+?)\*/g, '$1' ).replace( /`/g, '' ).replace( /\s+/g, ' ' ).trim();
}

// opts: { app, scene: story_scene.json, copy: story_copy.json, explainer: explainer_copy.json, atlas,
// flags: { REDUCED, MOBILE, variants: { name: option in use } } }
export function createStory( { app, scene: data, copy, explainer, atlas, flags } ) {
	const { REDUCED, MOBILE, variants = {} } = flags;
	const I = app.internals();
	const { scene, camera, space, pu, S, sealerAnim, controls } = I;
	let beats = data.beats;

	// ---------------------------------------------------------------------------------------------- live references
	let headBone = null; // the skeleton's Head bone (main.js's headPosition())
	pu.traverse( ( o ) => { if ( o.isSkinnedMesh && ! headBone ) headBone = o.skeleton.getBoneByName( 'Head' ) ?? null; } );
	const glasses = pu.getObjectByName( 'glasses' );
	const R = { H: V(), G: V(), L: V(), P: V(), Ln: V( 0, 0, 1 ), B: V(), F: V( 0, 0, 1 ), lensView: V( 0, 0, 1 ), camIn: V() };
	const _box = new THREE.Box3(), _q = new THREE.Quaternion();
	let lensOn = false;
	function refs( needGlasses ) {
		R.camIn.copy( camera.position ); // main.js's camera this frame (the lens preset follows her lens)
		headBone.getWorldPosition( R.H );
		if ( ! sealerAnim.ledWorldPosition( R.L ) ) R.L.set( 0.85, 1.7, - 0.4 );
		sealerAnim.ledWorldNormal( R.Ln );
		R.P.copy( R.H ).add( R.L ).multiplyScalar( 0.5 ); // the pair: halfway between her head and SEALER's LED
		space.bellCentre( R.B );
		R.F.set( 1, 0, 0 ).applyQuaternion( pu.getWorldQuaternion( _q ) ); // she faces +X in her GLB
		if ( needGlasses ) {
			_box.setFromObject( glasses ).getCenter( R.G );
			if ( lensOn ) R.lensView.copy( R.camIn ).sub( R.G ).normalize();
		}
	}
	const ANCHORS = { world: null, head: 'H', led: 'L', glasses: 'G', bell: 'B', pair: 'P' };
	const anchorPoint = ( name ) => ( ANCHORS[ name ] ? R[ ANCHORS[ name ] ] : null );

	// ---------------------------------------------------------------------------------------------- beats + scroll
	let cum = [];
	function measure() { cum = [ 0 ]; for ( const b of beats ) cum.push( cum[ cum.length - 1 ] + ( b.weight ?? 1 ) ); }
	measure();
	const total = () => cum[ cum.length - 1 ];
	// scroll value s (0..total) -> beat i, local u, x = i + u
	function locate( s ) {
		const T = total();
		s = Math.min( Math.max( s, 0 ), T - 1e-6 );
		let i = 0;
		while ( i < beats.length - 1 && cum[ i + 1 ] <= s ) i ++;
		const u = ( s - cum[ i ] ) / ( beats[ i ].weight ?? 1 );
		return { s, i, u, x: i + u };
	}
	const beatIndex = ( id ) => beats.findIndex( ( b ) => b.id === id );

	// ---------------------------------------------------------------------------------------------- cameras
	const pose = ( pos, tgt, mm, roll = 0, up = Y ) => ( { pos, tgt, mm, roll, up } );
	let teleSign = 0;
	const teleRig = () => beats.find( ( b ) => b.camera?.rig === 'tele' )?.camera ?? { aim: [ 0, - 12, 0 ], turn: 0.26 };
	function teleAxis( c = teleRig() ) { // from her head toward the jelly's arms, turned toward her profile
		const aim = R.B.clone().add( V( ...c.aim ) ).sub( R.H ).normalize();
		if ( ! teleSign ) {
			const fh = V( R.F.x, 0, R.F.z ).normalize();
			const side = ( s ) => Math.abs( aim.clone().applyAxisAngle( Y, s * c.turn ).setY( 0 ).normalize().dot( fh ) );
			teleSign = side( 1 ) < side( - 1 ) ? 1 : - 1;
		}
		return aim.applyAxisAngle( Y, teleSign * c.turn );
	}
	const RIGS = {
		keys( c, u ) {
			const e = c.ease ?? {}, s0 = c.start, s1 = c.end ?? {}, a = anchorPoint( c.anchor );
			const pos = s1.pos ? V( ...s0.pos ).lerp( V( ...s1.pos ), ease( e.pos )( u ) ) : V( ...s0.pos );
			const tgt = s1.target ? V( ...s0.target ).lerp( V( ...s1.target ), ease( e.target )( u ) ) : V( ...s0.target );
			if ( a ) { pos.add( a ); tgt.add( a ); }
			const roll = s1.roll !== undefined ? s0.roll + ( s1.roll - s0.roll ) * ease( e.roll )( u ) : s0.roll;
			const mm = s1.lens !== undefined && s1.lens !== s0.lens ? lerp( s0.lens, s1.lens, ease( e.lens )( u ) ) : s0.lens;
			return pose( pos, tgt, mm, roll, c.up ? V( ...c.up ) : Y );
		},
		tele( c, u ) {
			const d = teleAxis( c ), D = c.distance - c.push * ease( c.ease )( u ), face = R.H.clone().add( V( 0, c.lift, 0 ) ); // the Head bone sits at the jaw
			return pose( face.clone().addScaledVector( d, - D ), face, c.lens, c.roll );
		},
		visor( c, u ) {
			const side = R.Ln.clone().cross( Y ).normalize();
			return pose( R.L.clone().addScaledVector( R.Ln, c.dist - c.distPush * u ).addScaledVector( side, c.side - c.sidePush * u ).add( V( ...c.offset ) ), R.L.clone(), c.lens, c.roll + c.rollDelta * u );
		},
		shoulder( c, u ) {
			const a = R.L.clone().sub( R.H ).normalize(), side = a.clone().cross( Y ).normalize();
			const mm = lerp( c.lens, c.lensEnd, ease( c.ease )( u ) );
			return pose( R.L.clone().addScaledVector( a, c.back ).addScaledVector( side, c.side ).add( V( ...c.offset ) ), R.H.clone().lerp( R.L, c.toward ).add( V( 0, c.lift, 0 ) ), mm, c.roll + c.rollDelta * u );
		},
		macro( c, u ) {
			const side = R.lensView.clone().cross( Y ).normalize();
			return pose( R.G.clone().addScaledVector( R.lensView, c.dist - c.push * ease( c.ease )( u ) ).addScaledVector( side, c.side ), R.G.clone(), c.lens, c.roll );
		},
		orbit( c, u ) { // round the bell axis (0 = +Z, the pair's side); a whip under expo easing
			const s = REDUCED ? ( u < 0.5 ? 0 : 1 ) : ease( c.ease )( u );
			const th = c.end - c.sweep * ( 1 - s );
			return pose( R.B.clone().add( V( Math.sin( th ) * c.radius, c.height + c.bob * Math.sin( Math.PI * u ), Math.cos( th ) * c.radius ) ), R.B.clone().add( V( 0, c.targetDrop, 0 ) ), c.lens, REDUCED ? c.reducedRoll : c.roll * Math.sin( Math.PI * u ) );
		},
		pull( c, u ) { // straight back out: direction blended, distance on a log scale
			const e = ease( c.ease )( u ), t0 = V( ...c.target0 ), t1 = V( ...c.target1 ), tgt = t0.clone().lerp( t1, e );
			const o0 = V( ...c.from ).sub( t0 ), o1 = V( ...c.to ).sub( t1 );
			const dist = Math.exp( lerp( Math.log( o0.length() ), Math.log( o1.length() ), e ) );
			const dir = o0.normalize().lerp( o1.normalize(), e ).normalize();
			return pose( tgt.clone().addScaledVector( dir, dist ), tgt, lerp( c.lens, c.lensEnd, e ) );
		},
	};
	// camera.centre: { at: anchor name (e.g. "bell"), axes: "x" | "xy", ramp: [ u0, u1 ] (optional: eases in over the beat) }
	// turns the camera until that point sits mid-frame (left / right, or both) at any window shape; camera.fitRadius:
	// { radius (m), margin }: widen the lens until a sphere that size round the centred point fits the frame;
	// camera.portraitFit: how much of the 4:3 width a portrait window keeps (0 = same vertical view, 1 = all of it; default 0.75)
	// a pose carries the centring as weights: cx (left / right), cy (up / down) towards the point cP, so a glide blends
	// them like everything else instead of switching them at the beat boundary
	function beatPose( i, u ) {
		const c = beats[ i ].camera, p = RIGS[ c.rig ]( c, u ), k = c.centre?.ramp;
		const w = c.centre ? ( k ? THREE.MathUtils.smoothstep( u, k[ 0 ], k[ 1 ] ) : 1 ) : 0;
		return Object.assign( p, { cx: w, cy: c.centre?.axes === 'xy' ? w : 0, cP: c.centre ? R[ ANCHORS[ c.centre.at ] ].clone() : null,
			fitR: c.fitRadius, fit: c.portraitFit ?? 0.75 } );
	}
	const lensOf = ( b ) => b.camera.captionLens ?? b.camera.lens ?? b.camera.start?.lens;
	function blend( a, b, w ) {
		return Object.assign( pose( a.pos.clone().lerp( b.pos, w ), a.tgt.clone().lerp( b.tgt, w ), Math.exp( lerp( Math.log( a.mm ), Math.log( b.mm ), w ) ),
			lerp( a.roll, b.roll, w ), a.up.clone().lerp( b.up, w ).normalize() ),
		{ cx: lerp( a.cx ?? 0, b.cx ?? 0, w ), cy: lerp( a.cy ?? 0, b.cy ?? 0, w ),
			cP: a.cP && b.cP ? a.cP.clone().lerp( b.cP, w ) : a.cP ?? b.cP, fit: lerp( a.fit ?? 0.75, b.fit ?? 0.75, w ),
			fitR: a.fitR ?? b.fitR, fitW: a.fitR && b.fitR ? 1 : a.fitR ? 1 - w : w } );
	}
	// the next beat's "in" decides how this one hands over: an eased glide / whip over its last `duration`, or a cut.
	// The glide eases towards the next beat's pose where that beat is at this moment (its own time, before it starts:
	// rigs extrapolate), so the camera arrives already moving at the next beat's speed: no stop and restart at the boundary
	function cameraAt( i, u ) {
		const cur = beatPose( i, u ), into = beats[ i + 1 ]?.in;
		if ( ! into || into.type === 'cut' || REDUCED ) return cur;
		const s = ( u - ( 1 - into.duration ) ) / into.duration;
		if ( s <= 0 ) return cur;
		const uNext = ( u - 1 ) * ( beats[ i ].weight ?? 1 ) / ( beats[ i + 1 ].weight ?? 1 );
		return blend( cur, beatPose( i + 1, uNext ), ease( into.ease ?? ( into.type === 'whip' ? 'expo' : 'cubic' ) )( s ) );
	}
	function theatrePose( c ) { // Theatre camera keys: anchor point + offsets
		const a = anchorPoint( c.anchor ), pos = V( c.position.x, c.position.y, c.position.z ), tgt = V( c.target.x, c.target.y, c.target.z );
		if ( a ) { pos.add( a ); tgt.add( a ); }
		return pose( pos, tgt, c.lens, c.roll );
	}
	function applyPose( c ) {
		let tanV = 12 / c.mm;
		if ( camera.aspect < 4 / 3 ) tanV *= Math.pow( ( 4 / 3 ) / camera.aspect, c.fit ?? 0.75 ); // portrait: keep more of the width
		camera.position.copy( c.pos );
		camera.up.copy( c.up );
		camera.lookAt( c.tgt );
		camera.rotateZ( THREE.MathUtils.degToRad( c.roll ) );
		camera.updateMatrixWorld();
		if ( c.cx > 0 || c.cy > 0 ) { // turn until the point is mid-frame: about the frame's vertical, then its horizontal
			let v = c.cP.clone().applyMatrix4( camera.matrixWorldInverse );
			camera.rotateY( - Math.atan2( v.x, - v.z ) * c.cx );
			camera.updateMatrixWorld();
			if ( c.cy > 0 ) {
				v = c.cP.clone().applyMatrix4( camera.matrixWorldInverse );
				camera.rotateX( Math.atan2( v.y, - v.z ) * c.cy );
				camera.updateMatrixWorld();
			}
			if ( c.fitR ) { // widen until the sphere round the point fits with the margin, both ways
				const d = camera.position.distanceTo( c.cP ), t = Math.tan( Math.asin( Math.min( 0.99, c.fitR.radius / d ) ) ) * ( 1 + ( c.fitR.margin ?? 0.1 ) );
				const need = Math.max( t, t / camera.aspect );
				if ( need > tanV ) tanV = lerp( tanV, need, c.fitW ?? 1 );
			}
		}
		camera.fov = THREE.MathUtils.radToDeg( 2 * Math.atan( tanV ) );
		camera.updateProjectionMatrix();
		controls.target.copy( c.tgt );
	}

	// ---------------------------------------------------------------------------------------------- character state + look
	const resolveLed = ( l ) => ( l ? { expression: l.expression, anim: l.anim, ...( l.copy ? { text: copy.led[ l.copy ] } : l.text ? { text: l.text } : {} ) } : {} );
	let stateKey = '', facePending = null, baseLook = null, lookApplied = null, typeColor = null;
	const PS2_KEYS = [ 'fog', 'glow', 'glowThreshold', 'interlace', 'interlaceAmount', 'vignette', 'chrome', 'key', 'ambient' ];
	// look keys -> silver3.js live knobs (its post grade): on / off, exposure (EV), gain, bloom strength, grain
	const S3_GRADE = [ [ 's3post', 'post' ], [ 's3exposure', 'exposure' ], [ 's3gain', 'gain' ], [ 's3bloom', 'bloomStrength' ], [ 's3grain', 'grain' ] ];
	function setBaseLook( flat ) { baseLook = { ...flat }; lookApplied = { ...flat }; }
	// her.lensGlint: how much sky the PS2 lens shows (main.js keeps 0.3; 0 + tint 1 = opaque glasses); restored after
	let glintApplied, glintSaved = null;
	function setGlint( v ) {
		const G = I.ps2?.G?.uLensGlint;
		if ( ! G ) return;
		if ( v === undefined ) { if ( glintSaved !== null ) { G.value = glintSaved; glintSaved = null; } return; }
		if ( glintSaved === null ) glintSaved = G.value;
		G.value = v;
	}
	function applyState( i, u, ov = {} ) {
		const b = beats[ i ], late = !! b.sealer?.ledLate && u >= 0.5;
		const her = ov.her ?? b.her ?? {};
		const led = ov.sealer ? { expression: ov.sealer.expression, anim: ov.sealer.anim, text: ov.sealer.marquee } : null;
		const look = { ...baseLook, ...( b.look ?? {} ), ...( ov.look ?? {} ) };
		const want = {
			eyes: her.eyes, mouth: her.mouth, tint: her.tint ?? baseLook.tint, lens: !! b.lensPose, glint: her.lensGlint,
			clip: ov.sealer?.clip ?? b.sealer?.clip ?? baseLook.sealerClip, speed: ov.sealer?.speed ?? b.sealer?.speed ?? baseLook.sealerSpeed,
			strength: ov.sealer?.emission ?? b.sealer?.emission ?? baseLook.strength, pulse: ov.sealer?.pulse ?? b.sealer?.pulse ?? baseLook.pulse,
		};
		const key = JSON.stringify( [ i, late, want, led, look ] );
		if ( key === stateKey ) return;
		stateKey = key;
		if ( led ) Object.assign( sealerAnim.S, led );
		else Object.assign( sealerAnim.S, resolveLed( b.sealer?.led ), late ? resolveLed( b.sealer.ledLate ) : {} ); // the LED redraws itself from these
		sealerAnim.S.strength = want.strength;
		sealerAnim.S.pulse = want.pulse;
		const patch = {};
		if ( S.eyes !== want.eyes || S.mouth !== want.mouth ) Object.assign( patch, { eyes: want.eyes, mouth: want.mouth } );
		if ( S.tint !== want.tint ) patch.tint = want.tint;
		if ( S.sealerClip !== want.clip ) patch.sealerClip = want.clip;
		if ( S.sealerSpeed !== want.speed ) patch.sealerSpeed = want.speed;
		if ( want.lens !== lensOn ) { lensOn = want.lens; patch.camera = lensOn ? 'space: face + lens reflection' : 'space: pair + bell'; }
		const ps2 = {};
		for ( const k of PS2_KEYS ) if ( look[ k ] !== undefined && look[ k ] !== lookApplied[ k ] ) ps2[ k ] = look[ k ];
		if ( Object.keys( ps2 ).length ) patch.ps2 = ps2;
		for ( const k of [ 'mode', 'exposure', 'mat' ] ) if ( look[ k ] !== undefined && look[ k ] !== lookApplied[ k ] ) patch[ k ] = look[ k ];
		// silver3's post grade: on / off and the story's overrides of its exposure (EV), gain and bloom
		const grade = {};
		for ( const [ k, p ] of S3_GRADE ) if ( look[ k ] !== undefined && look[ k ] !== lookApplied[ k ] ) grade[ p ] = look[ k ];
		const post = Object.keys( grade ).length ? grade : null;
		const sky = look.sky !== lookApplied.sky || look.skyColor !== lookApplied.skyColor ? [ look.sky, look.skyColor ] : null;
		lookApplied = { ...lookApplied, ...look };
		typeColor = look.typeColor ?? null; // a beat's look can recolour all its type (the layers pick it up below)
		const glint = want.glint !== glintApplied ? [ want.glint ] : null;
		glintApplied = want.glint;
		if ( Object.keys( patch ).length || sky || glint || post ) {
			// applied between frames (not inside main.js's frame, which has already posed her): one frame later
			facePending = { patch, sky, glint, post };
			queueMicrotask( () => {
				if ( ! facePending ) return;
				const p = facePending;
				facePending = null;
				if ( Object.keys( p.patch ).length ) app.set( p.patch );
				if ( p.sky ) app.sky( p.sky[ 0 ], p.sky[ 1 ] );
				if ( p.glint ) setGlint( p.glint[ 0 ] );
				if ( p.post ) app.silver3.set( p.post );
			} );
		}
	}

	// ---------------------------------------------------------------------------------------------- text layers
	const LAYERS = [];
	// main.js re-captures the environment (sky + jelly, from her head) after a sky change; with the story's type hidden
	// from it the capture is the same wherever the scroll is when it happens, so a beat with its own sky stays seek-safe.
	// Layers marked `reflect` (the ♥ that only shows in her lens) stay in it
	const capture = space.capture;
	space.capture = ( sc, at, hide, ps2 ) => capture( sc, at, [ ...hide, ...LAYERS.filter( ( l ) => ! l.def.reflect ).map( ( l ) => l.line.mesh ) ], ps2 );
	const facing = ( line, pos, look, up = Y ) => { const m = line.mesh; m.position.copy( pos ); m.up.copy( up ); m.lookAt( look ); };
	const AXES = { // p: the layer's place, base: its anchor point
		tele: () => teleAxis(), ledNormal: () => R.Ln, lensView: () => R.lensView,
		fromLed: () => R.H.clone().sub( R.L ).normalize(), up: () => Y,
		towards: ( p, base ) => V( ...p.towards ).sub( base ).normalize(), // toward a fixed world point (e.g. a beat's camera)
	};
	function buildLayer( def, at = LAYERS.length ) {
		if ( def.desktopOnly && MOBILE ) return null;
		if ( def.variant && variants[ def.variant[ 0 ] ] !== def.variant[ 1 ] ) return null; // another version of that part is in use
		// copy: a lines key, or a list of keys / literal strings joined (e.g. [ "sealer", " ", "emoticon", " " ]);
		// explainer: paragraph words from explainer_copy.json (see explainerText)
		const text = ( k ) => copy.lines[ k ] ?? k;
		const opts = { name: def.id, text: def.explainer ? explainerText( explainer, def.explainer ) : Array.isArray( def.copy ) ? def.copy.map( text ).join( '' ) : copy.lines[ def.copy ] ?? def.text ?? def.copy };
		for ( const k of [ 'font', 'size', 'shape', 'radius', 'repeat', 'color', 'fill', 'stroke', 'align', 'rows', 'rowGap', 'stagger', 'alternate', 'rowPattern', 'rowColors', 'width', 'edgeFade', 'rowSep', 'wordGap', 'paragraph' ] ) if ( def[ k ] !== undefined ) opts[ k ] = def[ k ];
		if ( def.rowPattern ) { // a pattern row with its own copy key: an array of lines (or one line) for those rows to cycle through
			const sets = {};
			opts.rowPattern = def.rowPattern.map( ( e ) => ( e?.copy ? { ...e, texts: sets[ e.copy ] ??= [].concat( copy.lines[ e.copy ] ?? e.copy ) } : e ) );
		}
		// typeDefaults.wordGap { display, mono }: the word space for layers that take the default tracking (tight tracking
		// eats the space between words; this gives it back), unless the layer sets its own
		if ( opts.wordGap === undefined && trackDefault( def ) ) opts.wordGap = data.typeDefaults?.wordGap?.[ def.font ?? 'display' ];
		const line = createLine( atlas, opts );
		const place = def.place ?? { mode: 'world', position: [ 0, 0, 0 ] };
		( place.parent === 'jelly' ? space.jellyRoot : scene ).add( line.mesh );
		line.mesh.visible = false;
		if ( def.loop === 'line' ) line.U.uLoop.value = line.lengthM();
		if ( def.loop === 'ring' ) { line.U.uRadius.value = line.lengthM() / ( 2 * Math.PI ); line.U.uLoop.value = line.lengthM(); }
		const l = { id: def.id, def, line, text: opts.text, base: null };
		if ( place.mode === 'world' ) {
			const m = line.mesh;
			if ( place.look ) facing( line, V( ...place.position ), V( ...place.look ), place.up ? V( ...place.up ) : Y );
			else m.position.set( ...place.position );
			if ( place.rotationY ) m.rotation.y = place.rotationY;
			l.base = { position: m.position.clone(), quaternion: m.quaternion.clone() };
		}
		LAYERS.splice( at, 0, l );
		return l;
	}
	function removeLayer( id ) {
		const k = LAYERS.findIndex( ( l ) => l.id === id );
		if ( k < 0 ) return;
		const l = LAYERS[ k ];
		l.line.mesh.removeFromParent();
		l.line.mesh.geometry.dispose();
		l.line.mesh.material.dispose();
		LAYERS.splice( k, 1 );
	}
	const _plane = new THREE.Plane(), _ray = new THREE.Ray(), _hit = V(), _n = V(), _up = V(), _e = new THREE.Euler(), _r = V(), _d = V();
	function bulgeAt( line, worldPoint, radius, amp ) { // the fisheye sits where the camera sees worldPoint on the line's plane
		const m = line.mesh;
		m.updateMatrixWorld();
		_plane.setFromNormalAndCoplanarPoint( _n.set( 0, 0, 1 ).transformDirection( m.matrixWorld ), m.getWorldPosition( _hit ) );
		_ray.set( camera.position, worldPoint.clone().sub( camera.position ).normalize() );
		if ( ! _ray.intersectPlane( _plane, _hit ) ) { line.U.uBulge.value.w = 0; return; }
		m.worldToLocal( _hit );
		line.U.uBulge.value.set( _hit.x, _hit.y, radius, amp );
	}
	function placeLayer( l, xl, t ) {
		const p = l.def.place ?? {}, line = l.line, m = line.mesh;
		if ( p.mode === 'anchor' ) {
			const base = R[ ANCHORS[ p.anchor ] ], axis = AXES[ p.axis ]( p, base );
			const pos = base.clone().addScaledVector( axis, p.along ?? 0 );
			if ( p.side ) pos.addScaledVector( axis.clone().cross( Y ).normalize(), p.side );
			if ( p.offset ) pos.add( V( ...p.offset ) );
			const look = typeof p.look === 'number' ? base.clone().addScaledVector( axis, p.look ) : Array.isArray( p.look ) ? V( ...p.look ) : R[ ANCHORS[ p.look ] ];
			facing( line, pos, look );
		} else if ( p.mode === 'billboard' ) {
			const dist = camera.position.distanceTo( R[ ANCHORS[ p.anchor ] ] ), h = 2 * dist * Math.tan( THREE.MathUtils.degToRad( camera.fov ) / 2 );
			line.U.uSize.value = h * Math.min( 1, camera.aspect ) * ( MOBILE ? p.screenMobile : p.screen ); // portrait: by the frame's width
			line.U.uYc.value = 0.36 * line.U.uSize.value;
			m.position.copy( R[ ANCHORS[ p.anchor ] ] ).addScaledVector( _up.set( 0, 1, 0 ).applyQuaternion( camera.quaternion ), h * ( MOBILE ? p.liftMobile ?? p.lift : p.lift ) );
			m.quaternion.copy( camera.quaternion );
			if ( p.keepIn !== undefined ) { // the whole line inside the frame's width (keepIn = margin, a fraction of it): shrink, then slide
				const room = h * camera.aspect * ( 1 - 2 * p.keepIn );
				let W = line.lengthM() / line.opts.size * line.U.uSize.value;
				if ( W > room ) { line.U.uSize.value *= room / W; line.U.uYc.value = 0.36 * line.U.uSize.value; W = room; }
				_r.set( 1, 0, 0 ).applyQuaternion( camera.quaternion );
				const x = _d.copy( m.position ).sub( camera.position ).dot( _r ), lim = ( room - W ) / 2;
				m.position.addScaledVector( _r, THREE.MathUtils.clamp( x, - lim, lim ) - x );
			}
		} else if ( p.mode === 'ribbon' ) {
			const pts = [];
			for ( let i = 0; i < p.points; i ++ ) {
				const ph = p.angle + p.swayAngle * Math.sin( i * p.swayAngleStep + t * p.swayAngleTime ), r = p.radius + p.swayRadius * Math.sin( i * p.swayRadiusStep + t * p.swayRadiusTime );
				pts.push( V( Math.cos( ph ) * r, p.top - i * p.step, p.centreZ + Math.sin( ph ) * r ) );
			}
			line.setCurve( new THREE.CatmullRomCurve3( pts ), V( Math.cos( p.angle ), 0, Math.sin( p.angle ) ) );
			line.U.uLoop.value = line.U.uRibbonLen.value;
		}
	}
	function offsetLayer( l, o ) { // Theatre's transform offset, on top of where the scene puts the layer
		const m = l.line.mesh, moved = o.position.x || o.position.y || o.position.z || o.rotation.x || o.rotation.y || o.rotation.z || o.scale !== 1;
		if ( ! moved && ! l.offsetOn ) return;
		if ( l.base ) { m.position.copy( l.base.position ); m.quaternion.copy( l.base.quaternion ); }
		m.position.x += o.position.x; m.position.y += o.position.y; m.position.z += o.position.z;
		m.quaternion.multiply( _q.setFromEuler( _e.set( THREE.MathUtils.degToRad( o.rotation.x ), THREE.MathUtils.degToRad( o.rotation.y ), THREE.MathUtils.degToRad( o.rotation.z ) ) ) );
		m.scale.setScalar( o.scale );
		l.offsetOn = moved;
	}
	const _c = new THREE.Color();
	// typeDefaults.track { display, mono }: added to every layer's tracking (em), so the story's type sets tight by default.
	// Ring and ribbon marquees are left alone: their loop is the circumference / tentacle, so tracking would open a seam
	const TRACK = data.typeDefaults?.track ?? {};
	const trackDefault = ( def ) => ( def.loop === 'ring' || def.loop === 'ribbon' || def.trackDefault === false ? 0 : TRACK[ def.font ?? 'display' ] ?? 0 );
	function updateLayers( x, t, ovLayers ) {
		const gain = S.mode === 'PS2' ? 1 : 2.2; // Modern / ASCII: exposure -1.05 + AgX would grey the whites
		for ( const l of LAYERS ) {
			const xl = x - beatIndex( l.def.beat ), o = ovLayers?.[ l.id ];
			let a = 0;
			for ( const [ w0, w1, fi, fo ] of l.def.windows ) {
				if ( xl < w0 || xl > w1 ) continue;
				a = Math.max( a, Math.min( fi > 0 ? ( xl - w0 ) / fi : 1, fo > 0 ? ( w1 - xl ) / fo : 1 ) );
			}
			if ( o && o.opacity !== 1 ) a *= o.opacity;
			l.line.mesh.visible = a > 0;
			if ( ! ( a > 0 ) ) continue;
			const tt = REDUCED ? 0 : t, U = l.line.U, P = l.def.params ?? {};
			U.uOpacity.value = clamp01( a );
			U.uTime.value = tt;
			U.uGain.value = gain;
			placeLayer( l, xl, tt );
			// every uniform the scene or Theatre drives is written each frame (0 where the scene leaves it alone), so Theatre's
			// additions never accumulate
			U.uTrack.value = ( P.track !== undefined ? evalParam( P.track, xl, tt ) : 0 ) + trackDefault( l.def );
			U.uTwist.value = P.twist !== undefined ? evalParam( P.twist, xl, tt ) : 0;
			U.uJitter.value = P.jitter !== undefined ? evalParam( P.jitter, xl, tt ) : 0;
			if ( P.size !== undefined ) U.uSize.value = evalParam( P.size, xl, tt );
			U.uScroll.value = P.scroll !== undefined ? evalParam( P.scroll, xl, tt ) : 0;
			if ( P.wave ) U.uWave.value.set( ...P.wave.map( ( q ) => evalParam( q, xl, tt ) ) ); else U.uWave.value.set( 0, 0, 0, 0 );
			if ( P.waveZ ) U.uWaveZ.value.set( ...P.waveZ.map( ( q ) => evalParam( q, xl, tt ) ) ); else U.uWaveZ.value.set( 0, 0, 0, 0 );
			const sc = l.def.scramble;
			if ( sc || o?.scramble ) l.line.scramble( ( sc ? evalParam( sc.amount ?? 0, xl, tt ) : 0 ) + ( o?.scramble ?? 0 ), Math.floor( tt * ( sc?.rate ?? 12 ) ), sc ? evalParam( sc.decode, xl, tt ) : 1 );
			if ( o ) { // Theatre: additive on top of the scene's values (0 / 1 = untouched)
				offsetLayer( l, o.transform );
				U.uTrack.value += o.tracking;
				U.uTwist.value += o.twist;
				U.uScroll.value += o.marquee * tt;
				const w = U.uWave.value;
				w.x += o.wave.amp; w.y += o.wave.freq; w.z += o.wave.speed;
				U.uWaveZ.value.x += o.wave.ampZ;
				U.uStroke.value = ( l.def.stroke ?? 0 ) + o.outline;
				if ( ! l.def.bulge && ( o.bulge || l.bulgeOn ) ) { U.uBulge.value.set( 0, 0, o.bulgeRadius, o.bulge ); l.bulgeOn = !! o.bulge; }
			}
			if ( l.def.loop === 'line' ) U.uLoop.value = l.line.lengthM(); // the marquee loop follows the tracking (no gap at the wrap)
			// colour: the beat's type colour (look.typeColor) over the layer's own, then Theatre's colour (alpha = how much)
			const tint = o && o.colour.a > 0;
			if ( typeColor || tint || l.colourOn ) {
				const own = l.def.rowColors?.[ 0 ] ?? l.def.color ?? '#000000';
				U.uColor.value.setStyle( typeColor ?? own, THREE.LinearSRGBColorSpace );
				U.uColor2?.value.setStyle( typeColor ?? l.def.rowColors?.[ 1 ] ?? own, THREE.LinearSRGBColorSpace ); // scaled rows: the odd rows
				if ( tint ) for ( const c of [ U.uColor, U.uColor2 ] ) c?.value.lerp( _c.setRGB( o.colour.r, o.colour.g, o.colour.b, THREE.LinearSRGBColorSpace ), o.colour.a );
				l.colourOn = !! ( typeColor || tint );
			}
			if ( l.def.bulge?.follow === 'bell' ) bulgeAt( l.line, R.B, l.def.bulge.radius, l.def.bulge.amp + ( o?.bulge ?? 0 ) );
		}
	}

	// ---------------------------------------------------------------------------------------------- one frame
	let free = false; // editor fly mode: the story does not move the camera
	function update( { i, u, x }, t, ov = {} ) {
		applyState( i, u, ov );
		const near = ( k ) => beats[ k ] && ( beats[ k ].camera?.rig === 'macro' || beats[ k ].lensPose );
		refs( near( i - 1 ) || near( i ) || near( i + 1 ) );
		const shot = ov.camera?.rig === 'keys' ? theatrePose( ov.camera ) : cameraAt( i, u );
		if ( ! free ) applyPose( shot );
		updateLayers( x, t, ov.layers );
		return shot;
	}

	for ( const def of data.layers ) buildLayer( def );
	return {
		R, LAYERS, RIGS, EASE, locate, total, beatIndex, beatPose, cameraAt, applyPose, update, lensOf, setBaseLook, buildLayer, removeLayer, teleAxis, anchorPoint,
		get beats() { return beats; },
		setBeats( b ) { beats = b; data.beats = b; measure(); stateKey = ''; },
		get free() { return free; }, set free( v ) { free = v; },
		starts: () => cum.slice( 0, - 1 ),
		absWindows: ( def ) => def.windows.map( ( [ a, b ] ) => [ a + beatIndex( def.beat ), b + beatIndex( def.beat ) ] ),
		resetState() { stateKey = ''; },
	};
}
