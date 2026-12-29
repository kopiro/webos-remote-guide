const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function setup() {
  const calls = [], timers = new Map(), detail = {};
  const view = { style: {} };
  const ctx = vm.createContext({
    AbortController, innerWidth: 1920, innerHeight: 1080,
    window: { addEventListener() {} },
    document: {
      hidden: true, addEventListener() {},
      querySelector: key => key === "#detail" ? detail : view,
    },
    setInterval() {},
    setTimeout(callback, ms) { timers.set(callback, ms); return callback; },
    clearTimeout(callback) { timers.delete(callback); },
    fetch(url, options) {
      // Deliberately ignore abort so the transport can finish after the deadline.
      return new Promise((resolve, reject) => calls.push({ url, options, resolve, reject }));
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../app/guide.js"), "utf8"), ctx);
  vm.runInContext('control = { port: 8765, token: "fixture" };', ctx);
  return { calls, timers, detail, press: key => ctx.activate({ key, label: key }) };
}

test("a confirmed shortcut clears the deadline and admits another explicit press", async () => {
  const app = setup();
  const first = app.press("home");
  assert.equal(app.calls[0].options.body, '"home"');
  assert.equal(app.calls[0].options.redirect, "error");
  app.calls[0].resolve({ ok: true });
  await first;
  assert.equal(app.detail.textContent, "home");
  assert.equal(app.timers.size, 0);
  const next = app.press("guide");
  app.calls[1].resolve({ ok: false });
  await next;
  assert.equal(app.detail.textContent, "Could not run guide.");
  assert.equal(app.timers.size, 0);
});

for (const result of ["success", "failure"]) {
  test("timeout releases the guide and ignores late " + result, async () => {
    const app = setup();
    const first = app.press("home");
    for (let i = 0; i < 10; i++) await app.press("home");
    assert.equal(app.calls.length, 1);
    const [[expire, ms]] = app.timers;
    assert.equal(ms, 6000);
    expire();
    assert.equal(app.calls[0].options.signal.aborted, true);
    assert.equal(app.detail.textContent, "No response. home may have run.");
    assert.equal(app.calls.length, 1);
    const second = app.press("guide");
    assert.equal(app.calls.length, 2);
    if (result === "success") app.calls[0].resolve({ ok: true });
    else app.calls[0].reject(new Error("late"));
    await first;
    assert.equal(app.detail.textContent, "Running · guide");
    await app.press("home");
    assert.equal(app.calls.length, 2);
    app.calls[1].resolve({ ok: true });
    await second;
    assert.equal(app.detail.textContent, "guide");
    assert.equal(app.timers.size, 0);
  });
}
