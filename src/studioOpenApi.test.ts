import { afterEach, describe, expect, it, vi } from "vitest";
import { openApiLimit, parseOpenApi } from "./studioOpenApi";
import { sampleSpec } from "./studioToolsApi";

afterEach(() => vi.unstubAllGlobals());

function source(op: object = {}, extra: object = {}) {
  return JSON.stringify({ openapi: "3.1.0", paths: { "/test": { post: { responses: { 204: {} }, ...op } } }, ...extra });
}

describe("Studio OpenAPI import", () => {
  it("imports the built-in sandbox into independent testable drafts", () => {
    const [reservation, availability] = parseOpenApi(sampleSpec);
    expect(reservation.warnings).toEqual([]);
    expect(reservation.draft).toMatchObject({
      alias: "reservation.request", method: "POST", operation: "create", baseUrl: "http://127.0.0.1:51877",
      mockStatus: 201, outputs: [{ name: "id", value: "/id" }, { name: "status", value: "/status" }],
    });
    expect(reservation.example).toEqual({ guests: "3", date: "2027-01-15", time: "19:00" });
    expect(JSON.parse(reservation.draft.body)).toEqual({ guests: "{{guests:integer}}", date: "{{date}}", time: "{{time}}" });
    expect(JSON.parse(reservation.draft.mockBody)).toEqual({ id: "demo-01", status: "simulated" });
    expect(availability.draft).toMatchObject({
      alias: "availability.check", operation: "read", method: "GET", query: [{ name: "date", value: "{{date}}" }],
      outputs: [{ name: "available", value: "/available" }],
    });
    expect(availability.example).toEqual({ date: "2027-01-15" });
  });

  it("parses Swagger 2 YAML with shared path parameters, overrides, request and response references", () => {
    const [operation] = parseOpenApi(String.raw`swagger: "2.0"
host: sandbox.example.test
basePath: /v2
schemes: [https]
securityDefinitions:
  key: { type: apiKey, in: header, name: X-API-Key }
security: [{ key: [] }]
definitions:
  Ticket:
    type: object
    properties:
      urgent: {type: boolean, example: false}
      cost: {type: number, example: 5.25}
paths:
  /tickets/{id}:
    parameters:
      - {name: id, in: path, required: true, type: integer, default: 42}
      - {name: count, in: query, type: integer, default: 10}
    patch:
      operationId: edit-ticket
      parameters:
        - {name: count, in: query, type: integer, default: 4}
        - {name: X-Locale, in: header, type: string, default: hy}
        - name: data
          in: body
          schema:
            $ref: "#/definitions/Ticket"
      responses:
        200:
          schema:
            type: object
            properties:
              data:
                type: array
                items: { $ref: "#/definitions/Ticket" }
`);
    expect(operation.warnings).toEqual([]);
    expect(operation.draft).toMatchObject({
      method: "PATCH", alias: "edit_ticket", path: "/tickets/{{id}}", baseUrl: "https://sandbox.example.test/v2",
      auth: "apiKey", headerName: "X-API-Key", headers: [{ name: "X-Locale", value: "{{X_Locale}}" }],
      query: [{ name: "count", value: "{{count}}" }],
      outputs: [{ name: "urgent_2", value: "/data/0/urgent" }, { name: "cost_2", value: "/data/0/cost" }],
    });
    expect(operation.example).toEqual({ id: "42", count: "4", X_Locale: "hy", urgent: "false", cost: "5.25" });
    expect(JSON.parse(operation.draft.body)).toEqual({ urgent: "{{urgent:boolean}}", cost: "{{cost:number}}" });
  });

  it("resolves relative servers only against a supplied import URL and supports media examples", () => {
    const doc = source({ responses: { 202: { content: { "application/result+json": {
      examples: { demo: { value: { "a/b": { "x~y": 42 } } } },
    } } } } }, { servers: [{ url: "/api/{version}", variables: { version: { default: "v3" } } }] });
    expect(parseOpenApi(doc)[0].warnings).toContain("base_url");
    const { draft } = parseOpenApi(doc, "https://example.test/spec/openapi.yaml")[0];
    expect(draft.baseUrl).toBe("https://example.test/api/v3");
    expect(draft.outputs[0]).toEqual({ name: "x_y", value: "/a~1b/x~0y" });
    expect(draft.mockStatus).toBe(202);
  });

  it.each(["basic", "bearer", "oauth2"] as const)("recognizes %s auth without credentials", auth => {
    const scheme = auth === "oauth2" ? { type: "oauth2" } : { type: "http", scheme: auth };
    const { draft } = parseOpenApi(source({ security: [{ identity: [] }] }, { components: { securitySchemes: { identity: scheme } } }))[0];
    expect(draft.auth).toBe(auth);
    expect(draft.username).toBe("");
  });

  it("drops credential-bearing fields and disallowed headers, never contacts remote references", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const imported = parseOpenApi(source({
      parameters: [
        { name: "Authorization", in: "header", example: "Bearer sentinel" },
        { name: "X-Forwarded-For", in: "header", example: "sentinel" },
        { name: "api_key", in: "query", example: "sentinel" },
        { $ref: "https://example.test/parameters" },
      ],
      summary: "Bearer sentinel",
      requestBody: { content: { "application/json": { example: { password: "sentinel", name: "guest" } } } },
      responses: { 200: { content: { "application/json": { example: { accessToken: "sentinel", status: "ok" } } } } },
    }, { servers: [{ url: "https://user:sentinel@example.test" }] }))[0];
    expect(JSON.stringify(imported)).not.toContain("sentinel");
    expect(imported.warnings).toEqual(expect.arrayContaining(["reference", "base_url", "auth", "parameters", "body", "response"]));
    expect(imported.draft.headers).toEqual([]);
    expect(imported.draft.query).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("limits recursive local references", () => {
    const ref = { $ref: "#/components/schemas/Item" };
    const parsed = parseOpenApi(source({ requestBody: { content: { "application/json": { schema: ref } } } },
      { components: { schemas: { Item: ref } } }))[0];
    expect(parsed.warnings).toContain("reference");
    expect(parsed.draft.body).toBe("");
  });

  it("omits unsupported headers and credential fields and clears no-content fixtures", () => {
    const op = parseOpenApi(source({
      parameters: [
        { in: "header", name: "X_Account" }, { in: "header", name: "X-Proxy-Host" },
        { in: "query", name: "pwd" }, { in: "query", name: "passcode" },
      ],
      responses: { 205: {} },
    }))[0];
    expect(op.draft.mockBody).toBe("");
    expect(op.draft.query).toEqual([]);
    expect(op.draft.headers).toEqual([]);
    expect(op.warnings).toEqual(expect.arrayContaining(["auth", "parameters"]));
  });

  it.each([
    "not an api", "openapi: 3.0.3\npaths: {}", "openapi: 4.1.0\npaths: {/x: {get: {summary: x}}}",
    "openapi: 3.0.3\npaths: {/x: {get: {summary: x}}}\npaths: {/y: {get: {summary: y}}}",
    "openapi: 3.0.3\na: &x foo\nb: *x\npaths: {/x: {get: {summary: x}}}",
    "openapi: 3.0.3\n__proto__: { polluted: true }\npaths: {/x: {get: {summary: x}}}",
    "openapi: 3.0.3\na: !custom value\npaths: {/x: {get: {summary: x}}}",
  ])("rejects malformed or unsafe documents without exposing their contents", spec => {
    expect(() => parseOpenApi(spec)).toThrow("invalid_spec");
  });

  it("limits file bytes and imported operation count", () => {
    expect(() => parseOpenApi("ա".repeat(openApiLimit / 2 + 1))).toThrow("spec_too_large");
    const paths = Object.fromEntries(Array.from({length: 201}, (_, i) => ["/" + i, { get: { summary: "Test" } }]));
    expect(() => parseOpenApi(source({}, { paths }))).toThrow("spec_too_large");
  });
});
