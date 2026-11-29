# -*- coding: utf-8 -*-
"""老虎证券只读数据侧车客户端骨架。

未配置凭证时所有方法返回结构化错误码 CREDENTIAL_MISSING，绝不返回模拟行情。
本侧车只提供行情与持仓只读方法，任何交易方法都不在白名单内。
"""
import os

SDK_AVAILABLE = False
IMPORT_ERROR = ''

try:
    from tigeropen import TigerOpenClient  # noqa: F401
    SDK_AVAILABLE = True
except Exception as exc:  # pragma: no cover - 取决于用户环境
    IMPORT_ERROR = str(exc)


def configured():
    required = ['TIGER_CLIENT_ID', 'TIGER_PRIVATE_KEY', 'TIGER_ACCOUNT']
    missing = [k for k in required if not os.environ.get(k)]
    return missing


def snapshot(codes):
    missing = configured()
    if missing or not SDK_AVAILABLE:
        return {'ok': False, 'error': {'code': 'CREDENTIAL_MISSING', 'message': '缺少 ' + ', '.join(missing or ['tigeropen']) }}
    return {'ok': False, 'error': {'code': 'NOT_IMPLEMENTED', 'message': '老虎只读行情接入待凭证配置后启用'}}


def positions():
    missing = configured()
    if missing or not SDK_AVAILABLE:
        return {'ok': False, 'error': {'code': 'CREDENTIAL_MISSING', 'message': '缺少 ' + ', '.join(missing or ['tigeropen']) }}
    return {'ok': False, 'error': {'code': 'NOT_IMPLEMENTED', 'message': '老虎只读持仓接入待凭证配置后启用'}}
