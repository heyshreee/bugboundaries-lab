@echo off
REM BugBoundaries Lab — DNS Setup (Windows)
REM Adds *.lab.local entries to the hosts file
REM Run as Administrator

echo Adding BugBoundaries Lab DNS entries to hosts file...

set HOSTS=%SystemRoot%\System32\drivers\etc\hosts
set ENTRIES=portal.lab.local identity.lab.local shop.lab.local api.shop.lab.local seller.shop.lab.local social.lab.local api.social.lab.local edu.lab.local api.edu.lab.local support.lab.local api.support.lab.local agent.support.lab.local oauth.lab.local storage.lab.local payments.lab.local mail.lab.local internal.lab.local research.lab.local admin.lab.local lab-engine.lab.local engine.lab.local

net session >nul 2>&1
if %errorLevel% neq 0 (
    echo ERROR: This script must be run as Administrator.
    pause
    exit /b 1
)

copy "%HOSTS%" "%HOSTS%.bak" >nul 2>&1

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
echo Done. Flush DNS: ipconfig /flushdns
pause
