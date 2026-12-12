export async function sendWebhook(target, { title, message, priority }) {
  const url = target.url;
  if (!url) throw new Error("webhook: url is required");

  const headers = target.headers || {};
  const payload = { title: title || "Email Alert", message, priority: priority !== undefined ? priority : 0, timestamp: new Date().toISOString() };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(`Webhook error (${res.status}): ${await res.text()}`);
}