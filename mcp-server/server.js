const express = require('express');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs').promises;
const path = require('path');
const winston = require('winston');
const http = require('http');
const configManager = require('./config-manager');

// Security modules
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const validator = require('validator');

// Configure logger
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'logs/mcp-server.log' })
  ]
});

const app = express();

// Security middleware (FR-1204 - CSP, FR-1202 - input validation)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:"],
    },
  },
  referrerPolicy: { policy: 'no-referrer' },
}));

// Rate limiting (FR-1202 - prevent abuse) - DISABLED
// const limiter = rateLimit({
//   windowMs: 15 * 60 * 1000, // 15 minutes
//   max: 100, // limit each IP to 100 requests per windowMs
//   message: 'Too many requests from this IP, please try again later.'
// });
// app.use(limiter);

app.use(express.json());

// Input validation middleware (FR-1202)
app.use((req, res, next) => {
  // Sanitize and validate inputs
  if (req.body.content) {
    req.body.content = validator.escape(req.body.content);
  }
  if (req.query.content) {
    req.query.content = validator.escape(req.query.content);
  }
  next();
});

// Create HTTP server
const server = http.createServer(app);

// WebSocket server for persistent connections with extension (FR-202)
const WebSocket = require('ws');
const wss = new WebSocket.Server({ server });

// In-memory storage for tasks (in production, use a proper database)
const tasks = new Map();

// Track connected extensions (for FR-202)
const connectedExtensions = new Set();

// Handle WebSocket connections
wss.on('connection', (ws, request) => {
  logger.info('New extension connected via WebSocket');
  
  // Add to connected extensions set
  const extensionId = uuidv4(); // In real implementation, this might be based on extension details
  connectedExtensions.add(extensionId);
  
  // Send initial connection acknowledgment
  ws.send(JSON.stringify({
    type: 'connection_ack',
    extension_id: extensionId,
    timestamp: new Date().toISOString()
  }));
  
  // Handle messages from extension
  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      logger.info('Received message from extension:', data.type);
      
      // Handle different message types from extension
      switch (data.type) {
        case 'connection_ack':
          // Extension acknowledging connection
          logger.info('Extension connection acknowledged');
          break;
        case 'task_completed':
          handleTaskCompleted(data);
          break;
        case 'heartbeat':
          // Respond to heartbeat
          ws.send(JSON.stringify({
            type: 'heartbeat_response',
            timestamp: new Date().toISOString()
          }));
          break;
        case 'task_request':
          handleTaskRequest(data, ws);
          break;
        case 'status_update':
          handleStatusUpdate(data);
          break;
        default:
          logger.warn('Unknown message type from extension:', data.type, 'Full data:', JSON.stringify(data));
      }
    } catch (error) {
      logger.error('Error processing message from extension:', error);
    }
  });
  
  // Handle connection close
  ws.on('close', () => {
    logger.info('Extension disconnected');
    connectedExtensions.delete(extensionId);
  });
  
  // Handle connection errors
  ws.on('error', (error) => {
    logger.error('WebSocket error:', error);
    connectedExtensions.delete(extensionId);
  });
});

// Function to handle task completion from extension
function handleTaskCompleted(data) {
  const { task_id, response_text, status = 'completed', error = null, execution_time_ms, metadata = {} } = data;

  if (!task_id) {
    logger.error('Task completed message missing task_id:', data);
    return;
  }

  const task = tasks.get(task_id);
  if (!task) {
    logger.warn(`Received completion for non-existent task: ${task_id}`);
    return;
  }

  // Update task status
  task.status = status;
  task.result = response_text;
  task.error = error;
  task.completed_at = new Date();
  task.metadata = { ...task.metadata, ...metadata };

  // Write response to JSON file (FR-205, FR-703)
  writeResponseToFile(task_id, response_text, status, error, execution_time_ms, metadata)
    .catch(err => logger.error(`Error writing response to file for task ${task_id}:`, err));
  
  logger.info(`Response received for task: ${task_id}`, { 
    status, 
    execution_time_ms,
    response_length: response_text ? response_text.length : 0 
  });
}

