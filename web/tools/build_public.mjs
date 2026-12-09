// The public build of story.html: plain static files in ../dist_public/ (no server code, no editor).
//   node web/tools/build_public.mjs            (BUILD_OUT=<dir> writes somewhere else)
// Copies only what the story loads: its modules, the scene / copy / Theatre state, vendored three + lil-gui + Theatre
// CORE (not studio), and the assets of the default load (+ the sky images for ?sky=). Left out: story_editor.js,
// vendor/theatre/studio.js, TransformControls, serve.mjs (the save endpoint), tools, checks, backups, unused models.
// Then it fails if any file in the build carries Theatre Studio or editor code, or if a listed file is missing or
// spelled with the wrong case (the host's file system is case-sensitive).
import { cpSync, mkdirSync, rmSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const root = resolve( web, '..' );
const out = process.env.BUILD_OUT ? resolve( process.env.BUILD_OUT ) : join( root, 'dist_public' );
const FILES = [
	'story.html', 'story.js', 'story_core.js', 'story_type.js', 'story_fonts.js', 'story_theatre.js', 'story_theatre_state.js',
	'story_scene.json', 'story_copy.json', 'story_theatre.json',
	'main.js', 'ps2.js', 'space.js', 'sealer.js', 'skies.js', 'ascii.js', 'jelly_hifi.js', 'silver3.js',
	'explainer.js', 'explainer.css', 'explainer_copy.json', 'fonts.css', 'fonts.html', 'vendor/fonts',
	'vendor/three/three.module.js', 'vendor/three/three.core.js', 'vendor/three/LICENSE',
	'vendor/three/addons/loaders', 'vendor/three/addons/controls/OrbitControls.js', 'vendor/three/addons/lights', 'vendor/three/addons/libs', 'vendor/three/addons/utils',
	'vendor/lil-gui', 'vendor/theatre/core.js', 'vendor/theatre/LICENSE-core.txt', 'vendor/theatre/VERSION.txt',
	'assets/porcelain_unit_v18.glb', 'assets/sealer_r8_anim_v2.glb', 'assets/studio_small_08_2k.hdr', 'assets/pu_rig.json',
	'assets/face', 'assets/jelly_hifi/lite', 'assets/sky',
];
const ROOT_FILES = [ 'LICENSE', 'ASSETS_LICENSE.md' ]; // licence texts travel with the build
// every listed path must exist with exactly this spelling (Windows / macOS would accept a wrong case, Linux does not)
const exactCase = ( base, p ) => p.split( '/' ).every( ( seg, i, a ) => readdirSync( join( base, ...a.slice( 0, i ) ) ).includes( seg ) );
const missing = [ ...FILES.filter( ( f ) => ! exactCase( web, f ) ), ...ROOT_FILES.filter( ( f ) => ! exactCase( root, f ) ) ];
if ( missing.length ) { console.error( 'BUILD_PUBLIC_FAILED missing or wrongly-cased files:\n  ' + missing.join( '\n  ' ) ); process.exit( 1 ); }
rmSync( out, { recursive: true, force: true } );
for ( const f of FILES ) { mkdirSync( dirname( join( out, f ) ), { recursive: true } ); cpSync( join( web, f ), join( out, f ), { recursive: true } ); }
for ( const f of ROOT_FILES ) cpSync( join( root, f ), join( out, f ) );
for ( const f of readdirSync( join( web, 'vendor', 'theatre' ) ) ) if ( f.startsWith( 'theatre-shared-' ) ) cpSync( join( web, 'vendor', 'theatre', f ), join( out, 'vendor', 'theatre', f ) );

// the gate: no studio / editor code or files in the build
const walk = ( d ) => readdirSync( d ).flatMap( ( f ) => ( statSync( join( d, f ) ).isDirectory() ? walk( join( d, f ) ) : [ join( d, f ) ] ) );
const all = walk( out );
const MARKERS = [ 'theatrejs-studio-root', 'Toggle graph editor', 'studio.initialize', 'TransformControls', '__story/save' ];
const bad = [];
for ( const f of all ) {
	const rel = relative( out, f ).replace( /\\/g, '/' );
	if ( /(^|\/)(studio\.js|story_editor\.js|serve\.mjs|TransformControls\.js)$/.test( rel ) ) bad.push( rel + ' (file)' );
	if ( /\.(js|mjs|html|json)$/.test( f ) ) { const s = readFileSync( f, 'utf8' ); for ( const m of MARKERS ) if ( s.includes( m ) ) bad.push( `${ rel }: "${ m }"` ); }
}
// the editor must stay behind the localhost check in story.js (a public host never imports it)
if ( ! /const EDIT = query\.has\( 'edit' \) && \[ 'localhost', '127\.0\.0\.1' \]\.includes\( location\.hostname \)/.test( readFileSync( join( out, 'story.js' ), 'utf8' ) ) ) bad.push( 'story.js: the localhost-only EDIT guard is gone' );
const mb = all.reduce( ( a, f ) => a + statSync( f ).size, 0 ) / 1e6;
if ( bad.length ) { console.error( 'BUILD_PUBLIC_FAILED studio / editor code in the build:\n  ' + bad.join( '\n  ' ) ); process.exit( 1 ); }
console.log( `BUILD_PUBLIC_OK ${ out }: ${ all.length } files, ${ mb.toFixed( 1 ) } MB, no studio / editor code (checked: ${ MARKERS.join( ', ' ) })` );
