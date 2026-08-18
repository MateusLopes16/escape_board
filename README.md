# Enigm Dashboard

Web platform for escape game masters and players.

- **Game masters** create/manage games, watch every player board live, read every player log, send hints, grant virtual money, define secret codes.
- **Players** get a personal 2000×2000 board with pan/zoom (notes, drawings, images), a messaging toolbox to buy hints, a virtual wallet, and a code input.
- **Auth** is Discord OAuth2 only. No public signup hub — the platform owner promotes users to game master. Game masters can also open the player view.

**Design constraints (locked):**

- Board is **bounded 2000×2000 world units**, not truly infinite. Zoom + pan give the "infinite" feel.
- **One board per player. No collaborative editing.** No CRDT, no OT, no merge conflicts.
- **Canvas built from scratch in TypeScript.** No paid SDK, no license strings.

> **Running the code:** see [SETUP.md](SETUP.md). Build-order steps 1–2 (monorepo, Docker,
> Discord auth, roles) are implemented; everything from step 3 on is still design.

---

## 1. Recommended stack (TL;DR)

| Layer | Choice | Why |
| --- | --- | --- |
| Language | **TypeScript** everywhere | One language front + back, shared types for socket events. |
| Frontend | **React 19 + Vite** | You know React. Vite = fast dev. No SSR needed (app behind auth, zero SEO). |
| Routing | **React Router v7** | Familiar. TanStack Router if you want fully typed routes. |
| UI kit | **Tailwind CSS + shadcn/ui** | Components you own and can restyle. No lock-in. |
| Server state | **TanStack Query** | Caching, retries, invalidation. Kills `useEffect` fetching. |
| Board state | **Zustand** (+ `immer`) | Board is one normalized store. Undo/redo sits on top cleanly. |
| Canvas | **DOM + CSS transform, hand-written** | See §4. ~400 lines of TS. |
| Freehand ink | **`perfect-freehand`** (MIT, ~4 kB) | Pressure-aware stroke outlines. Optional, but drawing looks amateur without it. |
| Gestures | **`@use-gesture/react`** (MIT) or raw Pointer Events | Normalizes wheel/trackpad/touch. Optional. |
| Realtime | **Socket.IO** + `@socket.io/redis-adapter` | Hints, money, codes, GM live spectate, timers. |
| Backend | **NestJS** (or Express + TS if you prefer) | See §5. |
| Database | **PostgreSQL** | Games, sessions, wallet ledger, codes, logs — all relational. |
| ORM | **Prisma** | Typed client, real migrations, good DX for a junior. |
| Cache / pub-sub | **Redis** | Socket.IO adapter, presence, rate limits, hint cooldowns. |
| File storage | **Local disk volume** (or Cloudflare R2) | Player-uploaded images. See §8.3. Never store blobs in Postgres. |
| Logs | Postgres `code_attempts` table | Only code-input attempts are logged. See §7. |
| Auth | **Discord OAuth2** (PKCE, stdlib) + Redis session cookie | See §6. |
| Deploy | **Docker Compose on your home server** + Caddy + Cloudflare Tunnel | See §8. |
| Monitoring | **Sentry** (self-host or free tier) + **Uptime Kuma** | Realtime bugs are undebuggable from console logs. |

**Do NOT use MongoDB here.** Virtual money is a ledger, permissions are relations, code registries belong to games. Mongo would force you to hand-roll transactions and joins.

**Total paid third-party dependencies: zero.**

---

## 2. Realtime: still needed, but much less of it

No collaborative editing removes the hard half. What remains still needs server→client push:

- GM spectating a player board live
- Hint request → GM answer
- Money balance changing
- Code accepted → UI effect fires (redirect button appears, image reveals)
- Countdown timer sync
- Presence ("who is online in this session")

Polling would be N players × M endpoints every 2s. Dies at a few hundred users.

**One channel only: Socket.IO.** Board edits are single-writer, so they are just events:

```text
player edits board
  → local Zustand update (instant, optimistic)
  → push op to socket   → server relays to room `spectate:<boardId>` (GMs only)
  → debounced autosave  → REST PATCH /boards/:id  → Postgres JSONB
```

Single writer means **last-write-wins is correct**, not a compromise. The only concurrency case is the same player in two tabs — handle it with a `version` integer on the board: server rejects a save whose `version` is stale, client reloads. Good enough.

