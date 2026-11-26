"""Safe local-only Model Hub PoC adapter.

No network clients are intentionally included. Metadata and files must already
be present in a user-selected local directory with an evidence reference.
"""
from __future__ import annotations

import csv
import hashlib
import json
import re
import struct
import zipfile
from pathlib import Path, PurePosixPath
from typing import Any
from urllib.parse import urlparse

ADAPTER_VERSION = "local-import/0.1"
MAX_ARTIFACT_BYTES = 100 * 1024 * 1024
MAX_ZIP_ENTRIES = 5000
MAX_UNCOMPRESSED_BYTES = 500 * 1024 * 1024
MAX_COMPRESSION_RATIO = 200
ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")


class ImportErrorDetail(ValueError):
    pass


def _text(value: Any) -> str | None:
    if value is None:
        return None
    value = str(value).strip()
    return value or None


def normalize_record(row: dict[str, Any]) -> dict[str, Any]:
    """Normalize known CSV/JSON names while leaving unknown rights UNKNOWN."""
    external_id = _text(row.get("externalId") or row.get("external_id") or row.get("id"))
    source_url = _text(row.get("sourceUrl") or row.get("source_url") or row.get("链接"))
    if not external_id and source_url:
        parts = [p for p in urlparse(source_url).path.split("/") if p]
        if "models" in parts and parts.index("models") + 1 < len(parts):
            external_id = parts[parts.index("models") + 1]
    if not external_id or not ID_RE.fullmatch(external_id):
        raise ImportErrorDetail("missing_or_invalid_external_id")
    if source_url:
        parsed = urlparse(source_url)
        if parsed.scheme != "https" or not parsed.hostname:
            raise ImportErrorDetail("source_url_must_be_https")
    else:
        parsed = None
    license_value = _text(row.get("license") or row.get("licenseName") or row.get("license_name"))
    return {
        "source": _text(row.get("source")) or (parsed.hostname if parsed else "local-import"),
        "externalId": external_id,
        "sourceUrl": source_url,
        "title": _text(row.get("title") or row.get("模型名称")),
        "author": _text(row.get("author") or row.get("作者")),
        "categories": [x.strip() for x in str(row.get("categories") or row.get("分类") or "").split("|") if x.strip()],
        "rating": _text(row.get("rating") or row.get("平均星级") or row.get("加权评分")),
        "license": {
            "name": license_value,
            "commercialUse": "UNKNOWN",
            "modification": "UNKNOWN",
            "imageDisplay": "UNKNOWN",
            "physicalDistribution": "UNKNOWN",
            "digitalRedistribution": "UNKNOWN",
            "attributionRequired": None,
            "evidence": _text(row.get("licenseEvidence") or row.get("license_evidence")),
        },
        "fetchedAt": _text(row.get("fetchedAt") or row.get("fetched_at")),
        "adapterVersion": ADAPTER_VERSION,
    }


def load_metadata(path: Path) -> list[dict[str, Any]]:
    suffix = path.suffix.lower()
    if suffix == ".csv":
        with path.open(newline="", encoding="utf-8-sig") as f:
            rows = list(csv.DictReader(f))
    elif suffix == ".json":
        rows = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(rows, dict):
            rows = rows.get("items")
    else:
        raise ImportErrorDetail("metadata_format_must_be_csv_or_json")
    if not isinstance(rows, list):
        raise ImportErrorDetail("metadata_must_be_array_or_csv")
    result: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    for row in rows:
        item = normalize_record(row)
        key = (item["source"], item["externalId"])
        if key not in seen:
            seen.add(key)
            result.append(item)
    return result


