export async function sendGotify(target, { title, message, priority }) {
  const url = (target.server || "").replace(/\/$/, "");
  if (!url) throw new Error("gotify: server is required");
  const appToken = target.appToken;
  if (!appToken) throw new Error("gotify: appToken is required");

  const res = await fetch(`${url}/message`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${appToken}` },
    body: JSON.stringify({ title: title || "Email Alert", message, priority: priority !== undefined ? priority : 5 })
  });
  if (res.status !== 200 && res.status !== 201) throw new Error(`Gotify error (${res.status}): ${await res.text()}`);
}