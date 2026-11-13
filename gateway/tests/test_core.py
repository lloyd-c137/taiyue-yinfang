import copy
import numpy as np
import pytest
from PIL import ImageOps
from taiyue_gateway.engine.core import fonts, new_design, masks, stamp_mesh, validate


@pytest.fixture
def design(cjk_font):
    return new_design(cjk_font)


@pytest.mark.parametrize('shape', ['方形','圆角方形','圆形','椭圆形'])
def test_printable_closed_stamp(design, shape):
    design['shape'] = shape
    if shape == '椭圆形': design['width'] = 50
    mesh = stamp_mesh(design)
    assert mesh.is_watertight and mesh.is_winding_consistent
    assert mesh.body_count == 1
    assert mesh.volume > 0
    assert np.isclose(mesh.bounds[1,2], design['base'] + design['relief'])
    assert mesh.extents[0] <= design['width'] and mesh.extents[1] <= design['height']


def test_stl_rejects_clipped_letters(design):
    design['layers'][0].update(x=0, size=.8)
    assert masks(design)[3]
    with pytest.raises(ValueError, match='超出'): stamp_mesh(design)


def test_mirror_stl_matches_impression(design):
    design['border'] = 0
    design['layers'] = [dict(design['layers'][0], x=.25, y=.5, size=.25)]
    _, ink, _, _ = masks(design,512)
    pixels = np.asarray(ImageOps.mirror(ink)) > 127
    expected = (np.where(pixels)[1].mean()+.5)/ink.width*design['width']
    mesh = stamp_mesh(design)
    top = mesh.section(plane_origin=[0,0,design['base']+.75],plane_normal=[0,0,1])
    # Volume centroid above the backing lies on the mirrored right side.
    assert top is not None
    assert top.vertices[:,0].mean() > design['width']/2
    assert expected > design['width']/2


def test_reject_missing_font_and_invalid_dimension(design):
    bad = copy.deepcopy(design); bad['width'] = float('nan')
    with pytest.raises(ValueError): validate(bad)
    bad = copy.deepcopy(design); bad['layers'][0]['font']='missing.ttf'
    with pytest.raises(ValueError, match='字体'): validate(bad)


def test_yin_engraving_inverts_face(design):
    yang = masks(design, 256)[1]
    d = copy.deepcopy(design); d['engraving'] = 'yin'
    yin = masks(d, 256)[1]
    a, b = np.asarray(yang) > 127, np.asarray(yin) > 127
    assert b.sum() > a.sum()          # 白文：大部分印面凸起
    mesh = stamp_mesh(d)
    assert mesh.is_watertight and mesh.body_count == 1


def test_missing_glyph_detection(design):
    from taiyue_gateway.engine.core import missing_glyphs
    assert missing_glyphs(design) == []
    d = copy.deepcopy(design); d['layers'][0]['text'] = '\U0001F600'
    assert missing_glyphs(d) == ['\U0001F600']
