// Copy the pinned three.js + lil-gui files the page imports into web/vendor (run after `npm install`).
// NODE_MODULES=<dir> points at an install elsewhere.
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const nm = process.env.NODE_MODULES || join( web, 'node_modules' );
const files = {
	'three/build/three.module.js': 'three/three.module.js',
	'three/build/three.core.js': 'three/three.core.js',
	'three/examples/jsm/loaders/GLTFLoader.js': 'three/addons/loaders/GLTFLoader.js',
	'three/examples/jsm/loaders/HDRLoader.js': 'three/addons/loaders/HDRLoader.js',
	'three/examples/jsm/controls/OrbitControls.js': 'three/addons/controls/OrbitControls.js',
	'three/examples/jsm/controls/TransformControls.js': 'three/addons/controls/TransformControls.js', // story editor gizmo (?edit only)
	'three/examples/jsm/utils/BufferGeometryUtils.js': 'three/addons/utils/BufferGeometryUtils.js',
	'three/examples/jsm/utils/SkeletonUtils.js': 'three/addons/utils/SkeletonUtils.js',
	'three/examples/jsm/libs/meshopt_decoder.module.js': 'three/addons/libs/meshopt_decoder.module.js',
	'three/examples/jsm/lights/RectAreaLightUniformsLib.js': 'three/addons/lights/RectAreaLightUniformsLib.js',
	'three/examples/jsm/lights/RectAreaLightTexturesLib.js': 'three/addons/lights/RectAreaLightTexturesLib.js',
	'three/LICENSE': 'three/LICENSE',
	'lil-gui/dist/lil-gui.esm.js': 'lil-gui/lil-gui.esm.js',
	'lil-gui/LICENSE.md': 'lil-gui/LICENSE.md',
};
for ( const [ from, to ] of Object.entries( files ) ) {
	const dst = join( web, 'vendor', to );
	mkdirSync( dirname( dst ), { recursive: true } );
	cpSync( join( nm, from ), dst );
}
const v = ( p ) => JSON.parse( readFileSync( join( nm, p, 'package.json' ), 'utf8' ) ).version;
console.log( `vendored three ${v( 'three' )}, lil-gui ${v( 'lil-gui' )} -> ${join( web, 'vendor' )}` );
