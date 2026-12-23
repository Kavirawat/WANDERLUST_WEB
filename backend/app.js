const path = require("path");

if (process.env.NODE_ENV !== "production") {
  require("dotenv").config({ path: path.join(__dirname, ".env") });
}

const express = require("express");
const app = express();
const mongoose = require("mongoose");
const methodoverride = require("method-override");
const ejsMate = require("ejs-mate");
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
const Listing = require("./models/listing.js");
const Notification = require("./models/notification.js");
const wrapAsync = require("./utils/wrapAsync.js");

const FRONTEND_DIR = path.join(__dirname, "../frontend");
const PORT = process.env.PORT || 8080;
const ASSET_VERSION = Date.now();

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

// ================== View Engine & Middleware ==================
app.set("view engine", "ejs");
app.set("views", path.join(FRONTEND_DIR, "views"));
app.engine("ejs", ejsMate);
app.use(
  express.static(path.join(FRONTEND_DIR, "public"), {
    maxAge: process.env.NODE_ENV === "production" ? "1d" : 0,
    etag: true,
  })
);
app.use(express.urlencoded({ extended: true }));
app.use(methodoverride("_method"));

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

const DEFAULT_LISTING_IMAGE =
  "https://images.unsplash.com/photo-1571003123894-1f0594d2b5d9?auto=format&fit=crop&w=1600&q=90";

function hdImageUrl(url, width = 1400) {
  if (!url || typeof url !== "string" || !url.trim()) {
    return DEFAULT_LISTING_IMAGE;
  }
  const trimmed = url.trim();
  if (
    trimmed.includes("images.unsplash.com") ||
    trimmed.includes("plus.unsplash.com")
  ) {
    try {
      const parsed = new URL(trimmed);
      parsed.searchParams.set("auto", "format");
      parsed.searchParams.set("fit", "crop");
      parsed.searchParams.set("w", String(width));
      parsed.searchParams.set("q", "90");
      return parsed.toString();
    } catch {
      return trimmed;
    }
  }
  // Keep Cloudinary URLs unmodified (only enforce https) so strict/signed URLs never break
  if (trimmed.startsWith("http://res.cloudinary.com/")) {
    return trimmed.replace("http://", "https://");
  }
  return trimmed;
}

// ================== Locals Middleware ==================
app.use(async (req, res, next) => {
  res.locals.success = req.flash("success");
  res.locals.error = req.flash("error");
  res.locals.currUser = req.user || null;
  res.locals.hdImageUrl = hdImageUrl;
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

// ================== Home Redirect ==================
app.get(
  "/",
  wrapAsync(async (req, res) => {
    res.redirect("/listings");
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
  console.log(`Server listening on http://localhost:${PORT}`);
});
