@echo off
rem Removes Pantheon from this PC. It asks first what to keep, and changes nothing before you answer.
title Remove Pantheon
cd /d "%SystemRoot%" & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0helper\Uninstall-Pantheon.ps1" & pause & exit
