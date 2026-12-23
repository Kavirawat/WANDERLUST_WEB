const express = require("express");
const router = express.Router({ mergeParams: true });
const wrapAsync = require("../utils/wrapAsync.js");
const { isloggedIn, validateBooking } = require("../middleware.js");
const bookingController = require("../controllers/bookings.js");

router.get("/", wrapAsync(bookingController.indexBookings));

router.post(
  "/listings/:id",
  isloggedIn,
  validateBooking,
  wrapAsync(bookingController.createBooking)
);

router.patch(
  "/:bookingId/cancel",
  isloggedIn,
  wrapAsync(bookingController.cancelBooking)
);

module.exports = router;
