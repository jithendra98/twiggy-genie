import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Request, Response } from "express";
import { invoke, tools, type Tool } from "./commerce.ts";
import { Fault, authenticate } from "./store.ts";
export const bearer = (req: Request) =>
  req.header("authorization")?.match(/^Bearer (\S+)$/i)?.[1] || "";
export async function remote(req: Request, res: Response) {
  const uid = await authenticate(bearer(req));
  if (req.method !== "POST") {
    res.set("Allow", "POST").sendStatus(405);
    return;
  }
  const svc = serverFor(uid);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.on("close", () => {
    void svc.close();
  });
  await svc.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
function serverFor(uid: string) {
  const svc = new McpServer({ name: "twiggy", version: "1.0.0" });
  for (const [k, tool] of Object.entries(tools)) {
    svc.registerTool(
      k,
      {
        description: tool.description,
        inputSchema: tool.input.strict() as any,
        outputSchema: tool.output as any,
      },
      async (args: unknown) => {
        try {
          const out = await invoke(uid, k as Tool, args);
          return {
            content: [{ type: "text" as const, text: JSON.stringify(out) }],
            structuredContent: out,
          };
        } catch (e) {
          const msg =
            e instanceof Fault
              ? e.code + " " + e.message
              : "Invalid input or unavailable service";
          return {
            isError: true,
            content: [{ type: "text" as const, text: msg }],
          };
        }
      },
    );
  }
  return svc;
}
export async function connect(base: string, token: string) {
  const client = new Client({ name: "genie", version: "1.0.0" });
  if (process.env.VERCEL || process.env.MCP_LOCAL_PAIR) {
    const svc = serverFor(await authenticate(token));
    const [local, remote] = InMemoryTransport.createLinkedPair();
    await svc.connect(remote);
    await client.connect(local);
    return client;
  }
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", base), {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }),
  );
  return client;
}
export async function runTool(
  client: Client,
  name: Tool,
  args: Record<string, unknown> = {},
) {
  const r = await client.callTool({ name, arguments: args });
  if (r.isError || !r.structuredContent)
    throw new Fault(
      "TOOL_FAILED",
      String((r.content as any)?.[0]?.text || name),
    );
  return r.structuredContent as Record<string, any>;
}
