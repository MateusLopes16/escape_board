# Build context is the monorepo root. Produces a Caddy image with the SPA baked in.
FROM node:22-alpine AS build
WORKDIR /repo

COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @enigm/web --workspace @enigm/shared --include-workspace-root

COPY packages/shared/ packages/shared/
COPY apps/web/ apps/web/
RUN npm run build --workspace @enigm/shared \
  && npm run build --workspace @enigm/web

FROM caddy:2-alpine AS runtime
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
EXPOSE 80 443
