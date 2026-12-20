# AguaDoc V2

Water refilling station operations for **Lapu-Lapu City, Cebu** — greenfield rebuild with React 19 + Fastify + Prisma/MySQL.

## Stack

| Layer | Choice |
|-------|--------|
| Web | React 19, Vite, TypeScript, Tailwind 4, TanStack Query, MapLibre, Recharts, PWA |
| API | Node 20+, Fastify, Prisma, MySQL, Argon2, JWT cookies |
| Shared | Zod schemas, money helpers, domain types (`packages/shared`) |

## Quick start

```bash
# 1) Create DB (MySQL running locally)
mysql -u root -e "CREATE DATABASE IF NOT EXISTS aguadoc CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# 2) Install
pnpm install

# 3) Env (API already has apps/api/.env for local dev)
cp .env.example .env   # optional root copy

# 4) Migrate + seed
pnpm db:push            # or: pnpm --filter @aguadoc/api db:migrate:dev
pnpm db:seed

# 5) Run API + web
pnpm dev
```

- Web: http://localhost:5173  
- API: http://localhost:3001/api/health  

## Seed logins

| Role | Username | Password |
|------|----------|----------|
| Admin | `admin` | `Default@123` |
| Customer | `customer` | `Default@123` |
| Rider | `rider` | `Default@123` |

## Product notes

- Catalog prices live in the database (seed: refill slim ₱25, square ₱30, new slim ₱200, new square ₱220; delivery ₱20).
- Refill jobs enforce **pickup → station → deliver** before POD.
- POD photos are stored under `apps/api/uploads` (not base64 in MySQL).
- Xendit / Semaphore / Geoapify keys can be set in Admin → Settings (blank secret = keep existing).

See `docs/FEATURES.md` for module coverage.
# AguaDocV2
