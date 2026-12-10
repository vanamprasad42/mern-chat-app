# MERN Real-Time Chat Application

Built using MongoDB, Express, React (Vite + Tailwind CSS), Node.js, and Socket.IO, with GitHub Actions CI/CD.

## Structure

- `backend/` — Express + Mongoose + JWT Auth + Socket.IO server (`http://localhost:5000`)
- `frontend/` — React + Vite + Tailwind CSS + Socket.IO client
- `.github/workflows/ci-cd.yml` — Automated backend/frontend CI and production artifact/deploy pipeline

## Setup

1. Copy `backend/.env.example` to `backend/.env` and fill in your `MONGO_URI` and `JWT_SECRET`.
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

## CI/CD

- **CI (`backend-ci`, `frontend-ci`)**: Runs on every push/PR to `main` — installs dependencies via `npm ci`, checks backend JS syntax, builds `frontend/dist`, and uploads the build artifact.
- **CD (`cd-deploy`)**: Runs on pushes to `main` — packages a production release artifact (`mern-chat-app-release`) and optionally triggers `RENDER_DEPLOY_HOOK_URL` if configured in GitHub Repository Secrets.
