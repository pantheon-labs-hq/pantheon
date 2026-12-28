@echo off
rem Shows that the passphrase opens the release key. It signs no release (tools\release-signing.md).
title Try the Pantheon release key
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Sign-Release.ps1" -Trial
echo.
pause
