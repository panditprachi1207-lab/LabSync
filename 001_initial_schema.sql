-- LabSync Smart Laboratory Management System
-- Supabase PostgreSQL Initial Schema, Triggers, Storage & Row Level Security

create extension if not exists "pgcrypto";

-- 1. Departments
create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  code text unique not null,
  head_name text,
  description text,
  created_at timestamptz not null default now()
);

-- 2. Profiles (extends auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  full_name text not null,
  role text not null check (role in ('student', 'staff', 'admin')) default 'student',
  department_id uuid references public.departments(id) on delete set null,
  roll_or_emp_id text,
  phone text,
  avatar_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Laboratories
create table if not exists public.laboratories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text unique not null,
  department_id uuid not null references public.departments(id) on delete restrict,
  building text not null,
  room_number text not null,
  capacity integer not null default 30 check (capacity > 0),
  incharge_id uuid references public.profiles(id) on delete set null,
  status text not null check (status in ('Active', 'Maintenance', 'Closed')) default 'Active',
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Equipment
create table if not exists public.equipment (
  id uuid primary key default gen_random_uuid(),
  equipment_code text unique not null,
  name text not null,
  category text not null,
  laboratory_id uuid not null references public.laboratories(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  manufacturer text not null,
  model_number text not null,
  purchase_date date not null,
  purchase_cost numeric(12,2) not null default 0 check (purchase_cost >= 0),
  warranty_expiry date,
  condition text not null check (condition in ('Excellent', 'Good', 'Needs Maintenance', 'Under Repair', 'Non-functional')) default 'Good',
  availability_status text not null check (availability_status in ('Available', 'In Use', 'Reserved', 'Maintenance', 'Unavailable')) default 'Available',
  last_maintenance_date date,
  next_maintenance_date date,
  image_url text,
  qr_code text unique not null,
  criticality text not null check (criticality in ('Low', 'Medium', 'High', 'Critical')) default 'Medium',
  specs text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Fault Reports
create table if not exists public.fault_reports (
  id uuid primary key default gen_random_uuid(),
  complaint_code text unique not null,
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  laboratory_id uuid not null references public.laboratories(id) on delete restrict,
  reported_by uuid not null references public.profiles(id) on delete restrict,
  problem_category text not null check (problem_category in (
    'Hardware damage',
    'Electrical fault',
    'Calibration issue',
    'Missing component',
    'Performance issue',
    'Other'
  )),
  severity text not null check (severity in ('Low', 'Medium', 'High', 'Critical')) default 'Medium',
  description text not null,
  image_url text,
  status text not null check (status in (
    'Reported', 'Under Review', 'Assigned', 'In Progress', 'Resolved', 'Verified', 'Closed'
  )) default 'Reported',
  reported_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. Maintenance Tasks
create table if not exists public.maintenance_tasks (
  id uuid primary key default gen_random_uuid(),
  fault_report_id uuid references public.fault_reports(id) on delete set null,
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  laboratory_id uuid not null references public.laboratories(id) on delete restrict,
  assigned_to uuid references public.profiles(id) on delete set null,
  assigned_by uuid references public.profiles(id) on delete set null,
  title text not null,
  priority text not null check (priority in ('Low', 'Medium', 'High', 'Critical')) default 'Medium',
  status text not null check (status in (
    'Reported', 'Under Review', 'Assigned', 'In Progress', 'Resolved', 'Verified', 'Closed'
  )) default 'Reported',
  notes text,
  repair_cost numeric(12,2) not null default 0 check (repair_cost >= 0),
  repair_image_url text,
  due_date timestamptz,
  resolved_at timestamptz,
  verified_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. Maintenance History
create table if not exists public.maintenance_history (
  id uuid primary key default gen_random_uuid(),
  maintenance_task_id uuid references public.maintenance_tasks(id) on delete cascade,
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  performed_by uuid references public.profiles(id) on delete set null,
  previous_status text,
  new_status text not null,
  action text not null,
  notes text,
  cost numeric(12,2) not null default 0 check (cost >= 0),
  image_url text,
  created_at timestamptz not null default now()
);

-- 8. Laboratory Bookings
create table if not exists public.laboratory_bookings (
  id uuid primary key default gen_random_uuid(),
  booking_code text unique not null,
  laboratory_id uuid not null references public.laboratories(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  booking_date date not null,
  start_time time not null,
  end_time time not null,
  purpose text not null,
  attendees_count integer not null default 1 check (attendees_count > 0),
  status text not null check (status in ('Pending', 'Approved', 'Rejected', 'Cancelled')) default 'Pending',
  reviewed_by uuid references public.profiles(id) on delete set null,
  review_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint valid_booking_time_range check (end_time > start_time)
);

-- 9. Notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  message text not null,
  type text not null check (type in ('fault', 'maintenance', 'booking', 'system', 'alert')) default 'system',
  related_entity_type text,
  related_entity_id text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- Indexes for performance
create index if not exists idx_equipment_lab on public.equipment(laboratory_id);
create index if not exists idx_equipment_code on public.equipment(equipment_code);
create index if not exists idx_fault_reports_equip on public.fault_reports(equipment_id);
create index if not exists idx_fault_reports_reporter on public.fault_reports(reported_by);
create index if not exists idx_maint_tasks_status on public.maintenance_tasks(status);
create index if not exists idx_maint_history_equip on public.maintenance_history(equipment_id);
create index if not exists idx_bookings_lab_date on public.laboratory_bookings(laboratory_id, booking_date);
create index if not exists idx_notifications_user on public.notifications(user_id, is_read);

-- Helper function: current user role
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

-- Trigger: auto-create profile on auth.users insert
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'role', 'student')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Trigger: Fault Report automation (updates equipment, creates task, logs history, notifies staff)
create or replace function public.handle_fault_report_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task_id uuid;
  v_equip_name text;
  v_staff record;
begin
  select name into v_equip_name from public.equipment where id = new.equipment_id;

  -- Flag equipment as Needs Maintenance (pending staff verification)
  update public.equipment
  set condition = 'Needs Maintenance',
      availability_status = 'Maintenance',
      updated_at = now()
  where id = new.equipment_id;

  -- Create linked maintenance task
  insert into public.maintenance_tasks (
    fault_report_id, equipment_id, laboratory_id, title, priority, status, notes
  )
  values (
    new.id,
    new.equipment_id,
    new.laboratory_id,
    coalesce(v_equip_name, 'Equipment') || ' – ' || new.problem_category,
    new.severity,
    'Reported',
    new.description
  )
  returning id into v_task_id;

  -- Log initial history
  insert into public.maintenance_history (
    maintenance_task_id, equipment_id, performed_by, previous_status, new_status, action, notes, image_url
  )
  values (
    v_task_id,
    new.equipment_id,
    new.reported_by,
    null,
    'Reported',
    'Fault Reported (' || new.complaint_code || ')',
    new.description,
    new.image_url
  );

  -- Notify staff & admins
  for v_staff in
    select id from public.profiles where role in ('staff', 'admin') and is_active = true
  loop
    insert into public.notifications (user_id, title, message, type, related_entity_type, related_entity_id)
    values (
      v_staff.id,
      'New Fault Reported: ' || new.complaint_code,
      coalesce(v_equip_name, 'Equipment') || ' reported for ' || new.problem_category || ' (' || new.severity || ' severity).',
      'fault',
      'fault_report',
      new.id::text
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists on_fault_report_created on public.fault_reports;
create trigger on_fault_report_created
  after insert on public.fault_reports
  for each row execute procedure public.handle_fault_report_created();

-- Trigger: Prevent overlapping approved laboratory bookings on database side
create or replace function public.prevent_overlapping_lab_booking()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'Approved' then
    if exists (
      select 1 from public.laboratory_bookings b
      where b.laboratory_id = new.laboratory_id
        and b.booking_date = new.booking_date
        and b.status = 'Approved'
        and b.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
        and b.start_time < new.end_time
        and b.end_time > new.start_time
    ) then
      raise exception 'Booking conflict: laboratory already has an approved reservation overlapping this time slot.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists check_booking_overlap on public.laboratory_bookings;
create trigger check_booking_overlap
  before insert or update on public.laboratory_bookings
  for each row execute procedure public.prevent_overlapping_lab_booking();

-- Enable Row Level Security on all 9 tables
alter table public.departments enable row level security;
alter table public.profiles enable row level security;
alter table public.laboratories enable row level security;
alter table public.equipment enable row level security;
alter table public.fault_reports enable row level security;
alter table public.maintenance_tasks enable row level security;
alter table public.maintenance_history enable row level security;
alter table public.laboratory_bookings enable row level security;
alter table public.notifications enable row level security;

-- RLS Policies
-- Departments
create policy "Authenticated users can view departments" on public.departments
  for select to authenticated using (true);
create policy "Admins can manage departments" on public.departments
  for all to authenticated using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

-- Profiles
create policy "Authenticated users can view active profiles" on public.profiles
  for select to authenticated using (true);
create policy "Users can update own non-role profile fields" on public.profiles
  for update to authenticated using (auth.uid() = id)
  with check (auth.uid() = id and role = (select role from public.profiles where id = auth.uid()));
create policy "Admins can manage all profiles" on public.profiles
  for all to authenticated using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

-- Laboratories
create policy "Authenticated users can view laboratories" on public.laboratories
  for select to authenticated using (true);
create policy "Admins can manage laboratories" on public.laboratories
  for all to authenticated using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

-- Equipment
create policy "Authenticated users can view equipment" on public.equipment
  for select to authenticated using (true);
create policy "Staff and admins can insert/update equipment" on public.equipment
  for insert to authenticated with check (public.current_user_role() in ('staff', 'admin'));
create policy "Staff and admins can update equipment" on public.equipment
  for update to authenticated using (public.current_user_role() in ('staff', 'admin'))
  with check (public.current_user_role() in ('staff', 'admin'));
create policy "Only admins can delete equipment" on public.equipment
  for delete to authenticated using (public.current_user_role() = 'admin');

-- Fault Reports
create policy "Students view own faults; staff/admin view all" on public.fault_reports
  for select to authenticated using (
    reported_by = auth.uid() or public.current_user_role() in ('staff', 'admin')
  );
create policy "Authenticated users can submit fault reports" on public.fault_reports
  for insert to authenticated with check (reported_by = auth.uid());
create policy "Staff and admins can update fault reports" on public.fault_reports
  for update to authenticated using (public.current_user_role() in ('staff', 'admin'))
  with check (public.current_user_role() in ('staff', 'admin'));

-- Maintenance Tasks
create policy "Authenticated users can view maintenance tasks for tracking" on public.maintenance_tasks
  for select to authenticated using (true);
create policy "Staff and admins can manage maintenance tasks" on public.maintenance_tasks
  for all to authenticated using (public.current_user_role() in ('staff', 'admin'))
  with check (public.current_user_role() in ('staff', 'admin'));

-- Maintenance History
create policy "Authenticated users can view maintenance history" on public.maintenance_history
  for select to authenticated using (true);
create policy "Staff and admins can log maintenance history" on public.maintenance_history
  for insert to authenticated with check (public.current_user_role() in ('staff', 'admin'));

-- Laboratory Bookings
create policy "Authenticated users can view bookings for slot availability" on public.laboratory_bookings
  for select to authenticated using (true);
create policy "Authenticated users can create own booking requests" on public.laboratory_bookings
  for insert to authenticated with check (requested_by = auth.uid() and status = 'Pending');
create policy "Users can cancel own pending bookings; staff/admin can approve/reject" on public.laboratory_bookings
  for update to authenticated using (
    (requested_by = auth.uid() and status = 'Pending') or public.current_user_role() in ('staff', 'admin')
  );

-- Notifications
create policy "Users view own notifications" on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy "Users update own notifications" on public.notifications
  for update to authenticated using (user_id = auth.uid());
create policy "Staff and admins can send notifications" on public.notifications
  for insert to authenticated with check (public.current_user_role() in ('staff', 'admin'));

-- Supabase Storage bucket for equipment & fault images
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'labsync-images',
  'labsync-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

create policy "Public read access for labsync-images" on storage.objects
  for select using (bucket_id = 'labsync-images');
create policy "Authenticated upload to labsync-images" on storage.objects
  for insert to authenticated with check (bucket_id = 'labsync-images');
