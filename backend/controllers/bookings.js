const Booking = require("../models/booking");
const Listing = require("../models/listing");
const User = require("../models/user");
const {
  notifyOwnerForNewBooking,
  notifyGuestForAcceptedBooking,
} = require("./notifications");

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const GST_RATE = 0.18;

function wantsJson(req) {
  return (
    req.get("x-requested-with") === "XMLHttpRequest" ||
    req.get("x-live-action") === "1"
  );
}

module.exports.createBooking = async (req, res) => {
  const { id } = req.params;
  const listing = await Listing.findById(id);

  if (!listing) {
    req.flash("error", "Hotel you tried to book does not exist!");
    return res.redirect("/listings");
  }

  const { checkIn, checkOut, guests, guestPhone, paymentMethod } =
    req.body.booking;
  const checkInDate = new Date(checkIn);
  const checkOutDate = new Date(checkOut);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (
    Number.isNaN(checkInDate.getTime()) ||
    Number.isNaN(checkOutDate.getTime())
  ) {
    req.flash("error", "Please select valid check-in and check-out dates.");
    return res.redirect(`/listings/${id}`);
  }

  if (checkInDate < today) {
    req.flash("error", "Check-in date cannot be in the past.");
    return res.redirect(`/listings/${id}`);
  }

  if (checkOutDate <= checkInDate) {
    req.flash("error", "Check-out date must be after the check-in date.");
    return res.redirect(`/listings/${id}`);
  }

  const conflictingBooking = await Booking.findOne({
    listing: listing._id,
    status: { $in: ["pending", "confirmed"] },
    checkIn: { $lt: checkOutDate },
    checkOut: { $gt: checkInDate },
  });

  if (conflictingBooking) {
    req.flash(
      "error",
      "Those dates are already reserved. Please select different dates."
    );
    return res.redirect(`/listings/${id}`);
  }

  const nights = Math.round((checkOutDate - checkInDate) / MS_PER_DAY);
  const pricePerNight = Number(listing.price) || 0;
  const baseTotal = nights * pricePerNight;
  const taxAmount = Math.round(baseTotal * GST_RATE);
  const totalPrice = baseTotal + taxAmount;
  const normalizedPhone = String(guestPhone || req.user.phone || "").trim();

  if (normalizedPhone && !req.user.phone) {
    await User.findByIdAndUpdate(req.user._id, {
      $set: { phone: normalizedPhone },
    });
  }

  const normalizedMethod = ["upi", "card", "pay_at_hotel"].includes(paymentMethod)
    ? paymentMethod
    : "pay_at_hotel";
  const paymentStatus =
    normalizedMethod === "pay_at_hotel" ? "pay_at_hotel" : "paid";
  const refSuffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  const paymentRef =
    normalizedMethod === "upi"
      ? `WL-UPI-${refSuffix}`
      : normalizedMethod === "card"
      ? `WL-CARD-${refSuffix}`
      : "";

  const booking = new Booking({
    listing: listing._id,
    user: req.user._id,
    checkIn: checkInDate,
    checkOut: checkOutDate,
    guests: Number(guests),
    nights,
    pricePerNight,
    taxAmount,
    totalPrice,
    guestPhone: normalizedPhone,
    paymentMethod: normalizedMethod,
    paymentStatus,
    paymentRef,
    status: "pending",
  });

  await booking.save();
  await notifyOwnerForNewBooking(booking, listing, req.user);
  const payNote =
    paymentStatus === "paid"
      ? `Payment received (${paymentRef}). `
      : "Pay at hotel selected. ";
  req.flash(
    "success",
    `${payNote}Booking request sent for ${listing.title} (${nights} ${
      nights === 1 ? "night" : "nights"
    }). Waiting for host approval.`
  );
  return res.redirect("/bookings");
};

module.exports.indexBookings = async (req, res) => {
  const activeView = req.query.view === "host" ? "host" : "trips";

  if (!req.isAuthenticated || !req.isAuthenticated()) {
    req.session.redirectUrl = "/bookings";
    const bookings = await Booking.find({
      status: { $in: ["pending", "confirmed"] },
    })
      .populate({
        path: "listing",
        populate: { path: "owner", select: "username fullName phone" },
      })
      .sort({ createdAt: -1 })
      .limit(10);

    return res.render("bookings/index.ejs", {
      bookings,
      receivedBookings: [],
      hasOwnedListings: false,
      activeView: "trips",
      isGuestPreview: true,
    });
  }

  const ownedListings = await Listing.find({ owner: req.user._id })
    .select("_id")
    .lean();
  const ownedIds = ownedListings.map((item) => item._id);

  const [bookings, receivedBookings] = await Promise.all([
    Booking.find({ user: req.user._id, hiddenByGuest: { $ne: true } })
      .populate({
        path: "listing",
        populate: { path: "owner", select: "username email fullName phone" },
      })
      .sort({ createdAt: -1 }),
    ownedIds.length
      ? Booking.find({
          listing: { $in: ownedIds },
          hiddenByHost: { $ne: true },
        })
          .populate("listing")
          .populate("user", "username email fullName phone")
          .sort({ createdAt: -1 })
      : Promise.resolve([]),
  ]);

  return res.render("bookings/index.ejs", {
    bookings,
    receivedBookings,
    hasOwnedListings: ownedIds.length > 0,
    activeView,
    isGuestPreview: false,
  });
};

