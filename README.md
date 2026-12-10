# MERN Real-Time Chat Application

Built using MongoDB, Express, React (Vite + Tailwind CSS), Node.js, and Socket.IO, with GitHub Actions CI/CD.

## Structure

- `backend/` — Express + Mongoose + JWT Auth + Socket.IO server (`http://localhost:5000`)
- `frontend/` — React + Vite + Tailwind CSS + Socket.IO client
- `vercel.json` / `frontend/vercel.json` — Vercel static frontend build & SPA rewrite config
- `render.yaml` — Render full-stack / backend Web Service blueprint
- `.github/workflows/ci-cd.yml` — Automated backend/frontend CI and production artifact/deploy pipeline

## Local Setup

1. Copy `backend/.env.example` to `backend/.env` and fill in `MONGO_URI` and `JWT_SECRET`.
2. Install dependencies:
   ```bash
   npm run install:all
   ```
3. Build the frontend:
   ```bash
   npm run build
   ```
4. Start the app:
   - **Production mode** (serves API + built frontend on `http://localhost:5000`):
     ```bash
     npm start
     ```
   - **Development mode** (two terminals):
     ```bash
     npm run dev:backend
     npm run dev:frontend
     ```

## Deploying to Production

> **Important for Vercel:** Vercel Serverless Functions do not support persistent Socket.IO WebSocket servers. Host the **backend** on a persistent Node host (like Render using `render.yaml`) and host the **frontend** on Vercel (or host both together on Render).

### Option A: Single-Service on Render (Backend + Frontend)
- Connect this repository to Render (`render.yaml` configures `npm run render-build` and `npm start`).
- Set `MONGO_URI` and `JWT_SECRET` in Render Environment Variables.

### Option B: Frontend on Vercel + Backend on Render
1. Deploy the backend on Render and copy its URL (e.g. `https://mern-chat-app.onrender.com`).
2. Import this repository in Vercel (works from repo root via `vercel.json`, or with Root Directory set to `frontend`).
3. Set Vercel Environment Variable:
   - `VITE_API_URL=https://mern-chat-app.onrender.com`
4. Set Render Environment Variable:
   - `CLIENT_URL=https://your-app.vercel.app`
