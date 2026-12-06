const crypto = require("crypto");
const { Readable } = require("stream");
const mongoose = require("mongoose");

const Application = require("../models/Application");
const Opening = require("../models/Opening");
const cloudinary = require("../config/cloudinary");
const mailer = require("../utils/mailer");
const {
  httpError,
  handleError,
  assertValidId,
  escapeRegex,
  asString,
  getPaging,
} = require("../utils/http");

const CV_FOLDER = "tectonic/cvs";
const DUPLICATE_WINDOW_DAYS = 7; // the same person cannot apply to the same job twice within this time
const SUCCESS_MESSAGE = "Thank you! Your application has been received.";

const EMAIL_REGEX = /^\S+@\S+\.\S+$/;
const PHONE_REGEX = /^[+]?[0-9\s-]{10,15}$/;

const SORTABLE_FIELDS = ["createdAt", "name", "experienceYears", "status"];

/* ------------------------------ helpers ------------------------------ */

const isHttpUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

// CV files go to Cloudinary as private files. Nobody can open them without a signed link.
const uploadCvToCloud = (file) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: CV_FOLDER,
        public_id: `${crypto.randomUUID()}.pdf`, // raw files keep their extension in the id
        resource_type: "raw",
        type: "authenticated",
      },
      (error, result) => {
        if (error) return reject(error);
        resolve({ publicId: result.public_id });
      }
    );
    stream.end(file.buffer);
  });

const deleteCvFromCloud = async (publicId) => {
  if (!publicId) return;
  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: "raw",
      type: "authenticated",
    });
  } catch (error) {
    console.error("Cloudinary CV delete failed:", error.message);
  }
};

const readFields = (body) => ({
  opening: asString(body.opening),
  name: asString(body.name),
  email: asString(body.email).toLowerCase(),
  phone: asString(body.phone),
  city: asString(body.city),
  experienceYears: asString(body.experienceYears),
  noticePeriod: asString(body.noticePeriod),
  linkedin: asString(body.linkedin),
  message: asString(body.message),
  consent: asString(body.consent),
});

const validateFields = (data) => {
  const errors = [];

  if (data.name.length < 2 || data.name.length > 100) {
    errors.push("Please enter your full name");
  }
  if (!EMAIL_REGEX.test(data.email) || data.email.length > 150) {
    errors.push("Please enter a valid email address");
  }
  if (!PHONE_REGEX.test(data.phone)) {
    errors.push("Please enter a valid phone number");
  }
  if (data.city.length > 80) {
    errors.push("City must be 80 characters or fewer");
  }

  const years = Number(data.experienceYears);
  if (data.experienceYears === "" || !Number.isFinite(years) || years < 0 || years > 60) {
    errors.push("Please enter your years of experience (0 to 60)");
  }

  if (data.noticePeriod && !Application.NOTICE_PERIODS.includes(data.noticePeriod)) {
    errors.push("Please choose a valid notice period");
  }
  if (data.linkedin && (!isHttpUrl(data.linkedin) || data.linkedin.length > 200)) {
    errors.push("LinkedIn link must start with http:// or https://");
  }
  if (data.message.length > 1000) {
    errors.push("Message must be 1000 characters or fewer");
  }
  if (data.consent !== "true") {
    errors.push("Please agree to the data consent to apply");
  }

  return errors;
};

/* ------------------------------ public ------------------------------- */

