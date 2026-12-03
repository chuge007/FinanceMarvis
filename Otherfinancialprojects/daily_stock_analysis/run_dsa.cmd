@echo off
setlocal
set "PROJ=%~dp0"
set "PATH=%PROJ%;%PATH%"
"%PROJ%.venv\Scripts\python.exe" "%PROJ%main.py" %*
endlocal
