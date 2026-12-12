export async function sendPushbullet(target, { title, message, priority }) {
  const url = "https://api.pushbullet.com/v2/pushes";
  const payload = {
    type: "note",
    title: title || "Email Alert",
    body: message
  };
  if (priority !== undefined) payload.priority = priority;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Access-Token": target.accessToken },
    body: JSON.stringify(payload)
  });
  if (res.status !== 200 && res.status !== 201) throw new Error(`Pushbullet error (${res.status}): ${await res.text()}`);
}