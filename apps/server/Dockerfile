FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 PARTY_STORE=/data/party.json NODE_OPTIONS=--max-old-space-size=96
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force && mkdir /data && chown node:node /data
COPY --chown=node:node shared/ ./shared/
COPY --chown=node:node src/data/game.json ./src/data/game.json
COPY --chown=node:node src/model.ts ./src/
COPY --chown=node:node apps/server/*.ts ./apps/server/
USER node
EXPOSE 8787
CMD ["node", "apps/server/index.ts"]
