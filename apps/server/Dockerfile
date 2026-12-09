FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 PARTY_STORE=/data/party.json
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir /data && chown node:node /data
COPY shared/ ./shared/
COPY src/data/game.json ./src/data/game.json
COPY src/model.ts ./src/
COPY apps/server/*.ts ./apps/server/
USER node
EXPOSE 8787
CMD ["node", "apps/server/index.ts"]
