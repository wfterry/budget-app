# syntax=docker/dockerfile:1

FROM node:22-slim AS build
RUN npm install -g pnpm@12.23.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/tsconfig.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY packages/shared/src packages/shared/src
RUN pnpm --filter @budget/shared build
COPY apps/api apps/api
RUN pnpm --filter @budget/api build
COPY apps/web apps/web
RUN pnpm --filter @budget/web build

FROM node:22-slim AS runtime
RUN npm install -g pnpm@12.23.0
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/tsconfig.json packages/shared/
# `...` also installs workspace dependencies (@budget/shared) and their own deps (zod).
RUN pnpm install --frozen-lockfile --prod --filter "@budget/api..."
COPY --from=build /app/packages/shared/dist packages/shared/dist
# Fail the image build, not the container, if @budget/shared cannot be resolved from the API.
RUN cd apps/api && node -e "import('@budget/shared').then(()=>process.exit(0))"
COPY --from=build /app/apps/api/dist apps/api/dist
COPY apps/api/drizzle apps/api/drizzle
# The API serves this directory at / (see DEFAULT_WEB_DIR in apps/api/src/server.ts).
COPY --from=build /app/apps/web/dist apps/web/dist
USER node
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node", "dist/index.js"]