Anything the player could cheat on — money, hint cost, code validation — is server-authoritative HTTP/socket, never derived client-side.

---

## 3. Architecture

```text
                      ┌──────────────────────────┐
   Discord OAuth ───▶ │  API (NestJS, stateless) │ ──▶ Postgres (source of truth)
                      │  REST + Socket.IO        │ ──▶ Redis (pub/sub, presence)
                      └──────────────────────────┘ ──▶ disk volume / R2 (images)
                            ▲            │
   React SPA ───────────────┘            │ spectate ops
   (player board / GM console) ◀─────────┘
```

Suggested monorepo (pnpm workspaces + Turborepo):

```text
apps/
  web/          React SPA (player board + GM console + admin)
  api/          NestJS REST + Socket.IO
packages/
  shared/       Zod schemas, socket event types, board element types
  db/           Prisma schema + migrations + generated client
  canvas/       The board engine — framework-light, unit-testable, no React in the math
```

Keep `packages/canvas` pure: viewport math, hit-testing, coordinate conversion, command stack. No React imports. Then it is trivially unit-testable with Vitest — which matters, because pan/zoom math bugs are miserable to debug through the UI.

---

## 4. The board engine (build it yourself)

### 4.1 Approach: DOM + CSS transform

One transformed wrapper, elements absolutely positioned in world coordinates:

```tsx
<div className="viewport" ref={ref}>          {/* clips, catches pointer events */}
  <div
    className="world"
    style={{
      width: 2000, height: 2000,
      transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
      transformOrigin: '0 0',
    }}
  >
    <svg className="ink-layer" width={2000} height={2000}>{/* strokes */}</svg>
    {elements.map(el => <BoardElement key={el.id} el={el} />)}
  </div>
</div>
```

Why DOM over `<canvas>`:

- Notes are real DOM → `contenteditable` rich text, `<input>`, real `<button>` for your unlocked redirect buttons, native accessibility, native text selection. On `<canvas>` you would reimplement all of it.
- `transform` is GPU-composited. Pan/zoom is 60fps and does **not** trigger layout or reflow.
- Debuggable with devtools. On `<canvas>` your only tool is `console.log`.

Ceiling is ~500–1000 DOM elements per board. Your boards are escape-game investigation walls — 20 to 200 elements. Far below the ceiling. Freehand ink goes in one shared SVG layer, so 500 strokes cost 500 `<path>` nodes, not 500 React components.

`transformOrigin: '0 0'` is required — every formula below assumes it.

### 4.2 Coordinate math (the whole thing)

```ts
// packages/canvas/src/viewport.ts
export type Viewport = { x: number; y: number; scale: number };

export const screenToWorld = (v: Viewport, sx: number, sy: number) => ({
  x: (sx - v.x) / v.scale,
  y: (sy - v.y) / v.scale,
});

export const worldToScreen = (v: Viewport, wx: number, wy: number) => ({
  x: wx * v.scale + v.x,
  y: wy * v.scale + v.y,
});

/** Zoom keeping the world point under the cursor pinned to the cursor. */
export const zoomAt = (v: Viewport, cx: number, cy: number, factor: number): Viewport => {
  const scale = clamp(v.scale * factor, MIN_SCALE, MAX_SCALE);
  const k = scale / v.scale;                    // recompute: clamp may have capped it
  return { x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k, scale };
};
```

`cx`/`cy` are **viewport-relative** — subtract `getBoundingClientRect()` from `clientX/clientY` first. Using raw `clientX` is the #1 bug here, and it only shows up once the canvas is not at page origin.

Constants: `MIN_SCALE = 0.1`, `MAX_SCALE = 4`. Wheel factor `Math.exp(-e.deltaY * 0.001)` — exponential, so zoom feels linear.

### 4.3 Clamping a bounded 2000×2000 board

Bounded is a **feature**: users cannot get lost, and a minimap is trivial. Clamp pan so the world never detaches from the viewport:

```ts
export const clampPan = (v: Viewport, vw: number, vh: number, W = 2000, H = 2000): Viewport => {
  const sw = W * v.scale, sh = H * v.scale;
  // world smaller than viewport → center it; larger → keep edges outside
  const x = sw <= vw ? (vw - sw) / 2 : clamp(v.x, vw - sw, 0);
  const y = sh <= vh ? (vh - sh) / 2 : clamp(v.y, vh - sh, 0);
  return { ...v, x, y };
};
```