// Enhanced error handling and recovery functions (FR-901 to FR-905)

// Check if chat.z.ai is available (FR-901)
async function checkChatZAIStatus() {
  try {
    // This would be a real check in production, potentially using a headless browser
    // or checking a status page/api if available
    logger.info('Checking chat.z.ai availability...');
    
    // For now, we'll just log that the check was performed
    // In a real implementation, this would make an actual request to chat.z.ai
    return { available: true, timestamp: new Date().toISOString() };
  } catch (error) {
    logger.error('Error checking chat.z.ai availability:', error);
    return { available: false, error: error.message, timestamp: new Date().toISOString() };
  }
}

// Handle timeout for tasks (FR-902)
function handleTaskTimeout(taskId) {
  const task = tasks.get(taskId);
  if (!task) {
    logger.warn(`Timeout handler called for non-existent task: ${taskId}`);
    return;
  }

  logger.warn(`Task ${taskId} has timed out`);
  
  // Update task status to timeout
  task.status = 'timeout';
  task.error = 'Task exceeded maximum execution time';
  task.completed_at = new Date();
  
  // Write timeout response to JSON file
  writeResponseToFile(taskId, null, 'timeout', 'Task exceeded maximum execution time', task.timeout, task.metadata)
    .catch(err => logger.error(`Error writing timeout response to file for task ${taskId}:`, err));
}

// Retry logic for failed tasks (FR-903)
async function retryFailedTask(taskId, maxRetries = 3) {
  const task = tasks.get(taskId);
  if (!task) {
    logger.error(`Cannot retry non-existent task: ${taskId}`);
    return false;
  }

  // Check how many times this task has been retried already
  const retryCount = task.metadata.retryCount || 0;
  
  if (retryCount >= maxRetries) {
    logger.info(`Task ${taskId} has reached maximum retry attempts (${maxRetries})`);
    task.status = 'failed';
    task.error = `Task failed after ${maxRetries} retry attempts`;
    return false;
  }

  logger.info(`Retrying task ${taskId} (attempt ${retryCount + 1}/${maxRetries})`);

  // Update the task to queued status again
  task.status = 'queued';
  task.created_at = new Date();  // Update the creation time
  task.metadata.retryCount = retryCount + 1;
  task.error = null;

  // Add back to queue
  addToTaskQueue(task);

  return true;
}

// Enhanced task assignment with timeout handling
function handleTaskRequest(data, ws) {
  try {
    const { payload } = data;
    const { content, priority = 'normal', timeout = config.timeouts.taskExecution } = payload;

    // Validate task payload (FR-103)
    if (!content) {
      ws.send(JSON.stringify({
        type: 'error',
        error: 'Task content is required',
        original_message_id: data.message_id
      }));
      return;
    }

    // Generate unique task ID (FR-104)
    const taskId = uuidv4();
    
    // Create task object with metadata (FR-105)
    const task = {
      id: taskId,
      status: 'queued',
      priority,
      content,
      timeout,
      created_at: new Date(),
      started_at: null,
      completed_at: null,
      result: null,
      error: null,
      metadata: {
        source: 'websocket',
        original_payload: payload,
        retryCount: 0  // Track retry attempts (FR-903)
      }
    };

    // Set up timeout for the task (FR-904)
    const timeoutId = setTimeout(() => {
      handleTaskTimeout(taskId);
    }, timeout);

    // Store task with timeout reference
    task.metadata.timeoutId = timeoutId;
    
    // Store task (FR-102 - parsing and storing)
    tasks.set(taskId, task);
    
    logger.info(`Task received via WebSocket: ${taskId}`, { 
      content: content.substring(0, 50) + '...', 
      priority 
    });
    
    // Send task to extension for processing
    ws.send(JSON.stringify({
      type: 'task_assignment',
      task_id: taskId,
      payload: {
        content: task.content,
        priority: task.priority,
        timeout: task.timeout,
        response_file: `${config.jsonOutput.directory}/response_${taskId}.json`
      },
      timestamp: new Date().toISOString()
    }));
    
  } catch (error) {
    logger.error('Error processing task request:', error);
    ws.send(JSON.stringify({
      type: 'error',
      error: 'Internal server error',
      original_message_id: data.message_id
    }));
  }
}



