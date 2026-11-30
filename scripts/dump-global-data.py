# -*- coding: utf-8 -*-
"""全量打印 9 个全球市场项目的真实返回数据（Python 侧）。

输出 JSON 数组；每项含 name / ok / ms / data 或 error。
只调用公开数据接口，不伪造；SEC 强制直连，其他出海源走本机代理。
"""
import contextlib
import json
import os
import time
import warnings

warnings.filterwarnings('ignore')


@contextlib.contextmanager
def sec_direct_env():
    saved = {}
    for key in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
        if key in os.environ:
            saved[key] = os.environ.pop(key)
    try:
        yield
    finally:
        for key, value in saved.items():
            os.environ[key] = value


def rows(frame, limit=None):
    if frame is None:
        return []
    if hasattr(frame, "empty") and frame.empty:
        return []
    if limit:
        frame = frame.head(limit)
    if hasattr(frame, "reset_index"):
        frame = frame.reset_index()
    try:
        return json.loads(frame.to_json(orient="records", date_format="iso", force_ascii=False))
    except Exception:
        return json.loads(frame.astype(str).to_json(orient="records", force_ascii=False))


def jsonable(value):
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    if isinstance(value, dict):
        return {str(k): jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [jsonable(v) for v in value]
    if hasattr(value, 'to_dict'):
        return jsonable(value.to_dict())
    if hasattr(value, '__dict__'):
        return {k: jsonable(v) for k, v in vars(value).items() if not k.startswith('_')}
    return str(value)


def run(name, fn, limit=None):
    started = time.time()
    try:
        value = fn()
        if hasattr(value, "to_json"):
            value = rows(value, limit)
        return {"name": name, "ok": True, "ms": int((time.time() - started) * 1000), "data": jsonable(value)}
    except Exception as exc:  # noqa: BLE001
        return {"name": name, "ok": False, "ms": int((time.time() - started) * 1000),
                "error": f"{type(exc).__name__}: {str(exc)[:300]}"}


def yf_history(symbol, period="1mo"):
    import yfinance as yf
    return rows(yf.Ticker(symbol).history(period=period, interval="1d"))


def yf_attr(symbol, attr, limit=5):
    import yfinance as yf
    value = getattr(yf.Ticker(symbol), attr)
    return rows(value, limit) if hasattr(value, "to_json") else value


def yf_options(symbol):
    import yfinance as yf
    ticker = yf.Ticker(symbol)
    expiry = list(ticker.options or [])[:1]
    if not expiry:
        return {"expiries": []}
    chain = ticker.option_chain(expiry[0])
    return {"expiry": expiry[0],
            "calls": rows(chain.calls, 5), "puts": rows(chain.puts, 5)}


def pdr_fred(series, start="2025-01-01"):
    import pandas_datareader as pdr
    return rows(pdr.DataReader(series, "fred", start=start))


def pdr_ff(name="F-F_Research_Data_Factors", start="2025-01-01"):
    import pandas_datareader as pdr
    data = pdr.DataReader(name, "famafrench", start=start)
    frame = next(iter(data.values())) if isinstance(data, dict) else data
    return rows(frame, 12)


def yq_attr(symbol, attr, limit=5):
    from yahooquery import Ticker
    value = getattr(Ticker(symbol), attr)
    if hasattr(value, "to_json"):
        return rows(value, limit)
    if isinstance(value, dict):
        raw = value.get(symbol, value)
        if hasattr(raw, "to_json"):
            return rows(raw, limit)
        if isinstance(raw, dict):
            return dict(list(raw.items())[:30])
    return value


def yq_search(query):
    from yahooquery import search
    result = search(query)
    return {k: (v[:5] if isinstance(v, list) else v) for k, v in list(result.items())[:6]}


def edgar_filings(form, year=2026, limit=5):
    from edgar import Company, set_identity
    from edgar.httpclient import HTTP_MGR
    set_identity(os.environ.get("EDGAR_IDENTITY", "Marvis Local Research clilichu99@gmail.com"))
    with sec_direct_env():
        HTTP_MGR.proxy = None
        HTTP_MGR._client = None
        filings = Company("AAPL").get_filings(form=form, year=year)
        out = []
        for item in list(filings)[:limit]:
            out.append({"form": getattr(item, "form", None),
                        "filingDate": str(getattr(item, "filing_date", "")),
                        "reportDate": str(getattr(item, "report_date", "")),
                        "accession": getattr(item, "accession_number", None)})
    return out


def sec_download(form, limit=1):
    import tempfile
    from sec_edgar_downloader import Downloader
    with sec_direct_env(), tempfile.TemporaryDirectory(prefix="marvis-edgar-") as folder:
        d = Downloader("Marvis Local Research", "clilichu99@gmail.com", download_folder=folder)
        count = d.get(form, "AAPL", limit=limit)
    return {"downloaded": count, "form": form, "ticker": "AAPL"}


def openbb_import():
    import openbb
    return {"version": getattr(openbb, "__version__", "unknown")}


def main():
    proxy = os.environ.get("MARVIS_PROBE_PROXY", "http://127.0.0.1:7897")
    if proxy:
        os.environ["HTTPS_PROXY"] = proxy
        os.environ["HTTP_PROXY"] = proxy
    tests = [
        ("yfinance.history.SPY", lambda: yf_history("SPY")),
        ("yfinance.history.QQQ", lambda: yf_history("QQQ")),
        ("yfinance.index.GSPC", lambda: yf_history("^GSPC")),
        ("yfinance.info.AAPL", lambda: yf_attr("AAPL", "info")),
        ("yfinance.fast_info.AAPL", lambda: yf_attr("AAPL", "fast_info")),
        ("yfinance.financials.AAPL", lambda: yf_attr("AAPL", "financials", 5)),
        ("yfinance.balance_sheet.AAPL", lambda: yf_attr("AAPL", "balance_sheet", 5)),
        ("yfinance.cashflow.AAPL", lambda: yf_attr("AAPL", "cashflow", 5)),
        ("yfinance.recommendations.AAPL", lambda: yf_attr("AAPL", "recommendations", 5)),
        ("yfinance.options.AAPL", lambda: yf_options("AAPL")),
        ("pandas_reader.fred.CPIAUCSL", lambda: pdr_fred("CPIAUCSL")),
        ("pandas_reader.fred.DGS10", lambda: pdr_fred("DGS10")),
        ("pandas_reader.fred.UNRATE", lambda: pdr_fred("UNRATE")),
        ("pandas_reader.famafrench", lambda: pdr_ff()),
        ("yahooquery.history.AAPL", lambda: yq_attr("AAPL", "history")),
        ("yahooquery.financial_data.AAPL", lambda: yq_attr("AAPL", "financial_data")),
        ("yahooquery.all_financial_data.AAPL", lambda: yq_attr("AAPL", "all_financial_data")),
        ("yahooquery.asset_profile.AAPL", lambda: yq_attr("AAPL", "asset_profile")),
        ("yahooquery.earnings.AAPL", lambda: yq_attr("AAPL", "earnings")),
        ("yahooquery.search.AAPL", lambda: yq_search("AAPL")),
        ("edgartools.filings.10-K", lambda: edgar_filings("10-K")),
        ("edgartools.filings.10-Q", lambda: edgar_filings("10-Q")),
        ("edgartools.filings.8-K", lambda: edgar_filings("8-K")),
        ("sec-edgar-downloader.10-K", lambda: sec_download("10-K")),
        ("sec-edgar-downloader.10-Q", lambda: sec_download("10-Q")),
        ("openbb.import", openbb_import),
    ]
    print(json.dumps([run(name, fn) for name, fn in tests], ensure_ascii=False))


if __name__ == "__main__":
    main()
