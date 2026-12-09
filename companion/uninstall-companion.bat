@echo off
setlocal
reg delete "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.jallfiel.altdownloader" /f >nul 2>&1
reg delete "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.jallfiel.altdownloader" /f >nul 2>&1
reg delete "HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.jallfiel.altdownloader" /f >nul 2>&1
if exist "%~dp0run_host.bat" del /q "%~dp0run_host.bat"
if exist "%~dp0com.jallfiel.altdownloader.json" del /q "%~dp0com.jallfiel.altdownloader.json"
echo [OK] AltDownloader companion unregistered.
pause
