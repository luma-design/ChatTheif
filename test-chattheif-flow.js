const { chromium } = require('playwright');
const path = require('path');

async function testChatThief() {
  console.log('🧪 Starting ChatThief Extension Test...\n');
  
  // Path to your extension
  const extensionPath = path.resolve(__dirname, 'chrome-extension');
  
  console.log(`📂 Extension path: ${extensionPath}\n`);
  
  // Launch browser with extension loaded
  console.log('🚀 Launching Chromium with extension...');
  const userDataDir = path.join(__dirname, '.playwright-data');
  const browser = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      '--no-sandbox'
    ]
  });
  
  console.log('✅ Browser launched with extension\n');
  
  // Wait a bit for extension to load
  await new Promise(resolve => setTimeout(resolve, 3000));
  
  // Get the background page to check console logs
  console.log('📋 Checking extension background worker...');
  const serviceWorkerTarget = browser.serviceWorkers()[0];
  
  if (serviceWorkerTarget) {
    console.log('✅ Background service worker found');
    
    // Listen to console messages from background worker
    serviceWorkerTarget.on('console', msg => {
      console.log(`[Background] ${msg.text()}`);
    });
  } else {
    console.log('⚠️  No service worker found yet');
  }
  
  console.log('\n⏳ Waiting 5 seconds to observe connection...\n');
  await new Promise(resolve => setTimeout(resolve, 5000));
  
  // Create a new page to test
  console.log('📄 Creating new page to test chat.z.ai...');
  const page = await browser.newPage();
  
  // Listen to console logs from the page
  page.on('console', msg => {
    console.log(`[Page] ${msg.text()}`);
  });
  
  console.log('🌐 Navigating to chat.z.ai...');
  await page.goto('https://chat.z.ai/', { waitUntil: 'networkidle' });
  
  console.log('✅ Page loaded\n');
  
  // Wait to see content script logs
  console.log('⏳ Waiting 10 seconds to observe content script activity...\n');
  await new Promise(resolve => setTimeout(resolve, 10000));
  
  console.log('\n✨ Test observation complete!');
  console.log('📝 Check the logs above to verify:');
  console.log('   1. WebSocket connection established');
  console.log('   2. Content script loaded on chat.z.ai');
  console.log('   3. No errors in communication\n');
  
  console.log('🔍 Browser will stay open. Press Ctrl+C to close when done inspecting.');
  
  // Keep browser open for inspection
  await new Promise(() => {}); // Never resolves
}

testChatThief().catch(error => {
  console.error('❌ Test failed:', error);
  process.exit(1);
});
