const { Pool, types } = require('pg');
const { APP_TIMEZONE, applyAppTimezone, parseTimestampWithoutTzAsJakarta } = require('../utils/appTime');

applyAppTimezone();
types.setTypeParser(1114, (value) => parseTimestampWithoutTzAsJakarta(value));

const timezoneOption = `-c timezone=${APP_TIMEZONE}`;

// Railway provides DATABASE_URL, use it if available
const connectionConfig = process.env.DATABASE_URL
  ? {
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
    options: timezoneOption
  }
  : {
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 5432,
    database: process.env.DB_NAME || 'absensi',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'sa',
    options: timezoneOption
  };

const pool = new Pool(connectionConfig);

pool.on('connect', (client) => {
  client.query(`SET TIME ZONE '${APP_TIMEZONE}'`).catch((err) => {
    console.warn('Failed to set DB timezone:', err.message);
  });
  console.log('Connected to PostgreSQL database');
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err);
  process.exit(-1);
});

pool.query(`
  ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS driver_role VARCHAR(10);
  UPDATE employee_details
  SET driver_role = CASE
    WHEN position ILIKE '%kenek%' THEN 'kenek'
    ELSE 'supir'
  END
  WHERE is_driver = TRUE AND driver_role IS NULL
`).catch((err) => console.warn('DB patch driver_role:', err.message));
pool.query(`
  CREATE TABLE IF NOT EXISTS driver_salary_rates (
    id SERIAL PRIMARY KEY,
    crew_role VARCHAR(10) NOT NULL CHECK (crew_role IN ('supir', 'kenek')),
    division_id INTEGER NOT NULL REFERENCES divisions(id) ON DELETE CASCADE,
    department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
    position_id INTEGER NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
    vehicle_type_id INTEGER NOT NULL REFERENCES vehicle_types(id) ON DELETE CASCADE,
    standard_salary DECIMAL(15,2) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (crew_role, division_id, department_id, position_id, vehicle_type_id)
  )
`).catch((err) => console.warn('DB patch driver_salary_rates:', err.message));
pool.query(`
  ALTER TABLE driver_salary_rates ADD COLUMN IF NOT EXISTS salary_type VARCHAR(10) DEFAULT 'daily';
  UPDATE driver_salary_rates SET salary_type = 'daily' WHERE salary_type IS NULL OR btrim(salary_type) = '';
  ALTER TABLE driver_salary_rates ALTER COLUMN salary_type SET DEFAULT 'daily';
  ALTER TABLE driver_salary_rates ALTER COLUMN salary_type SET NOT NULL;
  ALTER TABLE driver_salary_rates DROP CONSTRAINT IF EXISTS driver_salary_rates_salary_type_check;
  ALTER TABLE driver_salary_rates
    ADD CONSTRAINT driver_salary_rates_salary_type_check
    CHECK (salary_type IN ('daily', 'weekly', 'monthly'));
  DO $$
  DECLARE
    old_unique text;
  BEGIN
    SELECT con.conname INTO old_unique
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'driver_salary_rates'
      AND con.contype = 'u'
      AND NOT EXISTS (
        SELECT 1
        FROM unnest(con.conkey) AS key_num
        JOIN pg_attribute attr ON attr.attrelid = rel.oid AND attr.attnum = key_num
        WHERE attr.attname = 'salary_type'
      )
    LIMIT 1;
    IF old_unique IS NOT NULL THEN
      EXECUTE format('ALTER TABLE driver_salary_rates DROP CONSTRAINT %I', old_unique);
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      WHERE rel.relname = 'driver_salary_rates'
        AND con.contype = 'u'
        AND EXISTS (
          SELECT 1
          FROM unnest(con.conkey) AS key_num
          JOIN pg_attribute attr ON attr.attrelid = rel.oid AND attr.attnum = key_num
          WHERE attr.attname = 'salary_type'
        )
    ) THEN
      ALTER TABLE driver_salary_rates
        ADD CONSTRAINT driver_salary_rates_unique
        UNIQUE (crew_role, division_id, department_id, position_id, vehicle_type_id, salary_type);
    END IF;
  END $$;
`).catch((err) => console.warn('DB patch driver_salary_rates salary_type:', err.message));
pool.query('ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS use_salary_list BOOLEAN DEFAULT FALSE')
  .catch((err) => console.warn('DB patch use_salary_list:', err.message));
