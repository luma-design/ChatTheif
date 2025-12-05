// content.js
// This script runs on chat.z.ai pages and handles the automation

console.log('MCP AI Task Delegator content script loaded on:', window.location.href);

// Track tasks being processed to prevent duplicates
const processingTasks = new Set();

// Listen for messages from the background script to start processing
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'process_task' && request.taskId) {
    // Prevent duplicate processing
    if (processingTasks.has(request.taskId)) {
      console.warn(`Task ${request.taskId} is already being processed, ignoring duplicate`);
      sendResponse({ status: 'already_processing' });
      return false;
    }

    processingTasks.add(request.taskId);

    processTask(request.taskId).then(() => {
      processingTasks.delete(request.taskId);
      sendResponse({ status: 'processed' });
    }).catch(error => {
      processingTasks.delete(request.taskId);
      console.error('Error in processTask:', error);
      sendResponse({ status: 'error', error: error.message });
    });

    // Return true to indicate we'll send a response asynchronously
    return true;
  }
});

async function processTask(taskId) {
  console.log(`[PROCESS TASK] Starting for task ${taskId}`);

  try {
    // Update task status to processing
    chrome.runtime.sendMessage({
      action: 'update_task_status',
      taskId: taskId,
      status: 'processing'
    }).catch(error => console.error('Error updating task status:', error));

    // Get task content from storage
    const taskKey = `task_${taskId}`;
    console.log(`[PROCESS TASK] Looking for task data with key: ${taskKey}`);

    const taskData = await chrome.storage.local.get([taskKey]);
    console.log(`[PROCESS TASK] Retrieved storage data:`, taskData);

    const task = taskData[taskKey];

    if (!task) {
      console.error(`[PROCESS TASK] Task data not found for key ${taskKey}. Storage contents:`, taskData);
      throw new Error(`Task data not found for task ${taskId}`);
    }

    console.log(`[PROCESS TASK] Processing task ${taskId} with content:`, task.content.substring(0, 50) + '...');

    // Wait for page to fully load (FR-502)
    await waitForPageLoad();

    // Find and interact with the chat input (FR-503) - with retry
    console.log('[PROCESS TASK] Looking for chat input...');
    let chatInput = null;
    let attempts = 0;
    const maxAttempts = 5;

    while (!chatInput && attempts < maxAttempts) {
      attempts++;
      console.log(`[PROCESS TASK] Attempt ${attempts}/${maxAttempts} to find chat input`);
      chatInput = await findChatInput();

      if (!chatInput) {
        console.log('[PROCESS TASK] Chat input not found, waiting 1 second...');
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }

    if (!chatInput) {
      console.error('[PROCESS TASK] Chat input field not found after all attempts. Page URL:', window.location.href);
      throw new Error('Chat input field not found after trying all selectors');
    }

    console.log('[PROCESS TASK] Chat input found:', chatInput);

    // Clear the input and paste the task content (FR-504)
    await pasteTaskContent(chatInput, task.content);

    console.log('Task content pasted into chat input');

    // Find and click the send button (FR-505)
    const sendButton = await findSendButton();
    if (!sendButton) {
      throw new Error('Send button not found after trying all selectors');
    }

    await clickSendButton(sendButton);
    console.log('Send button clicked');

    // Confirm message sent by waiting a bit (FR-506)
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Activate tab to ensure response renders properly (needed for background tabs)
    console.log('Activating tab to ensure response renders...');
    try {
      await chrome.runtime.sendMessage({ action: 'activate_tab' });
      // Wait a moment for tab to activate
      await new Promise(resolve => setTimeout(resolve, 500));
    } catch (error) {
      console.warn('Could not activate tab:', error);
    }

    // Wait for the response by looking for the copy button (FR-601 to FR-611 will be handled here too)
    console.log('Waiting for response (looking for copy button)...');
    const copyButton = await waitForCopyButton();

    if (!copyButton) {
      throw new Error('Copy button did not appear within timeout period');
    }

    console.log('Copy button found, now waiting for response to finish streaming...');
    
    // Wait for response to stop changing (indicating completion)
    await waitForResponseCompletion();
    
    console.log('Response appears complete, extracting from DOM...');

    // Instead of using clipboard, read the response directly from the DOM
    const responseText = extractResponseFromDOM();

    if (!responseText) {
      throw new Error('Could not extract response text from page');
    }

    console.log('Response captured, length:', responseText.length);
    console.log('Response preview:', responseText.substring(0, 100));

    // Send the response back to the background script
    chrome.runtime.sendMessage({
      action: 'task_completed',
      taskId: taskId,
      response: responseText,
      error: null
    }).catch(error => console.error('Error sending task completion:', error));

    // Clean up the task data from storage
    await chrome.storage.local.remove(taskKey);

  } catch (error) {
    console.error(`Error processing task ${taskId}:`, error);
    
    // Send error back to background
    chrome.runtime.sendMessage({
      action: 'task_completed',
      taskId: taskId || 'unknown',
      response: null,
      error: error.message
    }).catch(sendError => console.error('Error sending task completion error:', sendError));
  }
}

// Wait for page to fully load (FR-501, FR-502)
async function waitForPageLoad(timeout = 10000) {
  const startTime = Date.now();
  
  // Wait for document to be ready
  if (document.readyState === 'loading') {
    await new Promise(resolve => {
      document.addEventListener('DOMContentLoaded', resolve);
    });
  }
  
  // Then wait for window load event
  if (performance.timing.loadEventEnd === 0) {
    await new Promise(resolve => {
      window.addEventListener('load', resolve);
    });
  }
  
  // Additional wait to ensure UI is ready
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  console.log('Page fully loaded and ready');
}

// Find chat input using priority selectors (FR-503)
async function findChatInput() {
  console.log('Looking for chat input field...');
  
  // Try primary selector
  let element = document.querySelector(config.selectors.chatInput);
  if (element) {
    console.log('Found chat input using primary selector:', config.selectors.chatInput);
    return element;
  }
  
  console.log('Primary selector failed, trying fallback selectors...');
  
  // Try fallback selectors in order (FR-503)
  const fallbackSelectors = [
    'textarea[placeholder*="How can I help"]',  // Fallback 1
    'textarea.bg-transparent.resize-none',      // Fallback 2
    'textarea[placeholder*="chat"]',
    'textarea[aria-label*="chat"]',
    'textarea[role="textbox"]',
    'textarea[contenteditable="true"]'
  ];
  
  for (const selector of fallbackSelectors) {
    element = document.querySelector(selector);
    if (element) {
      console.log(`Found chat input using fallback selector: ${selector}`);
      return element;
    }
  }
  
  console.error('All chat input selectors failed');
  return null;
}

// Paste task content into the chat input (FR-504)
async function pasteTaskContent(chatInput, content) {
  // Clear the input
  chatInput.value = '';
  chatInput.focus();
  
  // Method 1: Use execCommand to simulate paste (for better compatibility)
  const previousValue = chatInput.value;
  chatInput.value = content;
  
  // Dispatch input event to trigger any listeners
  const inputEvent = new Event('input', { bubbles: true });
  chatInput.dispatchEvent(inputEvent);
  
  // Also try using the paste event directly
  const pasteEvent = new ClipboardEvent('paste', {
    bubbles: true,
    cancelable: true,
    clipboardData: new DataTransfer()
  });
  pasteEvent.clipboardData.setData('text', content);
  chatInput.dispatchEvent(pasteEvent);
  
  // Verify the content was set
  if (chatInput.value !== content) {
    // If direct value setting didn't work, try selection-based approach
    chatInput.focus();
    document.execCommand('insertText', false, content);
  }
  
  // Final verification
  if (chatInput.value !== content) {
    console.warn('Content may not have been fully pasted as expected');
  }
}

// Find send button using priority selectors (FR-505)
async function findSendButton() {
  console.log('Looking for send button...');
  
  // Try primary selector
  let sendButton = document.querySelector(config.selectors.sendButton);
  if (sendButton) {
    console.log('Found send button using primary selector:', config.selectors.sendButton);
    // Get the actual button element, not just the SVG
    const actualButton = sendButton.closest('button') || sendButton;
    return actualButton;
  }
  
  console.log('Primary selector failed, trying fallback selectors...');
  
  // Try specific selectors mentioned in PRD (FR-505a)
  const specificSelectors = [
    'button svg path[d*="L7.99946 1.50005"]',  // Send icon SVG path
  ];
  
  for (const selector of specificSelectors) {
    const pathElement = document.querySelector(selector);
    if (pathElement) {
      const button = pathElement.closest('button');
      if (button) {
        console.log(`Found send button using specific selector: ${selector}`);
        return button;
      }
    }
  }
  
  // Try general fallback selectors
  const fallbackSelectors = [
    'button[aria-label*="send"]',
    'button[title*="send"]',
    'button[type="submit"]',
    'button[data-testid*="send"]',
    'button:has(svg path[d*="send"])',  // CSS selector for button containing send icon
    'svg[data-testid*="send"]',
    'button:has(svg:only-child)'  // Button containing only an SVG (often send buttons)
  ];
  
  for (const selector of fallbackSelectors) {
    sendButton = document.querySelector(selector);
    if (sendButton) {
      console.log(`Found send button using fallback selector: ${selector}`);
      return sendButton;
    }
  }
  
  console.error('All send button selectors failed');
  return null;
}

// Click send button with fallback methods (FR-505)
async function clickSendButton(button) {
  // Method 1: Standard click
  try {
    button.click();
    console.log('Send button clicked via standard click');
    return true;
  } catch (e) {
    console.log('Standard click failed, trying alternative methods');
  }
  
  // Method 2: Dispatch mouse event
  try {
    const clickEvent = new MouseEvent('click', {
      view: window,
      bubbles: true,
      cancelable: true
    });
    button.dispatchEvent(clickEvent);
    console.log('Send button clicked via mouse event');
    return true;
  } catch (e) {
    console.log('Mouse event click failed');
  }
  
  // Method 3: Focus and press Enter (if it's an input context)
  try {
    button.focus();
    const keyEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      bubbles: true
    });
    button.dispatchEvent(keyEvent);
    console.log('Send button triggered via Enter key');
    return true;
  } catch (e) {
    console.log('Enter key method failed');
  }
  
  // If all methods fail
  console.error('All methods to click send button failed');
  return false;
}

