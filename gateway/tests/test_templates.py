import pytest
import trimesh
from taiyue_gateway.engine.templates import TEMPLATES, make_template, arrange
from taiyue_gateway.engine.core import masks, validate, impression, stamp_mesh


@pytest.mark.parametrize('template_id', ['square', 'tall', 'round'])
def test_template_exports(cjk_font, template_id):
    d = make_template(template_id, cjk_font)
    assert not masks(d)[3]
    assert max(impression(d, 1600).size) == 1600
    mesh = stamp_mesh(d)
    assert mesh.is_watertight and mesh.body_count == 1


def test_text_changes_do_not_require_exact_template_count(cjk_font):
    for t in TEMPLATES:
        for text in ['福', '太悦', '太悦书', '太悦书艺']:
            d = make_template(t['id'], cjk_font)
            d['layers'] = arrange(text, cjk_font, t['id'])
            validate(d)
            assert len(d['layers']) == len(text)
