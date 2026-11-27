from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "brand-source"
PUBLIC_BRAND = ROOT / "client" / "public" / "brand"
PUBLIC_AVATARS = ROOT / "client" / "public" / "avatars"
DESKTOP_BUILD = ROOT / "desktop-client" / "build"

for directory in (PUBLIC_BRAND, PUBLIC_AVATARS, DESKTOP_BUILD):
    directory.mkdir(parents=True, exist_ok=True)


def _is_background(pixel: tuple[int, int, int, int]) -> bool:
    red, green, blue, _ = pixel
    high = max(red, green, blue)
    low = min(red, green, blue)
    return low >= 185 and high - low <= 22


def remove_checkerboard(source: Path, destination: Path) -> Image.Image:
    image = Image.open(source).convert("RGBA")
    width, height = image.size
    pixels = image.load()
    visited = bytearray(width * height)
    queue: deque[tuple[int, int]] = deque()

    for x in range(width):
        queue.append((x, 0))
        queue.append((x, height - 1))
    for y in range(height):
        queue.append((0, y))
        queue.append((width - 1, y))

    while queue:
        x, y = queue.popleft()
        if x < 0 or y < 0 or x >= width or y >= height:
            continue
        index = y * width + x
        if visited[index]:
            continue
        if not _is_background(pixels[x, y]):
            continue

        visited[index] = 1
        red, green, blue, _ = pixels[x, y]
        pixels[x, y] = (red, green, blue, 0)
        queue.append((x + 1, y))
        queue.append((x - 1, y))
        queue.append((x, y + 1))
        queue.append((x, y - 1))

    alpha = image.getchannel("A")
    bbox = alpha.getbbox()
    if bbox is None:
        raise RuntimeError("Background removal produced an empty image.")

    subject = image.crop(bbox)
    side = max(subject.size)
    padding = int(side * 0.06)
    canvas = Image.new("RGBA", (side + padding * 2, side + padding * 2), (0, 0, 0, 0))
    canvas.paste(
        subject,
        ((canvas.width - subject.width) // 2, (canvas.height - subject.height) // 2),
        subject,
    )
    canvas.save(destination, "PNG")
    return canvas


def make_icon_set(master: Image.Image) -> None:
    sizes = [1024, 512, 256, 128, 64, 32]
    for size in sizes:
        resized = master.resize((size, size), Image.Resampling.NEAREST)
        output = PUBLIC_BRAND / f"pony-icon-{size}.png"
        resized.save(output, "PNG")

    master.resize((1024, 1024), Image.Resampling.NEAREST).save(
        PUBLIC_BRAND / "pony-icon.png", "PNG"
    )
    master.resize((1024, 1024), Image.Resampling.NEAREST).save(
        DESKTOP_BUILD / "icon.png", "PNG"
    )

    ico_source = master.resize((256, 256), Image.Resampling.NEAREST)
    ico_source.save(
        PUBLIC_BRAND / "pony-icon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )

    preview = Image.new("RGBA", (640, 640), (8, 10, 14, 255))
    icon = master.resize((512, 512), Image.Resampling.NEAREST)
    preview.alpha_composite(icon, (64, 64))
    preview.convert("RGB").save(SOURCE / "preview-icon-dark.png", "PNG")


def slice_avatars() -> None:
    sheet = Image.open(SOURCE / "avatars-sheet-source.png").convert("RGBA")
    cell = sheet.width // 4
    inset = 14
    cropped = []

    for index in range(16):
        column = index % 4
        row = index // 4
        box = (
            column * cell + inset,
            row * cell + inset,
            (column + 1) * cell - inset,
            (row + 1) * cell - inset,
        )
        avatar = sheet.crop(box)
        avatar.resize((256, 256), Image.Resampling.NEAREST).save(
            PUBLIC_AVATARS / f"avatar-{index + 1:02d}.webp",
            "WEBP",
            quality=92,
            method=6,
        )
        cropped.append(avatar)

    preview_cell = 180
    gap = 8
    preview = Image.new(
        "RGBA",
        (4 * preview_cell + 5 * gap, 4 * preview_cell + 5 * gap),
        (8, 10, 14, 255),
    )
    for index, avatar in enumerate(cropped):
        column = index % 4
        row = index // 4
        thumb = avatar.resize((preview_cell, preview_cell), Image.Resampling.LANCZOS)
        preview.alpha_composite(
            thumb,
            (gap + column * (preview_cell + gap), gap + row * (preview_cell + gap)),
        )
    preview.convert("RGB").save(SOURCE / "preview-avatars.png", "PNG")


def prepare_background() -> None:
    background = Image.open(SOURCE / "hero-arena-source.png").convert("RGB")
    background.save(
        PUBLIC_BRAND / "hero-arena.webp",
        "WEBP",
        lossless=True,
        method=6,
        quality=100,
    )


def main() -> None:
    master = remove_checkerboard(
        SOURCE / "pony-icon-source.png", SOURCE / "pony-icon-master.png"
    )
    make_icon_set(master)
    slice_avatars()
    prepare_background()

    print("Icon:", master.size)
    print("Avatar files:", len(list(PUBLIC_AVATARS.glob("avatar-*.webp"))))
    print("Background:", (PUBLIC_BRAND / "hero-arena.webp").stat().st_size, "bytes")


if __name__ == "__main__":
    main()
