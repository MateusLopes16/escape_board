# Setup

Steps 1–2 of the build order in [README.md](README.md#10-build-order): monorepo, Docker
infrastructure, Prisma schema, Discord auth, roles. Nothing else is implemented yet.

## Prerequisites

- Node.js 20+ (tested on 22)
- Docker Desktop running
- A Discord application (below)

## 1. Discord application

1. https://discord.com/developers/applications → **New Application**.
2. **OAuth2** → copy the **Client ID** and **Client Secret**.
3. **OAuth2 → Redirects** → add exactly:
   `http://localhost:3000/api/auth/discord/callback`
4. Get your own Discord user ID: Discord → Settings → Advanced → **Developer Mode** on,
   then right-click your name → **Copy User ID**. This is `OWNER_DISCORD_ID`.

## 2. Environment

```bash
cp .env.example .env
```

Fill in `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `OWNER_DISCORD_ID`. The rest of
the defaults match `docker-compose.yml`.

## 3. Install and start

```bash
npm install
npm run docker:up        # Postgres + Redis
npm run build:packages   # builds @enigm/shared, generates the Prisma client
npm run db:migrate       # applies migrations
npm run dev              # API on :3000, SPA on :5173
```

Open http://localhost:5173 and sign in with Discord.

Your account (the one matching `OWNER_DISCORD_ID`) is forced to `OWNER` on every login.
Anyone else who signs in lands as `PLAYER`; promote them from the **Admin** tab.

## Everyday commands

| Command | Does |
| --- | --- |
| `npm run dev` | API + SPA with reload |
| `npm run docker:up` / `docker:down` | Postgres + Redis |
| `npm run db:migrate -- --name add_boards` | New migration after editing the schema |
| `npm run db:studio` | Prisma Studio, browse the data |
| `npm run build` | Production build of everything |
| `npm run typecheck` | Typecheck every workspace |
| `curl localhost:3000/api/health` | `{"status":"ok","db":"up","cache":"up"}` |

## Layout

```text
apps/api          NestJS: REST, Discord OAuth, sessions, guards
apps/web          React + Vite SPA
packages/shared   Zod schemas, Role enum, API contracts (used by both)
packages/db       Prisma schema, migrations, generated client
```

`packages/shared` is the contract: a route's request/response shape is defined once
there and imported by the API and the SPA, so they cannot drift.

## What exists

**API** (all under `/api`):

| Route | Access | Purpose |
| --- | --- | --- |
| `GET /health` | public | Postgres + Redis liveness |
| `GET /auth/discord/login` | public | Starts OAuth2 + PKCE |
| `GET /auth/discord/callback` | public | Exchanges the code, creates the session |
| `GET /auth/me` | signed in | Current user |
| `POST /auth/logout` | signed in | Destroys the session |
| `GET /admin/users` | OWNER | User list, `?search=` |
| `PATCH /admin/users/:id/role` | OWNER | Promote / demote |

**SPA**: `/login`, `/` (player board placeholder), `/gm` (game master console
placeholder), `/admin` (role management).

## Auth notes

- **PKCE + state** on the OAuth flow. The state cookie is compared on the callback, so a
  forged callback is rejected.
- **Sessions live in Redis**, keyed by a 256-bit random id in an `HttpOnly` cookie. The
  API holds no session state in memory, which is what makes a second instance possible
  later (README §8.5).
- **The role is read from Postgres on every request**, not cached in the session, so a
  promotion or demotion takes effect immediately.
- **Changing a role destroys that user's sessions**, so old privileges cannot outlive the
  change.
- **`OWNER` is not assignable over the API.** It comes from `OWNER_DISCORD_ID` only.
  Nobody can promote themselves, and the owner cannot change their own role.
- Roles are hierarchical: `OWNER` > `GAME_MASTER` > `PLAYER`, so a game master
  automatically has the player view.
- Route guards in the SPA are UX only. Every rule is enforced again server-side.

## Deviation from the README

The README suggested `arctic` for the OAuth client. That package — and the oslo
ecosystem it belongs to — is now **deprecated on npm**, so the flow is implemented
directly on Node's stdlib in [apps/api/src/auth/discord-oauth.ts](apps/api/src/auth/discord-oauth.ts)
(~60 lines, zero dependencies). Everything else follows the README.

## Going live

Everything needed is in the repo; see README §8 for the reasoning.

```bash
# On the home server, with .env filled in for production values
docker compose -f docker-compose.prod.yml up -d --build
```

- `SITE_ADDRESS=yourdomain.com` in `.env` makes Caddy fetch a Let's Encrypt certificate.
  Leave it as `:80` if Cloudflare Tunnel terminates TLS.
- Set `DISCORD_REDIRECT_URI` to the public URL and add it to the Discord app's redirect
  list — Discord rejects any redirect URI that is not registered.
- Set `WEB_ORIGIN` to the public URL, and `COOKIE_DOMAIN` to the domain.
- `NODE_ENV=production` turns on `Secure` cookies, so the site must be served over HTTPS.
- The API container runs `prisma migrate deploy` on boot.
- Backups are not automated yet — see README §8.4 before running a real game.
