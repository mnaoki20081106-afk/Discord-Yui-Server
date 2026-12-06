import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const src = await readFile(
  new URL("../src/security/gateway.ts", import.meta.url),
  "utf8"
);

// Regression: /start runs on every Worker request. It used to connect
// immediately (ignoring backoff, no lock), so one dashboard load opened dozens
// of sockets and IDENTIFYed 1000+ times, which made Discord reset the bot token.

test("/start does not bypass a pending reconnect/backoff alarm", () => {
  const start = src.slice(src.indexOf('path === "/start"'), src.indexOf('path === "/stop"'));
  assert.match(start, /getAlarm\(\)/);
  assert.match(start, /pending === null/);
});

test("connect is single-flight", () => {
  assert.match(src, /private connecting: Promise<void> \| null = null/);
  assert.match(src, /this\.connecting = this\.openSocket\(\)/);
});

test("IDENTIFY is budgeted per 24h and the budget survives stop()", () => {
  assert.match(src, /IDENTIFY_BUDGET = 100/);
  assert.match(src, /identify budget exhausted/);
  assert.match(src, /identifyTimes: kept\.identifyTimes \?\? \[\]/);
});

test("auth failures back off for minutes, not seconds", () => {
  assert.match(src, /status === 401 \|\| status === 403 \? AUTH_FAILURE_DELAY_MS/);
  assert.match(src, /fatalClose\(event\.code\) \? AUTH_FAILURE_DELAY_MS/);
  assert.doesNotMatch(src, /Math\.min\(60_000, 1000 \*/);
});