// Wait for an element to appear
async function waitForElement(selector, timeout = 10000) {
  const startTime = Date.now();
  
  while (Date.now() - startTime < timeout) {
    // Try primary selector
    let element = document.querySelector(selector);
    if (element) {
      return element;
    }
    
    // Try fallback selectors for chat input (FR-503)
    const fallbackSelectors = [
      'textarea[placeholder*="How can I help"]',
      'textarea.bg-transparent.resize-none',
      'textarea[placeholder*="chat"]',
      'textarea[aria-label*="chat"]'
    ];
    
    for (const fallback of fallbackSelectors) {
      element = document.querySelector(fallback);
      if (element) {
        console.log(`Using fallback selector: ${fallback}`);
        return element;
      }
    }
    
    // Wait a bit before checking again
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  
  return null; // Element not found within timeout
}

// Wait for the copy button to appear (FR-601 to FR-611)
async function waitForCopyButton() {
  const timeout = config.timeouts.copyButton; // 20 minutes as per FR-1002
  const startTime = Date.now();
  
  console.log(`Waiting for copy button with timeout of ${timeout / 1000 / 60} minutes`);
  
  // Monitor for DOM changes to detect when the copy button appears
  return new Promise((resolve, reject) => {
    // Check immediately first
    let copyButton = findCopyButton();
    if (copyButton) {
      console.log('Copy button found immediately');
      resolve(copyButton);
      return;
    }
    
    // Set up timeout
    const timeoutId = setTimeout(() => {
      observer.disconnect();
      console.error('Copy button did not appear within timeout');
      resolve(null); // Resolve with null instead of rejecting, to match existing code
    }, timeout);
    
    // Set up MutationObserver to watch for when the copy button appears
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'childList' || mutation.type === 'attributes') {
          copyButton = findCopyButton();
          if (copyButton) {
            clearTimeout(timeoutId);
            observer.disconnect();
            console.log('Copy button detected via DOM observer');
            resolve(copyButton);
            return;
          }
        }
      }
    });
    
    // Start observing the entire document for changes
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden']
    });
  });
}

