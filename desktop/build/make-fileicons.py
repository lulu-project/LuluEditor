# .md / .txt 파일 아이콘 만들기 (앱 아이콘 속 문서 모양과 같은 스타일)
# 쓰는 법: python3 make-fileicons.py  → md-1024.png, txt-1024.png, md.ico, txt.ico 생성
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
import io, struct, os
B = os.path.dirname(os.path.abspath(__file__)) + '/'
TEAL = (10, 58, 72); TEAL2 = (13, 92, 107); ORANGE = (255, 171, 64)
FONT = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'

def paper_mask(W, x0, y0, x1, y1, fold, r):
    m = Image.new('L', (W, W), 0); d = ImageDraw.Draw(m)
    d.polygon([(x0 + r, y0), (x1 - fold, y0), (x1, y0 + fold), (x1, y1 - r), (x1 - r, y1), (x0 + r, y1), (x0, y1 - r), (x0, y0 + r)], fill=255)
    for cx, cy in [(x0 + r, y0 + r), (x0 + r, y1 - r), (x1 - r, y1 - r)]:
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    d.rectangle((x0, y0 + r, x0 + r, y1 - r), fill=255); d.rectangle((x0 + r, y1 - r, x1 - r, y1), fill=255); d.rectangle((x1 - r, y0 + fold, x1, y1 - r), fill=255)
    d.rectangle((x0 + r, y0, x1 - fold, y0 + r), fill=255)
    return m

def file_icon(label, color, bookmark, S=1024):
    k = 2; W = S * k
    x0, y0, x1, y1 = int(W * .17), int(W * .07), int(W * .83), int(W * .93)
    fold = int(W * .20); r = int(W * .045)
    mask = paper_mask(W, x0, y0, x1, y1, fold, r)
    im = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    # 그림자: 종이 모양 그대로(접힌 모서리 뒤에 덩어리가 보이지 않게)
    sh = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    sh.putalpha(ImageChops.offset(mask, 5 * k, 12 * k).point(lambda v: int(v * .30)))
    sh = sh.filter(ImageFilter.GaussianBlur(13 * k)); im.alpha_composite(sh)
    # 테두리(밝은 바탕에서도 보이게): 종이 마스크에서 안쪽으로 줄인 마스크를 뺀 띠
    lw = int(W * .012)
    # 안쪽으로 줄인 마스크: 흐리게 한 뒤 높은 값에서 자름(큰 MinFilter는 매우 느림)
    sig = lw / 1.15
    inner = mask.filter(ImageFilter.GaussianBlur(sig)).point(lambda v: 255 if v > 214 else 0).filter(ImageFilter.GaussianBlur(1.0))
    ring = ImageChops.subtract(mask, inner)
    border = Image.new('RGBA', (W, W), TEAL2 + (255,)); border.putalpha(ring)
    paper = Image.new('RGBA', (W, W), (255, 255, 255, 255)); paper.putalpha(mask)
    im.alpha_composite(paper); im.alpha_composite(border)
    d = ImageDraw.Draw(im)
    # 접힌 부분
    d.polygon([(x1 - fold, y0), (x1, y0 + fold), (x1 - fold, y0 + fold)], fill=(222, 229, 233, 255))
    d.line([(x1 - fold, y0), (x1 - fold, y0 + fold), (x1, y0 + fold)], fill=TEAL2 + (255,), width=lw)
    sh_ = lw * 0.354  # 대각선 테두리(접힌 모서리 가장자리)를 종이 안쪽에 맞춰 다시 그림
    d.line([(x1 - fold - sh_, y0 + sh_), (x1 - sh_, y0 + fold + sh_)], fill=TEAL2 + (255,), width=lw)
    # 책갈피(.md만): 접힌 모서리와 겹치지 않게 왼쪽에
    if bookmark:
        bx0, bx1 = int(W * .50), int(W * .59); by0 = y0 + lw; by1 = int(W * .27)
        d.polygon([(bx0, by0), (bx1, by0), (bx1, by1), ((bx0 + bx1) // 2, by1 - int(W * .035)), (bx0, by1)], fill=ORANGE + (255,))
    # 글자
    fs = int(W * (.30 if len(label) == 2 else .235))
    f = ImageFont.truetype(FONT, fs)
    bb = d.textbbox((0, 0), label, font=f); tw, th = bb[2] - bb[0], bb[3] - bb[1]
    cx = (x0 + x1) // 2; cy = int(W * .56)
    d.text((cx - tw / 2 - bb[0], cy - th / 2 - bb[1]), label, font=f, fill=color + (255,))
    if label == 'TXT':
        for i, yy in enumerate((0.74, 0.80, 0.86)):
            d.line([(int(W * .30), int(W * yy)), (int(W * (.70 if i < 2 else .55)), int(W * yy))], fill=(190, 200, 205, 255), width=int(W * .012))
    return im.resize((S, S), Image.LANCZOS)

def small(img, s):
    t = img.resize((s, s), Image.LANCZOS)
    return t.filter(ImageFilter.UnsharpMask(radius=0.6, percent=60, threshold=2)) if s <= 48 else t

def write_ico(img, path, sizes=(256, 128, 64, 48, 32, 24, 16)):
    pngs = []
    for s in sizes:
        b = io.BytesIO(); small(img, s).save(b, 'PNG'); pngs.append(b.getvalue())
    head = struct.pack('<HHH', 0, 1, len(sizes)); off = 6 + 16 * len(sizes); ent = b''
    for s, p in zip(sizes, pngs):
        ent += struct.pack('<BBBBHHII', 0 if s >= 256 else s, 0 if s >= 256 else s, 0, 0, 1, 32, len(p), off); off += len(p)
    open(path, 'wb').write(head + ent + b''.join(pngs))

if __name__ == '__main__':
    md = file_icon('MD', TEAL, True); txt = file_icon('TXT', (70, 84, 92), False)
    md.save(B + 'md-1024.png'); txt.save(B + 'txt-1024.png')
    write_ico(md, B + 'md.ico'); write_ico(txt, B + 'txt.ico')
    print('ok')
