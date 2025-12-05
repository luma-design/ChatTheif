// config-manager.js
// Configuration management for MCP server
const fs = require('fs').promises;
const path = require('path');

const CONFIG_FILE_PATH = './config.json';

// Default configuration following PRD specifications
const defaultConfig = {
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
  jsonOutput: {
    directory: './responses',
    mode: 'single',           // 'single' or 'append' (FR-1003)
    filename: 'response_{taskId}.json'
  },
  advanced: {
    debugMode: false
  },
  dedicatedWindow: {
    create: true,             // Always true per PRD (FR-1007)
    title: 'MCP AI Task Delegator',
    position: { x: 100, y: 100 },
    size: { width: 1200, height: 800 }
  },
  retry: {
    maxAttempts: 3,
    baseDelay: 2000
  }
};

// Load configuration from file or use defaults
async function loadConfig() {
  try {
    // Ensure config directory exists
    await fs.mkdir(path.dirname(CONFIG_FILE_PATH), { recursive: true });
    
    // Try to read the config file
    const configData = await fs.readFile(CONFIG_FILE_PATH, 'utf8');
    const fileConfig = JSON.parse(configData);
    
    // Merge with defaults to ensure all required fields exist
    const config = deepMerge(defaultConfig, fileConfig);
    
    console.log('Configuration loaded from file');
    return config;
  } catch (error) {
    if (error.code === 'ENOENT') {
      // Config file doesn't exist, use defaults and create file
      console.log('Configuration file not found, using defaults and creating file');
      await saveConfig(defaultConfig);
      return defaultConfig;
    } else if (error instanceof SyntaxError) {
      // Config file exists but has invalid JSON, use defaults
      console.error('Configuration file has invalid JSON, using defaults:', error.message);
      await saveConfig(defaultConfig);
      return defaultConfig;
    } else {
      // Other error occurred, use defaults
      console.error('Error loading configuration, using defaults:', error.message);
      return defaultConfig;
    }
  }
}

// Save configuration to file
async function saveConfig(config) {
  try {
    // Ensure the directory exists
    await fs.mkdir(path.dirname(CONFIG_FILE_PATH), { recursive: true });
    
    // Write the config to file in a formatted way
    await fs.writeFile(CONFIG_FILE_PATH, JSON.stringify(config, null, 2));
    console.log('Configuration saved to file');
  } catch (error) {
    console.error('Error saving configuration:', error.message);
  }
}

// Validate configuration values (FR-1006)
function validateConfig(config) {
  const errors = [];
  
  // Validate timeouts
  if (typeof config.timeouts.pageLoad !== 'number' || config.timeouts.pageLoad < 1000) {
    errors.push('pageLoad timeout must be a number >= 1000ms');
  }
  if (typeof config.timeouts.copyButton !== 'number' || config.timeouts.copyButton < 30000) {
    errors.push('copyButton timeout must be a number >= 30000ms (30 seconds)');
  }
  if (typeof config.timeouts.taskExecution !== 'number' || config.timeouts.taskExecution < 30000) {
    errors.push('taskExecution timeout must be a number >= 30000ms (30 seconds)');
  }
  
  // Validate selectors
  if (typeof config.selectors.chatInput !== 'string' || config.selectors.chatInput.trim() === '') {
    errors.push('chatInput selector must be a non-empty string');
  }
  if (typeof config.selectors.copyButton !== 'string' || config.selectors.copyButton.trim() === '') {
    errors.push('copyButton selector must be a non-empty string');
  }
  if (typeof config.selectors.sendButton !== 'string' || config.selectors.sendButton.trim() === '') {
    errors.push('sendButton selector must be a non-empty string');
  }
  
  // Validate JSON output
  if (typeof config.jsonOutput.directory !== 'string' || config.jsonOutput.directory.trim() === '') {
    errors.push('JSON output directory must be a non-empty string');
  }
  if (!['single', 'append'].includes(config.jsonOutput.mode)) {
    errors.push('JSON output mode must be either "single" or "append"');
  }
  if (typeof config.jsonOutput.filename !== 'string' || config.jsonOutput.filename.trim() === '') {
    errors.push('JSON output filename must be a non-empty string');
  }
  
  return {
    valid: errors.length === 0,
    errors
  };
}

// Deep merge function to merge configurations
function deepMerge(target, source) {
  const result = { ...target };
  
  for (const key in source) {
    if (source.hasOwnProperty(key)) {
      if (typeof source[key] === 'object' && source[key] !== null && !Array.isArray(source[key])) {
        result[key] = deepMerge(result[key] || {}, source[key]);
      } else {
        result[key] = source[key];
      }
    }
  }
  
  return result;
}

// Update configuration with validation
async function updateConfig(updates) {
  const currentConfig = await loadConfig();
  const newConfig = deepMerge(currentConfig, updates);
  
  const validation = validateConfig(newConfig);
  if (!validation.valid) {
    throw new Error(`Configuration validation failed: ${validation.errors.join(', ')}`);
  }
  
  await saveConfig(newConfig);
  return newConfig;
}

module.exports = {
  loadConfig,
  saveConfig,
  validateConfig,
  updateConfig,
  defaultConfig
};