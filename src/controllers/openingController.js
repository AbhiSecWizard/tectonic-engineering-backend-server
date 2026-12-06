const Opening = require("../models/Opening");
const Application = require("../models/Application");
const {
  httpError,
  handleError,
  assertValidId,
  escapeRegex,
  asString,
  getPaging,
} = require("../utils/http");

// Only these fields can be written from the request body
const WRITABLE_FIELDS = [
  "title",
  "slug",
  "department",
  "location",
  "employmentType",
  "experience",
  "vacancies",
  "description",
  "responsibilities",
  "requirements",
  "skills",
  "status",
  "lastDate",
  "isUrgent",
];

// Fields shown on the public Career page
const PUBLIC_FIELDS =
  "title slug department location employmentType experience vacancies description responsibilities requirements skills lastDate isUrgent openedAt";

// A list can arrive as an array or as text with one item per line
const cleanList = (value) => {
  const items = Array.isArray(value)
    ? value
    : typeof value === "string"
    ? value.split("\n")
    : [];

  return items
    .map((item) => String(item).trim())
    .filter(Boolean)
    .slice(0, 30);
};

const buildPayload = (body) => {
  const data = {};

  WRITABLE_FIELDS.forEach((field) => {
    if (body[field] !== undefined) data[field] = body[field];
  });

  ["responsibilities", "requirements", "skills"].forEach((field) => {
    if (data[field] !== undefined) data[field] = cleanList(data[field]);
  });

  if (data.vacancies !== undefined) data.vacancies = Number(data.vacancies);
  if (data.isUrgent !== undefined) {
    data.isUrgent = data.isUrgent === true || data.isUrgent === "true";
  }

  // An empty date clears the deadline
  if (data.lastDate === "" || data.lastDate === null) data.lastDate = null;

  // An empty slug means "make it from the title"
  if (data.slug === "") delete data.slug;

  return data;
};

/* ------------------------------ public ------------------------------- */

// GET /api/openings
// Openings that are open right now. Drafts, closed jobs and jobs past their last date are never returned.
exports.getOpenOpenings = async (req, res) => {
  try {
    const openings = await Opening.find(Opening.openFilter())
      .select(PUBLIC_FIELDS)
      .sort({ isUrgent: -1, openedAt: -1, createdAt: -1 })
      .lean();

    res.set("Cache-Control", "public, max-age=60");
    res.json({
      success: true,
      data: openings,
      // The website uses this to decide whether to show a "General application" choice
      meta: { allowGeneralApplication: Application.allowGeneral() },
    });
  } catch (error) {
    handleError(res, error);
  }
};

// GET /api/openings/public/:slug
exports.getOpeningBySlug = async (req, res) => {
  try {
    const slug = asString(req.params.slug).toLowerCase();

    const opening = await Opening.findOne({ slug, ...Opening.openFilter() })
      .select(PUBLIC_FIELDS)
      .lean();

    if (!opening) throw httpError(404, "This opening is closed or does not exist");

    res.json({ success: true, data: opening });
  } catch (error) {
    handleError(res, error);
  }
};

/* ------------------------------- admin ------------------------------- */

// GET /api/openings/admin/all?status=&department=&search=&page=&limit=
exports.getAllOpenings = async (req, res) => {
  try {
    const status = asString(req.query.status);
    const department = asString(req.query.department);
    const search = asString(req.query.search);
    const { page, limit, skip } = getPaging(req.query, 20);

    const filter = {};

    if (status) {
      if (!Opening.STATUSES.includes(status)) throw httpError(400, "Invalid status");
      filter.status = status;
    }
    if (department) {
      if (!Opening.DEPARTMENTS.includes(department)) {
        throw httpError(400, "Invalid department");
      }
      filter.department = department;
    }
    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      filter.$or = [{ title: pattern }, { location: pattern }];
    }

    const [openings, total] = await Promise.all([
      Opening.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("applicationCount"),
      Opening.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: openings,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    handleError(res, error);
  }
};

// GET /api/openings/admin/:id
exports.getOpeningById = async (req, res) => {
  try {
    assertValidId(req.params.id);

    const opening = await Opening.findById(req.params.id).populate("applicationCount");
    if (!opening) throw httpError(404, "Opening not found");

    res.json({ success: true, data: opening });
  } catch (error) {
    handleError(res, error);
  }
};

// POST /api/openings
exports.createOpening = async (req, res) => {
  try {
    const opening = await Opening.create(buildPayload(req.body));

    res.status(201).json({ success: true, message: "Opening created", data: opening });
  } catch (error) {
    handleError(res, error);
  }
};

// PUT /api/openings/:id  (only the fields you send are changed)
exports.updateOpening = async (req, res) => {
  try {
    assertValidId(req.params.id);

    const opening = await Opening.findById(req.params.id);
    if (!opening) throw httpError(404, "Opening not found");

    opening.set(buildPayload(req.body));
    await opening.save();

    res.json({ success: true, message: "Opening updated", data: opening });
  } catch (error) {
    handleError(res, error);
  }
};

// PATCH /api/openings/:id/status   { status: "open" | "closed" | "draft" }
exports.updateOpeningStatus = async (req, res) => {
  try {
    assertValidId(req.params.id);

    const status = asString(req.body.status);
    if (!Opening.STATUSES.includes(status)) throw httpError(400, "Invalid status");

    const opening = await Opening.findById(req.params.id);
    if (!opening) throw httpError(404, "Opening not found");

    opening.status = status;
    await opening.save();

    res.json({ success: true, message: `Opening is now ${status}`, data: opening });
  } catch (error) {
    handleError(res, error);
  }
};

// DELETE /api/openings/:id
exports.deleteOpening = async (req, res) => {
  try {
    assertValidId(req.params.id);

    const opening = await Opening.findById(req.params.id);
    if (!opening) throw httpError(404, "Opening not found");

    // Keep the history: do not delete a job that has applications
    const applications = await Application.countDocuments({ opening: opening._id });
    if (applications > 0) {
      throw httpError(
        409,
        `Cannot delete: this opening has ${applications} application(s). Close it instead.`
      );
    }

    await opening.deleteOne();

    res.json({ success: true, message: "Opening deleted" });
  } catch (error) {
    handleError(res, error);
  }
};
