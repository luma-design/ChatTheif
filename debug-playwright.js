const { chromium } = require('playwright');
const path = require('path');

async function debugExtension() {
  const extensionPath = path.resolve(__dirname, 'chrome-extension');
  const userDataDir = path.join(__dirname, '.playwright-debug');
  
  console.log('🚀 Launching browser with extension...\n');
  
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
    ],
    devtools: true // Open devtools automatically
  });
  
  console.log('✅ Browser launched\n');
  console.log('📝 Open chrome://extensions to check if extension is loaded');
  console.log('📝 Check the service worker console for background.js logs');
  console.log('📝 Now submitting a task via MCP...\n');
  
  // Keep browser open for manual inspection
  console.log('Press Ctrl+C when done');
  await new Promise(() => {});
}

debugExtension().catch(console.error);
