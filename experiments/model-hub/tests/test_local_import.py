import hashlib
import json
import struct
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from adapters.local_import import ImportErrorDetail, capabilities, inspect_artifact, load_metadata, normalize_record


def tiny_stl() -> bytes:
    # One valid binary triangle. This is a container/parser fixture, not a printable model.
    return b"synthetic fixture".ljust(80, b" ") + struct.pack("<I", 1) + struct.pack("<12fH", 0,0,1, 0,0,0, 1,0,0, 0,1,0, 0)


def tiny_3mf() -> bytes:
    import io
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("3D/3dmodel.model", "<model/> ")
    return buf.getvalue()


class LocalImportTests(unittest.TestCase):
    def test_normalizes_csv_record_and_never_infers_rights(self):
        item = normalize_record({"链接": "https://makerworld.com.cn/zh/models/12345", "模型名称": "sample", "作者": "author"})
        self.assertEqual(item["externalId"], "12345")
        self.assertEqual(item["license"]["commercialUse"], "UNKNOWN")
        self.assertIsNone(item["license"]["attributionRequired"])

    def test_deduplicates_local_metadata(self):
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "items.json"
            path.write_text(json.dumps({"items": [{"id":"x"},{"id":"x"},{"id":"y"}]}))
            self.assertEqual([x["externalId"] for x in load_metadata(path)], ["x", "y"])

    def test_stl_hash_and_rights_gate(self):
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "sample.stl"
            data = tiny_stl()
            path.write_bytes(data)
            with self.assertRaisesRegex(ImportErrorDetail, "authorization_evidence_required"):
                inspect_artifact(path, authorized_by="", authorization_reference="")
            info = inspect_artifact(path, authorized_by="creator", authorization_reference="email-approval-42")
            self.assertEqual(info["kind"], "STL_BINARY")
            self.assertEqual(info["sha256"], hashlib.sha256(data).hexdigest())

    def test_3mf_zip_container_and_path_traversal(self):
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "sample.3mf"
            path.write_bytes(tiny_3mf())
            result = inspect_artifact(path, authorized_by="creator", authorization_reference="grant-42")
            self.assertEqual(result["kind"], "3MF_PROJECT")
            import io
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as zf:
                zf.writestr("3D/3dmodel.model", "<model/>")
                zf.writestr("../escape", "x")
            path.write_bytes(buf.getvalue())
            with self.assertRaisesRegex(ImportErrorDetail, "zip_path_traversal"):
                inspect_artifact(path, authorized_by="creator", authorization_reference="grant-42")

    def test_network_is_not_a_declared_capability(self):
        self.assertFalse(capabilities()["remoteFiles"])
        self.assertEqual(capabilities()["networkRequests"], 0)


if __name__ == "__main__":
    unittest.main()
