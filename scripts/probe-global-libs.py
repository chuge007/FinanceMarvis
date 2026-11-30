"""真实探测 9 个全球市场数据项目的代表能力。

只调用公开接口，不使用模拟值；结果以 JSON 行输出，便于脚本汇总。
本项目自带 Python 3.12 在 runtime/python312/python.exe。
"""
import contextlib
import json
import os
import time


@contextlib.contextmanager
def sec_direct_env():
    """SEC 直连稳定；调用 EDGAR 时临时移除代理环境变量。"""
    saved = {}
    for key in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
        if key in os.environ:
            saved[key] = os.environ.pop(key)
    try:
        yield
    finally:
        for key, value in saved.items():
            os.environ[key] = value


def run(name, fn):
    started = time.time()
    try:
        value = fn()
        return {"name": name, "ok": True, "ms": int((time.time() - started) * 1000), "value": value}
    except Exception as exc:  # noqa: BLE001 - 诊断脚本需捕获所有上游异常
        return {
            "name": name,
            "ok": False,
            "ms": int((time.time() - started) * 1000),
            "error": f"{type(exc).__name__}: {str(exc)[:220]}",
        }


def yf_history():
    import yfinance as yf

    frame = yf.Ticker("SPY").history(period="1mo", interval="1d")
    return {
        "rows": len(frame),
        "last": str(frame.index[-1].date()) if len(frame) else None,
        "close": round(float(frame["Close"].iloc[-1]), 4) if len(frame) else None,
    }


def yf_info():
    import yfinance as yf

    info = yf.Ticker("AAPL").info
    return {"name": info.get("shortName"), "pe": info.get("trailingPE"), "marketCap": info.get("marketCap")}


def yf_index():
    import yfinance as yf

    frame = yf.Ticker("^GSPC").history(period="1mo", interval="1d")
    return {"rows": len(frame), "last": str(frame.index[-1].date()) if len(frame) else None}


def pdr_fred():
    import pandas_datareader as pdr

    frame = pdr.DataReader("CPIAUCSL", "fred", start="2025-01-01")
    return {"rows": len(frame), "last": str(frame.index[-1].date()), "value": round(float(frame.iloc[-1, 0]), 4)}


def pdr_famafrench():
    import pandas_datareader as pdr

    frame = pdr.DataReader("F-F_Research_Data_Factors", "famafrench", start="2025-01-01")[0]
    return {"rows": len(frame), "last": str(frame.index[-1]), "columns": list(frame.columns)[:4]}


def yq_history():
    from yahooquery import Ticker

    frame = Ticker("AAPL").history(period="1mo", interval="1d")
    last = frame.index[-1] if len(frame) else None
    # yahooquery 返回 MultiIndex(symbol, date)，date 已经是 datetime.date
    last_date = last[1] if isinstance(last, tuple) else getattr(last, "date", lambda: last)()
    return {"rows": len(frame), "last": str(last_date) if last_date else None}


def yq_fundamentals():
    from yahooquery import Ticker

    data = Ticker("AAPL").financial_data
    value = data.get("AAPL") if isinstance(data, dict) else data
    return {"keys": len(value) if hasattr(value, "__len__") else 0, "sample": list(value)[:6] if hasattr(value, "__iter__") else ""}


def edgar_company():
    from edgar import Company

    identity = os.environ.get("EDGAR_IDENTITY", "Marvis Local Research clilichu99@gmail.com")
    try:
        from edgar import set_identity

        set_identity(identity)
    except Exception:
        pass
    with sec_direct_env():
        from edgar.httpclient import HTTP_MGR

        HTTP_MGR.proxy = None
        HTTP_MGR._client = None
        filings = Company("AAPL").get_filings(form="10-K", year=2026)
    return {"type": type(filings).__name__, "count": len(filings)}


def sec_downloader_api():
    import tempfile

    from sec_edgar_downloader import Downloader

    with sec_direct_env(), tempfile.TemporaryDirectory(prefix="marvis-edgar-") as folder:
        downloader = Downloader("Marvis Local Research", "clilichu99@gmail.com", download_folder=folder)
        count = downloader.get("10-K", "AAPL", limit=1)
    return {"downloaded": count, "form": "10-K", "ticker": "AAPL"}


def openbb_import():
    import openbb

    return {"version": getattr(openbb, "__version__", "unknown")}


TESTS = [
    ("yfinance.history", yf_history),
    ("yfinance.info", yf_info),
    ("yfinance.index", yf_index),
    ("pandas_reader.fred", pdr_fred),
    ("pandas_reader.famafrench", pdr_famafrench),
    ("yahooquery.history", yq_history),
    ("yahooquery.fundamentals", yq_fundamentals),
    ("edgartools.filings", edgar_company),
    ("sec-edgar-downloader.api", sec_downloader_api),
    ("openbb.import", openbb_import),
]


def main():
    results = [run(name, fn) for name, fn in TESTS]
    print(json.dumps(results, ensure_ascii=False))


if __name__ == "__main__":
    main()
