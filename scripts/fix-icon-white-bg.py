from PIL import Image
import os

root = r"C:\projects\isentcare\isentcare_android\assets\images"

# 1) Foreground: turn near-black opaque pixels into transparent so white bg shows through
fg_path = os.path.join(root, "android-icon-foreground.png")
fg = Image.open(fg_path).convert("RGBA")
pixels = fg.load()
w, h = fg.size
for y in range(h):
    for x in range(w):
        r, g, b, a = pixels[x, y]
        if a > 0 and r < 25 and g < 25 and b < 25:
            pixels[x, y] = (0, 0, 0, 0)
fg.save(fg_path)
print("updated foreground", fg.size)

# 2) Background image: solid white
bg_path = os.path.join(root, "android-icon-background.png")
bg = Image.new("RGBA", (w, h), (255, 255, 255, 255))
bg.save(bg_path)
print("updated background", bg.size)

# 3) Main icon.png used by Expo root icon — whitish outside circle
icon_path = os.path.join(root, "icon.png")
icon = Image.open(icon_path).convert("RGBA")
px = icon.load()
iw, ih = icon.size
for y in range(ih):
    for x in range(iw):
        r, g, b, a = px[x, y]
        if a > 0 and r < 25 and g < 25 and b < 25:
            px[x, y] = (255, 255, 255, 255)
icon.save(icon_path)
print("updated icon.png", icon.size)
