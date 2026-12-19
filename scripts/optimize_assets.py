#!/usr/bin/env python3
"""压缩打包进 App 的图片资源（可重复执行，已优化则跳过）。

用法：python3 scripts/optimize_assets.py
依赖：Pillow（需带 WebP 支持）
"""
import os
import sys

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
WEB = os.path.join(ROOT, "Resources", "web")
IMG = os.path.join(WEB, "img")
ICON = os.path.join(ROOT, "Resources", "Assets.xcassets", "AppIcon.appiconset", "AppIcon-1024.png")


def _kb(path):
    return os.path.getsize(path) / 1024.0


def car_image():
    src = os.path.join(IMG, "car_h5.png")
    dst = os.path.join(IMG, "car_h5.webp")
    if not os.path.exists(src):
        print("car_h5.webp: already optimized")
        return
    im = Image.open(src).convert("RGBA")
    im.save(dst, "WEBP", quality=85, method=6)
    print("car_h5.webp: %.1f KB -> %.1f KB" % (_kb(src), _kb(dst)))
    os.remove(src)


def logo_image():
    src = os.path.join(IMG, "logo.png")
    dst = os.path.join(IMG, "logo.jpg")
    if not os.path.exists(src):
        print("logo.jpg: already optimized")
        return
    im = Image.open(src).convert("RGB")  # 原图 alpha 全为 255，无透明区域
    im.resize((192, 192), Image.LANCZOS).save(dst, "JPEG", quality=85, optimize=True, progressive=True)
    print("logo.jpg: %.1f KB -> %.1f KB (192x192)" % (_kb(src), _kb(dst)))
    os.remove(src)


def jpeg_photo(name, max_kb, quality):
    p = os.path.join(IMG, name)
    if not os.path.exists(p) or _kb(p) <= max_kb:
        print("%s: already optimized" % name)
        return
    before = _kb(p)
    im = Image.open(p).convert("RGB")
    im.save(p, "JPEG", quality=quality, optimize=True, progressive=True)
    print("%s: %.1f KB -> %.1f KB (q%d)" % (name, before, _kb(p), quality))


def app_icon():
    if not os.path.exists(ICON):
        print("AppIcon: missing")
        return
    im = Image.open(ICON)
    if im.mode == "P":
        print("AppIcon: already optimized")
        return
    before = _kb(ICON)
    q = im.convert("RGB").quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    q.save(ICON, "PNG", optimize=True)
    print("AppIcon-1024.png: %.1f KB -> %.1f KB" % (before, _kb(ICON)))


def update_html():
    p = os.path.join(WEB, "index.html")
    with open(p, encoding="utf-8") as f:
        html = f.read()
    new = html.replace('src="img/car_h5.png"', 'src="img/car_h5.webp"').replace('src="img/logo.png"', 'src="img/logo.jpg"')
    if new != html:
        with open(p, "w", encoding="utf-8") as f:
            f.write(new)
        print("index.html: image references updated")


def main():
    if not os.path.isdir(IMG):
        sys.exit("web/img not found: " + IMG)
    car_image()
    logo_image()
    jpeg_photo("svc_maint_banner.jpg", 40, 80)
    jpeg_photo("svc_store.jpg", 80, 78)
    app_icon()
    update_html()


if __name__ == "__main__":
    main()
