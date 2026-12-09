// story.html?edit: Theatre.js Studio over the live story (vendor/theatre/studio.js, Theatre 0.7.2, Apache-2.0) plus a
// small PS2-styled panel for what Theatre does not do: beats (Theatre markers), adding / duplicating / removing text
// layers (Theatre objects + story_scene.json + a copy line in story_copy.json), "set the camera from the fly view" (a
// keyframe at the playhead), the shot camera's frustum, a move / rotate / scale gizmo on the selected layer, and Save
// (dev server POST /__story/save; Export / Import JSON otherwise). Dev only: tools/build_public.mjs leaves this file
// and studio.js out, and story.js only imports it under ?edit.
import * as THREE from 'three';
import GUI from 'lil-gui';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { PROJECT_ID, syncBeats } from './story_theatre_state.js';
import { layerKey } from './story_theatre.js';

let studio = null;
export async function boot() {
	studio = ( await import( './vendor/theatre/studio.js' ) ).default;
	studio.initialize( { usePersistentStorage: false } ); // the files on disk are the state; Save writes them
}

export async function start( { app, engine, theatre, copy, scene, atlas, query, fonts } ) {
	const { camera, scene: world, renderer, controls } = app.internals();
	const seq = theatre.sheet.sequence, cam = theatre.objects.camera;
	const canSave = await fetch( './__story/save' ).then( ( r ) => r.status === 204, () => false );
	const st = { beat: engine.beats[ 0 ].id, label: '', caption: '', weight: 1, fly: false, frustum: true, anchor: 'world', roll: 0, speed: 8,
		layer: engine.LAYERS[ 0 ]?.id ?? '', text: 'NEW LINE', copyKey: '(new line)', font: 'display', gizmo: 'translate', status: canSave ? 'ready' : 'no save endpoint: use Export' };
	const say = ( s ) => { st.status = s; statusCtl.updateDisplay(); console.info( '[story editor]', s ); };
	const beatAt = () => engine.locate( seq.position );
	const uniq = ( base, taken ) => { let k = 2, id = base; while ( taken.has( id ) ) id = `${ base }${ k ++ }`; return id; };

	// ---------------------------------------------------------------------------------------------- panel
	const gui = new GUI( { title: 'STORY EDITOR (Theatre: timeline + values)' } );
	gui.domElement.classList.add( 'story-editor' );
	const fb = gui.addFolder( 'Beats (Theatre markers)' );
	let beatCtl = fb.add( st, 'beat', engine.beats.map( ( b ) => b.id ) ).name( 'go to beat' ).onChange( ( id ) => { seq.position = engine.starts()[ engine.beatIndex( id ) ]; } );
	fb.add( st, 'label' ).name( 'label' ).onFinishChange( ( v ) => { ( copy.beats[ st.beat ] ??= {} ).label = v; say( `label of ${ st.beat }: ${ v }` ); } );
	fb.add( st, 'caption' ).name( 'caption' ).onFinishChange( ( v ) => { ( copy.beats[ st.beat ] ??= {} ).caption = v; } );
	fb.add( st, 'weight', 0.25, 4, 0.05 ).name( 'scroll length (weight)' ).onFinishChange( ( v ) => api.setWeight( st.beat, v ) );
	fb.add( { f: () => api.addBeat() }, 'f' ).name( 'add beat after this one (save + reload)' );
	fb.add( { f: () => api.removeBeat( st.beat ) }, 'f' ).name( 'remove this beat (save + reload)' );
	const fc = gui.addFolder( 'Camera' );
	fc.add( st, 'fly' ).name( 'fly (drag orbit, WASD QE)' ).onChange( ( v ) => setFly( v ) ).listen();
	fc.add( st, 'frustum' ).name( 'show the shot camera' );
	fc.add( st, 'anchor', [ 'world', 'head', 'led', 'glasses', 'bell' ] ).name( 'key relative to' );
	fc.add( st, 'roll', - 180, 180, 0.5 ).name( 'roll for the key (°)' );
	fc.add( st, 'speed', 0.5, 60, 0.5 ).name( 'fly speed (m/s)' );
	fc.add( { f: () => api.setCameraKey() }, 'f' ).name( '● set camera key at playhead' );
	fc.add( { f: () => api.sceneCamera() }, 'f' ).name( 'scene camera from playhead' );
	const fl = gui.addFolder( 'Text layers' );
	let layerCtl = fl.add( st, 'layer', engine.LAYERS.map( ( l ) => l.id ) ).name( 'layer' ).onChange( ( id ) => select( id ) );
	fl.add( st, 'copyKey', [ '(new line)', ...Object.keys( copy.lines ) ] ).name( 'copy line' );
	fl.add( st, 'text' ).name( 'new line text' );
	fl.add( st, 'font', [ 'display', 'mono' ] ).name( 'font' );
	fl.add( { f: () => api.addLayer() }, 'f' ).name( '+ add layer in front of the view' );
	fl.add( { f: () => api.duplicateLayer( st.layer ) }, 'f' ).name( 'duplicate layer' );
	fl.add( { f: () => api.removeLayer( st.layer ) }, 'f' ).name( '− remove layer' );
	fl.add( st, 'gizmo', [ 'translate', 'rotate', 'scale' ] ).name( 'gizmo (fly mode)' ).onChange( ( m ) => tc.setMode( m ) );
	// the faces (story_scene.json "fonts"): the glyph atlas is drawn at load, so a change shows after a reload
	const fo = gui.addFolder( 'Fonts' );
	const face = { display: fonts.display.id, mono: fonts.mono.id };
	const pickFace = ( kind, id ) => { scene.fonts[ kind ] = id; say( `${ kind } face: ${ scene.fonts.options[ kind ][ id ].name } (Save keeps it; reload to see it)` ); };
	fo.add( face, 'display', Object.keys( scene.fonts.options.display ) ).name( 'display face' ).onChange( ( id ) => pickFace( 'display', id ) );
	fo.add( face, 'mono', Object.keys( scene.fonts.options.mono ) ).name( 'mono face' ).onChange( ( id ) => pickFace( 'mono', id ) );
	fo.add( { f: () => { query.set( 'display', face.display ); query.set( 'mono', face.mono ); location.search = query.toString(); } }, 'f' ).name( 'preview now (reload; unsaved edits are lost)' );
	const ff = gui.addFolder( 'File' );
	if ( canSave ) ff.add( { f: () => api.save() }, 'f' ).name( 'SAVE to disk (Ctrl+S)' );
	ff.add( { f: () => api.exportJson() }, 'f' ).name( 'export JSON' );
	ff.add( { f: () => api.importJson() }, 'f' ).name( 'import JSON' );
	ff.add( { f: () => window.open( `story.html?p=${ ( seq.position / engine.total() ).toFixed( 4 ) }`, '_blank' ) }, 'f' ).name( 'open in story at the playhead' );
	const statusCtl = gui.add( st, 'status' ).name( 'status' ).disable();
	const refreshBeat = () => { const b = copy.beats[ st.beat ] ?? {}; st.label = b.label ?? ''; st.caption = b.caption ?? ''; st.weight = engine.beats[ engine.beatIndex( st.beat ) ]?.weight ?? 1; fb.controllers.forEach( ( c ) => c.updateDisplay() ); };
	refreshBeat();
	addEventListener( 'keydown', ( e ) => { if ( ( e.ctrlKey || e.metaKey ) && e.key === 's' ) { e.preventDefault(); if ( canSave ) api.save(); } } );

	// ---------------------------------------------------------------------------------------------- fly + frustum + gizmo
	const keys = new Set();
	addEventListener( 'keydown', ( e ) => { if ( ! /input|textarea/i.test( e.target.tagName ) ) keys.add( e.key.toLowerCase() ); } );
	addEventListener( 'keyup', ( e ) => keys.delete( e.key.toLowerCase() ) );
	function setFly( on ) {
		st.fly = on;
		engine.free = on;
		controls.enabled = on;
		renderer.domElement.style.pointerEvents = on ? 'auto' : 'none';
		if ( on ) { camera.up.set( 0, 1, 0 ); controls.update(); }
		say( on ? 'fly: drag to orbit, wheel to dolly, WASD / QE to move; then "set camera key"' : 'shot camera' );
	}
	const shotCam = new THREE.PerspectiveCamera( 30, 4 / 3, 0.3, 10 ), frustum = new THREE.CameraHelper( shotCam );
	frustum.visible = false;
	world.add( frustum );
	const tc = new TransformControls( camera, renderer.domElement );
	const gizmo = tc.getHelper();
	world.add( gizmo );
	let drag = null;
	tc.addEventListener( 'dragging-changed', ( e ) => {
		controls.enabled = ! e.value && st.fly;
		const l = engine.LAYERS.find( ( x ) => x.id === st.layer ), obj = theatre.objects.layers.get( st.layer );
		if ( e.value && l && obj ) {
			const m = l.line.mesh, o = obj.value.transform;
			drag = { scrub: studio.scrub(), obj, m, pos: m.position.clone(), quat: m.quaternion.clone(), scale: m.scale.x, o: structuredClone( o ) };
		} else if ( ! e.value && drag ) { drag.scrub.commit(); drag = null; say( `moved ${ st.layer } (Theatre: Layer / ${ st.layer } → transform)` ); }
	} );
	const _q = new THREE.Quaternion(), _e = new THREE.Euler(), deg = THREE.MathUtils.radToDeg;
	tc.addEventListener( 'objectChange', () => {
		if ( ! drag ) return;
		const { m, o } = drag, d = m.position.clone().sub( drag.pos );
		_e.setFromQuaternion( _q.copy( drag.quat ).invert().multiply( m.quaternion ) );
		const value = {
			position: { x: o.position.x + d.x, y: o.position.y + d.y, z: o.position.z + d.z },
			rotation: { x: o.rotation.x + deg( _e.x ), y: o.rotation.y + deg( _e.y ), z: o.rotation.z + deg( _e.z ) },
			scale: o.scale * ( m.scale.x / drag.scale ),
		};
		drag.scrub.capture( ( { set } ) => set( drag.obj.props.transform, value ) );
	} );
	function select( id, fromStudio = false ) {
		st.layer = id;
		layerCtl.updateDisplay();
		const obj = theatre.objects.layers.get( id );
		if ( obj && ! fromStudio ) studio.setSelection( [ obj ] );
	}
	studio.onSelectionChange( ( sel ) => {
		const o = sel.find( ( s ) => s.address?.objectKey?.startsWith( 'Layer / ' ) );
		if ( o ) select( o.address.objectKey.slice( 8 ), true );
	} );
	let lastWall = performance.now();
	const fwd = new THREE.Vector3(), right = new THREE.Vector3();
	function frame( loc, shot ) {
		const now = performance.now(), dt = Math.min( ( now - lastWall ) / 1000, 0.1 );
		lastWall = now;
		const id = engine.beats[ loc.i ]?.id;
		if ( id && id !== st.beat ) { st.beat = id; beatCtl.updateDisplay(); refreshBeat(); }
		if ( st.fly && keys.size ) {
			camera.getWorldDirection( fwd );
			right.crossVectors( fwd, camera.up ).normalize();
			const v = new THREE.Vector3().addScaledVector( fwd, ( keys.has( 'w' ) ? 1 : 0 ) - ( keys.has( 's' ) ? 1 : 0 ) ).addScaledVector( right, ( keys.has( 'd' ) ? 1 : 0 ) - ( keys.has( 'a' ) ? 1 : 0 ) )
				.add( new THREE.Vector3( 0, ( keys.has( 'e' ) ? 1 : 0 ) - ( keys.has( 'q' ) ? 1 : 0 ), 0 ) ).multiplyScalar( st.speed * dt );
			camera.position.add( v );
			controls.target.add( v );
		}
		// the shot camera as a frustum, out to its target
		frustum.visible = st.fly && st.frustum;
		if ( frustum.visible ) {
			shotCam.position.copy( shot.pos );
			shotCam.up.copy( shot.up );
			shotCam.lookAt( shot.tgt );
			shotCam.rotateZ( THREE.MathUtils.degToRad( shot.roll ) );
			shotCam.fov = THREE.MathUtils.radToDeg( 2 * Math.atan( 12 / shot.mm ) );
			shotCam.aspect = camera.aspect;
			shotCam.far = Math.max( 0.5, shot.pos.distanceTo( shot.tgt ) );
			shotCam.near = Math.min( 0.05, shotCam.far / 10 );
			shotCam.updateProjectionMatrix();
			shotCam.updateMatrixWorld();
			frustum.update();
		}
		const l = st.fly && engine.LAYERS.find( ( x ) => x.id === st.layer );
		if ( l && l.line.mesh.visible ) { if ( tc.object !== l.line.mesh ) tc.attach( l.line.mesh ); } else if ( tc.object && ! drag ) tc.detach();
	}

	// ---------------------------------------------------------------------------------------------- operations (also the API for the headless test)
	// Theatre keyframes (scroll units) after an inserted / removed span move with it; removing drops the keys inside the
	// span (a key at its very start survives unless a later key lands there)
	const shiftKeys = ( state, from, delta, dropTo = null ) => {
		for ( const o of Object.values( state.sheetsById.Story.sequence.tracksByObject ) ) for ( const t of Object.values( o.trackData ) ) {
			const landsAtFrom = dropTo !== null && t.keyframes.some( ( k ) => Math.abs( k.position - dropTo ) < 1e-9 );
			t.keyframes = t.keyframes.filter( ( k ) => dropTo === null || k.position < from || k.position >= dropTo || ( k.position === from && ! landsAtFrom ) )
				.map( ( k ) => ( k.position >= ( dropTo ?? from ) ? { ...k, position: Math.max( 0, +( k.position + delta ).toFixed( 6 ) ) } : k ) );
		}
		return state;
	};
	// text layers keep their place in the story when beats come and go: every window / keyframe position (in beats from
	// the layer's own beat) goes to an absolute beat position, through `map`, and back relative to the (new) owner.
	// Works on copies; returns the remapped layers and the ids of those that go: listed in `drop`, or left with no window
	function remapLayers( map, newOwner, newBeats, drop = new Set() ) {
		const kept = [], dropped = [];
		for ( const src of scene.layers ) {
			if ( drop.has( src.id ) ) { dropped.push( src.id ); continue; }
			const def = structuredClone( src ), o0 = engine.beatIndex( def.beat ), owner = newOwner( def.beat ), o1 = newBeats.findIndex( ( b ) => b.id === owner );
			const re = ( p ) => +( map( p + o0 ) - o1 ).toFixed( 6 );
			const keys = ( v ) => { if ( Array.isArray( v ) ) v.forEach( keys ); else if ( v && typeof v === 'object' ) { if ( v.keys ) v.keys.forEach( ( k ) => { k[ 0 ] = re( k[ 0 ] ); } ); else Object.values( v ).forEach( keys ); } };
			def.windows = def.windows.map( ( [ a, b, fi, fo ] ) => [ re( a ), re( b ), fi, fo ] ).filter( ( [ a, b ] ) => b > a );
			if ( ! def.windows.length ) { dropped.push( def.id ); continue; }
			keys( def.params );
			keys( def.scramble );
			def.beat = owner;
			kept.push( def );
		}
		return { kept, dropped };
	}
	const sceneFile = () => scene;
	const api = window.__editor = {
		st, engine, theatre, studio,
		files: () => ( { scene: sceneFile(), copy, theatre: syncBeats( structuredClone( studio.createContentOfSaveFile( PROJECT_ID ) ), scene ) } ), // Theatre's state is frozen
		async save( files = api.files() ) {
			const r = await fetch( './__story/save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify( files ) } ).then( ( x ) => x.json() );
			say( r.ok ? `saved ${ r.saved.join( ', ' ) } (backup in ${ r.backup })` : `save failed: ${ r.error }` );
			return r;
		},
		async saveAndReload( files ) { const r = await api.save( files ); if ( r.ok ) location.reload(); return r; },
		exportJson() {
			const a = document.createElement( 'a' );
			a.href = URL.createObjectURL( new Blob( [ JSON.stringify( api.files(), null, '\t' ) ], { type: 'application/json' } ) );
			a.download = 'story_bundle.json';
			a.click();
			say( 'exported story_bundle.json (scene + copy + theatre)' );
		},
		importJson() {
			const input = Object.assign( document.createElement( 'input' ), { type: 'file', accept: '.json,application/json' } );
			input.onchange = async () => { sessionStorage.setItem( 'story-import', await input.files[ 0 ].text() ); location.reload(); };
			input.click();
		},
		// a copy of beat `id` right after it; layers and keyframes after it move one beat later
		addBeat( id = st.beat ) {
			const k = engine.beatIndex( id ), b = structuredClone( engine.beats[ k ] ), files = api.files();
			b.id = uniq( id, new Set( engine.beats.map( ( x ) => x.id ) ) );
			b.in = { type: 'cut' };
			const beats = [ ...engine.beats ];
			beats.splice( k + 1, 0, b );
			scene.layers = remapLayers( ( a ) => ( a < k + 1 ? a : a + 1 ), ( owner ) => owner, beats ).kept;
			scene.beats = beats;
			copy.beats[ b.id ] = { label: ( copy.beats[ id ]?.label ?? id ) + ' 2', caption: copy.beats[ id ]?.caption ?? '' };
			shiftKeys( files.theatre, engine.starts()[ k ] + ( engine.beats[ k ].weight ?? 1 ), b.weight ?? 1 );
			return api.saveAndReload( { ...files, scene, theatre: syncBeats( files.theatre, scene ) } );
		},
		// remove beat `id`: layers that also show in other beats stay where they are (its own move to a neighbouring
		// beat); layers that only show in this beat go with it, after a confirm (headless: confirmed = true)
		removeBeat( id = st.beat, confirmed = false ) {
			if ( engine.beats.length < 2 ) return say( 'a story needs one beat' );
			const k = engine.beatIndex( id ), from = engine.starts()[ k ], w = engine.beats[ k ].weight ?? 1;
			const beats = engine.beats.filter( ( b ) => b.id !== id ), neighbour = ( engine.beats[ k - 1 ] ?? engine.beats[ k + 1 ] ).id;
			// a beat's own layers that show at most half a beat outside it (fade-ins / tails) go with it
			const own = new Set( scene.layers.filter( ( l ) => l.beat === id && l.windows.reduce( ( s, [ a, b ] ) => s + Math.max( 0, Math.min( b, 0 ) - a ) + Math.max( 0, b - Math.max( a, 1 ) ), 0 ) <= 0.5 ).map( ( l ) => l.id ) );
			const { kept, dropped } = remapLayers( ( a ) => ( a < k ? a : a < k + 1 ? k : a - 1 ), ( o ) => ( o === id ? neighbour : o ), beats, own );
			const ask = `Remove beat ${ id }? ` + ( dropped.length ? `These text layers only show in it and go with it: ${ dropped.join( ', ' ) }. ` : '' ) +
				`Layers that also show in other beats stay (its own move to ${ neighbour }). A backup is kept in _bak/story_saves/.`;
			if ( ! confirmed && ! confirm( ask ) ) return say( 'kept the beat' );
			const files = api.files();
			scene.layers = kept;
			scene.beats = beats;
			delete copy.beats[ id ];
			shiftKeys( files.theatre, from, - w, from + w );
			say( `removed ${ id }${ dropped.length ? `; layers gone with it: ${ dropped.join( ', ' ) }` : '' }` );
			return api.saveAndReload( { ...files, scene, copy, theatre: syncBeats( files.theatre, scene ) } );
		},
		setWeight( id, w ) {
			const k = engine.beatIndex( id ), files = api.files(), old = engine.beats[ k ].weight ?? 1;
			engine.beats[ k ].weight = w;
			shiftKeys( files.theatre, engine.starts()[ k ] + old, w - old );
			return api.saveAndReload( { ...files, scene, theatre: syncBeats( files.theatre, scene ) } );
		},
		// keyframes at the playhead: rig = keys, the fly view (relative to the anchor), lens from its field of view, roll
		setCameraKey( pos = camera.position, target = controls.target, { anchor = st.anchor, roll = st.roll, lens } = {} ) {
			const v3 = ( v ) => ( Array.isArray( v ) ? new THREE.Vector3( ...v ) : new THREE.Vector3( v.x, v.y, v.z ) );
			const a = engine.anchorPoint( anchor ), p = v3( pos ), t = v3( target );
			if ( a ) { p.sub( a ); t.sub( a ); }
			const mm = lens ?? 12 / Math.tan( THREE.MathUtils.degToRad( camera.fov ) / 2 );
			studio.transaction( ( { set } ) => {
				set( cam.props.rig, 'keys' );
				set( cam.props.anchor, anchor );
				set( cam.props.position, { x: p.x, y: p.y, z: p.z } );
				set( cam.props.target, { x: t.x, y: t.y, z: t.z } );
				set( cam.props.lens, mm );
				set( cam.props.roll, roll );
			} );
			say( `camera key at ${ seq.position.toFixed( 2 ) } (${ anchor }, ${ mm.toFixed( 0 ) } mm)` );
		},
		sceneCamera() { studio.transaction( ( { set } ) => set( cam.props.rig, 'scene' ) ); say( `scene camera from ${ seq.position.toFixed( 2 ) }` ); },
		// a new text layer facing the current view, 8 m in front of it, owned by the beat under the playhead
		addLayer( { text = st.text, copyKey = st.copyKey, font = st.font, id, distance = 8, def: extra = {} } = {} ) {
			const loc = beatAt(), beat = engine.beats[ loc.i ].id;
			let key = copyKey;
			if ( ! key || key === '(new line)' ) { // a new copy line in story_copy.json (all caps, like the rest of the type)
				key = uniq( 'line', new Set( Object.keys( copy.lines ) ) );
				copy.lines[ key ] = String( text ).toUpperCase();
			}
			const glyphsOk = [ ...copy.lines[ key ] ].every( ( c ) => ! c.trim() || atlas.glyph( font, c ) );
			const fwdv = camera.getWorldDirection( new THREE.Vector3() ), at = camera.position.clone().addScaledVector( fwdv, distance );
			const h = 2 * distance * Math.tan( THREE.MathUtils.degToRad( camera.fov ) / 2 );
			const def = {
				id: id ?? uniq( 'text', new Set( scene.layers.map( ( l ) => l.id ) ) ), type: 'floating', beat, depth: 'in front', copy: key, font,
				size: +( h * 0.12 ).toFixed( 3 ), color: '#000000', windows: [ [ Math.max( 0, loc.u - 0.5 ), Math.min( 1, loc.u + 0.5 ), 0.1, 0.1 ] ],
				place: { mode: 'world', position: at.toArray().map( ( v ) => +v.toFixed( 3 ) ), look: camera.position.toArray().map( ( v ) => +v.toFixed( 3 ) ), up: camera.up.toArray() },
				params: {}, ...extra,
			};
			scene.layers.push( def );
			if ( ! glyphsOk ) { say( `${ def.id }: new characters, saving and reloading to rebuild the glyph atlas` ); return api.saveAndReload(); }
			engine.buildLayer( def );
			theatre.addLayer( def.id );
			layerCtl = layerCtl.options( engine.LAYERS.map( ( l ) => l.id ) ).name( 'layer' ).onChange( ( v ) => select( v ) );
			select( def.id );
			say( `added ${ def.id } ("${ copy.lines[ key ] }") in beat ${ beat }; warp it in Theatre: Layer / ${ def.id }` );
			return def;
		},
		duplicateLayer( id ) {
			const src = scene.layers.find( ( l ) => l.id === id );
			if ( ! src ) return;
			const def = structuredClone( src );
			def.id = uniq( id, new Set( scene.layers.map( ( l ) => l.id ) ) );
			scene.layers.push( def );
			engine.buildLayer( def );
			theatre.addLayer( def.id );
			layerCtl = layerCtl.options( engine.LAYERS.map( ( l ) => l.id ) ).name( 'layer' ).onChange( ( v ) => select( v ) );
			select( def.id );
			say( `duplicated ${ id } as ${ def.id }` );
		},
		removeLayer( id ) {
			const obj = theatre.objects.layers.get( id );
			if ( obj ) studio.transaction( ( { __experimental_forgetObject } ) => __experimental_forgetObject( obj ) );
			theatre.removeLayer( id );
			engine.removeLayer( id );
			scene.layers = scene.layers.filter( ( l ) => l.id !== id );
			tc.detach();
			layerCtl = layerCtl.options( engine.LAYERS.map( ( l ) => l.id ) ).name( 'layer' ).onChange( ( v ) => select( v ) );
			say( `removed ${ id }` );
		},
		// Theatre values on a layer (static, or a keyframe at the playhead once the prop is sequenced in Theatre)
		setLayer( id, values ) { const obj = theatre.objects.layers.get( id ); studio.transaction( ( { set } ) => { for ( const [ k, v ] of Object.entries( values ) ) set( obj.props[ k ], v ); } ); },
		setFly, select, frustum, gizmo: tc, gui,
	};
	frameFn = frame;
	return api;
}
let frameFn = null;
export function frame( loc, shot, ov ) { frameFn?.( loc, shot, ov ); }
