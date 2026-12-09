@echo off
setlocal EnableExtensions EnableDelayedExpansion

echo ==================================================
echo   AltDownloader Companion Setup (yt-dlp + ffmpeg)
echo   Built by Jall Fiel
echo ==================================================
echo.

set "COMP_DIR=%~dp0"
if "%COMP_DIR:~-1%"=="\" set "COMP_DIR=%COMP_DIR:~0,-1%"
set "HOST_PY=%COMP_DIR%\altdownloader_host.py"
set "RUN_BAT=%COMP_DIR%\run_host.bat"
set "MANIFEST_JSON=%COMP_DIR%\com.jallfiel.altdownloader.json"
set "EXT_ID=efdmibndkljnhiphbdafeidabpaoahnn"

if /I "%~1"=="--id" (
  if not "%~2"=="" set "EXT_ID=%~2"
)

:: 1. Locate a real Python 3.8+ (skipping Microsoft Store WindowsApps stub)
call :FindPython
if not defined PYTHON_EXE (
  echo [INFO] Python 3 not found. Attempting automatic install via winget...
  where winget >nul 2>&1
  if %ERRORLEVEL%==0 (
    winget install --id Python.Python.3.12 -e --accept-source-agreements --accept-package-agreements
    call :FindPython
  )
)

if not defined PYTHON_EXE (
  echo [ERROR] Python 3.8+ was not found on PATH.
  echo Please install Python 3 from https://www.python.org/downloads/ (check "Add python.exe to PATH")
  echo and double-click this script again.
  pause
  exit /b 1
)
echo [OK] Python: "%PYTHON_EXE%"

:: 2. Check / auto-install yt-dlp
set "YTDLP_READY="
where yt-dlp >nul 2>&1 && set "YTDLP_READY=1"
if not defined YTDLP_READY (
  if exist "%COMP_DIR%\bin\yt-dlp.exe" set "YTDLP_READY=1"
)
if not defined YTDLP_READY (
  "%PYTHON_EXE%" -m yt_dlp --version >nul 2>&1 && set "YTDLP_READY=1"
)

if not defined YTDLP_READY (
  echo [INFO] Installing yt-dlp via pip...
  "%PYTHON_EXE%" -m pip install -U yt-dlp
  if %ERRORLEVEL% NEQ 0 (
    echo [WARN] pip install failed. Downloading standalone yt-dlp.exe...
    if not exist "%COMP_DIR%\bin" mkdir "%COMP_DIR%\bin"
    powershell -NoProfile -Command "Invoke-WebRequest -Uri 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' -OutFile '%COMP_DIR%\bin\yt-dlp.exe'"
  )
) else (
  echo [OK] yt-dlp found. Upgrading if installed via pip...
  "%PYTHON_EXE%" -m pip show yt-dlp >nul 2>&1 && "%PYTHON_EXE%" -m pip install -U yt-dlp >nul 2>&1
)
echo [OK] yt-dlp ready.

:: 3. Check / auto-install ffmpeg (for MP4/MP3/WAV/OGG merging and transcoding)
set "FFMPEG_READY="
where ffmpeg >nul 2>&1 && set "FFMPEG_READY=1"
if not defined FFMPEG_READY if exist "%COMP_DIR%\bin\ffmpeg.exe" set "FFMPEG_READY=1"
if not defined FFMPEG_READY if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe" set "FFMPEG_READY=1"
if not defined FFMPEG_READY if exist "C:\ffmpeg\bin\ffmpeg.exe" set "FFMPEG_READY=1"

if not defined FFMPEG_READY (
  echo [INFO] ffmpeg not found. Attempting automatic install via winget...
  where winget >nul 2>&1
  if %ERRORLEVEL%==0 (
    winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
  ) else (
    echo [TIP] Install ffmpeg later for full MP4/MP3/WAV/OGG conversion:
    echo       winget install Gyan.FFmpeg
  )
) else (
  echo [OK] ffmpeg found.
)

:: 4. Create run_host.bat launcher
(
  echo @echo off
  echo "%PYTHON_EXE%" -u "%HOST_PY%" %%*
) > "%RUN_BAT%"

:: 5. Write Native Messaging manifest JSON safely using sys.argv
"%PYTHON_EXE%" -c "import json, pathlib, sys; pathlib.Path(sys.argv[1]).write_text(json.dumps({'name': 'com.jallfiel.altdownloader', 'description': 'AltDownloader Native Messaging Companion', 'path': sys.argv[2], 'type': 'stdio', 'allowed_origins': [f'chrome-extension://{sys.argv[3]}/']}, indent=2), encoding='utf-8')" "%MANIFEST_JSON%" "%RUN_BAT%" "%EXT_ID%"
if %ERRORLEVEL% NEQ 0 (
  echo [ERROR] Failed to write Native Messaging manifest JSON.
  pause
  exit /b 1
)

:: 6. Register Native Messaging host for Chrome, Edge, and Brave (HKCU, no admin needed)
reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.jallfiel.altdownloader" /ve /t REG_SZ /d "%MANIFEST_JSON%" /f >nul
reg add "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.jallfiel.altdownloader" /ve /t REG_SZ /d "%MANIFEST_JSON%" /f >nul
reg add "HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.jallfiel.altdownloader" /ve /t REG_SZ /d "%MANIFEST_JSON%" /f >nul

echo.
echo [OK] Registered Native Messaging Host: com.jallfiel.altdownloader
echo [OK] Extension ID: %EXT_ID%
echo.

:: 7. Self-test framed ping
"%PYTHON_EXE%" -c "import struct, subprocess, json, sys; proc = subprocess.Popen([sys.argv[1]], stdin=subprocess.PIPE, stdout=subprocess.PIPE); msg = json.dumps({'action':'ping','requestId':'setup-test'}).encode(); proc.stdin.write(struct.pack('<I', len(msg)) + msg); proc.stdin.flush(); raw_len = proc.stdout.read(4); l = struct.unpack('<I', raw_len)[0]; print('[TEST]', proc.stdout.read(l).decode()); proc.terminate()" "%RUN_BAT%"

echo.
echo Setup complete! Switch back to Chrome — AltDownloader will auto-detect the companion.
pause
exit /b 0

:FindPython
set "PYTHON_EXE="
for /f "delims=" %%P in ('where python 2^>nul') do (
  if not defined PYTHON_EXE (
    echo "%%P" | findstr /I "WindowsApps" >nul
    if errorlevel 1 (
      "%%P" -c "import sys; assert sys.version_info >= (3,8)" >nul 2>&1
      if !ERRORLEVEL!==0 set "PYTHON_EXE=%%P"
    )
  )
)
if not defined PYTHON_EXE (
  for /f "delims=" %%P in ('py -3 -c "import sys; print(sys.executable)" 2^>nul') do (
    if not defined PYTHON_EXE (
      "%%P" -c "import sys; assert sys.version_info >= (3,8)" >nul 2>&1
      if !ERRORLEVEL!==0 set "PYTHON_EXE=%%P"
    )
  )
)
for %%D in (313 312 311 310 39) do (
  if not defined PYTHON_EXE if exist "%LOCALAPPDATA%\Programs\Python\Python%%D\python.exe" (
    "%LOCALAPPDATA%\Programs\Python\Python%%D\python.exe" -c "import sys; assert sys.version_info >= (3,8)" >nul 2>&1
    if !ERRORLEVEL!==0 set "PYTHON_EXE=%LOCALAPPDATA%\Programs\Python\Python%%D\python.exe"
  )
)
goto :eof