// Wait for the response to finish streaming by monitoring DOM changes
async function waitForResponseCompletion(stabilityDuration = 2000, maxWaitTime = 60000) {
  console.log('[WAIT COMPLETION] Monitoring response for completion...');
  
  const startTime = Date.now();
  let lastChangeTime = Date.now();
  let lastResponseLength = 0;
  
  return new Promise((resolve) => {
    const checkInterval = setInterval(() => {
      const currentTime = Date.now();
      
      // Check if max wait time exceeded
      if (currentTime - startTime > maxWaitTime) {
        console.log('[WAIT COMPLETION] Max wait time exceeded, assuming complete');
        clearInterval(checkInterval);
        resolve();
        return;
      }
      
      // Get current response length
      const responseContainers = document.querySelectorAll('[id^="response-content-container"]');
      if (responseContainers.length === 0) {
        return; // Keep waiting for response to appear
      }
      
      const lastResponse = responseContainers[responseContainers.length - 1];
      const currentLength = (lastResponse.innerText || lastResponse.textContent || '').length;
      
      // Check if response has changed
      if (currentLength !== lastResponseLength) {
        console.log(`[WAIT COMPLETION] Response still changing: ${lastResponseLength} -> ${currentLength} chars`);
        lastResponseLength = currentLength;
        lastChangeTime = currentTime;
      } else {
        // Check if response has been stable long enough
        const timeSinceLastChange = currentTime - lastChangeTime;
        if (timeSinceLastChange >= stabilityDuration) {
          console.log(`[WAIT COMPLETION] Response stable for ${timeSinceLastChange}ms, assuming complete`);
          clearInterval(checkInterval);
          resolve();
          return;
        }
      }
    }, 500); // Check every 500ms
  });
}

