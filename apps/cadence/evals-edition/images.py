"""Save the pictures of the Evals course: pages, figures and excerpts."""

import io

import pymupdf
from PIL import Image

EXCERPT_LEFT, EXCERPT_RIGHT = 58, 558  # the text column, in PDF points


def save_pages(document, folder):
    """Save every page as <page>.webp."""
    for number, page in enumerate(document, 1):
        if number == 1 or number % 50 == 0:
            print(f"Rendering page {number} of {len(document)}", flush=True)
        _render(page, scale=2.4).save(folder / f"{number}.webp", quality=89, method=3)


def save_figures(document, folder):
    """Save the image inside each illustrated page as <page>.png. Page 1 is the cover."""
    for number, page in enumerate(document, 1):
        images = page.get_images()
        if images:
            data = document.extract_image(images[-1][0])["image"]
            Image.open(io.BytesIO(data)).convert("RGB").save(folder / f"{number}.png")


def save_excerpts(document, items, folder):
    """Save the parts of pages shown at visual stops as <page>-<top>.webp."""
    for item in items:
        for page, top, bottom in item.get("crops", []):
            area = pymupdf.Rect(EXCERPT_LEFT, top, EXCERPT_RIGHT, bottom)
            image = _render(document[page - 1], scale=2.5, clip=area)
            image.save(folder / f"{page}-{top}.webp", quality=94)


def _render(page, scale, clip=None):
    pixels = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), clip=clip)
    return Image.frombytes("RGB", (pixels.width, pixels.height), pixels.samples)
