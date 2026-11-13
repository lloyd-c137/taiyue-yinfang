import os
from pathlib import Path
import pytest

def find_cjk_font():
    env = os.environ.get('TAIYUE_TEST_FONT')
    if env and Path(env).is_file():
        return env
    for d in ['/usr/share/fonts', '/System/Library/Fonts', '/Library/Fonts', str(Path.home() / '.fonts')]:
        for p in sorted(Path(d).rglob('*')) if Path(d).is_dir() else []:
            n = p.name.lower()
            if p.suffix.lower() in ('.ttf', '.otf', '.ttc') and any(k in n for k in ('notoserifcjk', 'notosanscjk', 'kaiti', 'songti', 'pingfang', 'wqy')):
                return str(p)
    pytest.skip('没有找到中文字体：设置 TAIYUE_TEST_FONT=/path/to/font')

@pytest.fixture(scope='session')
def cjk_font():
    return find_cjk_font()
