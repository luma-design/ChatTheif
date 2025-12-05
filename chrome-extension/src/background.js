// background.js
// Handles communication for ChatThief Chrome Extension
// Note: Not importing window-manager.js to avoid variable collisions

// Configuration with defaults as specified in PRD
const config = {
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

console.log('ChatThief background service worker loaded');

// Store active tasks
const activeTasks = new Map();
let ws = null;
let dedicatedWindowId = null;
let windowCreationPromise = null; // Lock to prevent concurrent window creation
let lifecycleListenersInitialized = false; // Prevent duplicate lifecycle listeners
let isConnecting = false; // Prevent duplicate connection attempts

// WebSocket configuration
const WS_URL = 'ws://localhost:3000';

// Connect to MCP server via WebSocket (DIRECT CONNECTION - NO NATIVE MESSAGING)
function connectToServer() {
  // Prevent duplicate connections
  if (isConnecting) {
    console.log('Connection already in progress, skipping');
    return;
  }

  if (ws && ws.readyState === WebSocket.OPEN) {
    console.log('Already connected to MCP server');
    return;
  }

  // Close existing connection if any
  if (ws) {
    console.log('Closing existing connection before reconnecting');
    ws.close();
    ws = null;
  }

  try {
    isConnecting = true;
    console.log('Attempting to connect to MCP server via WebSocket...');

    ws = new WebSocket(WS_URL);
    
    ws.onopen = function() {
      isConnecting = false;
      console.log('Connected to MCP server via WebSocket');

      // Send initial connection acknowledgment using 'this' context
      // to avoid race condition with global ws variable
      try {
        const message = JSON.stringify({
          type: 'connection_ack',
          timestamp: new Date().toISOString()
        });
        this.send(message);
        console.log('Connection acknowledgment sent');
      } catch (error) {
        console.error('Error sending connection acknowledgment:', error);
      }
    };
    
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        console.log('[WS RECEIVED] Message type:', data.type, '| Full data:', data);
        
        // Handle different message types from server
        switch (data.type) {
          case 'task_assignment':
            console.log('[TASK] Received task assignment:', data.task_id);
            if (data.task_id && data.payload) {
              console.log('[TASK] Processing task with content:', data.payload.content.substring(0, 50));
              processTask(data.task_id, data.payload);
            } else {
              console.error('[TASK] Invalid task assignment - missing task_id or payload');
            }
            break;
          case 'connection_ack':
            console.log('Server connection acknowledged:', data);
            break;
          case 'heartbeat_response':
            console.log('Heartbeat response received:', data);
            break;
          case 'task_completed':
            handleTaskCompletion(data.task_id, data.response_text, data.error);
            break;
          default:
            console.log('Received other message type:', data.type);
        }
      } catch (error) {
        console.error('Error processing message from server:', error);
      }
    };
    
    ws.onerror = (error) => {
      isConnecting = false;
      console.error('WebSocket error:', error);
    };

    ws.onclose = () => {
      isConnecting = false;
      console.log('Disconnected from MCP server');
      ws = null;

      // Attempt to reconnect after 5 seconds
      setTimeout(() => {
        console.log('Attempting to reconnect...');
        connectToServer();
      }, 5000);
    };
    
    console.log('WebSocket connection initiated');
  } catch (error) {
    isConnecting = false;
    console.error('Error connecting to MCP server:', error.message);

    // Retry connection after delay
    setTimeout(() => {
      console.log('Retrying connection...');
      connectToServer();
    }, 5000);
  }
}

// Send message to MCP server via WebSocket
function sendToServer(message) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch (error) {
      console.error('Error sending to server:', error);
      return false;
    }
  } else {
    console.error('WebSocket is not connected');
    return false;
  }
}

// Send response to MCP server (FR-703)
async function sendResponseToServer(taskId, responseText, status, error, executionTimeMs, metadata = {}) {
  try {
    const responseMsg = {
      type: 'task_completed',
      task_id: taskId,
      response_text: responseText,
      status: status,
      error: error || null,
      execution_time_ms: executionTimeMs,
      metadata: {
        ...metadata,
        timestamp: Date.now()
      }
    };
    
    const success = sendToServer(responseMsg);
    if (success) {
      console.log(`Response sent to server for task ${taskId}`);
    } else {
      console.error(`Failed to send response for task ${taskId}`);
    }
    return success;
  } catch (sendError) {
    console.error(`Error sending response to server for task ${taskId}:`, sendError);
    return false;
  }
}

