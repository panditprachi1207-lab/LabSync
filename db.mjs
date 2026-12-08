import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(__dirname, 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (!fs.existsSync(path.join(UPLOADS_DIR, '.gitkeep'))) {
  fs.writeFileSync(path.join(UPLOADS_DIR, '.gitkeep'), '');
}

const DB_PATH = path.join(DATA_DIR, 'labsync.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      code TEXT UNIQUE NOT NULL,
      head_name TEXT,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('student', 'staff', 'admin')) DEFAULT 'student',
      department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
      roll_or_emp_id TEXT,
      phone TEXT,
      avatar_url TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS laboratories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL,
      department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
      building TEXT NOT NULL,
      room_number TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 30,
      incharge_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      status TEXT NOT NULL CHECK (status IN ('Active', 'Maintenance', 'Closed')) DEFAULT 'Active',
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS equipment (
      id TEXT PRIMARY KEY,
      equipment_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      laboratory_id TEXT NOT NULL REFERENCES laboratories(id) ON DELETE RESTRICT,
      department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
      manufacturer TEXT NOT NULL,
      model_number TEXT NOT NULL,
      purchase_date TEXT NOT NULL,
      purchase_cost REAL NOT NULL DEFAULT 0,
      warranty_expiry TEXT,
      condition TEXT NOT NULL CHECK (condition IN ('Excellent', 'Good', 'Needs Maintenance', 'Under Repair', 'Non-functional')) DEFAULT 'Good',
      availability_status TEXT NOT NULL CHECK (availability_status IN ('Available', 'In Use', 'Reserved', 'Maintenance', 'Unavailable')) DEFAULT 'Available',
      last_maintenance_date TEXT,
      next_maintenance_date TEXT,
      image_url TEXT,
      qr_code TEXT UNIQUE NOT NULL,
      criticality TEXT NOT NULL CHECK (criticality IN ('Low', 'Medium', 'High', 'Critical')) DEFAULT 'Medium',
      specs TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fault_reports (
      id TEXT PRIMARY KEY,
      complaint_code TEXT UNIQUE NOT NULL,
      equipment_id TEXT NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      laboratory_id TEXT NOT NULL REFERENCES laboratories(id) ON DELETE RESTRICT,
      reported_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
      problem_category TEXT NOT NULL CHECK (problem_category IN (
        'Hardware damage', 'Electrical fault', 'Calibration issue', 'Missing component', 'Performance issue', 'Other'
      )),
      severity TEXT NOT NULL CHECK (severity IN ('Low', 'Medium', 'High', 'Critical')) DEFAULT 'Medium',
      description TEXT NOT NULL,
      image_url TEXT,
      status TEXT NOT NULL CHECK (status IN (
        'Reported', 'Under Review', 'Assigned', 'In Progress', 'Resolved', 'Verified', 'Closed'
      )) DEFAULT 'Reported',
      reported_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS maintenance_tasks (
      id TEXT PRIMARY KEY,
      fault_report_id TEXT REFERENCES fault_reports(id) ON DELETE SET NULL,
      equipment_id TEXT NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      laboratory_id TEXT NOT NULL REFERENCES laboratories(id) ON DELETE RESTRICT,
      assigned_to TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      assigned_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      priority TEXT NOT NULL CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')) DEFAULT 'Medium',
      status TEXT NOT NULL CHECK (status IN (
        'Reported', 'Under Review', 'Assigned', 'In Progress', 'Resolved', 'Verified', 'Closed'
      )) DEFAULT 'Reported',
      notes TEXT,
      repair_cost REAL NOT NULL DEFAULT 0,
      repair_image_url TEXT,
      due_date TEXT,
      resolved_at TEXT,
      verified_at TEXT,
      closed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS maintenance_history (
      id TEXT PRIMARY KEY,
      maintenance_task_id TEXT REFERENCES maintenance_tasks(id) ON DELETE CASCADE,
      equipment_id TEXT NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      performed_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      action TEXT NOT NULL,
      notes TEXT,
      cost REAL NOT NULL DEFAULT 0,
      image_url TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS laboratory_bookings (
      id TEXT PRIMARY KEY,
      booking_code TEXT UNIQUE NOT NULL,
      laboratory_id TEXT NOT NULL REFERENCES laboratories(id) ON DELETE CASCADE,
      requested_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      booking_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      purpose TEXT NOT NULL,
      attendees_count INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Cancelled')) DEFAULT 'Pending',
      reviewed_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
      review_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('fault', 'maintenance', 'booking', 'system', 'alert')) DEFAULT 'system',
      related_entity_type TEXT,
      related_entity_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

function daysAgoIso(days) {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString();
}

function dateOffset(days) {
  const d = new Date(Date.now() + days * 86400000);
  return d.toISOString().slice(0, 10);
}

export function seedIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) as count FROM departments').get();
  if (countRow.count > 0) return;

  const deptIds = {
    CSE: 'dept-cse-001',
    ECE: 'dept-ece-002',
    PHY: 'dept-phy-003',
    MECH: 'dept-mech-004',
    CHEM: 'dept-chem-005',
  };

  const insertDept = db.prepare(`
    INSERT INTO departments (id, name, code, head_name, description)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertDept.run(deptIds.CSE, 'Computer Engineering', 'CSE', 'Dr. Vikram Mehta', 'Software systems, networks, AI and embedded computing laboratories');
  insertDept.run(deptIds.ECE, 'Electronics & Communication', 'ECE', 'Dr. Priya Nair', 'Analog/digital electronics, VLSI, signal processing and IoT laboratories');
  insertDept.run(deptIds.PHY, 'Applied Physics', 'PHY', 'Dr. Suresh Iyer', 'Optics, solid-state physics, laser and instrumentation laboratories');
  insertDept.run(deptIds.MECH, 'Mechanical Engineering', 'MECH', 'Prof. Arvind Joshi', 'Manufacturing, CAD/CAM, CNC machining and thermal engineering workshops');
  insertDept.run(deptIds.CHEM, 'Engineering Chemistry', 'CHEM', 'Dr. Kavita Rao', 'Analytical chemistry, spectroscopy and material testing laboratories');

  const userIds = {
    admin: 'user-admin-001',
    staff: 'user-staff-001',
    staff2: 'user-staff-002',
    tech: 'user-tech-001',
    student: 'user-student-001',
    student2: 'user-student-002',
  };

  const insertUser = db.prepare(`
    INSERT INTO profiles (id, email, password_hash, full_name, role, department_id, roll_or_emp_id, phone, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  insertUser.run(userIds.admin, 'admin@labsync.edu', hashPassword('Admin@123'), 'Dr. Rajesh Kulkarni', 'admin', deptIds.CSE, 'EMP-ADM-101', '+91-98201-11001');
  insertUser.run(userIds.staff, 'staff@labsync.edu', hashPassword('Staff@123'), 'Prof. Ananya Deshmukh', 'staff', deptIds.ECE, 'EMP-ECE-204', '+91-98201-22004');
  insertUser.run(userIds.staff2, 'physics.staff@labsync.edu', hashPassword('Staff@123'), 'Rohan Verma (Lab Assistant)', 'staff', deptIds.PHY, 'EMP-PHY-309', '+91-98201-33009');
  insertUser.run(userIds.tech, 'tech@labsync.edu', hashPassword('Staff@123'), 'Sanjay Patil (Senior Technician)', 'staff', deptIds.MECH, 'EMP-TEC-412', '+91-98201-44012');
  insertUser.run(userIds.student, 'student@labsync.edu', hashPassword('Student@123'), 'Aarav Sharma', 'student', deptIds.ECE, '2024ECE042', '+91-98201-55042');
  insertUser.run(userIds.student2, 'meera.student@labsync.edu', hashPassword('Student@123'), 'Meera Nair', 'student', deptIds.CSE, '2024CSE018', '+91-98201-55018');

  const labIds = {
    CSE: 'lab-cse-001',
    ECE: 'lab-ece-002',
    PHY: 'lab-phy-003',
    MECH: 'lab-mech-004',
    CHEM: 'lab-chem-005',
  };

  const insertLab = db.prepare(`
    INSERT INTO laboratories (id, name, code, department_id, building, room_number, capacity, incharge_id, status, description)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertLab.run(labIds.CSE, 'Computer Engineering Lab', 'CSE-LAB-01', deptIds.CSE, 'Academic Block A', 'A-204', 45, userIds.admin, 'Active', 'High-performance workstations, Linux/Windows dual-boot nodes, and enterprise networking racks.');
  insertLab.run(labIds.ECE, 'Electronics Lab', 'ECE-LAB-01', deptIds.ECE, 'Engineering Block B', 'B-102', 36, userIds.staff, 'Active', 'Benchtop oscilloscopes, DC power supplies, signal generators, and embedded systems kits.');
  insertLab.run(labIds.PHY, 'Physics Lab', 'PHY-LAB-01', deptIds.PHY, 'Science Wing', 'S-105', 30, userIds.staff2, 'Active', 'Optical benches, spectrometers, Hall-effect setups, and precision digital meters.');
  insertLab.run(labIds.MECH, 'Mechanical Workshop', 'MECH-WS-01', deptIds.MECH, 'Workshop Complex', 'W-001', 40, userIds.tech, 'Active', 'CNC trainer lathes, milling machines, metrology tools, and welding stations.');
  insertLab.run(labIds.CHEM, 'Chemistry Lab', 'CHEM-LAB-01', deptIds.CHEM, 'Science Wing', 'S-208', 32, userIds.staff2, 'Active', 'UV-Vis spectrophotometers, analytical balances, pH meters, and fume hoods.');

  const eqList = [
    ['eq-001', 'EQ-ECE-001', '100 MHz Digital Storage Oscilloscope', 'Oscilloscope', labIds.ECE, deptIds.ECE, 'Tektronix', 'TBS1102C', '2023-06-15', 68500, '2026-06-15', 'Needs Maintenance', 'Maintenance', dateOffset(-195), dateOffset(-15), 'High', '2-Channel, 1 GS/s sampling rate, 7-inch WVGA color display'],
    ['eq-002', 'EQ-ECE-002', '70 MHz Dual-Channel Oscilloscope', 'Oscilloscope', labIds.ECE, deptIds.ECE, 'Keysight', 'DSOX1202G', '2024-01-20', 74000, '2027-01-20', 'Good', 'Available', dateOffset(-65), dateOffset(115), 'High', '200 Mpts memory, built-in 20 MHz function generator'],
    ['eq-003', 'EQ-ECE-003', 'True-RMS Digital Multimeter', 'Multimeter', labIds.ECE, deptIds.ECE, 'Fluke', '87V Industrial', '2023-08-10', 32000, '2026-08-10', 'Under Repair', 'Maintenance', dateOffset(-140), dateOffset(40), 'Medium', '6000 counts, 0.05% DC accuracy, low-pass filter for VFD signals'],
    ['eq-004', 'EQ-ECE-004', 'Triple-Output Programmable DC Power Supply', 'Power Supply', labIds.ECE, deptIds.ECE, 'Rigol', 'DP832', '2024-03-05', 45000, '2027-03-05', 'Excellent', 'Available', dateOffset(-45), dateOffset(135), 'High', '30V/3A x2 + 5V/3A, 195W total output, USB/LAN LXI'],
    ['eq-005', 'EQ-ECE-005', 'Arduino Mega 2560 & IoT Sensor Kit (Set A)', 'Microcontroller', labIds.ECE, deptIds.ECE, 'Arduino', 'A000067-KIT', '2024-07-12', 14500, '2026-07-12', 'Good', 'In Use', dateOffset(-30), dateOffset(150), 'Low', 'ATmega2560, ESP32 node, DHT22, ultrasonic, breadboard station'],
    ['eq-006', 'EQ-ECE-006', '25 MHz Arbitrary Function Generator', 'Signal Generator', labIds.ECE, deptIds.ECE, 'Siglent', 'SDG1032X', '2022-11-18', 38000, '2025-11-18', 'Non-functional', 'Unavailable', dateOffset(-240), dateOffset(-60), 'High', 'Dual channel 30 MHz, 150 MSa/s, 14-bit vertical resolution'],
    ['eq-007', 'EQ-CSE-001', 'Precision Engineering Workstation #01', 'Computer', labIds.CSE, deptIds.CSE, 'Dell', 'Precision 3660 Tower', '2024-02-01', 128000, '2027-02-01', 'Excellent', 'Available', dateOffset(-40), dateOffset(140), 'Critical', 'Intel i7-13700, 32GB DDR5, RTX A2000 12GB, 1TB NVMe'],
    ['eq-008', 'EQ-CSE-002', 'Precision Engineering Workstation #02', 'Computer', labIds.CSE, deptIds.CSE, 'Dell', 'Precision 3660 Tower', '2024-02-01', 128000, '2027-02-01', 'Needs Maintenance', 'Maintenance', dateOffset(-170), dateOffset(10), 'High', 'Intel i7-13700, 32GB DDR5, RTX A2000 12GB, 1TB NVMe'],
    ['eq-009', 'EQ-CSE-003', 'Managed 24-Port Gigabit PoE+ Switch', 'Networking', labIds.CSE, deptIds.CSE, 'Cisco', 'Catalyst 2960-X', '2023-05-22', 89000, '2028-05-22', 'Good', 'Available', dateOffset(-80), dateOffset(100), 'Critical', '24x 1GbE PoE+ ports, 4x 1G SFP uplinks, rack-mounted'],
    ['eq-010', 'EQ-CSE-004', 'Arduino Uno R4 WiFi Embedded Kit', 'Microcontroller', labIds.CSE, deptIds.CSE, 'Arduino', 'ABX00087', '2025-01-10', 11200, '2027-01-10', 'Excellent', 'Available', dateOffset(-20), dateOffset(160), 'Low', 'Renesas RA4M1 32-bit MCU + ESP32-S3 WiFi/BLE + logic analyzer'],
    ['eq-011', 'EQ-PHY-001', 'Research Trinocular Optical Microscope', 'Microscope', labIds.PHY, deptIds.PHY, 'Olympus', 'CX43', '2023-09-14', 115000, '2026-09-14', 'Good', 'Available', dateOffset(-95), dateOffset(85), 'High', '4x–100x Plan Achromat objectives, LED Koehler illumination'],
    ['eq-012', 'EQ-PHY-002', 'Digital Prism Spectrometer Assembly', 'Spectrometer', labIds.PHY, deptIds.PHY, 'Holmarc', 'HO-ED-S04', '2022-07-05', 52000, '2025-07-05', 'Under Repair', 'Maintenance', dateOffset(-210), dateOffset(-30), 'Medium', '1 arc-minute vernier readout, Na/Hg vapor lamp housing'],
    ['eq-013', 'EQ-PHY-003', 'Benchtop Variable DC Power Supply', 'Power Supply', labIds.PHY, deptIds.PHY, 'Aplab', 'LQ6324', '2023-10-12', 24000, '2026-10-12', 'Good', 'Available', dateOffset(-55), dateOffset(125), 'Medium', '0-30V / 0-5A dual digital readout, overload protection'],
    ['eq-014', 'EQ-MECH-001', 'Benchtop CNC Trainer Lathe', 'Machining', labIds.MECH, deptIds.MECH, 'EMCO', 'Concept Turn 60', '2022-04-18', 485000, '2026-04-18', 'Needs Maintenance', 'Maintenance', dateOffset(-190), dateOffset(-10), 'Critical', '8-station tool turret, Fanuc/Siemens controller, safety enclosure'],
    ['eq-015', 'EQ-MECH-002', 'Digital Vernier & Height Gauge Metrology Kit', 'Metrology', labIds.MECH, deptIds.MECH, 'Mitutoyo', '500-196-30', '2024-06-01', 29500, '2027-06-01', 'Excellent', 'Available', dateOffset(-25), dateOffset(155), 'Medium', '0.01mm resolution ABSOLUTE Digimatic set with granite surface block'],
    ['eq-016', 'EQ-CHEM-001', 'Double-Beam UV-Vis Spectrophotometer', 'Spectrometer', labIds.CHEM, deptIds.CHEM, 'Shimadzu', 'UV-1900i', '2023-03-25', 390000, '2026-03-25', 'Good', 'Reserved', dateOffset(-70), dateOffset(110), 'Critical', '190–1100 nm wavelength range, 1 nm spectral bandwidth, LabSolutions'],
    ['eq-017', 'EQ-CHEM-002', 'Analytical Semi-Micro Balance (0.01 mg)', 'Balance', labIds.CHEM, deptIds.CHEM, 'Sartorius', 'Quintix 125D', '2024-04-14', 142000, '2027-04-14', 'Excellent', 'Available', dateOffset(-35), dateOffset(145), 'High', 'Internal motorized isoCAL calibration, draft shield'],
    ['eq-018', 'EQ-CHEM-003', 'Digital Benchtop pH & Conductivity Meter', 'Analyzer', labIds.CHEM, deptIds.CHEM, 'Hanna', 'HI5522', '2023-11-08', 48000, '2026-11-08', 'Good', 'Available', dateOffset(-90), dateOffset(90), 'Medium', 'Dual channel pH/ISE/EC, automatic temperature compensation'],
  ];

  const insertEq = db.prepare(`
    INSERT INTO equipment (
      id, equipment_code, name, category, laboratory_id, department_id,
      manufacturer, model_number, purchase_date, purchase_cost, warranty_expiry,
      condition, availability_status, last_maintenance_date, next_maintenance_date,
      image_url, qr_code, criticality, specs
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const row of eqList) {
    const [
      id, code, name, cat, labId, deptId, mfg, model, pDate, pCost, wExp,
      cond, avail, lastM, nextM, crit, specs
    ] = row;
    insertEq.run(
      id, code, name, cat, labId, deptId, mfg, model, pDate, pCost, wExp,
      cond, avail, lastM, nextM, null, `LABSYNC:${code}`, crit, specs
    );
  }

  // Fault Reports
  const insertFault = db.prepare(`
    INSERT INTO fault_reports (
      id, complaint_code, equipment_id, laboratory_id, reported_by,
      problem_category, severity, description, image_url, status, reported_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertFault.run('fr-001', 'CMP-2026-0001', 'eq-001', labIds.ECE, userIds.student, 'Calibration issue', 'High', 'Channel 2 vertical gain drifts by ~15% after 10 minutes of warm-up; square wave probe compensation fails.', null, 'Assigned', daysAgoIso(9), daysAgoIso(9));
  insertFault.run('fr-002', 'CMP-2026-0002', 'eq-003', labIds.ECE, userIds.student, 'Electrical fault', 'Critical', 'Current measurement fuse blown and mA input terminal reads open circuit on continuity check.', null, 'In Progress', daysAgoIso(5), daysAgoIso(5));
  insertFault.run('fr-003', 'CMP-2026-0003', 'eq-008', labIds.CSE, userIds.student2, 'Hardware damage', 'High', 'GPU cooling fan rattling loudly under CUDA workload; thermal throttling observed above 88°C.', null, 'Under Review', daysAgoIso(3), daysAgoIso(3));
  insertFault.run('fr-004', 'CMP-2026-0004', 'eq-012', labIds.PHY, userIds.student, 'Missing component', 'Medium', 'Collimator micrometer locking screw missing and sodium lamp starter flickers intermittently.', null, 'In Progress', daysAgoIso(12), daysAgoIso(12));
  insertFault.run('fr-005', 'CMP-2026-0005', 'eq-014', labIds.MECH, userIds.student2, 'Performance issue', 'Critical', 'Spindle chuck vibration exceeds tolerance at 1800 RPM; emergency interlock sensor warning.', null, 'Reported', daysAgoIso(1), daysAgoIso(1));
  insertFault.run('fr-006', 'CMP-2026-0006', 'eq-002', labIds.ECE, userIds.student, 'Calibration issue', 'Low', 'Probe attenuation auto-detect intermittently switches to 1x on BNC port 1.', null, 'Closed', daysAgoIso(38), daysAgoIso(38));

  // Maintenance Tasks
  const insertTask = db.prepare(`
    INSERT INTO maintenance_tasks (
      id, fault_report_id, equipment_id, laboratory_id, assigned_to, assigned_by,
      title, priority, status, notes, repair_cost, due_date, resolved_at, verified_at, closed_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Overdue (>7d / past due)
  insertTask.run('mt-001', 'fr-001', 'eq-001', labIds.ECE, userIds.staff, userIds.admin, 'Tektronix TBS1102C – Calibration issue', 'High', 'Assigned', 'Scheduled reference signal calibration check with bench calibrator.', 2400, daysAgoIso(3), null, null, null, daysAgoIso(9));
  insertTask.run('mt-002', 'fr-002', 'eq-003', labIds.ECE, userIds.tech, userIds.staff, 'Fluke 87V – Electrical fault', 'Critical', 'In Progress', 'Ordered 440mA/1000V ceramic HRC fuse and inspecting PCB input shunt.', 1850, daysAgoIso(2), null, null, null, daysAgoIso(5));
  insertTask.run('mt-003', 'fr-003', 'eq-008', labIds.CSE, null, userIds.admin, 'Workstation #02 – Hardware damage', 'High', 'Under Review', 'Awaiting technician assignment to inspect GPU fan bearing and thermal paste.', 0, dateOffset(2), null, null, null, daysAgoIso(3));
  insertTask.run('mt-004', 'fr-004', 'eq-012', labIds.PHY, userIds.staff2, userIds.admin, 'Prism Spectrometer – Missing component', 'Medium', 'In Progress', 'Machined replacement brass locking screw; replacing sodium lamp ballast.', 3200, daysAgoIso(4), null, null, null, daysAgoIso(12));
  insertTask.run('mt-005', 'fr-005', 'eq-014', labIds.MECH, null, null, 'CNC Trainer Lathe – Performance issue', 'Critical', 'Reported', 'Reported by student during machining batch; machine locked out pending inspection.', 0, dateOffset(1), null, null, null, daysAgoIso(1));

  // Historical closed/verified tasks across past months for real analytics trends
  insertTask.run('mt-006', 'fr-006', 'eq-002', labIds.ECE, userIds.staff, userIds.admin, 'Keysight DSOX1202G – BNC Port 1 Contact Repair', 'Low', 'Closed', 'Cleaned BNC sense ring and verified 10x probe detection across 50 cycles.', 1200, daysAgoIso(32), daysAgoIso(36), daysAgoIso(35), daysAgoIso(35), daysAgoIso(38));
  insertTask.run('mt-007', null, 'eq-006', labIds.ECE, userIds.tech, userIds.staff, 'Siglent SDG1032X – Output Stage Amplifier Failure', 'High', 'Resolved', 'Main DAC output stage board failed; awaiting replacement module verification.', 9500, daysAgoIso(20), daysAgoIso(22), null, null, daysAgoIso(26));
  insertTask.run('mt-008', null, 'eq-009', labIds.CSE, userIds.admin, userIds.admin, 'Cisco Catalyst 2960-X – PoE Firmware & Fan Preventive Service', 'Medium', 'Closed', 'Updated IOS firmware and cleaned intake dust filters.', 1500, daysAgoIso(75), daysAgoIso(79), daysAgoIso(78), daysAgoIso(78), daysAgoIso(80));
  insertTask.run('mt-009', null, 'eq-016', labIds.CHEM, userIds.staff2, userIds.admin, 'Shimadzu UV-1900i – Deuterium Lamp Alignment & Calibration', 'High', 'Closed', 'Replaced deuterium lamp and passed holmium oxide wavelength check.', 14800, daysAgoIso(62), daysAgoIso(68), daysAgoIso(67), daysAgoIso(66), daysAgoIso(70));
  insertTask.run('mt-010', null, 'eq-001', labIds.ECE, userIds.staff, userIds.admin, 'Tektronix TBS1102C – Probe Compensation & Power Rail Check', 'Medium', 'Closed', 'Previous power supply ripple check completed.', 2100, daysAgoIso(110), daysAgoIso(117), daysAgoIso(116), daysAgoIso(116), daysAgoIso(120));
  insertTask.run('mt-011', null, 'eq-014', labIds.MECH, userIds.tech, userIds.admin, 'CNC Trainer Lathe – Way Lube Pump & Belt Tensioning', 'High', 'Closed', 'Replaced X-axis drive belt and refilled spindle lubrication.', 6400, daysAgoIso(140), daysAgoIso(146), daysAgoIso(145), daysAgoIso(145), daysAgoIso(150));

  // Maintenance History
  const insertHist = db.prepare(`
    INSERT INTO maintenance_history (
      id, maintenance_task_id, equipment_id, performed_by, previous_status, new_status, action, notes, cost, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertHist.run('mh-001', 'mt-001', 'eq-001', userIds.student, null, 'Reported', 'Fault Reported (CMP-2026-0001)', 'Channel 2 vertical gain drifts after warm-up.', 0, daysAgoIso(9));
  insertHist.run('mh-002', 'mt-001', 'eq-001', userIds.admin, 'Reported', 'Assigned', 'Assigned to Prof. Ananya Deshmukh', 'Prioritized High due to upcoming Analog Lab exams.', 0, daysAgoIso(8));
  insertHist.run('mh-003', 'mt-002', 'eq-003', userIds.student, null, 'Reported', 'Fault Reported (CMP-2026-0002)', 'mA terminal blown fuse.', 0, daysAgoIso(5));
  insertHist.run('mh-004', 'mt-002', 'eq-003', userIds.tech, 'Assigned', 'In Progress', 'Parts Ordered & Bench Inspection', 'Ordered genuine Fluke 440mA HRC fuse.', 1850, daysAgoIso(4));
  insertHist.run('mh-005', 'mt-006', 'eq-002', userIds.staff, 'In Progress', 'Closed', 'Verified Operational', 'BNC probe sense ring cleaned and tested.', 1200, daysAgoIso(35));
  insertHist.run('mh-006', 'mt-009', 'eq-016', userIds.staff2, 'In Progress', 'Closed', 'Lamp Replacement & Calibration', 'Passed holmium oxide absorbance benchmark.', 14800, daysAgoIso(66));
  insertHist.run('mh-007', 'mt-010', 'eq-001', userIds.staff, 'In Progress', 'Closed', 'Power Rail Inspection', 'Preventive check completed.', 2100, daysAgoIso(116));
  insertHist.run('mh-008', 'mt-011', 'eq-014', userIds.tech, 'In Progress', 'Closed', 'Belt & Lubrication Service', 'Spindle tested up to 2400 RPM.', 6400, daysAgoIso(145));

  // Laboratory Bookings
  const insertBooking = db.prepare(`
    INSERT INTO laboratory_bookings (
      id, booking_code, laboratory_id, requested_by, booking_date, start_time, end_time,
      purpose, attendees_count, status, reviewed_by, review_notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertBooking.run('bk-001', 'BK-2026-001', labIds.ECE, userIds.student, dateOffset(0), '10:00', '12:00', 'IoT Capstone Project – Sensor Node Signal Testing', 4, 'Approved', userIds.staff, 'Bench 3 & 4 allocated.');
  insertBooking.run('bk-002', 'BK-2026-002', labIds.CSE, userIds.student2, dateOffset(0), '14:00', '16:00', 'Distributed Systems Lab Practice & Network Simulation', 18, 'Approved', userIds.admin, 'Workstations 01-18 reserved.');
  insertBooking.run('bk-003', 'BK-2026-003', labIds.ECE, userIds.student, dateOffset(1), '11:00', '13:00', 'Analog Filter Frequency Response Characterization', 3, 'Pending', null, null);
  insertBooking.run('bk-004', 'BK-2026-004', labIds.CHEM, userIds.staff2, dateOffset(1), '09:00', '11:30', 'UV-Vis Kinetics Practical – Batch B2', 24, 'Approved', userIds.admin, 'Approved for Batch B2.');
  insertBooking.run('bk-005', 'BK-2026-005', labIds.MECH, userIds.student2, dateOffset(2), '15:00', '17:00', 'Robotics Chassis Precision Metrology Check', 5, 'Pending', null, null);
  insertBooking.run('bk-006', 'BK-2026-006', labIds.PHY, userIds.student, dateOffset(-1), '13:00', '15:00', 'Laser Interferometry Extra Lab Session', 6, 'Rejected', userIds.staff2, 'Lab closed for spectrometer maintenance during requested window.');

  // Notifications
  const insertNotif = db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, type, related_entity_type, related_entity_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertNotif.run('nt-001', userIds.student, 'Booking Approved: BK-2026-001', 'Your Electronics Lab reservation for today (10:00–12:00) was approved by Prof. Ananya Deshmukh.', 'booking', 'booking', 'bk-001', 0, daysAgoIso(1));
  insertNotif.run('nt-002', userIds.student, 'Maintenance In Progress: CMP-2026-0002', 'Fluke 87V Multimeter repair is now In Progress with Sanjay Patil.', 'maintenance', 'maintenance_task', 'mt-002', 0, daysAgoIso(2));
  insertNotif.run('nt-003', userIds.staff, 'Overdue Maintenance Alert: EQ-ECE-001', 'Tektronix TBS1102C (CMP-2026-0001) has been open for 9 days and passed its target SLA.', 'alert', 'maintenance_task', 'mt-001', 0, daysAgoIso(0));
  insertNotif.run('nt-004', userIds.staff, 'New Booking Request: BK-2026-003', 'Aarav Sharma requested Electronics Lab for tomorrow 11:00–13:00.', 'booking', 'booking', 'bk-003', 0, daysAgoIso(0));
  insertNotif.run('nt-005', userIds.admin, 'Critical Fault Reported: CMP-2026-0005', 'Benchtop CNC Trainer Lathe (MECH-WS-01) reported for spindle vibration.', 'fault', 'fault_report', 'fr-005', 0, daysAgoIso(1));
  insertNotif.run('nt-006', userIds.admin, 'Overdue Maintenance Alert: EQ-PHY-002', 'Digital Prism Spectrometer (CMP-2026-0004) has remained unresolved for 12 days.', 'alert', 'maintenance_task', 'mt-004', 0, daysAgoIso(0));
}
