const path = require("path");

if (process.env.NODE_ENV !== "production") {
  require("dotenv").config({ path: path.join(__dirname, ".env") });
}

const express = require("express");
const app = express();
const mongoose = require("mongoose");
const methodoverride = require("method-override");
const ExpressError = require("./utils/ExpressError.js");
const session = require("express-session");
const flash = require("connect-flash");
const passport = require("passport");
const LocalStrategy = require("passport-local");
const User = require("./models/user.js");
const MongoStore = require("connect-mongo");

const listingRouter = require("./routes/listing.js");
const reviewRouter = require("./routes/review.js");
const userRouter = require("./routes/user.js");
const bookingRouter = require("./routes/booking.js");
const notificationRouter = require("./routes/notification.js");
const Notification = require("./models/notification.js");
const wrapAsync = require("./utils/wrapAsync.js");

const PORT = process.env.PORT || 8080;
const ASSET_VERSION = Date.now();
const VIEW_PAYLOAD_CONTENT_TYPE = "application/vnd.wanderlust-view+json";

// Trust Render / reverse-proxy headers so protocol & cookies work cleanly in production
app.set("trust proxy", 1);

// ================== DB URL ==================
const dbUrl = process.env.ATLASDB_URL || "mongodb://127.0.0.1:27017/wanderlust";

// ================== Connect Mongoose ==================
main()
  .then(() => {
    console.log("Connected to DB");
  })
  .catch((err) => {
    console.log("DB connection error:", err);
  });

async function main() {
  await mongoose.connect(dbUrl);
}

// ================== CORS & Parsing Middleware ==================
app.use((req, res, next) => {
  const allowedOrigin = (process.env.FRONTEND_URL || "").replace(/\/+$/, "");
  const origin = req.headers.origin;
  if (origin && (!allowedOrigin || origin === allowedOrigin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET,POST,PUT,PATCH,DELETE,OPTIONS"
    );
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type,Accept,Authorization,X-Requested-With,X-Frontend-Bridge"
    );
  }
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  return next();
});

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(methodoverride("_method"));

// ================== Health Check (Render / Uptime) ==================
app.get("/health", (req, res) => {
  res.status(200).json({
    ok: true,
    service: "wanderlust-backend",
    dbConnected: mongoose.connection.readyState === 1,
  });
});

// ================== Session Store ==================
const store = MongoStore.create({
  mongoUrl: dbUrl,
  collectionName: "sessions",
});

store.on("error", (err) => {
  console.log("ERROR IN MONGO SESSION STORE", err);
});

const sessionConfig = {
  store,
  secret:
    process.env.SESSION_SECRET ||
    process.env.SECRET ||
    "thisshouldbeabettersecret",
  resave: false,
  saveUninitialized: true,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    expires: Date.now() + 1000 * 60 * 60 * 24 * 7,
    maxAge: 1000 * 60 * 60 * 24 * 7,
  },
};

app.use(session(sessionConfig));
app.use(flash());

// ================== Passport ==================
app.use(passport.initialize());
app.use(passport.session());
passport.use(new LocalStrategy(User.authenticate()));
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

// ================== Serializer for Decoupled Frontend Bridge ==================
function serializeForView(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString();
  if (
    value instanceof mongoose.Types.ObjectId ||
    value._bsontype === "ObjectId" ||
    value._bsontype === "ObjectID"
  ) {
    return String(value);
  }
  if (seen.has(value)) return undefined;
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => serializeForView(item, seen));
  }

  let plain = value;
  if (typeof value.toObject === "function") {
    plain = value.toObject({ virtuals: true });
    if (plain && plain._id && !plain.id) {
      plain.id = String(plain._id);
    }
  }

  const out = {};
  for (const [k, v] of Object.entries(plain)) {
    if (k === "salt" || k === "hash" || k === "__v") continue;
    out[k] = serializeForView(v, seen);
  }
  if (out._id && !out.id) {
    out.id = String(out._id);
  }
  return out;
}

// Intercept res.render so backend stays 100% decoupled from frontend views/static files
app.use((req, res, next) => {
  res.render = function renderAsApiPayload(view, options = {}) {
    const safeLocals = {
      success: res.locals.success || [],
      error: res.locals.error || [],
      currUser: serializeForView(res.locals.currUser || null),
      assetVersion: res.locals.assetVersion || ASSET_VERSION,
      currentPath: res.locals.currentPath || req.path,
      currentCategory: res.locals.currentCategory || "",
      savedIds: Array.isArray(res.locals.savedIds) ? res.locals.savedIds : [],
      unreadNotifications: Number(res.locals.unreadNotifications) || 0,
      mapToken: process.env.MAP_TOKEN || "",
    };

    const payload = {
      ok: res.statusCode < 400,
      view,
      data: serializeForView(options || {}),
      locals: safeLocals,
    };

    if (req.get("x-frontend-bridge") === "1") {
      res.setHeader("Content-Type", VIEW_PAYLOAD_CONTENT_TYPE + "; charset=utf-8");
      return res.send(JSON.stringify(payload));
    }

    return res.json(payload);
  };
  next();
});

// ================== Locals Middleware ==================
app.use(async (req, res, next) => {
  res.locals.success = req.flash("success");
  res.locals.error = req.flash("error");
  res.locals.currUser = req.user || null;
  res.locals.assetVersion = ASSET_VERSION;
  res.locals.currentPath = req.path;
  res.locals.currentCategory = req.query.category || "";
  const userSaved =
    req.user && Array.isArray(req.user.savedListings)
      ? req.user.savedListings.map((id) => String(id))
      : [];
  const sessionSaved = Array.isArray(req.session && req.session.savedListings)
    ? req.session.savedListings.map((id) => String(id))
    : [];
  res.locals.savedIds = req.user ? userSaved : sessionSaved;
  try {
    res.locals.unreadNotifications = req.user
      ? await Notification.countDocuments({
          recipient: req.user._id,
          isRead: false,
        })
      : 0;
  } catch (err) {
    res.locals.unreadNotifications = 0;
  }
  next();
});

// ================== Root Route ==================
app.get(
  "/",
  wrapAsync(async (req, res) => {
    if (req.get("x-frontend-bridge") === "1") {
      return res.redirect("/listings");
    }
    return res.json({
      ok: true,
      service: "wanderlust-backend",
      message: "WanderLust Backend API is running.",
      health: "/health",
      frontendUrl: process.env.FRONTEND_URL || null,
    });
  })
);

// ================== Search Filter ==================
app.get("/search", (req, res) => {
  const query = (req.query.q || "").trim();
  if (!query) {
    return res.redirect("/listings");
  }
  return res.redirect(`/listings?q=${encodeURIComponent(query)}`);
});

// ================== Routers ==================
app.use("/listings", listingRouter);
app.use("/listings/:id/reviews", reviewRouter);
app.use("/bookings", bookingRouter);
app.use("/notifications", notificationRouter);
app.use("/", userRouter);

// ================== 404 Handler ==================
app.all(/.*/, (req, res, next) => {
  next(new ExpressError(404, "Page Not Found"));
});

// ================== Error Handling Middleware ==================
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }
  const { statusCode = 500, message = "Something Went Wrong" } = err;
  return res.status(statusCode).render("error.ejs", { message });
});

app.listen(PORT, () => {
  console.log(`WanderLust Backend API listening on http://localhost:${PORT}`);
});
