// config.js
// Configuration for the MCP AI Task Delegator Chrome Extension

console.log('Loading extension configuration');

// Configuration with defaults as specified in PRD
const configExtension = {
  timeouts: {
    pageLoad: 30000,          // 30 seconds (FR-1002)
    copyButton: 1200000,      // 20 minutes (FR-1002) 
    taskExecution: 1200000,   // 20 minutes (FR-1002)
  },
  selectors: {
    chatInput: 'textarea#chat-input',  // Verified from PRD (FR-1002)
    copyButton: 'button.copy-response-button',  // Verified from PRD
    sendButton: 'button svg.size-4\\.25',  // SVG selector for send button
  },
  advanced: {
    autoCloseTabs: true,      // Always true per PRD (FR-1007)
    debugMode: false
  },
  jsonOutput: {
    directory: './responses',
    mode: 'single',           // 'single' or 'append'
    filename: 'response_{taskId}.json'
  },
  dedicatedWindow: {
    create: true,             // Always true per PRD (FR-1007)
    title: 'MCP AI Task Delegator',
    position: { x: 100, y: 100 },
    size: { width: 1200, height: 800 }
  }
};

// Export for modules if needed
if (typeof module !== 'undefined' && module.exports) {
  module.exports = configExtension;
}