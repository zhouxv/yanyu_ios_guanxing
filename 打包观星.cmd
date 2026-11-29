@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not exist ".venv\Scripts\python.exe" (
    echo Project Python is missing: .venv\Scripts\python.exe
    echo Run: py -3.11 -m venv .venv
    echo Then run: .venv\Scripts\python.exe -m pip install -r requirements-desktop.txt
    goto :failed
)

".venv\Scripts\python.exe" -c "import PyInstaller" >nul 2>&1
if errorlevel 1 (
    echo PyInstaller is missing from the project environment.
    echo Run: .venv\Scripts\python.exe -m pip install -r requirements-desktop.txt
    goto :failed
)

rem Keep unrelated Qt, ICU and OpenSSL DLLs out of the executable.
set "BUILD_NODE_DIR="
for /f "delims=" %%N in ('where.exe node.exe 2^>nul') do if not defined BUILD_NODE_DIR set "BUILD_NODE_DIR=%%~dpN"
if not defined BUILD_NODE_DIR (
    echo Node.js is needed to bundle the AWASH runtime.
    echo Install Node.js 22 or newer and add node.exe to PATH.
    goto :failed
)
set "BUILD_PYTHON_ROOT="
for /f "delims=" %%P in ('.venv\Scripts\python.exe -c "import sys; print(sys.base_prefix)"') do set "BUILD_PYTHON_ROOT=%%P"
if not defined BUILD_PYTHON_ROOT goto :failed
set "PATH=%CD%\.venv\Scripts;%BUILD_PYTHON_ROOT%;%BUILD_PYTHON_ROOT%\DLLs;%BUILD_NODE_DIR%;%SystemRoot%\System32;%SystemRoot%"
".venv\Scripts\python.exe" -m PyInstaller --noconfirm --workpath build\packaged-windows iosGuanxing.spec
if errorlevel 1 goto :failed
echo Built "%CD%\dist\iosGuanxing.exe"
exit /b 0

:failed
echo Build failed.
pause
exit /b 1
