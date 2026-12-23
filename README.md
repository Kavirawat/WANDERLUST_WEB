# WanderLust

A full-stack travel listing web application built with Node.js, Express, MongoDB, EJS, Cloudinary, and MapTiler, structured into separate `backend/` and `frontend/` directories.

## Tech Stack

- **Backend** — Node.js, Express 5, Mongoose, Passport (Local), Multer, Cloudinary, Joi
- **Frontend** — EJS (`ejs-mate`), Bootstrap 5, Font Awesome, MapTiler SDK
- **Database** — MongoDB Atlas / Local MongoDB

## Project Structure

```text
WANDERLUST_WEB/
├── backend/
│   ├── controllers/      # Route handlers for listings, reviews, and users
│   ├── init/             # Sample seed data and initializer
│   ├── models/           # Mongoose schemas (Listing, Review, User)
│   ├── routes/           # Express routers
│   ├── utils/            # Error handling helpers
│   ├── .env              # Local environment secrets (gitignored)
│   ├── .env.example      # Environment variable template
│   ├── app.js            # Express entry point
│   ├── cloudConfig.js    # Cloudinary upload storage configuration
│   ├── middleware.js     # Auth, ownership, and Joi validation middleware
│   ├── package.json      # Backend dependencies and scripts
│   └── schema.js         # Joi validation schemas
├── frontend/
│   ├── public/           # Static CSS, client-side JS, and images
│   └── views/            # EJS templates, layouts, and includes
├── .gitignore
└── package.json          # Root convenience scripts
```

## Getting Started

**Prerequisites** — Node.js 22+ and a MongoDB connection string (or local MongoDB).

1. Install backend dependencies:
   ```bash
   npm run install:backend
   ```

2. Configure environment variables by copying `backend/.env.example` to `backend/.env` and filling in your values.

3. Start the server from the project root:
   ```bash
   npm start
   ```
   Or run with auto-reload during development:
   ```bash
   npm run dev
   ```

Open `http://localhost:8080` in your browser.

## Environment Variables

Store all variables in `backend/.env`:

- **PORT** — Server port (default: `8080`)
- **ATLASDB_URL** — MongoDB Atlas connection string (falls back to `mongodb://127.0.0.1:27017/wanderlust`)
- **SESSION_SECRET** — Secret key for Express sessions (also reads `SECRET`)
- **CLOUD_NAME** — Cloudinary cloud name
- **CLOUD_API_KEY** — Cloudinary API key
- **CLOUD_API_SECRET** — Cloudinary API secret
- **MAP_TOKEN** — MapTiler API key for maps and geocoding
- **EMAIL_PASS** — Brevo API key for password reset emails
- **FRONTEND_URL** — Base URL of the app (default: `http://localhost:8080`)

## Scripts

- **`npm start`** — Runs `node app.js` inside `backend/`
- **`npm run dev`** — Runs `nodemon app.js` inside `backend/`
- **`npm run seed`** — Seeds sample listings via `backend/init/index.js`
- **`npm run install:backend`** — Installs dependencies inside `backend/`
