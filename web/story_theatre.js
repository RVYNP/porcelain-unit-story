// The story on one Theatre.js sheet (vendor/theatre/core.js, Theatre 0.7.2, Apache-2.0). The sequence position IS the
// scroll position (beats; one beat of weight 1 = 1 sequence unit), so scrolling and scrubbing Theatre are the same thing.
// Objects: Camera, Her, SEALER, Look and one "Layer / <id>" per text layer. Every default is neutral: the Camera rig is
// 'scene' (story_scene.json's camera), Her / SEALER / Look have override off, layer offsets add 0 / scale by 1, so an
// untouched sheet renders the story exactly as story_scene.json says. story_theatre.json holds the saved state.
import { SKIES } from './skies.js';

import { PROJECT_ID, SHEET_ID } from './story_theatre_state.js';
export { PROJECT_ID, SHEET_ID };
const EYES = [ 'open', 'half', 'closed', 'wink L', 'wink R' ], MOUTHS = [ 'closed', 'A', 'O' ];
const LED_EXPR = [ 'happy arc', 'U cup', 'open', 'half', 'closed', 'X X', 'heart', 'dot', '> < (source glyph)' ], LED_ANIM = [ 'still', 'blink', 'scan', 'marquee', 'glitch' ];
const opt = ( list ) => Object.fromEntries( list.map( ( v ) => [ v, v ] ) );

export function propsFor( T ) {
	const xyz = ( v = 0 ) => ( { x: T.number( v ), y: T.number( v ), z: T.number( v ) } );
	return {
		camera: {
			rig: T.stringLiteral( 'scene', { scene: 'scene (story_scene.json)', keys: 'keys (this sheet)' } ),
			anchor: T.stringLiteral( 'world', { world: 'world', head: 'her head', led: "SEALER's LED", glasses: 'her glasses', bell: 'the bell' } ),
			position: xyz(), target: xyz(),
			lens: T.number( 35, { range: [ 8, 400 ] } ), roll: T.number( 0, { range: [ - 180, 180 ] } ),
		},
		her: { override: T.boolean( false ), eyes: T.stringLiteral( 'open', opt( EYES ) ), mouth: T.stringLiteral( 'closed', opt( MOUTHS ) ), tint: T.number( 0.53, { range: [ 0, 1 ] } ) },
		sealer: {
			override: T.boolean( false ), clip: T.stringLiteral( 'float idle', opt( [ 'float idle', 'pose cycle', 'frozen' ] ) ), speed: T.number( 2.2, { range: [ 0, 3 ] } ),
			expression: T.stringLiteral( 'happy arc', opt( LED_EXPR ) ), anim: T.stringLiteral( 'blink', opt( LED_ANIM ) ), marquee: T.string( 'SEALER R8 <3' ),
			emission: T.number( 60, { range: [ 0, 60 ] } ), pulse: T.number( 0.15, { range: [ 0, 1 ] } ),
		},
		look: {
			override: T.boolean( false ), mode: T.stringLiteral( 'PS2', opt( [ 'PS2', 'Modern', 'ASCII' ] ) ),
			sky: T.stringLiteral( 'flat', Object.fromEntries( SKIES.map( ( s ) => [ s.id, s.label ] ) ) ), flatColour: T.rgba( { r: 0, g: 1, b: 0, a: 1 } ),
			glow: T.number( 0.35, { range: [ 0, 1.5 ] } ), glowThreshold: T.number( 0.86, { range: [ 0.3, 1 ] } ),
			interlace: T.stringLiteral( 'field flicker', opt( [ 'off', 'scanlines', 'field flicker' ] ) ), interlaceAmount: T.number( 0.1, { range: [ 0, 0.5 ] } ),
			vignette: T.number( 0, { range: [ 0, 1 ] } ), exposure: T.number( - 1.05, { range: [ - 3, 3 ] } ),
			typeColour: T.rgba( { r: 0, g: 1, b: 0, a: 0 } ), // all type in this colour (alpha 0 = each layer's own)
			mat: T.stringLiteral( 'silver3', opt( [ 'original', 'silver3' ] ) ), s3post: T.boolean( true ), // the characters' material, silver3's post grade
			s3exposure: T.number( 0, { range: [ - 2, 2 ] } ), s3gain: T.number( 1, { range: [ 0.5, 2 ] } ), s3bloom: T.number( 0.76, { range: [ 0, 2 ] } ), // the grade's exposure (EV), gain, bloom
		},
		layer: {
			transform: { position: xyz(), rotation: xyz(), scale: T.number( 1, { range: [ 0.01, 20 ] } ) },
			opacity: T.number( 1, { range: [ 0, 1 ] } ),
			colour: T.rgba( { r: 1, g: 1, b: 1, a: 0 } ), // alpha 0 = the scene's colour; 1 = this colour
			outline: T.number( 0, { range: [ 0, 0.5 ] } ),
			wave: { amp: T.number( 0 ), freq: T.number( 0 ), speed: T.number( 0 ), ampZ: T.number( 0 ) },
			bulge: T.number( 0, { range: [ - 2, 2 ] } ), bulgeRadius: T.number( 10, { range: [ 0.1, 200 ] } ),
			twist: T.number( 0, { range: [ - 2, 2 ] } ), tracking: T.number( 0, { range: [ - 1, 3 ] } ),
			scramble: T.number( 0, { range: [ 0, 1 ] } ), marquee: T.number( 0, { range: [ - 50, 50 ] } ),
		},
	};
}
export const layerKey = ( id ) => `Layer / ${ id }`;
const hex = ( c ) => '#' + [ c.r, c.g, c.b ].map( ( v ) => Math.round( Math.min( 1, Math.max( 0, v ) ) * 255 ).toString( 16 ).padStart( 2, '0' ) ).join( '' );

