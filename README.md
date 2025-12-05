# MCP AI Task Delegator

This project implements a Model Context Protocol (MCP) server and Chrome Extension that enables seamless task delegation from a primary AI system to a secondary AI system (chat.z.ai). The solution automates the process of sending tasks, capturing responses, and returning results without manual intervention.

## Architecture

The solution consists of three main components:

1. **MCP Server**: A Node.js application that receives tasks from the primary AI and manages communication with the Chrome extension
2. **Chrome Extension**: A browser extension that automates interaction with chat.z.ai
3. **Native Messaging Host**: A bridge between the extension and the MCP server

## Installation

### MCP Server

1. Navigate to the `mcp-server` directory:
   ```
   cd mcp-server
   ```

2. Install dependencies:
   ```
   npm install
   ```

3. Start the server:
   ```
   npm start
   ```
   Or directly with Node:
   ```
   node server.js
   ```

The server will start on port 3000 by default.

### Chrome Extension

1. Open Chrome and navigate to `chrome://extensions`
2. Enable "Developer mode"
3. Click "Load unpacked" and select the `chrome-extension/src` directory
4. The extension should now be installed

### Native Messaging Host Setup

1. Navigate to the native messaging host directory:
   ```
   cd mcp-server\native-messaging-host
   ```

2. Install dependencies:
   ```
   npm install
   ```

3. Register the native messaging host with Chrome by creating the appropriate registry entry on Windows (or equivalent on other platforms).

The configuration file for the native messaging host is located at `mcp-server\native-messaging-host/com.mcp.ai.task.delegator.json`.

Update the `path` in the JSON file to point to your `host.bat` file location, and replace `[EXTENSION_ID]` with the actual extension ID once installed.

## Configuration

The system has various configurable parameters that can be adjusted in the `config.json` file in the server directory or through the extension popup interface:

- **Timeouts**: Page load, copy button wait, and task execution timeouts
- **Selectors**: CSS selectors for chat.z.ai interface elements
- **JSON Output**: Directory and naming conventions for response files
- **Window Settings**: Position and size of the dedicated browser window

## Usage

1. Start the MCP server
2. Install and enable the Chrome extension
3. Submit tasks through the extension popup or via the MCP server API
4. Monitor task status and view results in the JSON response files

## API Endpoints

The MCP server provides the following endpoints:

- `POST /task/submit`: Submit a new task
- `GET /task/:id/status`: Get task status
- `GET /task/:id/result`: Get task result
- `GET /tasks`: List all tasks
- `DELETE /task/:id`: Cancel a task
- `GET /config`: Get current configuration
- `PUT /config`: Update configuration
- `GET /logs/tasks`: Get task execution logs
- `GET /metrics`: Get performance metrics
- `GET /stats`: Get success/failure statistics

## Native Messaging Protocol

The extension communicates with the native messaging host using Chrome's Native Messaging protocol. Messages are sent as JSON objects with a length header for stdin/stdout communication.

## Security Features

- Input validation and sanitization
- Content Security Policy (CSP)
- Rate limiting
- File path validation to prevent directory traversal
- Secure clipboard access

## Extension Features

- Task submission interface
- Task history tracking
- Configuration settings
- Priority-based task processing
- Dedicated browser window management

## JSON Output Format

Responses are saved to JSON files with the following structure:

```json
{
  "task_id": "uuid",
  "status": "completed|failed|timeout",
  "timestamp": "ISO8601",
  "execution_time_ms": 45000,
  "response_text": "Full copied response from chat.z.ai",
  "metadata": {
    "tab_id": 123,
    "window_id": 456,
    "error": null
  }
}
```

## Troubleshooting

- Make sure the MCP server is running before using the extension
- Check that the native messaging host is properly registered with Chrome
- Verify that the extension has the correct permissions
- Check the server logs for any error messages

## Development

To run in development mode with auto-restart on changes:

```
npm run dev
```

This requires `nodemon` to be installed globally or locally.