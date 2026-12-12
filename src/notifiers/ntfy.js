export async function sendNtfy(target, { title, message, priority: _priority }) {
  const server = (target.server || "https://ntfy.sh").replace(/\/$/, "");
  const topic = target.topic;
  if (!topic) throw new Error("ntfy: topic is required");
  const headers = { Title: title || "Email Alert" };
  if (_priority !== undefined) headers.Priority = String(_priority);
  if (target.token) headers.Authorization = `Bearer ${target.token}`;

  const res = await fetch(`${server}/${topic}`, { method: "POST", headers, body: message });
  if (!res.ok) throw new Error(`ntfy error (${res.status}): ${await res.text()}`);
}

export async function sendTelegram(target, { title, message, priority: _priority }) {
  const url = `https://api.telegram.org/bot${target.botToken}/sendMessage`;
  const payload = { chat_id: target.chatId, text: `${title ? title + "\n" : ""}${message}`, parse_mode: "HTML" };
  if (target.notification_disabled !== true) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await res.json();
    if (!res.ok || data.ok !== true) throw new Error(`Telegram error: ${JSON.stringify(data)}`);
  }
}

export async function sendBark(target, { title, message, priority: _priority }) {
  const url = (target.server || "https://api.bark.cc").replace(/\/$/, "");
  const deviceToken = target.deviceToken;
  if (!deviceToken) throw new Error("bark: deviceToken is required");

  const encodedTitle = encodeURIComponent(title || "Email Alert");
  const encodedMessage = encodeURIComponent(message);
  const urlWithToken = target.server ? `${url}/${deviceToken}` : `https://${url}/${deviceToken}`;

  const queryString = new URLSearchParams({ title: encodedTitle, body: encodedMessage });
  if (_priority !== undefined) queryString.set("priority", String(_priority));

  const res = await fetch(`${urlWithToken}?${queryString}`, { method: "POST" });
  if (!res.ok) throw new Error(`Bark error (${res.status}): ${await res.text()}`);
}

export async function sendGotify(target, { title, message, priority: _priority }) {
  const url = (target.server || "").replace(/\/$/, "");
  if (!url) throw new Error("gotify: server is required");
  const appToken = target.appToken;
  if (!appToken) throw new Error("gotify: appToken is required");

  const res = await fetch(`${url}/message`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${appToken}` },
    body: JSON.stringify({ title: title || "Email Alert", message, priority: _priority !== undefined ? _priority : 5 })
  });
  if (!res.ok) throw new Error(`Gotify error (${res.status}): ${await res.text()}`);
}

export async function sendPushbullet(target, { title, message, priority: _priority }) {
  const url = "https://api.pushbullet.com/v2/pushes";
  const payload = { type: "note", title: title || "Email Alert", body: message };
  if (_priority !== undefined) payload.priority = _priority;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Access-Token": target.accessToken },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(`Pushbullet error (${res.status}): ${await res.text()}`);
}

export async function sendDiscord(target, { title, message, priority: _priority }) {
  const url = target.webhookUrl;
  if (!url) throw new Error("discord: webhookUrl is required");

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ embeds: [{ title: title || "Email Alert", description: message, color: _priority === 1 ? 0xff0000 : 0x00ff00 }] })
  });
  if (!res.ok) throw new Error(`Discord error (${res.status}): ${await res.text()}`);
}

export async function sendSlack(target, { title, message, priority: _priority }) {
  const url = target.webhookUrl;
  if (!url) throw new Error("slack: webhookUrl is required");

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: `*${title || "Email Alert"}*\n${message}` })
  });
  if (!res.ok) throw new Error(`Slack error (${res.status}): ${await res.text()}`);
}

export async function sendWebhook(target, { title, message, priority: _priority }) {
  const url = target.url;
  if (!url) throw new Error("webhook: url is required");

  const headers = target.headers || {};
  const payload = { title: title || "Email Alert", message, priority: _priority !== undefined ? _priority : 0, timestamp: new Date().toISOString() };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(`Webhook error (${res.status}): ${await res.text()}`);
}