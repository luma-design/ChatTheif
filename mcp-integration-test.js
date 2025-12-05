// Integration test using ChatThief MCP
// This script tests the full flow: MCP -> Extension -> chat.z.ai -> Response

const path = require('path');
const fs = require('fs');

// Configuration
const TEST_CONFIG = {
  testMessage: 'Write a simple "Hello, World!" program in Python. Be concise.',
  timeoutMinutes: 5,
  responseDir: path.join(__dirname, 'mcp-server', 'responses'),
};

console.log('╔═══════════════════════════════════════════════════════════╗');
console.log('║       ChatThief MCP Integration Test                     ║');
console.log('╚═══════════════════════════════════════════════════════════╝');
console.log('');

async function runMCPTest() {
  console.log('📋 Test Configuration:');
  console.log(`   Message: "${TEST_CONFIG.testMessage}"`);
  console.log(`   Timeout: ${TEST_CONFIG.timeoutMinutes} minutes`);
  console.log(`   Response directory: ${TEST_CONFIG.responseDir}`);
  console.log('');
  
  // Ensure response directory exists
  if (!fs.existsSync(TEST_CONFIG.responseDir)) {
    console.log('📁 Creating response directory...');
    fs.mkdirSync(TEST_CONFIG.responseDir, { recursive: true });
  }
  
  console.log('🚀 Submitting task via MCP...');
  console.log('');
  console.log('INSTRUCTIONS FOR CLAUDE:');
  console.log('Please use the chatthief:submit_task_to_chatai tool with:');
  console.log(`  - task_content: "${TEST_CONFIG.testMessage}"`);
  console.log(`  - timeout_minutes: ${TEST_CONFIG.testoutMinutes}`);
  console.log('  - priority: normal');
  console.log('');
  console.log('After submission, monitor the task status and retrieve the result.');
  console.log('');
}

// Run the test
runMCPTest();

module.exports = { TEST_CONFIG };
