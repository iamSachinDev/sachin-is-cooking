# Build from the repo root so the image can include libraries/:
#   docker build -f platforms/gym/services/api/Dockerfile -t gym-api .
ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-alpine AS base
RUN npm install --global pnpm@11.22.0
WORKDIR /app

# 1. Prune the monorepo down to gym-api and the libraries it depends on.
FROM base AS pruner
ARG TURBO_VERSION=2.11.14
RUN npm install --global turbo@${TURBO_VERSION}
COPY . .
RUN turbo prune @sic/gym-api --docker

# 2. Install dependencies from the pruned lockfile (cached until deps change), then build.
FROM base AS builder
COPY --from=pruner /app/out/json/ .
COPY --from=pruner /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN pnpm install --frozen-lockfile
COPY --from=pruner /app/out/full/ .
RUN pnpm turbo run build --filter=@sic/gym-api...

# 3. Run as the unprivileged "node" user.
# Pilot simplification: this keeps dev dependencies too. Slim it with `pnpm deploy` later.
FROM base AS runner
ENV NODE_ENV=production \
    PORT=3000
COPY --from=builder --chown=node:node /app /app
USER node
EXPOSE 3000
CMD ["node", "platforms/gym/services/api/dist/index.js"]
