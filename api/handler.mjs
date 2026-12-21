import { app, init } from "../server-build/entry.mjs";
let ready;
export default async function handler(req, res) {
  const url = new URL(req.url, "https://localhost");
  if (url.pathname === "/api/handler") {
    const endpoint = url.searchParams.get("endpoint") || "";
    if (!/^(health|mcp|api\/[a-z_]+(?:\/[a-z_]+)?)$/.test(endpoint))
      return res.status(404).end();
    req.url = "/" + endpoint;
  }
  try {
    ready ??= init();
    await ready;
  } catch (e) {
    ready = undefined;
    console.error("Database initialization failed", e.code || e.name);
    res.statusCode = 503;
    res.end("Database unavailable");
    return;
  }
  return app(req, res);
}
