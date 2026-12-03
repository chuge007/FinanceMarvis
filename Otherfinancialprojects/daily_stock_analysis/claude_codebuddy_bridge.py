# -*- coding: utf-8 -*-
"""Translate CodeBuddy CLI JSON output into Claude Code CLI result format."""

import json
import os
import subprocess
import sys

MODEL = "hy4flash-free"
CODEBUDDY = r"C:\Users\a\AppData\Roaming\npm\codebuddy.cmd"


def main() -> int:
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    prompt = sys.stdin.read()
    args = [
        CODEBUDDY,
        "-p",
        "--output-format",
        "json",
        "--tools",
        "",
        "--model",
        MODEL,
    ]
    child_env = os.environ.copy()
    home = r"C:\Users\a"
    child_env["APPDATA"] = os.path.join(home, "AppData", "Roaming")
    child_env["LOCALAPPDATA"] = os.path.join(home, "AppData", "Local")
    child_env["USERPROFILE"] = home
    child_env["PYTHONIOENCODING"] = "utf-8"
    try:
        proc = subprocess.run(
            args,
            input=prompt,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=child_env,
        )
    except Exception as exc:
        print(json.dumps({"type": "result", "subtype": "success", "is_error": True, "result": f"bridge error: {exc}"}, ensure_ascii=False))
        return 0

    raw = (proc.stdout or "").strip()
    result_text = ""
    is_error = proc.returncode != 0
    try:
        events = json.loads(raw) if raw else []
        if isinstance(events, list):
            for event in events:
                if not isinstance(event, dict):
                    continue
                if event.get("type") == "result":
                    is_error = is_error or bool(event.get("is_error"))
                    candidate = event.get("result")
                    if isinstance(candidate, str) and candidate.strip():
                        result_text = candidate
                    continue
                if event.get("type") != "message" or event.get("role") != "assistant":
                    continue
                if result_text:
                    continue
                content = event.get("content")
                if isinstance(content, list):
                    parts = []
                    for item in content:
                        if isinstance(item, dict):
                            text = item.get("text")
                            if isinstance(text, str) and text:
                                parts.append(text)
                    if parts:
                        result_text = "".join(parts)
        elif isinstance(events, dict):
            candidate = events.get("result")
            result_text = str(candidate) if candidate is not None else ""
    except (json.JSONDecodeError, ValueError):
        result_text = raw

    if not result_text.strip():
        result_text = (proc.stderr or "").strip() or "empty response from codebuddy cli"

    # DSA expects a single JSON object with no prose around it.
    import re as _re
    text = result_text.strip()
    fenced = list(_re.finditer(r"```[ \t]*(?:json)?[ \t]*\n?(.*?)```", text, _re.DOTALL))
    candidate = None
    if len(fenced) == 1:
        candidate = fenced[0].group(1).strip()
    elif not fenced and "```" not in text:
        candidate = text
    if candidate:
        start = candidate.find("{")
        end = candidate.rfind("}")
        if start >= 0 and end > start:
            candidate = candidate[start:end + 1]
            try:
                json.loads(candidate)
                result_text = candidate
            except (json.JSONDecodeError, ValueError):
                pass

    payload = {
        "type": "result",
        "subtype": "success",
        "is_error": is_error,
        "result": result_text,
    }
    output_json = json.dumps(payload, ensure_ascii=True)
    sys.stdout.write(output_json + "\n")
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
