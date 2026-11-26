@echo off
cd /d "%~dp0"
if not exist "%~dp0data\desktop" mkdir "%~dp0data\desktop"
if not exist "%~dp0data\desktop\JarvisTray.exe" "%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /out:"%~dp0data\desktop\JarvisTray.exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll "%~dp0src\DesktopTray.cs"
if not exist "%~dp0data\desktop\JarvisTray.exe" (echo JARVIS desktop companion could not compile. & pause & exit /b 1)
start "" "%~dp0data\desktop\JarvisTray.exe"