// POST /api/applications   (multipart/form-data, CV in the "cv" field)
exports.submitApplication = async (req, res) => {
  let uploaded;

  try {
    const body = req.body || {};

    // Hidden "website" field: real people leave it empty, bots fill it in.
    // Pretend it worked so the bot does not try again.
    if (asString(body.website)) {
      return res.status(201).json({ success: true, message: SUCCESS_MESSAGE });
    }

    const file = req.file;
    if (!file) throw httpError(400, "Please attach your CV as a PDF");

    // Check the real file content, because a file name can be faked
    if (file.buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
      throw httpError(400, "The CV must be a valid PDF file");
    }

    const data = readFields(body);
    const errors = validateFields(data);
    if (errors.length > 0) throw httpError(400, "Please correct the form", errors);

    // The chosen job must still be open
    let opening = null;
    if (data.opening) {
      if (!mongoose.isValidObjectId(data.opening)) {
        throw httpError(400, "Please choose a valid position");
      }
      opening = await Opening.findOne({ _id: data.opening, ...Opening.openFilter() });
      if (!opening) {
        throw httpError(400, "This position is no longer open. Please choose another.");
      }
    } else if (!Application.allowGeneral()) {
      throw httpError(400, "Please choose the position you are applying for");
    }

    // Stop repeat submissions for the same job
    const since = new Date(Date.now() - DUPLICATE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const duplicate = await Application.exists({
      email: data.email,
      opening: opening ? opening._id : null,
      createdAt: { $gte: since },
    });
    if (duplicate) {
      throw httpError(
        409,
        "You have already applied for this position. We will contact you if your profile matches."
      );
    }

    // Everything is valid, so now the file is stored
    uploaded = await uploadCvToCloud(file);

    const application = await Application.create({
      opening: opening ? opening._id : undefined,
      openingTitle: opening ? opening.title : "General application",
      name: data.name,
      email: data.email,
      phone: data.phone,
      city: data.city || undefined,
      experienceYears: Number(data.experienceYears),
      noticePeriod: data.noticePeriod || undefined,
      linkedin: data.linkedin || undefined,
      message: data.message || undefined,
      cv: {
        publicId: uploaded.publicId,
        originalName: file.originalname.slice(0, 150),
        size: file.size,
        mimeType: file.mimetype,
      },
      consentAt: new Date(),
    });

    // A failed email must never lose the application, which is already saved
    const results = await Promise.allSettled([
      mailer.sendApplicationAlert({ application, cvBuffer: file.buffer }),
      mailer.sendApplicantReceipt({ application }),
    ]);

    results.forEach((result, index) => {
      if (result.status === "rejected") {
        console.error(
          `Application email (${index === 0 ? "company alert" : "applicant receipt"}) failed:`,
          result.reason?.message
        );
      }
    });

    await Application.updateOne(
      { _id: application._id },
      {
        emailsSent: {
          admin: results[0].status === "fulfilled",
          applicant: results[1].status === "fulfilled",
        },
      }
    );

    // Nothing from the saved record is sent back to the visitor
    res.status(201).json({ success: true, message: SUCCESS_MESSAGE });
  } catch (error) {
    // Do not leave a CV behind when the application was not saved
    if (uploaded) await deleteCvFromCloud(uploaded.publicId);
    handleError(res, error);
  }
};

/* ------------------------------- admin ------------------------------- */

// GET /api/applications/admin/stats
exports.getApplicationStats = async (req, res) => {
  try {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [grouped, last30Days] = await Promise.all([
      Application.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      Application.countDocuments({ createdAt: { $gte: since } }),
    ]);

    const byStatus = Object.fromEntries(Application.STATUSES.map((s) => [s, 0]));
    grouped.forEach(({ _id, count }) => {
      byStatus[_id] = count;
    });

    const total = Object.values(byStatus).reduce((sum, count) => sum + count, 0);

    res.json({ success: true, data: { total, last30Days, byStatus } });
  } catch (error) {
    handleError(res, error);
  }
};

// GET /api/applications/admin/all?opening=&status=&search=&from=&to=&sort=&page=&limit=
// opening can be an opening id, or "general" for applications without a job
exports.getApplications = async (req, res) => {
  try {
    const opening = asString(req.query.opening);
    const status = asString(req.query.status);
    const search = asString(req.query.search);
    const from = asString(req.query.from);
    const to = asString(req.query.to);
    const sort = asString(req.query.sort) || "-createdAt";
    const { page, limit, skip } = getPaging(req.query, 20);

    const filter = {};

    if (opening === "general") {
      filter.opening = null;
    } else if (opening) {
      assertValidId(opening, "opening");
      filter.opening = opening;
    }

    if (status) {
      if (!Application.STATUSES.includes(status)) throw httpError(400, "Invalid status");
      filter.status = status;
    }

    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { name: pattern },
        { email: pattern },
        { phone: pattern },
        { city: pattern },
        { openingTitle: pattern },
      ];
    }

    if (from || to) {
      filter.createdAt = {};
      if (from) {
        const start = new Date(from);
        if (Number.isNaN(start.getTime())) throw httpError(400, "Invalid 'from' date");
        filter.createdAt.$gte = start;
      }
      if (to) {
        const end = new Date(to);
        if (Number.isNaN(end.getTime())) throw httpError(400, "Invalid 'to' date");
        end.setHours(23, 59, 59, 999);
        filter.createdAt.$lte = end;
      }
    }

    const descending = sort.startsWith("-");
    const sortField = sort.replace(/^-/, "");
    const sortBy = SORTABLE_FIELDS.includes(sortField) ? sortField : "createdAt";

    const [applications, total] = await Promise.all([
      Application.find(filter)
        .select("-notes -cv.publicId")
        .populate("opening", "title slug status")
        .sort({ [sortBy]: descending ? -1 : 1, _id: -1 })
        .skip(skip)
        .limit(limit),
      Application.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: applications,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    handleError(res, error);
  }
};

// GET /api/applications/admin/:id
exports.getApplicationById = async (req, res) => {
  try {
    assertValidId(req.params.id);

    const application = await Application.findById(req.params.id)
      .select("-cv.publicId")
      .populate("opening", "title slug status");
    if (!application) throw httpError(404, "Application not found");

    res.json({ success: true, data: application });
  } catch (error) {
    handleError(res, error);
  }
};

// GET /api/applications/admin/:id/cv        (download)
// GET /api/applications/admin/:id/cv?inline=true   (open in the browser)
// The file is fetched through the server, so the storage link is never shown to anyone.
exports.downloadCv = async (req, res) => {
  try {
    assertValidId(req.params.id);

    const application = await Application.findById(req.params.id).select("name cv");
    if (!application) throw httpError(404, "Application not found");

    const signedUrl = cloudinary.url(application.cv.publicId, {
      resource_type: "raw",
      type: "authenticated",
      sign_url: true,
      secure: true,
    });

    const upstream = await fetch(signedUrl);
    if (!upstream.ok || !upstream.body) {
      console.error("CV fetch failed:", upstream.status, application.cv.publicId);
      throw httpError(
        502,
        "Could not fetch the CV from storage. Check the Cloudinary PDF delivery setting."
      );
    }

    const fileName =
      `${application.name.replace(/[^\w\s.-]/g, "").trim() || "Applicant"} - CV.pdf`;
    const disposition = req.query.inline === "true" ? "inline" : "attachment";

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `${disposition}; filename="${fileName}"`);
    res.setHeader("Cache-Control", "private, no-store");

    Readable.fromWeb(upstream.body).pipe(res);
  } catch (error) {
    handleError(res, error);
  }
};

