const express = require("express");
const router = express.Router({ mergeParams: true });
const wrapAsync = require("../utils/wrapAsync.js");
const { isloggedIn, validateBooking } = require("../middleware.js");
const bookingController = require("../controllers/bookings.js");

router.get("/", wrapAsync(bookingController.indexBookings));
router.get("/live", wrapAsync(bookingController.liveBookings));

router.post(
  "/listings/:id",
  isloggedIn,
  validateBooking,
  wrapAsync(bookingController.createBooking)
);

router.patch(
  "/:bookingId/accept",
  isloggedIn,
  wrapAsync(bookingController.acceptBooking)
);

router.patch(
  "/:bookingId/cancel",
  isloggedIn,
  wrapAsync(bookingController.cancelBooking)
);

router.patch(
  "/:bookingId/hide",
  isloggedIn,
  wrapAsync(bookingController.hideBooking)
);

router.patch(
  "/:bookingId/unhide",
  isloggedIn,
  wrapAsync(bookingController.unhideBooking)
);

module.exports = router;
