# Haria Rotary Hospital – Asset & Gate Pass Management System (HAM-GPMS)

Enterprise web application for managing **Fixed Assets**, **Tangible Assets**, **Intangible Assets**, **Inward/Outward Gate Passes**, **Multi-Level Approvals**, **Partial Return Reconciliation**, **Repair & AMC**, **Asset Transfers**, **15 Exportable Reports**, and **Immutable Audit Trails**.

- **Timezone**: `Asia/Kolkata` (IST)
- **Date Format**: `DD-MM-YYYY`
- **Currency**: `₹ INR`

## Architecture

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Recharts, React Hook Form + Zod, QRCode, SheetJS (`xlsx`), jsPDF + AutoTable.
- **Backend**: Node.js + Express (`server.ts`) with Drizzle ORM (`src/db/schema.ts`), transactional partial return reconciliation (`src/services/reconciliationService.ts`), and Firebase Admin ID token verification (`src/middleware/auth.ts`).
- **Database**: PostgreSQL (28 normalized tables in `src/db/schema.ts` + reference DDL in `supabase/migrations/001_initial_schema.sql`).

## Core Business Rules & Partial Return Engine

1. **Outward-to-Inward Reconciliation**: Every inward return against an outward gate pass runs inside a PostgreSQL transaction with `SELECT ... FOR UPDATE` row locking.
2. **Strict Validation**:
   - Returned quantity cannot exceed outstanding pending quantity.
   - Duplicate serialized assets cannot be returned twice.
   - An outward gate pass cannot be closed while `pending_return_qty > 0`.
   - Rejected or damaged items are recorded separately without falsely reducing pending return balances.
   - Pending quantities are computed exclusively on the server (`total_outward - total_accepted_returned`).
3. **Intangible Assets**: Software and application licenses use dedicated license lifecycle fields and are blocked from physical gate passes.
4. **Role-Based Access (10 Roles)**: Department Users cannot approve their own outward requests; Security personnel verify physical gate movements without altering approved quantities; Management/Auditors retain read-only access to dashboards, reports, and audit logs.

## Administrator & Initial Setup

1. Sign in with the primary hospital IT administrator account (`hariahospital.it@gmail.com`) via Google Sign-In; the first user or designated IT admin email is automatically provisioned as **Super Administrator**.
2. Use **Users & Permissions** to invite staff and assign any of the 10 roles and department scopes.
3. On initial launch, the system seeds the 8 hospital departments, 24 asset categories, vendors, and the **Hospital Monitor (`HRH-BME-001`, Qty: 40)** partial return scenario (`GP-OUT-0001` with `GP-IN-0001` returning 20 and leaving 20 pending).

## Running Automated Tests

```bash
npm test
```

## Deployment Instructions (Cloud Run / Vercel + PostgreSQL)

1. Configure environment variables (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, and Firebase configuration) via Secrets / environment variables—never expose server database credentials in client bundles.
2. Build the production bundle:
   ```bash
   npm run build
   ```
3. Start the production server:
   ```bash
   npm start
   ```
