#!/usr/bin/env python3
"""新英雄 4 姿势图纸切片：站立/攻击/技能/受击 -> public/art2d/<id>.png 等（400x480 规范）"""
import os, glob, sys
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from slice_poses import is_bg, key_out, normalize

RAW_DIR = 'public/art2d_new_raw'
OUT_DIR = 'public/art2d'
POSES = ['stand', 'attack', 'skill', 'hit']

def split_sheet4(im):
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
    merged = []
    for r in runs:
        if merged and r[0] - merged[-1][1] < 12:
            merged[-1][1] = r[1]
        else:
            merged.append(list(r))
    merged.sort(key=lambda r: r[1] - r[0], reverse=True)
    top = sorted(merged[:4], key=lambda r: r[0])
    if len(top) < 4:
        return [(w * i // 4, w * (i + 1) // 4) for i in range(4)], len(top)
    cuts = [0]
    for i in range(3):
        cuts.append((top[i][1] + top[i + 1][0]) // 2)
    cuts.append(w)
    return [(cuts[i], cuts[i + 1]) for i in range(4)], 4

def main():
    only = sys.argv[1:] or None
    sheets = sorted(glob.glob(os.path.join(RAW_DIR, 'media-generation-*-sheet-0-*.webp')))
    print(f'{len(sheets)} sheets')
    for sheet_path in sheets:
        hid = os.path.basename(sheet_path).split('-')[2]
        if only and hid not in only:
            continue
        im = Image.open(sheet_path)
        parts, nfound = split_sheet4(im)
        print(hid, 'sheet', im.size, 'clusters', nfound)
        for (x0, x1), pose in zip(parts, POSES):
            crop = im.crop((x0, 0, x1, im.size[1]))
            dst = os.path.join(OUT_DIR, f'{hid}.png' if pose == 'stand' else f'{hid}-{pose}.png')
            normalize(crop, dst)

if __name__ == '__main__':
    main()
