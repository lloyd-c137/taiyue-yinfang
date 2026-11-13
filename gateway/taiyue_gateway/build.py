"""任务准备：把手 + 印章底座 → 同盘 3MF（→ 切片）+ 校样 PNG（docs/05 §2、docs/13 §4）。"""
from __future__ import annotations
import copy
import io
import json
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import numpy as np
import trimesh

from .engine.core import validate, masks, stamp_mesh, impression, missing_glyphs
from .engine.handles import load_body, attach_adapter, print_orientation, estimate, HandleError, ADAPTER_VERSION
from . import slicer

BED = 250.0     # P2S 可用平台（留边）
GAP = 8.0


class PrepareError(Exception):
    def __init__(self, code: str, detail: str):
        super().__init__(detail)
        self.code, self.detail = code, detail


@dataclass
class Built:
    files: dict[str, tuple[bytes, str]]      # 文件名 → (内容, content-type)
    grams: float
    seconds: int
    sliced: bool


def _drop(m: trimesh.Trimesh) -> trimesh.Trimesh:
    m = m.copy(); m.apply_translation([0, 0, -m.bounds[0, 2]]); return m


def build_base(design: dict, font_paths: dict[str, str]) -> tuple[trimesh.Trimesh, bytes]:
    d = copy.deepcopy(design)
    for layer in d['layers']:
        fid = layer.pop('font_id', None)
        if fid is not None:
            if fid not in font_paths:
                raise PrepareError('MISSING_FONT', f'找不到字体 {fid}')
            layer['font'] = font_paths[fid]
    try:
        validate(d)
    except ValueError as e:
        raise PrepareError('BAD_DESIGN', str(e))
    miss = missing_glyphs(d)
    if miss:
        raise PrepareError('MISSING_GLYPH', f'字体里缺少：{"".join(miss)}')
    if masks(d)[3]:
        raise PrepareError('TEXT_CLIPPED', '有字超出印面')
    try:
        mesh = stamp_mesh(d)
    except ValueError as e:
        raise PrepareError('PREPARE_FAILED', str(e))
    buf = io.BytesIO(); impression(d, 1600).save(buf, format='PNG')
    return _drop(mesh), buf.getvalue()


def arrange(parts: list[tuple[str, trimesh.Trimesh, int]]) -> list[tuple[str, trimesh.Trimesh, int]]:
    """简单行排布；超出平台则报错。parts: (名字, 网格, 料号 1/2)"""
    x = y = 0.0; row_h = 0.0; out = []
    for name, m, ext in parts:
        w, h = m.extents[0], m.extents[1]
        if x + w > BED:
            x = 0.0; y += row_h + GAP; row_h = 0.0
        if y + h > BED:
            raise PrepareError('PLATE_FULL', '一盘放不下这么多套，请减少数量')
        mm = m.copy()
        mm.apply_translation([x - mm.bounds[0, 0] + 3, y - mm.bounds[0, 1] + 3, 0])
        out.append((name, mm, ext)); x += w + GAP; row_h = max(row_h, h)
    # 整体居中
    allb = np.vstack([p[1].bounds for p in out])
    off = [(256 - (allb[:, 0].max() - allb[:, 0].min())) / 2 - allb[:, 0].min(), (256 - (allb[:, 1].max() - allb[:, 1].min())) / 2 - allb[:, 1].min(), 0]
    for _, m, _ in out:
        m.apply_translation(off)
    return out


def write_3mf(parts: list[tuple[str, trimesh.Trimesh, int]]) -> bytes:
    """trimesh 导出 3MF，并写入 Bambu 的 model_settings.config（每个对象的料号）。
    注意：Bambu 项目格式细节须以选定的 Bambu Studio 版本实测为准（docs/10 §5）。"""
    scene = trimesh.Scene()
    for name, m, _ in parts:
        scene.add_geometry(m, node_name=name, geom_name=name)
    raw = scene.export(file_type='3mf')
    src = zipfile.ZipFile(io.BytesIO(raw))
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for info in src.infolist():
            z.writestr(info, src.read(info.filename))
        objs = ''.join(f'  <object id="{i + 1}">\n    <metadata key="name" value="{n}"/>\n    <metadata key="extruder" value="{e}"/>\n  </object>\n' for i, (n, _, e) in enumerate(parts))
        z.writestr('Metadata/model_settings.config', f'<?xml version="1.0" encoding="UTF-8"?>\n<config>\n{objs}</config>\n')
    return out.getvalue()


