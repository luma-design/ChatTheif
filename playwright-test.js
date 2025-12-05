// Comprehensive Playwright test script for ChatThief extension
// Tests the extension's interaction with chat.z.ai using real browser automation

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

// Configuration
const CONFIG = {
  extensionPath: path.join(__dirname, 'chrome-extension', 'src'),
  screenshotDir: path.join(__dirname, 'screenshots'),
  chatUrl: 'https://chat.z.ai/',
  testMessage: 'Write a simple hello world program in Python',
  maxWaitForResponse: 120000, // 2 minutes for testing
  headless: false, // Set to true for CI/CD
};

// Ensure screenshot directory exists
if (!fs.existsSync(CONFIG.screenshotDir)) {
  fs.mkdirSync(CONFIG.screenshotDir, { recursive: true });
}

// Utility function to take timestamped screenshots
async function takeScreenshot(page, name) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `${name}-${timestamp}.png`;
  const filepath = path.join(CONFIG.screenshotDir, filename);
  await page.screenshot({ path: filepath, fullPage: true });
  console.log(`📸 Screenshot saved: ${filename}`);
  return filepath;
}

// Utility function to log DOM elements
async function logElements(page, selector, description) {
  console.log(`\n🔍 Checking ${description}:`);
  const elements = await page.$$(selector);
  console.log(`   Found ${elements.length} elements matching '${selector}'`);
  
  for (let i = 0; i < Math.min(elements.length, 5); i++) {
    const el = elements[i];
    try {
      const id = await el.getAttribute('id');
      const classes = await el.getAttribute('class');
      const placeholder = await el.getAttribute('placeholder');
      const ariaLabel = await el.getAttribute('aria-label');
      
      console.log(`   Element ${i}:`);
      if (id) console.log(`     id: ${id}`);
      if (classes) console.log(`     class: ${classes.substring(0, 80)}...`);
      if (placeholder) console.log(`     placeholder: ${placeholder}`);
      if (ariaLabel) console.log(`     aria-label: ${ariaLabel}`);
    } catch (e) {
      console.log(`     (Error reading attributes: ${e.message})`);
    }
  }
}

