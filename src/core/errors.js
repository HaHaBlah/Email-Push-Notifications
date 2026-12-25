function safeToString(value) {
  try {
    return String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

export function getErrorMessage(err) {
  if (err instanceof Error) return err.message || safeToString(err);
  if (err && typeof err === "object" && "message" in err && err.message !== undefined && err.message !== null) {
    const msg = safeToString(err.message);
    if (msg !== "") return msg;
  }
  return safeToString(err);
}

export function getErrorStatusCode(err, fallback = 400) {
  if (err && typeof err === "object" && "statusCode" in err) {
    const code = Number(err.statusCode);
    if (Number.isInteger(code) && code >= 100 && code <= 599) return code;
  }
  return fallback;
}

export function isAlertedError(err) {
  return Boolean(err && typeof err === "object" && "alerted" in err && err.alerted);
}
