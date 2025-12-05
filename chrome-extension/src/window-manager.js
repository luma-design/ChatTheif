// window-manager.js
// Manages the dedicated browser window for tasks

console.log('Window manager loaded');

// Configuration for dedicated window
const windowConfig = {
  create: true,
  title: 'MCP AI Task Delegator',
  position: { x: 100, y: 100 },
  size: { width: 1200, height: 800 }
};

// Keep track of the dedicated window
let dedicatedWindowId = null;

// Create or get the dedicated window for tasks
async function createDedicatedWindow() {
  // Check if we already have a dedicated window
  if (dedicatedWindowId) {
    try {
      const window = await chrome.windows.get(dedicatedWindowId);
      if (window) {
        return dedicatedWindowId;
      }
    } catch (error) {
      // Window doesn't exist, continue to create a new one
      console.log('Dedicated window no longer exists, creating a new one');
    }
  }

  // Create a new dedicated window
  const window = await chrome.windows.create({
    url: 'https://chat.z.ai/',
    type: 'normal',
    width: windowConfig.size.width,
    height: windowConfig.size.height,
    left: windowConfig.position.x,
    top: windowConfig.position.y,
    focused: false  // Don't focus the window to avoid interrupting user
  });

  dedicatedWindowId = window.id;
  console.log(`Created dedicated window with ID: ${dedicatedWindowId}`);
  
  return dedicatedWindowId;
}

// Check if a window is our dedicated task window
function isDedicatedWindow(windowId) {
  return dedicatedWindowId === windowId;
}

// Handle window removal (if dedicated window is closed by user)
chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === dedicatedWindowId) {
    // Dedicated window was closed, reset the ID so a new one will be created
    dedicatedWindowId = null;
    console.log('Dedicated window was closed, will create new one for next task');
  }
});

// Export functions for use in background.js
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    createDedicatedWindow,
    isDedicatedWindow
  };
}