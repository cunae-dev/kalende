FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci
COPY api api
COPY web web
RUN npm run build && mkdir -p web/build

FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --omit=dev --workspace=api

FROM node:26-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 WEB_DIR=/app/web
# Correctifs Alpine parus depuis l'image de base. npm et yarn ne servent pas à l'exécution.
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY api/package.json api/
COPY api/migrations api/migrations
# Modèles de mail, lus à chaque envoi.
COPY api/mails api/mails
# Liste figée de la bibliothèque d'icônes (#81) : la recherche ne sort pas du serveur.
COPY api/assets api/assets
COPY --from=build /app/api/dist api/dist
COPY --from=build /app/web/build web
# Licence AGPL-3.0-only et notices des composants tiers, livrées avec l'image (#3).
COPY LICENSE THIRD_PARTY_NOTICES.md ./
COPY web/src/lib/providers/NOTICE licenses/logos-simple-icons.NOTICE
# Utilisateur "node" de l'image officielle.
USER 1000
EXPOSE 3000
HEALTHCHECK CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "api/dist/server.js"]
