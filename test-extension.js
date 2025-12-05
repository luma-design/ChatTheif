// Playwright test script for debugging ChatThief extension
// This script tests the extension's interaction with chat.z.ai

const path = require('path');

async function testExtension() {
  console.log('Starting Playwright test...');
  
  // Launch browser with extension loaded
  const extensionPath = path.join(__dirname, 'chrome-extension', 'src');
  
  console.log('Extension path:', extensionPath);
  console.log('Opening browser with extension...');
  
  // Open chat.z.ai
  await page.goto('https://chat.z.ai/');
  console.log('Navigated to chat.z.ai');
  
  // Wait for page to load
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(2000);
  console.log('Page loaded');
  
  // Take a screenshot to see current state
  await page.screenshot({ path: 'screenshots/initial-page.png' });
  console.log('Screenshot saved: initial-page.png');
  
  // Check for chat input field using selectors from content.js
  const inputSelectors = [
    'textarea#chat-input',
    'textarea[placeholder*="How can I help"]',
    'textarea.bg-transparent.resize-none'
  ];
  
  let chatInput = null;
  for (const selector of inputSelectors) {
    try {
      chatInput = await page.$(selector);
      if (chatInput) {
        console.log(`Found chat input with selector: ${selector}`);
        break;
      }
    } catch (e) {
      console.log(`Selector ${selector} not found`);
    }
  }
  
  if (!chatInput) {
    console.error('ERROR: Chat input not found!');
    console.log('Available textareas on page:');
    const textareas = await page.$$('textarea');
    for (const textarea of textareas) {
      const id = await textarea.getAttribute('id');
      const placeholder = await textarea.getAttribute('placeholder');
      const classes = await textarea.getAttribute('class');
      console.log(`  - Textarea: id="${id}", placeholder="${placeholder}", class="${classes}"`);
    }
    return;
  }
  
  // Type test message
  const testMessage = 'Hello, this is a test message from Playwright';
  await chatInput.fill(testMessage);
  console.log('Test message entered');
  await page.waitForTimeout(1000);
  
  // Take screenshot
  await page.screenshot({ path: 'screenshots/message-entered.png' });
  
  // Find send button
  const sendSelectors = [
    'button svg.size-4\\.25',
    'button svg path[d*="L7.99946 1.50005"]',
    'button[type="submit"]',
    'button[aria-label*="send"]'
  ];
  
  let sendButton = null;
  for (const selector of sendSelectors) {
    try {
      const element = await page.$(selector);
      if (element) {
        sendButton = selector.includes('svg') || selector.includes('path') 
          ? await element.evaluateHandle(el => el.closest('button'))
          : element;
        if (sendButton) {
          console.log(`Found send button with selector: ${selector}`);
          break;
        }
      }
    } catch (e) {
      console.log(`Send selector ${selector} not found`);
    }
  }
  
  if (!sendButton) {
    console.error('ERROR: Send button not found!');
    console.log('Available buttons on page:');
    const buttons = await page.$$('button');
    console.log(`Total buttons found: ${buttons.length}`);
    for (let i = 0; i < Math.min(buttons.length, 10); i++) {
      const button = buttons[i];
      const ariaLabel = await button.getAttribute('aria-label');
      const title = await button.getAttribute('title');
      const innerHTML = await button.innerHTML();
      console.log(`  Button ${i}: aria-label="${ariaLabel}", title="${title}", innerHTML="${innerHTML.substring(0, 100)}"`);
    }
    return;
  }
  
  // Click send button
  console.log('Clicking send button...');
  await sendButton.click();
  await page.waitForTimeout(2000);
  
  // Take screenshot after sending
  await page.screenshot({ path: 'screenshots/message-sent.png' });
  console.log('Message sent, waiting for response...');
  
  // Wait for response and copy button to appear
  console.log('Waiting for copy button to appear (max 120 seconds)...');
  
  const copySelectors = [
    'button.copy-response-button',
    'button svg path[d*="M4.875 4.66161V2.92944"]',
    'div.buttons button.visible:first-child'
  ];
  
  let copyButton = null;
  const maxWait = 120000; // 2 minutes for testing
  const startTime = Date.now();
  
  while (Date.now() - startTime < maxWait) {
    for (const selector of copySelectors) {
      try {
        const element = await page.$(selector);
        if (element) {
          copyButton = selector.includes('svg') || selector.includes('path')
            ? await element.evaluateHandle(el => el.closest('button'))
            : element;
          
          if (copyButton) {
            // Check if button is visible
            const isVisible = await copyButton.evaluate(el => {
              const style = window.getComputedStyle(el);
              return style.visibility !== 'hidden' && 
                     style.display !== 'none' &&
                     el.classList.contains('visible');
            });
            
            if (isVisible) {
              console.log(`Found visible copy button with selector: ${selector}`);
              break;
            }
          }
        }
      } catch (e) {
        // Continue trying
      }
    }
    
    if (copyButton) break;
    await page.waitForTimeout(1000);
    
    // Log progress every 10 seconds
    if ((Date.now() - startTime) % 10000 < 1000) {
      console.log(`Still waiting... ${Math.floor((Date.now() - startTime) / 1000)}s elapsed`);
    }
  }
  
  if (!copyButton) {
    console.error('ERROR: Copy button did not appear within timeout!');
    await page.screenshot({ path: 'screenshots/no-copy-button.png' });
    
    // Check what buttons are available
    console.log('Available buttons in .buttons containers:');
    const buttonContainers = await page.$$('div.buttons');
    for (let i = 0; i < buttonContainers.length; i++) {
      const buttons = await buttonContainers[i].$$('button');
      console.log(`  Container ${i} has ${buttons.length} buttons`);
      for (let j = 0; j < buttons.length; j++) {
        const classes = await buttons[j].getAttribute('class');
        const ariaLabel = await buttons[j].getAttribute('aria-label');
        console.log(`    Button ${j}: class="${classes}", aria-label="${ariaLabel}"`);
      }
    }
    return;
  }
  
  // Click copy button
  console.log('Clicking copy button...');
  await copyButton.click();
  await page.waitForTimeout(1000);
  
  // Take screenshot
  await page.screenshot({ path: 'screenshots/copy-clicked.png' });
  
  console.log('\n=== Test Complete ===');
  console.log('Summary:');
  console.log('- Chat input: Found ✓');
  console.log('- Send button: Found ✓');
  console.log(`- Copy button: ${copyButton ? 'Found ✓' : 'Not found ✗'}`);
  console.log('\nScreenshots saved in screenshots/ directory');
}

// Run the test
(async () => {
  try {
    await testExtension();
  } catch (error) {
    console.error('Test failed with error:', error);
  }
})();