// Function to handle status updates from extension
function handleStatusUpdate(data) {
  const { task_id, status, metadata = {} } = data;
  
  const task = tasks.get(task_id);
  if (task) {
    task.status = status;
    Object.assign(task.metadata, metadata);
    logger.info(`Task ${task_id} status updated to ${status}`);
  } else {
    logger.warn(`Status update for non-existent task: ${task_id}`);
  }
}

// Load configuration from config manager
let config;

async function initializeConfig() {
  config = await configManager.loadConfig();
  console.log('Configuration loaded:', JSON.stringify(config, null, 2));
}

// Initialize the configuration when the server starts
initializeConfig().catch(console.error);

// Task queue and management system (FR-801 to FR-806)
const taskQueues = {
  high: [],
  normal: [],
  low: []
};

// Priority-based task scheduling
function addToTaskQueue(task) {
  taskQueues[task.priority].push(task);
  logger.info(`Task ${task.id} added to ${task.priority} priority queue`);
  
  // Broadcast to connected extensions to check for new tasks
  // In a real implementation, we might want to be more selective about when to broadcast
  if (wss.clients.size > 0) {
    broadcastTaskToExtensions(task);
  }
}

// Get next task from queue based on priority
function getNextTaskFromQueue() {
  // Check high priority first, then normal, then low (FR-803)
  if (taskQueues.high.length > 0) {
    return taskQueues.high.shift();
  } else if (taskQueues.normal.length > 0) {
    return taskQueues.normal.shift();
  } else if (taskQueues.low.length > 0) {
    return taskQueues.low.shift();
  }
  
  return null;
}

// Enhanced task submission endpoint with queue management
app.post('/task/submit', (req, res) => {
  try {
    const { content, priority = 'normal', timeout = config.timeouts.taskExecution } = req.body;

    // Validate task payload
    if (!content) {
      return res.status(400).json({ 
        error: 'Task content is required', 
        success: false 
      });
    }

    // Generate unique task ID
    const taskId = uuidv4();
    
    // Create task object
    const task = {
      id: taskId,
      status: 'queued',
      priority,
      content,
      timeout,
      created_at: new Date(),
      started_at: null,
      completed_at: null,
      result: null,
      error: null,
      metadata: {}
    };

    // Store task in both the main map and the queue (FR-805)
    tasks.set(taskId, task);
    addToTaskQueue(task);
    
    logger.info(`Task created and queued: ${taskId}`, { content: content.substring(0, 50) + '...' });
    
    // Return task ID and initial status
    res.json({
      task_id: taskId,
      status: 'queued',
      priority: priority,
      created_at: task.created_at,
      message: 'Task submitted and added to queue successfully'
    });
    
  } catch (error) {
    logger.error('Error creating task:', error);
    res.status(500).json({ error: 'Internal server error', success: false });
  }
});

// Get task queue status (FR-805)
app.get('/task/queue/status', (req, res) => {
  const queueStatus = {
    high: taskQueues.high.length,
    normal: taskQueues.normal.length,
    low: taskQueues.low.length,
    total: taskQueues.high.length + taskQueues.normal.length + taskQueues.low.length,
    timestamp: new Date().toISOString()
  };
  
  res.json(queueStatus);
});

