"""Stamp layout in normalized coordinates; PNG impressions and mirrored relief STL.

来源：「印章工坊 · 篆书快接版」core.py。太悦印坊改动（docs/10 §4）：
- 新增白文 engraving='yin'（印面区域减去文字）
- 新增 missing_glyphs()：读取字体 cmap 检查缺字
- 包内相对导入；字体由网关按 font_id 解析为本地路径后传入
"""
from pathlib import Path
import os
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageChops, ImageOps


def fonts():
    if sys.platform != 'win32':
        return scan_font_directories(font_directories())
    import winreg
    result = {}
    for hive, directory in [(winreg.HKEY_LOCAL_MACHINE, Path(os.environ['WINDIR']) / 'Fonts'),
                            (winreg.HKEY_CURRENT_USER, Path(os.environ['LOCALAPPDATA']) / 'Microsoft/Windows/Fonts')]:
        try:
            with winreg.OpenKey(hive, r'SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts') as key:
                for i in range(winreg.QueryInfoKey(key)[1]):
                    name, filename, _ = winreg.EnumValue(key, i)
                    if not isinstance(filename, str):
                        continue
                    path = Path(filename)
                    if not path.is_absolute():
                        path = directory / path
                    if path.is_file() and path.suffix.lower() in ('.ttf', '.ttc', '.otf'):
                        result[name.replace(' (TrueType)', '')] = str(path)
        except OSError:
            pass
    return dict(sorted(result.items(), key=lambda item: item[0].lower()))


def font_directories():
    if sys.platform == 'darwin':
        return [Path('/System/Library/Fonts'), Path('/Library/Fonts'),
                Path.home() / 'Library/Fonts']
    return [Path('/usr/share/fonts'), Path('/usr/local/share/fonts'),
            Path.home() / '.local/share/fonts', Path.home() / '.fonts']


def scan_font_directories(directories):
    """Read usable font files; later directories let user fonts take precedence."""
    result = {}
    for directory in directories:
        if not directory.is_dir():
            continue
        for path in sorted(directory.rglob('*')):
            if path.suffix.lower() not in ('.ttf', '.otf', '.ttc') or not path.is_file():
                continue
            try:
                family, style = ImageFont.truetype(str(path), 20).getname()
                name = family if style in ('Regular', 'Normal') else f'{family} {style}'
                result[name] = str(path)
            except (OSError, ValueError):
                continue
    return dict(sorted(result.items(), key=lambda item: item[0].lower()))


def new_design(font):
    return {'version': 1, 'shape': '圆角方形', 'width': 40., 'height': 40.,
            'base': 5., 'relief': 1.5, 'border': 1., 'layers': [
                {'text': c, 'x': x, 'y': y, 'size': .34, 'angle': 0, 'font': font}
                for c, x, y in [('书', .70, .30), ('法', .70, .70), ('工', .30, .30), ('坊', .30, .70)]]}


def validate(d):
    if d.get('connector','none') not in ('none','qd18-v1'):
        raise ValueError('未知的把手接口版本')
    if d.get('connector')=='qd18-v1':
        if min(float(d['width']),float(d['height']))<22 or max(float(d['width']),float(d['height']))<26:
            raise ValueError('QD18 快接印章短边至少 22 mm，长边至少 26 mm')
        clearance=float(d.get('fit_clearance',.3))
        if not np.isfinite(clearance) or not .15<=clearance<=.6:
            raise ValueError('快接轮廓偏置应为 0.15–0.60 mm')
    if d.get('engraving', 'yang') not in ('yang', 'yin'):
        raise ValueError('朱文/白文参数不对')
    if d.get('version') != 1 or d.get('shape') not in ('方形', '圆角方形', '圆形', '椭圆形', '长方形'):
        raise ValueError('不支持的设计格式或印章外形')
    for key, lo, hi in [('width', 15, 100), ('height', 15, 100), ('base', 2, 20),
                        ('relief', .5, 4), ('border', 0, 4)]:
        value = float(d[key])
        if not np.isfinite(value) or not lo <= value <= hi:
            raise ValueError(f'{key} 的数值超出允许范围')
    if d['shape'] in ('方形', '圆角方形', '圆形') and abs(d['width'] - d['height']) > .01:
        raise ValueError('此款印章宽高必须相同')
    if not isinstance(d['layers'], list) or len(d['layers']) > 40:
        raise ValueError('最多支持 40 个文字图层')
    for a in d['layers']:
        if not isinstance(a['text'], str) or not 1 <= len(a['text']) <= 20:
            raise ValueError('每个图层需包含 1–20 个字')
        for key in ('x', 'y', 'size', 'angle'):
            if not np.isfinite(float(a[key])):
                raise ValueError('文字位置或大小无效')
        if not 0 <= a['x'] <= 1 or not 0 <= a['y'] <= 1 or not .05 <= a['size'] <= .9 or abs(a['angle']) > 180:
            raise ValueError('文字位置、大小或角度超出范围')
        if not Path(a['font']).is_file():
            raise ValueError(f"找不到字体文件：{a['font']}，请重新选择字体")


