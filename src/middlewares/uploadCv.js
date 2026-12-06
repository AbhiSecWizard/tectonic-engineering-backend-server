const multer = require("multer");

const MAX_SIZE = 5 * 1024 * 1024; // 5 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SIZE, files: 1 },
  fileFilter: (req, file, cb) => {
    const isPdf =
      file.mimetype === "application/pdf" && /\.pdf$/i.test(file.originalname);

    if (isPdf) return cb(null, true);
    cb(new Error("Please upload your CV as a PDF file"));
  },
});

// Accepts one PDF in the "cv" field and returns a clean 400 on errors.
// The controller also checks the real file content, not just the name.
module.exports = (req, res, next) => {
  upload.single("cv")(req, res, (error) => {
    if (!error) return next();

    const message =
      error.code === "LIMIT_FILE_SIZE"
        ? "Your CV must be 5 MB or smaller"
        : error.code === "LIMIT_UNEXPECTED_FILE" || error.code === "LIMIT_FILE_COUNT"
        ? "Please attach only one CV file"
        : error.message;

    res.status(400).json({ success: false, message });
  });
};
