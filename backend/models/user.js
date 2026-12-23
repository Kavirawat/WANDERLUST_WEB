const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const passportLocalMongoose = require("passport-local-mongoose");

const userSchema = new Schema({
  email: {
    type: String,
    required: true,
    unique: true, // Recommended for reset lookups
    lowercase: true,
  },
  fullName: {
    type: String,
    trim: true,
    default: "",
  },
  phone: {
    type: String,
    trim: true,
    default: "",
  },
  avatar: {
    url: { type: String, default: "" },
    filename: { type: String, default: "" },
  },
  savedListings: [
    {
      type: Schema.Types.ObjectId,
      ref: "Listing",
    },
  ],
  resetPasswordToken: {
    type: String,
    default: null,
    index: true, // Faster lookup when user clicks the reset link
  },
  resetPasswordExpires: {
    type: Date,
    default: null,
  },
});
userSchema.plugin(passportLocalMongoose);

module.exports = mongoose.model("User", userSchema);
