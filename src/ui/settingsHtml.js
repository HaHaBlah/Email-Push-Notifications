import { settingsStyles } from "./styles.js";
import { settingsTargetScript } from "./targetScript.js";
import { settingsProfileScript } from "./profileScript.js";
import { settingsClientScript } from "./clientScript.js";

export const settingsHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Email Triage Settings</title>
  <style>${settingsStyles}</style>
</head>
<body>
  <h1>Email Triage Settings</h1>

  <div class="section">
    <h2>Authentication</h2>
    <input type="password" id="adminToken" placeholder="ADMIN_TOKEN">
    <button id="showSettings">Load Settings</button>
  </div>

  <div id="settingsArea" class="hidden">
    <div class="section">
      <h2>Protected URLs</h2>
      <label>Admin URL:</label>
      <div class="token-display" id="adminUrl"></div>
      <label>Webhook Ingest URL (CloudMailin / Resend Inbound):</label>
      <div class="token-display" id="ingestUrl"></div>
      <label>Message Webhook URL (Shortcuts / Tasker / n8n / Chat Relay):</label>
      <div class="token-display" id="ingestMessageUrl"></div>
      <button type="button" id="copyAdminUrl">Copy Admin URL</button>
      <button type="button" id="copyIngestUrl">Copy Ingest URL</button>
      <button type="button" id="copyIngestMessageUrl">Copy Message URL</button>
      <button type="button" class="secondary" id="rotateIngest">Rotate Ingest Token</button>
    </div>

    <div class="section">
      <h2>AI Configuration</h2>
      <div class="row">
        <div>
          <label>Provider:</label>
          <select id="aiProvider"></select>
        </div>
        <div>
          <label>Sensitivity:</label>
          <select id="sensitivity">
            <option value="low">Low (Fewer alerts)</option>
            <option value="balanced">Balanced (Default)</option>
            <option value="high">High (More alerts)</option>
          </select>
        </div>
      </div>
      <label>Models (comma-separated fallback order):</label>
      <input type="text" id="aiModels">
      <button type="button" class="secondary" id="useDefaultModels">Use Provider Default Models</button>
      <div id="gatewayWrap">
        <label>AI Gateway ID (optional):</label>
        <input type="text" id="aiGatewayId">
      </div>
      <div id="baseUrlWrap" class="hidden">
        <label>API Base URL:</label>
        <input type="text" id="aiBaseUrl" placeholder="https://api.openai.com/v1">
      </div>
      <div id="apiKeyWrap" class="hidden">
        <label>API Key:</label>
        <input type="password" id="aiApiKey" placeholder="Provider API Key (or set via env secret)">
      </div>
      <div class="row">
        <div><label>Temperature:</label><input type="number" step="0.1" min="0" max="2" id="aiTemperature"></div>
        <div><label>Max Body Characters:</label><input type="number" min="200" max="20000" id="maxBodyLength"></div>
      </div>
    </div>

    <div class="section">
      <h2>Pre-Triage Rules &amp; Quiet Hours</h2>
      <div class="row">
        <div><label>Always Urgent Senders:</label><textarea class="compact" id="alwaysUrgentSenders" placeholder="boss@company.com, @bank.com"></textarea></div>
        <div><label>Never Urgent Senders:</label><textarea class="compact" id="neverUrgentSenders" placeholder="noreply@*, newsletter@*"></textarea></div>
      </div>
      <div class="row">
        <div><label>Always Urgent Conversations:</label><textarea class="compact" id="alwaysUrgentConversations" placeholder="name:Project Falcon, id:oncall"></textarea></div>
        <div><label>Ignore Conversations:</label><textarea class="compact" id="ignoreConversations" placeholder="name:digest-ignore, id:random"></textarea></div>
      </div>
      <div class="row">
        <div><label>Urgent Keywords (or /regex/i):</label><textarea class="compact" id="urgentKeywords" placeholder="OUTAGE, verification code"></textarea></div>
        <div><label>Ignore Keywords (or /regex/i):</label><textarea class="compact" id="ignoreKeywords" placeholder="unsubscribe, weekly digest"></textarea></div>
      </div>
      <label class="inline-check"><input type="checkbox" id="quietEnabled"> Enable Quiet Hours</label>
      <div class="row">
        <div><label>Start (HH:MM):</label><input type="text" id="quietStart" placeholder="22:00"></div>
        <div><label>End (HH:MM):</label><input type="text" id="quietEnd" placeholder="07:00"></div>
        <div><label>Timezone Offset (minutes):</label><input type="number" id="quietOffset" placeholder="0"></div>
      </div>
      <label class="inline-check"><input type="checkbox" id="quietAllowRules"> Allow priority sender/keyword rules during quiet hours</label>
    </div>

    <div class="section">
      <h2>Urgency Prompt &amp; Alert Options</h2>
      <label>Prompt (supports {{sender}}, {{subject}}, {{body}}, {{to}}, {{date}}):</label>
      <textarea id="urgencyPrompt"></textarea>
      <div class="row">
        <div><label>Default Priority:</label><input type="number" id="defaultPriority" min="-2" max="2"></div>
        <div><label>Default Sound:</label><input type="text" id="defaultSound" placeholder="siren"></div>
      </div>
      <label class="inline-check"><input type="checkbox" id="summarize"> Summarize email with AI (when off or using a decision model, push full message with sender/recipient details)</label>
      <label class="inline-check"><input type="checkbox" id="includeReason"> Include AI reason in notification</label>
      <label class="inline-check"><input type="checkbox" id="includeAccountType"> Include account category in notification</label>
      <label class="inline-check"><input type="checkbox" id="notifyOnError"> Notify enabled targets if triage fails</label>
      <button type="button" id="updatePrompt">Update Prompt Only</button>
      <h2>Categorized Prompt Profile</h2>
      <label class="inline-check"><input type="checkbox" id="preferPromptProfile"> Prefer Categorized Prompt Profile over raw urgency prompt</label>
      <div id="profileCategoriesContainer"></div>
      <button type="button" class="secondary" id="loadDefaultProfile">Load Default Categories</button>
      <button type="button" class="secondary" id="addCategory">Add Category</button>
    </div>

    <div class="section">
      <h2>Notification Targets</h2>
      <div id="targetsContainer"></div>
      <button type="button" id="addTarget">Add Target</button>
      <button type="button" id="saveSettings">Save All Settings</button>
      <button type="button" class="secondary" id="exportSettings">Export JSON</button>
      <button type="button" class="secondary" id="resetSettings">Reset Defaults</button>
      <div id="notificationTests"></div>
    </div>

    <div class="section">
      <h2>Test Pipeline</h2>
      <button type="button" class="secondary" data-preset="urgent">Sample: Urgent Reply</button>
      <button type="button" class="secondary" data-preset="newsletter">Sample: Newsletter</button>
      <button type="button" class="secondary" data-preset="outage">Sample: Outage</button>
      <label>Test Sender:</label><input type="text" id="testSender" value="ceo@company.com">
      <label>Test Recipient (To):</label><input type="text" id="testTo" value="you@company.com">
      <label>Test Subject:</label><input type="text" id="testSubject" value="Re: Contract approval needed">
      <label>Test Body:</label><textarea class="compact" id="testBody">Please review and reply before 5pm today.</textarea>
      <button type="button" id="testAI">Test AI Dry Run</button>
      <button type="button" id="testInbound">Test Full Pipeline</button>
      <h2>Test Message / Chat Envelope</h2>
      <button type="button" class="secondary" data-msg-preset="chatOutage">Sample: Chat Outage</button>
      <button type="button" class="secondary" data-msg-preset="groupNoise">Sample: Group Noise</button>
      <button type="button" class="secondary" data-msg-preset="eventAlert">Sample: Event Alert</button>
      <div class="row">
        <div><label>Source Kind:</label><select id="msgKind"><option value="chat">chat</option><option value="event">event</option><option value="notification">notification</option><option value="email">email</option></select></div>
        <div><label>Provider:</label><input type="text" id="msgProvider" value="telegram"></div>
        <div><label>Conversation Type:</label><select id="msgConvType"><option value="dm">dm</option><option value="group">group</option><option value="channel">channel</option><option value="broadcast">broadcast</option></select></div>
      </div>
      <div class="row">
        <div><label>Sender:</label><input type="text" id="msgSender" value="@alice"></div>
        <div><label>Conversation ID:</label><input type="text" id="msgConvId" value="chat-oncall"></div>
        <div><label>Conversation Name:</label><input type="text" id="msgConvName" value="On-Call"></div>
      </div>
      <div class="row">
        <label class="inline-check"><input type="checkbox" id="msgMention"> Mentions Me</label>
        <label class="inline-check"><input type="checkbox" id="msgReply"> Reply To Me</label>
        <label class="inline-check"><input type="checkbox" id="msgSystem"> System Event</label>
      </div>
      <label>Quoted Message (optional):</label><input type="text" id="msgQuoted" placeholder="Previous message snippet">
      <label>Message Text:</label><textarea class="compact" id="msgBody">prod db is down right now</textarea>
      <button type="button" id="testMessageDry">Test Message Dry Run</button>
      <button type="button" id="testMessageFull">Test Message Full Pipeline</button>
      <div id="testResults"></div>
    </div>
  </div>

  <script>${settingsTargetScript}
${settingsProfileScript}
${settingsClientScript}</script>
</body>
</html>`;
