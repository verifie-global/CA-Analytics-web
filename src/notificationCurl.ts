import { defaultSpec, type NotificationDraft, type NotificationSpec } from "./customNotificationApi";

export type CurlIssue = "unsupported" | "endpoint" | "headers" | "body" | "credentials";
type Plan = Pick<NotificationSpec, "method" | "url" | "auth" | "headerName" | "body" | "channel"> & {
  headerNames: string[]; review: boolean;
};
export type CurlResult = { plan: Plan } | { error: CurlIssue };

function reject(reason: CurlIssue): never { throw new Error(reason); }

// A small argument grammar, never a shell. Support quoted arguments and escaped
// line continuations. Fail closed on expansion, multiple commands and file input.
function words(input: string) {
  if (input.length > 32768 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|`|\$\(/.test(input)) reject("unsupported");
  const source = input.trim().replace(/\r\n?/g, "\n");
  const result: string[] = [];
  let word = "", quote = "", active = false;
  for (let i = 0; i < source.length; ++i) {
    const c = source[i];
    if (c === "\\" && quote !== "'") {
      const next = source[++i];
      if (next === "\n") continue;
      if (!next) reject("unsupported");
      if (quote && next !== '"' && next !== "\\") word += "\\";
      word += next;
    } else if (c === quote) {
      quote = "";
    } else if (quote) {
      if (quote === '"' && c === "$") reject("unsupported");
      word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
    } else if (/[;|&$<>()\n]/.test(c)) {
      reject("unsupported");
    } else if (/\s/.test(c)) {
      if (active) result.push(word);
      active = false;
      word = "";
      continue;
    } else {
      word += c;
    }
    active = true;
  }
  if (quote) reject("unsupported");
  if (active) result.push(word);
  if (!/^curl(?:\.exe)?$/i.test(result.shift() ?? "") || result.length > 96) reject("unsupported");
  return result;
}

function endpoint(input: string) {
  // Keep the original URL for exact matching against approved server endpoints.
  if (input.length > 1024 || !/^https:\/\/[a-z0-9.-]+(?::443)?(?:\/[a-z0-9._/-]*)?$/i.test(input))
    reject("endpoint");
  let url: URL;
  try { url = new URL(input); } catch { return reject("endpoint"); }
  const host = url.hostname;
  if (host.length > 253 || !host.includes(".") ||
      /(?:^|\.)(?:localhost|local|internal|invalid|test|example|arpa|onion|\d+)$/i.test(host) ||
      host.split(".").some(label => !label || label.length > 63 || /^-|-$/.test(label)) ||
      /\/\.{1,2}(?:\/|$)/.test(input) ||
      url.pathname.split("/").some(part => /(?:secret|password|token|api[-_]?key|credential)/i.test(part) ||
        /[a-z0-9_-]{24,}/i.test(part) || /\d{8}/.test(part))) reject("endpoint");
  return input;
}

const reserved = /^(?:content-.*|sec-.*|proxy(?:-.*)?|x-forwarded-.*|host|cookie|set-cookie|connection|transfer-encoding|upgrade|expect|te|trailer|keep-alive|http2-settings|forwarded|via|origin|referer|user-agent|accept-encoding|range|x-real-ip|x-(?:http-)?method(?:-override)?|x-original-url|x-rewrite-url)$/i;

function readHeaders(lines: string[], authHint: "basic" | "bearer" | undefined) {
  let auth: NotificationSpec["auth"] = authHint ?? "none", headerName = "";
  const headerNames: string[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const header = /^([a-z][a-z0-9-]{0,63}):[ \t]*([^\r\n]*)$/i.exec(line);
    if (!header) reject("headers");
    const [, name, raw] = header;
    const key = name.toLowerCase();
    if (seen.has(key)) reject("headers");
    seen.add(key);
    if (key === "content-type" || key === "accept") {
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(raw.trim())) reject("headers");
    } else if (key === "authorization") {
      if (auth !== "none") reject("headers");
      if (/^bearer(?:\s|$)/i.test(raw)) auth = "bearer";
      else if (/^basic(?:\s|$)/i.test(raw)) auth = "basic";
      else reject("headers");
    } else if (reserved.test(key) || /^(?:x-)?idempotency-key$/.test(key)) {
      // The retry editor generates per-delivery keys. Never import a static value.
      reject("headers");
    } else if (auth === "none" && /(?:api[-_]?key|-(?:key|token))$/i.test(key)) {
      auth = "apiKey";
      headerName = name;
    } else {
      headerNames.push(name);
    }
  }
  if (headerNames.length > 10) reject("headers");
  return { auth, headerName, headerNames };
}

const aliases: Record<string, string> = {
  text: "message", content: "message", body: "message", message: "message", messagetext: "message",
  title: "title", subject: "title", sender: "senderId", senderid: "senderId", from: "senderId",
  language: "language", locale: "language", lang: "language", surveyurl: "surveyUrl",
  requestid: "deliveryId", deliveryid: "deliveryId", kind: "kind",
};

function template(source: string, channel: Plan["channel"]) {
  if (source.length > 16384) reject("body");
  let parsed: unknown;
  try { parsed = JSON.parse(source); } catch { return reject("body"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) reject("body");
  const address = channel === "sms" ? "phone" : "customerId";
  const tokens = new Set([address, ...Object.values(aliases)]);
  let review = false;
  let recipients = 0;
  // Never copy sample strings or numbers into the editable JSON. Even a valid
  // example can contain a real customer's address, message or verification code.
  function visit(value: unknown, name: string, depth: number): unknown {
    if (depth > 16) reject("body");
    if (Array.isArray(value)) return value.map(item => visit(item, name, depth + 1));
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => {
        if (!/^[a-z_][a-z0-9_.-]{0,79}$/i.test(key)) reject("body");
        const k = key.toLowerCase().replace(/[_.-]/g, "");
        if (/(secret|passw|passwd|token|auth|credential|privatekey|apikey|cookie|signature|authorization|^key$|^pwd$)/.test(k))
          reject("credentials");
        return [key, visit(item, k, depth + 1)];
      }));
    }
    if (typeof value === "boolean" || value == null) return value;
    const variable = typeof value === "string" ? /^\{\{([A-Za-z]+)\}\}$/.exec(value)?.[1] : undefined;
    const recipient = /^(to|recipient|recipients)$/.test(name) ||
      (channel === "sms" ? /^(phone|phonenumber|mobile|mobilenumber|msisdn)$/.test(name)
        : /^(customerid|userid|externalid)$/.test(name));
    const field = variable && tokens.has(variable) ? variable
      : recipient ? address : Object.hasOwn(aliases, name) ? aliases[name] : undefined;
    // Replacing a batch's recipients with the same variable could send duplicates.
    if (field === address && ++recipients > 1) reject("body");
    if (!field) review = true;
    return "{{" + (field ?? "replace") + "}}";
  }
  const result = visit(parsed, "", 1);
  const body = JSON.stringify(result, null, 2);
  if (body.length > 16384) reject("body");
  return { body, review };
}

export function parseNotificationCurl(input: string, channel: Plan["channel"]): CurlResult {
  try {
    const args = words(input);
    let url: string | undefined, method: string | undefined, body: string | undefined;
    let auth: "basic" | "bearer" | undefined;
    const headers: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (["-s", "-sS", "-S", "--silent", "--show-error", "--fail", "-f"].includes(arg)) continue;
      const attached = /^(--[a-z-]+)=(.*)$/s.exec(arg) ?? /^(-[HXdu])(.+)$/s.exec(arg);
      const flag = attached?.[1] ?? arg;
      const take = () => {
        const val = attached?.[2] ?? args[++i];
        if (!val || val.startsWith("@") || val.startsWith("-")) reject("unsupported");
        return val;
      };
      if (flag === "-X" || flag === "--request") {
        if (method) reject("unsupported");
        method = take().toUpperCase();
      } else if (flag === "-H" || flag === "--header") {
        headers.push(take());
      } else if (flag === "-u" || flag === "--user" || flag === "--oauth2-bearer") {
        if (auth) reject("headers");
        take(); // Drop user, password or access token, including any redacted examples.
        auth = flag === "--oauth2-bearer" ? "bearer" : "basic";
      } else if (["-d", "--data", "--data-raw", "--data-binary", "--json"].includes(flag)) {
        if (body) reject("unsupported");
        body = take();
      } else if (flag === "--url" || !arg.startsWith("-")) {
        if (url) reject("unsupported");
        url = endpoint(flag === "--url" ? take() : arg);
      } else reject("unsupported");
    }
    if (!url || (method && method !== "POST" && method !== "PUT")) reject("unsupported");
    if (!body) reject("body");
    return { plan: { channel, url, method: method === "PUT" ? "PUT" : "POST",
      ...readHeaders(headers, auth), ...template(body, channel) } };
  } catch (e) {
    // No exceptions or parser diagnostics containing the command reach the UI.
    const reason = e instanceof Error ? e.message : "";
    switch (reason) {
      case "unsupported": case "endpoint": case "headers": case "body": case "credentials":
        return { error: reason };
      default: return { error: "unsupported" };
    }
  }
}

export function applyNotificationCurl(plan: Plan, draft: NotificationDraft): NotificationDraft {
  const { name, senderId, timeoutSeconds, acceptedStatuses, successPath, successValue,
    errorPath, messageIdPath } = draft.spec;
  return {
    enabled: false, makeDefault: false, secret: "",
    headers: plan.headerNames.map(key => ({ key, value: "" })),
    spec: { ...defaultSpec(plan.channel), name, senderId, timeoutSeconds,
      acceptedStatuses, successPath, successValue, errorPath, messageIdPath, environment: "sandbox",
      url: plan.url, auth: plan.auth, method: plan.method, headerName: plan.headerName, body: plan.body },
  };
}