// PATCH /api/applications/admin/:id/status   { status }
exports.updateStatus = async (req, res) => {
  try {
    assertValidId(req.params.id);

    const status = asString(req.body.status);
    if (!Application.STATUSES.includes(status)) throw httpError(400, "Invalid status");

    const application = await Application.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true, runValidators: true }
    ).select("-cv.publicId");
    if (!application) throw httpError(404, "Application not found");

    res.json({ success: true, message: "Status updated", data: application });
  } catch (error) {
    handleError(res, error);
  }
};

// POST /api/applications/admin/:id/notes   { text }
exports.addNote = async (req, res) => {
  try {
    assertValidId(req.params.id);

    const text = asString(req.body.text);
    if (!text) throw httpError(400, "Note cannot be empty");
    if (text.length > 1000) throw httpError(400, "Note must be 1000 characters or fewer");

    // Use whatever your auth middleware puts on the request
    const author = req.admin?.name || req.user?.name || "Admin";

    const application = await Application.findByIdAndUpdate(
      req.params.id,
      { $push: { notes: { text, author } } },
      { new: true, runValidators: true }
    ).select("notes");
    if (!application) throw httpError(404, "Application not found");

    res.status(201).json({ success: true, message: "Note added", data: application.notes });
  } catch (error) {
    handleError(res, error);
  }
};

// DELETE /api/applications/admin/:id
exports.deleteApplication = async (req, res) => {
  try {
    assertValidId(req.params.id);

    const application = await Application.findById(req.params.id);
    if (!application) throw httpError(404, "Application not found");

    await application.deleteOne();
    await deleteCvFromCloud(application.cv?.publicId);

    res.json({ success: true, message: "Application deleted" });
  } catch (error) {
    handleError(res, error);
  }
};