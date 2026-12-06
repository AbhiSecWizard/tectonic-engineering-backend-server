require("dotenv").config();

const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");

const connectDb = require("./src/config/db");

// ==========================================
// ROUTE IMPORTS
// ==========================================

const authRoutes = require("./src/routes/auth.routes");
const staffRoutes = require("./src/routes/staff.routes");
const userRoutes = require("./src/routes/user.routes");
const auditLogRoutes = require("./src/routes/auditLog.routes");

const projectRoutes = require("./src/routes/project.route");
const blogRoutes = require("./src/routes/blog.routes");
const clientRoutes = require("./src/routes/client.route");
const galleryRoutes = require("./src/routes/gallery.routes");
const teamRoutes = require("./src/routes/team.routes");
const openingRoutes = require("./src/routes/openingRoutes");
const applicationRoutes = require("./src/routes/applicationRoutes");

// ==========================================
// APP CONFIGURATION
// ==========================================

const app = express();
const PORT = process.env.PORT || 3000;

app.disable("x-powered-by");

// Needed behind a host or proxy (Render, Railway, Nginx, Vercel), so the rate
// limiter sees each visitor's real IP instead of the proxy's IP.
app.set("trust proxy", 1);

// ==========================================
// MIDDLEWARES
// ==========================================

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.use(
  cors({
    origin: [
      "http://localhost:5173",
      "https://tectonic-engineering-admin.vercel.app",
      "https://tectonifrontend.vercel.app",
    ],
    credentials: true,
  })
);

// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Tectonic backend server is running.",
  });
});

// ==========================================
// API ROUTES
// ==========================================

// Admin: login, staff and activity logs
app.use("/api/admin", authRoutes);
app.use("/api/admin/users", staffRoutes);
app.use("/api/admin/users", userRoutes);
app.use("/api/admin/activity-logs", auditLogRoutes);

// Website content
app.use("/api/projects", projectRoutes);
app.use("/api/blogs", blogRoutes);
app.use("/api/clients", clientRoutes);
app.use("/api/gallery", galleryRoutes);
app.use("/api/team", teamRoutes);

// Careers
app.use("/api/openings", openingRoutes);
app.use("/api/applications", applicationRoutes);

// ==========================================
// NOT FOUND AND ERROR HANDLERS (keep these last)
// ==========================================

app.use((req, res) => {
  res.status(404).json({ success: false, message: "Route not found" });
});

app.use((error, req, res, next) => {
  console.error("Unhandled error:", error);
  res.status(error.status || 500).json({
    success: false,
    message: error.status ? error.message : "Server error",
  });
});

// ==========================================
// START SERVER AFTER DATABASE CONNECTION
// ==========================================

const startServer = async () => {
  try {
    await connectDb();

    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

startServer();