Apply on every pan and after every zoom. Add a rubber-band ease if you want polish; not required.

### 4.4 Input handling

**Pointer Events only** — one code path for mouse, pen, touch. No separate mouse/touch listeners.

- `pointerdown` → `el.setPointerCapture(e.pointerId)`. Drag then survives the cursor leaving the element or the window.
- Wheel → zoom (or pan when `shiftKey`). Listener must be `{ passive: false }` and call `preventDefault()`, otherwise the browser page-zooms instead.
- Space+drag / middle-click drag → pan. Trackpad two-finger → wheel event with `ctrlKey: true` on pinch — treat that as zoom.
- Touch: track `evt.pointerId` in a `Map`; two active pointers → pinch-zoom on the midpoint using the same `zoomAt`.
- Batch pointermove through `requestAnimationFrame`. Pointer events fire faster than frames; without batching you compute state you never render.
- During drag, write the transform directly to the DOM node (`ref.current.style.transform`) and commit to Zustand on `pointerup`. Re-rendering React 120×/sec while dragging is the difference between smooth and sludge.

### 4.5 Elements

```ts
type BoardElement = { id: string; x: number; y: number; z: number; rotation: number } & (
  | { type: 'note';   w: number; h: number; text: string; color: string }
  | { type: 'image';  w: number; h: number; url: string; alt?: string }
  | { type: 'stroke'; points: number[]; size: number; color: string }   // flat [x,y,x,y,…]
  | { type: 'link';   label: string; url: string }                      // unlocked by a code
  | { type: 'text';   w: number; text: string; fontSize: number }
);
```

All coordinates are **world** coordinates. Never persist screen coordinates — the same board opened on a different screen size would fall apart.

Element size stays constant in world units, so zooming out makes them smaller on screen — which is exactly the behavior you described. If you want fixed-screen-size UI (selection handles, labels), counter-scale it with `scale(${1 / viewport.scale})`.

Hit-testing: for notes/images, AABB against the world point from `screenToWorld`, highest `z` first. For strokes, distance-to-segment against the point list with a tolerance of `size / 2 + 4 / scale`. Sort once per interaction, not per pointermove.

### 4.6 Drawing

`perfect-freehand` turns a point list into a polygon outline (variable width with pressure). Render as one SVG `<path>` per stroke inside the ink layer. Collect raw points during the drag, run `getStroke()` on `pointerup`, store the raw points — not the outline. Raw points are ~10× smaller and let you re-render at any smoothing setting later.

Simplify with Ramer–Douglas–Peucker (~20 lines, or `simplify-js`) before persisting. A 3-second scribble is ~400 raw points and ~60 after simplification.

### 4.7 Undo/redo

Command stack, not state snapshots. Snapshots of a board with 200 elements × 50 undo steps is megabytes of memory.

```ts
type Command = { do(): void; undo(): void };
// undoStack: Command[]; redoStack: Command[]
```

Every mutation goes through `dispatch(cmd)`, which runs `cmd.do()`, pushes to `undoStack`, clears `redoStack`. **The same command objects serialize into the socket ops for GM spectate, and a code redemption dispatches one too (§7).** One abstraction, three uses — build it early, it is painful to retrofit.

### 4.8 Persistence

Board = one JSONB document in Postgres:

```json
{ "version": 1, "elements": { "el_a1": { "type": "note", "x": 120, "y": 80, ... } } }
```

- Debounced autosave: 2 s after last edit, hard flush every 30 s.
- `navigator.sendBeacon()` on `visibilitychange: hidden` — `beforeunload` + `fetch` is unreliable on mobile.
- Optimistic UI: never wait for the server to render an edit.
- Optional but cheap insurance: mirror to `localStorage` per board id, offer restore if the last save failed.

### 4.9 Performance budget

At your scale you will not need any of this — but know the levers if a board gets huge:

1. Viewport culling: skip elements whose AABB misses the visible rect. Worth it past ~300 elements.
2. `content-visibility: auto` on element wrappers — one CSS line, free culling from the browser.
3. `will-change: transform` on the world div **only while interacting** — permanent `will-change` wastes GPU memory.
4. `React.memo` every element component, keyed by id, with a stable props object.
5. Move the ink layer to `<canvas>` past ~1000 strokes. Keep everything else DOM.

