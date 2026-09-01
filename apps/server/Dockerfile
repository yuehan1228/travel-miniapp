# ============================================================================
# Stage 1: Build stage
# ============================================================================
FROM node:24-alpine AS builder

RUN corepack enable && corepack prepare pnpm@11.17.0 --activate

WORKDIR /app

# Copy workspace manifest and lockfile
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/schemas/package.json ./packages/schemas/
COPY apps/server/package.json ./apps/server/

# Install all dependencies
RUN pnpm install --frozen-lockfile

# Copy source files
COPY packages/schemas/ ./packages/schemas/
COPY apps/server/ ./apps/server/

# Build packages/schemas then apps/server
RUN pnpm --filter @travel-miniapp/schemas run build && \
    pnpm --filter @travel-miniapp/server run build

# Deploy standalone production directory
RUN pnpm --filter @travel-miniapp/server --prod deploy --legacy /prod/server

# ============================================================================
# Stage 2: Production runtime stage (Minimal & Non-Root)
# ============================================================================
FROM node:24-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

# Run as non-root user
USER node

# Copy compiled files and dependencies
COPY --chown=node:node --from=builder /prod/server/package.json ./package.json
COPY --chown=node:node --from=builder /prod/server/node_modules ./node_modules
COPY --chown=node:node --from=builder /prod/server/dist ./dist
COPY --chown=node:node --from=builder /app/apps/server/drizzle ./drizzle

EXPOSE 3000

# Health check using live endpoint
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:3000/api/v1/health/live || exit 1

CMD ["node", "dist/src/server.js"]
