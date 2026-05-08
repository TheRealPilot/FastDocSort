"""Normalize any uploaded document to a single PNG image suitable for Claude vision."""
from __future__ import annotations

import io

import fitz  # PyMuPDF
import pillow_heif
from PIL import Image, ImageOps

pillow_heif.register_heif_opener()

# Claude vision works best with the long edge <= ~1568px.
MAX_DIM = 1568
PDF_RENDER_DPI = 150


def to_png(data: bytes, filename: str) -> bytes:
    name = (filename or "").lower()

    if name.endswith(".pdf") or data[:5] == b"%PDF-":
        with fitz.open(stream=data, filetype="pdf") as doc:
            if doc.page_count == 0:
                raise ValueError("PDF has no pages")
            pix = doc.load_page(0).get_pixmap(dpi=PDF_RENDER_DPI)
            img = Image.open(io.BytesIO(pix.tobytes("png")))
    else:
        img = Image.open(io.BytesIO(data))

    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((MAX_DIM, MAX_DIM))

    out = io.BytesIO()
    img.save(out, format="PNG", optimize=True)
    return out.getvalue()
