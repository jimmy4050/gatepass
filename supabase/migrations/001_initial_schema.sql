-- HARIA ROTARY HOSPITAL – ASSET & GATE PASS MANAGEMENT SYSTEM (HAM-GPMS)
-- Complete PostgreSQL / Supabase Migration Schema, RLS Policies, and Functions
-- Timezone: Asia/Kolkata

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Sequence counters for atomic gate pass numbering
CREATE TABLE IF NOT EXISTS sequence_counters (
  key TEXT PRIMARY KEY,
  last_value INTEGER NOT NULL DEFAULT 0
);

CREATE OR REPLACE FUNCTION next_document_number(seq_key TEXT, prefix TEXT)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  next_val INTEGER;
BEGIN
  INSERT INTO sequence_counters(key, last_value)
  VALUES (seq_key, 1)
  ON CONFLICT (key)
  DO UPDATE SET last_value = sequence_counters.last_value + 1
  RETURNING last_value INTO next_val;

  RETURN prefix || LPAD(next_val::TEXT, 4, '0');
END;
$$;

-- Core RBAC & Organization Tables
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  module TEXT NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  granted BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE(role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  hod_name TEXT,
  contact_ext TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  building TEXT NOT NULL,
  floor TEXT NOT NULL,
  wing TEXT,
  department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  designation TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT,
  role_id UUID NOT NULL REFERENCES roles(id),
  department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  employee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  contact_person TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  gst_number TEXT,
  category TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS asset_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  classification TEXT NOT NULL,
  name TEXT NOT NULL UNIQUE,
  subcategories JSONB NOT NULL DEFAULT '[]'::jsonb,
  custodian_role_code TEXT NOT NULL DEFAULT 'IT_DEPARTMENT',
  requires_physical_gate_pass BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  classification TEXT NOT NULL,
  category_id UUID NOT NULL REFERENCES asset_categories(id),
  subcategory TEXT,
  asset_type TEXT NOT NULL DEFAULT 'Serialized',
  description TEXT,
  manufacturer TEXT,
  model_number TEXT,
  serial_number TEXT,
  qr_code_value TEXT NOT NULL UNIQUE,
  purchase_date TEXT,
  purchase_cost NUMERIC(14,2) NOT NULL DEFAULT 0,
  invoice_number TEXT,
  warranty_start_date TEXT,
  warranty_end_date TEXT,
  amc_details TEXT,
  department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
  assigned_employee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
  vendor_id UUID REFERENCES vendors(id) ON DELETE SET NULL,
  condition TEXT NOT NULL DEFAULT 'Good',
  status TEXT NOT NULL DEFAULT 'Active',
  total_quantity INTEGER NOT NULL DEFAULT 1 CHECK (total_quantity >= 0),
  available_quantity INTEGER NOT NULL DEFAULT 1 CHECK (available_quantity >= 0),
  outside_quantity INTEGER NOT NULL DEFAULT 0 CHECK (outside_quantity >= 0),
  under_repair_quantity INTEGER NOT NULL DEFAULT 0 CHECK (under_repair_quantity >= 0),
  is_intangible BOOLEAN NOT NULL DEFAULT FALSE,
  license_key TEXT,
  license_seats INTEGER,
  license_expiry_date TEXT,
  photo_url TEXT,
  invoice_url TEXT,
  created_by_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS assets_unique_serial_idx
  ON assets(serial_number) WHERE serial_number IS NOT NULL;

-- Row Level Security (RLS) Enablement for Supabase Compatibility
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE assets ENABLE ROW LEVEL SECURITY;

-- Example Supabase RLS Policy: Authenticated users can view active hospital records
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'assets' AND policyname = 'assets_read_authenticated'
  ) THEN
    CREATE POLICY assets_read_authenticated ON assets
      FOR SELECT TO authenticated USING (TRUE);
  END IF;
END $$;
