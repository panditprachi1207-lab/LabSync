import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { db, initSchema, seedIfEmpty, hashPassword, verifyPassword } from './db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const PORT = Number(process.env.PORT || 4000);
const JWT_SECRET = process.env.JWT_SECRET || 'labsync-dev-secret-change-in-production';

initSchema();
seedIfEmpty();

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

// --- Token helpers (HMAC-SHA256) ---
function signToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (parsed.exp && parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeUser(row) {
  if (!row) return null;
  const { password_hash, ...rest } = row;
  return { ...rest, is_active: Boolean(rest.is_active) };
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const decoded = verifyToken(token);
  if (!decoded?.sub) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const user = db.prepare(`
    SELECT p.*, d.name AS department_name, d.code AS department_code
    FROM profiles p
    LEFT JOIN departments d ON d.id = p.department_id
    WHERE p.id = ?
  `).get(decoded.sub);
  if (!user || !user.is_active) {
    return res.status(401).json({ error: 'User account not found or deactivated' });
  }
  req.user = sanitizeUser(user);
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this action' });
    }
    next();
  };
}

// --- Multer Upload (strict MIME & 5MB limit) ---
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = file.mimetype === 'image/png' ? '.png' : file.mimetype === 'image/webp' ? '.webp' : '.jpg';
    cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      return cb(new Error('Only JPEG, PNG, and WebP images under 5MB are allowed.'));
    }
    cb(null, true);
  },
});

function createNotification({ userId, title, message, type = 'system', entityType = null, entityId = null }) {
  db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, type, related_entity_type, related_entity_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(crypto.randomUUID(), userId, title, message, type, entityType, entityId);
}

function notifyRoles(roles, payload) {
  const placeholders = roles.map(() => '?').join(', ');
  const users = db.prepare(`SELECT id FROM profiles WHERE role IN (${placeholders}) AND is_active = 1`).all(...roles);
  for (const u of users) {
    createNotification({ ...payload, userId: u.id });
  }
}

// --- Health ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: 'local-express-sqlite', timestamp: new Date().toISOString() });
});

// --- Auth ---
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  const user = db.prepare(`
    SELECT p.*, d.name AS department_name, d.code AS department_code
    FROM profiles p
    LEFT JOIN departments d ON d.id = p.department_id
    WHERE lower(p.email) = lower(?)
  `).get(String(email).trim());

  if (!user || !verifyPassword(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Invalid college email or password' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'This account has been deactivated by an administrator' });
  }
  const safeUser = sanitizeUser(user);
  const token = signToken({ sub: safeUser.id, role: safeUser.role });
  res.json({ token, user: safeUser });
});

app.post('/api/auth/register', (req, res) => {
  const { email, password, full_name, department_id, roll_or_emp_id, phone } = req.body || {};
  if (!email || !password || !full_name) {
    return res.status(400).json({ error: 'Full name, email, and password are required' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  const existing = db.prepare('SELECT id FROM profiles WHERE lower(email) = lower(?)').get(String(email).trim());
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }
  const id = `user-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO profiles (id, email, password_hash, full_name, role, department_id, roll_or_emp_id, phone, is_active)
    VALUES (?, ?, ?, ?, 'student', ?, ?, ?, 1)
  `).run(
    id,
    String(email).trim().toLowerCase(),
    hashPassword(String(password)),
    String(full_name).trim(),
    department_id || null,
    roll_or_emp_id || null,
    phone || null
  );
  const created = db.prepare(`
    SELECT p.*, d.name AS department_name, d.code AS department_code
    FROM profiles p
    LEFT JOIN departments d ON d.id = p.department_id
    WHERE p.id = ?
  `).get(id);
  const safeUser = sanitizeUser(created);
  const token = signToken({ sub: safeUser.id, role: safeUser.role });
  res.status(201).json({ token, user: safeUser });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.patch('/api/auth/me', requireAuth, (req, res) => {
  const { full_name, phone, department_id, roll_or_emp_id } = req.body || {};
  db.prepare(`
    UPDATE profiles
    SET full_name = COALESCE(?, full_name),
        phone = COALESCE(?, phone),
        department_id = COALESCE(?, department_id),
        roll_or_emp_id = COALESCE(?, roll_or_emp_id),
        updated_at = datetime('now')
    WHERE id = ?
  `).run(full_name || null, phone ?? null, department_id ?? null, roll_or_emp_id ?? null, req.user.id);

  const updated = db.prepare(`
    SELECT p.*, d.name AS department_name, d.code AS department_code
    FROM profiles p
    LEFT JOIN departments d ON d.id = p.department_id
    WHERE p.id = ?
  `).get(req.user.id);
  res.json({ user: sanitizeUser(updated) });
});

// --- Upload ---
app.post('/api/upload', requireAuth, (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Image upload failed' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided' });
    }
    res.status(201).json({ url: `/uploads/${req.file.filename}` });
  });
});

