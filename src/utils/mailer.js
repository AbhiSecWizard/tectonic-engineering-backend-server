const nodemailer = require("nodemailer");

/*
  Needs these in .env (works with Brevo, Resend, Gmail, any SMTP service):
    SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS
    MAIL_FROM   e.g.  "Tectonic Engineering <careers@yourdomain.com>"
    HR_EMAIL    where new applications are sent (default: tectoniceng@outlook.com)
*/

let transporter;

const getTransporter = () => {
  if (transporter) return transporter;

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    throw new Error("Email is not configured: set SMTP_HOST, SMTP_USER and SMTP_PASS");
  }

  const port = Number(SMTP_PORT) || 587;

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  return transporter;
};

const fromAddress = () => process.env.MAIL_FROM || process.env.SMTP_USER;
const hrAddress = () => process.env.HR_EMAIL || "tectoniceng@outlook.com";

// Applicant text goes into HTML emails, so it must be escaped
const esc = (value = "") =>
  String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));

// Stops line breaks from being used to inject email headers
const oneLine = (value = "") => String(value).replace(/[\r\n]+/g, " ").trim();

const safeFileName = (name) =>
  `${oneLine(name).replace(/[^\w\s.-]/g, "").trim() || "Applicant"} - CV.pdf`;

/* ------------------- Email to the company, CV attached ------------------- */
exports.sendApplicationAlert = async ({ application, cvBuffer }) => {
  const a = application;

  const rows = [
    ["Position", a.openingTitle],
    ["Name", a.name],
    ["Email", a.email],
    ["Phone", a.phone],
    ["City", a.city || "-"],
    ["Experience", `${a.experienceYears} year(s)`],
    ["Notice period", a.noticePeriod || "-"],
    ["LinkedIn", a.linkedin || "-"],
  ];

  const html = `
    <div style="font-family:Arial,sans-serif;font-size:14px;color:#273444">
      <h2 style="color:#223F79;margin:0 0 12px">New CV received</h2>
      <table cellpadding="6" style="border-collapse:collapse">
        ${rows
          .map(
            ([label, value]) =>
              `<tr><td style="font-weight:bold;vertical-align:top">${label}</td><td>${esc(value)}</td></tr>`
          )
          .join("")}
      </table>
      ${
        a.message
          ? `<p style="margin-top:16px"><strong>Message</strong><br>${esc(a.message).replace(/\n/g, "<br>")}</p>`
          : ""
      }
      <p style="color:#64748B;margin-top:16px">The CV is attached. You can also see this application in the admin panel.</p>
    </div>`;

  const text = [
    "New CV received",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    a.message ? `\nMessage:\n${a.message}` : "",
    "\nThe CV is attached.",
  ].join("\n");

  await getTransporter().sendMail({
    from: fromAddress(),
    to: hrAddress(),
    replyTo: { name: oneLine(a.name), address: a.email },
    subject: `New CV: ${oneLine(a.name)} for ${oneLine(a.openingTitle)}`,
    text,
    html,
    attachments: [
      { filename: safeFileName(a.name), content: cvBuffer, contentType: "application/pdf" },
    ],
  });
};

/* ------------------- Auto-reply to the applicant ------------------- */
exports.sendApplicantReceipt = async ({ application }) => {
  const a = application;
  const firstName = oneLine(a.name).split(" ")[0];

  const html = `
    <div style="font-family:Arial,sans-serif;font-size:14px;color:#273444;line-height:1.6">
      <p>Hi ${esc(firstName)},</p>
      <p>Thank you for applying for <strong>${esc(a.openingTitle)}</strong> at Tectonic Engineering Solution LLP.
      We have received your CV. Our team will review it, and we will contact you if your profile matches the role.</p>
      <p>Regards,<br>
      Tectonic Engineering Solution LLP<br>
      +91 8800683542 · tectoniceng@outlook.com<br>
      www.tectonicengineering.com</p>
    </div>`;

  const text = `Hi ${firstName},

Thank you for applying for ${a.openingTitle} at Tectonic Engineering Solution LLP. We have received your CV. Our team will review it, and we will contact you if your profile matches the role.

Regards,
Tectonic Engineering Solution LLP
+91 8800683542 | tectoniceng@outlook.com
www.tectonicengineering.com`;

  await getTransporter().sendMail({
    from: fromAddress(),
    to: { name: oneLine(a.name), address: a.email },
    replyTo: hrAddress(),
    subject: "We received your application",
    text,
    html,
  });
};