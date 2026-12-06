import os, sys
from PIL import Image

def process(src, dst, target_h=480, max_bytes=200*1024):
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    px = im.load()
    for y in range(h):
        for x in range(w):
            r,g,b,a = px[x,y]
            # green screen: G significantly higher than R and B
            if g > 80 and g - max(r,b) > 30:
                # soft edge: alpha based on dominance
                dom = g - max(r,b)
                if dom > 60:
                    alpha = 0
                else:
                    alpha = int(255 * (1 - (dom-30)/30))
                # despill
                ng = min(g, max(r,b))
                px[x,y] = (r, ng, b, alpha)
            else:
                # despill residual green tint on edges
                if g > max(r,b):
                    ng = max(r,b)
                    px[x,y] = (r, ng, b, a)
    # crop to bbox of non-transparent
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    # resize to target height
    def resize_h(img, th):
        w0,h0 = img.size
        nw = max(1, int(w0 * th / h0))
        return img.resize((nw, th), Image.LANCZOS)
    out = resize_h(im, target_h)
    out.save(dst, "PNG", optimize=True)
    # if too big, shrink / quantize
    if os.path.getsize(dst) > max_bytes:
        out2 = resize_h(im, 400)
        out2.save(dst, "PNG", optimize=True)
        out = out2
    if os.path.getsize(dst) > max_bytes:
        # quantize to 256 colors with alpha preserved via P mode convert trick
        try:
            q = out.quantize(colors=256, method=Image.Quantize.FASTOCTREE)
            q.save(dst, "PNG", optimize=True)
        except Exception as e:
            print(f"quantize fail {dst}: {e}")
    if os.path.getsize(dst) > max_bytes:
        out3 = resize_h(im, 320)
        try:
            q = out3.quantize(colors=192, method=Image.Quantize.FASTOCTREE)
            q.save(dst, "PNG", optimize=True)
        except Exception:
            out3.save(dst, "PNG", optimize=True)
    print(f"{dst}: {out.size} {os.path.getsize(dst)} bytes")

if __name__ == "__main__":
    # args: pairs src dst
    args = sys.argv[1:]
    for i in range(0, len(args), 2):
        process(args[i], args[i+1])
