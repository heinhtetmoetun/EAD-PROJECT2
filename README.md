# Discord-like MVP (HYAN ENTERPRISE)

## Repo Structure
- apps/api: Node/Express + Socket.IO + WebRTC signaling
- apps/web: Minimal Vite React frontend
- docker: local/prod compose files
- infra: diagrams/cost/notes

## Golden Rule
Frontend reads backend URL from env only:
- VITE_API_BASE_URL=...

## API Contract (Frozen)
REST
- GET /api/rooms/:id/messages?limit=50
- POST /api/messages

Socket.IO
- joinRoom
- message:send
- message:new

WebRTC Signaling
- webrtc:offer
- webrtc:answer
- webrtc:ice

## How to Run Locally (Docker)
1) Start backend + Postgres
- docker compose -f docker/docker-compose.local.yml up -d --build
- docker compose -f docker/docker-compose.local.yml exec api node src/db/migrate.js

2) Run frontend
- cd apps/web
- npm install
- npm run dev
