export async function sendPushover(target, { title, message, sound, priority }) {
  const response = await fetch("https://api.pushover.net/1/messages.json", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: target.token, user: target.user, title, message, sound, priority })
  });
  const data = await response.json();
  if (!response.ok || data.status !== 1) throw new Error(`Pushover error: ${JSON.stringify(data)}`);
}