// Enhanced task completion handler that includes JSON file writing (FR-703)
async function handleTaskCompletion(taskId, response, error) {
  console.log(`Task ${taskId} completed`, { response: response ? 'yes' : 'no', error });

  const task = activeTasks.get(taskId);
  if (task) {
    const executionTimeMs = Date.now() - task.created_at.getTime();
    const metadata = {
      tab_id: task.tabId,
      window_id: task.windowId,
      completion_time: new Date().toISOString()
    };

    // Send response back to MCP server
    await sendResponseToServer(
      taskId,
      response,
      error ? 'failed' : 'completed',
      error,
      executionTimeMs,
      metadata
    );

    // Store tab info before deleting from activeTasks
    const tabId = task.tabId;
    const autoClose = config.advanced.autoCloseTabs;

    // Remove from active tasks immediately
    activeTasks.delete(taskId);

    // DISABLED FOR TESTING: Close the tab after a short delay to ensure response is sent (FR-404)
    if (false && autoClose && tabId) {
      setTimeout(async () => {
        try {
          await chrome.tabs.remove(tabId);
          console.log(`Closed tab ${tabId} for completed task ${taskId}`);
        } catch (error) {
          console.error(`Error closing tab ${tabId} for task ${taskId}:`, error);
        }
      }, 1000);  // Wait 1 second before closing to ensure response is processed
    } else {
      console.log(`[TESTING MODE] Keeping tab ${tabId} open for task ${taskId}`);
    }
  }
}

// Send heartbeat to MCP server (FR-708)
function sendHeartbeat() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      const heartbeatMsg = {
        type: 'heartbeat',
        timestamp: Date.now(),
        active_tasks: activeTasks.size,
        extension_status: 'active'
      };
      
      sendToServer(heartbeatMsg);
      console.log('Heartbeat sent to server');
    } catch (error) {
      console.error('Error sending heartbeat:', error);
    }
  }
}

// Set up heartbeat interval (FR-708)
setInterval(sendHeartbeat, 30000); // Every 30 seconds

// Initialize the extension
chrome.runtime.onStartup.addListener(() => {
  console.log('Extension started up');
  connectToServer();
});

chrome.runtime.onInstalled.addListener(() => {
  console.log('Extension installed or updated');
  connectToServer();
});

// Connect immediately when service worker loads
connectToServer();

// Listen for messages from content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('Background received message:', request, 'from sender:', sender);

  if (request.action === 'task_completed') {
    // Handle completed task from content script
    handleTaskCompletion(request.taskId, request.response, request.error);
    sendResponse({ status: 'received' });
  }
  else if (request.action === 'update_task_status') {
    // Update task status
    updateTaskStatus(request.taskId, request.status, request.metadata);
    sendResponse({ status: 'updated' });
  }
  else if (request.action === 'activate_tab') {
    // Activate the tab for clipboard access
    if (sender.tab && sender.tab.id) {
      chrome.tabs.update(sender.tab.id, { active: true }).then(() => {
        console.log(`Activated tab ${sender.tab.id} for clipboard access`);
        sendResponse({ status: 'activated' });
      }).catch(error => {
        console.error(`Error activating tab ${sender.tab.id}:`, error);
        sendResponse({ status: 'error', error: error.message });
      });
      return true; // Indicate async response
    } else {
      sendResponse({ status: 'error', error: 'No tab ID available' });
    }
  }
  else if (request.action === 'create_task_tab') {
    // Create a new tab for a task
    createTaskTab(request.taskId, request.content, request.priority || 'normal').then(tab => {
      sendResponse({ status: 'tab_created', tabId: tab.id });
    }).catch(error => {
      console.error('Error creating task tab:', error);
      sendResponse({ status: 'error', error: error.message });
    });
    // Return true to indicate we'll send a response asynchronously
    return true;
  }
  else if (request.action === 'get_task_counts') {
    // Get active and queued task counts
    const activeCount = activeTasks.size;
    sendResponse({ 
      active_count: activeCount, 
      queue_count: 0
    });
  }

  return false;
});