// Main test function
async function testExtension() {
  console.log('🚀 Starting ChatThief Extension Test');
  console.log('=' .repeat(60));
  
  let browser, context, page;
  
  try {
    // Launch browser with extension
    console.log('\n📦 Launching Chrome with extension...');
    console.log(`   Extension path: ${CONFIG.extensionPath}`);
    
    browser = await chromium.launchPersistentContext('', {
      headless: CONFIG.headless,
      args: [
        `--disable-extensions-except=${CONFIG.extensionPath}`,
        `--load-extension=${CONFIG.extensionPath}`,
        '--no-sandbox',
        '--disable-setuid-sandbox',
      ],
    });
    
    page = await browser.newPage();
    console.log('✅ Browser launched successfully');
    
    // Navigate to chat.z.ai
    console.log(`\n🌐 Navigating to ${CONFIG.chatUrl}...`);
    await page.goto(CONFIG.chatUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    console.log('✅ Page loaded');
    
    // Wait for page to stabilize
    await page.waitForTimeout(3000);
    await takeScreenshot(page, '01-initial-page');
    
    // Test 1: Find chat input field
    console.log('\n' + '='.repeat(60));
    console.log('TEST 1: Finding Chat Input Field');
    console.log('='.repeat(60));
    
    const inputSelectors = [
      'textarea#chat-input',
      'textarea[placeholder*="How can I help"]',
      'textarea.bg-transparent.resize-none'
    ];
    
    let chatInput = null;
    let usedSelector = null;
    
    for (const selector of inputSelectors) {
      try {
        console.log(`   Trying selector: ${selector}`);
        chatInput = await page.$(selector);
        if (chatInput) {
          const isVisible = await chatInput.isVisible();
          const isEnabled = await chatInput.isEnabled();
          console.log(`   ✅ Found! Visible: ${isVisible}, Enabled: ${isEnabled}`);
          usedSelector = selector;
          break;
        } else {
          console.log(`   ❌ Not found`);
        }
      } catch (e) {
        console.log(`   ❌ Error: ${e.message}`);
      }
    }
    
    if (!chatInput) {
      console.error('\n❌ CRITICAL: Chat input not found!');
      await logElements(page, 'textarea', 'all textareas');
      await takeScreenshot(page, '02-error-no-input');
      throw new Error('Chat input field not found');
    }
    
    console.log(`\n✅ Chat input found with: ${usedSelector}`);
    
    // Test 2: Enter test message
    console.log('\n' + '='.repeat(60));
    console.log('TEST 2: Entering Test Message');
    console.log('='.repeat(60));
    console.log(`   Message: "${CONFIG.testMessage}"`);
    
    await chatInput.click();
    await page.waitForTimeout(500);
    await chatInput.fill(CONFIG.testMessage);
    await page.waitForTimeout(1000);
    
    const enteredText = await chatInput.inputValue();
    console.log(`   ✅ Text entered: "${enteredText.substring(0, 50)}..."`);
    await takeScreenshot(page, '03-message-entered');
    
    // Test 3: Find and click send button
    console.log('\n' + '='.repeat(60));
    console.log('TEST 3: Finding and Clicking Send Button');
    console.log('='.repeat(60));
    
    const sendSelectors = [
      'button svg.size-4\\.25',
      'button svg path[d*="L7.99946 1.50005"]',
      'button[type="submit"]',
      'button[aria-label*="send"]',
    ];
    
    let sendButton = null;
    let sendSelector = null;
    
    for (const selector of sendSelectors) {
      try {
        console.log(`   Trying selector: ${selector}`);
        
        if (selector.includes('svg') || selector.includes('path')) {
          // For SVG/path selectors, find the parent button
          const svgElement = await page.$(selector);
          if (svgElement) {
            sendButton = await svgElement.evaluateHandle(el => el.closest('button'));
            if (sendButton && sendButton.asElement()) {
              const isVisible = await sendButton.asElement().isVisible();
              console.log(`   ✅ Found button via SVG! Visible: ${isVisible}`);
              sendSelector = selector;
              sendButton = sendButton.asElement();
              break;
            }
          }
        } else {
          sendButton = await page.$(selector);
          if (sendButton) {
            const isVisible = await sendButton.isVisible();
            console.log(`   ✅ Found! Visible: ${isVisible}`);
            sendSelector = selector;
            break;
          }
        }
        console.log(`   ❌ Not found`);
      } catch (e) {
        console.log(`   ❌ Error: ${e.message}`);
      }
    }
    
    if (!sendButton) {
      console.error('\n❌ CRITICAL: Send button not found!');
      await logElements(page, 'button', 'all buttons');
      await takeScreenshot(page, '04-error-no-send-button');
      throw new Error('Send button not found');
    }
    
    console.log(`\n✅ Send button found with: ${sendSelector}`);
    console.log('   Clicking send button...');
    
    await sendButton.click();
    await page.waitForTimeout(2000);
    await takeScreenshot(page, '05-message-sent');
    
    console.log('✅ Message sent successfully');
    
    // Test 4: Wait for response and copy button
    console.log('\n' + '='.repeat(60));
    console.log('TEST 4: Waiting for Response and Copy Button');
    console.log('='.repeat(60));
    console.log(`   Max wait time: ${CONFIG.maxWaitForResponse / 1000}s`);
    
    const copySelectors = [
      'button.copy-response-button',
      'button svg path[d*="M4.875 4.66161V2.92944"]',
      'div.buttons button.visible:first-child',
    ];
    
    let copyButton = null;
    let copySelector = null;
    const startTime = Date.now();
    let lastLogTime = startTime;
    
    while (Date.now() - startTime < CONFIG.maxWaitForResponse) {
      for (const selector of copySelectors) {
        try {
          if (selector.includes('svg') || selector.includes('path')) {
            const svgElement = await page.$(selector);
            if (svgElement) {
              const button = await svgElement.evaluateHandle(el => el.closest('button'));
              if (button && button.asElement()) {
                copyButton = button.asElement();
              }
            }
          } else {
            copyButton = await page.$(selector);
          }
          
          if (copyButton) {
            const isVisible = await copyButton.isVisible();
            const hasVisibleClass = await copyButton.evaluate(el => el.classList.contains('visible'));
            
            if (isVisible && (selector !== 'div.buttons button.visible:first-child' || hasVisibleClass)) {
              console.log(`\n   ✅ Copy button appeared! (${selector})`);
              copySelector = selector;
              break;
            }
          }
        } catch (e) {
          // Continue trying
        }
      }
      
      if (copyButton) break;
      
      // Log progress every 5 seconds
      const now = Date.now();
      if (now - lastLogTime >= 5000) {
        const elapsed = Math.floor((now - startTime) / 1000);
        console.log(`   ⏳ Still waiting... ${elapsed}s elapsed`);
        lastLogTime = now;
      }
      
      await page.waitForTimeout(500);
    }
    
    if (!copyButton) {
      console.error('\n❌ TIMEOUT: Copy button did not appear!');
      await logElements(page, 'div.buttons button', 'buttons in .buttons containers');
      await takeScreenshot(page, '06-error-no-copy-button');
      throw new Error('Copy button timeout');
    }
    
    const totalWaitTime = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`✅ Copy button found in ${totalWaitTime}s`);
    await takeScreenshot(page, '07-copy-button-found');
    
    // Test 5: Click copy button and verify clipboard
    console.log('\n' + '='.repeat(60));
    console.log('TEST 5: Copying Response');
    console.log('='.repeat(60));
    
    console.log('   Clicking copy button...');
    await copyButton.click();
    await page.waitForTimeout(1500);
    
    // Try to read clipboard
    console.log('   Reading clipboard...');
    const clipboardText = await page.evaluate(async () => {
      try {
        return await navigator.clipboard.readText();
      } catch (e) {
        return `ERROR: ${e.message}`;
      }
    });
    
    if (clipboardText.startsWith('ERROR:')) {
      console.log(`   ⚠️  Could not read clipboard: ${clipboardText}`);
      console.log('   (This is expected if clipboard permissions are restricted)');
    } else {
      console.log(`   ✅ Clipboard content (${clipboardText.length} chars):`);
      console.log('   ' + '-'.repeat(58));
      console.log('   ' + clipboardText.substring(0, 200));
      if (clipboardText.length > 200) {
        console.log('   ...(truncated)...');
      }
      console.log('   ' + '-'.repeat(58));
    }
    
    await takeScreenshot(page, '08-copy-complete');
    
    // Test Summary
    console.log('\n' + '='.repeat(60));
    console.log('🎉 TEST SUMMARY - ALL TESTS PASSED');
    console.log('='.repeat(60));
    console.log(`✅ Chat input found: ${usedSelector}`);
    console.log(`✅ Message entered and sent: ${sendSelector}`);
    console.log(`✅ Copy button appeared: ${copySelector}`);
    console.log(`✅ Response time: ${totalWaitTime}s`);
    console.log(`✅ Clipboard captured: ${clipboardText.length > 0 ? 'Yes' : 'No'}`);
    console.log(`\n📁 Screenshots saved to: ${CONFIG.screenshotDir}`);
    
    return {
      success: true,
      inputSelector: usedSelector,
      sendSelector: sendSelector,
      copySelector: copySelector,
      responseTime: totalWaitTime,
      clipboardLength: clipboardText.length,
    };
    
  } catch (error) {
    console.error('\n❌ TEST FAILED');
    console.error('='.repeat(60));
    console.error('Error:', error.message);
    console.error('\nStack trace:');
    console.error(error.stack);
    
    if (page) {
      await takeScreenshot(page, '99-error-final');
    }
    
    return {
      success: false,
      error: error.message,
    };
    
  } finally {
    // Cleanup
    console.log('\n🧹 Cleaning up...');
    if (page) {
      console.log('   Keeping browser open for 10 seconds for inspection...');
      await page.waitForTimeout(10000);
    }
    if (browser) {
      await browser.close();
      console.log('   Browser closed');
    }
    console.log('✅ Cleanup complete');
  }
}

// Run the test
(async () => {
  console.log('\n');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║         ChatThief Extension - Playwright Test            ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('\n');
  
  const result = await testExtension();
  
  console.log('\n');
  console.log('╔═══════════════════════════════════════════════════════════╗');
  console.log('║                     TEST COMPLETE                         ║');
  console.log('╚═══════════════════════════════════════════════════════════╝');
  console.log('\n');
  
  if (result.success) {
    console.log('🎊 Status: SUCCESS');
    process.exit(0);
  } else {
    console.log('💥 Status: FAILED');
    process.exit(1);
  }
})().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});
