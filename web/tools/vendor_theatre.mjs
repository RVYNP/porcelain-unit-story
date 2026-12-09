// Vendors Theatre.js 0.7.2 (Apache-2.0) as browser ES modules into web/vendor/theatre/ (no bundler at runtime).
//   cd %TEMP%\theatre_npm && npm i @theatre/core@0.7.2 @theatre/studio@0.7.2 esbuild@0.24.0
//   THEATRE_NPM=%TEMP%\theatre_npm node tools/vendor_theatre.mjs
// The npm packages are CommonJS; esbuild turns them into ESM with code splitting, so core.js and studio.js share one
// copy of @theatre/dataverse (theatre-shared-*.js). core.js is what story.html loads; studio.js (the editor UI, React
// bundled in) is only imported by story_editor.js under ?edit and is left out of the public build (tools/build_public.mjs).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, copyFileSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const npm = resolve( process.env.THEATRE_NPM || join( process.env.TEMP || '.', 'theatre_npm' ) );
const out = join( web, 'vendor', 'theatre' );
writeFileSync( join( npm, 'core.js' ), "import * as core from '@theatre/core';\nexport const { getProject, types, val, onChange, createRafDriver, notify } = core;\nexport default core;\n" );
writeFileSync( join( npm, 'studio.js' ), "import * as s from '@theatre/studio';\nexport default s.default ?? s;\n" );
rmSync( out, { recursive: true, force: true } );
mkdirSync( out, { recursive: true } );
execFileSync( process.execPath, [ join( npm, 'node_modules', 'esbuild', 'bin', 'esbuild' ), 'core.js', 'studio.js', '--bundle', '--splitting', '--format=esm',
	'--platform=browser', '--external:util', '--minify', '--legal-comments=eof', `--outdir=${ out }`, '--entry-names=[name]',
	'--chunk-names=theatre-shared-[hash]', '--define:process.env.NODE_ENV="production"' ], { cwd: npm, stdio: 'inherit' } );
for ( const p of [ 'core', 'studio' ] ) copyFileSync( join( npm, 'node_modules', '@theatre', p, 'LICENSE' ), join( out, `LICENSE-${ p }.txt` ) );
// studio checks https://updates.theatrejs.com every few hours: a third-party request (and a CORS console error) from
// a local editor. The check is switched off in the built file; the build fails if the pattern is not found.
{
	const f = join( out, 'studio.js' ), src = readFileSync( f, 'utf8' ), needle = 'if(!"0.7.2".match(/COMPAT/))for(';
	if ( ! src.includes( needle ) ) throw new Error( 'studio update-check pattern not found: re-check tools/vendor_theatre.mjs' );
	writeFileSync( f, src.replace( needle, 'if(false)for(' ) );
}
const v = ( p ) => JSON.parse( readFileSync( join( npm, 'node_modules', '@theatre', p, 'package.json' ), 'utf8' ) ).version;
writeFileSync( join( out, 'VERSION.txt' ), `@theatre/core ${ v( 'core' ) }\n@theatre/studio ${ v( 'studio' ) }\n@theatre/dataverse ${ v( 'dataverse' ) }\nApache-2.0, built with esbuild 0.24.0 by tools/vendor_theatre.mjs\n` );
console.log( 'VENDOR_THEATRE_OK', out );
