# Ficusia Hub

Animation Creator Portfolio & Career Directory. React + Vite frontend, Node/Express backend (no database server needed: data is stored in `data/db.json`, uploads in `data/uploads/`).

## Features
- Public: browse works, creators, jobs (no login). Login needed only to like / comment / report.
- Creator: register, log in, upload works, project experience, profile (photo, CV), badge requests, change password.
- Admin: **no public registration**. The admin account is created on first start (see below). Manage jobs, verify badges, edit/deactivate/reset/delete creators, moderate reports, change own email/password.
- Real accounts: passwords hashed (scrypt), sessions in HttpOnly cookies (stay logged in after refresh), login rate-limit, server-side permission checks, validated uploads.

## Run locally
    npm install
    npm run build
    npm start                # http://localhost:3000

On the first start the console prints the admin login (email + a generated password, shown once).
To choose your own: `ADMIN_EMAIL=you@mail.com ADMIN_PASSWORD='something-long' npm start` (first start only).

Development with hot reload (two terminals):

    npm run server           # API on :3000
    npm run dev              # website on :5173 (proxies /api and /uploads)

## Before going live
1. Set `SEED_DEMO=false` **before the first start** for a clean site (demo creators/jobs/comments are fake). Already started? Delete `data/` and start again.
2. Set your own `ADMIN_EMAIL` / `ADMIN_PASSWORD` (see `.env.example`). Change it later under Admin → My Account.
3. Demo/seeded creators (e.g. Riki Oktav) have **no password**: Admin → Creator Data → Edit → *Reset password* gives a temporary one to hand over.
4. Use HTTPS (Render, Railway, Fly, or Nginx + Let's Encrypt). The session cookie becomes `Secure` automatically behind HTTPS.

## Hosting
This is a Node server, so use a host that runs Node (not Netlify/GitHub Pages static hosting).
- Build command: `npm install && npm run build` · Start command: `npm start`
- **Attach a persistent disk/volume and set `DATA_DIR` to it** (e.g. `/data`). Without it, free tiers with ephemeral disks lose all accounts and uploads on every redeploy.
- Docker: `docker build -t ficusia-hub .` then `docker run -p 3000:3000 -v ficusia-data:/data -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e SEED_DEMO=false ficusia-hub`
- Back up the whole `DATA_DIR` regularly (`db.json` + `uploads/`).

## Notes
- The site must be served from the domain root (e.g. `https://example.com/`), not a sub-folder.
- "Forgot password" is handled by an admin (no email server configured).
- Single-server design with a JSON file: fine for a campus-sized community. For many thousands of users, move `db.json` to a real database.