def masks(d, pixels=640):
    validate(d)
    w = round(pixels * d['width'] / max(d['width'], d['height']))
    h = round(pixels * d['height'] / max(d['width'], d['height']))
    outer = Image.new('L', (w, h))
    draw = ImageDraw.Draw(outer)
    bounds = (1, 1, w-2, h-2)
    if d['shape'] in ('圆形', '椭圆形'):
        draw.ellipse(bounds, fill=255)
    elif d['shape'] == '圆角方形':
        draw.rounded_rectangle(bounds, radius=w*.10, fill=255)
    else:
        draw.rectangle(bounds, fill=255)
    ink = Image.new('L', (w, h))
    boxes = []
    for a in d['layers']:
        font = ImageFont.truetype(a['font'], max(8, round(a['size'] * min(w, h))))
        bb = font.getbbox(a['text'])
        glyph = Image.new('L', (max(1, bb[2]-bb[0])+6, max(1, bb[3]-bb[1])+6))
        ImageDraw.Draw(glyph).text((3-bb[0], 3-bb[1]), a['text'], font=font, fill=255)
        if d.get('square_glyphs'):
            bounds=glyph.getbbox()
            if bounds:
                side=max(8,round(a['size']*min(w,h)))
                glyph=glyph.crop(bounds).resize((side,side),Image.Resampling.LANCZOS)
        glyph = glyph.rotate(a['angle'], expand=True, resample=Image.Resampling.BICUBIC)
        x, y = round(a['x']*w-glyph.width/2), round(a['y']*h-glyph.height/2)
        layer = Image.new('L', (w, h))
        layer.paste(glyph, (x, y))
        ink = ImageChops.lighter(ink, layer)
        boxes.append((x, y, x+glyph.width, y+glyph.height))
    clipped = ImageChops.subtract(ink, outer).getbbox() is not None
    # Also detect text extending past the rectangular raster boundary.
    clipped |= any(x < 0 or y < 0 or r > w or b > h for x, y, r, b in boxes)
    if d.get('engraving') == 'yin':
        # 白文：整块印面凸起、文字凹下，盖出来是红底白字
        return outer, ImageChops.subtract(outer, ink), boxes, clipped
    border = round(d['border'] * pixels / max(d['width'], d['height']))
    if border > 0:
        inner = Image.new('L', (w, h))
        idraw = ImageDraw.Draw(inner)
        rect = (1+border, 1+border, w-2-border, h-2-border)
        if d['shape'] in ('圆形', '椭圆形'):
            idraw.ellipse(rect, fill=255)
        elif d['shape'] == '圆角方形':
            idraw.rounded_rectangle(rect, radius=max(0, w*.1-border), fill=255)
        else:
            idraw.rectangle(rect, fill=255)
        ink = ImageChops.lighter(ink, ImageChops.subtract(outer, inner))
    return outer, ImageChops.darker(ink, outer), boxes, clipped


def impression(d, pixels=900):
    _, ink, _, _ = masks(d, pixels)
    return Image.composite(Image.new('RGB', ink.size, '#a82d30'), Image.new('RGB', ink.size, 'white'), ink)


def stamp_mesh(d):
    from shapely.geometry import box
    from shapely.ops import unary_union
    from shapely import set_precision
    import manifold3d as m3d
    import trimesh
    outer, ink, _, clipped = masks(d, 512)
    if clipped:
        raise ValueError('有文字超出印面，请缩小文字或拖回边框以内后再导出 STL')
    if not d['layers']:
        raise ValueError('请先添加文字')
    # Mirror horizontally so the physical stamp produces the on-screen impression.
    ink = ImageOps.mirror(ink)
    sx, sy = d['width']/ink.width, d['height']/ink.height
    def section(image):
        rects = []
        for y, row in enumerate(np.asarray(image) > 127):
            changes = np.diff(np.r_[False, row, False].astype(np.int8))
            for start, end in zip(np.flatnonzero(changes == 1), np.flatnonzero(changes == -1)):
                rects.append(box(start*sx, (image.height-y-1)*sy, end*sx, (image.height-y)*sy))
        # Raster diagonal contacts otherwise become coincident STL edges when
        # a slicer welds vertices. Round a 0.02 mm neighbourhood before extrusion.
        shape = set_precision(unary_union(rects).buffer(.02,quad_segs=2).buffer(-.02,quad_segs=2).simplify(.008, preserve_topology=True),.001)
        parts = [shape] if shape.geom_type == 'Polygon' else list(shape.geoms)
        contours = []
        for part in parts:
            contours.append(np.array(part.exterior.coords[:-1], dtype=np.float64))
            contours.extend(np.array(r.coords[:-1], dtype=np.float64) for r in part.interiors)
        return m3d.CrossSection(contours, m3d.FillRule.EvenOdd)
    base = section(outer).extrude(d['base'])
    # 0.1 mm overlap ensures disjoint glyphs join the backing plate.
    relief = section(ink).extrude(d['relief']+.1).translate((0, 0, d['base']-.1))
    solid = base + relief
    if d.get('connector')=='qd18-v1':
        from .quickconnect import apply_to_stamp
        solid=apply_to_stamp(solid,d)
    if solid.status() != m3d.Error.NoError or solid.volume() <= 0:
        raise ValueError('模型生成失败，请调整文字或边框')
    data = solid.to_mesh()
    mesh = trimesh.Trimesh(vertices=np.asarray(data.vert_properties)[:, :3], faces=np.asarray(data.tri_verts), process=False)
    if not mesh.is_watertight or not mesh.is_winding_consistent:
        raise ValueError('模型未通过封闭检查')
    return mesh


def missing_glyphs(d):
    """返回每个字体里缺少的字（按出现顺序去重）。"""
    from fontTools.ttLib import TTFont, TTCollection
    missing = []
    cache = {}
    for a in d['layers']:
        path = a['font']
        if path not in cache:
            if path.lower().endswith('.ttc'):
                font = TTCollection(path).fonts[0]
            else:
                font = TTFont(path, lazy=True)
            cache[path] = set(font.getBestCmap() or {})
        for ch in a['text']:
            if ord(ch) not in cache[path] and ch not in missing:
                missing.append(ch)
    return missing
