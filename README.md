# WanderLust

A full-stack hotel booking web application built with Node.js, Express, MongoDB, EJS, Cloudinary, and MapTiler, architected as two independently deployable services (`backend/` and `frontend/`).

## Tech Stack

- **Backend** — Node.js, Express 5, Mongoose, Passport (Local), Multer, Cloudinary, Brevo, Joi
- **Frontend** — Standalone Express + EJS (`ejs-mate`) UI server, Bootstrap 5, Font Awesome, MapTiler SDK
- **Database** — MongoDB Atlas / Local MongoDB

## Project Structure

```text
WANDERLUST_WEB/
├── backend/
│   ├── controllers/      # Route handlers for hotels, bookings, notifications, reviews, and users
│   ├── init/             # Sample seed data and initializer
│   ├── models/           # Mongoose schemas (Listing, Booking, Notification, Review, User)
│   ├── routes/           # Express routers
│   ├── utils/            # Error handling helpers
│   ├── .env              # Backend secrets (gitignored)
│   ├── .env.example      # Backend environment variable template
│   ├── app.js            # Standalone Express Backend API entry point
│   ├── cloudConfig.js    # Cloudinary upload storage configuration
│   ├── middleware.js     # Auth, ownership, and Joi validation middleware
│   ├── package.json      # Backend dependencies and scripts
│   └── schema.js         # Joi validation schemas
├── frontend/
│   ├── public/           # Static CSS, client-side JS, and images
│   ├── views/            # EJS templates, layouts, and includes
│   ├── .env              # Frontend config (gitignored)
│   ├── .env.example      # Frontend environment variable template
│   ├── package.json      # Frontend dependencies and scripts
│   └── server.js         # Standalone Frontend server connecting to BACKEND_URL
├── .gitignore
└── package.json          # Root convenience scripts
```

## Getting Started

**Prerequisites** — Node.js 20+ and a MongoDB connection string (or local MongoDB).

1. Install dependencies for both services:
   ```bash
   npm run install:backend
   npm run install:frontend
   ```

2. Configure environment variables:
   - Copy `backend/.env.example` to `backend/.env` and fill in your credentials.
   - Copy `frontend/.env.example` to `frontend/.env` (`BACKEND_URL=http://127.0.0.1:8080`).

3. Start both servers in two separate terminals:
   ```bash
   npm run dev:backend
   ```
   ```bash
   npm run dev:frontend
   ```

Open `http://localhost:3000` in your browser (Backend API runs on `http://localhost:8080`).

## Environment Variables

**Backend (`backend/.env`)**

- **PORT** — Backend port (default: `8080`)
- **NODE_ENV** — `development` or `production`
- **FRONTEND_URL** — Live frontend URL (used for CORS and password reset links)
- **ATLASDB_URL** — MongoDB Atlas connection string
- **SESSION_SECRET** — Secret key for Express sessions
- **CLOUD_NAME** — Cloudinary cloud name
- **CLOUD_API_KEY** — Cloudinary API key
- **CLOUD_API_SECRET** — Cloudinary API secret
- **MAP_TOKEN** — MapTiler API key for maps and geocoding
- **EMAIL_USER** — Brevo SMTP username
- **EMAIL_PASS** — Brevo API key

---

**Frontend (`frontend/.env`)**

- **PORT** — Frontend port (default: `3000`)
- **NODE_ENV** — `development` or `production`
- **BACKEND_URL** — Deployed Backend API URL (e.g. `https://wanderlust-backend.onrender.com`)

## Deployment on Render

Deploy `backend/` and `frontend/` as two separate Web Services from the same GitHub repository:

- **Backend Web Service** — Root Directory: `backend`, Build Command: `npm install`, Start Command: `npm start`, Health Check Path: `/health`
- **Frontend Web Service** — Root Directory: `frontend`, Build Command: `npm install`, Start Command: `npm start`, Health Check Path: `/health`, Env: `NODE_ENV=production`, `BACKEND_URL=https://<backend-service>.onrender.com`
- **Sync Backend CORS / Reset URL** — Once Frontend is live, set `FRONTEND_URL=https://<frontend-service>.onrender.com` in Backend Environment Variables.

## Scripts

- **`npm run start:backend`** — Runs `node app.js` inside `backend/`
- **`npm run start:frontend`** — Runs `node server.js` inside `frontend/`
- **`npm run dev:backend`** — Runs `nodemon app.js` inside `backend/`
- **`npm run dev:frontend`** — Runs `nodemon server.js` inside `frontend/`
- **`npm run seed`** — Seeds sample hotels via `backend/init/index.js`
- **`npm run install:backend`** — Installs dependencies inside `backend/`
- **`npm run install:frontend`** — Installs dependencies inside `frontend/`
