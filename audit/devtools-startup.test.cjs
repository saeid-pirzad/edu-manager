"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { waitForDevToolsPage } = require("./devtools-startup.cjs");

const port = 43123;
const page = {
  id: "isolated-page",
  type: "page",
  webSocketDebuggerUrl:
    "ws://127.0.0.1:" + port + "/devtools/page/isolated-page",
};
const response = (pages = [page], status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => pages,
});
const codedError = (code) => Object.assign(Error(code), { code });

function fixture(overrides = {}) {
  const browser = Object.assign(new EventEmitter(), {
    exitCode: null,
    signalCode: null,
  });
  let elapsed = 0;
  const calls = [],
    sleeps = [];
  const options = {
    browser,
    portFile: "isolated-profile/DevToolsActivePort",
    readFile: () => String(port) + "\n/devtools/browser/isolated\n",
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return response();
    },
    now: () => elapsed,
    delay: async (ms) => {
      sleeps.push(ms);
      elapsed += ms;
    },
    timeoutMs: 50,
    retryMs: 5,
    requestTimeoutMs: 10,
    ...overrides,
  };
  return {
    options,
    browser,
    calls,
    sleeps,
    advance: (ms) => {
      elapsed += ms;
    },
  };
}

test("startup waits for the missing, empty and incomplete port file before fetching", async () => {
  const f = fixture();
  const values = [null, "", "43x", "65536", String(port) + "\r\n/browser"];
  f.options.readFile = (file, encoding) => {
    assert.equal(file, f.options.portFile);
    assert.equal(encoding, "utf8");
    const value = values.shift();
    if (value === null) throw codedError("ENOENT");
    return value;
  };
  assert.equal(await waitForDevToolsPage(f.options), page);
  assert.deepEqual(f.sleeps, [5, 5, 5, 5]);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, "http://127.0.0.1:" + port + "/json");
  assert.ok(f.calls[0].init.signal instanceof AbortSignal);
  assert.equal(f.browser.listenerCount("error"), 0);
  assert.equal(f.browser.listenerCount("exit"), 0);
});

test("startup retries a temporary Windows port-file lock before fetching", async () => {
  const f = fixture();
  let reads = 0;
  f.options.readFile = () => {
    if (++reads === 1) throw codedError("EBUSY");
    return String(port);
  };
  assert.equal(await waitForDevToolsPage(f.options), page);
  assert.equal(reads, 2);
  assert.deepEqual(f.sleeps, [5]);
  assert.equal(f.calls.length, 1);
  assert.equal(f.browser.listenerCount("error"), 0);
  assert.equal(f.browser.listenerCount("exit"), 0);
});

test("startup keeps one deadline across locks, missing files and incomplete ports", async () => {
  const f = fixture();
  const values = [
    codedError("EBUSY"),
    codedError("ENOENT"),
    "",
    "43x",
    codedError("EBUSY"),
    String(port),
  ];
  f.options.readFile = () => {
    const value = values.shift();
    if (value instanceof Error) throw value;
    return value;
  };
  assert.equal(await waitForDevToolsPage(f.options), page);
  assert.deepEqual(f.sleeps, [5, 5, 5, 5, 5]);
  assert.equal(f.calls.length, 1);
  assert.equal(values.length, 0);
});

test("a persistent port-file lock fails at the original deadline and cleans up", async () => {
  const f = fixture({
    readFile: () => {
      throw codedError("EBUSY");
    },
    timeoutMs: 12,
  });
  await assert.rejects(
    waitForDevToolsPage(f.options),
    /within 12 ms: port file is busy \(EBUSY\)/,
  );
  assert.deepEqual(f.sleeps, [5, 5, 2]);
  assert.equal(f.calls.length, 0);
  assert.equal(f.browser.listenerCount("error"), 0);
  assert.equal(f.browser.listenerCount("exit"), 0);
});

