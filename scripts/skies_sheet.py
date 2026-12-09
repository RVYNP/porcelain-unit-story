# Contact sheet for the sky presets: web/checks/skies_report.json + web/checks/skies/*.jpg -> web/checks/skies_sheet.jpg
# One row per preset (the flat preset in three colours): Modern wide | Modern pair | PS2 wide | PS2 pair, with the
# preset label, build time, GPU-bound frame time per mode and any credit line.
#   python scripts/skies_sheet.py
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

WEB = Path( __file__ ).resolve().parent.parent / 'web'
rep = json.loads( ( WEB / 'checks' / 'skies_report.json' ).read_text( encoding = 'utf-8' ) )
labels = { s[ 'id' ]: s for s in rep[ 'presets' ] }
TW, TH, LABEL, GAP = 400, 250, 300, 6
COLS = [ ( 'modern_wide', 'Modern · wide' ), ( 'modern_pair', 'Modern · pair' ), ( 'ps2_wide', 'PS2 · wide' ), ( 'ps2_pair', 'PS2 · pair' ) ]
rows = rep[ 'presets' ]
HEAD = 64
W = LABEL + len( COLS ) * ( TW + GAP ) + GAP
H = HEAD + len( rows ) * ( TH + GAP ) + GAP + 30
sheet = Image.new( 'RGB', ( W, H ), ( 14, 14, 18 ) )
d = ImageDraw.Draw( sheet )
def font( size, bold = False ):
	for f in ( 'segoeuib.ttf' if bold else 'segoeui.ttf', 'arialbd.ttf' if bold else 'arial.ttf' ):
		try: return ImageFont.truetype( f, size )
		except OSError: pass
	return ImageFont.load_default()
F_T, F_L, F_S = font( 22, True ), font( 15, True ), font( 12 )
d.text( ( 12, 10 ), 'Sky presets · sky_lab.html (Porcelain Unit v18 + SEALER R8 + jelly in space)', fill = ( 235, 235, 240 ), font = F_T )
d.text( ( 12, 38 ), f"headless Chrome · {rep[ 'gpu' ]} · {rep[ 'viewport' ][ 0 ]}x{rep[ 'viewport' ][ 1 ]} · time frozen at t = {rep[ 'frozenT' ]} s · page load {rep[ 'pageLoadMs' ] / 1000:.2f} s · console errors {rep[ 'consoleErrors' ]}", fill = ( 160, 160, 170 ), font = F_S )
for j, ( _, title ) in enumerate( COLS ):
	d.text( ( LABEL + GAP + j * ( TW + GAP ) + 4, HEAD - 18 ), title, fill = ( 200, 200, 210 ), font = F_S )
for i, r in enumerate( rows ):
	y = HEAD + GAP + i * ( TH + GAP )
	name = r[ 'label' ] + ( f" {r[ 'color' ]}" if r.get( 'color' ) else '' )
	lines = [ f"{r[ 'key' ]}", f"build {r[ 'buildMs' ]} ms", f"frame Modern {r[ 'benchModern' ][ 'msPerFrame' ]:.2f} ms", f"frame PS2 {r[ 'benchPS2' ][ 'msPerFrame' ]:.2f} ms" ]
	if r.get( 'credit' ): lines.append( r[ 'credit' ].split( ' · ' )[ 0 ] )
	# wrap the label
	words, cur, wrapped = name.split(), '', []
	for w in words:
		if d.textlength( ( cur + ' ' + w ).strip(), font = F_L ) > LABEL - 20: wrapped.append( cur ); cur = w
		else: cur = ( cur + ' ' + w ).strip()
	wrapped.append( cur )
	ty = y + 8
	for ln in wrapped:
		d.text( ( 12, ty ), ln, fill = ( 240, 240, 245 ), font = F_L ); ty += 20
	ty += 4
	for ln in lines:
		d.text( ( 12, ty ), ln, fill = ( 165, 165, 175 ), font = F_S ); ty += 16
	for j, ( k, _ ) in enumerate( COLS ):
		im = Image.open( WEB / 'checks' / 'skies' / r[ 'shots' ][ k ] ).convert( 'RGB' )
		im.thumbnail( ( TW, TH ), Image.LANCZOS )
		x = LABEL + GAP + j * ( TW + GAP )
		sheet.paste( im, ( x + ( TW - im.width ) // 2, y + ( TH - im.height ) // 2 ) )
d.text( ( 12, H - 24 ), 'Image skies: satara_night_no_lamps (Poly Haven, CC0) · Milky Way panorama: ESO/S. Brunier (CC BY 4.0). All other skies procedural (skies.js).', fill = ( 150, 150, 160 ), font = F_S )
out = WEB / 'checks' / 'skies_sheet.jpg'
sheet.save( out, quality = 88 )
print( out, sheet.size, out.stat().st_size )
