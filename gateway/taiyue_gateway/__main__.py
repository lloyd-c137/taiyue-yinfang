"""python -m taiyue_gateway run | export-presets <目录> | selftest"""
import asyncio
import json
import logging
import re
import sys
from datetime import datetime, timezone
from pathlib import Path


_SECRET = re.compile(r'(["\']?(?:password|passwd|access[_ -]?code|authorization|cookie|token|secret)["\']?\s*[:=]\s*["\']?)[^\s,;&"\']+', re.I)
_BEARER = re.compile(r'Bearer\s+[A-Za-z0-9._~+/-]+=*', re.I)


class JsonLogFormatter(logging.Formatter):
    def format(self, record):
        message = _SECRET.sub(r'\1[REDACTED]', record.getMessage())
        message = _BEARER.sub('Bearer [REDACTED]', message)
        result = {
            'timestamp': datetime.fromtimestamp(record.created, timezone.utc).isoformat(),
            'level': record.levelname,
            'service': 'store-gateway',
            'logger': record.name,
            'message': message[:6000],
        }
        if record.exc_info:
            exception = self.formatException(record.exc_info)
            result['exception'] = _BEARER.sub('Bearer [REDACTED]', _SECRET.sub(r'\1[REDACTED]', exception))[:12000]
        return json.dumps(result, ensure_ascii=False, separators=(',', ':'))


def main(argv=None):
    argv = argv or sys.argv[1:]
    cmd = argv[0] if argv else 'run'
    handler = logging.StreamHandler()
    handler.setFormatter(JsonLogFormatter())
    logging.basicConfig(level=logging.INFO, handlers=[handler], force=True)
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