pool.query('ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS is_sales BOOLEAN DEFAULT FALSE')
  .catch((err) => console.warn('DB patch is_sales:', err.message));
pool.query('ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS receives_tuang BOOLEAN DEFAULT TRUE')
  .catch((err) => console.warn('DB patch receives_tuang:', err.message));
pool.query('ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS employment_status VARCHAR(150)')
  .catch((err) => console.warn('DB patch employment_status:', err.message));
pool.query('ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS division VARCHAR(150)')
  .catch((err) => console.warn('DB patch division:', err.message));
pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS hidden_menus JSONB DEFAULT '[]'::jsonb")
  .catch((err) => console.warn('DB patch users hidden_menus:', err.message));
pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE')
  .catch((err) => console.warn('DB patch users is_active:', err.message));
pool.query('ALTER TABLE loan_payments ADD COLUMN IF NOT EXISTS periods INTEGER DEFAULT 1')
  .catch((err) => console.warn('DB patch loan_payments periods:', err.message));
pool.query('ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS appreciation_allowance DECIMAL(15,2) DEFAULT 0')
  .catch((err) => console.warn('DB patch appreciation_allowance:', err.message));
pool.query('ALTER TABLE payroll_items ADD COLUMN IF NOT EXISTS appreciation_allowance DECIMAL(15,2) DEFAULT 0')
  .catch((err) => console.warn('DB patch payroll appreciation_allowance:', err.message));
pool.query('ALTER TABLE employee_details ADD COLUMN IF NOT EXISTS overtime_meal_allowance DECIMAL(15,2) DEFAULT 20000')
  .catch((err) => console.warn('DB patch overtime_meal_allowance:', err.message));
pool.query('ALTER TABLE employee_details ALTER COLUMN overtime_meal_allowance SET DEFAULT 20000')
  .catch((err) => console.warn('DB patch overtime_meal_allowance default:', err.message));
pool.query('ALTER TABLE payroll_items ADD COLUMN IF NOT EXISTS overtime_meal_days INTEGER DEFAULT 0')
  .catch((err) => console.warn('DB patch payroll overtime_meal_days:', err.message));
pool.query('ALTER TABLE payroll_items ADD COLUMN IF NOT EXISTS overtime_meal_amount DECIMAL(15,2) DEFAULT 0')
  .catch((err) => console.warn('DB patch payroll overtime_meal_amount:', err.message));
pool.query(`
  ALTER TABLE payroll_items 
    ADD COLUMN IF NOT EXISTS late_minutes INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS late_deduction DECIMAL(15,2) DEFAULT 0;
  ALTER TABLE positions
    ADD COLUMN IF NOT EXISTS use_custom_late_deduction BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS late_deduction_enabled BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS late_deduction_mode VARCHAR(20) DEFAULT 'per_minute',
    ADD COLUMN IF NOT EXISTS late_deduction_rate_per_minute DECIMAL(15,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS late_deduction_rate_per_hour DECIMAL(15,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS late_deduction_hour_round VARCHAR(30) DEFAULT 'round_up',
    ADD COLUMN IF NOT EXISTS late_grace_period_minutes INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS late_deduct_grace_period BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS late_fine_enabled BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS late_fine_amount DECIMAL(15,2) DEFAULT 0;
`).catch((err) => console.warn('DB patch payroll late deductions & position rules:', err.message));
pool.query(`ALTER TABLE employee_loans ADD COLUMN IF NOT EXISTS installment_period VARCHAR(10) NOT NULL DEFAULT 'monthly'`)
  .catch((err) => console.warn('DB patch installment_period:', err.message));
