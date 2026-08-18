# Build context is the monorepo root.
FROM node:22-alpine AS build
WORKDIR /repo

COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY apps/api/package.json apps/api/
RUN npm ci

COPY packages/ packages/
COPY apps/api/ apps/api/

# prisma generate validates env(), so give it a placeholder at build time.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN npx --workspace @enigm/db prisma generate \
  && npm run build --workspace @enigm/shared \
  && npm run build --workspace @enigm/api

FROM node:22-alpine AS runtime
WORKDIR /repo
ENV NODE_ENV=production

COPY --from=build /repo/node_modules node_modules
COPY --from=build /repo/package.json package.json
COPY --from=build /repo/packages packages
COPY --from=build /repo/apps/api/dist apps/api/dist
COPY --from=build /repo/apps/api/package.json apps/api/package.json

USER node
EXPOSE 3000

# Migrations run on boot so a fresh container is never ahead of the schema.
CMD ["sh", "-c", "npm run db:deploy && node apps/api/dist/main.js"]
