#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
代表性取数接口实测 v1

与 probe_all_interfaces.py（遍历所有公开函数）不同：
本脚本对每个库调用 1-3 个「真正能返回市场数据」的代表接口，带必要参数，
统计真实返回条数、字段、耗时、错误。这是「能获取多少数据」的直接证据。

纪律：每接口调一次，失败不重试；只统计形状不落原始数据；结果写 JSON。
"""
from __future__ import annotations

import json
import sys
import time
import traceback
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'docs' / '实际取数能力报告.json'

# (项目, 接口名, 调用 lambda，说明)
CASES = []


def add(project, name, fn, note=''):
    CASES.append((project, name, fn, note))


# ── AkShare ──────────────────────────────────────────────────
def _ak(fn_name, **kwargs):
    def run():
        import akshare as ak
        return getattr(ak, fn_name)(**kwargs)
    return run


add('akshare', 'stock_zh_a_hist', _ak('stock_zh_a_hist', symbol='600519', period='daily', start_date='20240101', end_date='20241231', adjust='qfq'), 'A股日线前复权')
add('akshare', 'stock_individual_info_em', _ak('stock_individual_info_em', symbol='600519'), '个股信息')
add('akshare', 'stock_zh_a_spot_em', _ak('stock_zh_a_spot_em'), 'A股全市场实时快照')
add('akshare', 'macro_china_cpi', _ak('macro_china_cpi'), '中国CPI')
add('akshare', 'fund_open_fund_info_em', _ak('fund_open_fund_info_em', symbol='710001', indicator='单位净值走势'), '基金净值')
add('akshare', 'futures_zh_daily_sina', _ak('futures_zh_daily_sina', symbol='RB0'), '期货日线')
add('akshare', 'stock_lhb_detail_em', _ak('stock_lhb_detail_em', start_date='20241101', end_date='20241101'), '龙虎榜')

# ── baostock ─────────────────────────────────────────────────
def _bs_history():
    import baostock as bs
    lg = bs.login()
    if lg.error_code != '0':
        raise RuntimeError(f'login failed: {lg.error_msg}')
    try:
        rs = bs.query_history_k_data_plus('sh.600519', 'date,code,open,high,low,close,volume', start_date='2024-01-01', end_date='2024-12-31', frequency='d')
        rows = []
        while rs.error_code == '0' and rs.next():
            rows.append(rs.get_row_data())
        return rows
    finally:
        bs.logout()


add('baostock', 'query_history_k_data_plus', _bs_history, '沪深日线')

# ── efinance ─────────────────────────────────────────────────
def _ef(fn, **kwargs):
    def run():
        import efinance as ef
        return getattr(ef, fn)(**kwargs)
    return run


def _ef_stock(fn, **kwargs):
    def run():
        import efinance as ef
        return getattr(ef.stock, fn)(**kwargs)
    return run


add('efinance', 'stock.get_quote_history', _ef_stock('get_quote_history', stock_codes='600519', beg='20240101', end='20241231'), 'A股历史行情')

# ── yfinance ─────────────────────────────────────────────────
def _yf_history(symbol, period):
    def run():
        import yfinance as yf
        return yf.download(symbol, period=period, progress=False, auto_adjust=True)
    return run


add('yfinance', 'download AAPL 1y', _yf_history('AAPL', '1y'), '美股日线')
add('yfinance', 'download ^GSPC 1y', _yf_history('^GSPC', '1y'), '标普500指数')

# ── fredapi ──────────────────────────────────────────────────
def _fred(series_id):
    def run():
        from fredapi import Fred
        f = Fred()  # 无 Key 时 FRED 公开 CSV 通道不可用，预期失败
        return f.get_series(series_id)
    return run


add('fredapi', 'get_series DGS10', _fred('DGS10'), '美债10Y（需 FRED API Key）')

# ── wbgapi ───────────────────────────────────────────────────
def _wb():
    import wbgapi as wb
    return wb.data.DataFrame('NY.GDP.MKTP.CD', 'CHN', range(2015, 2024))


add('wbgapi', 'data.DataFrame GDP', _wb, '中国GDP')

# ── ccxt ─────────────────────────────────────────────────────
def _ccxt_ticker():
    import ccxt
    return ccxt.binance().fetch_ticker('BTC/USDT')


def _ccxt_ohlcv():
    import ccxt
    return ccxt.binance().fetch_ohlcv('BTC/USDT', '1d', limit=100)


add('ccxt', 'binance.fetch_ticker', _ccxt_ticker, 'BTC现价')
add('ccxt', 'binance.fetch_ohlcv', _ccxt_ohlcv, 'BTC日线100根')

# ── edgartools ───────────────────────────────────────────────
def _edgar():
    from edgar import Company, set_identity
    set_identity('Marvis Research research@example.com')
    c = Company('AAPL')
    return c.get_filings(form='10-K').latest(3)


add('edgartools', 'Company.get_filings 10-K', _edgar, 'SEC 10-K 文件')

# ── pandas-datareader ────────────────────────────────────────
def _pdr():
    from pandas_datareader import data as pdr
    return pdr.get_data_fred('DGS10')


add('pandas-datareader', 'get_data_fred DGS10', _pdr, 'FRED 美债10Y（无需 Key）')


def shape(result):
    if result is None:
        return 0, []
    if hasattr(result, 'shape') and hasattr(result, 'columns'):
        try:
            return int(result.shape[0]), [str(c) for c in list(result.columns)[:20]]
        except Exception:
            return 0, []
    if isinstance(result, (list, tuple, set)):
        fields = []
        if result and isinstance(result[0], dict):
            fields = list(result[0].keys())[:20]
        return len(result), [str(f) for f in fields]
    if isinstance(result, dict):
        # ccxt ticker 是 dict，算 1 条记录
        return 1, [str(k) for k in list(result.keys())[:20]]
    if hasattr(result, '__len__'):
        try:
            return len(result), []
        except Exception:
            return 0, []
    return 1, []


def classify(e):
    s = f'{type(e).__name__}: {e}'.lower()
    if any(k in s for k in ('401', '403', 'api key', 'unauthorized')):
        return 'AUTH_REQUIRED'
    if any(k in s for k in ('429', 'rate limit')):
        return 'RATE_LIMIT'
    if any(k in s for k in ('timeout', 'timed out')):
        return 'TIMEOUT'
    if any(k in s for k in ('connection', 'network', 'dns', 'refused', 'unreachable')):
        return 'NETWORK'
    return 'OTHER'


def main():
    results = []
    for project, name, fn, note in CASES:
        rec = {'project': project, 'interface': name, 'note': note,
               'ts': datetime.now().isoformat()}
        t0 = time.time()
        try:
            r = fn()
            rows, fields = shape(r)
            rec.update({'ok': True, 'rows': rows, 'fields': fields,
                        'elapsed_sec': round(time.time() - t0, 2)})
            print(f'[OK]   {project:20s} {name:35s} rows={rows:<8} {rec["elapsed_sec"]}s', flush=True)
        except BaseException as e:
            rec.update({'ok': False, 'error': classify(e),
                        'message': f'{type(e).__name__}: {str(e)[:200]}',
                        'elapsed_sec': round(time.time() - t0, 2), 'rows': 0, 'fields': []})
            print(f'[FAIL] {project:20s} {name:35s} {rec["error"]:14s} {rec["message"][:60]}', flush=True)
        results.append(rec)
        time.sleep(0.6)

    report = {
        'generated_at': datetime.now().isoformat(),
        'python': sys.version,
        'total_cases': len(results),
        'ok': sum(1 for r in results if r['ok']),
        'failed': sum(1 for r in results if not r['ok']),
        'total_rows': sum(r['rows'] for r in results if r['ok']),
        'results': results,
    }
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'\n报告: {OUT}')
    print(f'成功 {report["ok"]}/{report["total_cases"]}, 累计取到 {report["total_rows"]} 条数据')


if __name__ == '__main__':
    main()
