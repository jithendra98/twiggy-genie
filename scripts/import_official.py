"""Validate and install the official challenge JSON locally without extracting other entries."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
import argparse
import json

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("archive", type=Path)
args = parser.parse_args()
digests = json.loads((root / "reports/provisional-audit.json").read_text())["hashes"]
target = root / "data/provisional"
validated = {}
with ZipFile(args.archive) as archive:
    for name, expected in digests.items():
        entry = archive.getinfo(f"twiggy_genie_v1/{name}.json")
        if entry.file_size > 2_000_000:
            raise SystemExit(f"Unexpected size for {name}")
        data = archive.read(entry)
        dest = target / f"{name}.json"
        if sha256(data).hexdigest() != expected:
            raise SystemExit(f"Digest mismatch for {name}. Check the archive version.")
        if dest.exists() and dest.read_bytes() != data:
            raise SystemExit(f"Refusing to overwrite different data in {dest}")
        validated[dest] = data
target.mkdir(parents=True, exist_ok=True)
for dest, data in validated.items():
    if not dest.exists():
        dest.write_bytes(data)
    print(f"Verified {dest.name} ({len(json.loads(data))} rows)")
