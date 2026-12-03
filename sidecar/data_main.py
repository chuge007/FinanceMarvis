# -*- coding: utf-8 -*-
"""Marvis 数据侧车：独立 HTTP 回环服务，承载 AkShare / SEC EDGAR / ccxt / baostock。

与富途侧车（stdio JSON-RPC）隔离：
  - 富途依赖 futu-api，本侧车依赖 akshare / edgartools / ccxt / baostock；一份 requirements 失败不连坐另一份。
  - 只监听 127.0.0.1，端口由 --port 传入，默认 8765。
  - 缺库时对应能力标 unavailable，绝不返回模拟值；调用方按「缺」渲染。
  - edgartools 的安装包提供的是 `edgar` 模块，不能用 `edgartools` 作为 import 名。
"""
import argparse
import contextlib
import importlib
import importlib.util
import json
import os
import re
import socket
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LIB_NAMES = (
    'akshare', 'edgar', 'ccxt', 'baostock', 'efinance', 'yahooquery', 'adata',
    'wbgapi', 'pysdmx', 'pytrends', 'yfinance', 'pandas_datareader', 'simfin', 'fredapi',
    'backtrader', 'empyrical', 'pyfolio', 'vectorbt', 'rqalpha', 'vnpy', 'freqtrade', 'openbb',
)

# 通用调用的严格白名单：只允许已装库的数据模块；禁止内建/系统/子进程/文件类模块。
ALLOWED_LIBS = {
    'akshare': 'akshare',
    'efinance': 'efinance',
    'yahooquery': 'yahooquery',
    'adata': 'adata',
    'wbgapi': 'wbgapi',
    'pysdmx': 'pysdmx',
    'pytrends': 'pytrends',
    'yfinance': 'yfinance',
    'pandas_datareader': 'pandas_datareader',
    'simfin': 'simfin',
    'fredapi': 'fredapi',
    'baostock': 'baostock',
    'ccxt': 'ccxt',
    'edgar': 'edgar',               # edgartools：SEC 10-K/10-Q/13F/Form4、持仓、事件
    'sec_edgar_downloader': 'sec_edgar_downloader',  # SEC 原始文件批量下载
    # 研究/回测框架：隔离安装在 runtime/research-libs，仅用于本地研究，不作为行情源。
    'backtrader': 'backtrader',
    'empyrical': 'empyrical',
    'pyfolio': 'pyfolio',
    'vectorbt': 'vectorbt',
    'rqalpha': 'rqalpha',
    'vnpy': 'vnpy',
    'freqtrade': 'freqtrade',
    'openbb': 'openbb',
}

# 出海源代理：与 Node transport 同端口顺序；探测到后设置环境变量供 requests/yfinance 使用。
PROXY_PORTS = (7897, 7890, 10809, 1080)
DETECTED_PROXY = ''


def _clash_direct_mode(port):
    """Clash Verge：若 GLOBAL 选中 DIRECT，则代理端口等同直连，视为不可用代理。

    只查本机 external-controller，不依赖第三方库；查不到时返回 False（保守：继续走实际转发验证）。
    """
    try:
        import urllib.parse
        import urllib.request
        base = 'http://127.0.0.1:{0}'.format(9097)
        for candidate in (base,):
            try:
                req = urllib.request.Request(candidate + '/proxies', headers={'Authorization': 'Bearer set-your-secret'})
                with urllib.request.urlopen(req, timeout=0.8) as resp:
                    data = json.loads(resp.read().decode('utf-8'))
                now = (data.get('proxies') or {}).get('GLOBAL', {}).get('now', '')
                if now and str(now).upper() == 'DIRECT':
                    return True
            except Exception:
                pass
    except Exception:
        pass
    return False


def _proxy_url_can_forward(proxy, timeout=4.0):
    """实际经代理发 HTTPS GET 验证能否取到数据；CONNECT 200 不代表能转发。"""
    try:
        import urllib.request
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({'https': proxy, 'http': proxy}))
        with opener.open('https://www.google.com/generate_204', timeout=timeout) as resp:
            return 0 < resp.status < 500
    except Exception:
        return False


def _proxy_can_forward(port):
    return _proxy_url_can_forward('http://127.0.0.1:{0}'.format(port))


def detect_proxy():
    for key in ('HTTPS_PROXY', 'https_proxy', 'ALL_PROXY'):
        candidate = os.environ.get(key)
        if not candidate:
            continue
        if _proxy_url_can_forward(candidate):
            return candidate
        # 失效的环境变量代理必须清掉，否则 requests 仍会拿它打国内直连源。
        os.environ.pop(key, None)
    if _clash_direct_mode(7897):
        # 代理软件开着但选中 DIRECT：走它会经过代理端口再直连，无翻墙意义且引入故障点。
        return ''
    for port in PROXY_PORTS:
        try:
            with socket.create_connection(('127.0.0.1', port), timeout=0.25):
                if not _proxy_can_forward(port):
                    continue
                proxy = 'http://127.0.0.1:{0}'.format(port)
                os.environ['HTTPS_PROXY'] = proxy
                os.environ['HTTP_PROXY'] = proxy
                return proxy
        except OSError:
            continue
    return ''


# SEC 实测国内直连稳定（200），经代理反而常出现 SSL EOF；EDGAR 库统一绕过代理。
# requests/urllib 都遵循 NO_PROXY，保留用户已有的例外项。
# SEC 与东财实测国内直连稳定，经代理会 SSL EOF / RemoteDisconnected。
_DIRECT_HOSTS = ('sec.gov', 'data.sec.gov', 'www.sec.gov', 'efts.sec.gov',
                 'eastmoney.com', 'push2.eastmoney.com', 'push2his.eastmoney.com', 'fund.eastmoney.com')
_existing_no_proxy = [x.strip() for x in os.environ.get('NO_PROXY', os.environ.get('no_proxy', '')).split(',') if x.strip()]
_no_proxy_value = ','.join(dict.fromkeys(_existing_no_proxy + list(_DIRECT_HOSTS)))
os.environ['NO_PROXY'] = _no_proxy_value
os.environ['no_proxy'] = _no_proxy_value
SEC_LOCK = threading.Lock()