def inspect_artifact(path: Path, *, authorized_by: str, authorization_reference: str) -> dict[str, Any]:
    """Inspect a locally supplied file without extracting it or changing it."""
    if not _text(authorized_by) or not _text(authorization_reference):
        raise ImportErrorDetail("authorization_evidence_required")
    file_path = path.resolve(strict=True)
    if not file_path.is_file():
        raise ImportErrorDetail("artifact_must_be_regular_file")
    size = file_path.stat().st_size
    if not size or size > MAX_ARTIFACT_BYTES:
        raise ImportErrorDetail("artifact_size_out_of_bounds")
    suffixes = "".join(file_path.suffixes).lower()
    data = file_path.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    if suffixes.endswith(".gcode.3mf"):
        kind = "SLICED_GCODE_3MF"
        _inspect_3mf(data)
    elif file_path.suffix.lower() == ".3mf":
        kind = "3MF_PROJECT"
        _inspect_3mf(data)
    elif file_path.suffix.lower() == ".stl":
        kind = _inspect_stl(data)
    elif file_path.suffix.lower() in (".step", ".stp"):
        if not data.lstrip().startswith((b"ISO-10303-21", b"\xef\xbb\xbfISO-10303-21")):
            raise ImportErrorDetail("step_header_invalid")
        kind = "STEP"
    else:
        raise ImportErrorDetail("unsupported_artifact_extension")
    return {
        "fileName": file_path.name,
        "kind": kind,
        "bytes": size,
        "sha256": sha,
        "mimeType": {
            "3MF_PROJECT": "application/vnd.ms-package.3dmanufacturing-3dmodel+xml",
            "SLICED_GCODE_3MF": "application/vnd.ms-package.3dmanufacturing-3dmodel+xml",
            "STL_BINARY": "model/stl",
            "STL_ASCII": "model/stl",
            "STEP": "model/step",
        }[kind],
        "authorization": {"authorizedBy": authorized_by, "reference": authorization_reference},
        "inspection": "container_and_header_only",
    }


def _inspect_stl(data: bytes) -> str:
    if len(data) >= 84:
        count = struct.unpack("<I", data[80:84])[0]
        if count > 0 and 84 + count * 50 == len(data):
            return "STL_BINARY"
    prefix = data[:512].lstrip().lower()
    if prefix.startswith(b"solid") and b"facet" in prefix:
        return "STL_ASCII"
    raise ImportErrorDetail("stl_header_or_length_invalid")


def _inspect_3mf(data: bytes) -> None:
    import io

    if not data.startswith(b"PK\x03\x04"):
        raise ImportErrorDetail("3mf_is_not_zip_container")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            infos = zf.infolist()
            if len(infos) > MAX_ZIP_ENTRIES:
                raise ImportErrorDetail("zip_entry_limit_exceeded")
            total = 0
            names: set[str] = set()
            for info in infos:
                name = info.filename.replace("\\", "/")
                p = PurePosixPath(name)
                if p.is_absolute() or ".." in p.parts or "\x00" in name:
                    raise ImportErrorDetail("zip_path_traversal")
                if info.flag_bits & 1:
                    raise ImportErrorDetail("encrypted_zip_not_supported")
                if info.file_size < 0 or info.compress_size < 0:
                    raise ImportErrorDetail("invalid_zip_sizes")
                total += info.file_size
                if total > MAX_UNCOMPRESSED_BYTES:
                    raise ImportErrorDetail("zip_expansion_limit_exceeded")
                ratio = info.file_size / max(info.compress_size, 1)
                if ratio > MAX_COMPRESSION_RATIO:
                    raise ImportErrorDetail("zip_compression_ratio_exceeded")
                names.add(name)
            if "3D/3dmodel.model" not in names:
                raise ImportErrorDetail("3mf_model_part_missing")
            bad = zf.testzip()
            if bad:
                raise ImportErrorDetail("zip_crc_failure")
    except zipfile.BadZipFile as e:
        raise ImportErrorDetail("3mf_zip_invalid") from e


def capabilities() -> dict[str, Any]:
    return {"source": "local", "search": False, "remoteMetadata": False, "remoteFiles": False,
            "localMetadata": ["CSV", "JSON"], "localArtifacts": ["STL", "3MF", "STEP"],
            "requiresAuthorizationEvidence": True, "networkRequests": 0}
