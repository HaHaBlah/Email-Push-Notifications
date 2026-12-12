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
