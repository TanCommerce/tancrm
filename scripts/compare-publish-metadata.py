"""Verify a candidate differs from a reviewed candidate only in npm publishing metadata."""
import hashlib
import json
from pathlib import Path
import sys
import tarfile


def read_candidate(directory):
    manifest = json.loads((directory / "manifest.json").read_text())
    packages = {}
    for entry in manifest["packages"]:
        archive = directory / entry["file"]
        if hashlib.sha256(archive.read_bytes()).hexdigest() != entry["sha256"]:
            raise ValueError("Archive digest mismatch")
        with tarfile.open(archive) as tar:
            files = {}
            for member in tar.getmembers():
                if member.isfile():
                    if member.name in files:
                        raise ValueError("Duplicate archive member")
                    files[member.name] = tar.extractfile(member).read()
        packages[entry["name"]] = files
    return manifest, packages


def compare(previous, current):
    old_manifest, old = read_candidate(previous)
    new_manifest, new = read_candidate(current)
    if old_manifest["cmsRevision"] != new_manifest["cmsRevision"] or old.keys() != new.keys():
        raise ValueError("Candidate scope differs")
    for name in old:
        before, after = old[name], new[name]
        if before.keys() != after.keys():
            raise ValueError("Archive file lists differ for " + name)
        for path in before:
            if path != "package/package.json":
                if before[path] != after[path]:
                    raise ValueError("Archive content differs for " + name + " " + path)
                continue
            old_pkg, new_pkg = json.loads(before[path]), json.loads(after[path])
            directory = "packages/core" if name == "tancrm" else "packages/react"
            if "repository" in old_pkg or "publishConfig" in old_pkg:
                raise ValueError("Unexpected previous publishing metadata")
            if new_pkg.pop("repository", None) != {
                "type": "git",
                "url": "git+https://github.com/TanCommerce/tancrm.git",
                "directory": directory,
            } or new_pkg.pop("publishConfig", None) != {
                "access": "public",
                "registry": "https://registry.npmjs.org/",
            } or old_pkg != new_pkg:
                raise ValueError("Unexpected package metadata difference for " + name)
        print(name + ": identical files except approved publishing metadata")
    print("Reviewed source", old_manifest["sourceRevision"])
    print("Current source", new_manifest["sourceRevision"])


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Use <reviewed-candidate> <new-candidate>")
    compare(Path(sys.argv[1]), Path(sys.argv[2]))