// Helper function to find the copy button using multiple strategies (FR-602)
function findCopyButton() {
  console.log('[COPY BUTTON SEARCH] Starting search...');

  // Find all potential copy buttons
  const allButtons = document.querySelectorAll('button');
  console.log(`[COPY BUTTON SEARCH] Found ${allButtons.length} total buttons on page`);

  const copyButtons = [];

  for (const button of allButtons) {
    // Check if it's a copy button (not regenerate)
    if (!isRegenerateButton(button)) {
      // Check for copy-related classes or SVG
      if (button.className.includes('copy-response-button') ||
          button.className.includes('copy-button') ||
          button.querySelector('svg path[d*="M4.875 4.66161"]')) {

        // Check if it's visible (not just group-hover:visible)
        const isVisible = button.classList.contains('visible') ||
                         (!button.classList.contains('invisible') &&
                          button.offsetParent !== null);

        console.log(`[COPY BUTTON SEARCH] Found copy button - visible: ${isVisible}`, button);

        if (isVisible) {
          copyButtons.push(button);
        }
      }
    }
  }

  if (copyButtons.length === 0) {
    console.log('[COPY BUTTON SEARCH] ✗ No visible copy buttons found');
    return null;
  }

  // Return the LAST copy button (most recent response)
  const selectedButton = copyButtons[copyButtons.length - 1];
  console.log(`[COPY BUTTON SEARCH] ✓ Selected last copy button (${copyButtons.length} total found)`, selectedButton);
  return selectedButton;
}

