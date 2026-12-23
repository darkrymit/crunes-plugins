# Crunes Plugin: media

Download, transcribe, OCR, pack/unpack (`.mcf` zip archives), and prepare video and photo gallery media (`yt-dlp` + `gallery-dl`).

## Usage

```bash
crunes -p run media list https://www.youtube.com/@handle
crunes -p run media download https://example.com/video --out ./media-out --dry-run
crunes -p run media prep ./video.mp4 --out ./media-out
crunes -p run media prep https://vt.tiktok.com/ZSsbEWJx1/ --out ./gallery-out
crunes -p run media pack ./media-out -o ./media.mcf
crunes -p run media unpack ./media.mcf -o ./restored
crunes -p run media frames ./video.mp4 --out ./frames --from 10 --to 20
```

## Permissions

- **`fs.read`:** everywhere (source videos)
- **`fs.write` / `fs.glob`:** the current folder and your home folder (`--out` has to be in one of them)
- **`shell.run`:** `yt-dlp` and `gallery-dl`, directly or through `uvx` / `uv run`; `ffmpeg`; the plugin's own `transcribe.py` and `ocr.py`, through `uv` or `python`; `which` / `where.exe` for those programs