// --- Departments ---
app.get('/api/departments', requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT d.*,
      (SELECT COUNT(*) FROM laboratories l WHERE l.department_id = d.id) AS lab_count,
      (SELECT COUNT(*) FROM equipment e WHERE e.department_id = d.id) AS equipment_count
    FROM departments d
    ORDER BY d.name ASC
  `).all();
  res.json(rows);
});

app.post('/api/departments', requireAuth, requireRole('admin'), (req, res) => {
  const { name, code, head_name, description } = req.body || {};
  if (!name || !code) return res.status(400).json({ error: 'Department name and code are required' });
  const id = `dept-${crypto.randomUUID().slice(0, 8)}`;
  try {
    db.prepare('INSERT INTO departments (id, name, code, head_name, description) VALUES (?, ?, ?, ?, ?)')
      .run(id, name.trim(), code.trim().toUpperCase(), head_name || null, description || null);
    const created = db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
    res.status(201).json(created);
  } catch (err) {
    res.status(409).json({ error: 'Department name or code already exists' });
  }
});

app.patch('/api/departments/:id', requireAuth, requireRole('admin'), (req, res) => {
  const { name, code, head_name, description } = req.body || {};
  db.prepare(`
    UPDATE departments
    SET name = COALESCE(?, name),
        code = COALESCE(?, code),
        head_name = COALESCE(?, head_name),
        description = COALESCE(?, description)
    WHERE id = ?
  `).run(name || null, code ? code.toUpperCase() : null, head_name ?? null, description ?? null, req.params.id);
  const updated = db.prepare('SELECT * FROM departments WHERE id = ?').get(req.params.id);
  if (!updated) return res.status(404).json({ error: 'Department not found' });
  res.json(updated);
});

app.delete('/api/departments/:id', requireAuth, requireRole('admin'), (req, res) => {
  try {
    const info = db.prepare('DELETE FROM departments WHERE id = ?').run(req.params.id);
    if (!info.changes) return res.status(404).json({ error: 'Department not found' });
    res.json({ deleted: true });
  } catch {
    res.status(409).json({ error: 'Cannot delete department that still has laboratories or equipment' });
  }
});

// --- Users / Profiles ---
app.get('/api/users', requireAuth, requireRole('staff', 'admin'), (_req, res) => {
  const rows = db.prepare(`
    SELECT p.id, p.email, p.full_name, p.role, p.department_id, p.roll_or_emp_id, p.phone, p.is_active, p.created_at,
           d.name AS department_name, d.code AS department_code
    FROM profiles p
    LEFT JOIN departments d ON d.id = p.department_id
    ORDER BY p.role ASC, p.full_name ASC
  `).all();
  res.json(rows.map((u) => ({ ...u, is_active: Boolean(u.is_active) })));
});

app.post('/api/users', requireAuth, requireRole('admin'), (req, res) => {
  const { email, password, full_name, role, department_id, roll_or_emp_id, phone } = req.body || {};
  if (!email || !password || !full_name || !['student', 'staff', 'admin'].includes(role)) {
    return res.status(400).json({ error: 'Valid name, email, password, and role are required' });
  }
  const existing = db.prepare('SELECT id FROM profiles WHERE lower(email) = lower(?)').get(email.trim());
  if (existing) return res.status(409).json({ error: 'Email already registered' });
  const id = `user-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO profiles (id, email, password_hash, full_name, role, department_id, roll_or_emp_id, phone, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(id, email.trim().toLowerCase(), hashPassword(password), full_name.trim(), role, department_id || null, roll_or_emp_id || null, phone || null);
  const created = db.prepare(`
    SELECT p.id, p.email, p.full_name, p.role, p.department_id, p.roll_or_emp_id, p.phone, p.is_active, p.created_at,
           d.name AS department_name, d.code AS department_code
    FROM profiles p LEFT JOIN departments d ON d.id = p.department_id WHERE p.id = ?
  `).get(id);
  res.status(201).json({ ...created, is_active: Boolean(created.is_active) });
});

