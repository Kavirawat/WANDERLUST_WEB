const express = require("express");
const router = express.Router({ mergeParams: true });
const wrapAsync = require("../utils/wrapAsync.js");
const { isloggedIn, isOwner, validateListing } = require("../middleware.js");
const listingController = require("../controllers/listings.js");
const multer = require("multer");

// Use memoryStorage so we can compute SHA-256 hash and reject duplicates BEFORE uploading to Cloudinary
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

router
  .route("/")
  .get(wrapAsync(listingController.index))
  .post(
    upload.single("listing[image]"),
    validateListing,
    wrapAsync(listingController.createListing)
  );

//============================================ All Stays Route ===========================
router.get("/all", wrapAsync(listingController.allListingsPage));

//============================================ New Route =================================
router.get("/new", listingController.renderNewForm);

router
  .route("/:id")
  .delete(isloggedIn, isOwner, wrapAsync(listingController.destroyListing))
  .put(
    isloggedIn,
    isOwner,
    upload.single("listing[image]"),
    validateListing,
    wrapAsync(listingController.updateListing)
  )
  .get(wrapAsync(listingController.showListing));

//=========================================== Edit Route ===================================
router.get(
  "/:id/edit",
  isloggedIn,
  isOwner,
  wrapAsync(listingController.renderEditForm)
);

module.exports = router;
