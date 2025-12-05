@echo off
REM Windows batch file for MCP native messaging host
REM This will execute the actual host program

REM Get the directory where this script is located
set SCRIPT_DIR=%~dp0

REM Execute the native messaging host program
REM In a real implementation, this would be a compiled executable (e.g., native-host.exe)
REM For now, we'll call a Node.js implementation

REM Ensure Node.js is available
node "%SCRIPT_DIR%native-host.js" %*