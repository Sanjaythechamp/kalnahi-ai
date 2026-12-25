FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY app ./app
COPY public ./public
COPY lib ./lib
COPY tests ./tests
COPY scripts ./scripts
COPY next.config.ts tsconfig.json ./
RUN npm run check && npm test && npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3210
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next-pilot ./.next-pilot
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build /app/package.json /app/next.config.ts ./
COPY --from=build /app/scripts/serve.mjs ./scripts/
USER node
EXPOSE 3210
CMD ["node","scripts/serve.mjs"]
