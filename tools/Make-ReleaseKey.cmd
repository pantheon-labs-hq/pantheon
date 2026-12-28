@echo off
rem Makes the keys Pantheon's releases are signed with, step by step. For the maintainer alone (tools\release-signing.md).
title Pantheon release keys
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0New-ReleaseKey.ps1" -Guide
echo.
pause
