import { isAlias, isMap, isNode, parseDocument, visit } from "yaml";
import { emptyTool, type ToolDraft } from "./studioToolsApi";

export const openApiLimit = 1024 * 1024;
type Obj = Record<string, unknown>;
type Warning = "base_url" | "auth" | "body" | "parameters" | "response" | "reference";
export type ImportedOperation = { draft: ToolDraft; example: Record<string, string>; warnings: Warning[] };
const methods = { get: "read", post: "create", put: "update", patch: "update", delete: "delete" } as const;
const object = (v: unknown): Obj => v && typeof v === "object" && !Array.isArray(v) ? v as Obj : {};
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const str = (v: unknown) => typeof v === "string" ? v : "";
const invalid = (): never => { throw new Error("invalid_spec"); };
const tooLarge = (): never => { throw new Error("spec_too_large"); };
const unsafeKey = (name: string) => /^(?:__proto__|constructor|prototype|<<|toString|valueOf|hasOwnProperty|isPrototypeOf|propertyIsEnumerable|toLocaleString)$/i.test(name);
const secretKey = (name: string) => /authorization|cookie|token|password|passwd|passphrase|credential|secret|apikey|accesskey|privatekey|signature|sessionid|^(?:auth|key|pin|pass|pwd|passcode|xauth)$/i.test(name.replace(/[^a-z0-9]/gi, ""));
const suspect = (value: string) => /[\0-\x1f\x7f-\x9f]|\{\{|(?:bearer|basic)\s+\S+|(?:password|secret|api.?key|token|authorization)\s*[:=]|sk-[\w-]+|[\w-]{32,}|:\/\/\S+@|-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(value);
const paramKey = /^[a-z][a-z0-9_.-]{0,63}$/i;
const variableKey = /^[a-z][a-z0-9_]{0,47}$/i;
function allowedHeader(name: string, auth = false) {
  if (!paramKey.test(name) || name.includes("_") ||
      /^(?:(?:host|authority|authorization|cookie|set-cookie|te|trailer|transfer-encoding|connection|upgrade|expect|forwarded|via|keep-alive|idempotency-key|origin|referer|user-agent|range|max-forwards|upgrade-insecure-requests)$|content-|proxy-|sec-|x-(?:forward|original|rewrite|real-|method|http-|envoy-|proxy-))/i.test(name)) return false;
  return auth || /^(?:X-|(?:Accept|Accept-Language|Prefer|Traceparent|If-Match|If-None-Match)$)/i.test(name);
}

function readSpec(source: string) {
  if (source.length > openApiLimit || new TextEncoder().encode(source).length > openApiLimit) tooLarge();
  try {
    // Parse both JSON and YAML before conversion so duplicate keys cannot silently replace one another.
    const doc = parseDocument(source, {
      schema: "core", stringKeys: true, uniqueKeys: false, merge: false, resolveKnownTags: false, prettyErrors: false,
    });
    if (doc.errors.length || doc.warnings.length) invalid();
    let nodes = 0;
    visit(doc, (_, node, path) => {
      if (++nodes > 60000 || path.length > 72) tooLarge();
      if (isAlias(node) || (isNode(node) && (node.tag || node.anchor))) invalid();
      if (isMap(node)) {
        const keys = new Set<string>();
        for (const { key } of node.items) {
          const name = str(object(key).value);
          if (!name || unsafeKey(name) || keys.has(name)) invalid();
          keys.add(name);
        }
      }
    });
    const root = object(doc.toJS({ maxAliasCount: 0 }));
    if (String(root.swagger) !== "2.0" && root.swagger !== 2 && !/^3\.\d+\.\d+(?:[-+].*)?$/.test(str(root.openapi))) invalid();
    return root;
  } catch (error) {
    if (error instanceof Error && error.message === "spec_too_large") tooLarge();
    return invalid();
  }
}

function identifier(value: string, fallback: string, taken: Set<string>) {
  const clean = value.replace(/[^a-z0-9_]/gi, "_").replace(/^[^a-z]+/i, "").slice(0, 48);
  const id = clean && !unsafeKey(clean) && !secretKey(clean) ? clean : fallback;
  let result = id;
  for (let i = 2; taken.has(result.toLowerCase()); i++) result = id.slice(0, 42) + "_" + i;
  taken.add(result.toLowerCase());
  return result;
}

function serverUrl(raw: string, sourceUrl?: string): string {
  if (!raw || /[{}?#\\\s]/.test(raw) || /(?:^|\/)\.\.?(?:\/|$)/.test(raw) || raw.startsWith("//")) return "";
  try {
    const url = new URL(raw, sourceUrl);
    if (url.username || url.password || url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) return "";
    if (!/^\/[a-zA-Z0-9._~/-]*$/.test(url.pathname) || url.pathname.includes("//") || suspect(url.pathname)) return "";
    return url.href.length <= 512 ? url.href.replace(/\/$/, "") : "";
  } catch { return ""; }
}

function sample(schema: Obj, value: unknown): string | number | boolean {
  const candidate = value ?? schema.example ?? schema.default ?? list(schema.enum)[0];
  switch (schema.type) {
    case "integer": return typeof candidate === "number" && Number.isSafeInteger(candidate) ? candidate : 1;
    case "number": return typeof candidate === "number" && Number.isFinite(candidate) ? candidate : 1;
    case "boolean": return typeof candidate === "boolean" ? candidate : true;
  }
  if (typeof candidate === "string" && candidate.length <= 256 && !suspect(candidate)) return candidate;
  if (typeof candidate === "boolean" || typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
  if (schema.format === "date") return "2030-01-01";
  if (schema.format === "date-time") return "2030-01-01T12:00:00Z";
  return "example";
}

// Import inert drafts. A reference is a JSON Pointer into this document, never a network request.
export function parseOpenApi(source: string, sourceUrl?: string): ImportedOperation[] {
  const root = readSpec(source);
  const swagger = root.swagger != null;
  const schemes = object(swagger ? root.securityDefinitions : object(root.components).securitySchemes);
  const aliases = new Set<string>();
  const result: ImportedOperation[] = [];
  let budget = 50000;
  const spend = () => { if (--budget < 0) tooLarge(); };

  for (const [rawPath, rawItem] of Object.entries(object(root.paths))) {
    if (!rawPath.startsWith("/") || rawPath.includes("//") || rawPath.length > 1024 || suspect(rawPath) ||
        /(?:^|\/)\.\.?(?:\/|$)/.test(rawPath) || !/^[/a-zA-Z0-9_.~{}-]+$/.test(rawPath)) continue;

    const warnings = new Set<Warning>();
    const resolve = (value: unknown): Obj => {
      let obj = object(value);
      for (let depth = 0; Object.hasOwn(obj, "$ref"); depth++) {
        spend();
        const ref = str(obj.$ref);
        let target: unknown = root;
        if (depth < 12 && ref.startsWith("#/") && ref.length < 512) {
          for (const key of ref.slice(2).split("/")) {
            const part = key.replace(/~1/g, "/").replace(/~0/g, "~");
            const record = object(target);
            if (unsafeKey(part) || !Object.hasOwn(record, part)) { target = null; break; }
            target = record[part];
          }
        } else target = null;
        if (!target) { warnings.add("reference"); return {}; }
        obj = object(target);
      }
      return obj;
    };
    const item = resolve(rawItem);
    for (const verb of Object.keys(methods) as (keyof typeof methods)[]) {
      if (!Object.hasOwn(item, verb)) continue;
      warnings.clear();
      const op = resolve(item[verb]);
      if (!Object.keys(op).length) continue;
      if (result.length >= 200) tooLarge();
      const draft = emptyTool();
      draft.method = verb.toUpperCase() as ToolDraft["method"];
      draft.operation = methods[verb];
      const alias = str(op.operationId);
      if (alias.length <= 160 && alias.split(".").length <= 6 &&
          alias.split(".").every(part => variableKey.test(part) && !unsafeKey(part)) && !aliases.has(alias.toLowerCase())) {
        draft.alias = alias;
        aliases.add(alias.toLowerCase());
      } else draft.alias = identifier(alias || verb + rawPath, verb, aliases);
      const note = (str(op.summary) || str(op.description)).replace(/\s+/g, " ").trim();
      draft.description = suspect(note) ? "" : note.slice(0, 1000);

      if (swagger) {
        const protocols = list(op.schemes ?? root.schemes);
        const protocol = protocols.includes("https") ? "https" : str(protocols[0]) || "https";
        const host = str(root.host);
        draft.baseUrl = serverUrl((host ? protocol + "://" + host : "") + (str(root.basePath) || "/"), sourceUrl);
      } else {
        const server = object(list(op.servers ?? item.servers ?? root.servers)[0]);
        const url = str(server.url).replace(/\{([^{}]+)\}/g, (_, name: string) =>
          secretKey(name) ? "{}" : str(object(object(server.variables)[name]).default) || "{}");
        draft.baseUrl = serverUrl(url || "/", sourceUrl);
      }
      if (!draft.baseUrl) warnings.add("base_url");

      const security = list(op.security ?? root.security);
      if (security.length) {
        const keys = Object.keys(object(security[0]));
        const scheme = resolve(schemes[keys[0]]);
        const kind = str(scheme.scheme ?? scheme.type).toLowerCase();
        if (keys.length !== 1 || security.length !== 1) warnings.add("auth");
        if (kind === "bearer" || kind === "basic" || kind === "oauth2") draft.auth = kind;
        else if (kind === "apikey" && scheme.in === "header" && allowedHeader(str(scheme.name), true)) {
          draft.auth = "apiKey";
          draft.headerName = str(scheme.name);
        } else warnings.add("auth");
      }

      const names = new Set<string>();
      const example: Record<string, string> = {};
      function token(name: string, schema: Obj, value: unknown, typed = false) {
        if (names.size >= 128) tooLarge();
        const id = identifier(name, "value", names);
        example[id] = String(sample(schema, value));
        const suffix = typed && ["integer", "boolean", "number"].includes(str(schema.type)) ? ":" + schema.type : "";
        return "{{" + id + suffix + "}}";
      }

      const parameters = new Map<string, Obj>();
      for (const p of [...list(item.parameters), ...list(op.parameters)]) {
        spend();
        const param = resolve(p);
        const name = str(param.name);
        if (secretKey(name) || (name && name.toLowerCase() === draft.headerName.toLowerCase())) {
          warnings.add("auth");
          continue;
        }
        parameters.set(str(param.in) + ":" + (param.in === "path" ? name : name.toLowerCase()), param);
      }

      const pathTokens = new Map<string, string>();
      let invalidPath = false;
      draft.path = rawPath.replace(/\{([^{}]+)\}/g, (_, name: string) => {
        if (!paramKey.test(name) || secretKey(name)) { invalidPath = true; return ""; }
        const p = parameters.get("path:" + name) ?? {};
        if (!pathTokens.has(name)) pathTokens.set(name, token(name, resolve(p.schema ?? p), p.example));
        return pathTokens.get(name)!;
      });
      if (invalidPath || /[{}]/.test(rawPath.replace(/\{[^{}]+\}/g, "")) || draft.path.length > 1024) continue;

      let request = resolve(op.requestBody);
      for (const param of parameters.values()) {
        const name = str(param.name);
        if (param.in === "path") continue;
        if (swagger && param.in === "body") { request = param; continue; }
        const pairs = param.in === "query" ? draft.query : param.in === "header" && allowedHeader(name) ? draft.headers : null;
        const schema = resolve(param.schema ?? param);
        if (!pairs || !paramKey.test(name) || pairs.length >= 32 || schema.type === "array" ||
            schema.type === "object" || schema.format === "password") {
          warnings.add("parameters");
          continue;
        }
        pairs.push({ name, value: token(name, schema, param.example) });
      }

      // Only scalar leaves are mapped. Each request variable has a separate editable example.
      function build(input: boolean, spec: unknown, exampleValue: unknown, name: string, pointer: string, depth: number): unknown {
        spend();
        const warning = input ? "body" : "response";
        if (depth > 10) { warnings.add(warning); return; }
        let schema = resolve(spec);
        const alternative = list(schema.oneOf ?? schema.anyOf)[0];
        if (alternative) { warnings.add(warning); schema = resolve(alternative); }
        if (input ? schema.readOnly : schema.writeOnly) return;
        if (schema.format === "password" || schema.format === "binary") { warnings.add(warning); return; }
        const value = exampleValue ?? schema.example ?? list(schema.examples)[0];
        const parts = list(schema.allOf);
        if (parts.length) {
          const joined: Obj = {};
          for (const part of parts) {
            const fields = object(build(input, part, value, name, pointer, depth + 1));
            Object.assign(joined, fields);
          }
          return joined;
        }
        if (schema.type === "array" || Array.isArray(value)) {
          const entry = build(input, schema.items, list(value)[0], name, pointer + "/0", depth + 1);
          return entry === undefined ? [] : [entry];
        }
        const properties = object(schema.properties);
        const declared = Object.keys(properties);
        const entries = declared.length ? declared : Object.keys(object(value));
        if (schema.type === "object" || schema.properties || entries.length) {
          const mapped: Obj = {};
          for (const key of entries) {
            spend();
            const childPointer = pointer + "/" + key.replaceAll("~", "~0").replaceAll("/", "~1");
            if (key.length > 128 || childPointer.length > 512 || secretKey(key) || suspect(key)) {
              warnings.add(warning);
              continue;
            }
            const child = build(input, properties[key], object(value)[key], key, childPointer, depth + 1);
            if (child !== undefined) mapped[key] = child;
          }
          return mapped;
        }
        if (value === undefined && !schema.type && !schema.enum) { warnings.add(warning); return; }
        if (input) return token(name, schema, value, true);
        if (pointer && draft.outputs.length < 32) draft.outputs.push({ name: identifier(name, "result", names), value: pointer });
        else warnings.add(warning);
        return sample(schema, value);
      }

      function jsonBody(container: Obj, input: boolean) {
        const content = object(container.content);
        const media = Object.keys(content).find(name => /^application\/(?:[^;]+\+)?json(?:;.*)?$/i.test(name));
        const entry = swagger ? container : object(media && content[media]);
        const firstExample = resolve(Object.values(object(entry.examples))[0]);
        const value = entry.example ?? (swagger ? object(entry.examples)["application/json"] : firstExample.value);
        const body = build(input, entry.schema, value, "value", "", 0);
        if (body === undefined) return;
        const json = JSON.stringify(body, null, 2);
        if (json.length > 32768) tooLarge();
        return json;
      }
      if (Object.keys(request).length > 0) {
        if (verb === "get" || verb === "delete") warnings.add("body");
        else draft.body = jsonBody(request, true) ?? "";
      }
      const responses = object(op.responses);
      const status = Object.keys(responses).find(code => /^2\d\d$/.test(code));
      if (status) draft.mockStatus = Number(status);
      const response = resolve(responses[status ?? "2XX"] ?? responses.default);
      draft.mockBody = [204, 205].includes(draft.mockStatus) ? "" : jsonBody(response, false) ?? "{}";
      result.push({ draft, example, warnings: [...warnings] });
    }
  }
  return result.length ? result : invalid();
}
