import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEmail } from "../src/core/parse-email.js";

test("parseEmail extracts from simple MIME", async () => {
  const raw = "From: sender@test.com\r\nSubject: Test Subject\r\n\r\nHello world";
  const parsed = await parseEmail(raw);
  assert.equal(parsed.from, "sender@test.com");
  assert.equal(parsed.subject, "Test Subject");
  assert.equal(parsed.body, "Hello world");
});

test("parseEmail strips HTML tags when text/plain absent", async () => {
  const htmlRaw = "Content-Type: text/html\r\n\r\n<html><body><h1>Hi</h1><p>Body</p></body></html>";
  const parsed = await parseEmail(htmlRaw);
  assert.equal(parsed.body, "Hi Body");
});

test("parseEmail handles non-ASCII subject (encoded word)", async () => {
  const raw = "From: sender@ex.com\r\nSubject: =?utf-8?q?Hello_World_=e2=9c=93_Cap?=\r\n\r\nBody";
  const parsed = await parseEmail(raw);
  assert.equal(parsed.subject, "Hello World ✓ Cap");
});

test("parseEmail handles quoted-printable transfer encoding", async () => {
  const raw = "Content-Type: text/plain\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nHello=20world!";
  const parsed = await parseEmail(raw);
  assert.ok(parsed.body.includes("Hello"));
});

test("parseEmail handles CloudMailin JSON webhook payload", async () => {
  const raw = JSON.stringify({ email: { from: "sender@cloudmailin.net", subject: "CloudMailin Test", body: "Test body" } });
  const parsed = await parseEmail(raw);
  assert.equal(parsed.from, "sender@cloudmailin.net");
  assert.equal(parsed.subject, "CloudMailin Test");
  assert.equal(parsed.body, "Test body");
});

test("parseEmail handles Resend Inbound JSON webhook payload", async () => {
  const raw = JSON.stringify({ sender: "sender@resend.app", subject: "Resend Test", text: "Resend body" });
  const parsed = await parseEmail(raw);
  assert.equal(parsed.from, "sender@resend.app");
  assert.equal(parsed.subject, "Resend Test");
  assert.equal(parsed.body, "Resend body");
});