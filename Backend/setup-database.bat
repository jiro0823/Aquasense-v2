@echo off
setlocal
cd /d "%~dp0"
echo Applying migrations to the provisioned local Aquasense-v2 database.
call npm run db:migrate
exit /b %errorlevel%
