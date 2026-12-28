# Production API image. Build from the repository root:
#   docker build -f infrastructure/docker/api.Dockerfile -t nearby-api .
# The same image runs migrations: docker run ... nearby-api dist/database/migrate.js
# and the background worker:      docker run ... nearby-api dist/worker.js
FROM node:24-slim AS build
RUN npm install --global pnpm@11.13.1
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages packages
COPY apps/api apps/api
RUN pnpm install --frozen-lockfile --filter "@nearby/api..."
RUN pnpm --filter "@nearby/api..." build
RUN pnpm --filter @nearby/api deploy --prod --legacy /out

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=root:root /out/package.json ./
COPY --from=build --chown=root:root /out/node_modules ./node_modules
COPY --from=build --chown=root:root /out/dist ./dist
COPY --from=build --chown=root:root /out/migrations ./migrations
USER node
EXPOSE 3000
ENTRYPOINT ["node"]
CMD ["dist/main.js"]
