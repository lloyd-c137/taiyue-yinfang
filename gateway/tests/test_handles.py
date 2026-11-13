import numpy as np
import pytest
import trimesh
from taiyue_gateway.engine.handles import attach_adapter, print_orientation, HandleError, estimate
from taiyue_gateway.engine.quickconnect import receiver, adapter


def toy_bear():
    body = trimesh.creation.cylinder(radius=14, height=24, sections=64)
    body.apply_translation([0, 0, 12])
    head = trimesh.creation.icosphere(subdivisions=3, radius=11)
    head.apply_translation([0, 0, 32])
    return trimesh.boolean.union([body, head], engine='manifold')


def test_attach_adapter_makes_one_swappable_part():
    h = attach_adapter(toy_bear())
    assert h.is_watertight and h.body_count == 1
    assert np.isclose(h.bounds[1, 2], 5, atol=0.05)          # 公轨顶 Z=5
    assert h.bounds[0, 2] < -30                               # 造型在 Z<=-3 一侧
    # 公轨与任何标准底座的母座都能滑入（与 QD18-v1 公轨相同截面）
    from taiyue_gateway.engine.handles import _to_manifold
    m = _to_manifold(h)
    assert (receiver(.3) ^ m).volume() < 1e-3


def test_print_orientation_rail_on_bed():
    p = print_orientation(attach_adapter(toy_bear()))
    assert np.isclose(p.bounds[0, 2], 0)
    assert p.extents[2] > 35


def test_rejects_tiny_footprint():
    cone = trimesh.creation.cone(radius=6, height=30)
    with pytest.raises(HandleError, match='底部'):
        attach_adapter(cone)


def test_rejects_too_large():
    big = trimesh.creation.box(extents=[70, 70, 30])
    with pytest.raises(HandleError, match='太大'):
        attach_adapter(big)


def test_estimate_reasonable():
    g, s = estimate(attach_adapter(toy_bear()))
    assert 5 < g < 60 and s > 600
