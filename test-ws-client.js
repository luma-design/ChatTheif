console.log('🧪 Testing ChatThief MCP Server Connection\n');

// Simple WebSocket test to verify server is working
const WebSocket = require('ws');

const ws = new WebSocket('ws://localhost:3000');

ws.on('open', () => {
  console.log('✅ Connected to MCP server');
  
  // Send connection ack
  ws.send(JSON.stringify({
    type: 'connection_ack',
    timestamp: new Date().toISOString()
  }));
  console.log('📤 Sent connection_ack');
});

ws.on('message', (data) => {
  const message = JSON.parse(data);
  console.log('📥 Received:', message.type, JSON.stringify(message, null, 2));
  
  if (message.type === 'task_assignment') {
    console.log('\n🎯 GOT TASK ASSIGNMENT!');
    console.log('   Task ID:', message.task_id);
    console.log('   Content:', message.payload.content.substring(0, 100));
    
    // Simulate completion
    setTimeout(() => {
      ws.send(JSON.stringify({
        type: 'task_completed',
        task_id: message.task_id,
        response_text: 'Test response from Node.js client',
        status: 'completed',
        error: null,
        execution_time_ms: 1000
      }));
      console.log('\n✅ Sent task completion');
      
      setTimeout(() => {
        ws.close();
        console.log('\n🔌 Disconnected');
        process.exit(0);
      }, 1000);
    }, 2000);
  }
});

ws.on('error', (error) => {
  console.error('❌ WebSocket error:', error.message);
  process.exit(1);
});

ws.on('close', () => {
  console.log('🔌 Connection closed');
});

console.log('🔄 Connecting to ws://localhost:3000...');
console.log('📝 Now submit a task using the MCP tool!\n');
