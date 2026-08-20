@echo off
REM ---------------------------------------------------------------------------
REM Starts the portable MongoDB this project uses for LOCAL development.
REM
REM MongoDB Server was uninstalled from this machine, which left the data behind
REM but no mongod to serve it. Rather than reinstall, a standalone mongod.exe
REM (v8.2.1, matching the version that wrote the data) runs against a copy of
REM that data. Nothing is installed and no service is registered, so this has to
REM be started by hand — leave the window open while you work.
REM
REM   Data : D:\All GridIt-Projects\carol-crm-mongodata
REM   Bin  : D:\All GridIt-Projects\carol-crm-mongod\mongod.exe
REM
REM The original data is still at C:\Program Files\MongoDB\Server\8.2\data and
REM is untouched — treat it as the backup.
REM
REM This is DEV ONLY. The deployed app cannot reach 127.0.0.1; production needs
REM a hosted database (Atlas) in MONGODB_URI on Vercel.
REM ---------------------------------------------------------------------------
echo Starting MongoDB 8.2.1 on 127.0.0.1:27017 ...
echo Leave this window open. Ctrl+C to stop.
echo.
"D:\All GridIt-Projects\carol-crm-mongod\mongod.exe" --dbpath "D:\All GridIt-Projects\carol-crm-mongodata" --bind_ip 127.0.0.1 --port 27017
