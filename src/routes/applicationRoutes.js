const express = require("express");
const rateLimit = require("express-rate-limit");
const router = express.Router();

const {
  submitApplication,
  getApplicationStats,
  getApplications,
  getApplicationById,
  downloadCv,
  updateStatus,
  addNote,
  deleteApplication,
} = require("../controllers/applicationController");

const uploadCv = require("../middlewares/uploadCv");
// Use your existing admin authentication middleware here


// At most 5 applications per hour from one connection.
// Behind a proxy or host (Render, Railway, Nginx), also add app.set("trust proxy", 1) in server.js.
const applyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 100, // 5 krna hai 
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many applications from this connection. Please try again later.",
  },
});

/* ---------- Public (website) ---------- */
// The limiter runs first, so spam is stopped before any file is read
router.post("/", applyLimiter, uploadCv, submitApplication);

/* ---------- Admin (login required) ---------- */

router.get("/admin/stats", getApplicationStats);
router.get("/admin/all", getApplications);
router.get("/admin/:id", getApplicationById);
router.get("/admin/:id/cv", downloadCv);
router.patch("/admin/:id/status", updateStatus);
router.post("/admin/:id/notes", addNote);
router.delete("/admin/:id", deleteApplication);

module.exports = router;

// In server.js:
// app.use("/api/applications", require("./routes/applicationRoutes"));