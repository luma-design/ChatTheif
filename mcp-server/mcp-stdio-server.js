#!/usr/bin/env node

/**
 * ChatThief MCP Server (stdio transport)
 * Connects Claude Desktop to ChatThief REST API server
 */

const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} = require('@modelcontextprotocol/sdk/types.js');
const axios = require('axios');
const path = require('path');
const fs = require('fs').promises;

// Configuration
const SERVER_URL = process.env.CHATTHIEF_SERVER_URL || 'http://localhost:3000';
const RESPONSES_DIR = process.env.CHATTHIEF_RESPONSES_DIR || path.join(__dirname, 'responses');

// Create MCP server
const server = new Server(
  {
    name: 'chatthief',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Tool: Submit task to chat.z.ai
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'submit_task_to_chatai',
        description: 'Submit a task to chat.z.ai via Chrome extension. Returns immediately with a task ID. Use wait_for_task_completion to get the result. For parallel processing, submit multiple tasks then wait for all of them.',
        inputSchema: {
          type: 'object',
          properties: {
            task_content: {
              type: 'string',
              description: 'The message/task to send to chat.z.ai'
            },
            priority: {
              type: 'string',
              enum: ['low', 'normal', 'high'],
              description: 'Task priority (default: normal)',
              default: 'normal'
            },
            timeout_minutes: {
              type: 'number',
              description: 'Max wait time in minutes (default: 20)',
              default: 20
            }
          },
          required: ['task_content']
        }
      },
      {
        name: 'wait_for_task_completion',
        description: 'Wait for a single task to complete and return its result. Polls until the task finishes or times out.',
        inputSchema: {
          type: 'object',
          properties: {
            task_id: {
              type: 'string',
              description: 'The task ID returned from submit_task_to_chatai'
            },
            timeout_minutes: {
              type: 'number',
              description: 'Max wait time in minutes (default: 20)',
              default: 20
            }
          },
          required: ['task_id']
        }
      },
      {
        name: 'wait_for_multiple_tasks',
        description: 'Wait for multiple tasks to complete in parallel. Returns results for all tasks as they finish. More efficient than waiting for tasks one at a time.',
        inputSchema: {
          type: 'object',
          properties: {
            task_ids: {
              type: 'array',
              items: { type: 'string' },
              description: 'Array of task IDs to wait for'
            },
            timeout_minutes: {
              type: 'number',
              description: 'Max wait time in minutes (default: 20)',
              default: 20
            }
          },
          required: ['task_ids']
        }
      },
      {
        name: 'get_task_status',
        description: 'Check the status of a submitted task',
        inputSchema: {
          type: 'object',
          properties: {
            task_id: {
              type: 'string',
              description: 'The task ID returned from submit_task_to_chatai'
            }
          },
          required: ['task_id']
        }
      },
      {
        name: 'list_recent_tasks',
        description: 'List recent tasks and their statuses',
        inputSchema: {
          type: 'object',
          properties: {
            limit: {
              type: 'number',
              description: 'Number of tasks to return (default: 10)',
              default: 10
            }
          }
        }
      }
    ]
  };
});

// Tool handler
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'submit_task_to_chatai': {
        const { task_content, priority = 'normal', timeout_minutes = 20 } = args;

        console.error('[PARALLEL VERSION] submit_task_to_chatai called - will return immediately');

        // Submit task to REST API (non-blocking)
        const response = await axios.post(`${SERVER_URL}/task/submit`, {
          content: task_content,
          priority: priority,
          timeout: timeout_minutes * 60 * 1000 // Convert to ms
        });

        const taskId = response.data.task_id;

        // Return immediately with task ID (non-blocking)
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                task_id: taskId,
                status: 'submitted',
                message: 'Task submitted successfully. Use wait_for_task_completion to get the result.'
              }, null, 2)
            }
          ]
        };
      }

      case 'wait_for_task_completion': {
        const { task_id, timeout_minutes = 20 } = args;

        // Poll for completion
        const result = await pollTaskCompletion(task_id, timeout_minutes * 60 * 1000);

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                task_id: task_id,
                status: result.status,
                response: result.response_text,
                execution_time_ms: result.execution_time_ms
              }, null, 2)
            }
          ]
        };
      }

      case 'wait_for_multiple_tasks': {
        const { task_ids, timeout_minutes = 20 } = args;

        // Poll all tasks in parallel using Promise.all
        const results = await Promise.all(
          task_ids.map(taskId =>
            pollTaskCompletion(taskId, timeout_minutes * 60 * 1000)
              .then(result => ({
                task_id: taskId,
                status: result.status,
                response: result.response_text,
                execution_time_ms: result.execution_time_ms
              }))
              .catch(error => ({
                task_id: taskId,
                status: 'error',
                error: error.message
              }))
          )
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                results: results,
                total_tasks: task_ids.length,
                completed: results.filter(r => r.status === 'completed').length,
                failed: results.filter(r => r.status === 'failed' || r.status === 'error').length
              }, null, 2)
            }
          ]
        };
      }

      case 'get_task_status': {
        const { task_id } = args;
        const response = await axios.get(`${SERVER_URL}/task/${task_id}/status`);

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(response.data, null, 2)
            }
          ]
        };
      }

      case 'list_recent_tasks': {
        const { limit = 10 } = args;
        const response = await axios.get(`${SERVER_URL}/tasks?limit=${limit}`);

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(response.data, null, 2)
            }
          ]
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    return {
      content: [
        {
          type: 'text',
          text: `Error: ${error.message}`
        }
      ],
      isError: true
    };
  }
});

// Helper: Poll task until completion
async function pollTaskCompletion(taskId, timeoutMs) {
  const startTime = Date.now();
  const pollInterval = 2000; // 2 seconds

  while (Date.now() - startTime < timeoutMs) {
    try {
      const statusResponse = await axios.get(`${SERVER_URL}/task/${taskId}/status`);
      const status = statusResponse.data.status;

      if (status === 'completed' || status === 'failed' || status === 'timeout') {
        // Get full result
        const resultResponse = await axios.get(`${SERVER_URL}/task/${taskId}/result`);
        return resultResponse.data;
      }

      // Wait before next poll
      await new Promise(resolve => setTimeout(resolve, pollInterval));
    } catch (error) {
      // Continue polling on errors
      await new Promise(resolve => setTimeout(resolve, pollInterval));
    }
  }

  throw new Error(`Task ${taskId} timed out after ${timeoutMs}ms`);
}

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  // Log to stderr (stdout is for MCP protocol)
  console.error('ChatThief MCP Server running on stdio');
  console.error(`REST API URL: ${SERVER_URL}`);
  console.error(`Responses dir: ${RESPONSES_DIR}`);
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