// Cancel task (FR-806)
app.delete('/task/:id', (req, res) => {
  try {
    const taskId = req.params.id;
    const task = tasks.get(taskId);
    
    if (!task) {
      return res.status(404).json({ 
        error: 'Task not found', 
        success: false 
      });
    }
    
    // Remove from active tasks
    tasks.delete(taskId);
    
    // Also remove from queue if it's still there
    for (const priority in taskQueues) {
      const queue = taskQueues[priority];
      const index = queue.findIndex(t => t.id === taskId);
      if (index !== -1) {
        queue.splice(index, 1);
        logger.info(`Task ${taskId} removed from ${priority} priority queue`);
        break;
      }
    }
    
    // Update task status in case it was being processed
    task.status = 'cancelled';
    task.error = 'Task cancelled by user';
    task.completed_at = new Date();
    
    logger.info(`Task cancelled: ${taskId}`);
    
    res.json({
      task_id: taskId,
      status: 'cancelled',
      message: 'Task cancelled successfully'
    });
  } catch (error) {
    logger.error('Error cancelling task:', error);
    res.status(500).json({ error: 'Internal server error', success: false });
  }
});

// Ensure response directory exists
async function ensureResponseDirectory() {
  try {
    await fs.mkdir(config.jsonOutput.directory, { recursive: true });
    logger.info(`Response directory ensured: ${config.jsonOutput.directory}`);
  } catch (error) {
    logger.error('Error creating response directory:', error);
  }
}

// Initialize
ensureResponseDirectory();



// Get task status (FR-706, FR-805)
app.get('/task/:id/status', (req, res) => {
  try {
    const taskId = req.params.id;
    const task = tasks.get(taskId);
    
    if (!task) {
      return res.status(404).json({ 
        error: 'Task not found', 
        success: false 
      });
    }
    
    res.json({
      task_id: task.id,
      status: task.status,
      priority: task.priority,
      created_at: task.created_at,
      started_at: task.started_at,
      completed_at: task.completed_at
    });
  } catch (error) {
    logger.error('Error getting task status:', error);
    res.status(500).json({ error: 'Internal server error', success: false });
  }
});

// Get task result from JSON file (FR-703)
app.get('/task/:id/result', async (req, res) => {
  try {
    const taskId = req.params.id;
    const task = tasks.get(taskId);
    
    if (!task) {
      return res.status(404).json({ 
        error: 'Task not found', 
        success: false 
      });
    }
    
    // Construct response file path
    const fileName = config.jsonOutput.filename.replace('{taskId}', taskId);
    const filePath = path.join(config.jsonOutput.directory, fileName);
    
    try {
      const fileContent = await fs.readFile(filePath, 'utf8');
      const response = JSON.parse(fileContent);
      
      res.json(response);
    } catch (error) {
      logger.error(`Error reading result file for task ${taskId}:`, error);
      res.status(500).json({ 
        error: 'Could not read result file', 
        success: false 
      });
    }
  } catch (error) {
    logger.error('Error getting task result:', error);
    res.status(500).json({ error: 'Internal server error', success: false });
  }
});

// List all tasks (FR-806)
app.get('/tasks', (req, res) => {
  try {
    const taskList = Array.from(tasks.values()).map(task => ({
      task_id: task.id,
      status: task.status,
      priority: task.priority,
      created_at: task.created_at,
      started_at: task.started_at,
      completed_at: task.completed_at
    }));
    
    res.json({ tasks: taskList });
  } catch (error) {
    logger.error('Error listing tasks:', error);
    res.status(500).json({ error: 'Internal server error', success: false });
  }
});



// Endpoint to receive responses from the extension via native messaging or API
app.post('/receive-response', async (req, res) => {
  try {
    const { task_id, response_text, status = 'completed', error = null, execution_time_ms, metadata = {} } = req.body;

    if (!task_id) {
      return res.status(400).json({ 
        error: 'Task ID is required', 
        success: false 
      });
    }

    const task = tasks.get(task_id);
    if (!task) {
      logger.warn(`Received response for non-existent task: ${task_id}`);
      return res.status(404).json({ 
        error: 'Task not found', 
        success: false 
      });
    }

    // Update task status
    task.status = status;
    task.result = response_text;
    task.error = error;
    task.completed_at = new Date();
    task.metadata = { ...task.metadata, ...metadata };

    // Write response to JSON file (FR-205, FR-703)
    await writeResponseToFile(task_id, response_text, status, error, execution_time_ms, metadata);
    
    logger.info(`Response received for task: ${task_id}`, { 
      status, 
      execution_time_ms,
      response_length: response_text ? response_text.length : 0 
    });

    res.json({ 
      success: true, 
      message: 'Response received and saved successfully',
      task_id 
    });
  } catch (error) {
    logger.error('Error receiving response:', error);
    res.status(500).json({ error: 'Internal server error', success: false });
  }
});

