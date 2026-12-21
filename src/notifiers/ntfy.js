import { buildEmailTitle, buildFooterLines, buildMetadataLines, composeBoundedMessage } from "../core/notification-format.js";

function sanitizeHeaderValue(value) {
  const clean = String(value || "Email Alert").replace(/[\r\n]+/g, " ").trim();
  const isLatin1 = /^[\x20-\xff]*$/.test(clean);
  if (isLatin1) return clean;
  const bytes = new TextEncoder().encode(clean);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `=?UTF-8?B?${btoa(bin)}?=`;
}

function mapNtfyPriority(priority) {
  if (priority === undefined || priority === null || priority === "") return undefined;
  const validStrings = new Set(["min", "low", "default", "high", "max", "urgent", "1", "2", "3", "4", "5"]);
  const str = String(priority).toLowerCase();
  if (str === "0") return "default";
  if (str === "1") return "high";
  if (str === "2") return "urgent";
  if (str === "-1") return "low";
  if (str === "-2") return "min";
  return validStrings.has(str) ? str : "default";
}

export async function sendNtfy(target, payloadInput) {
  const server = (target.server || "https://ntfy.sh").replace(/\/$/, "");
  const topic = target.topic;
  if (!topic) throw new Error("ntfy: topic is required");

  const { title, message, priority, summarized } = payloadInput;
  const isFull = summarized === false;
  const effectiveTitle = isFull ? buildEmailTitle(payloadInput, 150) : (title || "Email Alert");
  const effectiveBody = isFull
    ? composeBoundedMessage({
      header: buildMetadataLines(payloadInput).join("\n"),
      body: payloadInput.body ?? message,
      footer: buildFooterLines(payloadInput).join("\n"),
      maxBytes: 4000
    })
    : String(message || "");

  const headers = {
    Title: sanitizeHeaderValue(effectiveTitle)
  };
  const mappedPriority = mapNtfyPriority(target.priority ?? priority);
  if (mappedPriority) headers.Priority = mappedPriority;
  if (target.tags) headers.Tags = sanitizeHeaderValue(target.tags);
  if (target.click) headers.Click = sanitizeHeaderValue(target.click);
  const groupKey = payloadInput.groupKey || payloadInput.conversationId;
  if (groupKey) headers["X-Sequence-ID"] = sanitizeHeaderValue(String(groupKey).slice(0, 64));

  if (target.token) {
    headers.Authorization = `Bearer ${target.token}`;
  } else if (target.username && target.password) {
    headers.Authorization = `Basic ${btoa(`${target.username}:${target.password}`)}`;
  }

  const res = await fetch(`${server}/${encodeURIComponent(topic)}`, {
    method: "POST",
    headers,
    body: effectiveBody
  });
  if (!res.ok) throw new Error(`ntfy error (${res.status}): ${await res.text()}`);
}
