# LabSync – Smart Laboratory Management System

**Product Identity:** *LabSync – Smarter Labs, Better Learning*

LabSync is a full-stack web application designed for engineering colleges to digitize laboratory asset tracking, QR-based equipment verification, student fault reporting, multi-stage maintenance workflows, conflict-free laboratory booking, and decision-support analytics.

---

## Core Capabilities

1. **Role-Based Authentication & Access Control (`student`, `staff`, `admin`)**
   - Protected routes and role-specific sidebar navigation.
   - Server-side & database Row Level Security (RLS) preventing students from modifying equipment or maintenance records directly.
2. **Smart Equipment Inventory**
   - Complete asset metadata: Equipment ID, name, category, laboratory, department, manufacturer, model number, purchase date/cost, warranty expiry, condition (`Excellent`, `Good`, `Needs Maintenance`, `Under Repair`, `Non-functional`), availability status, service dates, image upload, and QR code.
   - Search, multi-filter, and CSV export.
3. **QR-Based Equipment Identification**
   - Unique QR generation (`qrcode`) with PNG download and printable asset labels.
   - Live camera scanning (`html5-qrcode`) plus manual QR/Asset ID lookup opening the digital equipment profile with current status, lab location, maintenance history, and role-based actions.
4. **Intelligent Fault Reporting**
   - Student & staff complaint submission with problem categories, severity levels, and validated photo uploads (JPEG/PNG/WebP up to 5 MB).
   - Auto-generates unique complaint IDs (`CMP-YYYY-XXXX`), updates asset condition to `Needs Maintenance`, opens a `Reported` maintenance task, logs history, and notifies lab staff/admins.
5. **7-Stage Maintenance Workflow Automation**
   - Full lifecycle: `Reported → Under Review → Assigned → In Progress → Resolved → Verified → Closed`.
   - Technician assignment, priority levels, repair notes, expense logging, repair photo uploads, unresolved duration calculation, overdue SLA highlighting, and automatic equipment restoration upon verification/closure.
6. **Laboratory Booking & Scheduling**
   - Date & time-slot availability viewer, booking request submission, staff/admin approval queue, and institutional schedule calendar.
   - Server-side and database-trigger validation preventing overlapping `Approved` reservations.
7. **Analytics & AI-Assisted Laboratory Intelligence**
   - Live database-computed KPIs and 5 interactive Recharts visualizations (condition distribution, monthly fault reports, department distribution, maintenance expenses, and laboratory utilization).
   - Decision-support intelligence explicitly distinguishing **Observed Metrics** from **Heuristic Estimates**, with graceful insufficient-data messaging.
8. **Notifications & Administration**
   - In-app notifications for faults, maintenance updates, overdue alerts, and booking reviews.
   - Admin tools for managing departments, laboratories, and user accounts/roles.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Lucide React, Recharts, React Hook Form, Zod, `qrcode`, `html5-qrcode`
- **Backend / Database (Dual-Mode Ready):**
  - **Local Mode (Out-of-the-Box):** Node.js + Express.js REST API (`server/index.mjs`) with Node built-in SQLite (`node:sqlite`, `server/db.mjs`) and local image uploads (`server/uploads/`).
  - **Cloud Mode (Supabase):** Supabase PostgreSQL, Supabase Auth, Supabase Storage (`labsync-images`), and Row Level Security (`supabase/migrations/001_initial_schema.sql`).

---

## Seeded Demo Credentials (Local Mode)

| Role | Email | Password | Capabilities |
| --- | --- | --- | --- |
| **Student** | `student@labsync.edu` | `Student@123` | View labs/equipment, scan QR, report faults, track complaints, book lab slots |
| **Lab Staff / Faculty** | `staff@labsync.edu` | `Staff@123` | Register/update equipment, manage 7-stage maintenance workflow, approve/reject bookings, view analytics |
| **Administrator** | `admin@labsync.edu` | `Admin@123` | Full institutional access: manage users, departments, laboratories, equipment, maintenance & exports |

> One-click demo sign-in buttons are available on the `/login` screen.

---

## Local Development Setup

### Prerequisites
- **Node.js v22.5+ or v24+** (uses built-in `node:sqlite`)
- **npm 10+**

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (Optional for Local Mode)
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```
When `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are left blank, LabSync automatically runs in **Local Express + SQLite Mode** and seeds realistic engineering college laboratories, equipment, fault reports, maintenance records, and bookings on first startup.

### 3. Run Full-Stack Application
```bash
npm run dev
```
- Frontend (Vite): `http://localhost:5173`
- Backend API (Express): `http://localhost:4000` (proxied automatically via `/api` and `/uploads`)

### 4. Production Build Check
```bash
npm run build
```

---

## Supabase + Vercel Deployment Guide

### 1. Create Supabase Project & Run Schema Migration
1. Create a new project in [Supabase](https://supabase.com).
2. Open the **SQL Editor** and run [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql).
   - Creates all 9 tables: `profiles`, `departments`, `laboratories`, `equipment`, `fault_reports`, `maintenance_tasks`, `maintenance_history`, `laboratory_bookings`, `notifications`.
   - Enables Row Level Security (RLS) on all tables.
   - Installs triggers for profile creation, automated fault-report escalation, and server-side booking overlap rejection.
   - Configures the `labsync-images` storage bucket (5 MB limit, JPEG/PNG/WebP).
3. Run [`supabase/seed.sql`](supabase/seed.sql) in the SQL Editor to seed departments and laboratories.
4. Create demo users in **Authentication → Users** (or sign up in the app) and assign `staff` / `admin` roles in `public.profiles`.

### 2. Configure Environment Variables on Vercel
Add the following variables in Vercel Project Settings (never expose `SUPABASE_SERVICE_ROLE_KEY` in frontend variables):
```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

### 3. Deploy Frontend to Vercel
- Connect your Git repository to [Vercel](https://vercel.com).
- Framework Preset: **Vite**
- Build Command: `npm run build`
- Output Directory: `dist`
- SPA routing fallback is configured in `vercel.json`.

---

## Current Limitations & Scope Notes

- **Git Repository Initialization:** `git` was not installed in the local build environment, so a `.git` repository was not initialized locally; run `git init` before pushing to GitHub.
- **Public URL Deployment:** Deployment to Vercel/Supabase requires your Vercel and Supabase account credentials.
- **AI Intelligence Module:** Uses transparent, deterministic database heuristics and historical counts rather than a trained statistical/ML model; heuristic estimates are explicitly badged as `Heuristic Estimate` in the UI.