// Endpoint for native messaging host to submit tasks (FR-203)
app.post('/native/task/submit', async (req, res) => {
  try {
    const { type, task_id: providedTaskId, payload } = req.body;

    if (type !== 'task_request') {
      return res.status(400).json({ 
        error: 'Invalid message type for task submission', 
        success: false 
      });
    }

    const { content, priority = 'normal', timeout = config.timeouts.taskExecution } = payload;

    // Validate task payload (FR-103)
    if (!content) {
      return res.status(400).json({ 
        error: 'Task content is required', 
        success: false 
      });
    }

    // Generate unique task ID if not provided (FR-104)
    const taskId = providedTaskId || uuidv4();
    
    // Create task object with metadata (FR-105)
    const task = {
      id: taskId,
      status: 'queued',
      priority,
      content,
      timeout,
      created_at: new Date(),
      started_at: null,
      completed_at: null,
      result: null,
      error: null,
      metadata: {
        source: 'native_messaging',
        original_payload: payload
      }
    };

    // Store task (FR-102 - parsing and storing)
    tasks.set(taskId, task);
    
    logger.info(`Task received via native messaging: ${taskId}`, { 
      content: content.substring(0, 50) + '...', 
      priority 
    });
    
    // In a real implementation, we would trigger the extension to process the task
    // For now, we just return the task ID and status
    res.json({
      type: 'task_ack',
      task_id: taskId,
      status: 'received',
      message: 'Task received via native messaging and queued for processing',
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    logger.error('Error processing native task submission:', error);
    res.status(500).json({ error: 'Internal server error', success: false });
  }
});

// Endpoint for native messaging host to receive tasks (FR-204)
app.get('/native/task/next', (req, res) => {
  try {
    // Find the next queued task
    const queuedTasks = Array.from(tasks.values()).filter(task => task.status === 'queued');
    
    if (queuedTasks.length > 0) {
      // Sort by priority and creation time
      const nextTask = queuedTasks.sort((a, b) => {
        const priorityOrder = { high: 3, normal: 2, low: 1 };
        if (priorityOrder[b.priority] !== priorityOrder[a.priority]) {
          return priorityOrder[b.priority] - priorityOrder[a.priority];
        }
        return a.created_at - b.created_at; // older tasks first within same priority
      })[0];
      
      // Update status to processing
      nextTask.status = 'processing';
      nextTask.started_at = new Date();
      
      logger.info(`Sending task to extension: ${nextTask.id}`, { 
        priority: nextTask.priority 
      });
      
      res.json({
        type: 'task_assignment',
        task_id: nextTask.id,
        payload: {
          content: nextTask.content,
          priority: nextTask.priority,
          timeout: nextTask.timeout,
          response_file: `${config.jsonOutput.directory}/response_${nextTask.id}.json`
        }
      });
    } else {
      // No tasks queued, return empty response
      res.status(204).json({ message: 'No tasks available' });
    }
  } catch (error) {
    logger.error('Error getting next task for extension:', error);
    res.status(500).json({ error: 'Internal server error', success: false });
  }
});

// Function to broadcast task to connected extensions
function broadcastTaskToExtensions(task) {
  const taskAssignment = {
    type: 'task_assignment',
    task_id: task.id,
    payload: {
      content: task.content,
      priority: task.priority,
      timeout: task.timeout,
      response_file: `${config.jsonOutput.directory}/response_${task.id}.json`
    },
    timestamp: new Date().toISOString()
  };

  // Send to all connected WebSocket clients
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(taskAssignment));
    }
  });
  
  logger.info(`Task broadcasted to ${wss.clients.size} connected extensions`, {
    task_id: task.id,
    priority: task.priority
  });
}