// Helper function to distinguish copy button from regenerate button (FR-611)
function isRegenerateButton(button) {
  const buttonClass = button.className.toLowerCase();

  // First, check if it's explicitly a copy button
  if (buttonClass.includes('copy-response-button') ||
      buttonClass.includes('copy-button')) {
    console.log('[isRegenerateButton] Identified as COPY button by class');
    return false;
  }

  // Check for copy icon SVG path
  if (button.querySelector('svg path[d*="M4.875 4.66161"]')) {
    console.log('[isRegenerateButton] Identified as COPY button by SVG path');
    return false;
  }

  // Check if it's explicitly a regenerate button
  if (buttonClass.includes('regenerate-response-button') ||
      buttonClass.includes('regenerate-button')) {
    console.log('[isRegenerateButton] Identified as REGENERATE button by class');
    return true;
  }

  // Check button text and attributes for regenerate indicators
  const buttonText = button.textContent ? button.textContent.toLowerCase() : '';
  const buttonTitle = button.title ? button.title.toLowerCase() : '';
  const buttonAriaLabel = button.getAttribute('aria-label') ?
    button.getAttribute('aria-label').toLowerCase() : '';

  // More specific regenerate indicators (removed generic 're', 'new')
  const regenerateIndicators = [
    'refresh', 'regenerate', 'retry', 'replay', 'reset',
    'restart', 'rethink', 'reformulate', 'rewind',
    'try again'
  ];

  for (const indicator of regenerateIndicators) {
    if (buttonText.includes(indicator) ||
        buttonTitle.includes(indicator) ||
        buttonAriaLabel.includes(indicator)) {
      console.log(`[isRegenerateButton] Identified as REGENERATE button by text: ${indicator}`);
      return true;
    }
  }

  console.log('[isRegenerateButton] Not identified as regenerate button');
  return false;
}

// Extract response text directly from the DOM (more reliable than clipboard)
function extractResponseFromDOM() {
  console.log('[EXTRACT RESPONSE] Starting DOM extraction...');

  // Find all response containers
  const responseContainers = document.querySelectorAll('[id^="response-content-container"]');
  console.log(`[EXTRACT RESPONSE] Found ${responseContainers.length} response containers`);

  if (responseContainers.length === 0) {
    console.error('[EXTRACT RESPONSE] No response containers found');
    return null;
  }

  // Get the last response (most recent)
  const lastResponse = responseContainers[responseContainers.length - 1];
  console.log('[EXTRACT RESPONSE] Selected last response container');

  // Debug: Log the full HTML structure to find artifact location
  console.log('[EXTRACT RESPONSE] Response container HTML structure:', lastResponse.outerHTML.substring(0, 500));

  let responseText = '';

  // Try multiple strategies to find artifact content
  
  // Strategy 1: Look for code blocks with various selectors
  const codeSelectors = [
    'pre code',
    'code[class*="language"]',
    '.code-block',
    '[class*="artifact"]',
    '[data-artifact]',
    'pre',
    '.hljs'
  ];

  for (const selector of codeSelectors) {
    const elements = lastResponse.querySelectorAll(selector);
    if (elements.length > 0) {
      console.log(`[EXTRACT RESPONSE] Found ${elements.length} elements with selector: ${selector}`);
      for (const elem of elements) {
        const text = elem.innerText || elem.textContent;
        if (text && text.trim().length > 50) { // Only include substantial content
          responseText += text + '\n\n';
        }
      }
      if (responseText.trim() !== '') break;
    }
  }

  // Strategy 2: If no code blocks, get all text but filter out buttons/UI
  if (!responseText || responseText.trim() === '') {
    console.log('[EXTRACT RESPONSE] No code blocks found, extracting full text');
    const fullText = lastResponse.innerText || lastResponse.textContent;
    
    // Split by lines and filter out UI elements
    const lines = fullText.split('\n').filter(line => {
      const trimmed = line.trim();
      // Filter out common UI text
      return trimmed !== '' && 
             !trimmed.match(/^(Generate|Copy|Regenerate|Download)/i) &&
             trimmed.length > 0;
    });
    
    responseText = lines.join('\n');
  }

  if (!responseText || responseText.trim() === '') {
    console.error('[EXTRACT RESPONSE] Response container is empty after all extraction attempts');
    return null;
  }

  console.log(`[EXTRACT RESPONSE] Extracted ${responseText.length} characters`);
  console.log(`[EXTRACT RESPONSE] Preview: ${responseText.substring(0, 200)}`);
  return responseText.trim();
}

