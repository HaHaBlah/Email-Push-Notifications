export async function sendBark(target, { title, message, priority }) {
  const url = (target.server || "https://api.bark.cc").replace(/\/$/, "");
  const deviceToken = target.deviceToken;
  if (!deviceToken) throw new Error("bark: deviceToken is required");

  const encodedTitle = encodeURIComponent(title || "Email Alert");
  const encodedMessage = encodeURIComponent(message);
  const urlWithToken = target.server ? `${url}/${deviceToken}` : `https://${url}/${deviceToken}`;

  const queryString = new URLSearchParams({ title: encodedTitle, body: encodedMessage });
  if (priority !== undefined) queryString.set("priority", String(priority));

  const res = await fetch(`${urlWithToken}?${queryString}`, { method: "POST" });
  if (res.status !== 200 && res.status !== 201) throw new Error(`Bark error (${res.status}): ${await res.text()}`);
}