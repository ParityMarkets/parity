# The Parity engine. Build from the repository root:  docker build -f engine/Dockerfile .
FROM node:24-bookworm-slim AS deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/mcp/package.json packages/mcp/
COPY engine/package.json engine/
COPY web/package.json web/
RUN npm ci --workspace engine --workspace packages/sdk --include-workspace-root --ignore-scripts=false
COPY packages/sdk packages/sdk
RUN npm run build -w packages/sdk

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PARITY_DB_PATH=/data/parity.sqlite PORT=8787
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/packages/sdk packages/sdk
COPY engine engine
COPY package.json ./
WORKDIR /app/engine
EXPOSE 8787
CMD ["npx", "tsx", "src/main.ts"]
