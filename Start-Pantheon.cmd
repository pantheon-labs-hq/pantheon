@echo off
rem Starts Pantheon in a window of its own, or in your browser.
title Pantheon
if not exist "%~dp0helper\Start-Pantheon.ps1" goto alone
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0helper\Start-Pantheon.ps1"
rem 3: Pantheon said above why it could not start.
if %errorlevel% equ 3 if not defined PANTHEON_QUIET_START pause
exit /b
rem A copy replaced while it runs goes on below this line...............
exit /b
rem Windows reads this file by its place in it, and the part above fills the 440 bytes the file had before 2026-12-27.
rem Closing the window of Pantheon quits it, unless Settings keeps it running in the background.
rem In the browser it keeps running with an icon near the clock, and Quit Pantheon there stops it.
exit /b
:alone
rem Double-clicked inside the zip, Windows unpacks this one file alone, and this window closed at once.
echo.
echo   Pantheon can't start from here: its other files are not beside this one.
echo.
echo   If you started it from inside the zip, extract the zip first:
echo   right-click it, choose Extract All..., and start Start-Pantheon.cmd
echo   in the new folder.
echo.
pause
exit /b 1
