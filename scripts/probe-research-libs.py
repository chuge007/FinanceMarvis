"""验证隔离目录中的研究框架能否导入。"""
import importlib

MODS = ["backtrader", "empyrical", "pyfolio", "vectorbt", "rqalpha", "vnpy", "freqtrade", "openbb"]

for name in MODS:
    try:
        module = importlib.import_module(name)
        print(f"{name}\tOK\t{getattr(module, '__version__', '')}")
    except Exception as exc:  # noqa: BLE001
        print(f"{name}\tFAIL\t{type(exc).__name__}: {str(exc)[:180]}")
