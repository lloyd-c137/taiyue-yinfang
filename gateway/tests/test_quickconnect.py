import numpy as np
import pytest
from taiyue_gateway.engine.quickconnect import receiver,adapter,handle,pin_axis,mesh,male_rail
from taiyue_gateway.engine.core import stamp_mesh
from taiyue_gateway.engine.templates import TEMPLATES,make_template


@pytest.mark.parametrize('c',[.2,.3,.4])
def test_slide_clearance_and_positive_stop(c):
    r=receiver(c); a=adapter()
    for y in np.linspace(-36,0,25):
        assert (r ^ a.translate((0,float(y),0))).volume()<1e-6
    # Deliberately advancing beyond the end stop must cause collision.
    assert (r ^ a.translate((0,.3,0))).volume()>.1
    assert mesh(r).is_watertight
    # The shoulder can seat after .15 mm compression travel, with no penetration.
    assert (r ^ a.translate((0,0,.15))).volume()<1e-6


def test_pin_passes_correct_assembly_and_blocks_sliding():
    pin=pin_axis(3.0,24)
    assert (receiver() ^ pin).volume()<1e-6
    assert (adapter() ^ pin).volume()<1e-6
    assert (adapter().translate((0,-1,0)) ^ pin).volume()>.5
    # Reversing the handle cannot align the off-centre locking bore.
    assert (adapter().rotate((0,0,180)) ^ pin).volume()>.5


@pytest.mark.parametrize('style',['round','square','mushroom'])
def test_handles_share_the_same_interface(style):
    h=handle(style)
    assert mesh(h).body_count==1
    assert (h ^ receiver()).volume()<1e-6
    # All above-mounting-plane geometry must be identical to the standard adapter.
    import manifold3d as m
    above=m.Manifold.cube((60,60,10)).translate((-30,-30,-2.9))
    actual=h ^ above; expected=adapter() ^ above
    assert (actual-expected).volume()<1e-6
    assert (expected-actual).volume()<1e-6


@pytest.mark.parametrize('t',TEMPLATES,ids=lambda t:t['id'])
def test_current_templates_have_one_connected_stamp(t, cjk_font):
    d=make_template(t['id'],cjk_font)
    model=stamp_mesh(d)
    assert model.is_watertight and model.body_count==1
    assert np.isclose(model.bounds[0,2],0)
    assert model.extents[2]>15
