# The "satara night" sky preset (web/skies.js): crop the sky above the treeline out of Poly Haven's
# satara_night_no_lamps_2k.hdr (CC0) and write it as its own Radiance .hdr. The pixels are unchanged (float RGB as read,
# re-encoded RGBE); only rows 0..339 of 1024 (elevation 90 -> 30.23 degrees) are kept: below that the trees start.
# The source HDRI is only read.
#   python scripts/sky_satara_crop.py <path to satara_night_no_lamps_2k.hdr>
import hashlib, json, sys
from pathlib import Path

import cv2
import numpy as np

SRC = Path( sys.argv[ 1 ] )
DST = Path( __file__ ).resolve().parent.parent / 'web' / 'assets' / 'sky' / 'satara_night_sky_2k.hdr'
ROWS = 340

sha = lambda p: hashlib.sha256( p.read_bytes() ).hexdigest()
before = sha( SRC )
im = cv2.imread( str( SRC ), cv2.IMREAD_ANYDEPTH | cv2.IMREAD_COLOR )
assert im.shape == ( 1024, 2048, 3 ), im.shape
crop = np.ascontiguousarray( im[ :ROWS ] )
DST.parent.mkdir( parents = True, exist_ok = True )
assert cv2.imwrite( str( DST ), crop )
back = cv2.imread( str( DST ), cv2.IMREAD_ANYDEPTH | cv2.IMREAD_COLOR )
err = float( np.abs( back - crop ).max() / max( crop.max(), 1e-9 ) )
info = {
	'src': str( SRC ), 'src_sha256_before': before, 'src_sha256_after': sha( SRC ),
	'dst': str( DST ), 'dst_sha256': sha( DST ), 'dst_bytes': DST.stat().st_size, 'size': [ crop.shape[ 1 ], crop.shape[ 0 ] ],
	'horizon_deg': 90 - ROWS / 1024 * 180, 'rgbe_roundtrip_max_rel_err': err,
	'stats': { 'median': float( np.median( crop ) ), 'p99': float( np.percentile( crop, 99 ) ), 'max': float( crop.max() ) },
}
print( json.dumps( info, indent = 1 ) )
sys.exit( 0 if info[ 'src_sha256_before' ] == info[ 'src_sha256_after' ] else 1 )