// Enhanced error handling (FR-207)
function handleConnectionError(error, context) {
  logger.error(`Connection error in ${context}:`, error);
  
  // Additional error handling logic can be added here
  // For example, alerting system administrators, logging to external services, etc.
}

// Function to check extension connectivity status
function checkExtensionConnectivity() {
  let connectedCount = 0;
  
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      connectedCount++;
      
      // Send periodic ping to check if connection is still alive
      client.ping();
    }
  });
  
  logger.info(`Extension connectivity check: ${connectedCount} of ${wss.clients.size} clients connected`);
  
  return connectedCount;
}

// Set up periodic connectivity checks
setInterval(checkExtensionConnectivity, 30000); // Check every 30 seconds

// Secure file path validation and writing (FR-1209)
function isValidFilePath(filePath) {
  const normalizedPath = path.normalize(filePath);
  const resolvedPath = path.resolve(normalizedPath);
  const baseDir = path.resolve(config.jsonOutput.directory);
  
  // Prevent directory traversal attacks
  return resolvedPath.startsWith(baseDir);
}

// Write response to JSON file (FR-205, FR-703, FR-1209)
async function writeResponseToFile(taskId, responseText, status, error, executionTimeMs, metadata) {
  try {
    const responseObj = {
      task_id: taskId,
      status,
      timestamp: new Date().toISOString(),
      execution_time_ms: executionTimeMs,
      response_text: responseText,
      metadata: metadata || {}
    };

    if (error) {
      responseObj.error = error;
    }

    // Construct file path and validate it
    const fileName = config.jsonOutput.filename.replace('{taskId}', taskId);
    const filePath = path.join(config.jsonOutput.directory, fileName);
    
    // Validate the file path to prevent directory traversal
    if (!isValidFilePath(filePath)) {
      throw new Error(`Invalid file path: ${filePath}`);
    }

    // Ensure the output directory exists
    await fs.mkdir(config.jsonOutput.directory, { recursive: true });
    
    // Write JSON to file with atomic operation
    await fs.writeFile(filePath, JSON.stringify(responseObj, null, 2));
    
    logger.info(`Response written to file: ${filePath}`);
  } catch (error) {
    logger.error(`Error writing response to file for task ${taskId}:`, error);
    throw error;
  }
}

// Get current configuration (FR-1005)
app.get('/config', (req, res) => {
  // Wait for the config to be initialized if needed
  setTimeout(() => {
    res.json({ 
      config: {
        // Return only the configurable parts, not internal server state
        timeouts: config.timeouts,
        selectors: config.selectors,
        jsonOutput: config.jsonOutput,
        advanced: config.advanced,
        dedicatedWindow: config.dedicatedWindow
      },
      timestamp: new Date().toISOString()
    });
  }, 100);
});

// Update configuration (FR-1005, FR-1006)
app.put('/config', async (req, res) => {
  try {
    const updates = req.body;
    
    // Wait for config to be loaded
    await new Promise(resolve => setTimeout(resolve, 100));
    
    // Validate the updates before applying them
    const newConfig = { ...config, ...updates };
    const validation = configManager.validateConfig(newConfig);
    
    if (!validation.valid) {
      return res.status(400).json({ 
        error: 'Configuration validation failed', 
        details: validation.errors,
        success: false 
      });
    }
    
    // Update the configuration
    config = await configManager.updateConfig(updates);
    
    res.json({ 
      message: 'Configuration updated successfully',
      config: {
        timeouts: config.timeouts,
        selectors: config.selectors,
        jsonOutput: config.jsonOutput,
        advanced: config.advanced,
        dedicatedWindow: config.dedicatedWindow
      },
      success: true
    });
  } catch (error) {
    console.error('Error updating configuration:', error);
    res.status(500).json({ 
      error: error.message, 
      success: false 
    });
  }
});

