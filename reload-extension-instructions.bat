@echo off
echo ============================================
echo ChatThief Extension - Reload Helper
echo ============================================
echo.
echo The extension has been updated to use WebSocket connections.
echo.
echo To reload the extension:
echo 1. Open Chrome and go to: chrome://extensions
echo 2. Find "ChatThief" extension
echo 3. Click the RELOAD button (circular arrow icon)
echo.
echo After reloading:
echo 1. Click "service worker" to open DevTools
echo 2. Check the Console for "Connected to MCP server via WebSocket"
echo.
echo If you see connection errors, make sure:
echo - The server is running: node F:\ChatTheif\mcp-server\server.js
echo - Port 3000 is accessible
echo.
pause
