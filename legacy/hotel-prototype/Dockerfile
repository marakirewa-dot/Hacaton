FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/eval/package.json packages/eval/
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    NODE_EXTRA_CA_CERTS=/app/ops/certs/russian-trusted-root-ca.pem

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/package.json ./apps/api/
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/public ./apps/api/public
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/contracts/v1 ./contracts/v1
COPY --from=build /app/fixtures ./fixtures
COPY --from=build /app/ops/certs/russian-trusted-root-ca.pem ./ops/certs/

USER node
EXPOSE 8080
CMD ["node", "apps/api/dist/index.js"]