pool.query(`
  CREATE TABLE IF NOT EXISTS loan_installments (
    id SERIAL PRIMARY KEY,
    loan_id INTEGER NOT NULL REFERENCES employee_loans(id) ON DELETE CASCADE,
    installment_no INTEGER NOT NULL,
    amount DECIMAL(15,2) NOT NULL,
    is_paid BOOLEAN DEFAULT FALSE,
    UNIQUE (loan_id, installment_no)
  )
`).catch((err) => console.warn('DB patch loan_installments:', err.message));
pool.query(`
  ALTER TABLE employee_details
    ADD COLUMN IF NOT EXISTS uses_shift BOOLEAN DEFAULT FALSE;
  ALTER TABLE employee_details
    ALTER COLUMN uses_shift SET DEFAULT FALSE;
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM settings WHERE key = 'uses_shift_default_off') THEN
      UPDATE employee_details SET uses_shift = FALSE;
      INSERT INTO settings (key, value) VALUES ('uses_shift_default_off', '1');
    END IF;
  END $$;
`).catch((err) => console.warn('DB patch uses_shift:', err.message));
pool.query(`
  ALTER TABLE employee_details 
    ADD COLUMN IF NOT EXISTS contract_start_date DATE,
    ADD COLUMN IF NOT EXISTS contract_end_date DATE;
  ALTER TABLE vehicle_types
    ADD COLUMN IF NOT EXISTS daily_rate DECIMAL(15,2) DEFAULT 0;
  ALTER TABLE driver_activities
    ADD COLUMN IF NOT EXISTS vehicle_type_id INTEGER REFERENCES vehicle_types(id) ON DELETE SET NULL;
`).catch((err) => console.warn('DB patch vehicle rate & contracts:', err.message));
pool.query(`
  DO $$
  DECLARE
    old_unique text;
  BEGIN
    SELECT con.conname INTO old_unique
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'driver_activities'
      AND con.contype = 'u'
      AND NOT EXISTS (
        SELECT 1
        FROM unnest(con.conkey) AS key_num
        JOIN pg_attribute attr ON attr.attrelid = rel.oid AND attr.attnum = key_num
        WHERE attr.attname = 'rit_count'
      )
      AND EXISTS (
        SELECT 1
        FROM unnest(con.conkey) AS key_num
        JOIN pg_attribute attr ON attr.attrelid = rel.oid AND attr.attnum = key_num
        WHERE attr.attname = 'activity_date'
      )
    LIMIT 1;
    IF old_unique IS NOT NULL THEN
      EXECUTE format('ALTER TABLE driver_activities DROP CONSTRAINT %I', old_unique);
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      WHERE rel.relname = 'driver_activities'
        AND con.conname = 'driver_activities_user_date_rit_key'
    ) THEN
      ALTER TABLE driver_activities
        ADD CONSTRAINT driver_activities_user_date_rit_key
        UNIQUE (user_id, activity_date, rit_count);
    END IF;
  END $$;
`).catch((err) => console.warn('DB patch driver activity rit unique:', err.message));
pool.query(`
  ALTER TABLE leave_settings 
    ADD COLUMN IF NOT EXISTS leave_calculation_mode VARCHAR(20) DEFAULT 'both',
    ADD COLUMN IF NOT EXISTS hours_per_leave_day NUMERIC(4,2) DEFAULT 8.0;
  ALTER TABLE leave_requests
    ADD COLUMN IF NOT EXISTS is_hourly BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS start_time TIME,
    ADD COLUMN IF NOT EXISTS end_time TIME,
    ADD COLUMN IF NOT EXISTS duration_hours NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS duration_days NUMERIC(5,2);
`).catch((err) => console.warn('DB patch hourly leave:', err.message));
pool.query(`
  ALTER TABLE attendance_locations
    ADD COLUMN IF NOT EXISTS location_type VARCHAR(20) DEFAULT 'all';
  INSERT INTO settings (key, value) VALUES ('checkout_location_rule_mode', 'specific') ON CONFLICT (key) DO NOTHING;
  INSERT INTO settings (key, value) VALUES ('require_different_location_checkout', 'false') ON CONFLICT (key) DO NOTHING;
  INSERT INTO settings (key, value) VALUES ('min_checkout_distance_meters', '0') ON CONFLICT (key) DO NOTHING;
  ALTER TABLE employee_details
    ADD COLUMN IF NOT EXISTS require_different_checkout BOOLEAN DEFAULT FALSE;

  CREATE TABLE IF NOT EXISTS shift_change_requests (
    id SERIAL PRIMARY KEY,
    request_type VARCHAR(20) NOT NULL DEFAULT 'change',
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    request_date DATE NOT NULL,
    current_shift_id INTEGER REFERENCES work_shifts(id) ON DELETE SET NULL,
    target_shift_id INTEGER REFERENCES work_shifts(id) ON DELETE SET NULL,
    target_user_date DATE,
    target_user_shift_id INTEGER REFERENCES work_shifts(id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    approval_notes TEXT,
    approved_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_shift_change_user ON shift_change_requests(user_id, request_date);
  CREATE INDEX IF NOT EXISTS idx_shift_change_status ON shift_change_requests(status);
`).catch((err) => console.warn('DB patch location_type and checkout diff settings:', err.message));
pool.query(`
  ALTER TABLE employee_details 
    ADD COLUMN IF NOT EXISTS driver_subuh_allowance DECIMAL(15,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS driver_rit_allowance DECIMAL(15,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS driver_inap_allowance DECIMAL(15,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS driver_ritase_dekat_allowance DECIMAL(15,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS driver_ritase_jauh_allowance DECIMAL(15,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS driver_ritase_allowance DECIMAL(15,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS bpjs_kes_enrolled BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS bpjs_jht_enrolled BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS bpjs_jp_enrolled BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS bpjs_jkk_enrolled BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS bpjs_jkm_enrolled BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS pph21_enabled BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS bpjs_kes_employee_rate DECIMAL(6,4),
    ADD COLUMN IF NOT EXISTS bpjs_kes_company_rate DECIMAL(6,4),
    ADD COLUMN IF NOT EXISTS bpjs_jht_employee_rate DECIMAL(6,4),
    ADD COLUMN IF NOT EXISTS bpjs_jht_company_rate DECIMAL(6,4),
    ADD COLUMN IF NOT EXISTS bpjs_jp_employee_rate DECIMAL(6,4),
    ADD COLUMN IF NOT EXISTS bpjs_jp_company_rate DECIMAL(6,4),
    ADD COLUMN IF NOT EXISTS bpjs_jkk_rate DECIMAL(6,4),
    ADD COLUMN IF NOT EXISTS bpjs_jkm_rate DECIMAL(6,4),
    ADD COLUMN IF NOT EXISTS transport_allowance_period VARCHAR(10) DEFAULT 'monthly',
    ADD COLUMN IF NOT EXISTS meal_allowance_period VARCHAR(10) DEFAULT 'monthly',
    ADD COLUMN IF NOT EXISTS appreciation_allowance_period VARCHAR(10) DEFAULT 'monthly'
`).catch((err) => console.warn('DB patch employee_details driver/bpjs columns:', err.message));
pool.query(`
  UPDATE employee_details
  SET driver_ritase_allowance = CASE
        WHEN COALESCE(driver_ritase_allowance, 0) > 0 THEN driver_ritase_allowance
        WHEN COALESCE(driver_ritase_dekat_allowance, 0) > 0 THEN driver_ritase_dekat_allowance
        ELSE COALESCE(driver_ritase_jauh_allowance, 0)
      END
  WHERE COALESCE(driver_ritase_allowance, 0) = 0
    AND (COALESCE(driver_ritase_dekat_allowance, 0) > 0 OR COALESCE(driver_ritase_jauh_allowance, 0) > 0)
`).catch((err) => console.warn('DB patch unified ritase allowance:', err.message));
pool.query(`
  UPDATE driver_activities
  SET ritase_dekat = GREATEST(COALESCE(rit_count, 1) - 1, 0),
      ritase_jauh = 0
  WHERE COALESCE(ritase_dekat, 0) <> GREATEST(COALESCE(rit_count, 1) - 1, 0)
     OR COALESCE(ritase_jauh, 0) <> 0
`).catch((err) => console.warn('DB patch unified ritase count:', err.message));