// core: the vendored @theatre/core module; state: story_theatre.json (or undefined for a fresh sheet)
export async function createStoryTheatre( core, { state, layerIds } ) {
	const P = propsFor( core.types );
	const project = core.getProject( PROJECT_ID, state ? { state } : {} );
	const sheet = project.sheet( SHEET_ID );
	const objects = {
		camera: sheet.object( 'Camera', P.camera ), her: sheet.object( 'Her', P.her ),
		sealer: sheet.object( 'SEALER', P.sealer ), look: sheet.object( 'Look', P.look ), layers: new Map(),
	};
	const addLayer = ( id ) => { const o = sheet.object( layerKey( id ), P.layer ); objects.layers.set( id, o ); return o; };
	for ( const id of layerIds ) addLayer( id );
	await project.ready;
	return {
		core, project, sheet, objects, props: P, addLayer,
		removeLayer( id ) { sheet.detachObject( layerKey( id ) ); objects.layers.delete( id ); },
		// the values at scroll position s, as story_core.js overrides
		read( s ) {
			if ( s !== undefined ) sheet.sequence.position = s;
			const her = objects.her.value, se = objects.sealer.value, lk = objects.look.value, layers = {};
			for ( const [ id, o ] of objects.layers ) layers[ id ] = o.value;
			return {
				camera: objects.camera.value,
				her: her.override ? { eyes: her.eyes, mouth: her.mouth, tint: her.tint } : undefined,
				sealer: se.override ? se : undefined,
				look: lk.override ? { mode: lk.mode, sky: lk.sky, skyColor: hex( lk.flatColour ), glow: lk.glow, glowThreshold: lk.glowThreshold,
					interlace: lk.interlace, interlaceAmount: lk.interlaceAmount, vignette: lk.vignette, exposure: lk.exposure,
					typeColor: lk.typeColour.a > 0 ? hex( lk.typeColour ) : undefined, mat: lk.mat, s3post: lk.s3post,
					s3exposure: lk.s3exposure, s3gain: lk.s3gain, s3bloom: lk.s3bloom } : undefined,
				layers,
			};
		},
	};
}

