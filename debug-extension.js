// Debug script to check extension behavior
const { chromium } = require('playwright');
const path = require('path');

const extensionPath = path.join(__dirname, 'chrome-extension', 'src');

(async () => {
  console.log('🔍 Starting extension debug session...\n');
  
  const browser = await chromium.launchPersistentContext('', {
    headless: false,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
    ],
  });

  const page = await browser.newPage();
  
  // Listen to console messages from the extension's background script
  page.on('console', msg => {
    console.log(`📝 Console [${msg.type()}]:`, msg.text());
  });

  console.log('Opening chrome://extensions...');
  await page.goto('chrome://extensions');
  await page.waitForTimeout(2000);
  
  console.log('\n✅ Extension loaded. Check the service worker console in Chrome DevTools.');
  console.log('📍 Steps:');
  console.log('   1. Find "MCP AI Task Delegator" extension');
  console.log('   2. Click "service worker" link to open console');
  console.log('   3. Watch for WebSocket messages and task assignments');
  console.log('\nPress Ctrl+C to exit when done.\n');
  
  // Keep browser open
  await page.waitForTimeout(300000); // 5 minutes
})();
