@echo off
REM BugBoundaries Lab — DNS Setup (Windows)
REM Adds *.lab.local entries to the hosts file
REM Run as Administrator

echo Adding BugBoundaries Lab DNS entries to hosts file...

set HOSTS=%SystemRoot%\System32\drivers\etc\hosts
set ENTRIES=127.0.0.1 portal.lab.local identity.lab.local shop.lab.local api.shop.lab.local seller.shop.lab.local research.lab.local admin.lab.local lab-engine.lab.local

REM Check for admin privileges
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo ERROR: This script must be run as Administrator.
    echo Right-click and select "Run as administrator"
    pause
    exit /b 1
)

REM Backup hosts file
copy "%HOSTS%" "%HOSTS%.bak" >nul 2>&1

REM Add entries if not already present
for %%d in (%ENTRIES%) do (
    findstr /C:"%%d" "%HOSTS%" >nul 2>&1
    if errorlevel 1 (
        echo 127.0.0.1 %%d >> "%HOSTS%"
        echo Added: %%d
    ) else (
        echo Exists: %%d
    )
)

echo.
echo DNS entries added. You may need to flush DNS cache:
echo   ipconfig /flushdns
echo.
pause