### 4.10 Test it

`packages/canvas` being React-free means Vitest covers the risky parts directly:

- `screenToWorld(worldToScreen(v, p)) === p` for random viewports (round-trip property test)
- `zoomAt` keeps the cursor point fixed
- `clampPan` never lets the world detach, and centers when the world is smaller than the viewport
- hit-testing picks the highest `z` on overlap
- undo → redo → undo returns identical board state

These five tests catch nearly every real canvas bug. Write them first.

---

## 5. Backend: NestJS or Express?

You know Express. Both work. Pick by tolerance for upfront learning:

- **NestJS** — modules, DI, guards (perfect for `@Roles('GAME_MASTER')`), WebSocket gateways, class-validator. Steeper first week, saves you from the 3000-line `index.js` outcome. **Recommended.**
- **Express + TypeScript** — familiar, ship faster this week. If you go this route, impose structure yourself: `routes/ → controllers/ → services/ → repositories/`, `zod` on every input, `socket.io` on the same HTTP server.

Non-negotiable either way:

- Validate every input with **Zod**, schemas shared via `packages/shared`.
- Client never computes money, never validates a code, never sets hint cost. Server only.
- Every code submission writes a row to `code_attempts` — before validation, valid or not (§7).

---

## 6. Auth with Discord

Flow: `Login with Discord` → OAuth2 authorization code + PKCE → API exchanges the code → upsert `users` keyed by `discord_id` → set an **HttpOnly, Secure, SameSite=Lax session cookie**.

- Library: none. `arctic` was the plan, but it is deprecated on npm, so the flow (~60 lines: state, PKCE S256, code exchange) lives in `apps/api/src/auth/discord-oauth.ts` on Node's stdlib.
- Sessions in **Redis** (`session:<id> → userId`) → instant revocation, scales across N API instances.
- Scopes: `identify` (+ `email` only if needed, + `guilds` only if you gate access by Discord server membership — a clean way to auto-approve players).
- WebSocket auth: read the same cookie on connect, or issue a 60s JWT via REST that the socket presents in its handshake. Never trust a client-sent `userId`.

**Roles** (you are the sole creator):

```text
OWNER | GAME_MASTER | PLAYER
```

- `OWNER` — you. Promotes/demotes game masters. Seeded from env `OWNER_DISCORD_ID`.
- `GAME_MASTER` — creates games, runs sessions, sees all boards + logs, grants money, defines codes. **Can open player view for their own sessions.**
- `PLAYER` — joins a session via invite, owns their board.

Authorization is per-resource, not just per-role: a game master must only reach sessions of games they own or are assigned to. Enforce in a guard/middleware, never in the frontend.

---

## 7. Data model (Postgres, starting point)

```text
users            id, discord_id, username, avatar, global_role, created_at
games            id, owner_id → users, title, description, config JSONB
game_masters     game_id, user_id                    -- many-to-many assignment
sessions         id, game_id, status(draft|live|paused|ended), started_at, ends_at
participants     id, session_id, user_id, display_name, joined_at
boards           id, participant_id, doc JSONB, version INT, updated_at
wallets          participant_id, balance INT          -- cached balance
ledger           id, participant_id, delta INT, reason, actor_id, created_at
hints            id, session_id, participant_id, question, answer, cost, status, asked_at
codes            id, game_id, code CITEXT, payload JSONB, max_uses, active
code_redemptions id, code_id, participant_id, session_id, created_at
code_attempts    id, session_id, participant_id, raw_input, matched_code_id, created_at
```

**Virtual money = ledger, not a counter.** Never `UPDATE wallets SET balance = balance - cost`. Insert a `ledger` row inside a transaction and update the cached balance in the same transaction. Otherwise: negative balances, double-spent hints under concurrency, and no audit trail when a player says "I never spent that".

**Codes** are the flexible part. `payload JSONB` validated by a discriminated Zod union:

```ts
type CodePayload =
  | { type: 'redirect_button'; label: string; url: string }
  | { type: 'text';            title: string; body: string }
  | { type: 'image';           url: string; caption?: string }
  | { type: 'money';           amount: number }
  | { type: 'spawn_element';   element: BoardElement }   // drop it straight onto the board
  | { type: 'composite';       actions: CodePayload[] };
```

