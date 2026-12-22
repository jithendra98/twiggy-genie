process.env.PG_DIR = "memory://";
process.env.STREAM_DELAY = "0";
for (const key of [
  "VERCEL",
  "POSTGRES_URL",
  "DATABASE_URL",
  "OLLAMA_MODEL",
  "LLM_KEY",
  "SIM_SECONDS",
])
  delete process.env[key];
