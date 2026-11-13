"""python -m taiyue_gateway run | export-presets <目录> | selftest"""
import asyncio
import logging
import sys
from pathlib import Path


def main(argv=None):
    argv = argv or sys.argv[1:]
    cmd = argv[0] if argv else 'run'
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(name)s %(message)s')
    if cmd == 'run':
        from .app import Gateway, Config
        asyncio.run(Gateway(Config.from_env()).run())
    elif cmd == 'export-presets':
        from .build import preset_body
        out = Path(argv[1] if len(argv) > 1 else 'presets'); out.mkdir(parents=True, exist_ok=True)
        for style, name in [('round', '圆柱把手'), ('square', '方柱把手'), ('mushroom', '蘑菇把手')]:
            preset_body(style).export(out / f'{style}.stl')
            print(out / f'{style}.stl', name)
    elif cmd == 'selftest':
        from .build import preset_body, validate_model
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / 'round.stl'; preset_body('round').export(p)
            stl, info = validate_model(p)
            print('ok', info)
    else:
        print(__doc__); sys.exit(2)


if __name__ == '__main__':
    main()