module.exports.liveBookings = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (!req.isAuthenticated || !req.isAuthenticated()) {
    return res.status(200).json({ ok: true, authenticated: false, items: [] });
  }

  const view = req.query.view === "host" ? "host" : "trips";
  const listingId = (req.query.listingId || "").trim();

  if (listingId) {
    const listing = await Listing.findById(listingId).select("_id owner").lean();
    if (!listing || !listing.owner || String(listing.owner) !== String(req.user._id)) {
      return res.status(200).json({ ok: true, authenticated: true, items: [] });
    }
    const list = await Booking.find({ listing: listing._id })
      .populate("user", "username fullName phone")
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({
      ok: true,
      authenticated: true,
      count: list.length,
      items: list.map((b) => ({
        id: String(b._id),
        status: b.status,
        phone: (b.guestPhone || (b.user && b.user.phone) || "").trim(),
        contactName: b.user ? b.user.fullName || "@" + b.user.username : "Guest",
      })),
    });
  }

  if (view === "host") {
    const ownedListings = await Listing.find({ owner: req.user._id })
      .select("_id")
      .lean();
    const ownedIds = ownedListings.map((item) => item._id);
    const list = ownedIds.length
      ? await Booking.find({
          listing: { $in: ownedIds },
          hiddenByHost: { $ne: true },
        })
          .populate("user", "username fullName phone")
          .sort({ createdAt: -1 })
          .lean()
      : [];

    return res.status(200).json({
      ok: true,
      authenticated: true,
      count: list.length,
      items: list.map((b) => ({
        id: String(b._id),
        status: b.status,
        phone: (b.guestPhone || (b.user && b.user.phone) || "").trim(),
        contactName: b.user ? b.user.fullName || "@" + b.user.username : "Guest",
      })),
    });
  }

  const list = await Booking.find({
    user: req.user._id,
    hiddenByGuest: { $ne: true },
  })
    .populate({
      path: "listing",
      populate: { path: "owner", select: "username fullName phone" },
    })
    .sort({ createdAt: -1 })
    .lean();

  return res.status(200).json({
    ok: true,
    authenticated: true,
    count: list.length,
    items: list.map((b) => {
      const host = b.listing && b.listing.owner ? b.listing.owner : null;
      return {
        id: String(b._id),
        status: b.status,
        phone: host && host.phone ? String(host.phone).trim() : "",
        contactName: host ? host.fullName || "@" + host.username : "Host",
      };
    }),
  });
};

module.exports.acceptBooking = async (req, res) => {
  const { bookingId } = req.params;
  const booking = await Booking.findById(bookingId)
    .populate("listing")
    .populate("user", "username email fullName phone");

  if (!booking) {
    if (wantsJson(req)) {
      return res.status(404).json({ ok: false, message: "Booking not found." });
    }
    req.flash("error", "Booking not found.");
    return res.redirect("/bookings?view=host");
  }

  const isListingOwner =
    booking.listing &&
    booking.listing.owner &&
    booking.listing.owner.equals(req.user._id);

  if (!isListingOwner) {
    if (wantsJson(req)) {
      return res.status(403).json({
        ok: false,
        message: "Only the hotel owner can accept this booking.",
      });
    }
    req.flash("error", "Only the hotel owner can accept this booking.");
    return res.redirect("/bookings");
  }

  if (booking.status === "cancelled") {
    if (wantsJson(req)) {
      return res.status(400).json({
        ok: false,
        message: "This booking was already cancelled by the guest.",
      });
    }
    req.flash("error", "This booking was already cancelled by the guest.");
    return res.redirect(req.get("Referrer") || "/bookings?view=host");
  }

  booking.status = "confirmed";
  await booking.save();
  await notifyGuestForAcceptedBooking(booking, booking.listing, req.user);

  const guestPhone = (
    booking.guestPhone ||
    (booking.user && booking.user.phone) ||
    ""
  ).trim();

  if (wantsJson(req)) {
    return res.status(200).json({
      ok: true,
      booking: {
        id: String(booking._id),
        status: booking.status,
        phone: guestPhone,
      },
    });
  }

  req.flash("success", "Booking accepted and confirmed!");
  return res.redirect(req.get("Referrer") || "/bookings?view=host");
};

