"""QD18-v1: project-specific dovetail + removable transverse pin interface (mm).

Assembly reference: male foot top Z=0.05; rail Z=0..5; receiver Z=.2..10.2.
The rail slides along +Y, stopping at Y=9. The off-centre pin is at Y=-3,Z=2.5.
"""
import json
import math
from pathlib import Path
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED
import numpy as np
import manifold3d as m3d
import trimesh
from shapely.geometry import Polygon, box

INTERFACE = 'qd18-v1'
PROFILE = [(-5., 0.), (5., 0.), (7., 5.), (-7., 5.)]
PARAMS = {'id': INTERFACE, 'units': 'mm', 'rail_length': 18., 'neck_width': 10.,
          'head_width': 14., 'rail_height': 5., 'receiver_width': 24.,
          'receiver_length': 26., 'receiver_bottom_z': .2, 'receiver_top_z': 10.2,
          'rear_stop_y': 9., 'pin_axis_y': -3., 'pin_axis_z': 2.5,
          'pin_nominal_diameter': 3., 'pin_bore_diameter': 3.4,
          'mount_plate_width': 18., 'mount_plate_length': 20., 'mount_plane_z': -3.,
          'default_profile_offset': .30}


def _section(poly):
    contours = [np.asarray(poly.exterior.coords[:-1], dtype=np.float64)]
    contours += [np.asarray(r.coords[:-1], dtype=np.float64) for r in poly.interiors]
    return m3d.CrossSection(contours, m3d.FillRule.EvenOdd)


def _box(x,y,z,dx,dy,dz):
    return m3d.Manifold.cube((dx,dy,dz)).translate((x,y,z))


def _channel(clearance, y0=-13.2, y1=9.):
    # Clearance is a 2D NORMAL offset of the entire XZ profile, not a diametral gap.
    section=_section(Polygon(PROFILE).buffer(clearance,join_style=2))
    return section.extrude(y1-y0).rotate((90,0,0)).translate((0,y1,0))


def pin_axis(diameter=3.4, length=28.):
    return m3d.Manifold.cylinder(length,diameter/2,circular_segments=48).rotate((0,90,0)).translate((-length/2,-3,2.5))


def receiver(clearance=.30, bore=3.4):
    if not .15<=clearance<=.60: raise ValueError('快接配合间隙应为 0.15–0.60 mm')
    # Rounded housing; the last 4 mm of Y is a positive end stop.
    outline=box(-10,-11,10,11).buffer(2,quad_segs=6)
    body=_section(outline).extrude(10).translate((0,0,.2))
    opening=_channel(clearance)+_channel(clearance+.40,-13.2,-11.6)
    return body-opening-pin_axis(bore)


def male_rail():
    return _channel(0.,-9,9)-pin_axis()


def adapter():
    # Root overlap .05 joins the foot and rail; .15 gap to receiver bearing face.
    return (_box(-9,-10,-3,18,20,3.05)+male_rail())


def handle(style='round'):
    # Broad-to-narrow palm end goes on the bed. Upper transition grows <=45 degrees.
    transition=_section(box(-5,-6,5,6)).extrude(6,scale_top=(1.8,20/12)).translate((0,0,-9))
    if style=='round':
        stem=m3d.Manifold.cylinder(24,6,circular_segments=64).translate((0,0,-32.95))
        palm=m3d.Manifold.cylinder(5,10,6,circular_segments=64).translate((0,0,-37.9))
    elif style=='square':
        outline=box(-5,-5,5,5).buffer(2,quad_segs=6)
        stem=_section(outline).extrude(24).translate((0,0,-32.95))
        palm=_section(box(-7,-7,7,7).buffer(2,quad_segs=6)).extrude(5).translate((0,0,-37.9))
    elif style=='mushroom':
        stem=m3d.Manifold.cylinder(24,5.5,circular_segments=64).translate((0,0,-32.95))
        palm=m3d.Manifold.cylinder(7,12,5.5,circular_segments=64).translate((0,0,-39.9))
    else: raise ValueError('未知把手款式')
    return adapter()+transition+stem+palm


