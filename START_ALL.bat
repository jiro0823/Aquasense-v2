@echo off
setlocal
pushd "%~dp0" || exit /b 1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-broker.ps1"
if errorlevel 1 (
  echo AquaSense V2 broker startup failed. Check the broker setup before retrying.
  popd
  exit /b 1
)
start "AquaSense V2 Backend" /D "%~dp0Backend" cmd /k "npm run dev"
start "AquaSense V2 Dashboard" /D "%~dp0Frontend" cmd /k "npm run dev"
echo V2 dashboard: http://127.0.0.1:3102
echo V2 API: http://127.0.0.1:5102/api/v1
popd
endlocal
