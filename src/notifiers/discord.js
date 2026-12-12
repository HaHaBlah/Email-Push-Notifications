export async function sendDiscord(target, { title, message, priority }) {
  const url = target.webhookUrl;
  if (!url) throw new Error("discord: webhookUrl is required");

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ embeds: [{ title: title || "Email Alert", description: message, color: priority === 1 ? 0xff0000 : 0x00ff00 }] })
  });
  if (!res.ok) throw new Error(`Discord error (${res.status}): ${await res.text()}`);
}
