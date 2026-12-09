// The story's two type faces, self-hosted (vendor/fonts/, OFL), so the page looks the same on Windows, macOS and iOS:
// story_scene.json "fonts" names a display and a mono option (?display=<id> / ?mono=<id> override them). Each option is
// either vendored files ({ files: { weight: url }, scene: the weight the in-scene type uses, hud: the HUD's }) or, for
// comparison only, a system stack ({ system }), which differs per machine. Characters the faces lack (Δ → ≤ ▼ ● ♥) come
// from a small symbols subset (fonts.symbols), never from the visitor's system. All of it loads before the glyph atlas.
import { FONTS } from './story_type.js';

async function addFace( name, url, weight ) {
	const face = new FontFace( name, `url(${ url })`, { weight, display: 'block' } );
	document.fonts.add( face );
	await face.load();
}

// loads one option; returns { id, name, stack (CSS font-family list), canvas (the atlas' font string, {px} = size),
// hud (the HUD's weight for it) }
export async function loadFont( cfg, kind, id ) {
	const o = cfg.options[ kind ][ id ], sym = `"${ cfg.symbols.family }"`;
	if ( o.system ) return { id, name: o.name, stack: o.system, canvas: `${ o.scene ?? 'normal' } {px}px ${ o.system }`, hud: 400 };
	const fam = `PU ${ kind } ${ id }`, files = Object.entries( o.files );
	// one file answers every weight (no synthetic bold, which differs between browsers); several: each its own weight
	await Promise.all( files.map( ( [ w, url ] ) => addFace( fam, url, files.length > 1 ? w : '100 900' ) ) );
	return { id, name: o.name, stack: `"${ fam }", ${ sym }`, canvas: `${ o.scene ?? 400 } {px}px "${ fam }", ${ sym }`, hud: o.hud ?? 400 };
}

export const loadSymbols = ( cfg ) => addFace( cfg.symbols.family, cfg.symbols.file, '100 900' );

// the faces this page uses (the query overrides the scene's choice); points the atlas at them once they are ready
export async function loadFonts( cfg, query ) {
	const pick = ( kind ) => ( cfg.options[ kind ][ query?.get( kind ) ] ? query.get( kind ) : cfg[ kind ] );
	await loadSymbols( cfg );
	const [ display, mono ] = await Promise.all( [ loadFont( cfg, 'display', pick( 'display' ) ), loadFont( cfg, 'mono', pick( 'mono' ) ) ] );
	await document.fonts.ready;
	FONTS.display = display.canvas;
	FONTS.mono = mono.canvas;
	return { display, mono };
}
