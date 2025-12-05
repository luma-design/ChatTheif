@echo off
REM ChatThief MCP Server Setup for Claude Desktop

echo ============================================
echo ChatThief MCP Server - Claude Desktop Setup
echo ============================================
echo.

REM Get current directory
set INSTALL_DIR=%~dp0
set INSTALL_DIR=%INSTALL_DIR:~0,-1%

echo Install directory: %INSTALL_DIR%
echo.

REM Step 1: Install dependencies
echo Step 1: Installing NPM dependencies...
cd "%INSTALL_DIR%\mcp-server"
call npm install
if %ERRORLEVEL% NEQ 0 (
    echo ERROR: Failed to install dependencies
    pause
    exit /b 1
)
echo Dependencies installed successfully!
echo.

REM Step 2: Locate Claude Desktop config
set CONFIG_DIR=%APPDATA%\Claude
set CONFIG_FILE=%CONFIG_DIR%\claude_desktop_config.json

echo Step 2: Setting up Claude Desktop config...
echo Config location: %CONFIG_FILE%
echo.

REM Create config directory if it doesn't exist
if not exist "%CONFIG_DIR%" (
    echo Creating Claude config directory...
    mkdir "%CONFIG_DIR%"
)

REM Check if config file exists
if exist "%CONFIG_FILE%" (
    echo WARNING: Config file already exists!
    echo You'll need to manually add the ChatThief MCP server.
    echo.
) else (
    echo Creating new config file...
)

REM Generate config JSON with proper path escaping
set MCP_SCRIPT=%INSTALL_DIR%\mcp-server\mcp-stdio-server.js
set MCP_SCRIPT=%MCP_SCRIPT:\=\\%

set RESPONSES_DIR=%INSTALL_DIR%\mcp-server\responses
set RESPONSES_DIR=%RESPONSES_DIR:\=\\%

REM Write config
echo {                                                      > "%CONFIG_FILE%"
echo   "mcpServers": {                                   >> "%CONFIG_FILE%"
echo     "chatthief": {                                  >> "%CONFIG_FILE%"
echo       "command": "node",                            >> "%CONFIG_FILE%"
echo       "args": [                                     >> "%CONFIG_FILE%"
echo         "%MCP_SCRIPT%"                              >> "%CONFIG_FILE%"
echo       ],                                            >> "%CONFIG_FILE%"
echo       "env": {                                      >> "%CONFIG_FILE%"
echo         "CHATTHIEF_SERVER_PORT": "3000",           >> "%CONFIG_FILE%"
echo         "CHATTHIEF_RESPONSES_DIR": "%RESPONSES_DIR%" >> "%CONFIG_FILE%"
echo       }                                             >> "%CONFIG_FILE%"
echo     }                                               >> "%CONFIG_FILE%"
echo   }                                                 >> "%CONFIG_FILE%"
echo }                                                   >> "%CONFIG_FILE%"

echo Config file created successfully!
echo.

REM Step 3: Instructions
echo ============================================
echo Setup Complete!
echo ============================================
echo.
echo Next steps:
echo 1. Start the REST API server:
echo    cd "%INSTALL_DIR%\mcp-server"
echo    npm start
echo.
echo 2. Install and enable the Chrome extension
echo    (See README.md for instructions)
echo.
echo 3. Restart Claude Desktop to load the MCP server
echo.
echo 4. In Claude, you should see "chatthief" listed in
echo    the MCP connections (check bottom-right corner)
echo.
echo ============================================
echo.
pause
