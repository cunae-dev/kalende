# Image de la doc (#98) : Node sert seulement à construire ; l'image finale est un nginx non root
# (port 8080) qui sert des fichiers statiques. Contexte de construction : le dossier doc/.
#   docker build -t kalende-doc:X.Y.Z doc
FROM node:26-alpine AS build
WORKDIR /doc
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Construction, puis contrôle : aucune ressource extérieure, adresses de la doc 0.5 présentes.
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.31-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /doc/build /usr/share/nginx/html
EXPOSE 8080
