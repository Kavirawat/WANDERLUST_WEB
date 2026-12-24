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

// Lightweight backend readiness probe used by the branded skeleton loader
app.get("/api-wake", (req, res) => {
  const isHttpsBackend = parsedBackend.protocol === "https:";
  const transport = isHttpsBackend ? https : http;
  const targetUrl = new URL("/health", BACKEND_URL);

  const probe = transport.request(
    {
      protocol: targetUrl.protocol,
      hostname: targetUrl.hostname,
      port: targetUrl.port || (isHttpsBackend ? 443 : 80),
      method: "GET",
      path: "/health",
      headers: {
        accept: "application/json",
        "x-frontend-bridge": "1",
        host: targetUrl.host,
      },
      timeout: 8000,
    },
    (probeRes) => {
      const ct = String(probeRes.headers["content-type"] || "");
      probeRes.resume();
      const ready =
        probeRes.statusCode === 200 && ct.includes("application/json");
      return res.status(200).json({ ready });
    }
  );

  probe.on("timeout", () => probe.destroy());
  probe.on("error", () => {
    if (!res.headersSent) res.status(200).json({ ready: false });
  });
  probe.end();
});

function setFallbackLocals(req, res) {
  res.locals.success = [];
  res.locals.error = [];
  res.locals.currUser = null;
  res.locals.hdImageUrl = hdImageUrl;
  res.locals.assetVersion = ASSET_VERSION;
  res.locals.currentPath = req.path;
  res.locals.currentCategory = "";
  res.locals.savedIds = [];
  res.locals.unreadNotifications = 0;
  res.locals.mapToken = process.env.MAP_TOKEN || "";
}

// Bridge all dynamic pages, forms, uploads, auth & JSON calls to standalone Backend API
app.use((req, res) => {
  const isHttpsBackend = parsedBackend.protocol === "https:";
  const transport = isHttpsBackend ? https : http;
  const targetUrl = new URL(req.originalUrl || "/", BACKEND_URL);
  const isHttpsClient =
    req.secure || req.get("x-forwarded-proto") === "https";
  const isBrowserPageGet =
    req.method === "GET" &&
    !req.get("x-requested-with") &&
    String(req.headers.accept || "").includes("text/html");

  const forwardHeaders = {
    "x-frontend-bridge": "1",
    // Always request JSON from backend so Render NEVER returns its HTML waking splash screen
    accept: `${VIEW_PAYLOAD_CONTENT_TYPE}, application/json;q=0.9`,
    "x-forwarded-for": req.ip || "",
    "x-forwarded-proto": isHttpsClient ? "https" : "http",
    host: targetUrl.host,
  };

  const passThroughHeaders = [
    "cookie",
    "accept-language",
    "content-type",
    "content-length",
    "x-requested-with",
    "x-live-action",
    "user-agent",
  ];

  for (const key of passThroughHeaders) {
    if (req.headers[key] !== undefined) {
      forwardHeaders[key] = req.headers[key];
    }
  }

  let settled = false;
  let coldStartTimer = null;

  // On GET browser navigation, if backend is cold-starting (>5s), show branded WanderLust skeleton immediately
  if (isBrowserPageGet) {
    coldStartTimer = setTimeout(() => {
      if (settled || res.headersSent) return;
      settled = true;
      setFallbackLocals(req, res);
      res.status(200).render("loading.ejs");
    }, 5500);
  }

  const proxyReq = transport.request(
    {
      protocol: targetUrl.protocol,
      hostname: targetUrl.hostname,
      port: targetUrl.port || (isHttpsBackend ? 443 : 80),
      method: req.method,
      path: targetUrl.pathname + targetUrl.search,
      headers: forwardHeaders,
      timeout: 55000,
    },
    (proxyRes) => {
      if (coldStartTimer) clearTimeout(coldStartTimer);
      if (settled || res.headersSent) {
        proxyRes.resume();
        return;
      }

      const statusCode = proxyRes.statusCode || 200;
      const contentType = String(proxyRes.headers["content-type"] || "");

      // Never leak Render's HTML waking/gateway interstitial page to frontend users
      if (contentType.includes("text/html")) {
        settled = true;
        proxyRes.resume();
        setFallbackLocals(req, res);
        if (isBrowserPageGet) {
          return res.status(200).render("loading.ejs");
        }
        return res.status(503).json({
          ok: false,
          message: "Backend server is waking up. Please retry in a few seconds.",
        });
      }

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
        settled = true;
        let loc = proxyRes.headers.location;
        if (loc.startsWith(BACKEND_URL)) {
          loc = loc.slice(BACKEND_URL.length) || "/";
        }
        proxyRes.resume();
        return res.redirect(statusCode, loc);
      }

      // Backend returned a structured EJS view payload -> render locally with exact frontend design
      if (contentType.includes(VIEW_PAYLOAD_CONTENT_TYPE)) {
        const chunks = [];
        proxyRes.on("data", (chunk) => chunks.push(chunk));
        proxyRes.on("end", () => {
          if (settled || res.headersSent) return;
          settled = true;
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
            setFallbackLocals(req, res);
            return res.status(502).render("error.ejs", {
              message: "Unable to load page data from backend. Please try again.",
            });
          }
        });
        return;
      }

      // Non-view responses (e.g. POST /saved/:id JSON) -> stream directly
      settled = true;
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
    if (coldStartTimer) clearTimeout(coldStartTimer);
    console.error("Backend bridge error:", err.message);
    if (settled || res.headersSent) return;
    settled = true;

    setFallbackLocals(req, res);
    if (isBrowserPageGet) {
      return res.status(200).render("loading.ejs");
    }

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
