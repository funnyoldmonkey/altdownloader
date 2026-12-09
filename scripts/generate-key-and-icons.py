"""Generate deterministic Chrome extension key/ID and crisp RGBA PNG icons."""

import base64
import hashlib
import json
import math
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "icons"


def generate_extension_key_and_id():
    """Use Node crypto to generate a 2048-bit RSA SPKI DER public key and Chrome Extension ID."""
    js = (
        "const crypto = require('crypto');"
        "const { publicKey } = crypto.generateKeyPairSync('rsa', {"
        "  modulusLength: 2048,"
        "  publicKeyEncoding: { type: 'spki', format: 'der' },"
        "  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }"
        "});"
        "const hash = crypto.createHash('sha256').update(publicKey).digest('hex').slice(0, 32);"
        "const extId = [...hash].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('');"
        "console.log(JSON.stringify({ key: publicKey.toString('base64'), extensionId: extId }));"
    )
    out = subprocess.check_output(["node", "-e", js], text=True).strip()
    return json.loads(out)


def compute_extension_id_from_key(b64_key: str) -> str:
    """Compute Chrome's deterministic 32-char a-p Extension ID from a base64 SPKI DER key."""
    der = base64.b64decode(b64_key)
    digest = hashlib.sha256(der).hexdigest()[:32]
    return "".join(chr(97 + int(ch, 16)) for ch in digest)


def lerp_color(c1, c2, t):
    return tuple(int(round(c1[i] + (c2[i] - c1[i]) * t)) for i in range(len(c1)))


def draw_rounded_rect_gradient(size=512):
    """Draw the AltDownloader green gradient squircle + download arrow + tray at 512x512."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    scale = size / 128.0

    # Gradient squircle mask
    mask = Image.new("L", (size, size), 0)
    mask_draw = ImageDraw.Draw(mask)
    pad = round(4 * scale)
    radius = round(28 * scale)
    mask_draw.rounded_rectangle([pad, pad, size - pad, size - pad], radius=radius, fill=255)

    # Diagonal emerald gradient (#22c55e -> #16a34a -> #047857)
    grad = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = grad.load()
    c_top = (34, 197, 94, 255)
    c_mid = (22, 163, 74, 255)
    c_bot = (4, 120, 87, 255)
    denom = float(2 * size)
    for y in range(size):
        for x in range(size):
            t = (x + y) / denom
            if t < 0.55:
                col = lerp_color(c_top, c_mid, t / 0.55)
            else:
                col = lerp_color(c_mid, c_bot, (t - 0.55) / 0.45)
            # Subtle top gloss highlight
            if y < size * 0.48:
                gloss = max(0.0, 0.22 * (1.0 - y / (size * 0.48)))
                col = lerp_color(col, (255, 255, 255, 255), gloss)
            px[x, y] = col

    img.paste(grad, (0, 0), mask)
    draw = ImageDraw.Draw(img)

    # Inner subtle mint border
    b_pad = round(6 * scale)
    b_rad = round(26 * scale)
    draw.rounded_rectangle(
        [b_pad, b_pad, size - b_pad, size - b_pad],
        radius=b_rad,
        outline=(134, 239, 172, 115),
        width=max(2, round(2 * scale)),
    )

    # Speed accent lines
    def rrect(x, y, w, h, r, fill):
        draw.rounded_rectangle(
            [round(x * scale), round(y * scale), round((x + w) * scale), round((y + h) * scale)],
            radius=round(r * scale),
            fill=fill,
        )

    rrect(24, 28, 18, 5, 2.5, (187, 247, 208, 220))
    rrect(20, 39, 12, 5, 2.5, (187, 247, 208, 155))
    rrect(86, 28, 18, 5, 2.5, (187, 247, 208, 220))
    rrect(96, 39, 12, 5, 2.5, (187, 247, 208, 155))

    # Downward arrow shaft + arrowhead (crisp white)
    rrect(55, 20, 18, 42, 4, (255, 255, 255, 255))
    arrow_poly = [
        (37 * scale, 56 * scale),
        (91 * scale, 56 * scale),
        (64 * scale, 86.5 * scale),
    ]
    draw.polygon(arrow_poly, fill=(255, 255, 255, 255))

    # Download tray (mint-white)
    tray_color = (220, 252, 231, 255)
    rrect(28, 93, 72, 15, 7, tray_color)
    rrect(28, 79, 14, 29, 6, tray_color)
    rrect(86, 79, 14, 29, 6, tray_color)

    return img


def main():
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    master = draw_rounded_rect_gradient(512)
    for sz in (16, 32, 48, 128):
        out_path = ICONS_DIR / f"icon{sz}.png"
        resized = master.resize((sz, sz), Image.Resampling.LANCZOS)
        resized.save(out_path, format="PNG")
        print(f"Saved {out_path} ({resized.size}, {resized.mode})")

    manifest_path = ROOT / "manifest.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if manifest.get("key"):
            ext_id = compute_extension_id_from_key(manifest["key"])
            print(json.dumps({"key": manifest["key"], "extensionId": ext_id}))
            return

    info = generate_extension_key_and_id()
    print(json.dumps(info))


if __name__ == "__main__":
    main()