test("a file permission error after a temporary lock still fails immediately", async () => {
  const denied = codedError("EACCES");
  const f = fixture();
  let reads = 0;
  f.options.readFile = () => {
    throw ++reads === 1 ? codedError("EBUSY") : denied;
  };
  await assert.rejects(
    waitForDevToolsPage(f.options),
    (caught) => caught === denied,
  );
  assert.equal(reads, 2);
  assert.deepEqual(f.sleeps, [5]);
  assert.equal(f.calls.length, 0);
  assert.equal(f.browser.listenerCount("error"), 0);
  assert.equal(f.browser.listenerCount("exit"), 0);
});

test("browser exit during a port-file lock stops startup before another read", async () => {
  let reads = 0;
  const f = fixture({
    readFile: () => {
      reads++;
      throw codedError("EBUSY");
    },
  });
  f.options.delay = async () => f.browser.emit("exit", 1, null);
  await assert.rejects(
    waitForDevToolsPage(f.options),
    /Browser exited.*code: 1/,
  );
  assert.equal(reads, 1);
  assert.equal(f.calls.length, 0);
  assert.equal(f.browser.listenerCount("error"), 0);
  assert.equal(f.browser.listenerCount("exit"), 0);
});

test("startup retries transient connections, temporary HTTP and pending page targets only", async () => {
  const f = fixture();
  const results = [
    new TypeError("fetch failed", { cause: codedError("ECONNREFUSED") }),
    codedError("UND_ERR_SOCKET"),
    response(undefined, 503),
    response([]),
    response([{ type: "service_worker" }]),
    response([{ type: "page" }]),
    response(),
  ];
  f.options.fetchImpl = async () => {
    const result = results.shift();
    if (result instanceof Error) throw result;
    return result;
  };
  assert.equal(await waitForDevToolsPage(f.options), page);
  assert.deepEqual(f.sleeps, [5, 5, 5, 5, 5, 5]);
  assert.equal(results.length, 0);
});

for (const pages of [undefined, null, {}, "targets", [null], [7], [[]]])
  test(
    "startup rejects invalid target response " + JSON.stringify(pages),
    async () => {
      const f = fixture({
        fetchImpl: async () => ({ ...response(), json: async () => pages }),
      });
      await assert.rejects(waitForDevToolsPage(f.options), /invalid targets/);
      assert.deepEqual(f.sleeps, []);
      assert.equal(f.browser.listenerCount("exit"), 0);
    },
  );

for (const url of [
  "bad-url",
  "wss://127.0.0.1:" + port + "/devtools/page/isolated",
  "ws://example.com:" + port + "/devtools/page/isolated",
  "ws://127.0.0.1:1234/devtools/page/isolated",
  "ws://127.0.0.1:" + port + "/wrong-path",
])
  test("startup rejects invalid page URL " + url, async () => {
    const f = fixture({
      fetchImpl: async () => response([{ ...page, webSocketDebuggerUrl: url }]),
    });
    await assert.rejects(
      waitForDevToolsPage(f.options),
      /invalid page WebSocket URL/,
    );
    assert.deepEqual(f.sleeps, []);
  });

test("startup chooses a valid page rather than a worker or an unfinished page", async () => {
  const f = fixture({
    fetchImpl: async () =>
      response([{ type: "service_worker" }, { type: "page" }, page]),
  });
  assert.equal(await waitForDevToolsPage(f.options), page);
  assert.deepEqual(f.sleeps, []);
});

test("startup does not retry permanent HTTP errors", async () => {
  const f = fixture({ fetchImpl: async () => response(undefined, 401) });
  await assert.rejects(waitForDevToolsPage(f.options), /HTTP 401/);
  assert.deepEqual(f.sleeps, []);
});

test("startup does not retry malformed JSON, programming or file permission errors", async () => {
  for (const error of [
    new SyntaxError("invalid JSON"),
    new TypeError("programming failure"),
    codedError("EBUSY"),
    new TypeError("fetch failed", { cause: codedError("EBUSY") }),
  ]) {
    const f = fixture({
      fetchImpl: async () => {
        throw error;
      },
    });
    await assert.rejects(
      waitForDevToolsPage(f.options),
      (caught) => caught === error,
    );
    assert.deepEqual(f.sleeps, []);
  }
  const denied = codedError("EACCES");
  const f = fixture({
    readFile: () => {
      throw denied;
    },
  });
  await assert.rejects(
    waitForDevToolsPage(f.options),
    (caught) => caught === denied,
  );
  assert.equal(f.calls.length, 0);
});

