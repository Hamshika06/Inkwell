"""Pack the Chrome extension into dist/inkwell-extension.zip, the file to upload to the Chrome Web Store.

Run from the repository root after changing anything in extension/:

    python scripts/pack_extension.py

manifest.json sits at the top of the zip, as the Chrome Web Store expects. The zip is not offered on the
website: users install the extension from the store (EXTENSION_URL in web/guides.js). dist/ is gitignored.
"""
from pathlib import Path
import json
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "extension"
TARGET = ROOT / "dist" / "inkwell-extension.zip"
SKIP = {"README.md"}


def main():
    files = sorted(p for p in SOURCE.rglob("*") if p.is_file() and p.name not in SKIP and "__pycache__" not in p.parts)
    TARGET.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(TARGET, "w", zipfile.ZIP_DEFLATED) as z:
        for path in files:
            # A fixed date keeps the zip identical when nothing in extension/ changed.
            info = zipfile.ZipInfo(path.relative_to(SOURCE).as_posix(), date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, path.read_bytes())
    version = json.loads((SOURCE / "manifest.json").read_text(encoding="utf-8")).get("version", "?")
    print(f"Wrote {TARGET.relative_to(ROOT)} (version {version}): {len(files)} files, {TARGET.stat().st_size / 1024:.0f} KB")
    print("Upload it at the Chrome Web Store Developer Dashboard. Raise \"version\" in extension/manifest.json for each new upload.")


if __name__ == "__main__":
    main()