def build_task(p: dict, fetch: Callable[[str], Path], cfg) -> Built:
    qty = int(p['quantity'])
    try:
        handle = print_orientation(trimesh.load(fetch(p['handle']['stlKey']), force='mesh'))
    except Exception as e:  # noqa: BLE001
        raise PrepareError('PREPARE_FAILED', f'读不出把手模型：{e}')
    files: dict[str, tuple[bytes, str]] = {}
    base_mesh = None
    two_colors = False
    if p.get('base'):
        fonts = {f['id']: str(fetch(f['key'])) for f in p.get('fonts', [])}
        base_mesh, proof = build_base(p['base']['design'], fonts)
        files['proof.png'] = (proof, 'image/png')
        files['base.stl'] = (base_mesh.export(file_type='stl'), 'model/stl')
        two_colors = p['base']['color'] != p['handle']['color']
    parts = []
    for i in range(qty):
        parts.append((f'handle_{i + 1}', handle, 1))
        if base_mesh is not None:
            parts.append((f'base_{i + 1}', base_mesh, 2 if two_colors else 1))
    placed = arrange(parts)
    project = write_3mf(placed)
    grams = sum(estimate(m)[0] for _, m, _ in placed)
    seconds = int(sum(estimate(m)[1] for _, m, _ in placed))
    sliced = False
    if cfg.slicer:
        try:
            gcode3mf, info = slicer.slice_project(project, cfg, filaments=2 if two_colors else 1)
            files['print.gcode.3mf'] = (gcode3mf, 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml')
            grams, seconds, sliced = info.get('grams', grams), info.get('seconds', seconds), True
        except slicer.SliceError as e:
            raise PrepareError('SLICE_FAILED', str(e))
    else:
        files['print.3mf'] = (project, 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml')
    return Built(files=files, grams=round(float(grams), 1), seconds=int(seconds), sliced=sliced)


def validate_model(source: Path) -> tuple[bytes, dict]:
    """管理员上传的玩具造型 → 加装卡扣后的把手 STL（装配坐标）"""
    try:
        h = attach_adapter(load_body(str(source)))
    except HandleError as e:
        raise PrepareError('BAD_MODEL', str(e))
    p = print_orientation(h)
    g, s = estimate(p)
    return h.export(file_type='stl'), {'grams': g, 'seconds': s, 'size': [round(float(x), 1) for x in p.extents], 'adapterVersion': ADAPTER_VERSION}


def preset_body(style: str) -> trimesh.Trimesh:
    """经典把手造型（不含卡扣，底部平面），用于初始化把手库。"""
    base = trimesh.creation.cylinder(radius=13, height=4, sections=96); base.apply_translation([0, 0, 2])
    if style == 'square':
        stem = trimesh.creation.box(extents=[13, 13, 30]); stem.apply_translation([0, 0, 19])
        top = trimesh.creation.box(extents=[20, 20, 6]); top.apply_translation([0, 0, 37])
    elif style == 'mushroom':
        stem = trimesh.creation.cylinder(radius=6, height=28, sections=64); stem.apply_translation([0, 0, 18])
        top = trimesh.creation.icosphere(subdivisions=3, radius=13); top.apply_scale([1, 1, .6]); top.apply_translation([0, 0, 36])
    else:
        stem = trimesh.creation.cylinder(radius=7, height=30, sections=64); stem.apply_translation([0, 0, 19])
        top = trimesh.creation.icosphere(subdivisions=3, radius=9); top.apply_translation([0, 0, 36])
    return trimesh.boolean.union([base, stem, top], engine='manifold')


def json_dumps(o) -> str:
    return json.dumps(o, ensure_ascii=False, separators=(',', ':'))
