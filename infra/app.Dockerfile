# Builds one app from the workspace: --build-arg APP=server or APP=worker.
FROM node:22-bookworm-slim AS build
ARG APP
WORKDIR /repo
RUN npm install -g pnpm@9.15.0
COPY . .
RUN pnpm install --frozen-lockfile --filter "@krikbuzz/${APP}..." \
 && pnpm --filter "@krikbuzz/${APP}" build \
 && pnpm --filter "@krikbuzz/${APP}" deploy --prod /out \
 && cp -r "apps/${APP}/dist" /out/dist

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/package.json ./
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/dist ./dist
USER node
CMD ["node", "dist/main.js"]