New effect = one union member + one renderer. Covers "word1 → redirect button → link" and everything after.

Note `spawn_element` reuses your `BoardElement` type — a code redemption just dispatches the same command an edit would. Same abstraction as §4.7.

### Logs: code attempts only

Scope is deliberately small — **what word a player typed in the code field, and who typed it**. No board-edit history, no click tracking, no event firehose.

```ts
// one row per submission, written BEFORE validation
{ participantId, rawInput: 'sarcophage', matchedCodeId: null, createdAt }
```

- Append-only. Never update or delete a row.
- Store `raw_input` **exactly as typed** — trailing spaces, wrong case, typos included. The whole value of this log is seeing that a player typed `sarcofage` five times and was one letter away. Normalize only for the *match* (`trim().toLowerCase()`), never for storage.
- `matched_code_id` null = wrong code. That is your signal for "this team is stuck".
- Index `(session_id, created_at DESC)` and `(participant_id, created_at DESC)`.
- GM console view: live feed per session (push over Socket.IO to room `session:<id>`) + per-player history.

Volume is negligible — a few hundred rows per session. This table will never need partitioning, ClickHouse, or a retention policy. If you later want board-edit history too, add a separate `game_events` table rather than overloading this one.

---

## 8. Deployment: home server

Self-hosting is a fine choice here — traffic is small, sessions are scheduled, and you control the box. But a home server has three real constraints that a cloud host hides from you: **your upload bandwidth, your power/network uptime, and your backups**.

### 8.1 Stack on the box

```text
Docker Compose:
  caddy       → reverse proxy, auto HTTPS, serves the built SPA
  api         → NestJS (REST + Socket.IO)
  postgres    → named volume
  redis       → named volume (AOF on)
  uptime-kuma → self-monitoring (optional, ~30 MB)
```

- **Caddy** over nginx: automatic Let's Encrypt certs with a 3-line `Caddyfile`, and WebSocket proxying works with no special config. nginx needs explicit `Upgrade`/`Connection` headers and a certbot cron.
- Pin image versions (`postgres:17.2`, not `postgres:latest`). `latest` will eventually restart into a major version that refuses your data directory.
- Set `restart: unless-stopped` on every service, and enable Docker's systemd unit so the stack comes back after a power cut.

### 8.2 Exposing it: Cloudflare Tunnel, not port forwarding

Run `cloudflared` as a container. It dials **out** to Cloudflare, so:

- No open inbound ports on your router.
- Your **home IP is never published** in DNS. Port-forwarding an escape-game site means the public A record points at where you live — with a tunnel it points at Cloudflare.
- Free DDoS absorption and a CDN edge for static assets.
- No dynamic-DNS setup when your ISP rotates your IP.
- Cloudflare's free tunnel supports WebSockets. Verify Socket.IO through the tunnel early — do not discover a proxy issue in week ten.

If you refuse the tunnel: port-forward 80/443 only, use a DDNS client, and put the box in its own VLAN. Never forward the Postgres or Redis ports — bind them to the Docker network only, never `0.0.0.0`.

### 8.3 Images: local disk or R2?

Player uploads are the one thing that hits your **upload** bandwidth, and home connections are asymmetric — often 10–50× slower up than down. Twenty players loading a board full of images all pull through that pipe.

- **Local disk** (bind-mounted volume) is fine while images are few and small. Re-encode to WebP server-side and cap at ~1 MB. Put Cloudflare caching in front (`Cache-Control: public, max-age=31536000, immutable` on content-hashed filenames) so each image crosses your uplink once.
- **Cloudflare R2** the moment images get heavy: free egress, no bandwidth pressure on your line, and it survives your server being down. Keep the storage layer behind an interface from day one so switching is a config change, not a refactor.

### 8.4 Backups — the part people skip

A home server has no managed snapshots. Nobody is backing you up.

- Nightly `pg_dump` in a cron container → **offsite** (Backblaze B2 or R2, both cheap). A backup that lives only on the same machine is not a backup.
- Keep 7 daily + 4 weekly. Encrypt before upload (`age` or `gpg`).
- **Restore-test quarterly.** An untested backup is a guess. Restore into a scratch container and run the app against it.
- Board JSONB is the irreplaceable data — a player's board cannot be recreated. Wallets and codes are re-enterable; boards are not.
- Put the box on a **UPS**. Postgres survives power loss most of the time. Most of the time is not a plan.

