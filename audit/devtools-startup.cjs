"use strict";
const fs = require("node:fs");

const transientCodes = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EPIPE",
  "ETIMEDOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "DEVTOOLS_REQUEST_TIMEOUT",
]);
const transientStatuses = new Set([404, 502, 503, 504]);

function transientFailure(error) {
  for (let current = error; current; current = current.cause)
    if (transientCodes.has(current.code)) return true;
  return false;
}

// Used only before the audit's first CDP connection. No application scenario is
// retried: Chromium may publish the port file before its HTTP endpoint is ready.
async function waitForDevToolsPage({
  browser,
  portFile,
  fetchImpl = globalThis.fetch,
  readFile = fs.readFileSync,
  delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => performance.now(),
  timeoutMs = 20000,
  retryMs = 100,
  requestTimeoutMs = 1000,
  getLaunchError = () => undefined,
}) {
  const deadline = now() + timeoutMs;
  let browserFailure,
    activeRequest,
    lastReason = "port file is not ready";
  const failed = (error) => {
    browserFailure = error;
    activeRequest?.abort(error);
  };
  const exited = (code, signal) =>
    failed(
      Error(
        "Browser exited before its debugging endpoint became ready " +
          "(code: " +
          code +
          ", signal: " +
          signal +
          ").",
      ),
    );
  const checkBrowser = () => {
    const launchError = getLaunchError();
    if (launchError) throw launchError;
    if (browserFailure) throw browserFailure;
    if (browser.exitCode != null || browser.signalCode != null)
      exited(browser.exitCode, browser.signalCode);
    if (browserFailure) throw browserFailure;
  };
  browser.once("error", failed);
  browser.once("exit", exited);
  try {
    while (now() < deadline) {
      checkBrowser();
      let rawPort = "",
        portFileError;
      try {
        rawPort = readFile(portFile, "utf8").split(/\r?\n/, 1)[0].trim();
      } catch (error) {
        // Windows can briefly lock this file while Chromium publishes its port.
        // Retry only startup absence/lock errors within the existing deadline.
        if (error.code !== "ENOENT" && error.code !== "EBUSY") throw error;
        portFileError = error.code;
      }
      const port = /^\d+$/.test(rawPort) ? Number(rawPort) : 0;
      if (Number.isInteger(port) && port > 0 && port <= 65535) {
        const request = new AbortController();
        activeRequest = request;
        const timeout = Error("Browser debugging endpoint request timed out.");
        timeout.code = "DEVTOOLS_REQUEST_TIMEOUT";
        const timer = setTimeout(
          () => request.abort(timeout),
          Math.max(1, Math.min(requestTimeoutMs, deadline - now())),
        );
        let onAbort;
        const aborted = new Promise((_, reject) => {
          onAbort = () => reject(request.signal.reason);
          request.signal.addEventListener("abort", onAbort, { once: true });
        });
        try {
          const result = await Promise.race([
            (async () => {
              const response = await fetchImpl(
                "http://127.0.0.1:" + port + "/json",
                { signal: request.signal },
              );
              if (!response.ok) {
                if (!transientStatuses.has(response.status))
                  throw Error(
                    "Browser debugging endpoint returned HTTP " +
                      response.status +
                      ".",
                  );
                return { pending: "HTTP " + response.status };
              }
              return { pages: await response.json() };
            })(),
            aborted,
          ]);
          checkBrowser();
          if (now() >= deadline) break;
          if (Object.hasOwn(result, "pages")) {
            if (
              !Array.isArray(result.pages) ||
              result.pages.some(
                (page) =>
                  !page || typeof page !== "object" || Array.isArray(page),
              )
            )
              throw Error(
                "Browser debugging endpoint returned invalid targets.",
              );
            const page = result.pages.find(
              (target) =>
                target.type === "page" &&
                typeof target.webSocketDebuggerUrl === "string" &&
                target.webSocketDebuggerUrl,
            );
            if (page) {
              let socket;
              try {
                socket = new URL(page.webSocketDebuggerUrl);
              } catch {}
              if (
                !socket ||
                socket.protocol !== "ws:" ||
                socket.hostname !== "127.0.0.1" ||
                socket.port !== String(port) ||
                !socket.pathname.startsWith("/devtools/page/")
              )
                throw Error(
                  "Browser debugging endpoint returned an invalid page WebSocket URL.",
                );
              return page;
            }
          }
          lastReason = result.pending || "no page target is ready";
        } catch (error) {
          checkBrowser();
          if (!transientFailure(error)) throw error;
          lastReason = error.message;
        } finally {
          clearTimeout(timer);
          request.signal.removeEventListener("abort", onAbort);
          activeRequest = undefined;
        }
      } else
        lastReason =
          portFileError === "EBUSY"
            ? "port file is busy (EBUSY)"
            : "port file is missing, incomplete or invalid";
      const remaining = deadline - now();
      if (remaining > 0) await delay(Math.min(retryMs, remaining));
    }
    checkBrowser();
    throw Error(
      "Browser debugging endpoint did not become ready within " +
        timeoutMs +
        " ms: " +
        lastReason +
        ".",
    );
  } finally {
    browser.removeListener("error", failed);
    browser.removeListener("exit", exited);
  }
}

module.exports = { waitForDevToolsPage };