test("startup has one overall deadline while waiting for the port file", async () => {
  const f = fixture({ readFile: () => "", timeoutMs: 12 });
  await assert.rejects(
    waitForDevToolsPage(f.options),
    /within 12 ms: port file/,
  );
  assert.deepEqual(f.sleeps, [5, 5, 2]);
  assert.equal(f.calls.length, 0);
});

test("startup has one overall deadline while waiting for page targets", async () => {
  const f = fixture({ fetchImpl: async () => response([]), timeoutMs: 12 });
  await assert.rejects(
    waitForDevToolsPage(f.options),
    /within 12 ms: no page target/,
  );
  assert.deepEqual(f.sleeps, [5, 5, 2]);
});

test("a response that arrives after the overall deadline cannot start CDP", async () => {
  const f = fixture({ timeoutMs: 12 });
  f.options.fetchImpl = async () => {
    f.advance(13);
    return response();
  };
  await assert.rejects(waitForDevToolsPage(f.options), /within 12 ms/);
  assert.deepEqual(f.sleeps, []);
});

test("a hanging fetch is aborted within the overall deadline, even if it ignores abort", async () => {
  let signal;
  const f = fixture({
    now: () => performance.now(),
    delay: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    timeoutMs: 25,
    requestTimeoutMs: 1000,
    fetchImpl: async (_, init) => {
      signal = init.signal;
      return new Promise(() => {});
    },
  });
  await assert.rejects(waitForDevToolsPage(f.options), /within 25 ms/);
  assert.equal(signal.aborted, true);
  assert.equal(signal.reason.code, "DEVTOOLS_REQUEST_TIMEOUT");
});

test("a hanging JSON body is aborted before startup can wait indefinitely", async () => {
  let signal;
  const f = fixture({
    now: () => performance.now(),
    delay: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    timeoutMs: 25,
    requestTimeoutMs: 1000,
    fetchImpl: async (_, init) => {
      signal = init.signal;
      return { ...response(), json: () => new Promise(() => {}) };
    },
  });
  await assert.rejects(waitForDevToolsPage(f.options), /within 25 ms/);
  assert.equal(signal.aborted, true);
});

test("startup reports a process that already exited instead of polling", async () => {
  const f = fixture();
  f.browser.exitCode = 1;
  await assert.rejects(
    waitForDevToolsPage(f.options),
    /Browser exited.*code: 1/,
  );
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.sleeps, []);
});

test("startup preserves an already captured launch error", async () => {
  const error = codedError("ENOENT");
  const f = fixture({ getLaunchError: () => error });
  await assert.rejects(
    waitForDevToolsPage(f.options),
    (caught) => caught === error,
  );
  assert.equal(f.calls.length, 0);
});

for (const event of ["error", "exit"])
  test(
    "browser " + event + " interrupts a pending endpoint request",
    async () => {
      const f = fixture();
      const launchError = codedError("SPAWN_FAILURE");
      let signal;
      f.options.fetchImpl = async (_, init) => {
        signal = init.signal;
        if (event === "error") f.browser.emit("error", launchError);
        else f.browser.emit("exit", null, "SIGTERM");
        return new Promise(() => {});
      };
      await assert.rejects(waitForDevToolsPage(f.options), (caught) =>
        event === "error"
          ? caught === launchError
          : /Browser exited.*SIGTERM/.test(caught.message),
      );
      assert.equal(signal.aborted, true);
      assert.deepEqual(f.sleeps, []);
      assert.equal(f.browser.listenerCount("error"), 0);
      assert.equal(f.browser.listenerCount("exit"), 0);
    },
  );
