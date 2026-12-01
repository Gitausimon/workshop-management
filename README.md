# Styles by Gathoni — Tailoring Workshop Management System

A connected system for managing a tailoring workshop: customers, measurements, orders, garments, production tasks, deadlines, payments, quality checks, and deliveries.

- **Administrator Workstation**: Windows Electron + React desktop app (with local SQLite + outbox sync for offline capability)
- **Employee App**: Installable React PWA on Android & iOS (online-first, role-specific interfaces for Tailors, Delivery personnel, and custom roles)
- **Backend**: Node.js + Express modular monolith, PostgreSQL (authoritative source of truth), Prisma, Socket.IO, Zod validation

## Project Structure

```text
├── apps/
│   ├── desktop/        # Electron + React administrator app (SQLite offline sync)
│   ├── mobile/         # React PWA for employees (tailors, delivery, custom roles)
│   └── backend/        # Node.js + Express + Prisma + PostgreSQL + Socket.IO
├── packages/
│   ├── shared/         # Shared Zod schemas, RBAC permissions, types & brand tokens
│   └── api-client/     # Shared typed REST & Socket.IO client
├── docker-compose.yml  # Local PostgreSQL + MinIO (S3-compatible storage)
└── package.json        # npm workspaces root
```

## Confirmed Product Decisions

- **RBAC**: Administrator-managed accounts, custom roles, and per-user permission overrides, enforced on every backend API request.
- **Worker-created orders**: Workers can create and activate orders directly (no mandatory approval gate).
- **Task queue visibility**: Shared production queue visible to all tailors.
- **Delivery isolation**: Delivery personnel only see dispatches assigned to them and never receive measurements, production queues, or payment details.

## Getting Started (Linux / Pop!_OS & Windows)

> **Note**: Never share `node_modules` between Linux and Windows. Install dependencies separately on each OS.

1. Copy `.env.example` to `.env` and adjust values if needed.
2. Start local PostgreSQL & MinIO:
   ```bash
   docker compose up -d
   ```
3. Install workspace dependencies:
   ```bash
   npm install
   ```

