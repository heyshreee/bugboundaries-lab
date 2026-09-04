@echo off
REM BugBoundaries Lab — Stop
REM Stops all services

echo Stopping BugBoundaries Lab...
docker compose down
echo.
echo All services stopped.
pause
