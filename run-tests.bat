@echo off
title World Weather - tests
cd /d "%~dp0"

rem Find Python 3 ("python" may be the Microsoft Store stub, so test it actually runs)
set "PY="
python --version >nul 2>&1 && set "PY=python"
if not defined PY py -3 --version >nul 2>&1 && set "PY=py -3"
if not defined PY (
  echo Python 3 was not found. Install it from https://www.python.org/downloads/
  pause
  exit /b 1
)

rem Quick checks by default; pass e.g. --live or --all to run more.
%PY% tests\run_tests.py %*
echo.
pause
