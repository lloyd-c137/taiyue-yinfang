# Processing pipeline test

## Local synthetic integration

**Status: PASS (synthetic geometry only).** In a disposable `/tmp/modelhub-venv`, installed gateway runtime dependencies (`trimesh`, NumPy, Shapely, Manifold3D and SciPy). Generated a closed synthetic 30×30×20 mm box mesh, exported it to a temporary binary STL, then ran the existing `load_body`, `attach_adapter`, and `estimate` functions. The file was deleted with its temporary directory. No downloaded or creator model was involved.

Observed expected geometry: input extents `[30,30,20]` mm and is watertight; the QD18 adapter produced one watertight mesh with extents `[30,30,27.8]` mm; estimator returned `11.7 g, 2868 s`. These are engine estimates, not slicer measurements. Exact output is captured in the experiment result JSON.

```sh
PYTHONPATH=gateway /tmp/modelhub-venv/bin/python - <<'PY'
import tempfile
from pathlib import Path
import trimesh
from taiyue_gateway.engine.handles import load_body, attach_adapter, estimate
m=trimesh.creation.box(extents=(30,30,20)); m.apply_translation((0,0,10))
with tempfile.TemporaryDirectory() as td:
 p=Path(td)/'synthetic-cube.stl'; p.write_bytes(m.export(file_type='stl'))
 body=load_body(str(p)); result=attach_adapter(body)
 print(body.extents, body.is_watertight, result.extents, result.is_watertight, estimate(result))
PY
```

## Covered and untested

Local adapter tests validate metadata deduplication, unknown-rights defaults, authorization evidence requirement, STL length/hash, 3MF ZIP structure and path traversal rejection. No 3MF geometry was opened in the existing geometry engine, no real model was processed, and no slicing engine was run. Multi-body assembly semantics, multi-plate projects, articulated models, self-intersection, non-manifold, unit/transform handling, and production P2S fit remain `NOT_TESTED`. The current adapter does not transform a 3MF project into a source mesh; a later authorized sample is needed to evaluate that path.
