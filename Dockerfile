FROM node:22-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit \
    && mkdir -p /var/lib/navigator \
    && chown node:node /var/lib/navigator
COPY server.mjs agent-instructions.md ./
COPY lib/ ./lib/
COPY ai-studio/manager/ ./ai-studio/manager/
COPY ai-studio/mediator/ ./ai-studio/mediator/
COPY public/ ./public/
COPY data/contractors.json data/services-knowledge.json data/semantic-dictionary.json data/service-prices.json ./data/
COPY data/regional.json data/regional-services.json ./data/

ENV NODE_ENV=production HOST=0.0.0.0 PORT=4173 DB_PATH=/var/lib/navigator/navigator.sqlite
USER node
# Load the production dependency graph before publishing an incomplete image.
RUN node --input-type=module -e "import './server.mjs'"
VOLUME ["/var/lib/navigator"]
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok ? 0 : 1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
