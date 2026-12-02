#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
全量接口盘点探针 v1

职责：对 Github/ 下的金融数据项目，逐库调用公开接口，记录：
  - 接口名 / 签名 / 是否需要参数
  - 是否能无参调用成功
  - 返回数据条数（DataFrame 行数 / list 长度 / dict 键数）
  - 字段列表（前 20 个）
  - 错误类型与原因（限流/缺 Key/网络/接口变更）

纪律：
  - 每个接口最多调用一次，失败不重试（避免烧配额/封 IP）
  - 全局限速：每次调用间隔 --delay 秒（默认 1.0）
  - 单接口超时 --timeout 秒（默认 20）
  - 返回体只统计形状，不落原始数据（避免 TB 级存储）
  - 结果写 JSONL，可断点续跑

用法：
  python scripts/probe_all_interfaces.py --projects akshare,fredapi --max-per-project 50
  python scripts/probe_all_interfaces.py --all --delay 1.5 --out docs/接口盘点报告.jsonl
"""
from __future__ import annotations

import argparse
import ast
import concurrent.futures
import importlib
import inspect
import json
import os
import signal
import sys
import time
import traceback
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GH = ROOT / 'Github'

# 项目 → 模块名（能 import 的才做动态探针；纯 Skill 文档项目只做静态盘点）
MODULE_MAP = {
    'akshare': 'akshare',
    'tushare': 'tushare',
    'baostock': 'baostock',
    'efinance': 'efinance',
    'adata': 'adata',
    'mootdx': 'mootdx',
    'pytdx': 'pytdx',
    'yfinance': 'yfinance',
    'yahooquery': 'yahooquery',
    'pandas-datareader': 'pandas_datareader',
    'sec-edgar-downloader': 'sec_edgar_downloader',
    'edgartools': 'edgartools',
    'alpha_vantage': 'alpha_vantage',
    'fmpsdk': 'fmpsdk',
    'twelvedata-python': 'twelvedata',
    'finnhub-python': 'finnhub',
    'polygon-api-client': 'polygon',
    'tiingo-python': 'tiingo',
    'simfin': 'simfin',
    'data-link-python': 'nasdaqdatalink',
    'ccxt': 'ccxt',
    'freqtrade': 'freqtrade',
    'fredapi': 'fredapi',
    'wbgapi': 'wbgapi',
    'pysdmx': 'pysdmx',
    'pytrends': 'pytrends',
    'FinNews': 'FinNews',
}

# 这些项目的公开函数大多是通用工具/框架内部方法，不是取数 API，动态调用意义低
SKIP_DYNAMIC = {'freqtrade', 'pysdmx', 'ccxt', 'polygon-api-client', 'edgartools'}

# 需要 Key 的项目（无 Key 时探针会全部失败，仍记录原因）
NEEDS_KEY = {
    'tushare', 'alpha_vantage', 'fmpsdk', 'twelvedata-python', 'finnhub-python',
    'polygon-api-client', 'tiingo-python', 'simfin', 'data-link-python',
}


def count_shape(result):
    """统计返回值的形状：条数 + 字段名。"""
    if result is None:
        return 0, []
    if hasattr(result, 'shape') and hasattr(result, 'columns'):  # pandas DataFrame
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
        return len(result), [str(k) for k in list(result.keys())[:20]]
    if hasattr(result, '__len__'):
        try:
            return len(result), []
        except Exception:
            return 0, []
    return 1, []


def static_scan(project: str):
    """静态扫描：读源码 AST，列出所有公开函数及签名。"""
    pdir = GH / project
    if not pdir.is_dir():
        return []
    out = []
    # 跳过示例/工具/测试目录：那里的 main/demo 函数不是数据接口
    SKIP_DIR_PARTS = ('example', 'demo', 'test', 'doc', 'script', 'util', 'benchmark', 'sample', '__pycache__', '.git')
    SKIP_FILES = {'setup.py', '__main__.py', 'conftest.py'}
    for root, dirs, files in os.walk(pdir):
        dirs[:] = [d for d in dirs if d not in ('.git', '__pycache__', 'tests', 'test', 'docs', 'examples', '.venv', 'venv', 'node_modules')
                   and not any(part in d.lower() for part in SKIP_DIR_PARTS)]
        for fn in files:
            if not fn.endswith('.py') or fn in SKIP_FILES:
                continue
            fp = Path(root) / fn
            try:
                tree = ast.parse(fp.read_text(encoding='utf-8', errors='ignore'))
            except Exception:
                continue
            rel = str(fp.relative_to(pdir)).replace('\\', '/')
            if any(part in rel.lower() for part in SKIP_DIR_PARTS):
                continue
            for node in tree.body:
                if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and not node.name.startswith('_'):
                    args = [a.arg for a in node.args.args if a.arg != 'self']
                    defaults = len(node.args.defaults)
                    required = len(args) - defaults
                    out.append({
                        'name': node.name,
                        'file': rel,
                        'line': node.lineno,
                        'args': args[:8],
                        'required_args': max(0, required),
                        'async': isinstance(node, ast.AsyncFunctionDef),
                        'kind': 'function',
                    })
                elif isinstance(node, ast.ClassDef) and not node.name.startswith('_'):
                    for sub in node.body:
                        if isinstance(sub, (ast.FunctionDef, ast.AsyncFunctionDef)) and not sub.name.startswith('_'):
                            args = [a.arg for a in sub.args.args if a.arg not in ('self', 'cls')]
                            defaults = len(sub.args.defaults)
                            required = len(args) - defaults
                            out.append({
                                'name': f'{node.name}.{sub.name}',
                                'file': rel,
                                'line': sub.lineno,
                                'args': args[:8],
                                'required_args': max(0, required),
                                'async': isinstance(sub, ast.AsyncFunctionDef),
                                'kind': 'method',
                            })
    return out


def classify_error(exc):
    text = f'{type(exc).__name__}: {exc}'.lower()
    if any(k in text for k in ('401', '403', 'unauthorized', 'api key', 'token', 'invalid key')):
        return 'AUTH_REQUIRED'
    if any(k in text for k in ('429', 'rate limit', 'too many requests')):
        return 'RATE_LIMIT'
    if any(k in text for k in ('timeout', 'timed out')):
        return 'TIMEOUT'
    if any(k in text for k in ('connection', 'network', 'dns', 'unreachable', 'resolve')):
        return 'NETWORK'
    if any(k in text for k in ('missing', 'required positional', 'argument')):
        return 'NEEDS_PARAMS'
    if any(k in text for k in ('not found', '404', 'deprecated', 'removed')):
        return 'API_CHANGED'
    return 'OTHER'


def dynamic_probe_one(module_name, func_name, timeout, delay):
    """动态调用单个函数（无参），统计返回形状。"""
    time.sleep(delay)
    try:
        mod = importlib.import_module(module_name)
        target = mod
        for part in func_name.split('.'):
            target = getattr(target, part)
        if not callable(target):
            return {'ok': False, 'error': 'NOT_CALLABLE', 'rows': 0, 'fields': []}
        if inspect.isclass(target):
            return {'ok': False, 'error': 'IS_CLASS', 'rows': 0, 'fields': []}
        sig = inspect.signature(target)
        required = [p for p in sig.parameters.values()
                    if p.default is inspect.Parameter.empty
                    and p.kind in (inspect.Parameter.POSITIONAL_OR_KEYWORD, inspect.Parameter.POSITIONAL_ONLY)]
        if required:
            return {'ok': False, 'error': 'NEEDS_PARAMS', 'rows': 0,
                    'fields': [p.name for p in required[:8]]}

        # 用线程池做超时控制（Python 无法安全强杀线程，这里只做「等待超时」而非「中断」）
        result_holder = {}

        def worker():
            try:
                result_holder['value'] = target()
            except BaseException as e:
                result_holder['error'] = e

        t = concurrent.futures.ThreadPoolExecutor(max_workers=1)
        fut = t.submit(worker)
        try:
            fut.result(timeout=timeout)
        except concurrent.futures.TimeoutError:
            return {'ok': False, 'error': 'TIMEOUT', 'rows': 0, 'fields': []}
        finally:
            t.shutdown(wait=False)

        if 'error' in result_holder:
            e = result_holder['error']
            return {'ok': False, 'error': classify_error(e), 'message': str(e)[:300], 'rows': 0, 'fields': []}
        rows, fields = count_shape(result_holder.get('value'))
        return {'ok': True, 'rows': rows, 'fields': fields}
    except BaseException as e:
        return {'ok': False, 'error': classify_error(e), 'message': str(e)[:300], 'rows': 0, 'fields': []}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--all', action='store_true', help='盘点全部项目')
    ap.add_argument('--projects', help='逗号分隔的项目名')
    ap.add_argument('--max-per-project', type=int, default=30, help='每项目最多动态调用的接口数')
    ap.add_argument('--delay', type=float, default=1.0, help='每次调用间隔秒')
    ap.add_argument('--timeout', type=int, default=20, help='单接口超时秒')
    ap.add_argument('--static-only', action='store_true', help='只做静态扫描，不调用接口')
    ap.add_argument('--out', default=str(ROOT / 'docs' / '接口盘点报告.jsonl'))
    ap.add_argument('--summary', default=str(ROOT / 'docs' / '接口盘点汇总.json'))
    args = ap.parseArgs() if False else ap.parse_args()

    if args.all:
        projects = [p for p in MODULE_MAP]
    elif args.projects:
        projects = [p.strip() for p in args.projects.split(',') if p.strip()]
    else:
        ap.error('需要 --all 或 --projects')

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    summary = {
        'started_at': datetime.now().isoformat(),
        'python': sys.version,
        'projects': {},
    }

    with out_path.open('a', encoding='utf-8') as f:
        for project in projects:
            funcs = static_scan(project)
            module = MODULE_MAP.get(project)
            stat = {
                'static_functions': len(funcs),
                'dynamic_attempted': 0,
                'dynamic_ok': 0,
                'dynamic_failed': 0,
                'total_rows': 0,
                'errors': {},
                'importable': False,
            }
            print(f'[{project}] 静态函数 {len(funcs)}', flush=True)

            if module and not args.static_only and project not in SKIP_DYNAMIC:
                try:
                    importlib.import_module(module)
                    stat['importable'] = True
                except BaseException as e:
                    stat['import_error'] = classify_error(e)
                    stat['import_message'] = str(e)[:300]

            if stat['importable'] and not args.static_only:
                # 优先调用 required_args=0 的函数，避免大量 NEEDS_PARAMS
                candidates = [x for x in funcs if x['required_args'] == 0 and not x['async']]
                candidates = candidates[: args.max_per_project]
                for item in candidates:
                    res = dynamic_probe_one(module, item['name'], args.timeout, args.delay)
                    stat['dynamic_attempted'] += 1
                    if res['ok']:
                        stat['dynamic_ok'] += 1
                        stat['total_rows'] += res['rows']
                    else:
                        stat['dynamic_failed'] += 1
                        err = res['error']
                        stat['errors'][err] = stat['errors'].get(err, 0) + 1
                    rec = {
                        'ts': datetime.now().isoformat(),
                        'project': project,
                        'interface': item['name'],
                        'file': item['file'],
                        'result': res,
                    }
                    f.write(json.dumps(rec, ensure_ascii=False) + '\n')
                    f.flush()
                    flag = 'OK' if res['ok'] else res['error']
                    print(f'  {item["name"]:45s} {flag:15s} rows={res.get("rows", 0)}', flush=True)
            else:
                # 静态模式：把函数清单写入 JSONL
                for item in funcs[: args.max_per_project * 3]:
                    rec = {
                        'ts': datetime.now().isoformat(),
                        'project': project,
                        'interface': item['name'],
                        'file': item['file'],
                        'result': {'ok': None, 'error': 'STATIC_ONLY', 'rows': 0,
                                   'args': item['args'], 'required_args': item['required_args']},
                    }
                    f.write(json.dumps(rec, ensure_ascii=False) + '\n')
                f.flush()

            summary['projects'][project] = stat
            print(f'  => 静态 {stat["static_functions"]}, 动态成功 {stat["dynamic_ok"]}/{stat["dynamic_attempted"]}, 累计行数 {stat["total_rows"]}', flush=True)

    summary['finished_at'] = datetime.now().isoformat()
    Path(args.summary).write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8'
    )
    print(f'\n汇总: {args.summary}\n明细: {args.out}')


if __name__ == '__main__':
    main()
