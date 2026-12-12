import PostalMime from "postal-mime";

function decodeMimeHeader(header) {
  if (!header) return header;
  const decoded = header.replace(/=\?([^?]+)\?q\?([^\?]+)\?=/gi, (_, charset, encoded) => {
    return encoded.replace(/_/g, " ").replace(/=([a-fA-F0-9]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  });
  return decoded;
}

export async function parseEmail(rawEmail) {
  try {
    const trimmed = rawEmail.trim();
    if (trimmed.startsWith("{")) {
      const json = JSON.parse(trimmed);
      if (json.email) {
        return {
          from: json.email.from || "",
          subject: decodeMimeHeader(json.email.subject) || "(No Subject)",
          body: json.email.body || json.email.text || json.email.html || ""
        };
      }
      if (json.sender) {
        return {
          from: json.sender || "",
          subject: decodeMimeHeader(json.subject) || "(No Subject)",
          body: json.body || json.text || json.html || ""
        };
      }
    }

    const parsed = await PostalMime.parse(rawEmail);
    const from = parsed.from ? (parsed.from.name ? `${parsed.from.name} <${parsed.from.address}>` : parsed.from.address) : "";
    const subject = decodeMimeHeader(parsed.subject) || "";
    let body = parsed.text || "";

    if (!body && parsed.html) {
      body = parsed.html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    }

    return { from, subject, body: body.trim().slice(0, 2000) };
  } catch (parseErr) {
    const headerEndIndex = rawEmail.indexOf("\r\n\r\n");
    let body = headerEndIndex !== -1 ? rawEmail.slice(headerEndIndex + 4) : "";

    body = body
      .replace(/<[^>]*>/g, " ")
      .replace(/Content-Type:[^\n]+/gi, "")
      .replace(/Content-Transfer-Encoding:[^\n]+/gi, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 2000);

    const subjectMatch = rawEmail.match(/Subject:([^\r\n]*)/i);
    const subject = subjectMatch ? decodeMimeHeader(subjectMatch[1].replace(/^=\?=\?/, "").replace(/=\?=\?/, "").trim()) : "(No Subject)";
    const fromMatch = rawEmail.match(/From:([^\r\n]*)/i);
    const from = fromMatch ? fromMatch[1].replace(/<([^>]*)>/, "$1").trim() : "Unknown Sender";

    return { from, subject, body };
  }
}

export function parseEmailSimple(rawEmail) {
  const headerEndIndex = rawEmail.indexOf("\r\n\r\n");
  let body = headerEndIndex !== -1 ? rawEmail.slice(headerEndIndex + 4) : "";

  body = body
    .replace(/<[^>]*>/g, " ")
    .replace(/Content-Type:[^\n]+/gi, "")
    .replace(/Content-Transfer-Encoding:[^\n]+/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2000);

  const subjectMatch = rawEmail.match(/Subject:([^\r\n]*)/i);
  const subject = subjectMatch ? subjectMatch[1].replace(/^=\?=\?/, "").replace(/=\?=\?/, "").trim() : "(No Subject)";
  const fromMatch = rawEmail.match(/From:([^\r\n]*)/i);
  const from = fromMatch ? fromMatch[1].replace(/<([^>]*)>/, "$1").trim() : "Unknown Sender";

  return { from, subject, body };
}