// Enhanced copy functionality with better clipboard access (FR-605)
async function getCopiedText() {
  try {
    // Use fallback method first to avoid permission prompts
    console.log('Attempting to read clipboard using fallback method...');
    const result = await readClipboardFallback();
    if (result && result.trim() !== '') {
      console.log('Retrieved text from clipboard using fallback method');
      return result.trim();
    }

    // If fallback failed, try modern API (may trigger permission prompt)
    console.log('Fallback failed, trying modern clipboard API...');
    if (navigator.clipboard && window.isSecureContext) {
      // Ensure window is focused
      window.focus();

      // Wait for clipboard content
      await new Promise(resolve => setTimeout(resolve, 800));

      const text = await navigator.clipboard.readText();
      if (text && text.trim() !== '') {
        console.log('Retrieved text from clipboard using modern API');
        return text.trim();
      }
    }

    console.warn('Could not retrieve any text from clipboard');
    return null;
  } catch (error) {
    console.error('Error accessing clipboard:', error);
    return null;
  }
}

// Error handling and retry logic for content script (FR-903, FR-904)
async function retryOnError(taskId, operation, maxRetries = 3, delay = 2000) {
  let lastError;
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      console.log(`Attempt ${attempt + 1} of ${maxRetries} for operation`);
      const result = await operation();
      
      if (result !== null) {
        return result; // Operation succeeded
      }
    } catch (error) {
      lastError = error;
      console.error(`Attempt ${attempt + 1} failed:`, error.message);
      
      // Report the error to background but don't stop the retry process
      if (attempt < maxRetries - 1) {
        // Wait before retrying
        await new Promise(resolve => setTimeout(resolve, delay * (attempt + 1))); // Exponential backoff
      }
    }
  }
  
  // All retries failed
  throw new Error(`Operation failed after ${maxRetries} attempts: ${lastError.message}`);
}

// Get text from clipboard (FR-605)
async function getCopiedText() {
  try {
    // Modern clipboard API (if permissions allow)
    if (navigator.clipboard && window.isSecureContext) {
      // Small delay to ensure clipboard has the content
      await new Promise(resolve => setTimeout(resolve, 500));
      const text = await navigator.clipboard.readText();
      if (text && text.trim() !== '') {
        console.log('Retrieved text from clipboard using modern API');
        return text;
      }
    }
    
    // Fallback: try to access clipboard using a hidden textarea
    return await readClipboardFallback();
  } catch (error) {
    console.error('Error accessing clipboard:', error);
    return await readClipboardFallback();
  }
}

// Fallback method to read clipboard
async function readClipboardFallback() {
  // Create a hidden textarea to paste into
  const textarea = document.createElement('textarea');
  textarea.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 2em;
    height: 2em;
    padding: 0;
    border: none;
    outline: none;
    boxShadow: none;
    background: transparent;
    color: transparent;
    font-size: 12px;
  `;
  
  document.body.appendChild(textarea);
  textarea.focus();
  
  try {
    // Execute paste command
    document.execCommand('paste');
    const pastedText = textarea.value;
    
    // Clean up
    document.body.removeChild(textarea);
    
    if (pastedText && pastedText.trim() !== '') {
      console.log('Retrieved text from clipboard using fallback method');
      return pastedText;
    }
  } catch (error) {
    console.error('Error during clipboard fallback:', error);
  } finally {
    // Clean up even if error occurred
    if (document.body.contains(textarea)) {
      document.body.removeChild(textarea);
    }
  }
  
  return null;
}

// Configuration object (FR-1002 to FR-1003)
const config = {
  timeouts: {
    pageLoad: 30000,
    copyButton: 1200000,      // 20 minutes (FR-1002)
    taskExecution: 1200000
  },
  selectors: {
    chatInput: 'textarea#chat-input',  // Verified from PRD (FR-1002)
    copyButton: 'button.copy-response-button',  // Verified from PRD
    sendButton: 'button svg.size-4\\.25'  // SVG selector for send button
  }
};