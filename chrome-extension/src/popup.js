// popup.js
document.addEventListener('DOMContentLoaded', function() {
  const taskInput = document.getElementById('taskInput');
  const submitBtn = document.getElementById('submitBtn');
  const statusMessage = document.getElementById('statusMessage');
  const activeCount = document.getElementById('activeCount');
  const queueCount = document.getElementById('queueCount');
  const tabs = document.querySelectorAll('.tab');
  const tabContents = document.querySelectorAll('.tab-content');
  const refreshHistoryBtn = document.getElementById('refreshHistoryBtn');
  const saveSettingsBtn = document.getElementById('saveSettingsBtn');
  const timeoutInput = document.getElementById('timeoutInput');
  const prioritySelect = document.getElementById('prioritySelect');
  
  // Load any saved task from previous session
  loadSavedTask();
  
  // Set up tab switching
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      // Remove active class from all tabs and contents
      tabs.forEach(t => t.classList.remove('active'));
      tabContents.forEach(c => c.classList.remove('active'));
      
      // Add active class to clicked tab
      tab.classList.add('active');
      
      // Show corresponding content
      const tabName = tab.getAttribute('data-tab');
      document.getElementById(`${tabName}-tab`).classList.add('active');
    });
  });
  
  // Submit task when button is clicked
  submitBtn.addEventListener('click', submitTask);
  
  // Refresh history button
  if (refreshHistoryBtn) {
    refreshHistoryBtn.addEventListener('click', loadTaskHistory);
  }
  
  // Save settings button
  if (saveSettingsBtn) {
    saveSettingsBtn.addEventListener('click', saveSettings);
    loadSettings();
  }
  
  // Also submit when Ctrl+Enter is pressed in the text area
  taskInput.addEventListener('keydown', function(e) {
    if (e.ctrlKey && e.key === 'Enter') {
      submitTask();
    }
  });
  
  // Update task counts
  updateTaskCounts();
  loadTaskHistory();
});

function loadSavedTask() {
  const taskInput = document.getElementById('taskInput');
  chrome.storage.local.get(['pending_task'], function(result) {
    if (result.pending_task) {
      taskInput.value = result.pending_task;
    }
  });
}

async function submitTask() {
  const taskInput = document.getElementById('taskInput');
  const prioritySelect = document.getElementById('prioritySelect');
  const statusMessage = document.getElementById('statusMessage');
  const content = taskInput.value.trim();
  const priority = prioritySelect.value;
  
  if (!content) {
    showStatus('Please enter a task to submit.', 'error');
    return;
  }
  
  showStatus('Submitting task...', 'success');
  
  try {
    // Send task to background script to create a tab
    const response = await new Promise((resolve, reject) => {
      const messageSent = chrome.runtime.sendMessage({
        action: 'create_task_tab',
        taskId: generateId(),
        content: content,
        priority: priority
      }, resolve);
      
      if (!messageSent) {
        reject(new Error('Failed to send message to background script'));
      }
    });
    
    if (response.status === 'tab_created') {
      // Clear the input and save to storage for persistence
      taskInput.value = '';
      await chrome.storage.local.set({ pending_task: '' });
      
      showStatus('Task submitted successfully!', 'success');
      
      // Refresh task counts and history
      updateTaskCounts();
      setTimeout(loadTaskHistory, 1000); // Refresh history after a short delay
      
      // Close popup after a short delay
      setTimeout(() => {
        window.close();
      }, 1500);
    } else if (response.status === 'error') {
      throw new Error(response.error);
    } else {
      throw new Error('Unknown response from background script');
    }
  } catch (error) {
    console.error('Error submitting task:', error);
    showStatus(`Error: ${error.message}`, 'error');
  }
}

function showStatus(message, type) {
  const statusMessage = document.getElementById('statusMessage');
  statusMessage.textContent = message;
  statusMessage.className = `status ${type}`;
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
}

async function updateTaskCounts() {
  // In a real implementation, this would come from the background script
  // For now, we'll use mock data
  try {
    // In the full implementation, we would get this from the background script
    // For now, we'll just update with mock values
    document.getElementById('activeCount').textContent = '0';
    document.getElementById('queueCount').textContent = '0';
  } catch (error) {
    console.error('Error getting task counts:', error);
  }
}

// Load and display task history
async function loadTaskHistory() {
  try {
    // In a real implementation, the background script would keep track of task history
    // For now, we'll show a message that history would be displayed here
    const historyContainer = document.getElementById('taskHistory');
    
    // In a real implementation, we'd fetch actual task history
    // For now, we'll show mock recent tasks
    historyContainer.innerHTML = `
      <div class="task-item status-completed">
        <strong>Sample task</strong><br>
        Status: Completed<br>
        <small>Just now</small>
      </div>
      <div class="task-item status-processing">
        <strong>Another task</strong><br>
        Status: Processing<br>
        <small>2 minutes ago</small>
      </div>
      <div class="task-item status-queued">
        <strong>Queued task</strong><br>
        Status: Queued<br>
        <small>5 minutes ago</small>
      </div>
    `;
  } catch (error) {
    console.error('Error loading task history:', error);
  }
}

// Load settings
function loadSettings() {
  chrome.storage.sync.get(['timeout', 'defaultPriority'], function(result) {
    if (result.timeout) {
      document.getElementById('timeoutInput').value = result.timeout;
    }
    if (result.defaultPriority) {
      document.getElementById('prioritySelect').value = result.defaultPriority;
    }
  });
}

// Save settings
async function saveSettings() {
  const timeout = document.getElementById('timeoutInput').value;
  const priority = document.getElementById('prioritySelect').value;
  
  try {
    await chrome.storage.sync.set({
      timeout: parseInt(timeout),
      defaultPriority: priority
    });
    
    showStatus('Settings saved successfully!', 'success');
  } catch (error) {
    console.error('Error saving settings:', error);
    showStatus(`Error saving settings: ${error.message}`, 'error');
  }
}