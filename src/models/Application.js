const mongoose = require("mongoose");

const STATUSES = ["new", "shortlisted", "interview", "rejected", "hired"];

const NOTICE_PERIODS = [
  "Immediate",
  "15 days",
  "30 days",
  "45 days",
  "60 days",
  "90 days",
  "More than 90 days",
];

const EMAIL_REGEX = /^\S+@\S+\.\S+$/;
const PHONE_REGEX = /^[+]?[0-9\s-]{10,15}$/;

// The CV file. It is stored privately in Cloudinary. Only the publicId is kept
// here, and an admin downloads the file through the server.
const cvSchema = new mongoose.Schema(
  {
    publicId: { type: String, required: true },
    originalName: { type: String, required: true, trim: true, maxlength: 150 },
    size: { type: Number, required: true, min: 1 },
    mimeType: { type: String, default: "application/pdf" },
  },
  { _id: false }
);

// Internal notes written by the team in the CRM
const noteSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    author: { type: String, trim: true, default: "Admin" },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

const applicationSchema = new mongoose.Schema(
  {
    // The job applied for. Empty for a general application.
    opening: { type: mongoose.Schema.Types.ObjectId, ref: "Opening", index: true },

    // Copy of the job title, so it stays correct if the opening is renamed or deleted
    openingTitle: { type: String, required: true, trim: true, maxlength: 120 },

    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      trim: true,
      lowercase: true,
      maxlength: 150,
      match: [EMAIL_REGEX, "Enter a valid email address"],
    },
    phone: {
      type: String,
      required: [true, "Phone number is required"],
      trim: true,
      match: [PHONE_REGEX, "Enter a valid phone number"],
    },
    city: { type: String, trim: true, maxlength: 80 },

    experienceYears: {
      type: Number,
      required: [true, "Years of experience is required"],
      min: 0,
      max: 60,
    },
    noticePeriod: { type: String, enum: NOTICE_PERIODS },
    linkedin: { type: String, trim: true, maxlength: 200 },
    message: { type: String, trim: true, maxlength: 1000 },

    cv: { type: cvSchema, required: [true, "CV is required"] },

    // When the applicant agreed to our data consent line
    consentAt: { type: Date, required: [true, "Consent is required"] },

    // ---- CRM fields ----
    status: { type: String, enum: STATUSES, default: "new", index: true },
    notes: [noteSchema],

    // Whether the notification emails went out (to check if email is working)
    emailsSent: {
      admin: { type: Boolean, default: false },
      applicant: { type: Boolean, default: false },
    },
  },
  { timestamps: true }
);

applicationSchema.index({ createdAt: -1 });
applicationSchema.index({ email: 1, opening: 1, createdAt: -1 });

// Set ALLOW_GENERAL_APPLICATIONS=false in .env to require a chosen opening
applicationSchema.statics.allowGeneral = function () {
  return process.env.ALLOW_GENERAL_APPLICATIONS !== "false";
};

applicationSchema.statics.STATUSES = STATUSES;
applicationSchema.statics.NOTICE_PERIODS = NOTICE_PERIODS;

module.exports = mongoose.model("Application", applicationSchema);
