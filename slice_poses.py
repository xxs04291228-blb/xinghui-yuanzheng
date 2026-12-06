import os, glob, sys
from PIL import Image

RAW_DIR = 'public/art2d_pose_raw'
OUT_DIR = 'public/art2d'
POSES = ['attack', 'skill', 'hit']

def is_bg(r, g, b):
    return g > 80 and g - max(r, b) > 30

def key_out(im):
    im = im.convert('RGBA')
    w, h = im.size
    px = im.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if is_bg(r, g, b):
                dom = g - max(r, b)
                alpha = 0 if dom > 60 else int(255 * (1 - (dom - 30) / 30))
                px[x, y] = (r, min(g, max(r, b)), b, alpha)
            elif g > max(r, b):
                px[x, y] = (r, max(r, b), b, a)
    return im

def split_sheet(im):
    """按列投影找 3 个角色簇，在最宽绿缝处切分"""
    w, h = im.size
    px = im.convert('RGB').load()
    col_fg = []
    for x in range(w):
        fg = 0
        for y in range(0, h, 4):
            r, g, b = px[x, y]
            if not is_bg(r, g, b):
                fg += 1
        col_fg.append(fg)
    # 找前景列区间
    runs = []
    in_run = False
    start = 0
    for x, fg in enumerate(col_fg):
        if fg > 2 and not in_run:
            in_run = True; start = x
        elif fg <= 2 and in_run:
            in_run = False; runs.append([start, x])
    if in_run:
        runs.append([start, w])
    # 合并间距 < 12px 的碎片区间（特效碎片）
    merged = []
    for r in runs:
        if merged and r[0] - merged[-1][1] < 12:
            merged[-1][1] = r[1]
        else:
            merged.append(list(r))
    # 取最宽的 3 个区间
    merged.sort(key=lambda r: r[1] - r[0], reverse=True)
    top = sorted(merged[:3], key=lambda r: r[0])
    if len(top) < 3:
        # 兜底：均分三份
        return [(0, w // 3), (w // 3, 2 * w // 3), (2 * w // 3, w)]
    # 在相邻区间中点切分
    cuts = [0]
    for i in range(2):
        cuts.append((top[i][1] + top[i + 1][0]) // 2)
    cuts.append(w)
    return [(cuts[i], cuts[i + 1]) for i in range(3)]

def normalize(im, dst, max_bytes=200 * 1024):
    im = key_out(im)
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    # 目标高 440，宽不超过 392
    w0, h0 = im.size
    scale = 440 / h0
    if w0 * scale > 392:
        scale = 392 / w0
    nw, nh = max(1, int(w0 * scale)), max(1, int(h0 * scale))
    im = im.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new('RGBA', (400, 480), (0, 0, 0, 0))
    canvas.alpha_composite(im, ((400 - nw) // 2, 472 - nh))
    canvas.save(dst, 'PNG', optimize=True)
    if os.path.getsize(dst) > max_bytes:
        q = canvas.quantize(colors=256, method=Image.Quantize.FASTOCTREE)
        q.save(dst, 'PNG', optimize=True)
    if os.path.getsize(dst) > max_bytes:
        small = canvas.resize((320, 384), Image.LANCZOS)
        q = small.quantize(colors=192, method=Image.Quantize.FASTOCTREE)
        q.save(dst, 'PNG', optimize=True)
    print(f'{dst}: {canvas.size} {os.path.getsize(dst)} bytes')

def main():
    only = sys.argv[1:] or None
    sheets = sorted(glob.glob(os.path.join(RAW_DIR, 'media-generation-*-poses-0-*.png')))
    for sheet_path in sheets:
        hid = os.path.basename(sheet_path).split('-')[2]
        if only and hid not in only:
            continue
        im = Image.open(sheet_path)
        parts = split_sheet(im)
        print(hid, 'sheet', im.size, 'parts', parts)
        for (x0, x1), pose in zip(parts, POSES):
            crop = im.crop((x0, 0, x1, im.size[1]))
            normalize(crop, os.path.join(OUT_DIR, f'{hid}-{pose}.png'))

if __name__ == '__main__':
    main()
