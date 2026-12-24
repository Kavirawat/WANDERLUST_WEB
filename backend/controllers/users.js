const User = require("../models/user.js");
const Booking = require("../models/booking.js");
const Listing = require("../models/listing.js");
const { publishListing } = require("./listings.js");
const crypto = require("crypto");
// const nodemailer = require("nodemailer");

// ======================== SAVED LISTINGS ==========================
module.exports.renderSavedListings = async (req, res) => {
  let savedIds = [];
  if (req.user) {
    const user = await User.findById(req.user._id).select("savedListings").lean();
    savedIds = user && Array.isArray(user.savedListings) ? user.savedListings : [];
  } else if (Array.isArray(req.session.savedListings)) {
    savedIds = req.session.savedListings;
  }

  const savedListings = savedIds.length
    ? await Listing.find({ _id: { $in: savedIds } })
    : [];

  return res.render("listings/saved.ejs", { savedListings });
};

module.exports.toggleSavedListing = async (req, res) => {
  const { id } = req.params;
  const listing = await Listing.findById(id).select("_id");
  if (!listing) {
    if (req.headers.accept && req.headers.accept.includes("application/json")) {
      return res.status(404).json({ ok: false, message: "Hotel not found" });
    }
    req.flash("error", "Hotel not found.");
    return res.redirect("/listings");
  }

  const idStr = String(listing._id);
  let isSaved = false;

  if (req.user) {
    const user = await User.findById(req.user._id);
    const list = (user.savedListings || []).map((item) => String(item));
    if (list.includes(idStr)) {
      user.savedListings = user.savedListings.filter((item) => String(item) !== idStr);
      isSaved = false;
    } else {
      user.savedListings.push(listing._id);
      isSaved = true;
    }
    await user.save();
  } else {
    if (!Array.isArray(req.session.savedListings)) {
      req.session.savedListings = [];
    }
    if (req.session.savedListings.includes(idStr)) {
      req.session.savedListings = req.session.savedListings.filter((item) => item !== idStr);
      isSaved = false;
    } else {
      req.session.savedListings.push(idStr);
      isSaved = true;
    }
  }

  if (req.headers.accept && req.headers.accept.includes("application/json")) {
    return res.json({ ok: true, saved: isSaved });
  }

  req.flash("success", isSaved ? "Saved to your list!" : "Removed from saved.");
  return res.redirect(req.get("Referrer") || "/saved");
};

// ======================== ACCOUNT ==========================
module.exports.renderAccountPage = async (req, res) => {
  let bookingCount = 0;
  let listingCount = 0;
  let receivedBookingCount = 0;
  let hiddenBookings = [];

  if (req.user) {
    const ownedListings = await Listing.find({ owner: req.user._id })
      .select("_id")
      .lean();
    const ownedIds = ownedListings.map((l) => l._id);
    listingCount = ownedIds.length;

    const hiddenOrConditions = [
      {
        user: req.user._id,
        status: { $in: ["confirmed", "cancelled"] },
        hiddenByGuest: true,
      },
    ];
    if (ownedIds.length) {
      hiddenOrConditions.push({
        listing: { $in: ownedIds },
        status: { $in: ["confirmed", "cancelled"] },
        hiddenByHost: true,
      });
    }

    [bookingCount, receivedBookingCount, hiddenBookings] = await Promise.all([
      Booking.countDocuments({
        user: req.user._id,
        status: { $in: ["pending", "confirmed"] },
      }),
      ownedIds.length
        ? Booking.countDocuments({
            listing: { $in: ownedIds },
            status: { $in: ["pending", "confirmed"] },
          })
        : Promise.resolve(0),
      Booking.find({ $or: hiddenOrConditions })
        .populate("listing", "title location country image")
        .sort({ updatedAt: -1 }),
    ]);
  }

  return res.render("users/account.ejs", {
    userProfile: req.user || null,
    bookingCount,
    listingCount,
    receivedBookingCount,
    hiddenBookings,
  });
};

module.exports.updateAccountProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      req.flash("error", "Account not found.");
      return res.redirect("/login");
    }

    const { fullName, email, phone } = req.body;
    if (typeof fullName === "string") user.fullName = fullName.trim();
    if (typeof email === "string" && email.trim()) {
      user.email = email.trim().toLowerCase();
    }
    if (typeof phone === "string") user.phone = phone.trim();

    if (req.file) {
      user.avatar = {
        url: req.file.path,
        filename: req.file.filename,
      };
    }

    await user.save();
    req.flash("success", "Profile updated!");
    return res.redirect("/account");
  } catch (err) {
    req.flash("error", err.message || "Could not update profile.");
    return res.redirect("/account");
  }
};

// ======================== SIGNUP ==========================
module.exports.renderSignUpForm = (req, res) => {
  res.render("users/signup.ejs");
};