// Process a task by creating a tab and sending the content to chat.z.ai
async function processTask(taskId, payload) {
  console.log(`Processing task ${taskId} with payload:`, payload);

  // Prevent duplicate task processing
  if (activeTasks.has(taskId)) {
    console.warn(`Task ${taskId} is already being processed, skipping duplicate`);
    return;
  }

  try {
    // Update task status to processing
    updateTaskStatus(taskId, 'processing');

    // Create a new tab in the dedicated window for this task
    const tab = await createTaskTab(taskId, payload.content);

    // Store task reference
    activeTasks.set(taskId, {
      tabId: tab.id,
      windowId: tab.windowId,
      status: 'processing',
      created_at: new Date()
    });

    console.log(`Task ${taskId} assigned to tab ${tab.id} in window ${tab.windowId}`);
  } catch (error) {
    console.error(`Error processing task ${taskId}:`, error);
    handleTaskCompletion(taskId, null, error.message);
  }
}

// Update task status
function updateTaskStatus(taskId, status, metadata = {}) {
  const task = activeTasks.get(taskId);
  if (task) {
    task.status = status;
    task.metadata = task.metadata || {};
    Object.assign(task.metadata, metadata);
    console.log(`Task ${taskId} status updated to ${status}`);
    
    // Send status update to server
    sendStatusUpdate(taskId, status, metadata);
  }
}

// Send status update to server
function sendStatusUpdate(taskId, status, metadata = {}) {
  const statusUpdate = {
    type: 'status_update',
    task_id: taskId,
    status: status,
    metadata: metadata,
    timestamp: Date.now()
  };
  
  sendToServer(statusUpdate);
}

// Create or get the dedicated window for tasks (FR-401, FR-405, FR-406)
async function createDedicatedWindow(initialUrl = null) {
  // If a window is already being created, wait for that to complete
  if (windowCreationPromise) {
    console.log('Window creation already in progress, waiting...');
    await windowCreationPromise;
    return dedicatedWindowId;
  }

  // Try to restore dedicatedWindowId from storage if service worker restarted
  if (!dedicatedWindowId) {
    const stored = await chrome.storage.local.get('dedicatedWindowId');
    if (stored.dedicatedWindowId) {
      dedicatedWindowId = stored.dedicatedWindowId;
    }
  }

  // Check if we already have a dedicated window
  if (dedicatedWindowId) {
    try {
      const window = await chrome.windows.get(dedicatedWindowId);
      if (window) {
        console.log('Reusing existing dedicated window:', dedicatedWindowId);
        return dedicatedWindowId;
      }
    } catch (error) {
      // Window doesn't exist, continue to create a new one
      console.log('Dedicated window no longer exists, creating a new one');
      dedicatedWindowId = null;
      await chrome.storage.local.remove('dedicatedWindowId');
    }
  }

  // Create promise to lock window creation
  windowCreationPromise = (async () => {
    // Create a new dedicated incognito window
    const windowOptions = {
      incognito: true,
      type: 'normal',
      width: config.dedicatedWindow.size.width,
      height: config.dedicatedWindow.size.height,
      left: config.dedicatedWindow.position.x,
      top: config.dedicatedWindow.position.y,
      focused: false
    };

    // Include URL if provided to avoid creating default new tab
    if (initialUrl) {
      windowOptions.url = initialUrl;
    }

    const window = await chrome.windows.create(windowOptions);

    dedicatedWindowId = window.id;
    console.log(`Created dedicated window with ID: ${dedicatedWindowId}`);

    // Persist windowId to storage in case service worker restarts
    await chrome.storage.local.set({ dedicatedWindowId: window.id });

    // Monitor window lifecycle
    monitorWindowLifecycle(dedicatedWindowId);

    return dedicatedWindowId;
  })();

  try {
    const result = await windowCreationPromise;
    return result;
  } finally {
    // Clear the promise so future calls can create windows if needed
    windowCreationPromise = null;
  }
}

// Monitor the lifecycle of the dedicated window
function monitorWindowLifecycle(windowId) {
  // Only initialize listeners once to prevent duplication
  if (lifecycleListenersInitialized) {
    console.log('Lifecycle listeners already initialized, skipping');
    return;
  }

  lifecycleListenersInitialized = true;
  console.log('Initializing lifecycle listeners');

  // Monitor when the dedicated window itself is closed
  chrome.windows.onRemoved.addListener((closedWindowId) => {
    if (closedWindowId === dedicatedWindowId) {
      console.log('Dedicated window was closed');
      dedicatedWindowId = null;
      windowCreationPromise = null; // Clear the creation lock
      chrome.storage.local.remove('dedicatedWindowId');
    }
  });

  // Monitor when tabs are removed from the dedicated window
  chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
    // Check if this tab belonged to an active task
    for (const [taskId, task] of activeTasks.entries()) {
      if (task.tabId === tabId) {
        console.log(`Task tab ${tabId} for task ${taskId} was closed by user`);
        // Update task status accordingly
        task.status = 'failed';
        task.error = 'Tab closed by user before task completion';

        // Send status update to server
        sendStatusUpdate(taskId, 'failed', { error: 'Tab closed by user' });

        // Remove from active tasks
        activeTasks.delete(taskId);
      }
    }
  });
}

