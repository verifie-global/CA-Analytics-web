import type { AppSettings } from "./types";
import { callStudio, type StudioAgent } from "./agentStudioApi";

export type ToolPair = { name: string; value: string };
export type ToolDraft = {
  alias: string; description: string; method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  operation: "read" | "create" | "update" | "delete" | "sensitive";
  baseUrl: string; path: string;
  headers: ToolPair[]; query: ToolPair[]; body: string;
  auth: "none" | "bearer" | "apiKey" | "basic" | "oauth2" | "custom";
  headerName: string; username: string;
  outputs: ToolPair[]; mockStatus: number; mockBody: string;
  timeoutSeconds: number; retries: number; errorMessage: string;
};
export type StudioTool = { id: string; revision: number; draft: ToolDraft; hasSecret: boolean; updatedAt: string };
export type ToolResult = {
  outcome: string; status: number | null; attempts: number; elapsedMs: number;
  requestUrl: string; requestBody: string; responseBody: string; variables: Record<string,string>;
  error: string | null;
};
export type ToolRun = { revision: number; mode: "mock" | "sandbox"; variables: Record<string,string>; confirmed: boolean; requestId: string };
export function emptyTool(): ToolDraft {
  return { alias: "", description: "", method: "GET", operation: "read", baseUrl: "", path: "/",
    headers: [], query: [], body: "", auth: "none", headerName: "", username: "", outputs: [],
    mockStatus: 200, mockBody: "{}", timeoutSeconds: 10, retries: 0, errorMessage: "" };
}

export function studioToolsApi(settings: AppSettings, agent: StudioAgent) {
  const root = "agents/" + encodeURIComponent(agent.id) + "/tools";
  function write<T>(suffix:string, data:unknown, signal?:AbortSignal, revision?:number) {
    return callStudio<T>(settings, agent.companyId, root + suffix, {
      method: revision === undefined ? "POST" : "PUT", signal,
      headers: { "Content-Type": "application/json", ...(revision !== undefined ? { "If-Match": '"' + revision + '"' } : {}) },
      body: JSON.stringify(data),
    });
  }
  return {
    list: (signal?:AbortSignal) => callStudio<StudioTool[]>(settings, agent.companyId, root, {signal}),
    save: (draft: ToolDraft, secret:string, existing:StudioTool|null, signal?:AbortSignal) =>
      write<StudioTool>(existing ? "/" + encodeURIComponent(existing.id) : "", {draft,secret}, signal, existing?.revision),
    run: (tool:StudioTool, input:ToolRun, signal?:AbortSignal) =>
      write<ToolResult>("/" + encodeURIComponent(tool.id) + "/test", input, signal),
    importUrl: async (url:string, signal?:AbortSignal) =>
      (await write<{source:string}>("/import-url", {url}, signal)).source,
  };
}

export const sampleSpec = JSON.stringify({
  "openapi": "3.0.3",
  "info": {
    "title": "Agent Studio · Sandbox",
    "version": "1.0.0"
  },
  "servers": [
    {
      "url": "http://127.0.0.1:51877"
    }
  ],
  "paths": {
    "/reservations": {
      "post": {
        "operationId": "reservation.request",
        "summary": "Test a reservation request",
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "type": "object",
                "required": [
                  "guests",
                  "date",
                  "time"
                ],
                "properties": {
                  "guests": {
                    "type": "integer",
                    "example": 3
                  },
                  "date": {
                    "type": "string",
                    "format": "date",
                    "example": "2027-01-15"
                  },
                  "time": {
                    "type": "string",
                    "example": "19:00"
                  }
                }
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Sandbox result",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "id": {
                      "type": "string",
                      "example": "demo-01"
                    },
                    "status": {
                      "type": "string",
                      "example": "simulated"
                    }
                  }
                },
                "example": {
                  "id": "demo-01",
                  "status": "simulated"
                }
              }
            }
          }
        }
      }
    },
    "/slots": {
      "get": {
        "operationId": "availability.check",
        "summary": "Search for available times",
        "parameters": [
          {
            "name": "date",
            "in": "query",
            "required": true,
            "schema": {
              "type": "string",
              "format": "date",
              "example": "2027-01-15"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "Opening hours",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "available": {
                      "type": "boolean",
                      "example": true
                    }
                  }
                },
                "example": {
                  "available": true
                }
              }
            }
          }
        }
      }
    }
  }
}, null, 2);
