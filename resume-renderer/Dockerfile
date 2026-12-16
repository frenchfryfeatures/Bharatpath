# The resume renderer. Internal only: the API reaches it on the compose
# network; it publishes no port and makes no outbound request.
FROM node:22.17-slim AS build
WORKDIR /srv
COPY package.json package-lock.json ./
COPY vendor ./vendor
RUN npm ci --no-audit --no-fund
COPY tsconfig.json catalogue.json ./
COPY src ./src
COPY scripts/build.mjs ./scripts/build.mjs
RUN node scripts/build.mjs && npm prune --omit=dev

FROM node:22.17-slim
WORKDIR /srv
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8300 FONT_MIRROR_DIR=/srv/fonts
COPY --from=build /srv/node_modules ./node_modules
COPY --from=build /srv/dist ./dist
COPY --from=build /srv/vendor ./vendor
COPY package.json catalogue.json ./
COPY fonts ./fonts
USER node
EXPOSE 8300
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:8300/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.mjs"]
