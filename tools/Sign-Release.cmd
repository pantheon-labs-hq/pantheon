@echo off
rem Signs the release that was just built. For the maintainer alone (tools\release-signing.md).
title Sign a Pantheon release
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Sign-Release.ps1"
echo.
pause
