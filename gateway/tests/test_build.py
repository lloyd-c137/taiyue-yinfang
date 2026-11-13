import io, zipfile
from pathlib import Path
import trimesh
from taiyue_gateway.build import build_task, preset_body, validate_model, PrepareError
from taiyue_gateway.engine.templates import arrange


class Cfg:
    slicer = None
    slicer_profiles = None


def design(text='小悦', engraving='yang', shape='方形'):
    return {'version': 1, 'shape': shape, 'width': 32., 'height': 32., 'base': 5., 'relief': 1.5, 'border': 1., 'engraving': engraving,
            'connector': 'qd18-v1', 'fit_clearance': .3, 'square_glyphs': True, 'style': 'sq-zhu',
            'layers': [dict(l, font_id='f1') for l in arrange(text, 'X', 'square')]}


def setup_files(tmp_path, cjk_font):
    stl, info = validate_model(_preset(tmp_path))
    files = {'models/h/handle.stl': tmp_path / 'handle.stl', 'fonts/f1.ttc': Path(cjk_font)}
    (tmp_path / 'handle.stl').write_bytes(stl)
    return files, info


def _preset(tmp_path):
    p = tmp_path / 'round.stl'; preset_body('round').export(p); return p


def test_handle_and_base_on_one_plate(tmp_path, cjk_font):
    files, info = setup_files(tmp_path, cjk_font)
    assert info['grams'] > 1
    for l in []: pass
    p = {'taskId': 'T', 'quantity': 2, 'handle': {'stlKey': 'models/h/handle.stl', 'color': 'orange'},
         'base': {'design': design(), 'color': 'red'}, 'fonts': [{'id': 'f1', 'key': 'fonts/f1.ttc'}]}
    b = build_task(p, lambda k: files[k], Cfg())
    assert set(b.files) == {'proof.png', 'base.stl', 'print.3mf'}
    z = zipfile.ZipFile(io.BytesIO(b.files['print.3mf'][0]))
    cfg = z.read('Metadata/model_settings.config').decode()
    assert cfg.count('<object') == 4 and 'value="2"' in cfg
    base = trimesh.load(io.BytesIO(b.files['base.stl'][0]), file_type='stl')
    assert base.is_watertight and base.body_count == 1


def test_handle_only_and_yin(tmp_path, cjk_font):
    files, _ = setup_files(tmp_path, cjk_font)
    p = {'taskId': 'T', 'quantity': 1, 'handle': {'stlKey': 'models/h/handle.stl', 'color': 'orange'}, 'base': None, 'fonts': []}
    assert set(build_task(p, lambda k: files[k], Cfg()).files) == {'print.3mf'}
    p['base'] = {'design': design('福', 'yin'), 'color': 'orange'}; p['fonts'] = [{'id': 'f1', 'key': 'fonts/f1.ttc'}]
    b = build_task(p, lambda k: files[k], Cfg())
    assert 'value="2"' not in zipfile.ZipFile(io.BytesIO(b.files['print.3mf'][0])).read('Metadata/model_settings.config').decode()


def test_missing_glyph_is_reported(tmp_path, cjk_font):
    files, _ = setup_files(tmp_path, cjk_font)
    d = design(); d['layers'][0]['text'] = '\U0001F600'
    p = {'taskId': 'T', 'quantity': 1, 'handle': {'stlKey': 'models/h/handle.stl', 'color': 'red'}, 'base': {'design': d, 'color': 'red'}, 'fonts': [{'id': 'f1', 'key': 'fonts/f1.ttc'}]}
    try:
        build_task(p, lambda k: files[k], Cfg()); assert False
    except PrepareError as e:
        assert e.code == 'MISSING_GLYPH'


def test_plate_full(tmp_path, cjk_font):
    files, _ = setup_files(tmp_path, cjk_font)
    from taiyue_gateway.build import arrange as arr
    big = trimesh.creation.box(extents=[120, 120, 10])
    try:
        arr([(f'b{i}', big, 1) for i in range(5)]); assert False
    except PrepareError as e:
        assert e.code == 'PLATE_FULL'
