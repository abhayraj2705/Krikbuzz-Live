FROM node:22-bookworm-slim AS build
WORKDIR /repo
RUN npm install -g pnpm@9.15.0
COPY . .
RUN pnpm install --frozen-lockfile --filter @krikbuzz/server... \
 && pnpm --filter @krikbuzz/server build \
 && pnpm --filter @krikbuzz/server deploy --prod /out \
 && cp -r apps/server/dist /out/dist

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/package.json ./
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/dist ./dist
USER node
CMD ["node", "dist/main.js"]
