"""Beat sheets for story.html from tools/shoot_story.mjs output -> web/checks/story_beats.jpg, story_mobile.jpg.
python tools/story_sheet.py   (run in web/)"""
import json, os
from PIL import Image, ImageDraw, ImageFont

web = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
chk = os.path.join(web, "checks")
src = os.path.join(chk, "story")
rep = json.load(open(os.path.join(chk, "story_report.json"), encoding="utf-8"))
bold = ImageFont.truetype(r"C:\Windows\Fonts\consolab.ttf", 20)
small = ImageFont.truetype(r"C:\Windows\Fonts\consola.ttf", 16)


def sheet(names, labels, tile, cols, out, title):
    rows = (len(names) + cols - 1) // cols
    pad, head, lab = 12, 46, 50
    W = cols * tile[0] + (cols + 1) * pad
    H = head + rows * (tile[1] + lab) + (rows + 1) * pad
    img = Image.new("RGB", (W, H), (12, 14, 24))
    d = ImageDraw.Draw(img)
    d.text((pad, 12), title, font=bold, fill=(232, 240, 255))
    for k, (n, (l1, l2)) in enumerate(zip(names, labels)):
        x = pad + (k % cols) * (tile[0] + pad)
        y = head + pad + (k // cols) * (tile[1] + lab + pad)
        im = Image.open(os.path.join(src, n + ".png")).convert("RGB")
        im.thumbnail(tile, Image.LANCZOS)
        img.paste(im, (x + (tile[0] - im.width) // 2, y + (tile[1] - im.height) // 2))
        d.text((x, y + tile[1] + 4), l1, font=bold, fill=(255, 211, 107))
        d.text((x, y + tile[1] + 27), l2, font=small, fill=(200, 210, 235))
    img.save(out, quality=90)
    print(out, img.size)


b = rep["beats"]
names = [s["name"] for s in b["beats"]]
labels = [(f"{k + 1:02d} {m['label']} · {m['mm']} mm",
           f"p={s['p']:.2f}  GPU {s['bench']['ms']:.2f} ms/frame  {s['bench']['stats'].get('calls', '?')} calls")
          for k, (s, m) in enumerate(zip(b["beats"], b["meta"]["beats"]))]
sheet(names, labels, (560, 350), 5, os.path.join(chk, "story_beats.jpg"),
      f"story.html  PS2 default look  1600x1000  ?t=12 + ?p stops   load {b['readyMs'] / 1000:.2f} s   download {b['download']['MB']} MB   console errors {len(b['console']['errors'])}")
if "mobile" in rep:
    m = rep["mobile"]
    sheet([s["name"] for s in m["shots"]], [(f"{k + 1:02d} {b['meta']['beats'][k]['label']}", f"p={s['p']:.2f}  {len(s['layers'])} type layers") for k, s in enumerate(m["shots"])],
          (260, 563), 5, os.path.join(chk, "story_mobile.jpg"),
          f"story.html mobile 390x844 DPR2   load {m['readyMs'] / 1000:.2f} s   GPU {m['bench']['ms']:.2f} ms   errors {len(m['console']['errors'])}")
