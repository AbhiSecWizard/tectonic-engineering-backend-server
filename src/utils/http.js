const mongoose = require("mongoose");

// Error with an HTTP status. "errors" is an optional list of messages for forms.
const httpError = (status, message, errors) =>
  Object.assign(new Error(message), { status, errors });

const sendError = (res, status, message, errors) =>
  res.status(status).json({
    success: false,
    message,
    ...(errors && errors.length > 0 && { errors }),
  });

// One place that turns any error into a clean JSON response
const handleError = (res, error) => {
  if (error.name === "ValidationError") {
    const errors = Object.values(error.errors).map((e) => e.message);
    return sendError(res, 400, "Validation failed", errors);
  }
  if (error.code === 11000) {
    return sendError(res, 409, "A record with this value already exists");
  }
  if (error.name === "CastError") {
    return sendError(res, 400, `Invalid value for ${error.path}`);
  }
  if (error.status) {
    return sendError(res, error.status, error.message, error.errors);
  }
  console.error(error);
  return sendError(res, 500, "Server error");
};

const assertValidId = (id, label = "id") => {
  if (!mongoose.isValidObjectId(id)) throw httpError(400, `Invalid ${label}`);
};

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toBool = (value) => value === true || value === "true";

// Query values can be arrays or objects (?status[$ne]=x). Only accept plain text.
const asString = (value) => (typeof value === "string" ? value.trim() : "");

const getPaging = (query, defaultLimit = 20) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || defaultLimit, 1), 100);
  return { page, limit, skip: (page - 1) * limit };
};

module.exports = {
  httpError,
  sendError,
  handleError,
  assertValidId,
  escapeRegex,
  toBool,
  asString,
  getPaging,
};

