const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const bcrypt = require("bcryptjs");
const cookieParser = require("cookie-parser");
const Database = require("better-sqlite3");
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const helmet = require("helmet");

const app = express();
const root = __dirname;
const envPath = path.join(root, ".env");
if (fs.existsSync(envPath)) {
  process.loadEnvFile(envPath);
}
const port = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";
const dataDirectory = path.join(root, "data");
const databasePath = path.join(dataDirectory, "servhub.sqlite");
const profileImageDirectory = path.join(dataDirectory, "profile-images");
const cookieName = "servhub_session";
const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1000;
const dummyPasswordHash = bcrypt.hashSync(crypto.randomBytes(32).toString("hex"), 12);
const serviceCatalog = [
  {
    id: "plumbing",
    name: "Plumbing",
    category: "Home maintenance",
    description: "Repairs and installation for taps, pipes, drains, and everyday plumbing needs.",
    image: "/assets/plumber_poster.png"
  },
  {
    id: "electrical",
    name: "Electrical",
    category: "Home maintenance",
    description: "Help with wiring, switches, lighting, and household electrical repairs.",
    image: "/assets/electrician_poster.png"
  },
  {
    id: "cleaning",
    name: "Cleaning",
    category: "Home care",
    description: "Professional cleaning help to refresh and care for your home.",
    image: "/assets/cleaner_poster.png"
  },
  {
    id: "painting",
    name: "Painter",
    category: "Home improvement",
    description: "Interior and exterior painting, touch-ups, and wall finishing.",
    image: "/assets/painter_poster.svg"
  },
  {
    id: "chef",
    name: "Chef",
    category: "Food and hospitality",
    description: "In-home cooking, meal preparation, and private chef services.",
    image: "/assets/chef_poster.svg"
  }
];
const servicesById = new Map(serviceCatalog.map((service) => [service.id, service]));

fs.mkdirSync(dataDirectory, { recursive: true });

const database = new Database(databasePath);
database.pragma("journal_mode = WAL");
database.pragma("foreign_keys = ON");

const usersTableExists = database.prepare(
  "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'"
).get();
const userColumns = usersTableExists
  ? database.prepare("PRAGMA table_info(users)").all().map((column) => column.name)
  : [];

function createUsersTable() {
  database.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT UNIQUE,
      email TEXT UNIQUE,
      address TEXT,
      service_id TEXT,
      experience_years INTEGER,
      profile_image_path TEXT,
      is_listed INTEGER NOT NULL DEFAULT 1 CHECK (is_listed IN (0, 1)),
      whatsapp_notifications_opt_in INTEGER NOT NULL DEFAULT 0
        CHECK (whatsapp_notifications_opt_in IN (0, 1)),
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('customer', 'provider')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK (phone IS NOT NULL OR email IS NOT NULL)
    );
  `);
}

function createSessionsTable() {
  database.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);
  `);
}

if (!usersTableExists) {
  createUsersTable();
  createSessionsTable();
} else if (!userColumns.includes("phone")) {
  if (!userColumns.includes("email")) {
    throw new Error("Cannot migrate users table: expected the previous email column.");
  }

  database.transaction(() => {
    database.exec(`
      DROP TABLE IF EXISTS sessions;
      ALTER TABLE users RENAME TO users_before_phone_login;
    `);
    createUsersTable();
    database.exec(`
      INSERT INTO users (id, name, email, password_hash, role, created_at)
      SELECT id, name, email, password_hash, role, created_at
      FROM users_before_phone_login;
      DROP TABLE users_before_phone_login;
    `);
    createSessionsTable();
  })();
} else {
  const providerProfileColumns = [
    ["address", "TEXT"],
    ["service_id", "TEXT"],
    ["experience_years", "INTEGER"],
    ["profile_image_path", "TEXT"],
    ["is_listed", "INTEGER NOT NULL DEFAULT 1"],
    ["whatsapp_notifications_opt_in", "INTEGER NOT NULL DEFAULT 0"]
  ];
  for (const [column, type] of providerProfileColumns) {
    if (!userColumns.includes(column)) {
      database.exec(`ALTER TABLE users ADD COLUMN ${column} ${type}`);
    }
  }
  createSessionsTable();
}

