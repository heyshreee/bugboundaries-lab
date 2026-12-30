@echo off
REM BugBoundaries Lab — Start
REM Starts all services

echo Starting BugBoundaries Lab...
docker compose up --build -d
echo.
echo Services:
echo   Portal:      http://portal.lab.local
echo   Identity:    http://identity.lab.local
echo   ShopSphere:  http://shop.lab.local
echo   Shop API:    http://api.shop.lab.local
echo   Research:    http://research.lab.local
echo   Admin:       http://admin.lab.local
echo   Lab Engine:  http://lab-engine.lab.local
echo.
echo Database: 127.0.0.1:5432 (credentials from your local .env)
echo.
echo Test accounts:
echo   admin@lab.local  / admin123
echo   user@lab.local   / user123
echo   seller@lab.local / seller123
echo.
pause
