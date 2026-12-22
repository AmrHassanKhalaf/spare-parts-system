@echo off
chcp 65001 > nul
echo Starting Spare Parts System (Local Mode)...
set "PATH=C:\Program Files\nodejs;C:\Program Files\Git\cmd;%PATH%"
cd /d "%~dp0"
start "Spare Parts API (8787)" cmd /k "cd local-api && npm.cmd run dev"
start "Spare Parts Web (5173)" cmd /k "cd web && npm.cmd run dev"
timeout /t 3 > nul
start http://localhost:5173
echo Both servers started! Close the two terminal windows to stop.