database.exec(`
  DROP TABLE IF EXISTS signup_otps;
  DROP TABLE IF EXISTS password_reset_otps;
  DROP TABLE IF EXISTS profile_update_otps;
  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    service_id TEXT NOT NULL,
    service_name TEXT NOT NULL,
    scheduled_date TEXT NOT NULL,
    scheduled_time TEXT NOT NULL,
    address TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS bookings_user_date_idx
    ON bookings(user_id, scheduled_date, scheduled_time);
`);
const bookingColumns = database.prepare("PRAGMA table_info(bookings)")
  .all()
  .map((column) => column.name);
if (!bookingColumns.includes("provider_id")) {
  database.exec("ALTER TABLE bookings ADD COLUMN provider_id INTEGER REFERENCES users(id) ON DELETE SET NULL");
}

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      "default-src": ["'self'"],
      "base-uri": ["'self'"],
      "form-action": ["'self'"],
      "frame-ancestors": ["'none'"],
      "img-src": ["'self'", "data:"],
      "object-src": ["'none'"],
      "script-src": ["'self'"],
      "style-src": ["'self'", "'unsafe-inline'"]
    }
  }
}));
app.use(express.json({ limit: "10kb" }));
app.use(cookieParser());

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please try again later." }
});

function getWhatsAppConfig() {
  const { WHATSAPP_ACCESS_TOKEN: accessToken, WHATSAPP_PHONE_NUMBER_ID: phoneNumberId } = process.env;
  if (!accessToken || !phoneNumberId) {
    throw new Error("WhatsApp Business API is not configured.");
  }

  const apiVersion = process.env.WHATSAPP_GRAPH_API_VERSION || "v27.0";
  if (!/^v\d+\.\d+$/.test(apiVersion)) {
    throw new Error("WHATSAPP_GRAPH_API_VERSION must look like v27.0.");
  }

  return { accessToken, phoneNumberId, apiVersion };
}

async function sendWhatsAppTemplate(phone, name, language, components) {
  const { accessToken, phoneNumberId, apiVersion } = getWhatsAppConfig();
  const response = await fetch(
    `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: phone,
        type: "template",
        template: {
          name,
          language: { code: language },
          components
        }
      })
    }
  );

  const responseText = await response.text();
  let result;
  try {
    result = JSON.parse(responseText);
  } catch {
    throw new Error(`WhatsApp API returned an invalid response (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const errorCode = Number.isInteger(result.error && result.error.code)
      ? `, code ${result.error.code}`
      : "";
    throw new Error(`WhatsApp API rejected the message (HTTP ${response.status}${errorCode}).`);
  }
}

const getUserById = database.prepare(
  `SELECT id, name, phone, email, role, address, service_id, experience_years,
    profile_image_path, is_listed, whatsapp_notifications_opt_in
    FROM users WHERE id = ?`
);
const findSessionUser = database.prepare(`
  SELECT users.id, users.name, users.phone, users.email, users.role, users.address,
    users.service_id, users.experience_years, users.profile_image_path,
    users.is_listed, users.whatsapp_notifications_opt_in, sessions.token_hash
  FROM sessions
  JOIN users ON users.id = sessions.user_id
  WHERE sessions.token_hash = ? AND sessions.expires_at > ?
`);
const deleteSession = database.prepare("DELETE FROM sessions WHERE token_hash = ?");
const deleteExpiredSessions = database.prepare("DELETE FROM sessions WHERE expires_at <= ?");

function normalizePhone(phone) {
  if (typeof phone !== "string") {
    return null;
  }

  const normalized = phone.trim().replace(/[\s().-]/g, "");
  if (/^[6-9]\d{9}$/.test(normalized)) {
    return `+91${normalized}`;
  }

  if (/^\+?91[6-9]\d{9}$/.test(normalized)) {
    return normalized.startsWith("+") ? normalized : `+${normalized}`;
  }

  return null;
}

function normalizeEmail(email) {
  if (typeof email !== "string") {
    return null;
  }
  const normalized = email.trim().toLowerCase();
  return normalized || null;
}

function getImageExtension(content) {
  if (content.length >= 8 &&
      content.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return "png";
  }
  if (content.length >= 3 && content[0] === 255 && content[1] === 216 && content[2] === 255) {
    return "jpg";
  }
  if (content.length >= 12 &&
      content.toString("ascii", 0, 4) === "RIFF" &&
      content.toString("ascii", 8, 12) === "WEBP") {
    return "webp";
  }
  return null;
}

function removeProfileImage(filename) {
  if (!/^[a-f0-9-]{36}\.(?:png|jpg|webp)$/.test(filename)) {
    return;
  }
  fs.rmSync(path.join(profileImageDirectory, filename), { force: true });
}

function validateAccount(
  { name, phone, password, role, address, serviceId, experienceYears },
  isSignup
) {
  if (!normalizePhone(phone) || typeof password !== "string") {
    return "Enter a valid Indian mobile number and password.";
  }

  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    return "Password must be 8–72 bytes long.";
  }

  if (role !== "customer" && role !== "provider") {
    return "Choose a customer or service provider account.";
  }

  if (isSignup && (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 80)) {
    return "Name must be between 2 and 80 characters.";
  }

  if (isSignup && role === "provider") {
    const years = typeof experienceYears === "string" && /^\d+$/.test(experienceYears)
      ? Number(experienceYears)
      : experienceYears;
    if (typeof address !== "string" || address.trim().length < 5 || address.trim().length > 200) {
      return "Enter a service address between 5 and 200 characters.";
    }
    if (typeof serviceId !== "string" || !servicesById.has(serviceId)) {
      return "Choose the service you provide.";
    }
    if (!Number.isInteger(years) || years < 0 || years > 60) {
      return "Enter experience between 0 and 60 years.";
    }
  }

  return null;
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function publicUser(user) {
  const service = servicesById.get(user.service_id);
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    email: user.email,
    role: user.role,
    address: user.address,
    serviceId: user.service_id,
    serviceName: service ? service.name : null,
    experienceYears: user.experience_years,
    profileImage: user.profile_image_path ? `/profile-images/${user.profile_image_path}` : null,
    isListed: Boolean(user.is_listed),
    whatsappNotificationsOptIn: Boolean(user.whatsapp_notifications_opt_in)
  };
}