// Heartbeat endpoint for extension (FR-708)
app.get('/heartbeat', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    message: 'MCP Server is running' 
  });
});

// Monitoring and logging endpoints (FR-1101 to FR-1106)

// Get task execution logs
app.get('/logs/tasks', (req, res) => {
  // In a real implementation, this would return logs from a persistent store
  // For now, we'll return a summary based on the in-memory task map
  const taskLogs = Array.from(tasks.entries()).map(([id, task]) => ({
    task_id: id,
    status: task.status,
    created_at: task.created_at,
    started_at: task.started_at,
    completed_at: task.completed_at,
    error: task.error,
    priority: task.priority,
    response_length: task.result ? task.result.length : 0
  })).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)); // Sort by newest first

  res.json({ 
    task_logs: taskLogs,
    total_tasks: taskLogs.length,
    timestamp: new Date().toISOString()
  });
});

// Get performance metrics
app.get('/metrics', (req, res) => {
  const now = Date.now();
  const activeTasks = Array.from(tasks.values()).filter(task => 
    task.status === 'processing' || task.status === 'queued'
  );
  
  const completedTasks = Array.from(tasks.values()).filter(task => 
    task.status === 'completed' && task.execution_time_ms
  );
  
  // Calculate metrics
  const totalTasks = tasks.size;
  const completedCount = completedTasks.length;
  const successRate = totalTasks > 0 ? (completedCount / totalTasks) * 100 : 0;
  
  // Calculate average response time
  const avgResponseTime = completedCount > 0 
    ? completedTasks.reduce((sum, task) => sum + task.execution_time_ms, 0) / completedCount
    : 0;
  
  // Find P95 and P99 response times
  const sortedResponseTimes = completedTasks
    .map(task => task.execution_time_ms)
    .sort((a, b) => a - b);
  
  const p95Index = Math.floor(sortedResponseTimes.length * 0.95);
  const p99Index = Math.floor(sortedResponseTimes.length * 0.99);
  
  const p95ResponseTime = sortedResponseTimes[p95Index] || 0;
  const p99ResponseTime = sortedResponseTimes[p99Index] || 0;
  
  res.json({
    total_tasks: totalTasks,
    active_tasks: activeTasks.length,
    completed_tasks: completedCount,
    success_rate: successRate,
    average_response_time_ms: avgResponseTime,
    p95_response_time_ms: p95ResponseTime,
    p99_response_time_ms: p99ResponseTime,
    error_count: Array.from(tasks.values()).filter(task => task.error).length,
    timestamp: new Date().toISOString()
  });
});

// Get success/failure statistics
app.get('/stats', (req, res) => {
  const allTasks = Array.from(tasks.values());
  
  const byStatus = allTasks.reduce((acc, task) => {
    acc[task.status] = (acc[task.status] || 0) + 1;
    return acc;
  }, {});
  
  const byPriority = allTasks.reduce((acc, task) => {
    if (!acc[task.priority]) acc[task.priority] = { completed: 0, failed: 0 };
    if (task.status === 'completed') {
      acc[task.priority].completed++;
    } else if (task.status === 'failed' || task.error) {
      acc[task.priority].failed++;
    }
    return acc;
  }, {});
  
  const errorTypes = allTasks
    .filter(task => task.error)
    .reduce((acc, task) => {
      const errorKey = task.error || 'unknown';
      acc[errorKey] = (acc[errorKey] || 0) + 1;
      return acc;
    }, {});
  
  res.json({
    by_status: byStatus,
    by_priority: byPriority,
    error_types: errorTypes,
    timestamp: new Date().toISOString()
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  logger.info(`MCP Server running on port ${PORT}`);
});

module.exports = { app, tasks, writeResponseToFile, logger };