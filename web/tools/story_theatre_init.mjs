// Writes a fresh web/story_theatre.json (neutral Theatre sheet: markers per beat, nothing overridden) for story_scene.json.
//   node tools/story_theatre_init.mjs            (refuses to overwrite; --force to replace an existing file)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const { initialState } = await import( pathToFileURL( join( web, 'story_theatre_state.js' ) ).href );
const out = join( web, 'story_theatre.json' );
if ( existsSync( out ) && ! process.argv.includes( '--force' ) ) { console.error( 'story_theatre.json exists (use --force)' ); process.exit( 1 ); }
const scene = JSON.parse( readFileSync( join( web, 'story_scene.json' ), 'utf8' ) );
writeFileSync( out, JSON.stringify( initialState( scene ), null, '\t' ) + '\n' );
console.log( 'STORY_THEATRE_INIT_OK', out );
