# -*- coding: utf-8 -*-
"""老虎证券独立 stdio JSON-RPC 侧车：只读方法白名单。"""
import json
import sys

import tiger_client

ALLOWED = {'ping', 'health', 'snapshot', 'positions'}


def dispatch(method, params):
    if method not in ALLOWED:
        return {'ok': False, 'error': {'code': 'METHOD_NOT_ALLOWED', 'message': '只允许只读方法：' + ', '.join(sorted(ALLOWED))}}
    if method == 'ping':
        return {'ok': True, 'pong': True}
    if method == 'health':
        return {'ok': True, 'available': len(tiger_client.configured()) == 0 and tiger_client.SDK_AVAILABLE,
                'missing': tiger_client.configured(), 'sdkError': tiger_client.IMPORT_ERROR}
    if method == 'snapshot':
        return tiger_client.snapshot(params.get('codes', []))
    if method == 'positions':
        return tiger_client.positions()
    return {'ok': False, 'error': {'code': 'UNKNOWN_METHOD', 'message': method}}


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            resp = dispatch(req.get('method', ''), req.get('params') or {})
        except Exception as exc:
            resp = {'ok': False, 'error': {'code': 'BAD_REQUEST', 'message': str(exc)}}
        sys.stdout.write(json.dumps({'id': req.get('id') if isinstance(req, dict) else None, **resp}, ensure_ascii=False) + '\n')
        sys.stdout.flush()


if __name__ == '__main__':
    main()
