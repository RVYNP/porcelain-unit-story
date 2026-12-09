# Before / after sheet for notes round 1 -> checks/story_notes_r1.jpg
# python tools/story_notes_sheet.py <before stops dir> <after stops dir> <emoticon dir>
# (stops dirs from tools/story_beat_stops.mjs; the emoticon dir holds emo_33 / emo_gtlt / emo_caret.png, beat 4 with
# ?line.emoticon=:3 / >.< / ^.^)
import sys
from PIL import Image, ImageDraw, ImageFont

B, A, E = sys.argv[ 1:4 ]
f = ImageFont.truetype( 'C:/Windows/Fonts/consolab.ttf', 22 )
fs = ImageFont.truetype( 'C:/Windows/Fonts/consola.ttf', 17 )
W, H, pad, lab = 720, 450, 10, 34
rows = [
	( '04 tele 200mm - "glasses fully opaque, type fully tiles, tighter spacing, :3 instead of <3"', 'b04.png' ),
	( '05 dutch 35mm - "hearts + SEALER type fully tiled, no gaps"', 'b05.png' ),
	( '08 whip 20mm - "center the jelly" (orbit targetDrop -6 -> 0)', 'b08.png' ),
	( '10 end, settled - "bye now" under the bell, black sky, green type', 'p0985.png' ),
]
SW = pad * 3 + W * 2
ew = ( SW - 4 * pad ) // 3
eh = int( ew * 0.625 )
sheet = Image.new( 'RGB', ( SW, 60 + len( rows ) * ( H + lab + pad ) + ( lab + 300 + pad ) + ( lab + eh + pad ) ), ( 16, 16, 20 ) )
d = ImageDraw.Draw( sheet )
d.text( ( pad, 12 ), 'Story notes round 1 - before (left, 10-beat original) / after (right)   story.html?beat=N&t=12, 1600x1000 PS2', font=f, fill=( 255, 255, 255 ) )
y = 60
for t, n in rows:
	d.text( ( pad, y + 6 ), t, font=fs, fill=( 200, 255, 200 ) )
	y += lab
	for k, src in enumerate( [ B, A ] ):
		sheet.paste( Image.open( f'{ src }/{ n }' ).convert( 'RGB' ).resize( ( W, H ), Image.LANCZOS ), ( pad + k * ( W + pad ), y ) )
		d.text( ( pad + k * ( W + pad ) + 8, y + H - 26 ), 'BEFORE' if k == 0 else 'AFTER', font=f, fill=( 255, 230, 0 ) )
	y += H + pad
d.text( ( pad, y + 6 ), '04 glasses detail - before tint 0.53 (see-through) / after tint 1 + lens glint 0 (opaque)', font=fs, fill=( 200, 255, 200 ) )
y += lab
box = ( 700, 340, 1040, 600 )
for k, src in enumerate( [ B, A ] ):
	sheet.paste( Image.open( f'{ src }/b04.png' ).convert( 'RGB' ).crop( box ).resize( ( 390, 300 ), Image.NEAREST ), ( pad + k * ( W + pad ), y ) )
y += 300 + pad
d.text( ( pad, y + 6 ), '04 emoticon options (copy line "emoticon" in story_copy.json; preview with ?line.emoticon=...)', font=fs, fill=( 200, 255, 200 ) )
y += lab
for k, ( n, l ) in enumerate( [ ( 'emo_33', ':3 (shipped)' ), ( 'emo_gtlt', '>.<' ), ( 'emo_caret', '^.^' ) ] ):
	sheet.paste( Image.open( f'{ E }/{ n }.png' ).convert( 'RGB' ).resize( ( ew, eh ), Image.LANCZOS ), ( pad + k * ( ew + pad ), y ) )
	d.text( ( pad + k * ( ew + pad ) + 8, y + eh - 30 ), l, font=f, fill=( 255, 230, 0 ) )
sheet.save( 'checks/story_notes_r1.jpg', quality=88 )
print( 'NOTES_SHEET', sheet.size )
