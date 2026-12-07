# The Parity site. Build from the repository root:  docker build -f web/Dockerfile .
# NEXT_PUBLIC_* values are read at build time, so they are build arguments.
FROM node:24-bookworm-slim AS build
WORKDIR /app
ARG NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_GITHUB_URL NEXT_PUBLIC_X_URL NEXT_PUBLIC_RPC_URL NEXT_PUBLIC_HERO_IMAGE NEXT_PUBLIC_TOKEN_SYMBOL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_GITHUB_URL=$NEXT_PUBLIC_GITHUB_URL NEXT_PUBLIC_X_URL=$NEXT_PUBLIC_X_URL NEXT_PUBLIC_RPC_URL=$NEXT_PUBLIC_RPC_URL NEXT_PUBLIC_HERO_IMAGE=$NEXT_PUBLIC_HERO_IMAGE NEXT_PUBLIC_TOKEN_SYMBOL=$NEXT_PUBLIC_TOKEN_SYMBOL NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/mcp/package.json packages/mcp/
COPY engine/package.json engine/
COPY web/package.json web/
RUN npm ci --workspace web --workspace packages/sdk --include-workspace-root --ignore-scripts
COPY packages/sdk packages/sdk
COPY web web
RUN npm run build -w packages/sdk && npm run build -w web

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/web/.next/standalone ./
COPY --from=build /app/web/.next/static ./web/.next/static
COPY --from=build /app/web/public ./web/public
EXPOSE 3000
CMD ["node", "web/server.js"]
