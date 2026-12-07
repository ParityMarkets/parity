#!/usr/bin/env -S npx tsx
// Runs the Parity MCP server over stdio. Settings: PARITY_ENGINE_URL (the engine's API root), PARITY_RPC_URL (optional).
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

await createServer().connect(new StdioServerTransport());
