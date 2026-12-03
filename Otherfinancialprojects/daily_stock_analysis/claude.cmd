@echo off
setlocal
set "BRIDGE_PY=%~dp0claude_codebuddy_bridge.py"
set "PYTHONIOENCODING=utf-8"
if "%APPDATA%"=="" set "APPDATA=%USERPROFILE%\AppData\Roaming"
if "%LOCALAPPDATA%"=="" set "LOCALAPPDATA=%USERPROFILE%\AppData\Local"
if "%USERPROFILE%"=="" set "USERPROFILE=%HOMEDRIVE%%HOMEPATH%"
if exist "C:\Users\a\AppData\Local\Programs\Python\Python311\python.exe" (
  "C:\Users\a\AppData\Local\Programs\Python\Python311\python.exe" "%BRIDGE_PY%" %*
) else (
  python "%BRIDGE_PY%" %*
)
endlocal
