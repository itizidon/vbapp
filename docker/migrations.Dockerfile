FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && corepack enable && corepack prepare pnpm@10.20.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY prisma/schema.prisma ./prisma/schema.prisma
COPY prisma/migrations ./prisma/migrations
RUN pnpm install --frozen-lockfile && node node_modules/prisma/build/index.js generate --schema prisma/schema.prisma
COPY scripts/migrations ./scripts/migrations
RUN node scripts/migrations/runner.cjs artifacts
ENV NODE_ENV=production
# Read-only by default. No .env is copied; no seed, cutover or reset is invoked.
CMD ["node", "scripts/migrations/runner.cjs", "plan"]
