"""Save the personal equipment targets in the current desktop data directory."""

import json
from pathlib import Path

from desktop.data_location import _atomic_json, configured_data_root


CONFIG_ROUTE = 'api/equipment-planner/config'
CONFIG_NAME = 'equipment-planner.json'
CONFIG_LIMIT = 64 * 1024


def post_equipment_planner_config(handler, site):
    if handler.headers.get('Origin') != site.origin:
        handler.send_error(403)
        return
    if handler.headers.get_content_type() != 'application/json':
        handler.send_error(415)
        return

    try:
        size = int(handler.headers.get('Content-Length', '0'))
        if not 0 < size <= CONFIG_LIMIT:
            raise ValueError('无效的装备规划请求。')
        request = json.loads(handler.rfile.read(size))
        if not isinstance(request, dict):
            raise ValueError('无效的装备规划请求。')
        root = getattr(site, 'sequence_journal_root', None) or configured_data_root()
        path = Path(root) / CONFIG_NAME
        with site.lock:
            if request.get('op') == 'load':
                try:
                    config = json.loads(path.read_text(encoding='utf-8'))
                except FileNotFoundError:
                    config = None
            elif request.get('op') == 'save':
                config = request.get('config')
                if not isinstance(config, dict) or config.get('version') not in (1, 2, 3, 4) or not isinstance(config.get('rows'), list):
                    raise ValueError('无效的装备规划配置。')
                _atomic_json(path, config)
            else:
                raise ValueError('无效的操作。')
        status, result = 200, {'config': config}
    except (ValueError, RecursionError):
        status, result = 400, {'error': '装备方案格式有误。'}
    except OSError:
        status, result = 503, {'error': '本地数据目录无法读写。'}

    body = json.dumps(result, ensure_ascii=False).encode('utf-8')
    handler.send_response(status)
    handler.send_header('Content-Type', 'application/json; charset=utf-8')
    handler.send_header('Cache-Control', 'no-store')
    handler.send_header('Content-Length', str(len(body)))
    handler.end_headers()
    try:
        handler.wfile.write(body)
    except (BrokenPipeError, ConnectionResetError):
        pass
