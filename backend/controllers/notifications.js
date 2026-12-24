const Notification = require("../models/notification");
const User = require("../models/user");

module.exports.notifyAllUsersForNewHotel = async (hotel, creatorId) => {
  try {
    const [creator, otherUsers] = await Promise.all([
      User.findById(creatorId).select("username fullName").lean(),
      User.find({ _id: { $ne: creatorId } }).select("_id").lean(),
    ]);

    if (!otherUsers || otherUsers.length === 0) return;

    const creatorName = creator
      ? creator.fullName || "@" + creator.username
      : "A host";
    const place = [hotel.location, hotel.country].filter(Boolean).join(", ");
    const message = place
      ? `${creatorName} added a new hotel "${hotel.title}" in ${place}.`
      : `${creatorName} added a new hotel "${hotel.title}".`;

    const docs = otherUsers.map((u) => ({
      recipient: u._id,
      sender: creatorId,
      type: "new_hotel",
      title: "New Hotel Added",
      message,
      link: `/listings/${hotel._id}`,
      isRead: false,
    }));

    await Notification.insertMany(docs, { ordered: false });
  } catch (err) {
    console.log("Notification broadcast error:", err.message);
  }
};

module.exports.notifyOwnerForNewBooking = async (booking, hotel, guestUser) => {
  try {
    if (!hotel || !hotel.owner) return;

    const guestName = guestUser
      ? guestUser.fullName || "@" + guestUser.username
      : "A guest";
    const checkInStr = new Date(booking.checkIn).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
    });
    const checkOutStr = new Date(booking.checkOut).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
    });

    await Notification.create({
      recipient: hotel.owner,
      sender: guestUser ? guestUser._id : undefined,
      type: "new_booking",
      title: "New Booking Request",
      message: `${guestName} requested "${hotel.title}" (${checkInStr} – ${checkOutStr}, ${booking.nights} ${booking.nights === 1 ? "night" : "nights"}, ₹${booking.totalPrice.toLocaleString("en-IN")}). Accept to confirm.`,
      link: "/bookings?view=host",
      isRead: false,
    });
  } catch (err) {
    console.log("Owner booking notification error:", err.message);
  }
};

module.exports.notifyGuestForAcceptedBooking = async (
  booking,
  hotel,
  ownerUser
) => {
  try {
    if (!booking || !booking.user || !hotel) return;

    const ownerName = ownerUser
      ? ownerUser.fullName || "@" + ownerUser.username
      : "The host";
    const checkInStr = new Date(booking.checkIn).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
    });
    const checkOutStr = new Date(booking.checkOut).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
    });

    await Notification.create({
      recipient: booking.user,
      sender: ownerUser ? ownerUser._id : undefined,
      type: "booking_confirmed",
      title: "Booking Confirmed",
      message: `${ownerName} accepted your booking for "${hotel.title}" (${checkInStr} – ${checkOutStr}). You can now call the host from My Bookings.`,
      link: "/bookings",
      isRead: false,
    });
  } catch (err) {
    console.log("Guest confirmation notification error:", err.message);
  }
};

module.exports.renderNotifications = async (req, res) => {
  if (!req.isAuthenticated || !req.isAuthenticated()) {
    return res.render("users/notifications.ejs", {
      notifications: [],
      isGuest: true,
    });
  }

  const notifications = await Notification.find({ recipient: req.user._id })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  return res.render("users/notifications.ejs", {
    notifications,
    isGuest: false,
  });
};

module.exports.openNotification = async (req, res) => {
  const { id } = req.params;
  const notification = await Notification.findOne({
    _id: id,
    recipient: req.user._id,
  });

  if (!notification) {
    return res.redirect("/notifications");
  }

  if (!notification.isRead) {
    notification.isRead = true;
    await notification.save();
  }

  return res.redirect(notification.link || "/listings");
};

module.exports.markAllRead = async (req, res) => {
  await Notification.updateMany(
    { recipient: req.user._id, isRead: false },
    { $set: { isRead: true } }
  );
  req.flash("success", "All notifications marked as read.");
  return res.redirect("/notifications");
};
