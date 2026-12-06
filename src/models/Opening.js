const mongoose = require("mongoose");

const DEPARTMENTS = ["Structure Design", "Steel Detailing", "Administration", "Other"];
const EMPLOYMENT_TYPES = ["Full-time", "Part-time", "Internship", "Contract"];
const STATUSES = ["draft", "open", "closed"];

const slugify = (text) =>
  text
    .toString()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100)
    .replace(/-+$/g, "");

const openingSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Job title is required"],
      trim: true,
      maxlength: 120,
    },

    // URL part. Generated from the title if empty.
    slug: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      match: [
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        "Slug can only contain lowercase letters, numbers and hyphens",
      ],
    },

    department: {
      type: String,
      enum: DEPARTMENTS,
      required: [true, "Department is required"],
      index: true,
    },

    location: { type: String, trim: true, maxlength: 100, default: "New Delhi" },

    employmentType: { type: String, enum: EMPLOYMENT_TYPES, default: "Full-time" },

    // For example "3 to 5 years"
    experience: { type: String, trim: true, maxlength: 50 },

    vacancies: { type: Number, min: 1, default: 1 },

    description: { type: String, trim: true, maxlength: 3000 },
    responsibilities: [{ type: String, trim: true, maxlength: 300 }],
    requirements: [{ type: String, trim: true, maxlength: 300 }],
    skills: [{ type: String, trim: true, maxlength: 60 }],

    // Only "open" openings appear on the website
    status: { type: String, enum: STATUSES, default: "draft", index: true },

    // Last day to apply. The opening closes by itself after this day.
    lastDate: Date,

    isUrgent: { type: Boolean, default: false },

    // Set the first time the opening goes live
    openedAt: Date,
  },
  {
    timestamps: true,
    id: false,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

openingSchema.index({ status: 1, openedAt: -1 });

openingSchema.pre("validate", async function () {
  // Slug from the title, made unique by adding -2, -3 ...
  if (!this.slug && this.title) {
    const base = slugify(this.title);
    let candidate = base;
    let count = 1;

    while (await this.constructor.exists({ slug: candidate, _id: { $ne: this._id } })) {
      count += 1;
      candidate = `${base}-${count}`;
    }
    this.slug = candidate;
  }

  // The last date counts until the end of that day (server time)
  if (this.lastDate && this.isModified("lastDate")) {
    this.lastDate = new Date(new Date(this.lastDate).setHours(23, 59, 59, 999));
  }
});

openingSchema.pre("save", function () {
  if (this.status === "open" && !this.openedAt) {
    this.openedAt = new Date();
  }
});

// True only while the website should accept applications for this opening
openingSchema.virtual("isAcceptingApplications").get(function () {
  return this.status === "open" && (!this.lastDate || this.lastDate >= new Date());
});

// Number of applications received (use .populate("applicationCount"))
openingSchema.virtual("applicationCount", {
  ref: "Application",
  localField: "_id",
  foreignField: "opening",
  count: true,
});

// Filter for openings visible on the website. No scheduled job is needed:
// an opening whose last date has passed simply stops matching.
openingSchema.statics.openFilter = function () {
  return {
    status: "open",
    $or: [
      { lastDate: { $exists: false } },
      { lastDate: null },
      { lastDate: { $gte: new Date() } },
    ],
  };
};

openingSchema.statics.DEPARTMENTS = DEPARTMENTS;
openingSchema.statics.EMPLOYMENT_TYPES = EMPLOYMENT_TYPES;
openingSchema.statics.STATUSES = STATUSES;

module.exports = mongoose.model("Opening", openingSchema);