"""Build the Skill attachment from the verified allowlist using Python 3.9+."""
import argparse
import hashlib
import json
import re
from datetime import datetime
from pathlib import Path, PurePosixPath
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZIP_STORED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
NAME = "prepare-product-white-background"
SKILL = ROOT / "skills" / NAME
MANIFEST = "references/package-files.json"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def read_json(file):
    return json.loads(file.read_text(encoding="utf-8-sig"))


def source_file(name):
    item = PurePosixPath(name)
    if (item.is_absolute() or "\\" in name or ":" in name or name != item.as_posix()
            or any(p in {"..", ".", ""} for p in item.parts)):
        raise ValueError(f"Unsafe manifest entry {name!r}")
    file = SKILL / item
    if not file.is_file() or file.resolve() != file.absolute():
        raise ValueError(f"Missing, linked or non-file input {name!r}")
    return file


def publish_file(path, data):
    if path.exists():
        if path.read_bytes() != data:
            raise FileExistsError(f"Refusing to overwrite {path}")
        return
    with path.open("xb") as file:
        file.write(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    output = args.out.resolve()
    if output == SKILL or SKILL in output.parents:
        raise ValueError("Keep the output outside the installable skill")
    manifest = source_file(MANIFEST)
    expected = read_json(manifest)
    if MANIFEST in expected:
        raise ValueError("The manifest must not list itself")
    expected[MANIFEST] = sha256(manifest.read_bytes())
    if len({name.casefold() for name in expected}) != len(expected):
        raise ValueError("Case-insensitive path collision")
    for name in expected:
        source_file(name)
    meta = read_json(source_file("package.json"))
    if meta["name"] != NAME:
        raise ValueError("Unexpected package name")
    version = meta["version"]
    # Keep the calendar date for reproducible ZIP timestamps on same-day revisions.
    match = re.fullmatch(r"(\d{4}\.\d{2}\.\d{2})(?:-r[1-9][0-9]*)?", version)
    if not match:
        raise ValueError(f"Unexpected release version {version!r}")
    date = datetime.strptime(match.group(1), "%Y.%m.%d")
    subprocess.run(["node", "scripts/verify.cjs"], cwd=SKILL, check=True)
    filename = f"{NAME}-v{version}.zip"
    with TemporaryDirectory() as temp:
        staging = Path(temp) / filename
        with ZipFile(staging, "x", compression=ZIP_STORED) as archive:
            for name in sorted(expected):
                data = source_file(name).read_bytes()
                if sha256(data) != expected[name]:
                    raise ValueError(f"Source changed {name}")
                entry = ZipInfo(f"{NAME}/{name}", date.timetuple()[:6])
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, data)
        with ZipFile(staging) as archive:
            if archive.namelist() != [f"{NAME}/{n}" for n in sorted(expected)]:
                raise ValueError("Archive content mismatch")
            for name, digest in expected.items():
                if sha256(archive.read(f"{NAME}/{name}")) != digest:
                    raise ValueError(f"Archive integrity check failed for {name}")
        blob = staging.read_bytes()
        digest = sha256(blob)
        output.mkdir(parents=True, exist_ok=True)
        publish_file(output / filename, blob)
        publish_file(output / (filename + ".sha256"), f"{digest}  {filename}\n".encode())
        print(f"{len(expected)} files / {len(blob)} bytes / SHA-256 {digest}")
        print(output / filename)


if __name__ == "__main__":
    main()
