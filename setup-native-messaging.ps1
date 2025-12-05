# ChatThief Native Messaging Host Setup Script
# This script sets up the native messaging host for the Chrome extension

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "ChatThief Native Messaging Host Setup" -ForegroundColor Cyan
Write-Host "============================================`n" -ForegroundColor Cyan

# Get installation directory
$installDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "Installation directory: $installDir`n" -ForegroundColor Yellow

# Step 1: Find Chrome extension ID
Write-Host "Step 1: Finding Chrome extension ID..." -ForegroundColor Green

# Common Chrome extension locations
$chromeExtensionDirs = @(
    "$env:LOCALAPPDATA\Google\Chrome\User Data\Default\Extensions",
    "$env:LOCALAPPDATA\Google\Chrome\User Data\Profile 1\Extensions"
)

$extensionId = $null
$manifestName = "ChatThief"

foreach ($dir in $chromeExtensionDirs) {
    if (Test-Path $dir) {
        Write-Host "Searching in: $dir" -ForegroundColor Gray
        
        # List all extension folders
        Get-ChildItem -Path $dir -Directory | ForEach-Object {
            $extId = $_.Name
            $versionDirs = Get-ChildItem -Path $_.FullName -Directory | Sort-Object Name -Descending
            
            if ($versionDirs.Count -gt 0) {
                $manifestPath = Join-Path $versionDirs[0].FullName "manifest.json"
                
                if (Test-Path $manifestPath) {
                    $manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
                    
                    if ($manifest.name -eq $manifestName) {
                        $extensionId = $extId
                        Write-Host "Found extension ID: $extensionId" -ForegroundColor Green
                        Write-Host "Extension name: $($manifest.name)" -ForegroundColor Gray
                        Write-Host "Extension version: $($manifest.version)`n" -ForegroundColor Gray
                    }
                }
            }
        }
    }
}

if (-not $extensionId) {
    Write-Host "ERROR: Could not find ChatThief extension!" -ForegroundColor Red
    Write-Host "Please make sure the extension is installed in Chrome.`n" -ForegroundColor Yellow
    Write-Host "To manually get the extension ID:" -ForegroundColor Yellow
    Write-Host "1. Open Chrome and go to chrome://extensions" -ForegroundColor Yellow
    Write-Host "2. Enable 'Developer mode'" -ForegroundColor Yellow
    Write-Host "3. Find 'ChatThief' and copy its ID`n" -ForegroundColor Yellow
    
    $manualId = Read-Host "Enter the extension ID manually (or press Enter to skip)"
    if ($manualId) {
        $extensionId = $manualId.Trim()
    } else {
        Write-Host "Setup cancelled." -ForegroundColor Red
        pause
        exit 1
    }
}

# Step 2: Update native messaging host manifest
Write-Host "Step 2: Updating native messaging host manifest..." -ForegroundColor Green

$manifestPath = Join-Path $installDir "mcp-server\native-messaging-host\com.mcp.ai.task.delegator.json"
$hostBatPath = Join-Path $installDir "mcp-server\native-messaging-host\host.bat"
$hostBatPath = $hostBatPath -replace "\\", "\\"

$manifestContent = @{
    name = "com.mcp.ai.task.delegator"
    description = "MCP AI Task Delegator Native Messaging Host"
    path = $hostBatPath
    type = "stdio"
    allowed_origins = @("chrome-extension://$extensionId/")
} | ConvertTo-Json -Depth 10

Set-Content -Path $manifestPath -Value $manifestContent
Write-Host "Manifest updated with extension ID: $extensionId`n" -ForegroundColor Green

# Step 3: Register with Windows Registry
Write-Host "Step 3: Registering native messaging host with Windows..." -ForegroundColor Green

$regPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.mcp.ai.task.delegator"

# Create registry key
if (-not (Test-Path $regPath)) {
    New-Item -Path $regPath -Force | Out-Null
    Write-Host "Created registry key" -ForegroundColor Gray
}

# Set default value to manifest path
Set-ItemProperty -Path $regPath -Name "(Default)" -Value $manifestPath
Write-Host "Registry key set to: $manifestPath`n" -ForegroundColor Green

# Step 4: Verify setup
Write-Host "Step 4: Verifying setup..." -ForegroundColor Green

$regValue = Get-ItemProperty -Path $regPath -Name "(Default)" -ErrorAction SilentlyContinue
if ($regValue) {
    Write-Host "✓ Registry entry exists" -ForegroundColor Green
} else {
    Write-Host "✗ Registry entry missing!" -ForegroundColor Red
}

if (Test-Path $manifestPath) {
    Write-Host "✓ Manifest file exists" -ForegroundColor Green
} else {
    Write-Host "✗ Manifest file missing!" -ForegroundColor Red
}

if (Test-Path $hostBatPath) {
    Write-Host "✓ Host batch file exists`n" -ForegroundColor Green
} else {
    Write-Host "✗ Host batch file missing!`n" -ForegroundColor Red
}

# Final instructions
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "Setup Complete!" -ForegroundColor Cyan
Write-Host "============================================`n" -ForegroundColor Cyan

Write-Host "Extension ID: $extensionId`n" -ForegroundColor Yellow

Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "1. Restart Chrome completely (close all windows)" -ForegroundColor White
Write-Host "2. Make sure the REST API server is running:" -ForegroundColor White
Write-Host "   cd $installDir\mcp-server" -ForegroundColor Gray
Write-Host "   npm start`n" -ForegroundColor Gray
Write-Host "3. Test the extension by clicking its icon in Chrome`n" -ForegroundColor White

Write-Host "To verify native messaging:" -ForegroundColor Yellow
Write-Host "- Open Chrome DevTools (F12)" -ForegroundColor White
Write-Host "- Go to the extension's background page" -ForegroundColor White
Write-Host "- Check for 'Connected to native messaging host' message`n" -ForegroundColor White

pause
