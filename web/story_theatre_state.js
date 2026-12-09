// Theatre state helpers with no imports (used in the browser and by tools/story_theatre_init.mjs under node).
export const PROJECT_ID = 'PorcelainStory', SHEET_ID = 'Story';

// a fresh sheet state for a scene: sequence length = the beats' weights, a marker per beat, the Camera / Her / SEALER /
// Look props sequenced (empty tracks, plus rig = scene and override = off at 0), so "set camera at the playhead" and
// Theatre's keyframe buttons write keyframes straight away
export function initialState( scene ) {
	let n = 0;
	const kf = ( value ) => [ { id: 'k' + ( n ++ ), position: 0, connectedRight: true, handles: [ 0.5, 1, 0.5, 0 ], type: 'bezier', value } ];
	const track = ( obj, paths, firsts = {} ) => {
		const trackData = {}, trackIdByPropPath = {};
		paths.forEach( ( p, k ) => {
			const id = `${ obj }_${ k }`, path = JSON.stringify( p.split( '.' ) );
			trackData[ id ] = { type: 'BasicKeyframedTrack', __debugName: `${ obj }:${ path }`, keyframes: p in firsts ? kf( firsts[ p ] ) : [] };
			trackIdByPropPath[ path ] = id;
		} );
		return { trackData, trackIdByPropPath };
	};
	const { markers, length } = beatMarkers( scene );
	return {
		sheetsById: { [ SHEET_ID ]: {
			staticOverrides: { byObject: {} },
			sequence: { subUnitsPerUnit: 30, length, type: 'PositionalSequence', markers, tracksByObject: {
				Camera: track( 'Camera', [ 'rig', 'anchor', 'position.x', 'position.y', 'position.z', 'target.x', 'target.y', 'target.z', 'lens', 'roll' ], { rig: 'scene', anchor: 'world' } ),
				Her: track( 'Her', [ 'override', 'eyes', 'mouth', 'tint' ], { override: false } ),
				SEALER: track( 'SEALER', [ 'override', 'clip', 'speed', 'expression', 'anim', 'emission', 'pulse' ], { override: false } ),
				Look: track( 'Look', [ 'override', 'mode', 'sky', 'glow', 'glowThreshold', 'interlace', 'interlaceAmount', 'vignette', 'exposure' ], { override: false } ),
			} },
		} },
		definitionVersion: '0.4.0', revisionHistory: [],
	};
}
// a marker at the start of every beat (label = beat id) and the sequence length = the sum of the weights
export function beatMarkers( scene ) {
	let at = 0;
	const markers = scene.beats.map( ( b ) => { const m = { id: 'beat_' + b.id, position: at, label: b.id }; at += b.weight ?? 1; return m; } );
	return { markers, length: at };
}
// a saved state brought in line with the scene's beats (markers + length), keyframes untouched
export function syncBeats( state, scene ) {
	const seq = state.sheetsById[ SHEET_ID ].sequence, { markers, length } = beatMarkers( scene );
	seq.markers = markers;
	seq.length = length;
	return state;
}
