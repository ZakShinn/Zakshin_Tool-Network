const dns = require("node:dns").promises;
const tls = require("node:tls");

const REQUEST_TIMEOUT_MS = 8000;

function json(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload, null, 2));
}

function getQuery(req) {
  const origin = `http://${req.headers.host || "localhost"}`;
  return new URL(req.url, origin).searchParams;
}

function withTimeout(promise, timeoutMs, timeoutMessage) {
  const timeout = new Promise((_, reject) => {
    setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
  });
  return Promise.race([promise, timeout]);
}

async function resolveTarget(target) {
  try {
    const addresses = await dns.lookup(target, { all: true });
    const ipv4 = addresses.filter((item) => item.family === 4).map((item) => item.address);
    const ipv6 = addresses.filter((item) => item.family === 6).map((item) => item.address);
    return {
      target,
      ipv4,
      ipv6,
      raw: addresses
    };
  } catch (error) {
    return {
      target,
      error: error.message
    };
  }
}

async function checkWebsite(targetUrl) {
  const startedAt = Date.now();
  try {
    const response = await withTimeout(
      fetch(targetUrl, {
        method: "GET",
        redirect: "follow"
      }),
      REQUEST_TIMEOUT_MS,
      `Timeout after ${REQUEST_TIMEOUT_MS}ms`
    );
    const elapsedMs = Date.now() - startedAt;
    return {
      url: targetUrl,
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      elapsedMs,
      finalUrl: response.url
    };
  } catch (error) {
    return {
      url: targetUrl,
      ok: false,
      error: error.message,
      elapsedMs: Date.now() - startedAt
    };
  }
}

async function checkDoH(domain) {
  const startedAt = Date.now();
  const url = `https://${domain}/dns-query?name=example.com&type=A`;
  try {
    const response = await withTimeout(
      fetch(url, {
        method: "GET",
        headers: {
          accept: "application/dns-json"
        }
      }),
      REQUEST_TIMEOUT_MS,
      `Timeout after ${REQUEST_TIMEOUT_MS}ms`
    );
    let body = null;
    try {
      body = await response.json();
    } catch (_) {
      body = null;
    }
    const hasAnswer = Array.isArray(body?.Answer) && body.Answer.length > 0;
    return {
      domain,
      endpoint: "/dns-query",
      supported: response.ok && hasAnswer,
      status: response.status,
      elapsedMs: Date.now() - startedAt,
      hasAnswer
    };
  } catch (error) {
    return {
      domain,
      endpoint: "/dns-query",
      supported: false,
      error: error.message,
      elapsedMs: Date.now() - startedAt
    };
  }
}

function encodeDnsQuestion(hostname) {
  const labels = hostname.split(".");
  const parts = [];
  for (const label of labels) {
    const buf = Buffer.from(label, "ascii");
    parts.push(Buffer.from([buf.length]));
    parts.push(buf);
  }
  parts.push(Buffer.from([0x00]));
  return Buffer.concat(parts);
}

function buildDnsQuery(hostname) {
  const header = Buffer.from([
    0x12, 0x34,
    0x01, 0x00,
    0x00, 0x01,
    0x00, 0x00,
    0x00, 0x00,
    0x00, 0x00
  ]);
  const question = encodeDnsQuestion(hostname);
  const qtypeAndClass = Buffer.from([0x00, 0x01, 0x00, 0x01]);
  const payload = Buffer.concat([header, question, qtypeAndClass]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length, 0);
  return Buffer.concat([length, payload]);
}

async function checkDoT(domain) {
  const startedAt = Date.now();
  const socketResult = await new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: domain,
        port: 853,
        servername: domain,
        rejectUnauthorized: false
      },
      () => {
        const query = buildDnsQuery("example.com");
        socket.write(query);
      }
    );

    const timer = setTimeout(() => {
      socket.destroy(new Error(`Timeout after ${REQUEST_TIMEOUT_MS}ms`));
    }, REQUEST_TIMEOUT_MS);

    socket.on("data", (chunk) => {
      clearTimeout(timer);
      socket.end();
      resolve({
        supported: chunk.length > 0,
        tlsProtocol: socket.getProtocol(),
        elapsedMs: Date.now() - startedAt
      });
    });

    socket.on("error", (error) => {
      clearTimeout(timer);
      resolve({
        supported: false,
        error: error.message,
        elapsedMs: Date.now() - startedAt
      });
    });

    socket.on("end", () => {
      clearTimeout(timer);
    });
  });

  return {
    domain,
    port: 853,
    ...socketResult
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return json(res, 405, {
      error: "Method not allowed. Use GET."
    });
  }

  const query = getQuery(req);
  const action = query.get("action");

  if (!action) {
    return json(res, 400, {
      error: "Missing action query parameter.",
      supportedActions: ["resolve", "check-web", "check-doh", "check-dot", "all"]
    });
  }

  if (action === "resolve") {
    const target = query.get("target");
    if (!target) {
      return json(res, 400, { error: "Missing target for resolve action." });
    }
    const result = await resolveTarget(target);
    return json(res, 200, result);
  }

  if (action === "check-web") {
    const targetUrl = query.get("url");
    if (!targetUrl) {
      return json(res, 400, { error: "Missing url for check-web action." });
    }
    const result = await checkWebsite(targetUrl);
    return json(res, 200, result);
  }

  if (action === "check-doh") {
    const domain = query.get("domain");
    if (!domain) {
      return json(res, 400, { error: "Missing domain for check-doh action." });
    }
    const result = await checkDoH(domain);
    return json(res, 200, result);
  }

  if (action === "check-dot") {
    const domain = query.get("domain");
    if (!domain) {
      return json(res, 400, { error: "Missing domain for check-dot action." });
    }
    const result = await checkDoT(domain);
    return json(res, 200, result);
  }

  if (action === "all") {
    const target = query.get("target");
    const url = query.get("url");
    const domain = query.get("domain");

    if (!target || !url || !domain) {
      return json(res, 400, {
        error: "action=all requires target, url, and domain."
      });
    }

    const [resolveResult, websiteResult, dohResult, dotResult] = await Promise.all([
      resolveTarget(target),
      checkWebsite(url),
      checkDoH(domain),
      checkDoT(domain)
    ]);

    return json(res, 200, {
      resolve: resolveResult,
      web: websiteResult,
      doh: dohResult,
      dot: dotResult
    });
  }

  return json(res, 400, {
    error: `Unknown action: ${action}`,
    supportedActions: ["resolve", "check-web", "check-doh", "check-dot", "all"]
  });
};
