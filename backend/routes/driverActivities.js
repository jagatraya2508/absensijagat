const express = require('express');
const router = express.Router();
const { pool } = require('../db');
const { authenticateToken, hasPermission } = require('../middleware/auth');
const { getDriverPickerConfig, driverPickerWhere, findAllowedDriver } = require('../utils/driverPicker');
const { findStandardSalary } = require('../utils/driverSalaryRate');
const { todayInAppTz } = require('../utils/appTime');
const { getOvertimeCalcSettings, resolveSplHours, calcOvertimeAmount, roundHours, getAttendanceWindow } = require('../utils/overtimeCalc');
const { detectHoliday, getHolidayOvertimePaySettings, holidayPayForType } = require('../utils/holiday');
const { listAutoOvertimeDays } = require('../utils/autoOvertime');
const canManageDriverActivities = hasPermission('admin.driver_activities');
const { isDriverVehicleEnabled } = require('../utils/driverFeatures');

function isActivityReportPath(pathname) {
    return pathname === '/report'
        || pathname === '/report-divisions'
        || pathname === '/report-people'
        || pathname.startsWith('/export/report/');
}

router.use(async (req, res, next) => {
    if (isActivityReportPath(req.path)) return next();
    try {
        if (await isDriverVehicleEnabled()) return next();
        return res.status(403).json({ error: 'Fitur supir dan kendaraan sedang tidak digunakan' });
    } catch (error) {
        console.error('Driver vehicle feature check error:', error);
        return res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

function tripAllowanceAmount(row) {
    return money(row?.subuh_amount) + money(row?.rit_amount) + money(row?.ritase_amount) + money(row?.overnight_amount);
}

function visibleReportAmount(row, driverFeaturesOn) {
    const amount = money(row?.amount);
    return driverFeaturesOn ? amount : amount - tripAllowanceAmount(row);
}
const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');

function activityDateYmd(value) {
    if (!value) return '';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    return todayInAppTz(new Date(value));
}

function flagOn(value) {
    return value === true || value === 't' || value === 'true' || value === 1 || value === '1';
}

function money(value) {
    const amount = parseFloat(value);
    return Number.isFinite(amount) ? amount : 0;
}

function extraRitaseCount(ritCount) {
    return Math.max(0, (parseInt(ritCount, 10) || 0) - 1);
}

function ritaseAllowance(row) {
    const unified = money(row?.driver_ritase_allowance);
    if (unified > 0) return unified;
    return Math.max(money(row?.driver_ritase_dekat_allowance), money(row?.driver_ritase_jauh_allowance));
}

function dateOnlyParam(value) {
    const text = String(value || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}

async function hasCheckInOnDate(userId, date, db = pool) {
    const result = await db.query(
        `SELECT 1
         FROM attendance_records
         WHERE user_id = $1
           AND type = 'check_in'
           AND DATE(recorded_at) = $2::date
         LIMIT 1`,
        [userId, date]
    );
    return result.rows.length > 0;
}

function isAdminRole(role) {
    return role === 'admin' || role === 'super_admin' || role === 'superadmin';
}

async function canSkipDriverCheckin(user, db = pool) {
    if (!user || user.role === 'driver_activity' || user.role === 'kiosk') return false;
    const setting = await db.query(
        `SELECT value FROM settings WHERE key = 'driver_activity_admin_skip_checkin'`
    );
    if (setting.rows[0]?.value !== 'true') return false;
    if (isAdminRole(user.role)) return true;
    const permission = await db.query(
        `SELECT 1
         FROM role_permissions rp
         JOIN roles r ON rp.role_id = r.id
         WHERE r.name = $1 AND rp.permission_key = 'admin.driver_activity_skip_checkin'
         LIMIT 1`,
        [user.role]
    );
    return permission.rows.length > 0;
}

async function assertCheckedIn(userId, date, db = pool, actor = null) {
    const ymd = dateOnlyParam(date);
    if (!userId || !ymd) {
        const error = new Error('Driver dan tanggal harus diisi');
        error.status = 400;
        throw error;
    }
    if (await hasCheckInOnDate(userId, ymd, db)) return;
    if (actor && await canSkipDriverCheckin(actor, db)) return;
    const error = new Error('Aktivitas hanya bisa diproses setelah driver atau kenek absen masuk pada tanggal tersebut');
    error.status = 400;
    throw error;
}

function buildActivityFilter(queryParams) {
    const { month, year, user_id, start_date, end_date, search, crew_role } = queryParams;
    let query = `
            SELECT da.*, u.name as user_name, u.employee_id, u.role as user_role,
                   ed.driver_role, ed.is_driver, ed.salary_type, ed.use_salary_list,
                   ed.division, ed.department, ed.position,
                   ed.driver_subuh_allowance, ed.driver_rit_allowance, ed.driver_inap_allowance,
                   ed.driver_ritase_allowance, ed.driver_ritase_dekat_allowance, ed.driver_ritase_jauh_allowance,
                   COALESCE(ed.basic_salary, 0) as driver_basic_salary,
                   ed.vehicle_type_id as driver_default_vehicle_id,
                   default_vt.name as driver_default_vehicle_name,
                   COALESCE(default_vt.daily_rate, 0) as driver_default_vehicle_rate,
                   COALESCE(vt.name, default_vt.name) as vehicle_type_name,
                   COALESCE(vt.daily_rate, default_vt.daily_rate, 0) as vehicle_daily_rate
            FROM driver_activities da
            JOIN users u ON da.user_id = u.id
            LEFT JOIN employee_details ed ON da.user_id = ed.user_id
            LEFT JOIN vehicle_types default_vt ON ed.vehicle_type_id = default_vt.id
            LEFT JOIN vehicle_types vt ON da.vehicle_type_id = vt.id
            WHERE 1=1
        `;
    const params = [];
    let paramIdx = 1;
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/;

    if (start_date || end_date) {
        if (start_date && !dateOnly.test(start_date)) {
            const error = new Error('Format tanggal awal tidak valid');
            error.status = 400;
            throw error;
        }
        if (end_date && !dateOnly.test(end_date)) {
            const error = new Error('Format tanggal akhir tidak valid');
            error.status = 400;
            throw error;
        }
        if (start_date && end_date && start_date > end_date) {
            const error = new Error('Tanggal awal tidak boleh setelah tanggal akhir');
            error.status = 400;
            throw error;
        }
        if (start_date) {
            query += ` AND da.activity_date >= $${paramIdx}::date`;
            params.push(start_date);
            paramIdx++;
        }
        if (end_date) {
            query += ` AND da.activity_date <= $${paramIdx}::date`;
            params.push(end_date);
            paramIdx++;
        }
    } else if (month && year) {
        query += ` AND EXTRACT(MONTH FROM da.activity_date) = $${paramIdx} AND EXTRACT(YEAR FROM da.activity_date) = $${paramIdx + 1}`;
        params.push(month, year);
        paramIdx += 2;
    }
    if (user_id) {
        query += ` AND da.user_id = $${paramIdx}`;
        params.push(user_id);
        paramIdx++;
    }
    if (search && String(search).trim()) {
        query += ` AND (u.name ILIKE $${paramIdx} OR u.employee_id ILIKE $${paramIdx})`;
        params.push(`%${String(search).trim()}%`);
        paramIdx++;
    }
    if (crew_role === 'kenek') {
        query += ` AND ed.driver_role = 'kenek'`;
    } else if (crew_role === 'supir') {
        query += ` AND COALESCE(ed.driver_role, '') <> 'kenek'`;
    }

    query += ' ORDER BY da.activity_date ASC, u.name ASC, da.id ASC';
    return { query, params };
}

async function fetchActivityRows(queryParams) {
    const { query, params } = buildActivityFilter(queryParams);
    const result = await pool.query(query, params);
    return result.rows;
}

function normalizeDivision(value) {
    return String(value || '').trim();
}

function divisionKey(value) {
    return normalizeDivision(value).toLowerCase();
}

function parseDivisions(queryParams = {}) {
    const raw = String(queryParams.divisions || '').trim();
    if (raw.toLowerCase() === 'none') return { all: false, names: new Set() };
    if (!raw || raw.toLowerCase() === 'all') {
        if (!raw && (queryParams.crew_groups || queryParams.crew_role)) {
            const legacy = String(queryParams.crew_groups || queryParams.crew_role || '').toLowerCase();
            if (legacy === 'none') return { all: false, names: new Set() };
            if (legacy.includes('all')) return { all: true, names: new Set() };
            const names = new Set();
            if (legacy.includes('supir')) names.add('driver');
            if (legacy.includes('kenek')) names.add('kenek');
            if (legacy.includes('security')) names.add('security');
            return { all: false, names: names.size ? names : new Set(['driver', 'kenek']) };
        }
        return { all: true, names: new Set() };
    }
    return {
        all: false,
        names: new Set(raw.split('|').map((item) => divisionKey(item)).filter(Boolean))
    };
}

function divisionSelected(filter, division) {
    if (filter.all) return true;
    return filter.names.has(divisionKey(division));
}

function isActivityDivision(division) {
    const key = divisionKey(division);
    return key === 'driver' || key === 'kenek';
}

function reportEmployeeWhere() {
    return `COALESCE(u.is_active, true) = true
        AND COALESCE(u.role, '') NOT IN ('admin', 'super_admin', 'superadmin', 'kiosk', 'driver_activity')`;
}

async function fetchReportPeople() {
    const result = await pool.query(`
        SELECT u.id, u.name, u.employee_id, u.role as user_role,
               ed.driver_role, ed.is_driver, ed.division, ed.department, ed.position
        FROM users u
        LEFT JOIN employee_details ed ON u.id = ed.user_id
        WHERE ${reportEmployeeWhere()}
        ORDER BY u.name ASC
    `);
    return result.rows;
}

async function fetchAttendanceReportRows(queryParams, filter) {
    const start = dateOnlyParam(queryParams.start_date);
    const end = dateOnlyParam(queryParams.end_date);
    if (!start || !end) return [];

    const needsAttendance = filter.all || [...filter.names].some((name) => !isActivityDivision(name));
    if (!needsAttendance) return [];

    const params = [start, end];
    let userFilter = '';
    if (queryParams.user_id) {
        params.push(queryParams.user_id);
        userFilter = ` AND u.id = $${params.length}`;
    }

    const result = await pool.query(`
        SELECT DISTINCT ON (u.id, day.activity_date)
               u.id as user_id, day.activity_date, u.name as user_name, u.employee_id, u.role as user_role,
               ed.driver_role, ed.is_driver, ed.salary_type, ed.use_salary_list,
               ed.division, ed.department, ed.position,
               ed.driver_subuh_allowance, ed.driver_rit_allowance, ed.driver_inap_allowance,
               ed.driver_ritase_allowance, ed.driver_ritase_dekat_allowance, ed.driver_ritase_jauh_allowance,
               COALESCE(ed.basic_salary, 0) as driver_basic_salary,
               ed.vehicle_type_id as driver_default_vehicle_id,
               vt.name as driver_default_vehicle_name,
               COALESCE(vt.daily_rate, 0) as driver_default_vehicle_rate,
               vt.name as vehicle_type_name,
               COALESCE(vt.daily_rate, 0) as vehicle_daily_rate
        FROM users u
        LEFT JOIN employee_details ed ON u.id = ed.user_id
        LEFT JOIN vehicle_types vt ON ed.vehicle_type_id = vt.id
        JOIN (
            SELECT user_id, DATE(recorded_at) as activity_date
            FROM attendance_records
            WHERE type = 'check_in'
              AND DATE(recorded_at) >= $1::date
              AND DATE(recorded_at) <= $2::date
            UNION
            SELECT user_id, date as activity_date
            FROM overtime_records
            WHERE status = 'approved'
              AND date >= $1::date
              AND date <= $2::date
            UNION
            SELECT ore.user_id, otr.date as activity_date
            FROM overtime_requests otr
            JOIN overtime_request_employees ore ON ore.overtime_request_id = otr.id
            WHERE otr.status IN ('approved', 'completed')
              AND otr.date >= $1::date
              AND otr.date <= $2::date
        ) day ON day.user_id = u.id
        WHERE ${reportEmployeeWhere()}
          ${userFilter}
        ORDER BY u.id, day.activity_date
    `, params);

    return result.rows
        .map((row) => ({
            ...row,
            id: `att-${row.user_id}-${activityDateYmd(row.activity_date)}`,
            activity_date: activityDateYmd(row.activity_date),
            is_subuh: false,
            departure_time: null,
            rit_count: 0,
            rit_notes: null,
            is_overnight: false,
            notes: null
        }))
        .filter((row) => divisionSelected(filter, row.division) && !isActivityDivision(row.division));
}

async function fetchReportRows(queryParams) {
    const filter = parseDivisions(queryParams);
    if (!filter.all && filter.names.size === 0) return [];

    const activityQuery = { ...queryParams };
    delete activityQuery.crew_role;
    const activityRows = (await fetchActivityRows(activityQuery))
        .filter((row) => divisionSelected(filter, row.division));

    const existingDays = new Set(activityRows.map((row) => `${row.user_id}|${activityDateYmd(row.activity_date)}`));
    const attendanceRows = (await fetchAttendanceReportRows(queryParams, filter))
        .filter((row) => !existingDays.has(`${row.user_id}|${row.activity_date}`));

    return [...activityRows, ...attendanceRows].sort((a, b) => {
        const dateCmp = String(activityDateYmd(a.activity_date)).localeCompare(String(activityDateYmd(b.activity_date)));
        if (dateCmp !== 0) return dateCmp;
        return String(a.user_name || '').localeCompare(String(b.user_name || ''), 'id');
    });
}

async function resolveDailyRate(row, cache) {
    const salaryType = row.salary_type || 'daily';
    let baseSalaryRate = money(row.driver_basic_salary);
    const crewRole = row.driver_role === 'kenek' ? 'kenek' : 'supir';
    const vehicleTypeId = row.vehicle_type_id || row.driver_default_vehicle_id;
    const cacheKey = [crewRole, row.division, row.department, row.position, vehicleTypeId, salaryType, row.use_salary_list].join('|');

    if (cache.has(cacheKey)) return cache.get(cacheKey);

    if (row.use_salary_list) {
        const listed = await findStandardSalary(pool, {
            crewRole,
            division: row.division,
            department: row.department,
            position: row.position,
            vehicleTypeId,
            salaryType
        });
        if (listed != null) baseSalaryRate = listed;
    }

    let dailyRate = baseSalaryRate;
    if (salaryType === 'daily') {
        const masterRate = await findStandardSalary(pool, {
            crewRole,
            division: row.division,
            department: row.department,
            position: row.position,
            vehicleTypeId,
            salaryType: 'daily'
        });
        const vehicleRate = money(row.vehicle_daily_rate);
        const standardRate = masterRate != null ? masterRate : vehicleRate;
        dailyRate = Math.max(baseSalaryRate, standardRate);
    } else {
        dailyRate = 0;
    }

    cache.set(cacheKey, dailyRate);
    return dailyRate;
}

function addAmount(map, key, amount) {
    map.set(key, (map.get(key) || 0) + money(amount));
}

async function loadOvertimeByDay(rows) {
    const overtimeByDay = new Map();
    const overtimeDays = new Set();
    const mealRateByUser = new Map();
    if (!rows.length) return { overtimeByDay, overtimeDays, mealRateByUser };

    const userIds = [...new Set(rows.map((row) => parseInt(row.user_id, 10)).filter(Boolean))];
    const dates = rows.map((row) => activityDateYmd(row.activity_date)).filter(Boolean).sort();
    if (!userIds.length || !dates.length) return { overtimeByDay, overtimeDays, mealRateByUser };

    const start = dates[0];
    const end = dates[dates.length - 1];
    const rateResult = await pool.query(
        `SELECT user_id,
                COALESCE(overtime_rate, 50000) AS overtime_rate,
                COALESCE(overtime_meal_allowance, 20000) AS overtime_meal_allowance
         FROM employee_details
         WHERE user_id = ANY($1::int[])`,
        [userIds]
    );
    const rateByUser = new Map(rateResult.rows.map((row) => [String(row.user_id), money(row.overtime_rate) || 50000]));
    rateResult.rows.forEach((row) => {
        mealRateByUser.set(String(row.user_id), money(row.overtime_meal_allowance));
    });
    const hourlyRate = (userId) => rateByUser.get(String(userId)) || 50000;

    const { unit, durationMode } = await getOvertimeCalcSettings(pool);
    const holidaySettings = await getHolidayOvertimePaySettings(pool);

    const records = await pool.query(
        `SELECT user_id, date, hours, total_amount, rate_per_hour
         FROM overtime_records
         WHERE user_id = ANY($1::int[])
           AND status = 'approved'
           AND date >= $2::date
           AND date <= $3::date
           AND COALESCE(description, '') NOT LIKE 'Lembur otomatis%'`,
        [userIds, start, end]
    );
    for (const row of records.rows) {
        const key = `${row.user_id}|${activityDateYmd(row.date)}`;
        const recordHours = roundHours(row.hours, unit);
        const amount = unit === 'per_minute'
            ? calcOvertimeAmount(recordHours, row.rate_per_hour || hourlyRate(row.user_id), 1, unit)
            : (parseFloat(row.total_amount) || 0);
        addAmount(overtimeByDay, key, amount);
        if ((parseFloat(row.hours) || 0) > 0) overtimeDays.add(key);
    }

    const requests = await pool.query(
        `SELECT ore.user_id,
                ore.actual_hours,
                otr.estimated_hours,
                otr.overtime_start,
                otr.overtime_end,
                otr.date,
                COALESCE(rl.rate_multiplier, 1.5) AS rate_multiplier
         FROM overtime_requests otr
         JOIN overtime_request_employees ore ON ore.overtime_request_id = otr.id
         LEFT JOIN work_shifts ws ON ws.id = otr.shift_id
         LEFT JOIN overtime_rules rl ON rl.schedule_type_id = ws.schedule_type_id
         WHERE ore.user_id = ANY($1::int[])
           AND otr.status IN ('approved', 'completed')
           AND otr.date >= $2::date
           AND otr.date <= $3::date`,
        [userIds, start, end]
    );

    const attendanceCache = new Map();
    for (const row of requests.rows) {
        const dateKey = activityDateYmd(row.date);
        let checkIn = null;
        let checkOut = null;
        if (durationMode === 'attendance' && (row.actual_hours == null || row.actual_hours === '')) {
            const attendanceKey = `${row.user_id}|${dateKey}`;
            if (!attendanceCache.has(attendanceKey)) {
                attendanceCache.set(attendanceKey, await getAttendanceWindow(pool, row.user_id, dateKey));
            }
            const attendance = attendanceCache.get(attendanceKey);
            checkIn = attendance.checkIn;
            checkOut = attendance.checkOut;
        }
        const splHours = resolveSplHours({
            actualHours: row.actual_hours,
            estimatedHours: row.estimated_hours,
            start: row.overtime_start,
            end: row.overtime_end,
            unit,
            durationMode,
            date: dateKey,
            checkIn,
            checkOut
        });
        const holiday = await detectHoliday(row.user_id, dateKey, pool);
        const holidayPay = holidayPayForType(holiday.holidayType, hourlyRate(row.user_id), holidaySettings);
        addAmount(
            overtimeByDay,
            `${row.user_id}|${dateKey}`,
            calcOvertimeAmount(
                splHours,
                holidayPay.rate,
                holidayPay.multiplier == null ? row.rate_multiplier : holidayPay.multiplier,
                unit
            )
        );
        overtimeDays.add(`${row.user_id}|${dateKey}`);
    }

    const autoDays = await listAutoOvertimeDays({
        db: pool,
        userIds,
        start,
        end,
        unit
    });
    for (const day of autoDays) {
        let amount = 0;
        if (day.kind === 'holiday') {
            const holidayPay = holidayPayForType(day.holiday?.holidayType, hourlyRate(day.user_id), holidaySettings);
            amount = calcOvertimeAmount(
                day.hours,
                holidayPay.rate,
                holidayPay.multiplier == null ? 1 : holidayPay.multiplier,
                unit
            );
        } else {
            amount = calcOvertimeAmount(day.hours, hourlyRate(day.user_id), day.rule?.rate_multiplier || 1.5, unit);
        }
        addAmount(overtimeByDay, `${day.user_id}|${day.date}`, amount);
        if ((parseFloat(day.hours) || 0) > 0) overtimeDays.add(`${day.user_id}|${day.date}`);
    }

    return { overtimeByDay, overtimeDays, mealRateByUser };
}

async function enrichReportRows(rows) {
    const cache = new Map();
    const dayRows = new Map();

    for (const row of rows) {
        const dayKey = `${row.user_id}|${activityDateYmd(row.activity_date)}`;
        if (!dayRows.has(dayKey)) dayRows.set(dayKey, []);
        dayRows.get(dayKey).push(row);
    }

    const dailyByDay = new Map();
    for (const [dayKey, grouped] of dayRows) {
        let dailyRate = 0;
        for (const row of grouped) {
            dailyRate = Math.max(dailyRate, await resolveDailyRate(row, cache));
        }
        dailyByDay.set(dayKey, dailyRate);
    }

    const { overtimeByDay, overtimeDays, mealRateByUser } = await loadOvertimeByDay(rows);
    const paidDays = new Set();
    const paidSubuh = new Set();
    const paidOvernight = new Set();
    const paidOvertime = new Set();
    const paidOvertimeMeal = new Set();
    const enriched = [];

    for (const row of rows) {
        const dayKey = `${row.user_id}|${activityDateYmd(row.activity_date)}`;
        let dailyAmount = 0;
        if (!paidDays.has(dayKey)) {
            paidDays.add(dayKey);
            dailyAmount = dailyByDay.get(dayKey) || 0;
        }

        let overtimeAmount = 0;
        if (!paidOvertime.has(dayKey)) {
            paidOvertime.add(dayKey);
            overtimeAmount = overtimeByDay.get(dayKey) || 0;
        }

        let overtimeMealAmount = 0;
        if (!paidOvertimeMeal.has(dayKey)) {
            paidOvertimeMeal.add(dayKey);
            if (overtimeDays.has(dayKey)) {
                const mealRate = mealRateByUser.has(String(row.user_id))
                    ? mealRateByUser.get(String(row.user_id))
                    : 20000;
                overtimeMealAmount = money(mealRate);
            }
        }

        let subuhAmount = 0;
        if (flagOn(row.is_subuh) && !paidSubuh.has(dayKey)) {
            paidSubuh.add(dayKey);
            subuhAmount = money(row.driver_subuh_allowance);
        }

        let overnightAmount = 0;
        if (flagOn(row.is_overnight) && !paidOvernight.has(dayKey)) {
            paidOvernight.add(dayKey);
            overnightAmount = money(row.driver_inap_allowance);
        }

        const ritAmount = (parseInt(row.rit_count, 10) || 0) * money(row.driver_rit_allowance);
        const ritaseCount = extraRitaseCount(row.rit_count);
        const ritaseAmount = ritaseCount * ritaseAllowance(row);
        const allowanceAmount = subuhAmount + ritAmount + overnightAmount + ritaseAmount;

        enriched.push({
            ...row,
            activity_date: activityDateYmd(row.activity_date),
            daily_amount: dailyAmount,
            subuh_amount: subuhAmount,
            rit_amount: ritAmount,
            ritase_count: ritaseCount,
            ritase_amount: ritaseAmount,
            overnight_amount: overnightAmount,
            overtime_amount: overtimeAmount,
            overtime_meal_amount: overtimeMealAmount,
            allowance_amount: allowanceAmount,
            amount: dailyAmount + allowanceAmount + overtimeAmount + overtimeMealAmount
        });
    }

    return enriched;
}

function reportTotals(rows) {
    return rows.reduce((acc, row) => ({
        records: acc.records + 1,
        people: acc.people.add(String(row.user_id)),
        rit: acc.rit + (parseInt(row.rit_count, 10) || 0),
        subuh: acc.subuh + (flagOn(row.is_subuh) ? 1 : 0),
        overnight: acc.overnight + (flagOn(row.is_overnight) ? 1 : 0),
        subuh_amount: acc.subuh_amount + money(row.subuh_amount),
        ritase_amount: acc.ritase_amount + money(row.ritase_amount),
        overnight_amount: acc.overnight_amount + money(row.overnight_amount),
        daily_amount: acc.daily_amount + money(row.daily_amount),
        overtime_amount: acc.overtime_amount + money(row.overtime_amount),
        overtime_meal_amount: acc.overtime_meal_amount + money(row.overtime_meal_amount),
        amount: acc.amount + money(row.amount)
    }), { records: 0, people: new Set(), rit: 0, subuh: 0, overnight: 0, subuh_amount: 0, ritase_amount: 0, overnight_amount: 0, daily_amount: 0, overtime_amount: 0, overtime_meal_amount: 0, amount: 0 });
}

// Get driver activities (with filters)
router.get('/', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const rows = await fetchActivityRows(req.query);
        res.json(rows);
    } catch (error) {
        if (error.status === 400) return res.status(400).json({ error: error.message });
        console.error('Get driver activities error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.get('/report', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const rows = sortReportRows(await enrichReportRows(await fetchReportRows(req.query)), req.query);
        const totals = reportTotals(rows);
        res.json({
            rows,
            summary: {
                records: totals.records,
                people: totals.people.size,
                rit: totals.rit,
                subuh: totals.subuh,
                overnight: totals.overnight,
                daily_amount: totals.daily_amount,
                overtime_amount: totals.overtime_amount,
                overtime_meal_amount: totals.overtime_meal_amount,
                amount: totals.amount
            }
        });
    } catch (error) {
        if (error.status === 400) return res.status(400).json({ error: error.message });
        console.error('Get driver activity report error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Get summary for payroll (per driver per month)
router.get('/summary', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const { month, year } = req.query;
        if (!month || !year) {
            return res.status(400).json({ error: 'Month and year are required' });
        }

        const result = await pool.query(`
            SELECT da.user_id, u.name as user_name, u.employee_id,
                   COUNT(DISTINCT da.activity_date) as total_days,
                   COUNT(DISTINCT da.activity_date) FILTER (WHERE da.is_subuh) as total_subuh,
                   SUM(da.rit_count) as total_rit,
                   COUNT(DISTINCT da.activity_date) FILTER (WHERE da.is_overnight) as total_overnight,
                   SUM(GREATEST(COALESCE(da.rit_count, 1) - 1, 0)) as total_ritase,
                   COALESCE(ed.driver_subuh_allowance, 0) as tarif_subuh,
                   COALESCE(ed.driver_rit_allowance, 0) as tarif_rit,
                   COALESCE(ed.driver_inap_allowance, 0) as tarif_inap,
                   COALESCE(NULLIF(ed.driver_ritase_allowance, 0), NULLIF(ed.driver_ritase_dekat_allowance, 0), ed.driver_ritase_jauh_allowance, 0) as tarif_ritase
            FROM driver_activities da
            JOIN users u ON da.user_id = u.id
            LEFT JOIN employee_details ed ON da.user_id = ed.user_id
            WHERE EXTRACT(MONTH FROM da.activity_date) = $1
              AND EXTRACT(YEAR FROM da.activity_date) = $2
            GROUP BY da.user_id, u.name, u.employee_id, 
                     ed.driver_subuh_allowance, ed.driver_rit_allowance, ed.driver_inap_allowance, ed.driver_ritase_allowance, ed.driver_ritase_dekat_allowance, ed.driver_ritase_jauh_allowance
            ORDER BY u.name ASC
        `, [month, year]);

        // Calculate totals
        const summary = result.rows.map(row => {
            const subuhAmt = parseInt(row.total_subuh) * parseFloat(row.tarif_subuh);
            const ritAmt = parseInt(row.total_rit) * parseFloat(row.tarif_rit);
            const overnightAmt = parseInt(row.total_overnight) * parseFloat(row.tarif_inap);
            const ritaseAmt = parseInt(row.total_ritase) * parseFloat(row.tarif_ritase);
            return {
                ...row,
                total_subuh_amount: subuhAmt,
                total_rit_amount: ritAmt,
                total_overnight_amount: overnightAmt,
                total_ritase_amount: ritaseAmt,
                grand_total: subuhAmt + ritAmt + overnightAmt + ritaseAmt
            };
        });

        res.json(summary);
    } catch (error) {
        console.error('Get driver summary error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.get('/report-divisions', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT DISTINCT ON (LOWER(TRIM(name))) TRIM(name) as name
            FROM (
                SELECT TRIM(name) as name, 1 as source
                FROM divisions
                WHERE TRIM(COALESCE(name, '')) <> ''
                UNION ALL
                SELECT DISTINCT TRIM(division) as name, 2 as source
                FROM employee_details
                WHERE TRIM(COALESCE(division, '')) <> ''
            ) names
            ORDER BY LOWER(TRIM(name)), source, name
        `);
        res.json(result.rows.map((row) => row.name).filter(Boolean).sort((a, b) => a.localeCompare(b, 'id')));
    } catch (error) {
        console.error('Get report divisions error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.get('/report-people', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const filter = parseDivisions(req.query);
        const people = (await fetchReportPeople()).filter((person) => divisionSelected(filter, person.division));
        res.json(people);
    } catch (error) {
        console.error('Get report people error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Get all drivers (for dropdown)
router.get('/drivers', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const date = dateOnlyParam(req.query.date) || todayInAppTz();
        const config = await getDriverPickerConfig();
        const params = [];
        const where = driverPickerWhere(config, params);
        params.push(date);
        const result = await pool.query(`
            SELECT u.id, u.name, u.employee_id, ed.vehicle_type_id, ed.driver_role,
                   ed.division, ed.department, ed.position,
                   vt.name as vehicle_type_name, COALESCE(vt.daily_rate, 0) as vehicle_daily_rate,
                   COALESCE(ed.basic_salary, 0) as basic_salary,
                   EXISTS (
                       SELECT 1
                       FROM attendance_records ar
                       WHERE ar.user_id = u.id
                         AND ar.type = 'check_in'
                         AND DATE(ar.recorded_at) = $${params.length}::date
                   ) as checked_in
            FROM users u
            JOIN employee_details ed ON u.id = ed.user_id
            LEFT JOIN vehicle_types vt ON ed.vehicle_type_id = vt.id
            WHERE ${where}
            ORDER BY CASE WHEN ed.driver_role = 'kenek' THEN 1 ELSE 0 END, u.name ASC
        `, params);
        res.json(result.rows);
    } catch (error) {
        console.error('Get drivers error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.get('/checkin-status', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const userId = req.query.user_id;
        const date = dateOnlyParam(req.query.date);
        if (!userId || !date) {
            return res.status(400).json({ error: 'Driver dan tanggal harus diisi' });
        }
        const checkedIn = await hasCheckInOnDate(userId, date);
        const canSkipCheckin = await canSkipDriverCheckin(req.user);
        res.json({
            user_id: Number(userId),
            date,
            checked_in: checkedIn,
            can_skip_checkin: canSkipCheckin,
            can_process: checkedIn || canSkipCheckin
        });
    } catch (error) {
        console.error('Get driver check-in status error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Create driver activity
router.post('/', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const { user_id, activity_date, is_subuh, departure_time, rit_count, rit_notes, is_overnight, notes, vehicle_type_id } = req.body;
        const extraRitase = extraRitaseCount(rit_count || 1);

        if (!user_id || !activity_date) {
            return res.status(400).json({ error: 'Driver dan tanggal harus diisi' });
        }

        const driverCheck = await findAllowedDriver(user_id);
        if (!driverCheck.row) {
            const emptyOrg = driverCheck.config.mode !== 'flag'
                && (driverCheck.config.values[driverCheck.config.mode] || []).length === 0;
            return res.status(400).json({
                error: emptyOrg
                    ? 'Daftar driver belum diatur. Pilih divisi, departemen, atau jabatan di Pengaturan.'
                    : 'Karyawan ini tidak termasuk daftar driver yang diizinkan'
            });
        }

        await assertCheckedIn(user_id, activity_date, pool, req.user);

        const effectiveVehicleTypeId = vehicle_type_id !== undefined && vehicle_type_id !== null && vehicle_type_id !== ''
            ? vehicle_type_id
            : (driverCheck.row.vehicle_type_id || null);

        const result = await pool.query(`
            INSERT INTO driver_activities (user_id, activity_date, is_subuh, departure_time, rit_count, rit_notes, is_overnight, notes, created_by, ritase_dekat, ritase_jauh, vehicle_type_id)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
            RETURNING *
        `, [
            user_id, activity_date,
            is_subuh || false,
            departure_time || null,
            rit_count || 1,
            rit_notes || null,
            is_overnight || false,
            notes || null,
            req.user.id,
            extraRitase,
            0,
            effectiveVehicleTypeId
        ]);

        res.status(201).json(result.rows[0]);
    } catch (error) {
        if (error.status === 400) return res.status(400).json({ error: error.message });
        console.error('Create driver activity error:', error);
        if (error.code === '23505') {
            return res.status(400).json({ error: 'Driver ini sudah punya aktivitas dengan jumlah RIT yang sama pada tanggal tersebut' });
        }
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Update driver activity
router.put('/:id', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const { id } = req.params;
        const { activity_date, is_subuh, departure_time, rit_count, rit_notes, is_overnight, notes, vehicle_type_id } = req.body;
        const extraRitase = extraRitaseCount(rit_count || 1);
        if (!activity_date) {
            return res.status(400).json({ error: 'Tanggal harus diisi' });
        }

        const existing = await pool.query('SELECT user_id FROM driver_activities WHERE id = $1', [id]);
        if (existing.rows.length === 0) {
            return res.status(404).json({ error: 'Data tidak ditemukan' });
        }
        await assertCheckedIn(existing.rows[0].user_id, activity_date, pool, req.user);

        const result = await pool.query(`
            UPDATE driver_activities SET
                activity_date = $1,
                is_subuh = $2, departure_time = $3, rit_count = $4, rit_notes = $5,
                is_overnight = $6, notes = $7, ritase_dekat = $8, ritase_jauh = $9,
                vehicle_type_id = $10, updated_at = CURRENT_TIMESTAMP
            WHERE id = $11
            RETURNING *
        `, [
            activity_date,
            is_subuh || false, departure_time || null, rit_count || 1,
            rit_notes || null, is_overnight || false, notes || null,
            extraRitase, 0, vehicle_type_id || null, id
        ]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Data tidak ditemukan' });
        }
        res.json(result.rows[0]);
    } catch (error) {
        if (error.status === 400) return res.status(400).json({ error: error.message });
        console.error('Update driver activity error:', error);
        if (error.code === '23505') {
            return res.status(400).json({ error: 'Driver ini sudah punya aktivitas dengan jumlah RIT yang sama pada tanggal tersebut' });
        }
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Delete driver activity
router.delete('/:id', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const { id } = req.params;
        const result = await pool.query('DELETE FROM driver_activities WHERE id = $1 RETURNING id', [id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Data tidak ditemukan' });
        }
        res.json({ message: 'Data berhasil dihapus' });
    } catch (error) {
        console.error('Delete driver activity error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Bulk create/update (for quick entry of multiple days)
router.post('/bulk', authenticateToken, canManageDriverActivities, async (req, res) => {
    const client = await pool.connect();
    try {
        const { activities } = req.body; // Array of { user_id, activity_date, is_subuh, rit_count, is_overnight, ... }
        if (!Array.isArray(activities) || activities.length === 0) {
            return res.status(400).json({ error: 'Data aktivitas tidak valid' });
        }

        await client.query('BEGIN');

        const results = [];
        for (const act of activities) {
            await assertCheckedIn(act.user_id, act.activity_date, client, req.user);
            const result = await client.query(`
                INSERT INTO driver_activities (user_id, activity_date, is_subuh, departure_time, rit_count, rit_notes, is_overnight, notes, created_by, ritase_dekat, ritase_jauh, vehicle_type_id)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
                ON CONFLICT (user_id, activity_date, rit_count) DO UPDATE SET
                    is_subuh = EXCLUDED.is_subuh,
                    departure_time = EXCLUDED.departure_time,
                    rit_count = EXCLUDED.rit_count,
                    rit_notes = EXCLUDED.rit_notes,
                    is_overnight = EXCLUDED.is_overnight,
                    notes = EXCLUDED.notes,
                    ritase_dekat = EXCLUDED.ritase_dekat,
                    ritase_jauh = EXCLUDED.ritase_jauh,
                    vehicle_type_id = EXCLUDED.vehicle_type_id,
                    updated_at = CURRENT_TIMESTAMP
                RETURNING *
            `, [
                act.user_id, act.activity_date,
                act.is_subuh || false, act.departure_time || null,
                act.rit_count || 1, act.rit_notes || null,
                act.is_overnight || false, act.notes || null,
                req.user.id,
                extraRitaseCount(act.rit_count || 1), 0,
                act.vehicle_type_id || null
            ]);
            results.push(result.rows[0]);
        }

        await client.query('COMMIT');
        res.status(201).json({ message: `${results.length} data berhasil disimpan`, data: results });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Bulk create driver activities error:', error);
        if (error.status === 400) return res.status(400).json({ error: error.message });
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    } finally {
        client.release();
    }
});

// ============================================
// EXPORT ENDPOINTS
// ============================================

// Helper function to format currency
function formatCurrency(val) {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(val || 0);
}

function formatReportDate(value) {
    const ymd = activityDateYmd(value);
    if (!ymd) return '-';
    return new Date(`${ymd}T12:00:00`).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function reportDivisionLabel(row) {
    const value = String(row?.division || '').trim();
    return value || '-';
}

function reportNote(row) {
    return [row.rit_notes, row.notes].map((value) => String(value || '').trim()).filter(Boolean).join(' | ') || '-';
}

function reportSortValue(row, key) {
    if (key === 'activity_date') return activityDateYmd(row.activity_date);
    if (key === 'user_name') return String(row.user_name || '').toLowerCase();
    if (key === 'division') return String(row.division || '').toLowerCase();
    if (key === 'vehicle') return String(row.vehicle_type_name || row.driver_default_vehicle_name || '').toLowerCase();
    if (key === 'daily_amount') return money(row.daily_amount);
    if (key === 'subuh_amount') return money(row.subuh_amount);
    if (key === 'rit_count') return parseInt(row.rit_count, 10) || 0;
    if (key === 'ritase_amount') return money(row.ritase_amount);
    if (key === 'overnight_amount') return money(row.overnight_amount);
    if (key === 'overtime_amount') return money(row.overtime_amount);
    if (key === 'overtime_meal_amount') return money(row.overtime_meal_amount);
    if (key === 'amount') return money(row.amount);
    if (key === 'notes') return reportNote(row).toLowerCase();
    return activityDateYmd(row.activity_date);
}

function sortReportRows(rows, query = {}) {
    const allowed = new Set([
        'activity_date', 'user_name', 'division', 'vehicle', 'daily_amount', 'subuh_amount',
        'rit_count', 'ritase_amount', 'overnight_amount', 'overtime_amount', 'overtime_meal_amount', 'amount', 'notes'
    ]);
    const key = allowed.has(String(query.sort_by || '')) ? String(query.sort_by) : 'activity_date';
    const dir = String(query.sort_dir || 'asc').toLowerCase() === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
        const aVal = reportSortValue(a, key);
        const bVal = reportSortValue(b, key);
        if (aVal < bVal) return -1 * dir;
        if (aVal > bVal) return 1 * dir;
        const dateCmp = String(activityDateYmd(a.activity_date)).localeCompare(String(activityDateYmd(b.activity_date)));
        if (dateCmp !== 0) return dateCmp;
        return String(a.user_name || '').localeCompare(String(b.user_name || ''), 'id');
    });
}

function reportFilterLabel(query) {
    const filter = parseDivisions(query);
    if (filter.all) return `${query.start_date || '-'} s/d ${query.end_date || '-'} · All Karyawan`;
    const labels = String(query.divisions || '')
        .split('|')
        .map((item) => item.trim())
        .filter(Boolean);
    if (!labels.length && filter.names.size) {
        labels.push(...[...filter.names].map((name) => name.toUpperCase()));
    }
    return `${query.start_date || '-'} s/d ${query.end_date || '-'} · ${labels.join(', ') || 'Tidak ada divisi'}`;
}

router.get('/export/report/pdf', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const rows = sortReportRows(await enrichReportRows(await fetchReportRows(req.query)), req.query);
        const totals = reportTotals(rows);
        const driverFeaturesOn = await isDriverVehicleEnabled();
        const doc = new PDFDocument({ margin: 30, size: 'A4', layout: 'landscape' });
        const filename = `laporan-aktivitas-naker-${req.query.start_date || 'awal'}-${req.query.end_date || 'akhir'}.pdf`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
        doc.pipe(res);

        doc.fontSize(16).text('LAPORAN AKTIVITAS NAKER', { align: 'center' });
        doc.fontSize(10).text(reportFilterLabel(req.query), { align: 'center' });
        doc.moveDown(0.8);

        const cols = driverFeaturesOn ? [
            { label: 'Tanggal', x: 30, w: 58 },
            { label: 'Nama', x: 88, w: 86 },
            { label: 'Peran', x: 174, w: 36 },
            { label: 'Kendaraan', x: 210, w: 50 },
            { label: 'Upah', x: 260, w: 62 },
            { label: 'Subuh', x: 322, w: 56 },
            { label: 'RIT', x: 378, w: 24 },
            { label: 'Ritase', x: 402, w: 56 },
            { label: 'Inap', x: 458, w: 56 },
            { label: 'Lembur', x: 514, w: 58 },
            { label: 'Makan Lembur', x: 572, w: 62 },
            { label: 'Nominal', x: 634, w: 64 },
            { label: 'Keterangan', x: 698, w: 102 }
        ] : [
            { label: 'Tanggal', x: 30, w: 70 },
            { label: 'Nama', x: 100, w: 120 },
            { label: 'Peran', x: 220, w: 70 },
            { label: 'Kendaraan', x: 290, w: 70 },
            { label: 'Upah', x: 360, w: 80 },
            { label: 'Lembur', x: 440, w: 80 },
            { label: 'Makan Lembur', x: 520, w: 80 },
            { label: 'Nominal', x: 600, w: 80 },
            { label: 'Keterangan', x: 680, w: 120 }
        ];

        let y = doc.y;
        doc.font('Helvetica-Bold').fontSize(7);
        cols.forEach((col) => doc.text(col.label, col.x, y, { width: col.w }));
        y += 14;
        doc.moveTo(30, y).lineTo(800, y).stroke();
        y += 6;

        doc.font('Helvetica').fontSize(7);
        rows.forEach((row) => {
            if (y > 520) {
                doc.addPage({ layout: 'landscape', margin: 30 });
                y = 40;
            }
            doc.text(formatReportDate(row.activity_date), cols[0].x, y, { width: cols[0].w });
            doc.text(row.user_name || '-', cols[1].x, y, { width: cols[1].w });
            doc.text(reportDivisionLabel(row), cols[2].x, y, { width: cols[2].w });
            doc.text(row.vehicle_type_name || row.driver_default_vehicle_name || '-', cols[3].x, y, { width: cols[3].w });
            doc.text(formatCurrency(row.daily_amount), cols[4].x, y, { width: cols[4].w });
            if (driverFeaturesOn) {
                doc.text(formatCurrency(row.subuh_amount), cols[5].x, y, { width: cols[5].w });
                doc.text(String(row.rit_count || 0), cols[6].x, y, { width: cols[6].w });
                doc.text(formatCurrency(row.ritase_amount), cols[7].x, y, { width: cols[7].w });
                doc.text(formatCurrency(row.overnight_amount), cols[8].x, y, { width: cols[8].w });
                doc.text(formatCurrency(row.overtime_amount), cols[9].x, y, { width: cols[9].w });
                doc.text(formatCurrency(row.overtime_meal_amount), cols[10].x, y, { width: cols[10].w });
                doc.text(formatCurrency(visibleReportAmount(row, true)), cols[11].x, y, { width: cols[11].w });
                doc.text(reportNote(row), cols[12].x, y, { width: cols[12].w });
            } else {
                doc.text(formatCurrency(row.overtime_amount), cols[5].x, y, { width: cols[5].w });
                doc.text(formatCurrency(row.overtime_meal_amount), cols[6].x, y, { width: cols[6].w });
                doc.text(formatCurrency(visibleReportAmount(row, false)), cols[7].x, y, { width: cols[7].w });
                doc.text(reportNote(row), cols[8].x, y, { width: cols[8].w });
            }
            y += 16;
        });

        y += 6;
        doc.moveTo(30, y).lineTo(800, y).stroke();
        y += 8;
        doc.font('Helvetica-Bold').fontSize(8);
        const visibleTotal = rows.reduce((sum, row) => sum + visibleReportAmount(row, driverFeaturesOn), 0);
        doc.text(driverFeaturesOn ? `TOTAL  ${totals.records} catatan  ·  RIT ${totals.rit}` : `TOTAL  ${totals.records} catatan`, 30, y);
        doc.text(formatCurrency(totals.daily_amount), cols[4].x, y, { width: cols[4].w });
        if (driverFeaturesOn) {
            doc.text(formatCurrency(totals.subuh_amount), cols[5].x, y, { width: cols[5].w });
            doc.text(formatCurrency(totals.ritase_amount), cols[7].x, y, { width: cols[7].w });
            doc.text(formatCurrency(totals.overnight_amount), cols[8].x, y, { width: cols[8].w });
            doc.text(formatCurrency(totals.overtime_amount), cols[9].x, y, { width: cols[9].w });
            doc.text(formatCurrency(totals.overtime_meal_amount), cols[10].x, y, { width: cols[10].w });
            doc.text(formatCurrency(visibleTotal), cols[11].x, y, { width: cols[11].w });
        } else {
            doc.text(formatCurrency(totals.overtime_amount), cols[5].x, y, { width: cols[5].w });
            doc.text(formatCurrency(totals.overtime_meal_amount), cols[6].x, y, { width: cols[6].w });
            doc.text(formatCurrency(visibleTotal), cols[7].x, y, { width: cols[7].w });
        }
        doc.end();
    } catch (error) {
        if (error.status === 400) return res.status(400).json({ error: error.message });
        console.error('Export driver activity report PDF error:', error);
        res.status(500).json({ error: 'Gagal membuat PDF' });
    }
});

router.get('/export/report/excel', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const rows = sortReportRows(await enrichReportRows(await fetchReportRows(req.query)), req.query);
        const totals = reportTotals(rows);
        const driverFeaturesOn = await isDriverVehicleEnabled();
        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet('Aktivitas Naker');
        const lastCol = driverFeaturesOn ? 'O' : 'K';

        worksheet.mergeCells(`A1:${lastCol}1`);
        worksheet.getCell('A1').value = 'LAPORAN AKTIVITAS NAKER';
        worksheet.getCell('A1').font = { bold: true, size: 14 };
        worksheet.getCell('A1').alignment = { horizontal: 'center' };
        worksheet.mergeCells(`A2:${lastCol}2`);
        worksheet.getCell('A2').value = reportFilterLabel(req.query);
        worksheet.getCell('A2').alignment = { horizontal: 'center' };

        worksheet.getRow(4).values = driverFeaturesOn ? [
            'No', 'Tanggal', 'ID', 'Nama', 'Peran', 'Kendaraan',
            'Upah', 'Jalan Subuh', 'RIT', 'Ritase', 'Menginap', 'Lembur', 'Uang Makan Lembur', 'Nominal', 'Keterangan'
        ] : [
            'No', 'Tanggal', 'ID', 'Nama', 'Peran', 'Kendaraan',
            'Upah', 'Lembur', 'Uang Makan Lembur', 'Nominal', 'Keterangan'
        ];
        worksheet.getRow(4).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        worksheet.getRow(4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };

        rows.forEach((row, index) => {
            worksheet.addRow(driverFeaturesOn ? [
                index + 1,
                activityDateYmd(row.activity_date),
                row.employee_id || '-',
                row.user_name || '-',
                reportDivisionLabel(row),
                row.vehicle_type_name || row.driver_default_vehicle_name || '-',
                money(row.daily_amount),
                money(row.subuh_amount),
                parseInt(row.rit_count, 10) || 0,
                money(row.ritase_amount),
                money(row.overnight_amount),
                money(row.overtime_amount),
                money(row.overtime_meal_amount),
                visibleReportAmount(row, true),
                reportNote(row)
            ] : [
                index + 1,
                activityDateYmd(row.activity_date),
                row.employee_id || '-',
                row.user_name || '-',
                reportDivisionLabel(row),
                row.vehicle_type_name || row.driver_default_vehicle_name || '-',
                money(row.daily_amount),
                money(row.overtime_amount),
                money(row.overtime_meal_amount),
                visibleReportAmount(row, false),
                reportNote(row)
            ]);
        });

        const visibleTotal = rows.reduce((sum, row) => sum + visibleReportAmount(row, driverFeaturesOn), 0);
        const totalRow = worksheet.addRow(driverFeaturesOn ? [
            '', '', '', 'TOTAL', '', '',
            totals.daily_amount, totals.subuh_amount, totals.rit, totals.ritase_amount, totals.overnight_amount, totals.overtime_amount, totals.overtime_meal_amount, visibleTotal, ''
        ] : [
            '', '', '', 'TOTAL', '', '',
            totals.daily_amount, totals.overtime_amount, totals.overtime_meal_amount, visibleTotal, ''
        ]);
        totalRow.font = { bold: true };

        worksheet.columns = driverFeaturesOn ? [
            { width: 5 }, { width: 14 }, { width: 14 }, { width: 24 }, { width: 10 }, { width: 14 },
            { width: 14 }, { width: 12 }, { width: 8 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 18 }, { width: 16 }, { width: 28 }
        ] : [
            { width: 5 }, { width: 14 }, { width: 14 }, { width: 24 }, { width: 10 }, { width: 14 },
            { width: 14 }, { width: 14 }, { width: 18 }, { width: 16 }, { width: 28 }
        ];
        const moneyColumns = driverFeaturesOn ? [7, 8, 10, 11, 12, 13, 14] : [7, 8, 9, 10];
        moneyColumns.forEach((index) => {
            worksheet.getColumn(index).numFmt = '#,##0';
        });

        const filename = `laporan-aktivitas-naker-${req.query.start_date || 'awal'}-${req.query.end_date || 'akhir'}.xlsx`;
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        if (error.status === 400) return res.status(400).json({ error: error.message });
        console.error('Export driver activity report Excel error:', error);
        res.status(500).json({ error: 'Gagal membuat Excel' });
    }
});

// Export Summary as PDF
router.get('/export/summary/pdf', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const { month, year } = req.query;
        if (!month || !year) {
            return res.status(400).json({ error: 'Month and year are required' });
        }

        const targetMonth = parseInt(month);
        const targetYear = parseInt(year);
        const monthNames = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

        const result = await pool.query(`
            SELECT da.user_id, u.name as user_name, u.employee_id,
                   COUNT(DISTINCT da.activity_date) as total_days,
                   COUNT(DISTINCT da.activity_date) FILTER (WHERE da.is_subuh) as total_subuh,
                   SUM(da.rit_count) as total_rit,
                   COUNT(DISTINCT da.activity_date) FILTER (WHERE da.is_overnight) as total_overnight,
                   SUM(GREATEST(COALESCE(da.rit_count, 1) - 1, 0)) as total_ritase,
                   COALESCE(ed.driver_subuh_allowance, 0) as tarif_subuh,
                   COALESCE(ed.driver_rit_allowance, 0) as tarif_rit,
                   COALESCE(ed.driver_inap_allowance, 0) as tarif_inap,
                   COALESCE(NULLIF(ed.driver_ritase_allowance, 0), NULLIF(ed.driver_ritase_dekat_allowance, 0), ed.driver_ritase_jauh_allowance, 0) as tarif_ritase
            FROM driver_activities da
            JOIN users u ON da.user_id = u.id
            LEFT JOIN employee_details ed ON da.user_id = ed.user_id
            WHERE EXTRACT(MONTH FROM da.activity_date) = $1
              AND EXTRACT(YEAR FROM da.activity_date) = $2
            GROUP BY da.user_id, u.name, u.employee_id, 
                     ed.driver_subuh_allowance, ed.driver_rit_allowance, ed.driver_inap_allowance, ed.driver_ritase_allowance, ed.driver_ritase_dekat_allowance, ed.driver_ritase_jauh_allowance
            ORDER BY u.name ASC
        `, [targetMonth, targetYear]);

        const summary = result.rows.map(row => {
            const subuhAmt = parseInt(row.total_subuh) * parseFloat(row.tarif_subuh);
            const ritAmt = parseInt(row.total_rit) * parseFloat(row.tarif_rit);
            const overnightAmt = parseInt(row.total_overnight) * parseFloat(row.tarif_inap);
            const ritaseAmt = parseInt(row.total_ritase) * parseFloat(row.tarif_ritase);
            return {
                ...row,
                total_subuh_amount: subuhAmt,
                total_rit_amount: ritAmt,
                total_overnight_amount: overnightAmt,
                total_ritase_amount: ritaseAmt,
                grand_total: subuhAmt + ritAmt + overnightAmt + ritaseAmt
            };
        });

        const doc = new PDFDocument({ margin: 40, size: 'A4', layout: 'landscape' });

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=rekap-driver-${targetYear}-${targetMonth}.pdf`);

        doc.pipe(res);

        // Title
        doc.fontSize(18).text('REKAP AKTIVITAS DRIVER', { align: 'center' });
        doc.fontSize(12).text(`Periode: ${monthNames[targetMonth]} ${targetYear}`, { align: 'center' });
        doc.moveDown(2);

        // Table Header
        const tableTop = doc.y;
        const colDriver = 40, colHari = 145, colSubuh = 205, colRit = 305, colRitase = 400, colInap = 500, colTotal = 600;

        doc.font('Helvetica-Bold').fontSize(10);
        doc.text('Driver', colDriver, tableTop);
        doc.text('Hari Kerja', colHari, tableTop);
        doc.text('Subuh (Hari & Pph)', colSubuh, tableTop);
        doc.text('RIT (Trip & Pph)', colRit, tableTop);
        doc.text('Ritase (Trip & Pph)', colRitase, tableTop);
        doc.text('Menginap (Hari & Pph)', colInap, tableTop);
        doc.text('Grand Total', colTotal, tableTop, { width: 100, align: 'right' });

        doc.moveTo(40, tableTop + 15).lineTo(760, tableTop + 15).stroke();

        // Table Rows
        doc.font('Helvetica').fontSize(9);
        let yPosition = tableTop + 25;
        let totalAllSubuh = 0, totalAllRit = 0, totalAllRitase = 0, totalAllInap = 0, grandTotalAll = 0;

        summary.forEach((row) => {
            if (yPosition > 500) {
                doc.addPage({ layout: 'landscape' });
                yPosition = 50;
            }

            totalAllSubuh += parseInt(row.total_subuh);
            totalAllRit += parseInt(row.total_rit);
            totalAllRitase += parseInt(row.total_ritase);
            totalAllInap += parseInt(row.total_overnight);
            grandTotalAll += row.grand_total;

            doc.text(row.user_name || '-', colDriver, yPosition);
            doc.text(String(row.total_days), colHari, yPosition);
            doc.text(`${row.total_subuh} (${formatCurrency(row.total_subuh_amount)})`, colSubuh, yPosition);
            doc.text(`${row.total_rit} (${formatCurrency(row.total_rit_amount)})`, colRit, yPosition);
            doc.text(`${row.total_ritase} (${formatCurrency(row.total_ritase_amount)})`, colRitase, yPosition);
            doc.text(`${row.total_overnight} (${formatCurrency(row.total_overnight_amount)})`, colInap, yPosition);
            doc.text(formatCurrency(row.grand_total), colTotal, yPosition, { width: 100, align: 'right' });

            yPosition += 20;
        });

        doc.moveTo(40, yPosition).lineTo(760, yPosition).stroke();
        yPosition += 10;
        
        doc.font('Helvetica-Bold').fontSize(10);
        doc.text('TOTAL', colDriver, yPosition);
        doc.text(`${totalAllSubuh} Hari`, colSubuh, yPosition);
        doc.text(`${totalAllRit} Trip`, colRit, yPosition);
        doc.text(`${totalAllRitase} Trip`, colRitase, yPosition);
        doc.text(`${totalAllInap} Hari`, colInap, yPosition);
        doc.text(formatCurrency(grandTotalAll), colTotal, yPosition, { width: 100, align: 'right' });

        // Footer
        doc.fontSize(8).font('Helvetica').text(`Dicetak pada: ${new Date().toLocaleString('id-ID')}`, 40, 550);

        doc.end();
    } catch (error) {
        console.error('Export Summary PDF error:', error);
        res.status(500).json({ error: 'Gagal membuat PDF' });
    }
});

// Export Summary as Excel
router.get('/export/summary/excel', authenticateToken, canManageDriverActivities, async (req, res) => {
    try {
        const { month, year } = req.query;
        if (!month || !year) {
            return res.status(400).json({ error: 'Month and year are required' });
        }

        const targetMonth = parseInt(month);
        const targetYear = parseInt(year);
        const monthNames = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

        const result = await pool.query(`
            SELECT da.user_id, u.name as user_name, u.employee_id,
                   COUNT(DISTINCT da.activity_date) as total_days,
                   COUNT(DISTINCT da.activity_date) FILTER (WHERE da.is_subuh) as total_subuh,
                   SUM(da.rit_count) as total_rit,
                   COUNT(DISTINCT da.activity_date) FILTER (WHERE da.is_overnight) as total_overnight,
                   SUM(GREATEST(COALESCE(da.rit_count, 1) - 1, 0)) as total_ritase,
                   COALESCE(ed.driver_subuh_allowance, 0) as tarif_subuh,
                   COALESCE(ed.driver_rit_allowance, 0) as tarif_rit,
                   COALESCE(ed.driver_inap_allowance, 0) as tarif_inap,
                   COALESCE(NULLIF(ed.driver_ritase_allowance, 0), NULLIF(ed.driver_ritase_dekat_allowance, 0), ed.driver_ritase_jauh_allowance, 0) as tarif_ritase
            FROM driver_activities da
            JOIN users u ON da.user_id = u.id
            LEFT JOIN employee_details ed ON da.user_id = ed.user_id
            WHERE EXTRACT(MONTH FROM da.activity_date) = $1
              AND EXTRACT(YEAR FROM da.activity_date) = $2
            GROUP BY da.user_id, u.name, u.employee_id, 
                     ed.driver_subuh_allowance, ed.driver_rit_allowance, ed.driver_inap_allowance, ed.driver_ritase_allowance, ed.driver_ritase_dekat_allowance, ed.driver_ritase_jauh_allowance
            ORDER BY u.name ASC
        `, [targetMonth, targetYear]);

        const summary = result.rows.map(row => {
            const subuhAmt = parseInt(row.total_subuh) * parseFloat(row.tarif_subuh);
            const ritAmt = parseInt(row.total_rit) * parseFloat(row.tarif_rit);
            const overnightAmt = parseInt(row.total_overnight) * parseFloat(row.tarif_inap);
            const ritaseAmt = parseInt(row.total_ritase) * parseFloat(row.tarif_ritase);
            return {
                ...row,
                total_subuh_amount: subuhAmt,
                total_rit_amount: ritAmt,
                total_overnight_amount: overnightAmt,
                total_ritase_amount: ritaseAmt,
                grand_total: subuhAmt + ritAmt + overnightAmt + ritaseAmt
            };
        });

        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet('Rekap Driver');

        // Title
        worksheet.mergeCells('A1:M1');
        worksheet.getCell('A1').value = 'REKAP AKTIVITAS DRIVER';
        worksheet.getCell('A1').font = { bold: true, size: 14 };
        worksheet.getCell('A1').alignment = { horizontal: 'center' };

        worksheet.mergeCells('A2:M2');
        worksheet.getCell('A2').value = `Periode: ${monthNames[targetMonth]} ${targetYear}`;
        worksheet.getCell('A2').alignment = { horizontal: 'center' };

        // Header
        worksheet.getRow(4).values = [
            'No', 'ID Karyawan', 'Nama', 'Hari Kerja', 
            'Total Subuh', 'Uang Subuh', 
            'Total RIT', 'Uang RIT',
            'Total Ritase', 'Uang Ritase',
            'Total Menginap', 'Uang Menginap', 
            'Total'
        ];
        worksheet.getRow(4).font = { bold: true };
        worksheet.getRow(4).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1E3A8A' }
        };
        worksheet.getRow(4).font = { bold: true, color: { argb: 'FFFFFFFF' } };

        // Data rows
        summary.forEach((row, index) => {
            worksheet.addRow([
                index + 1,
                row.employee_id || '-',
                row.user_name || '-',
                parseInt(row.total_days),
                parseInt(row.total_subuh),
                row.total_subuh_amount,
                parseInt(row.total_rit),
                row.total_rit_amount,
                parseInt(row.total_ritase),
                row.total_ritase_amount,
                parseInt(row.total_overnight),
                row.total_overnight_amount,
                row.grand_total
            ]);
        });

        // Column formatting
        worksheet.columns = [
            { width: 5 }, { width: 15 }, { width: 25 }, { width: 12 },
            { width: 12 }, { width: 15 }, { width: 12 }, { width: 15 },
            { width: 12 }, { width: 15 }, { width: 15 }, { width: 18 },
            { width: 20 }
        ];

        // Ensure amount columns are formatted as numbers
        [6, 8, 10, 12, 13].forEach(colIndex => {
            worksheet.getColumn(colIndex).numFmt = '#,##0';
        });

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename=rekap-driver-${targetYear}-${targetMonth}.xlsx`);

        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error('Export Summary Excel error:', error);
        res.status(500).json({ error: 'Gagal membuat Excel' });
    }
});

module.exports = router;
