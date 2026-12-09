# BMH Ward & Department Performance Intelligence System

Hospital-wide reporting intelligence for **Benjamin Mkapa Hospital (BMH)**. It turns the ward and
department reports shared in WhatsApp groups (Word, PDF, Excel, photos, scans and chat exports, in
Kiswahili and English) into traceable, searchable management information.

Built in phases. **Phases 1–2 are done: interface, authentication, database, secure upload, and background extraction (text, OCR, WhatsApp exports, ward-report splitting).**

| Phase | Scope | Status |
|---|---|---|
| 1 | Interface, authentication & roles, database, secure upload, duplicate detection, audit trail | ✅ |
| 2 | Text extraction, OCR, WhatsApp export parsing (messages ↔ attachments), ward/date detection | ✅ |
| 3 | AI classification and structured extraction (achievements, challenges, modules) | next |
| 4 | Cross-day challenge tracking, departmental comparison | |
| 5 | Dashboards and management report generation (Word / PDF / Excel) | |
| 6 | AI assistant with source citations, exports | |
| 7 | Security testing, validation, deployment | |

## What works in Phase 1

- **Sign-in and accounts** (Supabase Auth). The first account becomes System Administrator. Every
  later sign-up waits for an administrator to approve it and assign a role and department; admins
  get a notification.
- **Seven roles** enforced in the database with row-level security: System Administrator, Hospital
  Management, Director of Nursing Services, Nursing Officer, Ward In-charge, Department Head, Report
  Viewer. Ward In-charges and Department Heads only see and upload their own department's reports.
- **Upload Reports / WhatsApp Import**: many files at once, drag and drop, per-file progress,
  automatic retry with backoff, manual retry. Files are SHA-256 fingerprinted in the browser; an
  identical file already in the system (or twice in the same selection) is flagged and never
  counted twice. Department, ward, date and shift can be set per batch or per file; dates and
  shifts are guessed from file names (English and Kiswahili) but never invented.
- **Private file storage**: originals are kept in a private bucket and opened only through
  short-lived signed links, for users allowed to see that document.
- **All Documents**: searchable, filterable registry with source, uploader, reporting date and
  processing state; open/download originals; correct department/ward/date/shift (each correction
  is recorded).
- **Department Reports**: reporting compliance per department for any period.
- **Dashboard**: live KPIs and charts from the database.
- **Module pages** (Achievements, Challenges, Follow-up, Pressure Sores, Long-Stay, Equipment,
  Census) read real tables with filters and source links; they fill once Phase 3 extraction runs.
- **Patient-identifiable information** (names, registration numbers, diagnoses) is stored in
  separate tables readable only by users an administrator explicitly authorises, and is never
  copied into the audit log.
- **Audit trail** of every insert, update and delete plus sign-in, view and download events.
- **Challenges** can never be set to *Resolved* without written evidence (database constraint), and
  every status change and repeat report is kept in the challenge history.

## What works in Phase 2

- **Background worker** (`worker/`) picks uploaded files off a queue (`claim_documents`, safe for
  several workers at once), with automatic retries and exponential back-off.
- **Extraction** of Word (.docx and old .doc), PDF, Excel/CSV (.xlsx, .xls, .csv), plain text and
  images. Tables keep their rows and columns; paragraphs keep their order.
- **OCR** (Tesseract, Kiswahili + English) for photos and scanned PDF pages, with a confidence score;
  low-confidence results go to *Needs review*.
- **WhatsApp exports** (.zip or .txt, Android and iPhone formats): every message with sender and time,
  attachments linked to the message that shared them and processed as their own documents, missing
  media flagged, and repeated messages from overlapping exports detected and skipped.
- **Compiled reports split per ward**: a file with many "Taarifa ya usimamizi wa wodi" sections becomes
  one report per ward, each with its ward, date, time and shift and where each was found. Dates far
  from the rest (likely typing mistakes) and dates carried over from an earlier section are flagged.
