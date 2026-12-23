const Booking = require("../models/booking");
const Listing = require("../models/listing");
const { notifyOwnerForNewBooking } = require("./notifications");

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const GST_RATE = 0.18;

module.exports.createBooking = async (req, res) => {
  const { id } = req.params;
  const listing = await Listing.findById(id);

  if (!listing) {
    req.flash("error", "Hotel you tried to book does not exist!");
    return res.redirect("/listings");
  }

  const { checkIn, checkOut, guests } = req.body.booking;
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
    status: "confirmed",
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
    status: "confirmed",
  });

  await booking.save();
  await notifyOwnerForNewBooking(booking, listing, req.user);
  req.flash(
    "success",
    `Booking confirmed for ${listing.title} (${nights} ${
      nights === 1 ? "night" : "nights"
    })!`
  );
  return res.redirect("/bookings");
};

module.exports.indexBookings = async (req, res) => {
  const activeView = req.query.view === "host" ? "host" : "trips";

  if (!req.isAuthenticated || !req.isAuthenticated()) {
    req.session.redirectUrl = "/bookings";
    const bookings = await Booking.find({ status: "confirmed" })
      .populate("listing")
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
    Booking.find({ user: req.user._id })
      .populate("listing")
      .sort({ createdAt: -1 }),
    ownedIds.length
      ? Booking.find({ listing: { $in: ownedIds } })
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

module.exports.cancelBooking = async (req, res) => {
  const { bookingId } = req.params;
  const booking = await Booking.findById(bookingId).populate("listing");

  if (!booking) {
    req.flash("error", "Booking not found.");
    return res.redirect("/bookings");
  }

  const isGuestOwner = booking.user && booking.user.equals(req.user._id);
  const isListingOwner =
    booking.listing &&
    booking.listing.owner &&
    booking.listing.owner.equals(req.user._id);

  if (!isGuestOwner && !isListingOwner) {
    req.flash("error", "You do not have permission to cancel this booking.");
    return res.redirect("/bookings");
  }

  booking.status = "cancelled";
  await booking.save();

  req.flash("success", "Booking cancelled.");
  return res.redirect(req.get("Referrer") || "/bookings");
};
