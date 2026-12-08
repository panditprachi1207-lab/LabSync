-- LabSync Seed Data for Supabase PostgreSQL
-- Note: Create the 3 demo Auth users in Supabase Authentication first (or via signup):
--   student@labsync.edu (role: student)
--   staff@labsync.edu   (role: staff)
--   admin@labsync.edu   (role: admin)
-- Then update their roles in public.profiles if needed:
--   update public.profiles set role = 'admin', full_name = 'Dr. Rajesh Kulkarni' where email = 'admin@labsync.edu';
--   update public.profiles set role = 'staff', full_name = 'Prof. Ananya Deshmukh' where email = 'staff@labsync.edu';
--   update public.profiles set role = 'student', full_name = 'Aarav Sharma' where email = 'student@labsync.edu';

insert into public.departments (name, code, head_name, description) values
  ('Computer Engineering', 'CSE', 'Dr. Vikram Mehta', 'Software systems, networks, AI and embedded computing laboratories'),
  ('Electronics & Communication', 'ECE', 'Dr. Priya Nair', 'Analog/digital electronics, VLSI, signal processing and IoT laboratories'),
  ('Applied Physics', 'PHY', 'Dr. Suresh Iyer', 'Optics, solid-state physics, laser and instrumentation laboratories'),
  ('Mechanical Engineering', 'MECH', 'Prof. Arvind Joshi', 'Manufacturing, CAD/CAM, CNC machining and thermal engineering workshops'),
  ('Engineering Chemistry', 'CHEM', 'Dr. Kavita Rao', 'Analytical chemistry, spectroscopy and material testing laboratories')
on conflict (code) do nothing;

insert into public.laboratories (name, code, department_id, building, room_number, capacity, status, description)
select 'Computer Engineering Lab', 'CSE-LAB-01', id, 'Academic Block A', 'A-204', 45, 'Active', 'High-performance workstations, Linux/Windows dual-boot nodes, and enterprise networking racks.'
from public.departments where code = 'CSE'
on conflict (code) do nothing;

insert into public.laboratories (name, code, department_id, building, room_number, capacity, status, description)
select 'Electronics Lab', 'ECE-LAB-01', id, 'Engineering Block B', 'B-102', 36, 'Active', 'Benchtop oscilloscopes, DC power supplies, signal generators, and embedded systems kits.'
from public.departments where code = 'ECE'
on conflict (code) do nothing;

insert into public.laboratories (name, code, department_id, building, room_number, capacity, status, description)
select 'Physics Lab', 'PHY-LAB-01', id, 'Science Wing', 'S-105', 30, 'Active', 'Optical benches, spectrometers, Hall-effect setups, and precision digital meters.'
from public.departments where code = 'PHY'
on conflict (code) do nothing;

insert into public.laboratories (name, code, department_id, building, room_number, capacity, status, description)
select 'Mechanical Workshop', 'MECH-WS-01', id, 'Workshop Complex', 'W-001', 40, 'Active', 'CNC trainer lathes, milling machines, metrology tools, and welding stations.'
from public.departments where code = 'MECH'
on conflict (code) do nothing;

insert into public.laboratories (name, code, department_id, building, room_number, capacity, status, description)
select 'Chemistry Lab', 'CHEM-LAB-01', id, 'Science Wing', 'S-208', 32, 'Active', 'UV-Vis spectrophotometers, analytical balances, pH meters, and fume hoods.'
from public.departments where code = 'CHEM'
on conflict (code) do nothing;