- **Daily ward reports**: the 17 wards on the official list (Settings → wards, *Expected to report
  daily*, with their in-charges) are tracked per day on the Department Reports page. A day counts as
  reported only when a report for that ward and date is found in an upload. A numbered
  "in-charge – ward" list posted in WhatsApp or uploaded updates the in-charge names; any emoji marks
  on such a list are ignored.
- **Document detail page**: processing status, ward reports found, chat messages, attachments,
  extracted text, *Re-run extraction*, and *Correct ward or date* (saved as a user correction).

## Reference material

The schema and ward list follow the sample BMH ward management reports ("Taarifa ya usimamizi wa
wodi"): one file often compiles many wards and several days; sections are *Mafanikio ya leo*
(achievements), *Changamoto* (challenges), *Hatua za ufuatiliaji* (follow-up), pressure-sore tables,
long-stay tables, equipment status tables, cash-patient bills and the "other important ward issues"
checklist. Real reports contain patient data and are **not** stored in this repository.

## Run locally

Requirements: Node 20+, Docker.

```bash
npm install
npx supabase start            # local Postgres, Auth, Storage; applies migrations + seed
cp .env.example .env.local    # then paste the API URL and publishable/anon key that `supabase start` prints
npm run dev                   # http://localhost:5173
```

Create the first account in the app: it becomes the System Administrator.

## Background worker

The worker needs `pdftotext`/`pdftoppm` (poppler), `tesseract` with the `swa` and `eng` languages,
and LibreOffice (for .doc/.xls). The Docker image in `worker/Dockerfile` has them all.

```bash
SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SERVICE_ROLE_KEY=<secret key> npm run worker
# or: docker build -f worker/Dockerfile -t bmh-worker . && docker run --env SUPABASE_URL=... --env SUPABASE_SERVICE_ROLE_KEY=... bmh-worker
```

Optional settings: `WORKER_CONCURRENCY` (default 2), `POLL_INTERVAL_MS`, `MAX_ATTEMPTS` (default 3),
`DOCUMENT_TIMEOUT_MS`. `npm run worker -- --once` processes what is waiting and exits.
The service-role key must only ever be given to the worker, never to the browser app.

## Tests

```bash
npm test                      # unit tests
npx supabase db reset --yes   # fresh database (the security tests expect no users yet)
SUPABASE_TEST_URL=http://127.0.0.1:54321 \
SUPABASE_TEST_ANON_KEY=<publishable key> \
SUPABASE_TEST_SERVICE_KEY=<secret key> npm run test:db   # row-level security & workflow tests
```

## Deploy to Supabase

1. Create a Supabase project (choose a region close to Tanzania, e.g. `eu-central` or `af-south`).
2. `npx supabase link --project-ref <ref>` then `npx supabase db push`, and load `supabase/seed.sql`.
   Without CLI access: `scripts/build-setup-sql.sh` writes one file (migrations + seed) to paste
   into the Supabase SQL Editor. It resets the app's tables, so only use it on a new project.
3. In Auth settings set the Site URL to where the app is hosted, and turn on email confirmation.
4. The frontend is hosted on Vercel (project `bmh-ward-intelligence`, deploys on every push to `main`;
   `vercel.json` handles page routes). Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the Vercel
   project's environment variables and redeploy.
5. Background worker: `.github/workflows/worker.yml` runs it free on GitHub Actions (every 20 min
   06:00–22:00 EAT, hourly overnight; exits in seconds when nothing is waiting). Add repository secrets
   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. For instant processing run the Docker image on any
   container host instead.
6. Enable Point-in-Time Recovery / daily backups in the Supabase project for backup and recovery.

## Project layout

```
supabase/migrations/   database schema, roles, RLS policies, triggers, storage bucket
supabase/seed.sql      BMH departments, wards and aliases (English + Kiswahili)
src/pages/             one file per screen
src/components/        layout, upload panel, tables, filters, UI kit
src/lib/               Supabase client, permissions, file handling, labels
worker/                background extraction: Word/PDF/Excel/OCR, WhatsApp parser, ward splitting
tests/                 unit tests and database integration tests
```