async function ensurePrerequisiteUniques() {
  const stmts = [
    'CREATE UNIQUE INDEX IF NOT EXISTS employment_statuses_name_key ON employment_statuses (name)',
    'CREATE UNIQUE INDEX IF NOT EXISTS departments_name_key ON departments (name)',
    'CREATE UNIQUE INDEX IF NOT EXISTS positions_name_key ON positions (name)',
    'CREATE UNIQUE INDEX IF NOT EXISTS bpjs_settings_code_key ON bpjs_settings (code)',
    'CREATE UNIQUE INDEX IF NOT EXISTS roles_name_key ON roles (name)',
    'CREATE UNIQUE INDEX IF NOT EXISTS role_permissions_role_permission_key ON role_permissions (role_id, permission_key)',
    'CREATE UNIQUE INDEX IF NOT EXISTS leave_approval_config_leave_type_key ON leave_approval_config (leave_type)',
    'CREATE UNIQUE INDEX IF NOT EXISTS users_employee_id_key ON users (employee_id)',
  ];
  for (const sql of stmts) {
    try {
      await pool.query(sql);
    } catch (err) {
      // Table may not exist yet; schema.sql will create it.
    }
  }
}

async function ensureWorkScheduleSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS work_schedule_types (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      type VARCHAR(10) NOT NULL DEFAULT 'normal' CHECK (type IN ('normal', 'shift')),
      shift_count INTEGER DEFAULT 1 CHECK (shift_count BETWEEN 1 AND 4),
      department VARCHAR(100),
      "position" VARCHAR(100),
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      position_id INTEGER REFERENCES positions(id) ON DELETE SET NULL,
      is_default BOOLEAN DEFAULT FALSE,
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS work_shifts (
      id SERIAL PRIMARY KEY,
      schedule_type_id INTEGER REFERENCES work_schedule_types(id) ON DELETE CASCADE,
      name VARCHAR(100) NOT NULL,
      shift_order INTEGER DEFAULT 1 CHECK (shift_order BETWEEN 1 AND 4),
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      break_start TIME,
      break_end TIME,
      is_overnight BOOLEAN DEFAULT FALSE,
      color VARCHAR(7) DEFAULT '#3b82f6',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS work_shift_breaks (
      id SERIAL PRIMARY KEY,
      shift_id INTEGER NOT NULL REFERENCES work_shifts(id) ON DELETE CASCADE,
      name VARCHAR(100) NOT NULL DEFAULT 'Istirahat',
      break_order SMALLINT NOT NULL DEFAULT 1 CHECK (break_order BETWEEN 1 AND 3),
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (shift_id, break_order)
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_work_shift_breaks_shift ON work_shift_breaks(shift_id)');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS overtime_rules (
      id SERIAL PRIMARY KEY,
      schedule_type_id INTEGER UNIQUE REFERENCES work_schedule_types(id) ON DELETE CASCADE,
      overtime_type VARCHAR(20) NOT NULL DEFAULT 'immediate' CHECK (overtime_type IN ('immediate', 'after_grace')),
      grace_period_minutes INTEGER DEFAULT 0,
      min_overtime_minutes INTEGER DEFAULT 30,
      max_overtime_hours DECIMAL(4,1) DEFAULT 4,
      rate_multiplier DECIMAL(3,1) DEFAULT 1.5,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS employee_shift_assignments (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      shift_id INTEGER REFERENCES work_shifts(id) ON DELETE CASCADE,
      assignment_date DATE NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, assignment_date)
    )
  `);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_esa_user ON employee_shift_assignments(user_id)');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_esa_date ON employee_shift_assignments(assignment_date)');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_esa_shift ON employee_shift_assignments(shift_id)');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS overtime_requests (
      id SERIAL PRIMARY KEY,
      spl_number VARCHAR(50) UNIQUE,
      date DATE NOT NULL,
      shift_id INTEGER REFERENCES work_shifts(id) ON DELETE SET NULL,
      department VARCHAR(100),
      overtime_start TIME NOT NULL,
      overtime_end TIME NOT NULL,
      estimated_hours DECIMAL(8,4) NOT NULL,
      reason TEXT NOT NULL,
      status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
      requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_at TIMESTAMP,
      admin_notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS overtime_request_employees (
      id SERIAL PRIMARY KEY,
      overtime_request_id INTEGER REFERENCES overtime_requests(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      actual_hours DECIMAL(8,4),
      notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(overtime_request_id, user_id)
    )
  `);
  await pool.query(`ALTER TABLE work_schedule_types ADD COLUMN IF NOT EXISTS "position" VARCHAR(100)`);
  await pool.query(`ALTER TABLE work_schedule_types ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL`);
  await pool.query(`ALTER TABLE work_schedule_types ADD COLUMN IF NOT EXISTS position_id INTEGER REFERENCES positions(id) ON DELETE SET NULL`);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_wst_department_id ON work_schedule_types(department_id)');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_wst_position_id ON work_schedule_types(position_id)');
  await pool.query(`
    UPDATE work_schedule_types wst
    SET department_id = d.id
    FROM departments d
    WHERE wst.department_id IS NULL
      AND wst.department IS NOT NULL
      AND wst.department <> ''
      AND wst.department = d.name
  `);
  await pool.query(`
    UPDATE work_schedule_types wst
    SET position_id = p.id
    FROM positions p
    WHERE wst.position_id IS NULL
      AND wst."position" IS NOT NULL
      AND wst."position" <> ''
      AND wst."position" = p.name
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS work_schedule_departments (
      schedule_type_id INTEGER NOT NULL REFERENCES work_schedule_types(id) ON DELETE CASCADE,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      PRIMARY KEY (schedule_type_id, department_id)
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS work_schedule_positions (
      schedule_type_id INTEGER NOT NULL REFERENCES work_schedule_types(id) ON DELETE CASCADE,
      position_id INTEGER NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
      PRIMARY KEY (schedule_type_id, position_id)
    )
  `);
  await pool.query(`
    INSERT INTO work_schedule_departments (schedule_type_id, department_id)
    SELECT id, department_id FROM work_schedule_types
    WHERE department_id IS NOT NULL
    ON CONFLICT DO NOTHING
  `);
  await pool.query(`
    INSERT INTO work_schedule_positions (schedule_type_id, position_id)
    SELECT id, position_id FROM work_schedule_types
    WHERE position_id IS NOT NULL
    ON CONFLICT DO NOTHING
  `);
  try {
    await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS overtime_rules_schedule_type_id_key ON overtime_rules (schedule_type_id)');
  } catch (_) { /* already exists as table constraint */ }
  await pool.query(`ALTER TABLE overtime_requests ALTER COLUMN estimated_hours TYPE DECIMAL(8,4)`);
  await pool.query(`ALTER TABLE overtime_request_employees ALTER COLUMN actual_hours TYPE DECIMAL(8,4)`);
  await pool.query(`ALTER TABLE overtime_records ALTER COLUMN hours TYPE DECIMAL(8,4)`);
  await pool.query(`ALTER TABLE payroll_items ALTER COLUMN overtime_hours TYPE DECIMAL(8,4)`);
  await pool.query(`INSERT INTO settings (key, value) VALUES ('overtime_calc_unit', 'per_hour') ON CONFLICT (key) DO NOTHING`);
  await pool.query(`INSERT INTO settings (key, value) VALUES ('overtime_duration_mode', 'full') ON CONFLICT (key) DO NOTHING`);
  await pool.query(`INSERT INTO settings (key, value) VALUES ('overtime_after_shift_mode', 'required') ON CONFLICT (key) DO NOTHING`);
  await pool.query(`INSERT INTO settings (key, value) VALUES ('holiday_overtime_request_mode', 'required') ON CONFLICT (key) DO NOTHING`);
}

