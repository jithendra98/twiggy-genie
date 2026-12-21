process.env.SIM_SECONDS ||= "120";
process.env.OLLAMA_MODEL ||= "mistral:latest";
export {};
await import("../src/server.ts");
