const Listing = require("../models/listing");
const Booking = require("../models/booking");
const { notifyAllUsersForNewHotel } = require("./notifications");
const maptilerClient = require("@maptiler/client");
const mapToken = process.env.MAP_TOKEN;
maptilerClient.config.apiKey = mapToken;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseBudgetFilter(budget) {
  if (!budget || typeof budget !== "string") return null;
  const parts = budget.split("-");
  if (parts.length !== 2) return null;
  const min = parts[0] ? Number(parts[0]) : null;
  const max = parts[1] ? Number(parts[1]) : null;
  const range = {};
  if (min !== null && !Number.isNaN(min)) range.$gte = min;
  if (max !== null && !Number.isNaN(max)) range.$lte = max;
  return Object.keys(range).length > 0 ? range : null;
}

module.exports.index = async (req, res) => {
  const { category = "", city = "", q = "", budget = "", tab = "all" } = req.query;
  const filter = {};

  const effectiveCategory =
    category || (tab === "Rooms" || tab === "Trending" ? tab : "");
  if (effectiveCategory) {
    filter.category = effectiveCategory;
  }

  if (city && city.trim()) {
    filter.location = {
      $regex: `^${escapeRegex(city.trim())}$`,
      $options: "i",
    };
  }

  if (q && q.trim()) {
    const safeQuery = escapeRegex(q.trim());
    filter.$or = [
      { title: { $regex: safeQuery, $options: "i" } },
      { description: { $regex: safeQuery, $options: "i" } },
      { location: { $regex: safeQuery, $options: "i" } },
      { country: { $regex: safeQuery, $options: "i" } },
    ];
  }

  const priceRange = parseBudgetFilter(budget);
  if (priceRange) {
    filter.price = priceRange;
  }

  const [allListings, cities] = await Promise.all([
    Listing.find(filter),
    Listing.aggregate([
      { $match: { location: { $exists: true, $ne: "" } } },
      {
        $project: {
          cleanLocation: { $trim: { input: "$location" } },
          lowerLocation: { $toLower: { $trim: { input: "$location" } } },
          imageUrl: "$image.url",
        },
      },
      { $match: { cleanLocation: { $ne: "" } } },
      {
        $group: {
          _id: "$lowerLocation",
          name: { $first: "$cleanLocation" },
          count: { $sum: 1 },
          imageUrl: { $first: "$imageUrl" },
        },
      },
      { $sort: { count: -1, name: 1 } },
      { $limit: 12 },
      {
        $project: {
          _id: 0,
          name: 1,
          count: 1,
          imageUrl: 1,
        },
      },
    ]),
  ]);

  res.render("listings/index.ejs", {
    allListings,
    cities,
    activeCategory: effectiveCategory,
    filters: {
      q: q.trim(),
      city: city.trim(),
      budget,
      category: effectiveCategory,
      tab,
    },
  });
};

module.exports.allListingsPage = async (req, res) => {
  const { sort = "" } = req.query;
  let sortOption = {};
  if (sort === "price_asc") sortOption = { price: 1 };
  else if (sort === "price_desc") sortOption = { price: -1 };

  const allListings = await Listing.find({}).sort(sortOption);
  return res.render("listings/all.ejs", { allListings, activeSort: sort });
};

module.exports.renderNewForm = (req, res) => {
  res.render("listings/new.ejs");
};

module.exports.showListing = async (req, res) => {
  const { id } = req.params;
  const listing = await Listing.findById(id)
    .populate({
      path: "reviews",
      populate: {
        path: "author",
      },
    })
    .populate("owner");
  if (!listing) {
    req.flash("error", "Hotel you requested for does not exist!");
    return res.redirect("/listings");
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const isOwner =
    req.user && listing.owner && listing.owner._id.equals(req.user._id);

  const [upcomingBookings, ownerBookings] = await Promise.all([
    Booking.find({
      listing: listing._id,
      status: { $in: ["pending", "confirmed"] },
      checkOut: { $gt: today },
    })
      .select("checkIn checkOut")
      .sort({ checkIn: 1 })
      .lean(),
    isOwner
      ? Booking.find({ listing: listing._id })
          .populate("user", "username email fullName phone")
          .sort({ createdAt: -1 })
      : Promise.resolve([]),
  ]);

  return res.render("listings/show.ejs", {
    listing,
    upcomingBookings,
    ownerBookings,
  });
};

async function publishListing(listingData, imageObj, ownerId) {
  let geometry = { type: "Point", coordinates: [0, 0] };
  try {
    const result = await maptilerClient.geocoding.forward(
      listingData.location,
      { limit: 1 }
    );
    if (result.features && result.features.length > 0) {
      geometry = result.features[0].geometry;
    }
  } catch (err) {
    // Keep fallback coordinates if geocoding fails
  }

  const normalizedData = { ...listingData };
  if (typeof normalizedData.amenities === "string") {
    normalizedData.amenities = [normalizedData.amenities];
  } else if (!Array.isArray(normalizedData.amenities)) {
    normalizedData.amenities = [];
  }

  const newListing = new Listing(normalizedData);
  newListing.owner = ownerId;
  if (imageObj && imageObj.url) {
    newListing.image = imageObj;
  }
  newListing.geometry = geometry;
  const saved = await newListing.save();
  await notifyAllUsersForNewHotel(saved, ownerId);
  return saved;
}

module.exports.publishListing = publishListing;

module.exports.createListing = async (req, res) => {
  const imageObj = req.file
    ? { url: req.file.path, filename: req.file.filename }
    : null;

  if (!req.isAuthenticated || !req.isAuthenticated()) {
    req.session.pendingListing = {
      data: req.body.listing,
      image: imageObj,
    };
    req.flash("success", "Log in or sign up to publish your hotel.");
    return res.redirect("/login");
  }

  const saved = await publishListing(req.body.listing, imageObj, req.user._id);
  req.flash("success", "New Hotel Created!");
  return res.redirect(`/listings/${saved._id}`);
};

module.exports.renderEditForm = async (req, res) => {
  const { id } = req.params;
  const listing = await Listing.findById(id);
  if (!listing) {
    req.flash("error", "Hotel you requested for does not exist!");
    return res.redirect("/listings");
  }
  const originalImageUrl =
    listing.image && listing.image.url ? listing.image.url : "";
  res.render("listings/edit.ejs", { listing, originalImageUrl });
};

module.exports.updateListing = async (req, res) => {
  const { id } = req.params;
  const listing = await Listing.findByIdAndUpdate(id, { ...req.body.listing });
  if (listing && typeof req.file !== "undefined") {
    listing.image = {
      url: req.file.path,
      filename: req.file.filename,
    };
    await listing.save();
  }
  req.flash("success", "Hotel Updated!");
  res.redirect(`/listings/${id}`);
};

module.exports.destroyListing = async (req, res) => {
  const { id } = req.params;
  await Listing.findByIdAndDelete(id);
  req.flash("success", "Hotel Deleted!");
  res.redirect("/listings");
};
