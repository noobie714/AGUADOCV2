# AguaDoc V2 — Feature modules

Greenfield rebuild for Lapu-Lapu City water refilling operations.

## Auth
- Argon2id password hashing
- JWT access + refresh tokens (httpOnly cookies + Bearer)
- RBAC middleware on every protected route

## Catalog & pricing
- Single Prisma `Product` table (slim/round/square × refill/new)
- Admin-configurable prices; delivery fee in settings
- Money stored as integer centavos

## Orders
- Delivery (map pin required): Pending → Assigned → Accepted → Out for Delivery → Delivered (+ refill trip legs)
- Walk-in (station counter only, no rider): Queued → Preparing → Ready for pickup → Picked up
- Refill trip legs (delivery only): pickup → to_station → deliver

## Payments
- Xendit Payment Sessions + webhook verification
- COD / walk-in settlement on POD or admin record
- Demo checkout path when Xendit is not configured
- E-receipt on completed orders: emailed via SMTP + view/print/download at `/receipt/:token`

## Rider
- Open / Active / History boards
- GPS sharing while active
- In-app MapLibre navigation + Google Maps link
- Camera POD upload to disk (`/uploads`)

## Admin
- Dashboard KPIs + deterministic sales forecast
- Inventory tank + SKUs with idempotent consume on fulfill
- Walk-in debt ledger (separate from app users)
- Dispatch, riders, live map, SMS (Semaphore), settings

## Maps
- MapLibre only (Geoapify styles when keyed; OSM raster fallback)
- Geoapify geocoding/routing → OSRM → straight-line

## Notifications
- In-app audience scoping: admin / customer / rider
