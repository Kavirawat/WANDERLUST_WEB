const Joi = require("joi");

module.exports.listingSchema = Joi.object({
  listing: Joi.object({
    title: Joi.string().required(),
    description: Joi.string().required(),
    location: Joi.string().required(),
    country: Joi.string().required(),
    price: Joi.number().min(0).required(),
    category: Joi.string()
      .valid(
        "Trending",
        "Rooms",
        "IconicCities",
        "Mountains",
        "Castles",
        "AmazingPools",
        "Camping",
        "Farms",
        "Arctic",
        "Domes",
        "boats"
      )
      .required(),
    amenities: Joi.alternatives()
      .try(Joi.array().items(Joi.string()), Joi.string())
      .optional(),
    image: Joi.string().allow("", null),
  }).required(),
});

module.exports.reviewSchema = Joi.object({
  review: Joi.object({
    rating: Joi.number().required().min(1).max(5),
    comment: Joi.string().required(),
  }).required(),
});

module.exports.bookingSchema = Joi.object({
  booking: Joi.object({
    checkIn: Joi.date().iso().required(),
    checkOut: Joi.date().iso().greater(Joi.ref("checkIn")).required(),
    guests: Joi.number().integer().min(1).max(16).required(),
    guestPhone: Joi.string().trim().max(30).allow("", null).optional(),
    paymentMethod: Joi.string()
      .valid("pay_at_hotel", "upi", "card")
      .default("pay_at_hotel")
      .optional(),
    upiId: Joi.string().trim().max(100).allow("", null).optional(),
    cardLast4: Joi.string().trim().max(8).allow("", null).optional(),
  }).required(),
});