async function ensurePayrollPeriodSchema() {
  await pool.query(`ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS period_type VARCHAR(10) NOT NULL DEFAULT 'monthly'`);
  await pool.query(`ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS week_start DATE`);
  await pool.query(`ALTER TABLE payroll_runs ADD COLUMN IF NOT EXISTS week_end DATE`);
  await pool.query(`ALTER TABLE payroll_runs DROP CONSTRAINT IF EXISTS payroll_runs_period_month_period_year_key`);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS payroll_runs_monthly_period
    ON payroll_runs (period_month, period_year)
    WHERE period_type = 'monthly'
  `);
  await pool.query(`DROP INDEX IF EXISTS payroll_runs_weekly_start`);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS payroll_runs_weekly_range
    ON payroll_runs (week_start, week_end)
    WHERE period_type = 'weekly'
  `);
}

async function ensureAssessmentPeriodSchema() {
  await pool.query(`ALTER TABLE discipline_assessments ADD COLUMN IF NOT EXISTS period_type VARCHAR(10) NOT NULL DEFAULT 'month'`);
  await pool.query(`ALTER TABLE discipline_assessments ADD COLUMN IF NOT EXISTS period_end_month INTEGER`);
  await pool.query(`ALTER TABLE discipline_assessments ADD COLUMN IF NOT EXISTS period_end_year INTEGER`);
  await pool.query(`
    UPDATE discipline_assessments
    SET period_end_month = COALESCE(period_end_month, period_month),
        period_end_year = COALESCE(period_end_year, period_year),
        period_type = COALESCE(NULLIF(period_type, ''), 'month')
  `);
  await pool.query(`ALTER TABLE discipline_assessments DROP CONSTRAINT IF EXISTS discipline_assessments_user_id_period_month_period_year_key`);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS discipline_assessments_period_key
    ON discipline_assessments (user_id, period_type, period_year, period_month, period_end_year, period_end_month)
  `);
  await pool.query(`INSERT INTO settings (key, value) VALUES ('assessment_weight_attendance', '40') ON CONFLICT (key) DO NOTHING`);
  await pool.query(`INSERT INTO settings (key, value) VALUES ('assessment_weight_attitude', '30') ON CONFLICT (key) DO NOTHING`);
  await pool.query(`INSERT INTO settings (key, value) VALUES ('assessment_weight_performance', '30') ON CONFLICT (key) DO NOTHING`);
}

async function ensureAppTimezone() {
  await pool.query(`SET TIME ZONE '${APP_TIMEZONE}'`);

  const flag = await pool.query(`SELECT value FROM settings WHERE key = 'app_timezone_wib_v2'`);
  if (flag.rows[0]?.value === 'done') {
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET TIME ZONE '${APP_TIMEZONE}'`);

    const shifted = await client.query(`
      UPDATE attendance_records
      SET recorded_at = recorded_at + INTERVAL '7 hours'
      WHERE photo_path ~ '[0-9]{13}'
        AND recorded_at <= (
          (to_timestamp(substring(photo_path from '([0-9]{13})')::bigint / 1000.0) AT TIME ZONE 'Asia/Jakarta')
          - INTERVAL '6 hours 30 minutes'
        )
        AND recorded_at >= (
          (to_timestamp(substring(photo_path from '([0-9]{13})')::bigint / 1000.0) AT TIME ZONE 'Asia/Jakarta')
          - INTERVAL '7 hours 30 minutes'
        )
    `);

    await client.query(`
      INSERT INTO settings (key, value)
      VALUES ('app_timezone_wib_v2', 'done')
      ON CONFLICT (key) DO UPDATE SET value = 'done', updated_at = CURRENT_TIMESTAMP
    `);
    await client.query('COMMIT');
    console.log(`Shifted ${shifted.rowCount} UTC attendance timestamps to Asia/Jakarta`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { pool, ensurePrerequisiteUniques, ensureWorkScheduleSchema, ensurePayrollPeriodSchema, ensureAssessmentPeriodSchema, ensureAppTimezone };
