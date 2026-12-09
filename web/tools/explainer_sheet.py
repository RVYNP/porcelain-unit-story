"""checks/explainer_sheet.jpg from tools/shoot_explainer.mjs output: python tools/explainer_sheet.py"""
import json, os
from PIL import Image, ImageDraw, ImageFont

web = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = os.path.join(web, 'checks', 'explainer')
rep = json.load(open(os.path.join(web, 'checks', 'explainer_report.json')))
mono = lambda s: ImageFont.truetype('lucon.ttf', s) if os.path.exists(r'C:\Windows\Fonts\lucon.ttf') else ImageFont.load_default()
F, FS = mono(20), mono(16)
desk = [('main_closed', 'main page, closed: the ? button (top left)'), ('main_ps2_open', 'main, PS2: open, ragged'), ('main_ps2_point_jelly', 'main, PS2: hover JELLY -> ring on the bell'),
        ('main_point_gui', 'main: hover DITHER -> PS2 > dither flashes'), ('main_modern_justified', 'Modern, justified; her: behind column'), ('story_closed', 'story, closed: ? beside the HUD title'),
        ('story_green_ragged', 'story on green: hover BEATS -> 02/10'), ('story_green_justified', 'story beat 5, justified'), ('editor_open', 'editor: hover MARKER -> Beats panel')]
mob = [('mobile_story_closed', 'phone 390x844: closed'), ('mobile_story_open', 'phone: full-screen sheet'), ('mobile_main_justified', 'phone: justified')]
TW, TH, CAP, PAD = 800, 500, 34, 16
cols = 3
rows_d = (len(desk) + cols - 1) // cols
MW, MH = 300, 650
W = PAD + cols * (TW + PAD)
H = PAD + rows_d * (TH + CAP + PAD) + MH + CAP + PAD
sheet = Image.new('RGB', (W, H), (10, 14, 34))
d = ImageDraw.Draw(sheet)
def shots():
    return {s['name']: s for s in rep.get('shots', [])}
S = shots()
for k, (n, label) in enumerate(desk):
    x, y = PAD + (k % cols) * (TW + PAD), PAD + (k // cols) * (TH + CAP + PAD)
    im = Image.open(os.path.join(src, n + '.png')).convert('RGB').resize((TW, TH), Image.LANCZOS)
    sheet.paste(im, (x, y + CAP))
    c = S.get(n, {}).get('charsPerLine')
    d.text((x, y + 6), label + (f"   [{c['mean']} ch/line]" if c and S[n].get('open') else ''), fill=(232, 240, 255), font=F)
y0 = PAD + rows_d * (TH + CAP + PAD)
for k, (n, label) in enumerate(mob):
    x = PAD + k * (MW + PAD)
    im = Image.open(os.path.join(src, n + '.png')).convert('RGB').resize((MW, MH), Image.LANCZOS)
    sheet.paste(im, (x, y0 + CAP))
    d.text((x, y0 + 6), label, fill=(232, 240, 255), font=FS)
# numbers
a = rep.get('a11y', {})
lines = ['EXPLAINER CHECKS (headless Chrome, 1600x1000 + 390x844 DPR 2)',
         f"console errors / warnings / failed requests: {len(rep.get('console', []))}",
         'closed = pixel-identical: main PS2 ?shot&t=12 and story ?beat=2/5/7&t=12: 0 px;',
         '  main Modern: within its own run-to-run noise (~230 px at 1/255, same in a no-explainer rerun)',
         f"? key opens, focus -> title: {a.get('afterQuestionKey', {}).get('active')}",
         f"Tab x{a.get('tabForward', {}).get('presses')}: left panel {a.get('tabForward', {}).get('leftThePanel')}x; Shift+Tab x6: {a.get('tabBackward', {}).get('leftThePanel')}x",
         f"Esc closes, focus back to: {a.get('afterEsc', {}).get('active')}; aria-expanded {a.get('afterEsc', {}).get('expanded')}",
         f"? typed in a text field opens it: {a.get('typedInField', {}).get('opened')}",
         f"public build (dist_public, plain static): opens, 0 console errors, no editor: {rep.get('public', {}).get('open')}",
         f"hyphens:auto in this headless Chrome: {'works' if a.get('hyphenation', {}).get('works') else 'no dictionary (justified, unhyphenated)'}",
         'contrast (WCAG): body 11.0-17.1:1, sidenotes 7.2+:1, gold 9.0+:1,',
         '  subheads 5.3+:1 (worst case: panel over pure white)']
x = PAD + 3 * (MW + PAD) + 20
for i, t in enumerate(lines):
    d.text((x, y0 + CAP + 10 + i * 30), t, fill=(255, 211, 107) if i == 0 else (201, 216, 255), font=F)
out = os.path.join(web, 'checks', 'explainer_sheet.jpg')
sheet.save(out, quality=88)
print('SHEET', out, sheet.size)