@contextlib.contextmanager
def sec_direct():
    """SEC 调用期间临时清掉代理；edgartools 用独立 httpx manager，不发环境变量。"""
    saved = {}
    with SEC_LOCK:
        try:
            for key in ('HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'ALL_PROXY', 'all_proxy'):
                if key in os.environ:
                    saved[key] = os.environ.pop(key)
            try:
                from edgar.httpclient import HTTP_MGR

                HTTP_MGR.proxy = None
                HTTP_MGR._client = None
            except Exception:
                pass
            yield
        finally:
            for key, value in saved.items():
                os.environ[key] = value

# 函数名允许点号分隔的公开子模块路径（如 stock.get_quote_history），每段都不得以下划线开头。
SAFE_SYMBOL = __import__('re').compile(r'^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)*$')
# 不在启动阶段 import：akshare 首次导入可达数秒，会让 health 探测 6s 超时。
# health 用 find_spec 快速判定是否安装，真正 import 在调用方法时懒加载。
LIB_CACHE = {}

# SEC 强制要求 User-Agent 标识；edgartools 在 import 时就读取，必须在模块加载前设置。
if not os.environ.get('EDGAR_IDENTITY'):
    os.environ['EDGAR_IDENTITY'] = 'Marvis Local Research clilichu99@gmail.com'

INSTALL_HINT = 'py -3.11 -m pip install -r sidecar/requirements-data.txt'


def load_lib(name):
    if name in LIB_CACHE:
        return LIB_CACHE[name]
    try:
        LIB_CACHE[name] = importlib.import_module(name)
    except Exception as exc:  # noqa: BLE001 - 缺库是常态，显式上报
        LIB_CACHE[name] = None
        return None
    return LIB_CACHE[name]


def ok(data, method=''):
    return {'ok': True, 'data': data, 'method': method}


def fail(code, message):
    return {'ok': False, 'error': {'code': code, 'message': message}}


def missing_lib(name):
    return fail('LIB_UNAVAILABLE', '{0} 未安装，请运行 {1}'.format(name, INSTALL_HINT)), 200


def rows_of(df):
    return json.loads(df.to_json(orient='records', force_ascii=False, date_format='iso'))


def edgar_filings(params, forms):
    edgar = load_lib('edgar')
    if edgar is None:
        return missing_lib('edgartools')
    # SEC 强制要求 User-Agent 标识；edgartools 用 set_identity()，环境变量在此版本不生效。
    try:
        edgar.set_identity(os.environ.get('EDGAR_IDENTITY') or 'Marvis Local Research clilichu99@gmail.com')
    except Exception:
        pass
    try:
        with sec_direct():
            ticker = params.get('ticker', '')
            company = edgar.Company(ticker)
            filings = company.get_filings(form=forms)
            rows = [{
                'form': getattr(f, 'form', None),
                'filingDate': str(getattr(f, 'filing_date', '')),
                'reportDate': str(getattr(f, 'report_date', '')),
                'accession': getattr(f, 'accession_number', None),
            } for f in list(filings)[: int(params.get('limit', 20))]]
        return ok({'rows': rows, 'ticker': ticker, 'forms': forms}, 'edgar.filings'), 200
    except Exception as exc:  # noqa: BLE001
        return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200


def call(method, params):
    """白名单方法，返回 (payload, http_status)。"""
    if method == 'health':
        libs = {k: importlib.util.find_spec(k) is not None for k in LIB_NAMES}
        return ok({
            'available': all(libs.values()),
            'python': sys.version.split()[0],
            'libs': libs,
            'importErrors': {},
            'libVersion': 'find_spec（未实际导入）',
            'proxy': DETECTED_PROXY,
        }, method), 200

    if method == 'akshare.stock_lhb':
        akshare = load_lib('akshare')
        if akshare is None:
            return missing_lib('akshare')
        try:
            date = params.get('date', '')
            compact = date.replace('-', '') if date else ''
            # 东财 detail_em 源站改版常返回 None；先走新浪日榜（实测可用），失败再回东财。
            try:
                df = akshare.stock_lhb_detail_daily_sina(date=compact) if compact else None
                source = 'sina'
            except Exception:  # noqa: BLE001
                df = None
                source = 'eastmoney'
            if df is None or getattr(df, 'empty', True):
                df = akshare.stock_lhb_detail_em(start_date=date, end_date=date)
                source = 'eastmoney'
            return ok({
                'rows': rows_of(df),
                'date': date,
                'source': source,
                'caliber': '新浪龙虎榜日榜（备用源）；席位口径不与 Tushare 主源合并',
            }, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    if method == 'akshare.fund_nav':
        akshare = load_lib('akshare')
        if akshare is None:
            return missing_lib('akshare')
        try:
            code = params.get('code', '')
            df = akshare.fund_open_fund_info_em(symbol=code, indicator='单位净值走势')
            return ok({'rows': rows_of(df), 'code': code}, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    if method == 'akshare.margin':
        akshare = load_lib('akshare')
        if akshare is None:
            return missing_lib('akshare')
        try:
            date = params.get('date', '')
            df = akshare.stock_margin_sse(date=date) if date else akshare.stock_margin_account_info()
            return ok({'rows': rows_of(df), 'date': date, 'caliber': 'T-1 18:00 后完整'}, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    if method == 'akshare.sector_flow':
        akshare = load_lib('akshare')
        if akshare is None:
            return missing_lib('akshare')
        try:
            # 东财 push2 常被限流；先试同花顺行业资金流（实测可用），失败再回东财。
            try:
                df = akshare.stock_fund_flow_industry_ths(symbol='即时')
                source = 'ths'
            except Exception:  # noqa: BLE001
                df = None
                source = 'eastmoney'
            if df is None or getattr(df, 'empty', True):
                df = akshare.stock_fund_flow_sector_rank_em(
                    indicator=params.get('indicator', '今日'),
                    sector_type=params.get('sectorType', '行业资金流'),
                )
                source = 'eastmoney'
            return ok({
                'rows': rows_of(df),
                'source': source,
                'caliber': '同花顺行业资金流（备用源）；净额单位见列名，不与腾讯行业榜主源混算',
            }, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    if method == 'akshare.futures':
        akshare = load_lib('akshare')
        if akshare is None:
            return missing_lib('akshare')
        try:
            symbol = params.get('symbol', 'RB0')
            df = akshare.futures_zh_daily_sina(symbol=symbol)
            return ok({'rows': rows_of(df), 'symbol': symbol, 'caliber': '连续合约，换月口径需标注'}, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    if method == 'akshare.forex':
        akshare = load_lib('akshare')
        if akshare is None:
            return missing_lib('akshare')
        try:
            symbol = params.get('symbol', 'USDCNH')
            df = akshare.fx_hist_em(symbol=symbol)
            return ok({'rows': rows_of(df), 'symbol': symbol}, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    if method == 'akshare.financials_bulk':
        akshare = load_lib('akshare')
        if akshare is None:
            return missing_lib('akshare')
        report_date = str(params.get('date') or '20260930')
        try:
            balance_rows = rows_of(akshare.stock_zcfz_em(date=report_date))
            income_rows = rows_of(akshare.stock_lrb_em(date=report_date))
            cash_rows = rows_of(akshare.stock_xjll_em(date=report_date))
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

        def to_num(value):
            try:
                number = float(value)
                return None if number != number else number
            except (TypeError, ValueError):
                return None

        balance_map = {str(r.get('股票代码')): r for r in balance_rows}
        income_map = {str(r.get('股票代码')): r for r in income_rows}
        cash_map = {str(r.get('股票代码')): r for r in cash_rows}
        out = []
        for code, balance in balance_map.items():
            income = income_map.get(code) or {}
            cash = cash_map.get(code) or {}
            revenue = to_num(income.get('营业总收入'))
            net_profit = to_num(income.get('净利润'))
            cost = to_num(income.get('营业总支出-营业支出'))
            equity = to_num(balance.get('股东权益合计'))
            assets = to_num(balance.get('资产-总资产'))
            liability = to_num(balance.get('负债-总负债'))
            debt_ratio = None
            if assets and liability is not None:
                debt_ratio = liability / assets * 100
            else:
                debt_ratio = to_num(balance.get('资产负债率'))
            roe = net_profit / equity * 100 if equity and net_profit is not None else None
            gross_margin = (revenue - cost) / revenue * 100 if revenue and cost is not None else None
            pub_raw = income.get('公告日期') or balance.get('公告日期') or cash.get('公告日期')
            pub_text = str(pub_raw).strip() if pub_raw else ''
            if len(pub_text) >= 10 and pub_text[4:5] in ('-', '/'):
                pub_date = pub_text[:10].replace('/', '-')
            elif len(pub_text) == 8 and pub_text.isdigit():
                pub_date = '{0}-{1}-{2}'.format(pub_text[:4], pub_text[4:6], pub_text[6:8])
            else:
                pub_date = None
            stat_date = '{0}-{1}-{2}'.format(report_date[:4], report_date[4:6], report_date[6:8]) if len(report_date) == 8 else report_date
            out.append({
                'symbol': code,
                'name': income.get('股票简称') or balance.get('股票简称') or code,
                'market': 'CN',
                'asOf': stat_date,
                'statDate': stat_date,
                'pubDate': pub_date,
                'revenue': revenue,
                'netProfit': net_profit,
                'roe': roe,
                'grossMargin': gross_margin,
                'debtRatio': debt_ratio,
                'revenueGrowth': to_num(income.get('营业总收入同比')),
                'profitGrowth': to_num(income.get('净利润同比')),
                'operatingCashFlow': to_num(cash.get('经营性现金流-现金流量净额')),
                'pe': None,
                'pb': None,
                'marketCap': None,
                'source': 'akshare-eastmoney',
            })
        return ok({'rows': out, 'date': report_date, 'count': len(out)}, method), 200

    if method == 'akshare.market_activity':
        akshare = load_lib('akshare')
        if akshare is None:
            return missing_lib('akshare')
        try:
            rows = rows_of(akshare.stock_market_activity_legu())
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200
        data = {str(r.get('item')): r.get('value') for r in rows}

        def number(key):
            try:
                value = float(data.get(key))
                return None if value != value else value
            except (TypeError, ValueError):
                return None

        return ok({
            'rows': rows,
            'data': {
                'up': number('上涨'),
                'down': number('下跌'),
                'flat': number('平盘'),
                'suspended': number('停牌'),
                'limitUp': number('涨停'),
                'limitDown': number('跌停'),
                'realLimitUp': number('真实涨停'),
                'realLimitDown': number('真实跌停'),
                'activity': data.get('活跃度'),
                'asOf': str(data.get('统计日期') or ''),
            },
        }, method), 200

    if method == 'akshare.limit_pool':
        akshare = load_lib('akshare')
        if akshare is None:
            return missing_lib('akshare')
        pool = params.get('pool', 'up')
        date = str(params.get('date') or datetime.now().strftime('%Y%m%d'))
        try:
            if pool == 'down':
                rows = rows_of(akshare.stock_zt_pool_dtgc_em(date=date))
            else:
                rows = rows_of(akshare.stock_zt_pool_em(date=date))
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

        def to_num(value):
            try:
                number = float(value)
                return None if number != number else number
            except (TypeError, ValueError):
                return None

        out = []
        for row in rows:
            streak_key = '连续跌停' if pool == 'down' else '连板数'
            seal_key = '封单资金' if pool == 'down' else '封板资金'
            out.append({
                'code': row.get('代码'),
                'name': row.get('名称'),
                'changePct': to_num(row.get('涨跌幅')),
                'price': to_num(row.get('最新价')),
                'turnover': to_num(row.get('成交额')),
                'industry': row.get('所属行业'),
                'limitStreak': to_num(row.get(streak_key)),
                'sealAmount': to_num(row.get(seal_key)),
            })
        out.sort(key=lambda item: (item.get('limitStreak') or 0, item.get('sealAmount') or 0), reverse=True)
        return ok({'rows': out[:20], 'pool': pool, 'date': date}, method), 200

    if method == 'baostock.universe':
        baostock = load_lib('baostock')
        if baostock is None:
            return missing_lib('baostock')
        day = params.get('day') or datetime.now().strftime('%Y-%m-%d')
        scope = params.get('scope', 'hs300')
        rows = []
        source = 'hs300' if scope != 'all' else 'all'
        day_candidates = []
        try:
            base_day = datetime.strptime(day, '%Y-%m-%d')
        except ValueError:
            base_day = datetime.now()
        for offset in range(0, 6):
            candidate = base_day - timedelta(days=offset)
            if candidate.weekday() < 5:
                day_candidates.append(candidate.strftime('%Y-%m-%d'))
        try:
            for attempt in range(3):
                login = baostock.login()
                if getattr(login, 'error_code', '0') != '0':
                    time.sleep(2)
                    continue
                try:
                    if scope != 'all':
                        q = baostock.query_hs300_stocks()
                        hs = []
                        while q.error_code == '0' and q.next():
                            hs.append(dict(zip(q.fields, q.get_row_data())))
                        if hs:
                            rows = [
                                {'code': r.get('code'), 'name': r.get('code_name'), 'tradeStatus': '1'}
                                for r in hs if r.get('code')
                            ]
                            source = 'hs300'
                            break
                    for trade_day in day_candidates:
                        q2 = baostock.query_all_stock(day=trade_day)
                        all_rows = []
                        while q2.error_code == '0' and q2.next():
                            all_rows.append(dict(zip(q2.fields, q2.get_row_data())))
                        filtered = [r for r in all_rows if re.match(r'^(sh\.6|sz\.0|sz\.3|bj\.)', str(r.get('code', '')))]
                        if filtered:
                            rows = [
                                {'code': r.get('code'), 'name': r.get('code_name'), 'tradeStatus': r.get('tradeStatus', '1')}
                                for r in filtered
                            ]
                            source = 'all'
                            day = trade_day
                            break
                    if rows:
                        break
                finally:
                    baostock.logout()
                time.sleep(2)
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200
        if not rows:
            return fail('NO_DATA', '未获取到股票池'), 200
        return ok({'rows': rows, 'day': day, 'source': source, 'scope': scope, 'count': len(rows)}, method), 200

    if method == 'baostock.financials':
        baostock = load_lib('baostock')
        if baostock is None:
            return missing_lib('baostock')
        code = params.get('code', '')
        periods = params.get('periods') or []
        include_growth = bool(params.get('includeGrowth'))
        result = None
        try:
            for attempt in range(2):
                login = baostock.login()
                if getattr(login, 'error_code', '0') != '0':
                    time.sleep(2)
                    continue
                try:
                    def first_row(query):
                        rows = []
                        while query.error_code == '0' and query.next():
                            rows.append(dict(zip(query.fields, query.get_row_data())))
                        return rows[0] if rows else None

                    for period in periods:
                        year = int(period[0])
                        quarter = int(period[1])
                        profit = first_row(baostock.query_profit_data(code=code, year=year, quarter=quarter))
                        if not profit:
                            continue
                        balance = first_row(baostock.query_balance_data(code=code, year=year, quarter=quarter))
                        growth = first_row(baostock.query_growth_data(code=code, year=year, quarter=quarter)) if include_growth else None
                        result = {
                            'profit': profit,
                            'balance': balance,
                            'growth': growth,
                            'year': year,
                            'quarter': quarter,
                        }
                        break
                finally:
                    baostock.logout()
                if result:
                    break
                time.sleep(2)
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200
        if not result:
            return fail('NO_DATA', '未获取到 {0} 的财报'.format(code)), 200
        return ok(result, method), 200

    if method == 'baostock.kline':
        baostock = load_lib('baostock')
        if baostock is None:
            return missing_lib('baostock')
        try:
            code = params.get('code', 'sh.000001')
            start = params.get('start', '')
            end = params.get('end', '')
            frequency = params.get('frequency', 'd')
            adjustflag = str(params.get('adjustflag', '2'))  # 2 = 前复权
            login = baostock.login()
            if getattr(login, 'error_code', '0') != '0':
                return fail('UPSTREAM_ERROR', 'baostock 登录失败: {0}'.format(getattr(login, 'error_msg', ''))), 200
            try:
                fields = 'date,code,open,high,low,close,volume,amount,adjustflag'
                rs = baostock.query_history_k_data_plus(
                    code, fields, start_date=start, end_date=end,
                    frequency=frequency, adjustflag=adjustflag,
                )
                rows = []
                while rs.next():
                    rows.append(dict(zip(rs.fields, rs.get_row_data())))
            finally:
                baostock.logout()
            actual_flag = rows[0].get('adjustflag', adjustflag) if rows else adjustflag
            return ok({
                'rows': rows, 'code': code, 'frequency': frequency,
                'caliber': '请求 adjustflag={0}，实际返回 adjustflag={1}（指数无复权语义时返回 3）'.format(adjustflag, actual_flag),
            }, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    if method == 'edgar.filings':
        forms = params.get('forms') or ['10-K', '10-Q', '8-K']
        return edgar_filings(params, forms)

    if method == 'edgar.13f':
        return edgar_filings(params, ['13F-HR'])

    if method == 'ccxt.ticker':
        ccxt = load_lib('ccxt')
        if ccxt is None:
            return missing_lib('ccxt')
        try:
            exchange_id = params.get('exchange', 'binance')
            symbol = params.get('symbol', 'BTC/USDT')
            if exchange_id not in ccxt.exchanges:
                return fail('BAD_REQUEST', '不支持的交易所 {0}'.format(exchange_id)), 200
            opts = {'enableRateLimit': True}
            if DETECTED_PROXY:
                # ccxt 不读环境变量代理，必须显式 httpsProxy；proxyUrl 与环境变量会冲突。
                opts['httpsProxy'] = DETECTED_PROXY
            exchange = getattr(ccxt, exchange_id)(opts)
            ticker = exchange.fetch_ticker(symbol)
            return ok({
                'symbol': symbol,
                'exchange': exchange_id,
                'last': ticker.get('last'),
                'quoteVolume': ticker.get('quoteVolume'),
                'timestamp': ticker.get('timestamp'),
            }, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    if method == 'ccxt.ohlcv':
        ccxt = load_lib('ccxt')
        if ccxt is None:
            return missing_lib('ccxt')
        try:
            exchange_id = params.get('exchange', 'binance')
            symbol = params.get('symbol', 'BTC/USDT')
            timeframe = params.get('timeframe', '1d')
            limit = int(params.get('limit', 500))
            if exchange_id not in ccxt.exchanges:
                return fail('BAD_REQUEST', '不支持的交易所 {0}'.format(exchange_id)), 200
            opts = {'enableRateLimit': True}
            if DETECTED_PROXY:
                opts['httpsProxy'] = DETECTED_PROXY
            exchange = getattr(ccxt, exchange_id)(opts)
            candles = exchange.fetch_ohlcv(symbol, timeframe=timeframe, limit=limit)
            rows = [{
                'date': datetime.fromtimestamp(c[0] / 1000, tz=timezone.utc).strftime('%Y-%m-%d'),
                'open': c[1], 'high': c[2], 'low': c[3], 'close': c[4], 'volume': c[5],
            } for c in candles]
            return ok({
                'rows': rows, 'symbol': symbol, 'exchange': exchange_id, 'timeframe': timeframe,
                'caliber': '单一交易所 {0}；USDT 计价不等同 USD'.format(exchange_id),
            }, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    # ── 世界银行：1600+ 指标 / 220 国家，免 Key ──────────────────────────
    if method == 'wbgapi.series':
        wbgapi = load_lib('wbgapi')
        if wbgapi is None:
            return missing_lib('wbgapi')
        try:
            indicator = params.get('indicator', 'NY.GDP.MKTP.CD')
            economies = params.get('economies') or ['CHN', 'USA']
            latest = params.get('latest')
            rows = []
            for r in wbgapi.data.fetch(indicator, economies):
                rows.append({
                    'date': str(r.get('time', '')).replace('YR', ''),
                    'economy': r.get('economy'),
                    'value': r.get('value'),
                })
            if latest:
                rows = [r for r in rows if str(r['date']) == str(latest)]
            rows.sort(key=lambda x: (x.get('economy') or '', x.get('date') or ''))
            return ok({'rows': rows, 'indicator': indicator, 'caliber': '世界银行 WDI；年度；现价美元或指标原始单位'}, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    # ── SDMX：IMF / ECB / BIS / OECD，免 Key ──────────────────────────────
    if method == 'sdmx.dataset':
        pysdmx = load_lib('pysdmx')
        if pysdmx is None:
            return missing_lib('pysdmx')
        return fail('CAPABILITY_ERROR', 'SDMX 需指定具体 dataflow；请用 python.call(pysdmx, ...) 按 dataflow 取数'), 200

    # ── BIS OTC 衍生品未偿付名义金额：半年度，官方 SDMX ─────────────────
    if method == 'bis.otc':
        if load_lib('pysdmx') is None:
            return missing_lib('pysdmx')
        try:
            from pysdmx.api.dc import Endpoints
            from pysdmx.api.dc.pd import PandasConnector

            connector = PandasConnector(Endpoints.BIS, timeout=60)
            flows = [f for f in connector.dataflows() if f.id == 'WS_OTC_DERIV2']
            if not flows:
                return fail('UPSTREAM_ERROR', 'BIS 未提供 WS_OTC_DERIV2 dataflow'), 200
            query = (
                "FREQ='H' and DER_TYPE='A' and DER_BASIS='C' and DER_REP_CTY='5J' "
                "and DER_CPC='5J' and DER_CURR_LEG1='TO1' and DER_CURR_LEG2='TO1' "
                "and DER_ISSUE_MAT='A' and DER_EX_METHOD='3'"
            )
            frame = connector.data(flows[0], filters=query, labels='both').reset_index()
            if frame is None or len(frame) == 0:
                return fail('UPSTREAM_ERROR', 'BIS OTC 衍生品返回空数据'), 200

            frame['TIME_PERIOD'] = frame['TIME_PERIOD'].astype(str)
            periods = sorted(frame['TIME_PERIOD'].unique())
            if len(periods) < 2:
                return fail('UPSTREAM_ERROR', 'BIS OTC 衍生品历史不足两期，无法计算变化'), 200
            latest, previous = periods[-1], periods[-2]

            def code_of(value):
                text = str(value or '')
                return text.split(':', 1)[0].strip()

            def pick(sector_code, risk_code, period):
                hit = frame[
                    (frame['TIME_PERIOD'] == period)
                    & (frame['DER_SECTOR_CPY'].map(code_of) == sector_code)
                    & (frame['DER_RISK'].map(code_of) == risk_code)
                    & (frame['DER_RATING'].map(code_of) == 'A')
                    & (frame['DER_SECTOR_UDL'].map(code_of) == 'A')
                    & (frame['DER_INSTR'].map(code_of) == 'A')
                ]
                if hit.empty:
                    return None
                value = hit.iloc[-1].get('OBS_VALUE')
                return float(value) if value is not None and float(value) > 0 else None

            risk_map = {
                'A': '合计', 'D': '利率衍生品', 'B': '外汇衍生品', 'E': '股权衍生品',
                'J': '商品衍生品', 'T': '信用衍生品',
            }
            sector_map = {'A': '全市场', 'U': '非金融客户（企业）'}
            rows = []
            for sector_code, sector_label in sector_map.items():
                for risk_code, risk_label in risk_map.items():
                    value = pick(sector_code, risk_code, latest)
                    prev = pick(sector_code, risk_code, previous)
                    if value is None:
                        continue
                    rows.append({
                        'sectorCode': sector_code,
                        'sector': sector_label,
                        'riskCode': risk_code,
                        'risk': risk_label,
                        'period': latest,
                        'value': value,
                        'previousPeriod': previous,
                        'previousValue': prev,
                        'changePct': ((value / prev) - 1) * 100 if prev else None,
                    })
            if not rows:
                return fail('UPSTREAM_ERROR', 'BIS OTC 衍生品未解析到总量口径'), 200
            return ok({
                'rows': rows,
                'asOf': latest,
                'previousPeriod': previous,
                'unit': 'USD million',
                'caliber': 'BIS WS_OTC_DERIV2；未偿付名义余额 net-net；半年度；全币种全期限',
            }, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    # ── Google Trends 搜索热度，免 Key ───────────────────────────────────
    if method == 'pytrends.interest':
        pytrends = load_lib('pytrends')
        if pytrends is None:
            return missing_lib('pytrends')
        try:
            from pytrends.request import TrendReq
            keywords = params.get('keywords') or ['bitcoin']
            timeframe = params.get('timeframe', 'today 12-m')
            geo = params.get('geo', '')
            client = TrendReq(hl='en-US', tz=0, timeout=(10, 25))
            client.build_payload(kw_list=keywords[:5], timeframe=timeframe, geo=geo)
            df = client.interest_over_time()
            rows = []
            for idx, row in df.iterrows():
                item = {'date': str(idx)[:10]}
                for k, v in row.items():
                    if k == 'isPartial':
                        continue
                    item[k] = int(v) if hasattr(v, '__int__') else v
                rows.append(item)
            return ok({'rows': rows, 'keywords': keywords, 'geo': geo, 'caliber': 'Google Trends 指数化搜索热度；非官方接口'}, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    # ── yfinance：Yahoo 行情 / 财务，免 Key，需代理 ───────────────────────
    if method in ('yfinance.history', 'yfinance.fundamentals'):
        yfinance = load_lib('yfinance')
        if yfinance is None:
            return missing_lib('yfinance')
        try:
            symbol = params.get('symbol', 'AAPL')
            ticker = yfinance.Ticker(symbol)
            if method == 'yfinance.history':
                period = params.get('period', '1y')
                hist = ticker.history(period=period, auto_adjust=True)
                rows = [{
                    'date': str(idx.date()),
                    'open': float(r.get('Open', 0)), 'high': float(r.get('High', 0)),
                    'low': float(r.get('Low', 0)), 'close': float(r.get('Close', 0)),
                    'volume': int(r.get('Volume', 0) or 0),
                } for idx, r in hist.iterrows()]
                return ok({'rows': rows, 'symbol': symbol, 'caliber': 'Yahoo 前复权日线；非官方接口，需代理'}, method), 200
            info = ticker.info or {}
            fi = ticker.fast_info or {}
            return ok({
                'value': {
                    'symbol': symbol,
                    'marketCap': info.get('marketCap'),
                    'trailingPE': info.get('trailingPE'),
                    'forwardPE': info.get('forwardPE'),
                    'sector': info.get('sector'),
                    'industry': info.get('industry'),
                    'currency': info.get('currency') or fi.get('currency'),
                },
                'caliber': 'Yahoo quoteSummary 摘要；非官方接口，需代理',
            }, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    # ── yahooquery：Yahoo 财务/基金/历史，免 Key，需代理 ─────────────────
    if method in ('yahooquery.history', 'yahooquery.fundamentals'):
        yq = load_lib('yahooquery')
        if yq is None:
            return missing_lib('yahooquery')
        try:
            symbol = params.get('symbol', 'AAPL')
            ticker = yq.Ticker(symbol)
            if method == 'yahooquery.history':
                frame = ticker.history(period=params.get('period', '1y'), interval=params.get('interval', '1d'))
                rows = []
                for idx, r in frame.iterrows():
                    raw_date = idx[1] if isinstance(idx, tuple) else getattr(idx, 'date', lambda: idx)()
                    rows.append({
                        'date': str(raw_date)[:10],
                        'open': float(r.get('open', 0) or 0), 'high': float(r.get('high', 0) or 0),
                        'low': float(r.get('low', 0) or 0), 'close': float(r.get('close', 0) or 0),
                        'volume': float(r.get('volume', 0) or 0),
                    })
                return ok({'rows': rows, 'symbol': symbol,
                           'caliber': 'Yahoo chart 日线（yahooquery）；非官方接口，需代理'}, method), 200
            data = ticker.financial_data
            raw = data.get(symbol) if isinstance(data, dict) else data
            keys = ('currentPrice', 'targetMeanPrice', 'targetHighPrice', 'targetLowPrice',
                    'numberOfAnalystOpinions', 'recommendationMean', 'marketCap', 'trailingPE')
            value = {k: raw.get(k) for k in keys if hasattr(raw, 'get') and k in raw}
            return ok({'value': value, 'symbol': symbol, 'caliber': 'Yahoo quoteSummary（yahooquery）；非官方接口'}, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    # ── efinance：A 股个股 / 基金历史，免 Key，国内直连 ────────────────
    if method in ('efinance.stock_history', 'efinance.fund_history'):
        ef = load_lib('efinance')
        if ef is None:
            return missing_lib('efinance')
        try:
            symbol = str(params.get('symbol', '000001'))
            if method == 'efinance.stock_history':
                with sec_direct():
                    frame = ef.stock.get_quote_history(
                        symbol,
                        beg=str(params.get('beg', '20150101')),
                        end=str(params.get('end', datetime.now().strftime('%Y%m%d'))),
                        klt=int(params.get('klt', 101)),
                        fqt=int(params.get('fqt', 1)),
                    )
                rows = []
                for _, item in frame.iterrows():
                    date = str(item.get('日期', ''))[:10]
                    if not date:
                        continue
                    rows.append({
                        'date': date,
                        'open': float(item.get('开盘', 0) or 0),
                        'high': float(item.get('最高', 0) or 0),
                        'low': float(item.get('最低', 0) or 0),
                        'close': float(item.get('收盘', 0) or 0),
                        'volume': float(item.get('成交量', 0) or 0),
                        'amount': float(item.get('成交额', 0) or 0),
                    })
                return ok({'rows': rows, 'symbol': symbol,
                           'caliber': 'efinance 东财日线（klt/fqt 原样传入）；国内直连'}, method), 200
            with sec_direct():
                frame = ef.fund.get_quote_history(symbol, pz=int(params.get('pz', 40000)))
            rows = []
            for _, item in frame.iterrows():
                date = str(item.get('日期', ''))[:10]
                value = float(item.get('单位净值', 0) or 0)
                if date:
                    rows.append({'date': date, 'value': value,
                                 'accumulated': float(item.get('累计净值', 0) or 0)})
            return ok({'rows': rows, 'symbol': symbol,
                       'caliber': 'efinance 基金单位净值（东财）；国内直连'}, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    # ── mootdx / pytdx：通达信 TCP 行情，服务器可达时才返回数据 ────────
    if method in ('mootdx.kline', 'pytdx.kline'):
        try:
            symbol = str(params.get('symbol', '000001'))
            limit = int(params.get('limit', 800))
            if method == 'mootdx.kline':
                from mootdx.quotes import Quotes
                with sec_direct():
                    client = Quotes.factory(market='std')
                    frame = client.bars(symbol=symbol, frequency=9, offset=limit)
                if frame is None or len(frame) == 0:
                    return fail('UPSTREAM_ERROR', 'mootdx 未返回日线（行情服务器不可达）'), 200
                date_col = next((c for c in ('datetime', 'date', 'time') if c in frame.columns), None)
                rows = []
                for _, item in frame.iterrows():
                    rows.append({
                        'date': str(item.get(date_col, ''))[:10],
                        'close': float(item.get('close', 0) or 0),
                    })
                return ok({'rows': rows, 'symbol': symbol,
                           'caliber': 'mootdx/TDX 日线；服务器不可达时显示缺'}, method), 200
            from pytdx.hq import TdxHq_API
            host = str(params.get('host', '119.147.212.81'))
            port = int(params.get('port', 7709))
            api = TdxHq_API()
            with sec_direct():
                connected = api.connect(host, port)
                if not connected:
                    return fail('UPSTREAM_ERROR', 'pytdx 行情服务器不可达'), 200
                try:
                    raw = api.get_security_bars(9, 0, symbol, 0, limit) or []
                finally:
                    api.disconnect()
            rows = [{'date': str(x.get('datetime', ''))[:10],
                     'close': float(x.get('close', 0) or 0)} for x in raw]
            return ok({'rows': rows, 'symbol': symbol,
                       'caliber': 'pytdx/TDX 日线；服务器不可达时显示缺'}, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    # ── AkShare 扩展：期货 / 外汇 / 宏观 / ETF / 可转债，免 Key ──────────
    if method == 'akshare.dataset':
        akshare = load_lib('akshare')
        if akshare is None:
            return missing_lib('akshare')
        dataset = params.get('dataset', '')
        DATASETS = {
            'futures-daily': ('futures_zh_daily_sina', {'symbol': params.get('symbol', 'RB0')}),
            'forex-hist': ('fx_hist_em', {'symbol': params.get('symbol', 'USDCNH')}),
            'etf-spot': ('fund_etf_spot_em', {}),
            'cb-list': ('bond_cb_jsl', {}),
            'macro-cpi': ('macro_china_cpi', {}),
            'macro-pmi': ('macro_china_pmi', {}),
            'lhb': ('stock_lhb_detail_em', {'start_date': params.get('start_date', ''), 'end_date': params.get('end_date', '')}),
            'fund-nav': ('fund_open_fund_info_em', {'symbol': params.get('symbol', '000001'), 'indicator': '单位净值走势'}),
        }
        if dataset not in DATASETS:
            return fail('BAD_REQUEST', '不支持的 AkShare 数据集 {0}；可选：{1}'.format(dataset, '、'.join(DATASETS))), 200
        fn_name, kwargs = DATASETS[dataset]
        try:
            fn = getattr(akshare, fn_name, None)
            if fn is None:
                return fail('CAPABILITY_ERROR', 'AkShare 无函数 {0}'.format(fn_name)), 200
            result = fn(**{k: v for k, v in kwargs.items() if v not in (None, '')})
            payload = {'rows': rows_of(result), 'dataset': dataset, 'caliber': 'AkShare 公开网页抓取；无 PIT 锚点，仅补字段'}
            return ok(payload, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('CAPABILITY_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    # ── SimFin 标准化财务报表（需 Key，由 params.key 传入）───────────────
    if method == 'simfin.load':
        simfin = load_lib('simfin')
        if simfin is None:
            return missing_lib('simfin')
        key = params.get('key', '')
        if not key:
            return fail('KEY_REQUIRED', 'SimFin 需要在设置中填入 API Key'), 200
        try:
            simfin.api.set_api_key(key)
            dataset = params.get('dataset', 'income')
            fn = getattr(simfin, 'load_' + dataset, None)
            if fn is None:
                return fail('BAD_REQUEST', '不支持的 SimFin 数据集 {0}'.format(dataset)), 200
            df = fn(market=params.get('market', 'us'))
            return ok({'rows': rows_of(df.head(int(params.get('limit', 200)))), 'dataset': dataset,
                       'caliber': 'SimFin 标准化财务报表；需 Key'}, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    # ── pandas-datareader：Fama-French / OECD / Eurostat，免 Key ──────────
    if method == 'pandas_reader.famafrench':
        pdr = load_lib('pandas_datareader')
        if pdr is None:
            return missing_lib('pandas_datareader')
        try:
            name = params.get('name', 'F-F_Research_Data_Factors')
            data = pdr.DataReader(name, 'famafrench', start=params.get('start', '2020-01-01'))
            frame = next(iter(data.values())) if isinstance(data, dict) else data
            rows = [{'date': str(idx)[:10], 'value': float(r.iloc[0]) if hasattr(r, 'iloc') else float(r)}
                    for idx, r in frame.iterrows()]
            return ok({'rows': rows, 'name': name, 'caliber': 'Kenneth French 因子库；月度'}, method), 200
        except Exception as exc:  # noqa: BLE001
            return fail('UPSTREAM_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    if method == 'python.call':
        """通用白名单调用：只能调用已装数据库的公开函数，参数来自前端白名单能力。

        安全边界：
          - lib 必须在 ALLOWED_LIBS；symbol 必须匹配 SAFE_SYMBOL（公开 API、无点号、无下划线开头）；
          - 不允许传入任意 callable 或模块对象，args/kwargs 只接受 JSON 标量/列表/字典；
          - 返回 DataFrame -> rows；dict/list -> rows/value；其他标量 -> value。
        这样「仅目录」里有实际数据接口的公开函数可被真正取数，内部工具函数仍不暴露。
        """
        lib_key = params.get('lib', '')
        symbol = params.get('symbol', '')
        if lib_key not in ALLOWED_LIBS or not SAFE_SYMBOL.match(symbol):
            return fail('BAD_REQUEST', '不允许的库或符号 {0}.{1}'.format(lib_key, symbol)), 200
        module = load_lib(ALLOWED_LIBS[lib_key])
        if module is None:
            return missing_lib(ALLOWED_LIBS[lib_key])
        def resolve(obj, path):
            for part in path.split('.'):
                obj = getattr(obj, part, None)
                if obj is None:
                    return None
            return obj

        fn = resolve(module, symbol)
        if fn is None:
            # 能力清单里的 symbol 是扁平名（get_quote_history），库里常在子模块（stock / fund）下。
            for sub in ('stock', 'fund', 'bond', 'futures', 'forex', 'macro', 'news'):
                candidate = getattr(module, sub, None)
                if candidate is not None:
                    fn = resolve(candidate, symbol)
                    if fn is not None:
                        break
        if fn is None:
            return fail('BAD_REQUEST', '{0} 没有公开函数 {1}'.format(lib_key, symbol)), 200
        if not callable(fn):
            return fail('BAD_REQUEST', '{0}.{1} 不是可调用函数'.format(lib_key, symbol)), 200
        # 类（如 yahooquery.Ticker）需先实例化；构造参数从 args/kwargs 传入。
        if isinstance(fn, type):
            try:
                fn = fn(*(params.get('args') or []), **(params.get('kwargs') or {}))
            except Exception as exc:  # noqa: BLE001
                return fail('UPSTREAM_ERROR', '实例化 {0} 失败: {1}'.format(symbol, type(exc).__name__)), 200
            if not callable(fn):
                # 实例对象不可 JSON 序列化：只返回类型摘要，避免侧车 500 / 连接中断。
                payload = {'value': {'type': type(fn).__name__, 'repr': str(fn)[:200]}, 'lib': lib_key,
                           'symbol': symbol, 'caliber': '通用白名单调用（对象实例摘要）'}
                return ok(payload, method), 200
            args, kwargs = [], {}
        try:
            args = params.get('args') or []
            kwargs = params.get('kwargs') or {}
            if not isinstance(args, list) or not isinstance(kwargs, dict):
                return fail('BAD_REQUEST', 'args 必须是数组、kwargs 必须是对象'), 200
            sec_ctx = sec_direct() if lib_key in ('sec_edgar_downloader', 'edgar') else contextlib.nullcontext()
            with sec_ctx:
                result = fn(*args, **kwargs)
            if hasattr(result, 'to_json'):
                payload = {'rows': rows_of(result)}
            elif isinstance(result, (list, tuple)):
                payload = {'rows': result}
            elif isinstance(result, dict):
                payload = {'value': result, 'rows': result.get('data') or result.get('rows') or []}
            else:
                payload = {'value': result}
            # 兜底：任何不可序列化的返回值降级成类型摘要，绝不把侧车打挂。
            try:
                json.dumps(payload, ensure_ascii=False)
            except (TypeError, ValueError):
                payload = {'value': {'type': type(result).__name__, 'repr': str(result)[:200]}}
            payload.update({'lib': lib_key, 'symbol': symbol, 'caliber': '通用白名单调用；参数来自能力清单，不做模拟值'})
            return ok(payload, method), 200
        except Exception as exc:  # noqa: BLE001
            # 通用能力调用的参数/上游错误是用户侧单次失败，不进全局冷却。
            return fail('CAPABILITY_ERROR', '{0}: {1}'.format(type(exc).__name__, exc)), 200

    return fail('BAD_REQUEST', '不允许的方法 {0}'.format(method)), 400


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # 日志走 stderr，不污染协议
        sys.stderr.write('[data-sidecar] ' + (fmt % args) + '\n')

    def _send(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split('?')[0] in ('/health', '/'):
            self._send(call('health', {})[0], 200)
            return
        self._send(fail('NOT_FOUND', self.path), 404)

    def do_POST(self):
        try:
            length = int(self.headers.get('Content-Length', '0'))
            raw = self.rfile.read(length)
            body = json.loads(raw.decode('utf-8'))
        except Exception:  # noqa: BLE001
            self._send(fail('BAD_REQUEST', '请求体不是合法 JSON'), 400)
            return
        method = body.get('method', '')
        params = body.get('params') or {}
        payload, status = call(method, params)
        self._send(payload, status)


def main():
    global DETECTED_PROXY
    DETECTED_PROXY = detect_proxy()
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--host', default='127.0.0.1')
    args = parser.parse_args()
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    sys.stderr.write('[data-sidecar] ready on http://{0}:{1}\n'.format(args.host, args.port))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
