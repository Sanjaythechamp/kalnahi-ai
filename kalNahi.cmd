@echo off
rem Opens kalNahi AI as a desktop app. "kalNahi.cmd stop" stops its server.
cd /d "%~dp0"
node scripts\app.mjs %*
if errorlevel 1 pause
