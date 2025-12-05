// native-host.js
// Native messaging host for MCP AI Task Delegator

const WebSocket = require('ws');
const fs = require('fs').promises;
const path = require('path');

// Configuration for connecting to MCP server
const MCP_SERVER_HOST = process.env.MCP_SERVER_HOST || 'localhost';
const MCP_SERVER_PORT = process.env.MCP_SERVER_PORT || 3000;

// Create a WebSocket connection to the MCP server
let ws = null;
let reconnectAttempts = 0;
const maxReconnectAttempts = 10;

async function connectToMcpServer() {
  return new Promise((resolve, reject) => {
    const wsUrl = `ws://${MCP_SERVER_HOST}:${MCP_SERVER_PORT}`;
    console.log(`Connecting to MCP server at: ${wsUrl}`);
    
    ws = new WebSocket(wsUrl);

    ws.on('open', () => {
      console.log('Connected to MCP server via WebSocket');
      reconnectAttempts = 0; // Reset reconnect attempts on successful connection
      resolve(ws);
    });

    ws.on('error', (err) => {
      console.error('WebSocket error connecting to MCP server:', err);
      reject(err);
    });

    ws.on('close', () => {
      console.log('WebSocket connection to MCP server closed');
      
      // Attempt to reconnect
      if (reconnectAttempts < maxReconnectAttempts) {
        reconnectAttempts++;
        console.log(`Attempting to reconnect... (${reconnectAttempts}/${maxReconnectAttempts})`);
        setTimeout(() => {
          connectToMcpServer().then(resolve).catch(reject);
        }, 5000); // Retry every 5 seconds
      } else {
        console.error('Max reconnection attempts reached');
      }
    });
  });
}

// Function to send a message to the MCP server
function sendToMcpServer(message) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(message));
      return Promise.resolve();
    } catch (error) {
      console.error('Error sending to MCP server:', error);
      return Promise.reject(error);
    }
  } else {
    return Promise.reject(new Error('WebSocket is not connected'));
  }
}

// Read a message from stdin (from the extension)
function readMessageFromExtension() {
  return new Promise((resolve, reject) => {
    const buffers = [];
    let totalLength = 0;
    
    // Read the message length (first 4 bytes in native messaging)
    process.stdin.once('readable', () => {
      const lengthBuffer = process.stdin.read(4);
      if (!lengthBuffer) {
        reject(new Error('Could not read message length'));
        return;
      }
      
      const messageLength = lengthBuffer.readUInt32LE(0);
      console.log(`Message length: ${messageLength}`);
      
      // Read the rest of the message
      let bytesRead = 0;
      
      const readNextChunk = () => {
        const chunk = process.stdin.read();
        if (chunk) {
          buffers.push(chunk);
          bytesRead += chunk.length;
          
          if (bytesRead >= messageLength) {
            // Combine all buffers
            const allData = Buffer.concat(buffers, bytesRead);
            const jsonString = allData.toString('utf8');
            
            try {
              const message = JSON.parse(jsonString);
              resolve(message);
            } catch (error) {
              reject(error);
            }
          } else {
            readNextChunk();
          }
        } else {
          // Wait for more data
          process.stdin.once('readable', readNextChunk);
        }
      };
      
      readNextChunk();
    });
  });
}

// Send a message back to the extension
function sendToExtension(message) {
  const jsonString = JSON.stringify(message);
  const messageBuffer = Buffer.from(jsonString, 'utf8');
  const lengthBuffer = Buffer.alloc(4);
  lengthBuffer.writeUInt32LE(messageBuffer.length, 0);

  // Write length and message to stdout
  process.stdout.write(lengthBuffer);
  process.stdout.write(messageBuffer);
}

// Handle messages from the MCP server via WebSocket
function setupMcpServerListener() {
  ws.on('message', (data) => {
    try {
      const message = JSON.parse(data);
      console.log('Received message from MCP server:', message.type);
      
      // Forward message to extension via native messaging protocol
      sendToExtension(message);
    } catch (error) {
      console.error('Error processing message from MCP server:', error);
    }
  });
}

// Main function
async function main() {
  console.log('Starting MCP Native Messaging Host');
  
  try {
    await connectToMcpServer();
    setupMcpServerListener();
  } catch (error) {
    console.error('Failed to connect to MCP server:', error);
    process.exit(1);
  }

  // Handle messages from the extension
  process.stdin.on('readable', async () => {
    try {
      const message = await readMessageFromExtension();
      console.log('Received message from extension:', message);

      // Handle different types of messages
      if (message.type === 'task_request') {
        // Forward task request to MCP server
        await sendToMcpServer({
          type: 'task_request',
          ...message
        });
      } 
      else if (message.type === 'task_response') {
        // Forward task response to MCP server
        await sendToMcpServer({
          type: 'task_completed',
          ...message
        });
      }
      else if (message.type === 'heartbeat') {
        // Forward heartbeat to MCP server
        await sendToMcpServer({
          type: 'heartbeat',
          ...message
        });
      }
      else if (message.type === 'status_update') {
        // Forward status update to MCP server
        await sendToMcpServer({
          type: 'status_update',
          ...message
        });
      }
      else {
        console.log('Unknown message type from extension:', message.type);
      }

      // Send acknowledgment back to extension
      sendToExtension({
        status: 'received',
        original_message_type: message.type
      });
    } catch (error) {
      console.error('Error processing message:', error);
      
      // Send error back to extension
      sendToExtension({
        status: 'error',
        error: error.message
      });
    }
  });

  // Handle errors from stdin
  process.stdin.on('error', (err) => {
    console.error('Error reading from stdin:', err);
  });

  // Clean up on exit
  process.on('SIGINT', () => {
    console.log('Native messaging host shutting down...');
    if (ws) {
      ws.close();
    }
    process.exit(0);
  });
}

// Start the main function
main().catch(console.error);