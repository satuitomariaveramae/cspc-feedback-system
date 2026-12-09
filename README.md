# CSPC Feedback & Suggestion System

A web system where Camarines Sur Polytechnic Colleges (CSPC) students send feedback, suggestions, complaints and commendations (optionally anonymous, with attachments) and track each ticket, and where administrators review, respond and report.

Live: https://cspcfeedback.site

## Stack
Node.js 18+ (Express 4, EJS) | MySQL 8 (mysql2, sessions in MySQL) | bcryptjs | multer | Brevo email API (Gmail SMTP fallback for local use)

## Features
- **Students:** register with a `@my.cspc.edu.ph` email + 6-digit emailed code, log in, reset password, submit feedback (up to 5 files, 30 MB each, optional anonymous), dashboard, My Submissions, Track Status, notifications, profile.
- **Administrators:** login with lockout after 5 failed tries, dashboard and charts, searchable/filterable feedback list, status + response, attachments, CSV report, notifications, profile, password recovery by emailed code.

## Run it locally
1. `git clone https://github.com/satuitomariaveramae/cspc-feedback-system.git && cd cspc-feedback-system`
2. `npm install`
3. Create an empty MySQL database and user (e.g. `CREATE DATABASE cspc_feedback CHARACTER SET utf8mb4;`).
4. `cp .env.example .env` and fill in the values (never commit `.env`).
5. `npm run db:setup` (creates the tables; the app also does this on start).
6. `npm start` and open http://localhost:3000. The first start creates the admin account (username `admin`) from `DEFAULT_ADMIN_EMAIL` / `DEFAULT_ADMIN_PASSWORD`.
7. `npm test` runs the automated unit tests (no database needed).

## Deploy (Render + MySQL)
Build command `npm install`, start command `npm start`. Set the variables in `.env.example` in the host dashboard with `NODE_ENV=production`; `PORT` is provided by the host. Use a hosted MySQL with TLS (the pool uses TLS in production).

## Project layout
`server.js` routes and middleware | `database/` pool, `schema.sql`, mailer | `lib/` name matching, programs, import parser | `views/` EJS pages | `public/` CSS, JS, images | `scripts/load_schema.js` | `tests/` unit tests | `deploy/` nginx example for the optional split-portal mode (`PUBLIC_URL` / `ADMIN_URL`).