### 8.5 Scaling from there

One box handles far more than you think: hundreds of concurrent players on modest hardware, because sessions are independent and boards are single-writer. Scale vertically first — RAM and an SSD are cheaper than distributed systems.

Rules that cost nothing now and keep the door open:

1. **Stateless API.** Sessions in Redis, state in Postgres, nothing in process memory → adding a second container is trivial later.
2. **Redis adapter for Socket.IO** from day one. Without it, a second API instance cannot reach the first one's clients — and retrofitting it means auditing every emit.
3. **Rooms, not broadcasts.** `session:<id>`, `spectate:<boardId>`. Never `io.emit()`.
4. **The session is the shard unit.** 2–8 players, fully independent, no shared board. Growth is many small independent rooms — this scales far better than typical multiplayer. Single-writer boards are the reason.
5. **Only emit spectate ops when a GM is actually watching.** Check `io.sockets.adapter.rooms.get('spectate:'+id)?.size` before relaying. Usually nobody is watching; that traffic is pure waste.
6. **Debounced persistence**, never per-keystroke saves.
7. **Rate limit** hint requests and code attempts per participant in Redis — also kills code brute-forcing.
8. **Load test on the real box** with `k6` (HTTP) + `artillery` (WebSocket), from outside your LAN so the uplink is in the measurement. Testing over LAN measures a network you do not have.

If you ever outgrow the house, the migration is: same Docker Compose, on a rented VPS. That is the entire reason for keeping the API stateless.

---

## 9. Testing & tooling

- **Vitest** — unit tests, front and back. Canvas math especially (§4.10).
- **Playwright** — E2E; essential here because GM + player are two browser contexts tested together.
- **Testcontainers** — real Postgres + Redis in integration tests.
- **Zod** — runtime validation shared front/back.
- **Biome** or ESLint + Prettier.
- **GitHub Actions** — lint, typecheck, test, build Docker image.
- **Docker Compose** — local Postgres + Redis, one `docker compose up`.

---

## 10. Build order

1. Monorepo, Docker Compose (Postgres + Redis), Prisma schema, health endpoint.
2. Discord OAuth + sessions + roles + `OWNER` seed + role-promotion admin screen.
3. CRUD games and sessions. Invite players into a session.
4. **`packages/canvas`: viewport math + tests first** (§4.2, §4.3, §4.10). No UI yet.
5. Board UI: pan, zoom, clamp, notes, drag, select. Local state only.
6. Command stack + undo/redo (§4.7). Then persistence + autosave (§4.8).
7. Images (R2 upload, WebP re-encode server-side) and freehand ink.
8. GM live spectate — relay the same commands over Socket.IO, replay them read-only.
9. Wallet ledger + GM grants money.
10. Hint messaging, cost debited from the ledger.
11. Code input + `code_attempts` logging + code registry + `redirect_button` / `text` / `image` / `spawn_element`.
12. Side games granting money — they are just `ledger` writers, keep them plugin-shaped.
13. Deploy the Compose stack on the home server + Cloudflare Tunnel + nightly offsite backup. **Do this before the first real game, not after.**
14. Observability, rate limits, load test from outside the LAN, polish.

Steps 4–8 are the product. Everything after is additive. Do not reorder 4 before 6 — undo/redo retrofitted onto direct-mutation code is a rewrite.

---

## 11. Open questions to settle before coding

- **2000×2000 in what units?** Suggest: world units == CSS pixels at `scale = 1`, so a 200×150 note occupies 1% of the board. Sanity-check that against the density of clues you actually want on screen at once.
- **Zoom range**: `0.1–4` is a wide default. If the board is meant to be readable at "fit to screen" (~`0.5` on a 1080p viewport), `0.25–3` may feel better. Tune once you have real content.
- **GM "player view"**: real sandbox board of the GM's own, or read-only spectate of an existing player? Different code paths — decide before step 8.
- **Session lifecycle**: live-timed events, or can a player leave and return days later? Affects persistence and cleanup policy.
- **Does the GM edit a player's board?** (drop a clue in remotely). If yes, single-writer stops being true and you need write-arbitration — cheap now, expensive later.
