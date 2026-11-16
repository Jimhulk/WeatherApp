@echo off
title World Weather - close this window to stop the server
cd /d "%~dp0"

rem Find Python 3 ("python" may be the Microsoft Store stub, so test it actually runs)
set "PY="
python --version >nul 2>&1 && set "PY=python"
if not defined PY py -3 --version >nul 2>&1 && set "PY=py -3"
if not defined PY (
  echo Python 3 was not found. Install it from https://www.python.org/downloads/
  echo and tick "Add python.exe to PATH" during setup.
  pause
  exit /b 1
)

%PY% serve.py
if errorlevel 1 pause
