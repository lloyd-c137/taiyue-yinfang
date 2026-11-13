"""Three ready-to-edit stamp templates."""
from .core import new_design

TEMPLATES = [
    {'id': 'square', 'name': '四字方章', 'description': '传统四字布局 · 右起竖读', 'text': '太悦书艺', 'shape': '方形', 'width': 32., 'height': 32., 'count': 4},
    {'id': 'tall', 'name': '双字长章', 'description': '双字上下排列 · 修长印面', 'text': '太悦', 'shape': '长方形', 'width': 22., 'height': 36., 'count': 2},
    {'id': 'round', 'name': '单字圆章', 'description': '单字居中 · 圆形印面', 'text': '福', 'shape': '圆形', 'width': 32., 'height': 32., 'count': 1},
]


def make_template(template_id, font):
    t = next(t for t in TEMPLATES if t['id'] == template_id)
    d = new_design(font)
    d.update({key: t[key] for key in ('shape', 'width', 'height')})
    d['template'] = t['id']
    d.update(connector='qd18-v1',fit_clearance=.3)
    d['layers'] = arrange(t['text'], font, t['id'])
    d['square_glyphs']=True
    if t['id']=='square':
        for a in d['layers']:a['size']=.40
    return d


def arrange(text, font, template_id):
    # Text longer than the template's usual count is laid out automatically.
    text = ''.join(text.split())[:12]
    if not text:
        return []
    count = len(text)
    if count == 1:
        slots, size = [(.5, .5)], .64
    elif count == 2 and template_id == 'tall':
        slots, size = [(.5,.28), (.5,.72)], .72
    elif count == 2:
        slots, size = [(.5,.28), (.5,.72)], .35
    elif count <= 4:
        slots, size = [(.71,.29),(.71,.71),(.29,.29),(.29,.71)], .33
    else:
        rows = (count+2)//3
        slots = [(x, (r+.5)/rows) for x in (.78,.5,.22) for r in range(rows)]
        size = min(.22, .78/rows)
    return [{'text': char, 'x': x, 'y': y, 'size': size, 'angle': 0, 'font': font}
            for char, (x,y) in zip(text, slots)]
