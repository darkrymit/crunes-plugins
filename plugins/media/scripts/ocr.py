"""Extract text from ordered slide images in a directory as JSON on stdout.

Usage: uv run --with rapidocr-onnxruntime --with pillow python -X utf8 -I scripts/ocr.py <frames-dir>
"""
import json
import os
import sys

try:
    from rapidocr_onnxruntime import RapidOCR
except ImportError as err:
    sys.stderr.write(f"Missing dependency: {err}. Run via uv with rapidocr-onnxruntime and pillow installed.\n")
    sys.exit(2)

IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".bmp")


def main():
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: ocr.py <frames-dir>\n")
        sys.exit(1)

    frames_dir = sys.argv[1]
    files = sorted(
        f for f in os.listdir(frames_dir)
        if f.lower().endswith(IMAGE_EXTS)
    )

    engine = RapidOCR()
    slides = []
    for name in files:
        path = os.path.join(frames_dir, name)
        result, _ = engine(path)
        lines = [item[1].strip() for item in (result or []) if len(item) >= 2 and item[1].strip()]
        slides.append({"file": name, "text": "\n".join(lines)})

    json.dump({"slides": slides}, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
