const express = require("express");
const router = express.Router();

const {
  getOpenOpenings,
  getOpeningBySlug,
  getAllOpenings,
  getOpeningById,
  createOpening,
  updateOpening,
  updateOpeningStatus,
  deleteOpening,
} = require("../controllers/openingController");

// Use your existing admin authentication middleware here

/* ---------- Public (website) ---------- */
router.get("/", getOpenOpenings);
router.get("/public/:slug", getOpeningBySlug);

/* ---------- Admin (login required) ---------- */
// Fixed paths must stay above "/:id"
router.get("/admin/all", getAllOpenings);
router.get("/admin/:id", getOpeningById);

router.post("/", createOpening);
router.put("/:id", updateOpening);
router.patch("/:id/status", updateOpeningStatus);
router.delete("/:id", deleteOpening);

module.exports = router;

// In server.js:
// app.use("/api/openings", require("./routes/openingRoutes"));