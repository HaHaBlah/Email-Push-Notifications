export async function sendTelegram(target, { title, message, priority: _priority }) {
  const url = `https://api.telegram.org/bot${target.botToken}/sendMessage`;
  const payload = { chat_id: target.chatId, text: `${title ? title + "\n" : ""}${message}`, parse_mode: "HTML" };
  if (target.notification_disabled === true) return;
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (!res.ok || data.ok !== true) throw new Error(`Telegram error: ${JSON.stringify(data)}`);
}