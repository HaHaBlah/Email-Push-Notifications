import { buildEmailTitle, buildFooterLines, buildMetadataLines, composeBoundedMessage } from "../core/notification-format.js";

export async function sendPushover(target, payloadInput) {
  const token = target.token || target.appToken;
  const user = target.user || target.userKey;
  if (!token) throw new Error("pushover: app token is required");
  if (!user) throw new Error("pushover: user key is required");

  const { title, message, sound, priority, summarized } = payloadInput;
  const isFull = summarized === false;

  const effectivePriority = target.priority !== undefined && target.priority !== ""
    ? Number(target.priority)
    : priority;

  const body = {
    token,
    user,
    title: isFull ? buildEmailTitle(payloadInput, 250) : (title || "Email Alert"),
    message: isFull
      ? composeBoundedMessage({
        header: buildMetadataLines(payloadInput).join("\n"),
        body: payloadInput.body ?? message,
        footer: buildFooterLines(payloadInput).join("\n"),
        maxLength: 1024
      })
      : (message || ""),
    sound: target.sound || sound || "pushover",
    priority: Number.isFinite(effectivePriority) ? effectivePriority : 0
  };

  if (target.device) body.device = target.device;
  if (target.url) body.url = target.url;
  if (target.urlTitle) body.url_title = target.urlTitle;
  if (body.priority === 2) {
    body.retry = Number(target.retry) || 60;
    body.expire = Number(target.expire) || 3600;
  }

  const response = await fetch("https://api.pushover.net/1/messages.json", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok || data.status !== 1) {
    throw new Error(`Pushover error: ${JSON.stringify(data)}`);
  }
}