function createSession(userId, response) {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = Date.now() + sessionLifetimeMs;

  deleteExpiredSessions.run(Date.now());
  database.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)"
  ).run(hashToken(token), userId, expiresAt);
  response.cookie(cookieName, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "strict",
    path: "/",
    maxAge: sessionLifetimeMs
  });
}

function getSessionUser(request) {
  const token = request.cookies[cookieName];
  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    return null;
  }

  const session = findSessionUser.get(hashToken(token), Date.now());
  if (!session) {
    deleteSession.run(hashToken(token));
    return null;
  }

  return session;
}

function asyncRoute(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

function requireAuthenticated(request, response, next) {
  const user = getSessionUser(request);
  if (!user) {
    return response.status(401).json({ error: "Sign in to update your profile." });
  }
  request.user = user;
  return next();
}

function requireCustomer(request, response, next) {
  const user = getSessionUser(request);
  if (!user) {
    return response.status(401).json({ error: "Sign in with a customer account to book a service." });
  }
  if (user.role !== "customer") {
    return response.status(403).json({ error: "Only customer accounts can book services." });
  }
  request.user = user;
  return next();
}

app.get("/", (request, response) => {
  response.sendFile(path.join(root, "index.html"));
});

app.get("/services", (request, response) => {
  response.sendFile(path.join(root, "services.html"));
});

app.get("/login", (request, response) => {
  response.sendFile(path.join(root, "login.html"));
});

app.use("/assets", express.static(path.join(root, "assets"), {
  dotfiles: "deny",
  index: false,
  maxAge: isProduction ? "1d" : 0
}));

app.use("/profile-images", express.static(profileImageDirectory, {
  dotfiles: "deny",
  index: false,
  maxAge: isProduction ? "1d" : 0
}));

app.get("/api/services", (request, response) => {
  response.json({ services: serviceCatalog });
});

app.get("/api/providers", (request, response) => {
  const providers = database.prepare(`
    SELECT id, name, service_id AS serviceId, address,
      experience_years AS experienceYears, profile_image_path AS profileImagePath
    FROM users
    WHERE role = 'provider' AND is_listed = 1
    ORDER BY created_at DESC, id DESC
  `).all()
    .map((provider) => {
      const service = servicesById.get(provider.serviceId);
      if (!service) {
        return null;
      }
      const { profileImagePath, ...publicProvider } = provider;
      return {
        ...publicProvider,
        profileImage: profileImagePath ? `/profile-images/${profileImagePath}` : null,
        service
      };
    })
    .filter(Boolean);

  return response.json({ providers });
});

app.post("/api/auth/signup", authRateLimit, asyncRoute(async (request, response) => {
  const {
    name,
    phone,
    password,
    role,
    address,
    serviceId,
    experienceYears,
    whatsappNotificationsOptIn
  } = request.body || {};
  const error = validateAccount(
    { name, phone, password, role, address, serviceId, experienceYears },
    true
  );
  if (error) {
    return response.status(400).json({ error });
  }

  const normalizedPhone = normalizePhone(phone);
  const years = typeof experienceYears === "string"
    ? Number(experienceYears)
    : experienceYears;
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const result = database.prepare(`
      INSERT INTO users (
        name, phone, address, service_id, experience_years,
        whatsapp_notifications_opt_in, password_hash, role
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      name.trim(),
      normalizedPhone,
      role === "provider" ? address.trim() : null,
      role === "provider" ? serviceId : null,
      role === "provider" ? years : null,
      Number(role === "provider" && whatsappNotificationsOptIn === true),
      passwordHash,
      role
    );
    const user = getUserById.get(result.lastInsertRowid);
    createSession(user.id, response);
    return response.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return response.status(409).json({ error: "An account with this phone number already exists." });
    }
    throw error;
  }
}));

app.post("/api/auth/login", authRateLimit, asyncRoute(async (request, response) => {
  const { phone, password, role } = request.body || {};
  const error = validateAccount({ phone, password, role }, false);
  if (error) {
    return response.status(400).json({ error });
  }

  const user = database.prepare(
    `SELECT id, name, phone, email, password_hash, role, address,
       service_id, experience_years, profile_image_path, is_listed,
       whatsapp_notifications_opt_in
     FROM users WHERE phone = ?`
  ).get(normalizePhone(phone));
  const passwordMatches = await bcrypt.compare(
    password,
    user ? user.password_hash : dummyPasswordHash
  );

  if (!user || !passwordMatches || user.role !== role) {
    return response.status(401).json({ error: "Phone number, password, or account type is incorrect." });
  }

  createSession(user.id, response);
  return response.json({ user: publicUser(user) });
}));

app.get("/api/auth/me", (request, response) => {
  const user = getSessionUser(request);
  return response.json({ user: user ? publicUser(user) : null });
});

app.post("/api/providers/whatsapp-notifications", authRateLimit, (request, response) => {
  const user = getSessionUser(request);
  if (!user) {
    return response.status(401).json({ error: "Sign in to update notification preferences." });
  }
  if (user.role !== "provider") {
    return response.status(403).json({ error: "Only provider accounts can update this preference." });
  }

  const { enabled } = request.body || {};
  if (typeof enabled !== "boolean") {
    return response.status(400).json({ error: "Choose whether to receive WhatsApp booking alerts." });
  }
  if (enabled && !normalizePhone(user.phone)) {
    return response.status(400).json({ error: "A valid WhatsApp mobile number is required for booking alerts." });
  }

  database.prepare(
    "UPDATE users SET whatsapp_notifications_opt_in = ? WHERE id = ?"
  ).run(Number(enabled), user.id);
  return response.json({ whatsappNotificationsOptIn: enabled });
});

app.post("/api/profile/update", authRateLimit, requireAuthenticated, asyncRoute(async (request, response) => {
  const { name, phone, email, address, serviceId, experienceYears } = request.body || {};
  const cleanName = typeof name === "string" ? name.trim() : "";
  const cleanAddress = typeof address === "string" ? address.trim() : "";
  const normalizedPhone = normalizePhone(phone);
  const normalizedEmail = normalizeEmail(email);
  const emailWasProvided = typeof email === "string";

  if (cleanName.length < 2 || cleanName.length > 80 || !normalizedPhone || !emailWasProvided ||
      (normalizedEmail && (normalizedEmail.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail))) ||
      cleanAddress.length > 200) {
    return response.status(400).json({ error: "Enter a valid name, Indian mobile number, email, and address." });
  }

  let cleanServiceId = null;
  let cleanExperienceYears = null;
  if (request.user.role === "provider") {
    const years = typeof experienceYears === "string" && /^\d+$/.test(experienceYears)
      ? Number(experienceYears)
      : experienceYears;
    if (cleanAddress.length < 5 || typeof serviceId !== "string" ||
        !servicesById.has(serviceId) || !Number.isInteger(years) || years < 0 || years > 60) {
      return response.status(400).json({
        error: "Providers must enter a valid service address, category, and experience from 0 to 60 years."
      });
    }
    cleanServiceId = serviceId;
    cleanExperienceYears = years;
  }

  const currentPhone = normalizePhone(request.user.phone);
  const currentEmail = normalizeEmail(request.user.email);
  if (normalizedPhone !== currentPhone &&
      database.prepare("SELECT 1 FROM users WHERE phone = ? AND id != ?")
        .get(normalizedPhone, request.user.id)) {
    return response.status(409).json({ error: "That phone number is already connected to another account." });
  }
  if (normalizedEmail && normalizedEmail !== currentEmail &&
      database.prepare("SELECT 1 FROM users WHERE email = ? AND id != ?")
        .get(normalizedEmail, request.user.id)) {
    return response.status(409).json({ error: "That email address is already connected to another account." });
  }

  const profile = {
    name: cleanName,
    phone: normalizedPhone,
    email: normalizedEmail,
    address: cleanAddress || null,
    serviceId: cleanServiceId,
    experienceYears: cleanExperienceYears
  };
  const updateProfile = database.prepare(`
    UPDATE users
    SET name = ?, phone = ?, email = ?, address = ?,
      service_id = ?, experience_years = ?
    WHERE id = ?
  `);
  try {
    updateProfile.run(
      profile.name,
      profile.phone,
      profile.email,
      profile.address,
      profile.serviceId,
      profile.experienceYears,
      request.user.id
    );
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return response.status(409).json({ error: "That phone number or email is already connected to another account." });
    }
    throw error;
  }

  return response.json({ user: publicUser(getUserById.get(request.user.id)) });
}));

app.post("/api/providers/listing", authRateLimit, requireAuthenticated, (request, response) => {
  if (request.user.role !== "provider") {
    return response.status(403).json({ error: "Only provider accounts can manage a service profile." });
  }
  const { enabled } = request.body || {};
  if (typeof enabled !== "boolean") {
    return response.status(400).json({ error: "Choose whether your service profile is listed." });
  }

  database.prepare("UPDATE users SET is_listed = ? WHERE id = ?")
    .run(Number(enabled), request.user.id);
  return response.json({ user: publicUser(getUserById.get(request.user.id)) });
});

app.put(
  "/api/profile/photo",
  requireAuthenticated,
  express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "2mb" }),
  (request, response) => {
    if (!Buffer.isBuffer(request.body) || request.body.length === 0) {
      return response.status(415).json({ error: "Choose a JPG, PNG, or WebP profile picture." });
    }

    const extension = getImageExtension(request.body);
    const contentTypes = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
    if (!extension || request.get("content-type") !== contentTypes[extension]) {
      return response.status(415).json({ error: "The selected file is not a supported image." });
    }

    fs.mkdirSync(profileImageDirectory, { recursive: true });
    const filename = `${crypto.randomUUID()}.${extension}`;
    const destination = path.join(profileImageDirectory, filename);
    fs.writeFileSync(destination, request.body, { flag: "wx" });
    try {
      database.prepare("UPDATE users SET profile_image_path = ? WHERE id = ?")
        .run(filename, request.user.id);
    } catch (error) {
      fs.unlinkSync(destination);
      throw error;
    }

    if (request.user.profile_image_path) {
      removeProfileImage(request.user.profile_image_path);
    }
    return response.json({ user: publicUser(getUserById.get(request.user.id)) });
  }
);

app.delete("/api/profile/photo", requireAuthenticated, (request, response) => {
  const imagePath = request.user.profile_image_path;
  database.prepare("UPDATE users SET profile_image_path = NULL WHERE id = ?")
    .run(request.user.id);
  if (imagePath) {
    removeProfileImage(imagePath);
  }
  return response.json({ user: publicUser(getUserById.get(request.user.id)) });
});

app.post("/api/auth/logout", (request, response) => {
  const token = request.cookies[cookieName];
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    deleteSession.run(hashToken(token));
  }

  response.clearCookie(cookieName, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "strict",
    path: "/"
  });
  return response.json({ success: true });
});

app.get("/api/bookings", requireCustomer, (request, response) => {
  const bookings = database.prepare(`
    SELECT bookings.id, bookings.service_id AS serviceId,
      bookings.service_name AS serviceName, providers.name AS providerName,
      bookings.scheduled_date AS date, bookings.scheduled_time AS time,
      bookings.address, bookings.status, bookings.created_at AS createdAt
    FROM bookings
    LEFT JOIN users AS providers ON providers.id = bookings.provider_id
    WHERE bookings.user_id = ?
    ORDER BY bookings.scheduled_date DESC, bookings.scheduled_time DESC, bookings.id DESC
  `).all(request.user.id);
  return response.json({ bookings });
});

app.post("/api/bookings", requireCustomer, asyncRoute(async (request, response) => {
  const { serviceId, providerId: requestedProviderId, date, time, address } = request.body || {};
  const service = typeof serviceId === "string" ? servicesById.get(serviceId) : null;
  const providerId = requestedProviderId === undefined || requestedProviderId === null ||
    requestedProviderId === ""
    ? null
    : Number(requestedProviderId);
  const provider = providerId === null
    ? null
    : Number.isSafeInteger(providerId) && providerId > 0
      ? database.prepare(`
        SELECT id, name, service_id AS serviceId, phone,
          whatsapp_notifications_opt_in AS whatsappNotificationsOptIn
        FROM users
        WHERE id = ? AND role = 'provider' AND is_listed = 1
      `).get(providerId)
      : null;
  const validDate = typeof date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) &&
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date &&
    date >= new Date().toISOString().slice(0, 10);
  const validTime = typeof time === "string" &&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
  const cleanAddress = typeof address === "string" ? address.trim() : "";

  if (!service || (providerId !== null && (!provider || provider.serviceId !== service.id)) ||
      !validDate || !validTime || cleanAddress.length < 5 || cleanAddress.length > 200) {
    return response.status(400).json({
      error: "Choose an available provider and service, a valid date and time, and enter a location between 5 and 200 characters."
    });
  }

  const result = database.prepare(`
    INSERT INTO bookings (
      user_id, provider_id, service_id, service_name, scheduled_date, scheduled_time, address
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(request.user.id, providerId, service.id, service.name, date, time, cleanAddress);

  let notification = { sent: false, reason: "provider_not_selected" };
  if (provider && provider.whatsappNotificationsOptIn) {
    try {
      await sendWhatsAppTemplate(
        provider.phone,
        process.env.WHATSAPP_BOOKING_TEMPLATE_NAME || "servhub_booking_alert",
        process.env.WHATSAPP_BOOKING_TEMPLATE_LANGUAGE || "en_US",
        [{
          type: "body",
          parameters: [
            { type: "text", text: String(result.lastInsertRowid) },
            { type: "text", text: service.name },
            { type: "text", text: request.user.name },
            { type: "text", text: request.user.phone },
            { type: "text", text: date },
            { type: "text", text: time },
            { type: "text", text: cleanAddress }
          ]
        }]
      );
      notification = { sent: true };
    } catch (error) {
      console.error(`Could not send booking alert for booking ${result.lastInsertRowid}:`, error.message);
      notification = { sent: false, reason: "delivery_failed" };
    }
  } else if (provider) {
    notification = { sent: false, reason: "provider_not_opted_in" };
  }

  return response.status(201).json({
    booking: {
      id: Number(result.lastInsertRowid),
      serviceId: service.id,
      serviceName: service.name,
      providerName: provider ? provider.name : null,
      date,
      time,
      address: cleanAddress,
      status: "pending"
    },
    notification
  });
}));

app.use("/api", (request, response) => {
  response.status(404).json({ error: "API endpoint not found." });
});

app.use((error, request, response, next) => {
  if (response.headersSent) {
    return next(error);
  }

  console.error(error);
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
    ? error.status
    : 500;
  const message = status === 400
    ? "Invalid request body."
    : status === 413
      ? "Request body is too large."
      : "Something went wrong. Please try again.";
  return response.status(status).json({ error: message });
});

const server = app.listen(port, () => {
  console.log(`ServHub is running at http://localhost:${port}`);
});

function shutdown() {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