module.exports.signUp = async (req, res, next) => {
  try {
    const pendingListing = req.session.pendingListing || null;
    const { username, email, password } = req.body;
    const newUser = new User({ username, email });
    const registeredUser = await User.register(newUser, password);
    req.login(registeredUser, async (err) => {
      if (err) return next(err);
      if (pendingListing && pendingListing.data) {
        try {
          const saved = await publishListing(
            pendingListing.data,
            pendingListing.image,
            registeredUser._id
          );
          delete req.session.pendingListing;
          req.flash("success", "Welcome to WanderLust! Your hotel is now live.");
          return res.redirect(`/listings/${saved._id}`);
        } catch (pubErr) {
          delete req.session.pendingListing;
          req.flash(
            "error",
            pubErr.message || "Account created, but could not publish hotel."
          );
          return res.redirect("/listings/new");
        }
      }
      req.flash("success", "Welcome to Wanderlust!");
      return res.redirect("/listings");
    });
  } catch (e) {
    req.flash("error", e.message);
    res.redirect("/signup");
  }
};

// ========================== LOGIN =========================
module.exports.renderLoginForm = (req, res) => {
  res.render("users/login.ejs");
};

module.exports.login = async (req, res) => {
  const pendingListing = res.locals.pendingListing || req.session.pendingListing;
  if (pendingListing && pendingListing.data) {
    try {
      const saved = await publishListing(
        pendingListing.data,
        pendingListing.image,
        req.user._id
      );
      delete req.session.pendingListing;
      req.flash("success", "Welcome back! Your hotel is now live.");
      return res.redirect(`/listings/${saved._id}`);
    } catch (pubErr) {
      delete req.session.pendingListing;
      req.flash(
        "error",
        pubErr.message || "Logged in, but could not publish hotel. Please try again."
      );
      return res.redirect("/listings/new");
    }
  }
  req.flash("success", "Welcome back!");
  const redirectUrl = res.locals.redirectUrl || "/listings";
  return res.redirect(redirectUrl);
};

// ========================== LOGOUT ========================
module.exports.logOut = (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    req.flash("success", "Logged out successfully");
    res.redirect("/listings");
  });
};

//===================== FORGOT PASSWORD =====================
module.exports.renderForgotForm = (req, res) => {
  res.render("users/forgot.ejs");
};

module.exports.sendResetMail = async (req, res) => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email });

    if (!user) {
      req.flash("error", "No account with that email.");
      return res.redirect("/forgot");
    }

    const token = crypto.randomBytes(32).toString("hex");
    user.resetPasswordToken = token;
    user.resetPasswordExpires = Date.now() + 3600000;
    await user.save();

    const publicOrigin = (
      process.env.FRONTEND_URL || `${req.protocol}://${req.get("host")}`
    ).replace(/\/+$/, "");
    const resetURL = `${publicOrigin}/reset/${token}`;

    const SibApiV3Sdk = require("sib-api-v3-sdk");
    let defaultClient = SibApiV3Sdk.ApiClient.instance;
    let apiKey = defaultClient.authentications["api-key"];
    apiKey.apiKey = process.env.EMAIL_PASS;

    const apiInstance = new SibApiV3Sdk.TransactionalEmailsApi();
    let sendSmtpEmail = new SibApiV3Sdk.SendSmtpEmail();

    sendSmtpEmail = {
      sender: { name: "Wanderlust", email: "kavirrawat896@gmail.com" },
      to: [{ email: user.email }],
      subject: "Wanderlust - Password Reset",
      htmlContent: `<p>Click here to reset: <a href="${resetURL}">${resetURL}</a></p>`,
    };

    await apiInstance.sendTransacEmail(sendSmtpEmail);

    req.flash("success", "Reset link sent to your email.");
    res.redirect("/login");
  } catch (err) {
    console.log("FULL ERROR DETAILS:", err.response ? err.response.text : err);
    req.flash(
      "error",
      "Failed to send email. Please check your Brevo settings.",
    );
    res.redirect("/forgot");
  }
};

//===================== RESET FORM (GET) ===================
module.exports.renderResetForm = async (req, res) => {
  const { token } = req.params;
  const user = await User.findOne({
    resetPasswordToken: token,
    resetPasswordExpires: { $gt: Date.now() },
  });

  if (!user) {
    req.flash("error", "Token invalid or expired");
    return res.redirect("/forgot");
  }
  res.render("users/reset-password.ejs", { token });
};

// ===================== RESET PASSWORD (POST) ==============
module.exports.resetPassword = async (req, res) => {
  try {
    const { token } = req.params;
    const { password } = req.body;

    const user = await User.findOne({
      resetPasswordToken: token,
      resetPasswordExpires: { $gt: Date.now() },
    });

    if (!user) {
      req.flash("error", "Token is invalid or expired.");
      return res.redirect("/forgot");
    }

    await user.setPassword(password);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();

    req.flash("success", "Password reset successful. Please log in.");
    res.redirect("/login");
  } catch (e) {
    req.flash("error", e.message);
    res.redirect("/forgot");
  }
};
