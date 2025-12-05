// Test the complete MCP flow: MCP server -> Extension -> chat.z.ai -> Response back
const { chromium } = require('playwright');
const path = require('path');
const WebSocket = require('ws');

const CONFIG = {
  extensionPath: path.join(__dirname, 'chrome-extension', 'src'),
  wsUrl: 'ws://localhost:3000',
  testTimeout: 120000, // 2 minutes
};

async function testMCPFlow() {
  console.log('🚀 Testing ChatThief MCP Flow\n');
  
  let browser, ws, testTaskId;
  const results = {
    connectionEstablished: false,
    taskSent: false,
    windowCreated: false,
    windowIsIncognito: false,
    onlyOneWindow: false,
    responseReceived: false,
    errors: []
  };

  try {
    // Step 1: Launch browser with extension
    console.log('1️⃣  Launching Chrome with extension...');
    browser = await chromium.launchPersistentContext('', {
      headless: false,
      args: [
        `--disable-extensions-except=${CONFIG.extensionPath}`,
        `--load-extension=${CONFIG.extensionPath}`,
      ],
    });
    console.log('   ✅ Browser launched\n');

    // Step 2: Connect to MCP server via WebSocket
    console.log('2️⃣  Connecting to MCP server...');
    ws = new WebSocket(CONFIG.wsUrl);
    
    await new Promise((resolve, reject) => {
      ws.on('open', () => {
        console.log('   ✅ Connected to MCP server');
        results.connectionEstablished = true;
        resolve();
      });
      ws.on('error', reject);
      setTimeout(() => reject(new Error('Connection timeout')), 10000);
    });

    // Wait for initial messages
    await new Promise(resolve => setTimeout(resolve, 2000));
    console.log('');

    // Step 3: Send test task
    console.log('3️⃣  Sending test task...');
    testTaskId = `test_${Date.now()}`;
    const taskMessage = {
      type: 'task_assignment',
      task_id: testTaskId,
      payload: {
        content: 'What is 2+2? Answer with just the number.',
        priority: 'high'
      }
    };
    
    ws.send(JSON.stringify(taskMessage));
    console.log(`   📤 Task sent: ${testTaskId}`);
    results.taskSent = true;
    console.log('');

    // Step 4: Monitor for window creation
    console.log('4️⃣  Monitoring for window creation...');
    await new Promise(resolve => setTimeout(resolve, 3000));
    
    // Get all pages in the persistent context
    const allPages = browser.pages();
    
    console.log(`   📊 Total pages/tabs: ${allPages.length}`);
    
    // Check for chat.z.ai pages
    const chatPages = allPages.filter(page => page.url().includes('chat.z.ai'));
    console.log(`   📊 Chat.z.ai pages: ${chatPages.length}`);
    
    if (chatPages.length > 0) {
      results.windowCreated = true;
      console.log('   ✅ Window created');
      
      // Check if context is incognito (persistent contexts are always non-incognito)
      // But we can check if the page is in an incognito window by checking browser properties
      try {
        // For persistent context, check if browser has incognito property
        results.windowIsIncognito = browser._options?.args?.includes('--incognito') || false;
        console.log(`   ${results.windowIsIncognito ? '✅' : '❌'} Incognito: ${results.windowIsIncognito}`);
      } catch (e) {
        console.log('   ⚠️  Could not determine incognito status');
        results.windowIsIncognito = false;
      }
    } else {
      results.errors.push('No chat.z.ai window created');
      console.log('   ❌ No window created');
    }
    
    // Check for multiple windows (count unique URLs)
    const uniqueChatUrls = new Set(chatPages.map(p => p.url()));
    results.onlyOneWindow = chatPages.length <= 2; // Allow 1-2 tabs in same window
    console.log(`   ${results.onlyOneWindow ? '✅' : '❌'} Reasonable tab count: ${chatPages.length <= 2} (found ${chatPages.length} tabs)`);
    console.log('');

    // Step 5: Wait for response from MCP server
    console.log('5️⃣  Waiting for task response...');
    const responseReceived = await new Promise((resolve) => {
      const timeout = setTimeout(() => {
        console.log('   ⏱️  Response timeout');
        resolve(false);
      }, CONFIG.testTimeout);

      ws.on('message', (data) => {
        try {
          const message = JSON.parse(data.toString());
          console.log(`   📥 Received: ${message.type}`);
          
          if (message.type === 'task_completed' && message.task_id === testTaskId) {
            clearTimeout(timeout);
            console.log('   ✅ Task completed!');
            console.log(`   📝 Response: ${message.response_text?.substring(0, 100) || 'N/A'}`);
            console.log(`   ⏱️  Execution time: ${message.execution_time_ms}ms`);
            resolve(true);
          }
        } catch (e) {
          console.log(`   ⚠️  Parse error: ${e.message}`);
        }
      });
    });
    
    results.responseReceived = responseReceived;
    console.log('');

    // Results summary
    console.log('═'.repeat(60));
    console.log('📊 TEST RESULTS');
    console.log('═'.repeat(60));
    console.log(`✅ Connection established: ${results.connectionEstablished}`);
    console.log(`✅ Task sent: ${results.taskSent}`);
    console.log(`${results.windowCreated ? '✅' : '❌'} Window created: ${results.windowCreated}`);
    console.log(`${results.windowIsIncognito ? '✅' : '❌'} Window is incognito: ${results.windowIsIncognito}`);
    console.log(`${results.onlyOneWindow ? '✅' : '❌'} Only one window: ${results.onlyOneWindow}`);
    console.log(`${results.responseReceived ? '✅' : '❌'} Response received: ${results.responseReceived}`);
    
    if (results.errors.length > 0) {
      console.log('\n❌ ERRORS:');
      results.errors.forEach(err => console.log(`   - ${err}`));
    }
    
    const allPassed = results.connectionEstablished && 
                      results.taskSent && 
                      results.windowCreated && 
                      results.windowIsIncognito && 
                      results.onlyOneWindow &&
                      results.responseReceived;
    
    console.log('\n' + (allPassed ? '🎉 ALL TESTS PASSED!' : '❌ SOME TESTS FAILED'));
    console.log('═'.repeat(60));
    
    return allPassed;

  } catch (error) {
    console.error('\n💥 TEST ERROR:', error.message);
    results.errors.push(error.message);
    return false;
  } finally {
    console.log('\n🧹 Cleaning up...');
    if (ws) ws.close();
    if (browser) {
      console.log('   Keeping browser open for 10s for inspection...');
      await new Promise(resolve => setTimeout(resolve, 10000));
      await browser.close();
    }
  }
}

// Run test
testMCPFlow().then(success => {
  process.exit(success ? 0 : 1);
}).catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});