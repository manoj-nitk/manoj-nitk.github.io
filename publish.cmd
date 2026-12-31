@echo off
rem Builds the site to catch mistakes, then sends your changes to GitHub, which publishes them.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1
if errorlevel 1 (pause & exit /b 1)
git add -A
git diff --cached --quiet && echo No new changes to commit. || git commit -m "Update website"
git push
if errorlevel 1 (echo. & echo The push failed. Your changes are saved here but are not online yet. & pause & exit /b 1)
echo.
echo Sent. The live site updates in a minute or two.
pause