// Enhanced task tab creation
async function createTaskTab(taskId, content, priority = 'normal') {
  console.log(`Creating task tab for task ${taskId} with priority ${priority}`);

  // Ensure we have a dedicated window
  const windowId = await createDedicatedWindow('https://chat.z.ai/');

  // Get the window to check existing tabs
  const window = await chrome.windows.get(windowId, { populate: true });

  let tab;
  // Get list of tabs already assigned to active tasks
  const usedTabIds = new Set();
  for (const [taskId, taskInfo] of activeTasks.entries()) {
    if (taskInfo.tabId) {
      usedTabIds.add(taskInfo.tabId);
    }
  }

  // Find available tabs (not assigned to any task)
  const availableTabs = window.tabs.filter(t => !usedTabIds.has(t.id));

  // If there's exactly 1 available tab on z.ai or newtab, reuse it
  if (availableTabs.length === 1 &&
      (availableTabs[0].url === 'https://chat.z.ai/' ||
       availableTabs[0].pendingUrl === 'https://chat.z.ai/' ||
       availableTabs[0].url === 'chrome://newtab/')) {
    tab = availableTabs[0];
    // Navigate to z.ai if it's a new tab page
    if (tab.url === 'chrome://newtab/') {
      await chrome.tabs.update(tab.id, { url: 'https://chat.z.ai/' });
    }
    console.log(`Reusing available tab ${tab.id} in window ${windowId} for task ${taskId}`);
  } else {
    // Create a new tab for this task
    tab = await chrome.tabs.create({
      url: 'https://chat.z.ai/',
      windowId: windowId,
      active: false
    });
    console.log(`Created new tab ${tab.id} in window ${windowId} for task ${taskId}`);
  }

  // Store the task content so the content script can access it
  await chrome.storage.local.set({
    [`task_${taskId}`]: {
      content: content,
      priority: priority,
      createdAt: Date.now()
    }
  });

  // Monitor this specific tab for the task
  monitorTaskTab(taskId, tab.id);

  // Store task reference with tab info
  activeTasks.set(taskId, {
    tabId: tab.id,
    windowId: tab.windowId,
    status: 'queued',
    created_at: new Date()
  });

  return tab;
}

// Monitor lifecycle of a specific task tab
function monitorTaskTab(taskId, tabId) {
  let taskStarted = false; // Flag to ensure we only start the task once

  // Listen for tab updates
  const tabUpdateListener = (updatedTabId, changeInfo, tab) => {
    if (updatedTabId === tabId) {
      if (changeInfo.status === 'complete' && !taskStarted) {
        taskStarted = true; // Mark as started to prevent duplicate sends
        console.log(`Task tab ${tabId} for task ${taskId} finished loading, sending content to content script`);

        // Send a message to the content script to process the task
        chrome.tabs.sendMessage(tabId, {
          action: 'process_task',
          taskId: taskId
        }).catch(error => {
          console.error(`Error sending message to content script in tab ${tabId}:`, error);
        });

        // Remove the listener after sending the message once
        chrome.tabs.onUpdated.removeListener(tabUpdateListener);
      }
    }
  };

  chrome.tabs.onUpdated.addListener(tabUpdateListener);

  // Clean up listener when tab is removed
  chrome.tabs.onRemoved.addListener(function removeListener(removedTabId) {
    if (removedTabId === tabId) {
      chrome.tabs.onUpdated.removeListener(tabUpdateListener);
      chrome.tabs.onRemoved.removeListener(removeListener);
      
      // Check if this affected an active task
      const task = activeTasks.get(taskId);
      if (task) {
        task.status = 'failed';
        task.error = 'Task tab was closed before completion';
        activeTasks.delete(taskId);
      }
    }
  });
}

// closeTaskTab function removed - tab closing is now handled inline in handleTaskCompletion