def test_pin():
    # Loose plastic gauge pin, deliberately NOT a safety/retention component.
    shaft=m3d.Manifold.cylinder(29,1.45,circular_segments=48)
    tip=m3d.Manifold.cylinder(1,1.45,1.0,circular_segments=48).translate((0,0,29))
    head=m3d.Manifold.cylinder(2,3.5,circular_segments=48).translate((0,0,-1.95))
    return shaft+tip+head


def mesh(solid):
    if solid.status()!=m3d.Error.NoError or solid.volume()<=0: raise ValueError('快接接口实体生成失败')
    raw=solid.to_mesh()
    model=trimesh.Trimesh(vertices=np.asarray(raw.vert_properties)[:,:3],faces=np.asarray(raw.tri_verts),process=False)
    if not model.is_watertight or not model.is_winding_consistent: raise ValueError('快接接口未通过封闭检查')
    if model.body_count!=1: raise ValueError('快接接口有分离零件，请检查连接')
    return model


def for_print(solid, rotate=(0,0,0)):
    model=mesh(solid.rotate(rotate))
    model.apply_translation((0,0,-model.bounds[0,2]))
    return model


def apply_to_stamp(solid,d):
    # Place the original flat back on the receiver roof with a .05 overlap.
    stamp=solid.translate((0,0,10.15))
    dock=receiver(float(d.get('fit_clearance',.3))).translate((d['width']/2,d['height']/2,0))
    return (stamp+dock).translate((0,0,-.2))


def specification(clearance=.3):
    return {**PARAMS,'selected_profile_offset':clearance,'status':'prototype-unverified-on-printer',
            'profile_xz':PROFILE,'insertion_direction':'+Y','assembly_reference':'adapter top Z=0.05; receiver bottom Z=0.2',
            'print_transforms':{'receiver':'Z -= 0.2','adapter_blank':'Z += 3.0',
                                'handles':'Z shift by palm-end minimum, no rotation',
                                'plastic_gauge_pin':'rotate Y=90, then place on bed; supports may be needed'},
            'keepout':'Custom geometry must stay below Z=-3 except the standardized adapter; keep X±14,Y±15,Z>=0 clear.',
            'retention':'Use a Ø3 metal headed pin plus an external R clip/cotter, verify real dimensions. Plastic gauge is for fit only.'}


def kit_bytes(clearance=.3):
    stream=BytesIO()
    with ZipFile(stream,'w',ZIP_DEFLATED) as z:
        items={'接口/把手通用连接底座.stl':for_print(adapter()),
               '把手/圆柱把手.stl':for_print(handle('round')),
               '把手/方柱把手.stl':for_print(handle('square')),
               '把手/蘑菇把手.stl':for_print(handle('mushroom')),
               '试配/塑料量规销_仅试配.stl':for_print(test_pin(),(0,90,0))}
        for c in (.2,.3,.4):items[f'试配/母座_轮廓偏置{c:.2f}mm.stl']=for_print(receiver(c))
        items['接口/当前配合母座.stl']=for_print(receiver(clearance))
        for filename,model in items.items():z.writestr(filename,model.export(file_type='stl'))
        z.writestr('接口标准_QD18-v1.json',json.dumps(specification(clearance),ensure_ascii=False,indent=2))
        root=Path(__file__).resolve().parent
        for name in ('QD18-v1接口说明.txt','QD18-v1.scad'):
            z.writestr(name,(root/name).read_bytes())
        z.writestr('接口三维预览.html',preview_html(clearance))
    return stream.getvalue()


def preview_parts(clearance=.3):
    parts=[]
    for name,solid,color,explode in [
        ('stamp',_box(-16,-16,10.15,32,32,5),[209,173,114],[0,0,0]),
        ('receiver',receiver(clearance),[165,173,191],[0,0,0]),
        ('handle',handle('round'),[131,180,231],[0,-31,0]),
        ('pin',pin_axis(3.,28),[107,209,186],[32,0,0]),
    ]:
        model=mesh(solid)
        parts.append({'name':name,'vertices':model.vertices.round(4).tolist(),'faces':model.faces.tolist(),'color':color,'explode':explode})
    return parts


def preview_html(clearance=.3):
    template=(Path(__file__).resolve().parent/'qd_viewer.html').read_text(encoding='utf-8')
    return template.replace('__MESH_DATA__',json.dumps(preview_parts(clearance),separators=(',',':')))
