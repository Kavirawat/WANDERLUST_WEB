const express = require("express");
const router = express.Router();
const wrapAsync = require("../utils/wrapAsync.js");
const { isloggedIn } = require("../middleware.js");
const notificationController = require("../controllers/notifications.js");

router.get("/", wrapAsync(notificationController.renderNotifications));
router.get("/:id/open", isloggedIn, wrapAsync(notificationController.openNotification));
router.post("/read-all", isloggedIn, wrapAsync(notificationController.markAllRead));

module.exports = router;