module.exports.cancelBooking = async (req, res) => {
  const { bookingId } = req.params;
  const booking = await Booking.findById(bookingId).populate("listing");

  if (!booking) {
    if (wantsJson(req)) {
      return res.status(404).json({ ok: false, message: "Booking not found." });
    }
    req.flash("error", "Booking not found.");
    return res.redirect("/bookings");
  }

  // Only the guest who made the booking can cancel it (owners cannot cancel guest bookings)
  const isGuestOwner = booking.user && booking.user.equals(req.user._id);

  if (!isGuestOwner) {
    if (wantsJson(req)) {
      return res.status(403).json({
        ok: false,
        message: "Only the guest who booked can cancel this booking.",
      });
    }
    req.flash("error", "Only the guest who booked can cancel this booking.");
    return res.redirect("/bookings");
  }

  // Confirmed bookings can no longer be cancelled
  if (booking.status === "confirmed") {
    if (wantsJson(req)) {
      return res.status(400).json({
        ok: false,
        message: "Confirmed bookings cannot be cancelled.",
      });
    }
    req.flash("error", "Confirmed bookings cannot be cancelled.");
    return res.redirect("/bookings");
  }

  booking.status = "cancelled";
  await booking.save();

  if (wantsJson(req)) {
    return res.status(200).json({
      ok: true,
      booking: { id: String(booking._id), status: "cancelled" },
    });
  }

  req.flash("success", "Booking cancelled.");
  return res.redirect(req.get("Referrer") || "/bookings");
};

module.exports.hideBooking = async (req, res) => {
  const { bookingId } = req.params;
  const booking = await Booking.findById(bookingId).populate("listing");

  if (!booking) {
    if (wantsJson(req)) {
      return res.status(404).json({ ok: false, message: "Booking not found." });
    }
    req.flash("error", "Booking not found.");
    return res.redirect("/bookings");
  }

  if (booking.status !== "cancelled" && booking.status !== "confirmed") {
    if (wantsJson(req)) {
      return res.status(400).json({
        ok: false,
        message: "Only confirmed or cancelled bookings can be hidden.",
      });
    }
    req.flash("error", "Only confirmed or cancelled bookings can be hidden.");
    return res.redirect("/bookings");
  }

  const isGuestOwner = booking.user && booking.user.equals(req.user._id);
  const isListingOwner =
    booking.listing &&
    booking.listing.owner &&
    booking.listing.owner.equals(req.user._id);

  if (!isGuestOwner && !isListingOwner) {
    if (wantsJson(req)) {
      return res.status(403).json({
        ok: false,
        message: "You do not have permission to hide this booking.",
      });
    }
    req.flash("error", "You do not have permission to hide this booking.");
    return res.redirect("/bookings");
  }

  const requestedRole = req.query.role || (req.body && req.body.role) || "";
  if (requestedRole === "host" && isListingOwner) {
    booking.hiddenByHost = true;
  } else if (requestedRole === "guest" && isGuestOwner) {
    booking.hiddenByGuest = true;
  } else {
    if (isGuestOwner) booking.hiddenByGuest = true;
    if (isListingOwner) booking.hiddenByHost = true;
  }

  await booking.save();

  if (wantsJson(req)) {
    return res.status(200).json({ ok: true, id: String(booking._id) });
  }

  req.flash("success", "Cancelled booking hidden. Unhide anytime from Account Settings.");
  return res.redirect(req.get("Referrer") || "/bookings");
};

module.exports.unhideBooking = async (req, res) => {
  const { bookingId } = req.params;
  const booking = await Booking.findById(bookingId).populate("listing");

  if (!booking) {
    if (wantsJson(req)) {
      return res.status(404).json({ ok: false, message: "Booking not found." });
    }
    req.flash("error", "Booking not found.");
    return res.redirect("/account");
  }

  const isGuestOwner = booking.user && booking.user.equals(req.user._id);
  const isListingOwner =
    booking.listing &&
    booking.listing.owner &&
    booking.listing.owner.equals(req.user._id);

  if (!isGuestOwner && !isListingOwner) {
    if (wantsJson(req)) {
      return res.status(403).json({
        ok: false,
        message: "You do not have permission to unhide this booking.",
      });
    }
    req.flash("error", "You do not have permission to unhide this booking.");
    return res.redirect("/account");
  }

  if (isGuestOwner) booking.hiddenByGuest = false;
  if (isListingOwner) booking.hiddenByHost = false;
  await booking.save();

  if (wantsJson(req)) {
    return res.status(200).json({ ok: true, id: String(booking._id) });
  }

  req.flash("success", "Booking restored to your bookings list.");
  return res.redirect("/bookings");
};
