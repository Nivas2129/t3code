"""Cut the app and web icons from art.png (square, full bleed). Needs Pillow."""

from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = Path(__file__).parent
BODY = 824  # macOS icon grid: an 824 body centred in a 1024 canvas.
SCALE = 4


def squircle(size: int) -> Image.Image:
    """Apple-like continuous corners (superellipse), antialiased."""
    big = size * SCALE
    half, n = big / 2, 5
    points = []
    for step in range(big + 1):
        x = step / big * 2 - 1
        points.append((x, (1 - abs(x) ** n) ** (1 / n)))
    outline = points + [(x, -y) for x, y in reversed(points)]
    mask = Image.new("L", (big, big))
    ImageDraw.Draw(mask).polygon([(half + x * half, half + y * half) for x, y in outline], fill=255)
    return mask.resize((size, size), Image.LANCZOS)


art = Image.open(HERE / "art.png").convert("RGB").resize((BODY, BODY), Image.LANCZOS)
mask = squircle(BODY)
body = art.convert("RGBA")
# A hairline of light on the top edge, as the system's own icons have.
edge = ImageChops.subtract(mask, ImageChops.offset(mask, 0, 3)).filter(ImageFilter.GaussianBlur(0.8))
body.alpha_composite(Image.composite(Image.new("RGBA", body.size, (255, 255, 255, 90)), Image.new("RGBA", body.size), edge))
body.putalpha(mask)

mac = Image.new("RGBA", (1024, 1024))
shadow = Image.new("RGBA", mac.size)
shadow.paste((0, 0, 0, 77), (100, 112), mask)
mac.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(14)))
mac.alpha_composite(body, (100, 100))
mac.save(HERE / "macos-1024.png", optimize=True)

for name, size in {
    "favicon-16x16": 16,
    "favicon-32x32": 32,
    "apple-touch-icon": 180,
    "icon-192x192": 192,
    "icon-512x512": 512,
}.items():
    body.resize((size, size), Image.LANCZOS).save(HERE / f"{name}.png", optimize=True)
body.save(HERE / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
