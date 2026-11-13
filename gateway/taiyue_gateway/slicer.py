"""Bambu Studio CLI 切片封装（docs/10 §5）。

需要在网关上安装固定版本的 Bambu Studio，并在配置目录放好经实机验证的 P2S 配置：
  <profiles>/machine.json  <profiles>/process.json  <profiles>/filament.json
社区有 P2S CLI 切片崩溃的报告（BambuStudio#9636），因此：固定版本、失败转异常、可换 OrcaSlicer（参数相同）。
"""
from __future__ import annotations
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path


class SliceError(Exception):
    pass


def slice_project(project_3mf: bytes, cfg, filaments: int = 1) -> tuple[bytes, dict]:
    prof = Path(cfg.slicer_profiles)
    machine, process, filament = prof / 'machine.json', prof / 'process.json', prof / 'filament.json'
    for f in (machine, process, filament):
        if not f.is_file():
            raise SliceError(f'缺少切片配置：{f}')
    with tempfile.TemporaryDirectory() as td:
        src, out = Path(td) / 'in.3mf', Path(td) / 'out.gcode.3mf'
        src.write_bytes(project_3mf)
        cmd = [cfg.slicer, '--slice', '0', '--arrange', '0', '--allow-newer-file',
               '--load-settings', f'{machine};{process}', '--load-filaments', ';'.join([str(filament)] * filaments),
               '--export-3mf', str(out), str(src)]
        try:
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
        except subprocess.TimeoutExpired:
            raise SliceError('切片超过 10 分钟')
        if r.returncode != 0 or not out.is_file():
            raise SliceError(f'切片失败（{r.returncode}）：{(r.stderr or r.stdout)[-400:]}')
        data = out.read_bytes()
    return data, parse_slice_info(data)


def parse_slice_info(gcode_3mf: bytes) -> dict:
    info: dict = {}
    with zipfile.ZipFile(__import__('io').BytesIO(gcode_3mf)) as z:
        names = z.namelist()
        if 'Metadata/plate_1.gcode' not in names:
            raise SliceError('切片结果里没有 plate_1.gcode')
        if 'Metadata/slice_info.config' in names:
            txt = z.read('Metadata/slice_info.config').decode('utf-8', 'ignore')
            m = re.search(r'key="prediction" value="(\d+)"', txt)
            if m:
                info['seconds'] = int(m.group(1))
            m = re.search(r'key="weight" value="([\d.]+)"', txt)
            if m:
                info['grams'] = float(m.group(1))
    return info
