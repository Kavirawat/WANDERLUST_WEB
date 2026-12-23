const path = require("path");
const http = require("http");
const https = require("https");

if (process.env.NODE_ENV !== "production") {
  require("dotenv").config({ path: path.join(__dirname, ".env") });
}

const express = require("express");
require("ejs");
const ejsMate = require("ejs-mate");

const app = express();
const PORT = process.env.PORT || 3000;
const ASSET_VERSION = Date.now();
const VIEW_PAYLOAD_CONTENT_TYPE = "application/vnd.wanderlust-view+json";
const DEFAULT_BACKEND_URL = "https://wanderlust-backend-coim.onrender.com";

function normalizeBackendUrl(raw) {
  let val = String(raw || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/\/+$/, "");
  if (!val) return DEFAULT_BACKEND_URL;
  if (!/^https?:\/\//i.test(val)) {
    val = "https://" + val;
  }
  try {
    new URL(val);
    return val;
  } catch {
    console.warn("Invalid BACKEND_URL provided, falling back to default:", raw);
    return DEFAULT_BACKEND_URL;
  }
}

const BACKEND_URL = normalizeBackendUrl(process.env.BACKEND_URL);
const parsedBackend = new URL(BACKEND_URL);

app.set("trust proxy", 1);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.engine("ejs", ejsMate);

app.use(
  express.static(path.join(__dirname, "public"), {
    maxAge: process.env.NODE_ENV === "production" ? "1d" : 0,
    etag: true,
  })
);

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
  if (trimmed.startsWith("http://res.cloudinary.com/")) {
    return trimmed.replace("http://", "https://");
  }
  return trimmed;
}

function normalizeSetCookies(rawCookies, isHttpsRequest) {
  if (!rawCookies) return [];
  const list = Array.isArray(rawCookies) ? rawCookies : [rawCookies];
  return list.map((cookieStr) => {
    let cleaned = cookieStr.replace(/;\s*Domain=[^;]+/gi, "");
    if (!isHttpsRequest) {
      cleaned = cleaned.replace(/;\s*Secure/gi, "");
    }
    return cleaned;
  });
}

// Fast liveness checks for Render (never block startup on backend cold start)
app.head("/", (req, res) => {
  res.sendStatus(200);
});

app.get("/health", (req, res) => {
  res.status(200).json({
    ok: true,
    service: "wanderlust-frontend",
    backendUrl: BACKEND_URL,
  });
});

// Bridge all dynamic pages, forms, uploads, auth & JSON calls to standalone Backend API
app.use((req, res) => {
  const isHttpsBackend = parsedBackend.protocol === "https:";
  const transport = isHttpsBackend ? https : http;
  const targetUrl = new URL(req.originalUrl || "/", BACKEND_URL);
  const isHttpsClient =
    req.secure || req.get("x-forwarded-proto") === "https";

  const forwardHeaders = {
    "x-frontend-bridge": "1",
    "x-forwarded-for": req.ip || "",
    "x-forwarded-proto": isHttpsClient ? "https" : "http",
    host: targetUrl.host,
  };

  const passThroughHeaders = [
    "cookie",
    "accept",
    "accept-language",
    "content-type",
    "content-length",
    "x-requested-with",
    "user-agent",
  ];

  for (const key of passThroughHeaders) {
    if (req.headers[key] !== undefined) {
      forwardHeaders[key] = req.headers[key];
    }
  }

  const proxyReq = transport.request(
    {
      protocol: targetUrl.protocol,
      hostname: targetUrl.hostname,
      port: targetUrl.port || (isHttpsBackend ? 443 : 80),
      method: req.method,
      path: targetUrl.pathname + targetUrl.search,
      headers: forwardHeaders,
      timeout: 60000,
    },
    (proxyRes) => {
      const statusCode = proxyRes.statusCode || 200;
      const setCookies = normalizeSetCookies(
        proxyRes.headers["set-cookie"],
        isHttpsClient
      );
      if (setCookies.length > 0) {
        res.setHeader("Set-Cookie", setCookies);
      }

      // Forward redirects while keeping browser on frontend origin
      if (
        statusCode >= 300 &&
        statusCode < 400 &&
        proxyRes.headers.location
      ) {
        let loc = proxyRes.headers.location;
        if (loc.startsWith(BACKEND_URL)) {
          loc = loc.slice(BACKEND_URL.length) || "/";
        }
        proxyRes.resume();
        return res.redirect(statusCode, loc);
      }

      const contentType = String(proxyRes.headers["content-type"] || "");

      // Backend returned a structured EJS view payload -> render locally with exact frontend design
      if (contentType.includes(VIEW_PAYLOAD_CONTENT_TYPE)) {
        const chunks = [];
        proxyRes.on("data", (chunk) => chunks.push(chunk));
        proxyRes.on("end", () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            const locals = payload.locals || {};

            res.locals.success = locals.success || [];
            res.locals.error = locals.error || [];
            res.locals.currUser = locals.currUser || null;
            res.locals.hdImageUrl = hdImageUrl;
            res.locals.assetVersion = ASSET_VERSION;
            res.locals.currentPath = locals.currentPath || req.path;
            res.locals.currentCategory =
              locals.currentCategory || req.query.category || "";
            res.locals.savedIds = Array.isArray(locals.savedIds)
              ? locals.savedIds
              : [];
            res.locals.unreadNotifications =
              Number(locals.unreadNotifications) || 0;
            res.locals.mapToken = locals.mapToken || process.env.MAP_TOKEN || "";

            return res
              .status(statusCode)
              .render(payload.view, payload.data || {});
          } catch (parseErr) {
            console.error("Failed to render backend view payload:", parseErr);
            res.locals.success = [];
            res.locals.error = [];
            res.locals.currUser = null;
            res.locals.hdImageUrl = hdImageUrl;
            res.locals.assetVersion = ASSET_VERSION;
            res.locals.currentPath = req.path;
            res.locals.currentCategory = "";
            res.locals.savedIds = [];
            res.locals.unreadNotifications = 0;
            return res.status(502).render("error.ejs", {
              message: "Unable to load page data from backend. Please try again.",
            });
          }
        });
        return;
      }

      // Non-view responses (e.g. POST /saved/:id JSON) -> stream directly
      if (contentType) {
        res.setHeader("Content-Type", contentType);
      }
      res.status(statusCode);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on("timeout", () => {
    proxyReq.destroy(new Error("Backend request timed out"));
  });

  proxyReq.on("error", (err) => {
    console.error("Backend bridge error:", err.message);
    if (res.headersSent) return;

    res.locals.success = [];
    res.locals.error = [];
    res.locals.currUser = null;
    res.locals.hdImageUrl = hdImageUrl;
    res.locals.assetVersion = ASSET_VERSION;
    res.locals.currentPath = req.path;
    res.locals.currentCategory = "";
    res.locals.savedIds = [];
    res.locals.unreadNotifications = 0;

    res.status(503).render("error.ejs", {
      message:
        "Backend server is starting up or temporarily unreachable. Please refresh in a few seconds.",
    });
  });

  // Stream request body (works seamlessly for URL-encoded forms, JSON, and multipart photo uploads)
  if (req.method !== "GET" && req.method !== "HEAD") {
    req.pipe(proxyReq);
  } else {
    proxyReq.end();
  }
});

if (!process.env.VERCEL) {
  app.listen(PORT, "0.0.0.0", () => {
    console.log(
      `WanderLust Frontend listening on http://0.0.0.0:${PORT} (Backend: ${BACKEND_URL})`
    );
  });
}

module.exports = app;
