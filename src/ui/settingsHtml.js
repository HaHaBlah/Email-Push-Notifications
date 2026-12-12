export const settingsHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Email Triage Settings</title>
  <style>
    body {
      font-family: system-ui, -apple-system, sans-serif;
      max-width: 800px;
      margin: 0 auto;
      padding: 20px;
      line-height: 1.5;
    }
    h1, h2 { margin-top: 0; }
    label { display: block; margin-top: 10px; font-weight: 600; }
    input, select, textarea {
      width: 100%;
      padding: 8px;
      margin-top: 4px;
      box-sizing: border-box;
    }
    textarea { height: 300px; font-family: monospace; font-size: 12px; }
    button {
      padding: 10px 20px;
      background: #0070f3;
      color: white;
      border: none;
      border-radius: 4px;
      cursor: pointer;
      margin-top: 10px;
    }
    button:hover { background: #005bb5; }
    .section { border: 1px solid #ddd; padding: 15px; margin-top: 20px; border-radius: 4px; }
    .notification-target {
      border: 1px solid #eee;
      padding: 10px;
      margin: 10px 0;
      background: #fafafa;
    }
    .notification-target-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .test-result {
      padding: 8px;
      margin: 5px 0;
      border-radius: 4px;
      font-size: 14px;
    }
    .test-result.pass { background: #d4edda; color: #155724; }
    .test-result.fail { background: #f8d7da; color: #721c24; }
    .hidden { display: none; }
    .token-display {
      background: #f5f5f5;
      padding: 10px;
      border-radius: 4px;
      font-family: monospace;
      word-break: break-all;
    }
  </style>
</head>
<body>
  <h1>Email Triage Settings</h1>

  <div class="section">
    <h2>Authentication</h2>
    <p>Enter your admin token to access settings:</p>
    <input type="password" id="adminToken" placeholder="ADMIN_TOKEN">
    <button id="showSettings">Load Settings</button>
  </div>

  <div id="settingsArea" class="hidden">
    <div class="section">
      <h2>Protected URLs</h2>
      <div>
        <label>Admin Token URL:</label>
        <div class="token-display" id="adminUrl"></div>
      </div>
      <div>
        <label>Ingest Token URL:</label>
        <div class="token-display" id="ingestUrl"></div>
      </div>
      <button id="copyAdminUrl">Copy Admin URL</button>
      <button id="copyIngestUrl">Copy Ingest URL</button>
    </div>

    <div class="section">
      <h2>AI Configuration</h2>
      <label>Provider:</label>
      <select id="aiProvider">
        <option value="cloudflare">Cloudflare Workers AI</option>
      </select>
      <label>Models (comma-separated):</label>
      <input type="text" id="aiModels" value="cloudflare/auto,@cf/meta/llama-3.3-70b-instruct-fp8-fast,@cf/google/gemma-4-26b-a4b-it,@cf/meta/llama-3.1-8b-instruct">
      <label>AI Gateway ID:</label>
      <input type="text" id="aiGatewayId" value="email-triage">
    </div>

    <div class="section">
      <h2>Urgency Rules</h2>
      <label>Prompt:</label>
      <textarea id="urgencyPrompt"></textarea>
      <button id="updatePrompt">Update Prompt</button>
    </div>

    <div class="section">
      <h2>Notification Targets</h2>
      <div id="targetsContainer"></div>
      <button id="addTarget">Add Target</button>
      <button id="saveSettings">Save All Settings</button>
    </div>

    <div class="section">
      <h2>Test Pipeline</h2>
      <button id="testInbound">Test Inbound</button>
      <button id="testAI">Test AI Dry Run</button>
      <div id="testResults"></div>
    </div>

    <div class="section">
      <h2>Test Notifications</h2>
      <div id="notificationTests"></div>
    </div>
  </div>

  <script>
    const settingsApi = async (path = '', options = {}) => {
      const token = document.getElementById('adminToken').value;
      const url = new URL('/settings' + path, window.location.origin);
      if (token) url.searchParams.set('token', token);
      const res = await fetch(url.toString(), {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        }
      });
      return res.ok ? res.json() : { error: await res.text() };
    };

    const showResult = (divId, message, pass) => {
      const div = document.getElementById(divId);
      const el = document.createElement('div');
      el.className = \`test-result \${pass ? 'pass' : 'fail'}\`;
      el.textContent = message;
      div.appendChild(el);
    };

    document.getElementById('showSettings').onclick = async () => {
      const token = document.getElementById('adminToken').value;
      if (!token) {
        alert('Please enter an admin token');
        return;
      }
      const settings = await settingsApi();
      if (settings.error) {
        alert('Error loading settings: ' + settings.error);
        return;
      }
      document.getElementById('settingsArea').classList.remove('hidden');
      document.getElementById('adminUrl').textContent = window.location.origin + '/settings?token=' + token;
      document.getElementById('aiModels').value = settings.aiModels || '';
      document.getElementById('urgencyPrompt').value = settings.urgencyPrompt || '';
      renderTargets(settings.notificationTargets || []);
    };

    document.getElementById('copyAdminUrl').onclick = () => {
      navigator.clipboard.writeText(document.getElementById('adminUrl').textContent);
    };

    document.getElementById('copyIngestUrl').onclick = () => {
      navigator.clipboard.writeText(document.getElementById('ingestUrl').textContent);
    };

    document.getElementById('updatePrompt').onclick = async () => {
      const res = await settingsApi('', {
        method: 'POST',
        body: JSON.stringify({ urgencyPrompt: document.getElementById('urgencyPrompt').value })
      });
      showResult('testResults', res.success ? 'Prompt updated successfully' : 'Error: ' + res.error, res.success);
    };

    document.getElementById('saveSettings').onclick = async () => {
      const targets = Array.from(document.querySelectorAll('.notification-target')).map(t => {
        const id = t.dataset.id;
        return {
          id,
          type: t.dataset.type,
          token: t.dataset.token,
          chatId: t.dataset.chatId,
          botToken: t.dataset.botToken,
          userKey: t.dataset.userKey,
          appToken: t.dataset.appToken,
          accessToken: t.dataset.accessToken,
          webhookUrl: t.dataset.webhookUrl,
          server: t.dataset.server,
          topic: t.dataset.topic
        };
      }).filter(t => t.type);
      const res = await settingsApi('', {
        method: 'POST',
        body: JSON.stringify({
          aiProvider: document.getElementById('aiProvider').value,
          aiModels: document.getElementById('aiModels').value,
          aiGatewayId: document.getElementById('aiGatewayId').value,
          notificationTargets: targets
        })
      });
      showResult('testResults', res.success ? 'Settings saved successfully' : 'Error: ' + res.error, res.success);
    };

    document.getElementById('addTarget').onclick = () => {
      const id = 'target-' + Date.now();
      const div = document.createElement('div');
      div.className = 'notification-target';
      div.dataset.id = id;
      div.innerHTML = \`
        <div class="notification-target-header">
          <strong>Target \${document.querySelectorAll('.notification-target').length + 1}</strong>
          <button class="removeTarget" style="color:red">Remove</button>
        </div>
        <label>Type:</label>
        <select class="targetType">
          <option value="ntfy">ntfy</option>
          <option value="pushover">Pushover</option>
          <option value="telegram">Telegram</option>
          <option value="bark">Bark</option>
          <option value="gotify">Gotify</option>
          <option value="pushbullet">Pushbullet</option>
          <option value="discord">Discord</option>
          <option value="slack">Slack</option>
          <option value="webhook">Webhook</option>
        </select>
        <label>Server URL:</label>
        <input type="text" class="targetServer" placeholder="https://...">
        <label>Topic:</label>
        <input type="text" class="targetTopic" placeholder="mytopic">
        <label>Token/Key:</label>
        <input type="text" class="targetToken" placeholder="token">
        <label>Chat ID:</label>
        <input type="text" class="targetChatId" placeholder="456">
        <label>User Key (Pushover):</label>
        <input type="text" class="targetUserKey" placeholder="user">
        <label>App Token (Pushover):</label>
        <input type="text" class="targetAppToken" placeholder="app">
        <label>Access Token (Pushbullet):</label>
        <input type="text" class="targetAccessToken" placeholder="token">
        <label>Webhook URL:</label>
        <input type="text" class="targetWebhookUrl" placeholder="https://...">
      \`;
      div.querySelector('.removeTarget').onclick = () => div.remove();
      div.querySelector('.targetType').onchange = (e) => {
        div.querySelectorAll('label').forEach(l => l.style.display = 'none');
        div.querySelectorAll('input').forEach(i => i.style.display = 'none');
        ['Server URL', 'Topic', 'Token/Key', 'Chat ID', 'User Key', 'App Token', 'Access Token', 'Webhook URL'].forEach((label, i) => {
          div.querySelectorAll('label')[i].style.display = 'block';
          div.querySelectorAll('input')[i].style.display = 'block';
        });
        const type = e.target.value;
        const labels = div.querySelectorAll('label');
        const inputs = div.querySelectorAll('input');
        if (type === 'telegram') {
          labels[3].textContent = 'Bot Token'; inputs[3].placeholder = '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11';
          labels[4].style.display = 'none'; inputs[4].style.display = 'none';
        } else if (type === 'pushover') {
          labels[3].style.display = 'none'; inputs[3].style.display = 'none';
          labels[4].textContent = 'User Key'; inputs[4].placeholder = 'user';
          labels[5].textContent = 'App Token'; inputs[5].placeholder = 'app';
        } else if (type === 'pushbullet') {
          labels[3].style.display = 'none'; inputs[3].style.display = 'none';
          labels[4].style.display = 'none'; inputs[4].style.display = 'none';
          labels[5].style.display = 'none'; inputs[5].style.display = 'none';
          labels[6].textContent = 'Access Token'; inputs[6].placeholder = 'token';
        } else if (type === 'ntfy') {
          labels[3].textContent = 'Token'; inputs[3].placeholder = 'Bearer token';
        } else if (type === 'bark') {
          labels[3].textContent = 'Device Token'; inputs[3].placeholder = 'device';
        } else if (type === 'gotify') {
          labels[3].textContent = 'App Token'; inputs[3].placeholder = 'token';
        } else {
          labels[3].textContent = 'Token'; inputs[3].placeholder = 'token';
        }
      };
      document.getElementById('targetsContainer').appendChild(div);
    };

    const renderTargets = (targets) => {
      document.getElementById('targetsContainer').innerHTML = '';
      targets.forEach(t => {
        const div = document.createElement('div');
        div.className = 'notification-target';
        div.dataset.id = t.id || Date.now();
        div.dataset.type = t.type;
        div.dataset.token = t.token || '';
        div.dataset.chatId = t.chatId || '';
        div.dataset.botToken = t.botToken || '';
        div.dataset.userKey = t.userKey || '';
        div.dataset.appToken = t.appToken || '';
        div.dataset.accessToken = t.accessToken || '';
        div.dataset.webhookUrl = t.webhookUrl || '';
        div.dataset.server = t.server || '';
        div.dataset.topic = t.topic || '';
        div.innerHTML = \`
          <div class="notification-target-header">
            <strong>Target: \${t.type} \${t.id ? '(Saved)' : ''}</strong>
            <button class="removeTarget" style="color:red">Remove</button>
          </div>
          <button class="testTarget" style="margin-top:5px">Test \${t.type}</button>
        \`;
        div.querySelector('.removeTarget').onclick = () => div.remove();
        div.querySelector('.testTarget').onclick = async () => {
          const res = await fetch('/test/notify/' + t.id + '?token=' + document.getElementById('adminToken').value, { method: 'POST' });
          const json = await res.json();
          showResult('notificationTests', \`\${t.id}: \${json.status} - \${json.message || json.error}\`, res.ok);
        };
        document.getElementById('targetsContainer').appendChild(div);
      });
    };

    document.getElementById('testInbound').onclick = async () => {
      const div = document.getElementById('testResults');
      div.innerHTML = '<div class="test-result">Running inbound test...</div>';
      const res = await fetch('/test/inbound?token=' + document.getElementById('adminToken').value, { method: 'GET' });
      const json = await res.json();
      showResult('testResults', \`Inbound: \${json.is_urgent ? 'Urgent' : 'Not urgent'} (\${json.account_type}) - \${json.reason} - \${json.summary}\`, res.ok);
    };

    document.getElementById('testAI').onclick = async () => {
      const div = document.getElementById('testResults');
      div.innerHTML = '<div class="test-result">Running AI dry run...</div>';
      const res = await fetch('/test/ai?token=' + document.getElementById('adminToken').value, { method: 'POST', body: JSON.stringify({ sender: 'test@test.com', subject: 'Test', body: 'Body' }) });
      const json = await res.json();
      showResult('testResults', \`AI: \${json.is_urgent ? 'Urgent' : 'Not urgent'} (\${json.account_type}) - \${json.reason} - \${json.summary}\`, res.ok);
    };
  </script>
</body>
</html>
`;