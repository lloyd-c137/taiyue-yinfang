"""玩具把手加装 QD18-v1 公轨卡扣（docs/13 §4）。

输入：管理员上传的玩具造型（Z 轴向上、底部为平面）。
输出：装配坐标系下的把手（公轨朝 +Z，造型主体位于 Z <= -3 一侧），可与所有底座互换。
"""
import numpy as np
import trimesh
import manifold3d as m3d
from shapely.geometry import box

from .quickconnect import adapter, mesh as to_trimesh, handle as preset_handle

ADAPTER_VERSION = 'qd18-v1'
PLATE = (18.0, 20.0)       # 安装面尺寸 X×Y（mm）
OVERLAP = 0.20             # 造型向安装面内重叠
MAX_HEIGHT, MAX_WIDTH = 80.0, 60.0


class HandleError(ValueError):
    pass


def _to_manifold(tm: trimesh.Trimesh) -> m3d.Manifold:
    mesh = m3d.Mesh(vert_properties=np.asarray(tm.vertices, dtype=np.float32), tri_verts=np.asarray(tm.faces, dtype=np.uint32))
    man = m3d.Manifold(mesh)
    if man.status() != m3d.Error.NoError:
        raise HandleError('模型不封闭（有破洞或重叠面），请在建模软件里修复后再上传')
    return man


def load_body(path: str) -> trimesh.Trimesh:
    loaded = trimesh.load(path, force='mesh')
    if not isinstance(loaded, trimesh.Trimesh) or len(loaded.faces) == 0:
        raise HandleError('读不出模型，请上传 STL 或 3MF 文件')
    loaded.merge_vertices()
    if not loaded.is_watertight:
        trimesh.repair.fill_holes(loaded)
    if not loaded.is_watertight:
        raise HandleError('模型不封闭（有破洞），请修复后再上传')
    return loaded


def attach_adapter(body: trimesh.Trimesh) -> trimesh.Trimesh:
    b = body.copy()
    ext = b.extents
    if ext[2] > MAX_HEIGHT or max(ext[0], ext[1]) > MAX_WIDTH:
        raise HandleError(f'造型太大：最高 {MAX_HEIGHT:.0f} 毫米、最宽 {MAX_WIDTH:.0f} 毫米')
    zmin = b.bounds[0, 2]
    sec = b.section(plane_origin=[0, 0, zmin + 0.3], plane_normal=[0, 0, 1])
    polys = _world_polys(sec) if sec is not None else []
    if not polys:
        raise HandleError('造型底部不是平的，请把底部做成平面')
    from shapely import affinity
    foot = polys[0]
    minx, miny, maxx, maxy = foot.bounds
    cx, cy = (minx + maxx) / 2, (miny + maxy) / 2
    plate = box(-PLATE[0] / 2, -PLATE[1] / 2, PLATE[0] / 2, PLATE[1] / 2)
    if not affinity.translate(foot, -cx, -cy).buffer(0.6).contains(plate):
        raise HandleError('造型底部太小，放不下 1.8 × 2 厘米的卡扣（底部宽度至少 2 厘米）')
    shifted = trimesh.transformations.translation_matrix([-cx, -cy, 0])
    b.apply_transform(shifted)
    # 装配坐标：造型倒置（头朝 -Z），原底面贴在 Z = -3 + OVERLAP
    b.apply_transform(trimesh.transformations.rotation_matrix(np.pi, [1, 0, 0]))
    b.apply_translation([0, 0, (-3 + OVERLAP) - b.bounds[1, 2]])
    solid = _to_manifold(b) + adapter()
    try:
        result = to_trimesh(solid)
    except ValueError as e:
        raise HandleError('加装卡扣后不是一个整体，请检查造型底部') from e
    if result.bounds[1, 2] > 5.01 or (result.bounds[0, 2] > -3):
        raise HandleError('卡扣位置不对')
    return result


def _world_polys(sec):
    """把 3D 截面的闭合环直接投影到 XY（不经过 to_2D 的局部坐标）。"""
    from shapely.geometry import Polygon
    out = []
    for ent in sec.entities:
        if not getattr(ent, 'closed', False):
            continue
        pts = sec.vertices[ent.points][:, :2]
        if len(pts) >= 3:
            poly = Polygon(pts).buffer(0)
            if poly.area > 1:
                out.append(poly)
    # 外轮廓减去内孔：按面积排序做异或
    out.sort(key=lambda p: -p.area)
    shape = None
    for p in out:
        shape = p if shape is None else (shape.difference(p) if shape.contains(p) else shape.union(p))
    return [shape] if shape is not None else []


def print_orientation(handle_asm: trimesh.Trimesh) -> trimesh.Trimesh:
    """打印摆放：公轨（宽头）贴平台，造型正立朝上。"""
    m = handle_asm.copy()
    m.apply_transform(trimesh.transformations.rotation_matrix(np.pi, [1, 0, 0]))
    m.apply_translation([0, 0, -m.bounds[0, 2]])
    return m


def preset(style: str) -> trimesh.Trimesh:
    """经典把手（圆柱/方柱/蘑菇），装配坐标。"""
    return to_trimesh(preset_handle(style))


def estimate(m: trimesh.Trimesh, infill=0.25, walls_mm=1.2):
    """无切片器时的克重/时长估算：外壳 + 稀疏填充，PLA 1.24 g/cm³。"""
    shell = min(m.volume, m.area * walls_mm)
    inner = max(0.0, m.volume - shell)
    grams = (shell + inner * infill) / 1000 * 1.24
    seconds = int(grams * 220 + 300)
    return round(grams, 1), seconds
