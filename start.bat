@echo off
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Node.js 20 or newer is needed. Install the LTS version from nodejs.org.
  pause & exit /b 1
)
if not exist node_modules (
  echo Installing. This needs internet, the first time only.
  call npm install || goto failed
)
call npm run setup || goto failed
rem The office's own database server, kept outside OneDrive. Started here because it does not start with Windows.
if exist "%LOCALAPPDATA%\clarkes-office\pgdata" (
  "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" -D "%LOCALAPPDATA%\clarkes-office\pgdata" status >nul 2>nul || (
    start "" /b "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" -D "%LOCALAPPDATA%\clarkes-office\pgdata" -o "-p 5433 -c listen_addresses=localhost" -l "%LOCALAPPDATA%\clarkes-office\postgres.log" start
    timeout /t 5 /nobreak >nul
  )
)
findstr /c:"CHANGE_ME" .env >nul && (
  echo.
  echo Open the .env file and put your PostgreSQL password in DATABASE_URL, then run start.bat again.
  pause & exit /b 1
)
if not exist client\dist\index.html (
  call npm run build || goto failed
)
call npm run migrate || goto failed
call npm run create-admin || goto failed
start "" http://localhost:8000
call npm start
pause
exit /b 0
:failed
echo.
echo Something went wrong. Copy the message above and ask for help.
pause
exit /b 1
