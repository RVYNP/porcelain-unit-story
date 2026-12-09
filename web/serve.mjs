// Static server for the scene (no dependencies). PORT=5178 by default.
// Dev only: POST /__story/save writes the story editor's files (story_scene.json, story_copy.json, story_theatre.json)
// with a timestamped backup of the old ones in _bak/story_saves/. Localhost only (the server binds 127.0.0.1, and the
// request must come from loopback with a same-origin Origin header); STORY_SAVE=0 switches it off. The public build is
// plain static files (tools/build_public.mjs), so the endpoint does not exist there.
import { createServer } from 'node:http';
import { createReadStream, statSync, mkdirSync, copyFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { extname, join, normalize, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve( dirname( fileURLToPath( import.meta.url ) ) );
const port = Number( process.env.PORT || 5178 );
const types = {
	'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
	'.json': 'application/json', '.css': 'text/css', '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.png': 'image/png',
	'.jpg': 'image/jpeg', '.hdr': 'application/octet-stream', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

const SAVE_ON = process.env.STORY_SAVE !== '0';
const SAVE_FILES = { scene: 'story_scene.json', copy: 'story_copy.json', theatre: 'story_theatre.json' };
function storySave( req, res ) {
	const reply = ( code, body ) => res.writeHead( code, { 'content-type': 'application/json' } ).end( JSON.stringify( body ) );
	const origin = req.headers.origin;
	const loopback = [ '127.0.0.1', '::1', '::ffff:127.0.0.1' ].includes( req.socket.remoteAddress );
	if ( ! SAVE_ON || ! loopback || ( origin && ! /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test( origin ) ) ) return reply( 403, { ok: false, error: 'save is local-only' } );
	let body = '', size = 0;
	req.on( 'data', ( c ) => { size += c.length; if ( size > 20e6 ) req.destroy(); else body += c; } );
	req.on( 'end', () => {
		let data;
		try { data = JSON.parse( body ); } catch { return reply( 400, { ok: false, error: 'bad JSON' } ); }
		const parts = Object.keys( SAVE_FILES ).filter( ( k ) => data[ k ] && typeof data[ k ] === 'object' );
		if ( ! parts.length ) return reply( 400, { ok: false, error: 'nothing to save (scene / copy / theatre)' } );
		const stamp = new Date().toISOString().replace( /[:.]/g, '-' ), bak = join( root, '_bak', 'story_saves', stamp );
		mkdirSync( bak, { recursive: true } );
		for ( const k of parts ) {
			const f = join( root, SAVE_FILES[ k ] );
			if ( existsSync( f ) ) copyFileSync( f, join( bak, SAVE_FILES[ k ] ) );
			writeFileSync( f + '.tmp', JSON.stringify( data[ k ], null, '\t' ) + '\n' );
			renameSync( f + '.tmp', f );
		}
		reply( 200, { ok: true, saved: parts.map( ( k ) => SAVE_FILES[ k ] ), backup: `_bak/story_saves/${ stamp }` } );
	} );
}

const handler = ( req, res ) => {
	const url = decodeURIComponent( new URL( req.url, 'http://x' ).pathname );
	if ( url === '/__story/save' ) {
		if ( req.method === 'POST' ) return storySave( req, res );
		return res.writeHead( SAVE_ON ? 204 : 404 ).end(); // the editor checks for the endpoint with GET
	}
	let file = normalize( join( root, url === '/' ? '/index.html' : url ) );
	if ( file !== root && ! file.startsWith( root + sep ) ) { // stay inside the served folder (a bare prefix test would also let a sibling folder like web-private through)
		res.writeHead( 403 ).end();
		return;
	}
	let st;
	try {
		st = statSync( file );
		if ( st.isDirectory() ) {
			file = join( file, 'index.html' );
			st = statSync( file );
		}
	} catch {
		res.writeHead( 404, { 'content-type': 'text/plain' } ).end( 'not found' );
		return;
	}
	res.writeHead( 200, { 'content-type': types[ extname( file ).toLowerCase() ] || 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-cache' } );
	createReadStream( file ).pipe( res );
};
createServer( handler ).listen( port, '127.0.0.1', () => console.log( `serving ${root} at http://localhost:${port}/` ) );
// EXTRA_HOST=<ip of another interface> also serves the pages on that address (e.g. to view from another machine on your network).
// The save endpoint stays local-only: storySave() refuses non-loopback sockets.
if ( process.env.EXTRA_HOST ) createServer( handler ).listen( port, process.env.EXTRA_HOST, () => console.log( `also serving at http://${ process.env.EXTRA_HOST }:${ port }/` ) );