app.patch('/api/users/:id', requireAuth, requireRole('admin'), (req, res) => {
  const { full_name, role, department_id, roll_or_emp_id, phone, is_active } = req.body || {};
  if (role && !['student', 'staff', 'admin'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  db.prepare(`
    UPDATE profiles
    SET full_name = COALESCE(?, full_name),
        role = COALESCE(?, role),
        department_id = COALESCE(?, department_id),
        roll_or_emp_id = COALESCE(?, roll_or_emp_id),
        phone = COALESCE(?, phone),
        is_active = COALESCE(?, is_active),
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    full_name || null,
    role || null,
    department_id !== undefined ? department_id : null,
    roll_or_emp_id ?? null,
    phone ?? null,
    typeof is_active === 'boolean' ? (is_active ? 1 : 0) : null,
    req.params.id
  );
  const updated = db.prepare(`
    SELECT p.id, p.email, p.full_name, p.role, p.department_id, p.roll_or_emp_id, p.phone, p.is_active, p.created_at,
           d.name AS department_name, d.code AS department_code
    FROM profiles p LEFT JOIN departments d ON d.id = p.department_id WHERE p.id = ?
  `).get(req.params.id);
  if (!updated) return res.status(404).json({ error: 'User not found' });
  res.json({ ...updated, is_active: Boolean(updated.is_active) });
});

// --- Laboratories ---
app.get('/api/laboratories', requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT l.*,
      d.name AS department_name, d.code AS department_code,
      p.full_name AS incharge_name,
      (SELECT COUNT(*) FROM equipment e WHERE e.laboratory_id = l.id) AS equipment_count,
      (SELECT COUNT(*) FROM equipment e WHERE e.laboratory_id = l.id AND e.condition IN ('Excellent', 'Good')) AS operational_count,
      (SELECT COUNT(*) FROM maintenance_tasks m WHERE m.laboratory_id = l.id AND m.status NOT IN ('Verified', 'Closed')) AS open_maintenance_count
    FROM laboratories l
    JOIN departments d ON d.id = l.department_id
    LEFT JOIN profiles p ON p.id = l.incharge_id
    ORDER BY l.name ASC
  `).all();
  res.json(rows);
});

app.post('/api/laboratories', requireAuth, requireRole('admin'), (req, res) => {
  const { name, code, department_id, building, room_number, capacity, incharge_id, status, description } = req.body || {};
  if (!name || !code || !department_id || !building || !room_number) {
    return res.status(400).json({ error: 'Name, code, department, building, and room number are required' });
  }
  const id = `lab-${crypto.randomUUID().slice(0, 8)}`;
  try {
    db.prepare(`
      INSERT INTO laboratories (id, name, code, department_id, building, room_number, capacity, incharge_id, status, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, name.trim(), code.trim().toUpperCase(), department_id, building.trim(), room_number.trim(), Number(capacity) || 30, incharge_id || null, status || 'Active', description || null);
    const created = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(id);
    res.status(201).json(created);
  } catch {
    res.status(409).json({ error: 'Laboratory code already exists or invalid department' });
  }
});

app.patch('/api/laboratories/:id', requireAuth, requireRole('admin'), (req, res) => {
  const { name, code, department_id, building, room_number, capacity, incharge_id, status, description } = req.body || {};
  db.prepare(`
    UPDATE laboratories
    SET name = COALESCE(?, name),
        code = COALESCE(?, code),
        department_id = COALESCE(?, department_id),
        building = COALESCE(?, building),
        room_number = COALESCE(?, room_number),
        capacity = COALESCE(?, capacity),
        incharge_id = COALESCE(?, incharge_id),
        status = COALESCE(?, status),
        description = COALESCE(?, description),
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    name || null,
    code ? code.toUpperCase() : null,
    department_id || null,
    building || null,
    room_number || null,
    capacity ? Number(capacity) : null,
    incharge_id !== undefined ? incharge_id : null,
    status || null,
    description ?? null,
    req.params.id
  );
  const updated = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(req.params.id);
  if (!updated) return res.status(404).json({ error: 'Laboratory not found' });
  res.json(updated);
});

app.delete('/api/laboratories/:id', requireAuth, requireRole('admin'), (req, res) => {
  try {
    const info = db.prepare('DELETE FROM laboratories WHERE id = ?').run(req.params.id);
    if (!info.changes) return res.status(404).json({ error: 'Laboratory not found' });
    res.json({ deleted: true });
  } catch {
    res.status(409).json({ error: 'Cannot delete laboratory with registered equipment' });
  }
});

// --- Equipment ---
const EQUIPMENT_SELECT = `
  SELECT e.*,
    l.name AS laboratory_name, l.code AS laboratory_code, l.building, l.room_number,
    d.name AS department_name, d.code AS department_code
  FROM equipment e
  JOIN laboratories l ON l.id = e.laboratory_id
  JOIN departments d ON d.id = e.department_id
`;

app.get('/api/equipment', requireAuth, (_req, res) => {
  const rows = db.prepare(`${EQUIPMENT_SELECT} ORDER BY e.created_at DESC, e.equipment_code ASC`).all();
  res.json(rows);
});

app.get('/api/equipment/lookup/:code', requireAuth, (req, res) => {
  const raw = decodeURIComponent(req.params.code).trim();
  const normalized = raw.replace(/^LABSYNC:/i, '');
  const item = db.prepare(`
    ${EQUIPMENT_SELECT}
    WHERE lower(e.id) = lower(?)
       OR lower(e.equipment_code) = lower(?)
       OR lower(e.qr_code) = lower(?)
       OR lower(e.qr_code) = lower(?)
  `).get(raw, normalized, raw, `LABSYNC:${normalized}`);

  if (!item) {
    return res.status(404).json({ error: `No equipment found matching "${raw}"` });
  }
  const history = db.prepare(`
    SELECT h.*, p.full_name AS performed_by_name, p.role AS performed_by_role
    FROM maintenance_history h
    LEFT JOIN profiles p ON p.id = h.performed_by
    WHERE h.equipment_id = ?
    ORDER BY h.created_at DESC
  `).all(item.id);
  const faults = db.prepare(`
    SELECT f.*, p.full_name AS reporter_name
    FROM fault_reports f
    LEFT JOIN profiles p ON p.id = f.reported_by
    WHERE f.equipment_id = ?
    ORDER BY f.reported_at DESC
  `).all(item.id);

  res.json({ equipment: item, history, faults });
});

app.post('/api/equipment', requireAuth, requireRole('staff', 'admin'), (req, res) => {
  const body = req.body || {};
  if (!body.equipment_code || !body.name || !body.category || !body.laboratory_id || !body.manufacturer || !body.model_number || !body.purchase_date) {
    return res.status(400).json({ error: 'Required equipment fields are missing' });
  }
  const lab = db.prepare('SELECT department_id FROM laboratories WHERE id = ?').get(body.laboratory_id);
  if (!lab) return res.status(400).json({ error: 'Selected laboratory does not exist' });

  const id = `eq-${crypto.randomUUID().slice(0, 8)}`;
  const code = String(body.equipment_code).trim().toUpperCase();
  const qr = body.qr_code ? String(body.qr_code).trim() : `LABSYNC:${code}`;
  try {
    db.prepare(`
      INSERT INTO equipment (
        id, equipment_code, name, category, laboratory_id, department_id,
        manufacturer, model_number, purchase_date, purchase_cost, warranty_expiry,
        condition, availability_status, last_maintenance_date, next_maintenance_date,
        image_url, qr_code, criticality, specs
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      code,
      body.name.trim(),
      body.category.trim(),
      body.laboratory_id,
      body.department_id || lab.department_id,
      body.manufacturer.trim(),
      body.model_number.trim(),
      body.purchase_date,
      Number(body.purchase_cost) || 0,
      body.warranty_expiry || null,
      body.condition || 'Good',
      body.availability_status || 'Available',
      body.last_maintenance_date || null,
      body.next_maintenance_date || null,
      body.image_url || null,
      qr,
      body.criticality || 'Medium',
      body.specs || null
    );
    const created = db.prepare(`${EQUIPMENT_SELECT} WHERE e.id = ?`).get(id);
    res.status(201).json(created);
  } catch (err) {
    res.status(409).json({ error: 'Equipment ID or QR code already exists' });
  }
});

app.patch('/api/equipment/:id', requireAuth, requireRole('staff', 'admin'), (req, res) => {
  const existing = db.prepare('SELECT * FROM equipment WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Equipment not found' });

  const b = req.body || {};
  let deptId = b.department_id || existing.department_id;
  if (b.laboratory_id && b.laboratory_id !== existing.laboratory_id) {
    const lab = db.prepare('SELECT department_id FROM laboratories WHERE id = ?').get(b.laboratory_id);
    if (lab) deptId = lab.department_id;
  }

  db.prepare(`
    UPDATE equipment SET
      equipment_code = ?,
      name = ?,
      category = ?,
      laboratory_id = ?,
      department_id = ?,
      manufacturer = ?,
      model_number = ?,
      purchase_date = ?,
      purchase_cost = ?,
      warranty_expiry = ?,
      condition = ?,
      availability_status = ?,
      last_maintenance_date = ?,
      next_maintenance_date = ?,
      image_url = ?,
      criticality = ?,
      specs = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    b.equipment_code ? String(b.equipment_code).trim().toUpperCase() : existing.equipment_code,
    b.name ?? existing.name,
    b.category ?? existing.category,
    b.laboratory_id ?? existing.laboratory_id,
    deptId,
    b.manufacturer ?? existing.manufacturer,
    b.model_number ?? existing.model_number,
    b.purchase_date ?? existing.purchase_date,
    b.purchase_cost !== undefined ? Number(b.purchase_cost) : existing.purchase_cost,
    b.warranty_expiry !== undefined ? b.warranty_expiry : existing.warranty_expiry,
    b.condition ?? existing.condition,
    b.availability_status ?? existing.availability_status,
    b.last_maintenance_date !== undefined ? b.last_maintenance_date : existing.last_maintenance_date,
    b.next_maintenance_date !== undefined ? b.next_maintenance_date : existing.next_maintenance_date,
    b.image_url !== undefined ? b.image_url : existing.image_url,
    b.criticality ?? existing.criticality,
    b.specs !== undefined ? b.specs : existing.specs,
    req.params.id
  );
  const updated = db.prepare(`${EQUIPMENT_SELECT} WHERE e.id = ?`).get(req.params.id);
  res.json(updated);
});

app.delete('/api/equipment/:id', requireAuth, requireRole('admin'), (req, res) => {
  const info = db.prepare('DELETE FROM equipment WHERE id = ?').run(req.params.id);
  if (!info.changes) return res.status(404).json({ error: 'Equipment not found' });
  res.json({ deleted: true });
});

// --- Fault Reports ---
app.get('/api/faults', requireAuth, (req, res) => {
  const isStaff = req.user.role === 'staff' || req.user.role === 'admin';
  const rows = db.prepare(`
    SELECT f.*,
      e.equipment_code, e.name AS equipment_name, e.category AS equipment_category, e.condition AS equipment_condition,
      l.name AS laboratory_name, l.code AS laboratory_code,
      p.full_name AS reporter_name, p.email AS reporter_email, p.roll_or_emp_id AS reporter_id_code
    FROM fault_reports f
    JOIN equipment e ON e.id = f.equipment_id
    JOIN laboratories l ON l.id = f.laboratory_id
    JOIN profiles p ON p.id = f.reported_by
    ${isStaff ? '' : 'WHERE f.reported_by = ?'}
    ORDER BY f.reported_at DESC
  `).all(...(isStaff ? [] : [req.user.id]));
  res.json(rows);
});

app.post('/api/faults', requireAuth, (req, res) => {
  const { equipment_id, problem_category, severity, description, image_url } = req.body || {};
  if (!equipment_id || !problem_category || !description) {
    return res.status(400).json({ error: 'Equipment, problem category, and description are required' });
  }
  const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(equipment_id);
  if (!eq) return res.status(404).json({ error: 'Equipment not found' });

  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM fault_reports').get();
  const seq = String(countRow.cnt + 1).padStart(4, '0');
  const complaintCode = `CMP-${new Date().getFullYear()}-${seq}`;
  const faultId = `fr-${crypto.randomUUID().slice(0, 8)}`;
  const taskId = `mt-${crypto.randomUUID().slice(0, 8)}`;
  const sev = ['Low', 'Medium', 'High', 'Critical'].includes(severity) ? severity : 'Medium';
  const dueDays = sev === 'Critical' ? 2 : sev === 'High' ? 4 : sev === 'Medium' ? 7 : 14;
  const dueDate = new Date(Date.now() + dueDays * 86400000).toISOString();

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO fault_reports (
        id, complaint_code, equipment_id, laboratory_id, reported_by,
        problem_category, severity, description, image_url, status, reported_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Reported', datetime('now'))
    `).run(faultId, complaintCode, eq.id, eq.laboratory_id, req.user.id, problem_category, sev, description.trim(), image_url || null);

    // Automatically update equipment status to Needs Maintenance (subject to staff verification)
    db.prepare(`
      UPDATE equipment
      SET condition = 'Needs Maintenance', availability_status = 'Maintenance', updated_at = datetime('now')
      WHERE id = ?
    `).run(eq.id);

    // Create maintenance task
    db.prepare(`
      INSERT INTO maintenance_tasks (
        id, fault_report_id, equipment_id, laboratory_id, title, priority, status, notes, due_date
      ) VALUES (?, ?, ?, ?, ?, ?, 'Reported', ?, ?)
    `).run(taskId, faultId, eq.id, eq.laboratory_id, `${eq.name} – ${problem_category}`, sev, description.trim(), dueDate);

    // Log history
    db.prepare(`
      INSERT INTO maintenance_history (
        id, maintenance_task_id, equipment_id, performed_by, previous_status, new_status, action, notes, image_url
      ) VALUES (?, ?, ?, ?, NULL, 'Reported', ?, ?, ?)
    `).run(crypto.randomUUID(), taskId, eq.id, req.user.id, `Fault Reported (${complaintCode})`, description.trim(), image_url || null);

    notifyRoles(['staff', 'admin'], {
      title: `New Fault Reported: ${complaintCode}`,
      message: `${eq.name} (${eq.equipment_code}) flagged for ${problem_category} (${sev} severity) by ${req.user.full_name}.`,
      type: 'fault',
      entityType: 'fault_report',
      entityId: faultId,
    });

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: 'Failed to submit fault report' });
  }

  const created = db.prepare(`
    SELECT f.*,
      e.equipment_code, e.name AS equipment_name, e.category AS equipment_category, e.condition AS equipment_condition,
      l.name AS laboratory_name, l.code AS laboratory_code,
      p.full_name AS reporter_name, p.email AS reporter_email
    FROM fault_reports f
    JOIN equipment e ON e.id = f.equipment_id
    JOIN laboratories l ON l.id = f.laboratory_id
    JOIN profiles p ON p.id = f.reported_by
    WHERE f.id = ?
  `).get(faultId);
  res.status(201).json(created);
});

// --- Maintenance Tasks & History ---
const TASK_SELECT = `
  SELECT m.*,
    e.equipment_code, e.name AS equipment_name, e.category AS equipment_category, e.condition AS equipment_condition, e.criticality AS equipment_criticality,
    l.name AS laboratory_name, l.code AS laboratory_code,
    fr.complaint_code, fr.problem_category, fr.reported_by, fr.image_url AS fault_image_url,
    rep.full_name AS reporter_name,
    tech.full_name AS assigned_to_name
  FROM maintenance_tasks m
  JOIN equipment e ON e.id = m.equipment_id
  JOIN laboratories l ON l.id = m.laboratory_id
  LEFT JOIN fault_reports fr ON fr.id = m.fault_report_id
  LEFT JOIN profiles rep ON rep.id = fr.reported_by
  LEFT JOIN profiles tech ON tech.id = m.assigned_to
`;

app.get('/api/maintenance', requireAuth, (_req, res) => {
  const rows = db.prepare(`${TASK_SELECT} ORDER BY m.created_at DESC`).all();
  res.json(rows);
});

app.get('/api/maintenance/history', requireAuth, (req, res) => {
  const eqId = req.query.equipment_id;
  const rows = db.prepare(`
    SELECT h.*,
      e.equipment_code, e.name AS equipment_name,
      p.full_name AS performed_by_name, p.role AS performed_by_role
    FROM maintenance_history h
    JOIN equipment e ON e.id = h.equipment_id
    LEFT JOIN profiles p ON p.id = h.performed_by
    ${eqId ? 'WHERE h.equipment_id = ?' : ''}
    ORDER BY h.created_at DESC
  `).all(...(eqId ? [String(eqId)] : []));
  res.json(rows);
});

app.post('/api/maintenance', requireAuth, requireRole('staff', 'admin'), (req, res) => {
  const { equipment_id, title, priority, assigned_to, notes, due_date } = req.body || {};
  if (!equipment_id || !title) {
    return res.status(400).json({ error: 'Equipment and task title are required' });
  }
  const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(equipment_id);
  if (!eq) return res.status(404).json({ error: 'Equipment not found' });

  const id = `mt-${crypto.randomUUID().slice(0, 8)}`;
  const initialStatus = assigned_to ? 'Assigned' : 'Reported';

  db.prepare(`
    INSERT INTO maintenance_tasks (
      id, equipment_id, laboratory_id, assigned_to, assigned_by, title, priority, status, notes, due_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, eq.id, eq.laboratory_id, assigned_to || null, req.user.id, title.trim(), priority || 'Medium', initialStatus, notes || null, due_date || null);

  db.prepare(`
    INSERT INTO maintenance_history (
      id, maintenance_task_id, equipment_id, performed_by, previous_status, new_status, action, notes
    ) VALUES (?, ?, ?, ?, NULL, ?, 'Maintenance Task Scheduled', ?)
  `).run(crypto.randomUUID(), id, eq.id, req.user.id, initialStatus, notes || title);

  if (assigned_to) {
    createNotification({
      userId: assigned_to,
      title: 'Maintenance Task Assigned',
      message: `You were assigned: ${title} (${eq.equipment_code}).`,
      type: 'maintenance',
      entityType: 'maintenance_task',
      entityId: id,
    });
  }

  const created = db.prepare(`${TASK_SELECT} WHERE m.id = ?`).get(id);
  res.status(201).json(created);
});

app.patch('/api/maintenance/:id', requireAuth, requireRole('staff', 'admin'), (req, res) => {
  const task = db.prepare('SELECT * FROM maintenance_tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Maintenance task not found' });

  const {
    status,
    priority,
    assigned_to,
    notes,
    repair_cost,
    repair_image_url,
    due_date,
    mark_equipment_operational,
  } = req.body || {};

  const VALID_STATUSES = ['Reported', 'Under Review', 'Assigned', 'In Progress', 'Resolved', 'Verified', 'Closed'];
  const nextStatus = status && VALID_STATUSES.includes(status) ? status : task.status;
  const nextCost = repair_cost !== undefined ? Number(repair_cost) : task.repair_cost;
  const nowIso = new Date().toISOString();
  const todayDate = nowIso.slice(0, 10);
  const nextScheduled = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);

  const resolvedAt = nextStatus === 'Resolved' && !task.resolved_at ? nowIso : task.resolved_at;
  const verifiedAt = nextStatus === 'Verified' && !task.verified_at ? nowIso : task.verified_at;
  const closedAt = nextStatus === 'Closed' && !task.closed_at ? nowIso : task.closed_at;

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE maintenance_tasks SET
        status = ?,
        priority = COALESCE(?, priority),
        assigned_to = ?,
        assigned_by = COALESCE(assigned_by, ?),
        notes = COALESCE(?, notes),
        repair_cost = ?,
        repair_image_url = COALESCE(?, repair_image_url),
        due_date = COALESCE(?, due_date),
        resolved_at = ?,
        verified_at = ?,
        closed_at = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      nextStatus,
      priority || null,
      assigned_to !== undefined ? (assigned_to || null) : task.assigned_to,
      assigned_to ? req.user.id : null,
      notes ?? null,
      Number.isFinite(nextCost) ? nextCost : task.repair_cost,
      repair_image_url || null,
      due_date || null,
      resolvedAt,
      verifiedAt,
      closedAt,
      task.id
    );

    if (task.fault_report_id) {
      db.prepare(`UPDATE fault_reports SET status = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(nextStatus, task.fault_report_id);
    }

    // Sync equipment state cleanly with workflow lifecycle
    if (nextStatus === 'In Progress') {
      db.prepare(`UPDATE equipment SET condition = 'Under Repair', availability_status = 'Maintenance', updated_at = datetime('now') WHERE id = ?`)
        .run(task.equipment_id);
    } else if (nextStatus === 'Verified' || nextStatus === 'Closed' || mark_equipment_operational) {
      db.prepare(`
        UPDATE equipment
        SET condition = 'Good',
            availability_status = 'Available',
            last_maintenance_date = ?,
            next_maintenance_date = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(todayDate, nextScheduled, task.equipment_id);
    }

    const actionLabel =
      nextStatus !== task.status
        ? `Status moved to ${nextStatus}`
        : assigned_to && assigned_to !== task.assigned_to
          ? 'Technician Assigned'
          : 'Maintenance Record Updated';

    db.prepare(`
      INSERT INTO maintenance_history (
        id, maintenance_task_id, equipment_id, performed_by, previous_status, new_status, action, notes, cost, image_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      task.id,
      task.equipment_id,
      req.user.id,
      task.status,
      nextStatus,
      actionLabel,
      notes || task.notes || '',
      Number.isFinite(nextCost) ? nextCost : 0,
      repair_image_url || null
    );

    // Notify reporter if linked to a fault report
    if (task.fault_report_id) {
      const fr = db.prepare('SELECT reported_by, complaint_code FROM fault_reports WHERE id = ?').get(task.fault_report_id);
      if (fr?.reported_by && fr.reported_by !== req.user.id) {
        createNotification({
          userId: fr.reported_by,
          title: `Complaint ${fr.complaint_code}: ${nextStatus}`,
          message: `Your reported fault status was updated to ${nextStatus} by ${req.user.full_name}.`,
          type: 'maintenance',
          entityType: 'maintenance_task',
          entityId: task.id,
        });
      }
    }

    if (assigned_to && assigned_to !== task.assigned_to && assigned_to !== req.user.id) {
      createNotification({
        userId: assigned_to,
        title: `Assigned Maintenance Task`,
        message: `You were assigned "${task.title}" (${priority || task.priority} priority).`,
        type: 'maintenance',
        entityType: 'maintenance_task',
        entityId: task.id,
      });
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: 'Failed to update maintenance task' });
  }

  const updated = db.prepare(`${TASK_SELECT} WHERE m.id = ?`).get(task.id);
  res.json(updated);
});

// --- Laboratory Bookings ---
const BOOKING_SELECT = `
  SELECT b.*,
    l.name AS laboratory_name, l.code AS laboratory_code, l.building, l.room_number,
    req_u.full_name AS requester_name, req_u.email AS requester_email, req_u.role AS requester_role,
    rev_u.full_name AS reviewer_name
  FROM laboratory_bookings b
  JOIN laboratories l ON l.id = b.laboratory_id
  JOIN profiles req_u ON req_u.id = b.requested_by
  LEFT JOIN profiles rev_u ON rev_u.id = b.reviewed_by
`;

function findOverlappingApprovedBooking({ laboratoryId, bookingDate, startTime, endTime, excludeId = null }) {
  return db.prepare(`
    SELECT booking_code, start_time, end_time
    FROM laboratory_bookings
    WHERE laboratory_id = ?
      AND booking_date = ?
      AND status = 'Approved'
      AND id <> ?
      AND start_time < ?
      AND end_time > ?
  `).get(laboratoryId, bookingDate, excludeId || '', endTime, startTime);
}

app.get('/api/bookings', requireAuth, (_req, res) => {
  const rows = db.prepare(`${BOOKING_SELECT} ORDER BY b.booking_date ASC, b.start_time ASC`).all();
  res.json(rows);
});

app.post('/api/bookings', requireAuth, (req, res) => {
  const { laboratory_id, booking_date, start_time, end_time, purpose, attendees_count } = req.body || {};
  if (!laboratory_id || !booking_date || !start_time || !end_time || !purpose) {
    return res.status(400).json({ error: 'Laboratory, date, start time, end time, and purpose are required' });
  }
  if (end_time <= start_time) {
    return res.status(400).json({ error: 'End time must be after start time' });
  }
  const lab = db.prepare('SELECT * FROM laboratories WHERE id = ?').get(laboratory_id);
  if (!lab) return res.status(404).json({ error: 'Laboratory not found' });
  if (lab.status === 'Closed') {
    return res.status(409).json({ error: `${lab.name} is currently closed and cannot be booked.` });
  }

  const conflict = findOverlappingApprovedBooking({
    laboratoryId: laboratory_id,
    bookingDate: booking_date,
    startTime: start_time,
    endTime: end_time,
  });
  if (conflict) {
    return res.status(409).json({
      error: `Time slot conflicts with approved booking ${conflict.booking_code} (${conflict.start_time}–${conflict.end_time}).`,
    });
  }

  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM laboratory_bookings').get();
  const bookingCode = `BK-${new Date().getFullYear()}-${String(countRow.cnt + 1).padStart(3, '0')}`;
  const id = `bk-${crypto.randomUUID().slice(0, 8)}`;

  db.prepare(`
    INSERT INTO laboratory_bookings (
      id, booking_code, laboratory_id, requested_by, booking_date, start_time, end_time,
      purpose, attendees_count, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')
  `).run(id, bookingCode, laboratory_id, req.user.id, booking_date, start_time, end_time, purpose.trim(), Number(attendees_count) || 1);

  notifyRoles(['staff', 'admin'], {
    title: `New Lab Booking Request: ${bookingCode}`,
    message: `${req.user.full_name} requested ${lab.name} on ${booking_date} (${start_time}–${end_time}).`,
    type: 'booking',
    entityType: 'booking',
    entityId: id,
  });

  const created = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(id);
  res.status(201).json(created);
});

app.patch('/api/bookings/:id', requireAuth, (req, res) => {
  const booking = db.prepare('SELECT * FROM laboratory_bookings WHERE id = ?').get(req.params.id);
  if (!booking) return res.status(404).json({ error: 'Booking not found' });

  const { status, review_notes } = req.body || {};
  const isStaff = req.user.role === 'staff' || req.user.role === 'admin';

  if (status === 'Cancelled') {
    if (booking.requested_by !== req.user.id && !isStaff) {
      return res.status(403).json({ error: 'You can only cancel your own bookings' });
    }
  } else if (['Approved', 'Rejected'].includes(status)) {
    if (!isStaff) {
      return res.status(403).json({ error: 'Only laboratory staff or administrators can approve or reject bookings' });
    }
    if (status === 'Approved') {
      const conflict = findOverlappingApprovedBooking({
        laboratoryId: booking.laboratory_id,
        bookingDate: booking.booking_date,
        startTime: booking.start_time,
        endTime: booking.end_time,
        excludeId: booking.id,
      });
      if (conflict) {
        return res.status(409).json({
          error: `Cannot approve: conflicts with approved booking ${conflict.booking_code} (${conflict.start_time}–${conflict.end_time}).`,
        });
      }
    }
  } else {
    return res.status(400).json({ error: 'Invalid booking status update' });
  }

  db.prepare(`
    UPDATE laboratory_bookings
    SET status = ?,
        reviewed_by = ?,
        review_notes = COALESCE(?, review_notes),
        updated_at = datetime('now')
    WHERE id = ?
  `).run(status, isStaff ? req.user.id : booking.reviewed_by, review_notes ?? null, booking.id);

  if (booking.requested_by !== req.user.id) {
    createNotification({
      userId: booking.requested_by,
      title: `Booking ${status}: ${booking.booking_code}`,
      message: `Your lab booking for ${booking.booking_date} (${booking.start_time}–${booking.end_time}) was ${status.toLowerCase()}.`,
      type: 'booking',
      entityType: 'booking',
      entityId: booking.id,
    });
  }

  const updated = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(booking.id);
  res.json(updated);
});

// --- Notifications ---
app.get('/api/notifications', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT * FROM notifications
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT 100
  `).all(req.user.id);
  res.json(rows.map((n) => ({ ...n, is_read: Boolean(n.is_read) })));
});

app.patch('/api/notifications/:id/read', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`LabSync API server running on http://localhost:${PORT}`);
});
