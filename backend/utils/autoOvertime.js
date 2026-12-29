const Holidays = require('date-holidays');
const { pool } = require('../db');
const {
    normalizeDateOnly,
    combineDateAndTime,
    timeToMinutes,
    hoursFromMinutes,
    roundHours,
    calcOvertimeAmount,
    getOvertimeCalcSettings
} = require('./overtimeCalc');
const { getHolidayOvertimePaySettings, holidayPayForType } = require('./holiday');

const hd = new Holidays('ID');

const DEFAULT_RULE = {
    overtime_type: 'immediate',
    grace_period_minutes: 0,
    min_overtime_minutes: 30,
    max_overtime_hours: 4,
    rate_multiplier: 1.5
};

function normalizeRequestMode(value) {
    return value === 'optional' ? 'optional' : 'required';
}

async function getOvertimeRequestModes(db = pool) {
    try {
        const result = await db.query(
            `SELECT key, value FROM settings WHERE key IN ('overtime_after_shift_mode', 'holiday_overtime_request_mode')`
        );
        const map = {};
        result.rows.forEach((row) => { map[row.key] = row.value; });
        return {
            afterShiftMode: normalizeRequestMode(map.overtime_after_shift_mode),
            holidayMode: normalizeRequestMode(map.holiday_overtime_request_mode)
        };
    } catch (_) {
        return { afterShiftMode: 'required', holidayMode: 'required' };
    }
}

function normalizeRule(rule) {
    const source = rule || {};
    const minMinutes = parseInt(source.min_overtime_minutes, 10);
    const maxHours = parseFloat(source.max_overtime_hours);
    const multiplier = parseFloat(source.rate_multiplier);
    return {
        overtime_type: source.overtime_type === 'after_grace' ? 'after_grace' : 'immediate',
        grace_period_minutes: Math.max(0, parseInt(source.grace_period_minutes, 10) || 0),
        min_overtime_minutes: Number.isFinite(minMinutes) ? Math.max(0, minMinutes) : DEFAULT_RULE.min_overtime_minutes,
        max_overtime_hours: Number.isFinite(maxHours) ? Math.max(0, maxHours) : DEFAULT_RULE.max_overtime_hours,
        rate_multiplier: Number.isFinite(multiplier) && multiplier > 0 ? multiplier : DEFAULT_RULE.rate_multiplier
    };
}

function graceMinutes(rule) {
    const normalized = normalizeRule(rule);
    return normalized.overtime_type === 'after_grace' ? normalized.grace_period_minutes : 0;
}

function clockFromDate(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function isOvernightShift(shift) {
    if (!shift) return false;
    if (shift.is_overnight === true || shift.is_overnight === 't') return true;
    const start = timeToMinutes(shift.start_time);
    const end = timeToMinutes(shift.end_time);
    return start != null && end != null && end <= start;
}

function shiftEndAt(dateValue, shift) {
    if (!shift) return null;
    return combineDateAndTime(dateValue, shift.end_time, isOvernightShift(shift) ? 1 : 0);
}

function applyMinMax(minutes, rule) {
    const normalized = normalizeRule(rule);
    let next = Math.max(0, Math.round(minutes) || 0);
    const maxMinutes = normalized.max_overtime_hours > 0
        ? Math.round(normalized.max_overtime_hours * 60)
        : 0;
    if (maxMinutes > 0) next = Math.min(next, maxMinutes);
    if (next < normalized.min_overtime_minutes) return 0;
    return next;
}

function computeAfterShiftAuto({ date, shift, rule, checkOut, unit }) {
    if (!shift || !checkOut) return null;
    const shiftEnd = shiftEndAt(date, shift);
    const checkoutAt = new Date(checkOut);
    if (!shiftEnd || Number.isNaN(checkoutAt.getTime())) return null;

    const startAt = new Date(shiftEnd.getTime() + graceMinutes(rule) * 60000);
    if (checkoutAt <= startAt) return null;

    const rawMinutes = Math.round((checkoutAt.getTime() - startAt.getTime()) / 60000);
    const minutes = applyMinMax(rawMinutes, rule);
    if (minutes <= 0) return null;

    const endAt = new Date(startAt.getTime() + minutes * 60000);
    return {
        kind: 'after_shift',
        category: 'Lembur Akhir',
        reason: 'Lembur otomatis setelah jam kerja',
        start: clockFromDate(startAt),
        end: clockFromDate(endAt),
        startAt,
        endAt,
        minutes,
        hours: hoursFromMinutes(minutes, unit),
        rule: normalizeRule(rule),
        shift
    };
}

function computeHolidayAuto({ rule, checkIn, checkOut, unit }) {
    if (!checkIn || !checkOut) return null;
    const startAt = new Date(checkIn);
    const checkoutAt = new Date(checkOut);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(checkoutAt.getTime()) || checkoutAt <= startAt) {
        return null;
    }

    const rawMinutes = Math.round((checkoutAt.getTime() - startAt.getTime()) / 60000);
    const minutes = applyMinMax(rawMinutes, rule);
    if (minutes <= 0) return null;

    const endAt = new Date(startAt.getTime() + minutes * 60000);
    return {
        kind: 'holiday',
        category: 'Lembur Libur',
        reason: 'Lembur otomatis hari libur',
        start: clockFromDate(startAt),
        end: clockFromDate(endAt),
        startAt,
        endAt,
        minutes,
        hours: hoursFromMinutes(minutes, unit),
        rule: normalizeRule(rule)
    };
}

function classifyHolidayDate(dateValue, isOffDay) {
    const dateStr = normalizeDateOnly(dateValue);
    if (!dateStr) return { isHoliday: false, holidayType: null, holidayName: '' };

    let holidayType = null;
    let holidayName = '';
    if (isOffDay) {
        holidayType = 'offday';
        holidayName = 'Hari Libur Karyawan';
    }

    const todayDate = new Date(`${dateStr}T12:00:00`);
    if (todayDate.getDay() === 0) {
        holidayType = 'sunday';
        holidayName = 'Hari Minggu';
    }

    const natMatch = hd.isHoliday(dateStr);
    if (natMatch && Array.isArray(natMatch)) {
        const pub = natMatch.find((item) => item.type === 'public');
        if (pub) {
            holidayType = 'national';
            holidayName = pub.name;
        }
    }

    return { isHoliday: !!holidayType, holidayType, holidayName };
}

function requestCategory(start, end, shiftStart, shiftEnd) {
    if (!start || !end) return '';
    if (!shiftStart || !shiftEnd) return 'Lembur';
    const os = timeToMinutes(start);
    const oe = timeToMinutes(end);
    const ss = timeToMinutes(shiftStart);
    const se = timeToMinutes(shiftEnd);
    if (os == null || oe == null || ss == null || se == null) return 'Lembur';

    if (ss < se) {
        if (oe <= ss || (os < ss && oe <= ss + 60)) return 'Lembur Awal';
        if (os >= se || (os >= se - 60 && oe > se)) return 'Lembur Akhir';
        if (os < ss) return 'Lembur Awal';
        if (os >= se) return 'Lembur Akhir';
        return 'Lembur';
    }

    const midpoint = (se + ss) / 2;
    if (os >= midpoint && os < ss) return 'Lembur Awal';
    if (os >= se && os < midpoint) return 'Lembur Akhir';
    return 'Lembur';
}

function rowDate(row) {
    return normalizeDateOnly(row.report_date || row.attendance_date || row.date);
}

function uniqueIds(rows) {
    return [...new Set(rows.map((row) => row.user_id).filter(Boolean))];
}

function dateBounds(rows) {
    const dates = rows.map(rowDate).filter(Boolean).sort();
    return { start: dates[0] || '', end: dates[dates.length - 1] || '' };
}

async function loadShiftContext(db, userIds, start, end) {
    const assignments = new Map();
    const fallbackByUser = new Map();
    const rulesBySchedule = new Map();
    let defaultShift = null;

    if (userIds.length && start && end) {
        const assigned = await db.query(`
            SELECT esa.user_id,
                   to_char(esa.assignment_date, 'YYYY-MM-DD') AS assignment_date,
                   ws.id AS shift_id,
                   ws.name AS shift_name,
                   ws.start_time,
                   ws.end_time,
                   ws.is_overnight,
                   ws.schedule_type_id
            FROM employee_shift_assignments esa
            JOIN work_shifts ws ON ws.id = esa.shift_id
            WHERE esa.user_id = ANY($1::int[])
              AND esa.assignment_date BETWEEN $2::date AND $3::date
        `, [userIds, start, end]);
        assigned.rows.forEach((row) => {
            assignments.set(`${row.user_id}|${row.assignment_date}`, row);
        });

        try {
            const fallback = await db.query(`
                SELECT DISTINCT ON (ed.user_id)
                       ed.user_id,
                       ws.id AS shift_id,
                       ws.name AS shift_name,
                       ws.start_time,
                       ws.end_time,
                       ws.is_overnight,
                       ws.schedule_type_id
                FROM employee_details ed
                LEFT JOIN departments d ON d.name = ed.department
                LEFT JOIN positions pos ON pos.name = ed.position
                JOIN work_schedule_types wst ON wst.is_active = TRUE
                  AND (
                    wst.department_id = d.id
                    OR wst.position_id = pos.id
                    OR EXISTS (
                        SELECT 1 FROM work_schedule_departments wsd
                        WHERE wsd.schedule_type_id = wst.id AND wsd.department_id = d.id
                    )
                    OR EXISTS (
                        SELECT 1 FROM work_schedule_positions wsp
                        WHERE wsp.schedule_type_id = wst.id AND wsp.position_id = pos.id
                    )
                  )
                JOIN work_shifts ws ON ws.schedule_type_id = wst.id
                WHERE ed.user_id = ANY($1::int[])
                ORDER BY ed.user_id, ed.id DESC, ws.shift_order ASC
            `, [userIds]);
            fallback.rows.forEach((row) => fallbackByUser.set(row.user_id, row));
        } catch (error) {
            console.error('Fallback shift lookup for auto overtime failed:', error.message);
        }
    }

    const defaultResult = await db.query(`
        SELECT ws.id AS shift_id,
               ws.name AS shift_name,
               ws.start_time,
               ws.end_time,
               ws.is_overnight,
               ws.schedule_type_id
        FROM work_schedule_types wst
        JOIN work_shifts ws ON ws.schedule_type_id = wst.id
        WHERE wst.is_active = TRUE AND wst.is_default = TRUE
        ORDER BY ws.shift_order ASC
        LIMIT 1
    `);
    defaultShift = defaultResult.rows[0] || null;

    const scheduleIds = [...new Set([
        ...[...assignments.values()].map((row) => row.schedule_type_id),
        ...[...fallbackByUser.values()].map((row) => row.schedule_type_id),
        defaultShift?.schedule_type_id
    ].filter(Boolean))];

    if (scheduleIds.length) {
        const rules = await db.query(
            `SELECT * FROM overtime_rules WHERE schedule_type_id = ANY($1::int[])`,
            [scheduleIds]
        );
        rules.rows.forEach((row) => rulesBySchedule.set(row.schedule_type_id, row));
    }

    return { assignments, fallbackByUser, defaultShift, rulesBySchedule };
}

function resolveShift(context, userId, dateStr) {
    return context.assignments.get(`${userId}|${dateStr}`)
        || context.fallbackByUser.get(userId)
        || context.defaultShift
        || null;
}

function resolveRule(context, shift) {
    if (!shift?.schedule_type_id) return normalizeRule(DEFAULT_RULE);
    return normalizeRule(context.rulesBySchedule.get(shift.schedule_type_id) || DEFAULT_RULE);
}

async function loadApprovedRequests(db, userIds, start, end) {
    const map = new Map();
    if (!userIds.length || !start || !end) return map;
    const result = await db.query(`
        SELECT ore.user_id,
               to_char(otr.date, 'YYYY-MM-DD') AS date,
               otr.overtime_start,
               otr.overtime_end,
               COALESCE(ws.start_time, esa_shift.start_time) AS shift_start,
               COALESCE(ws.end_time, esa_shift.end_time) AS shift_end
        FROM overtime_request_employees ore
        JOIN overtime_requests otr ON otr.id = ore.overtime_request_id
        LEFT JOIN work_shifts ws ON ws.id = otr.shift_id
        LEFT JOIN LATERAL (
            SELECT ws_esa.start_time, ws_esa.end_time
            FROM employee_shift_assignments esa
            JOIN work_shifts ws_esa ON ws_esa.id = esa.shift_id
            WHERE esa.user_id = ore.user_id AND esa.assignment_date = otr.date
            LIMIT 1
        ) esa_shift ON true
        WHERE ore.user_id = ANY($1::int[])
          AND otr.date BETWEEN $2::date AND $3::date
          AND otr.status IN ('approved', 'completed')
    `, [userIds, start, end]);

    result.rows.forEach((row) => {
        const key = `${row.user_id}|${row.date}`;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(row);
    });
    return map;
}

async function loadApprovedRecords(db, userIds, start, end) {
    const set = new Set();
    if (!userIds.length || !start || !end) return set;
    const result = await db.query(`
        SELECT user_id, to_char(date, 'YYYY-MM-DD') AS date
        FROM overtime_records
        WHERE user_id = ANY($1::int[])
          AND date BETWEEN $2::date AND $3::date
          AND status = 'approved'
          AND COALESCE(description, '') NOT LIKE 'Lembur otomatis%'
    `, [userIds, start, end]);
    result.rows.forEach((row) => set.add(`${row.user_id}|${row.date}`));
    return set;
}

async function loadOffDays(db, userIds, start, end) {
    const set = new Set();
    if (!userIds.length || !start || !end) return set;
    const result = await db.query(`
        SELECT user_id, to_char(off_date, 'YYYY-MM-DD') AS off_date
        FROM user_off_days
        WHERE user_id = ANY($1::int[])
          AND off_date BETWEEN $2::date AND $3::date
    `, [userIds, start, end]);
    result.rows.forEach((row) => set.add(`${row.user_id}|${row.off_date}`));
    return set;
}

async function loadAttendanceMap(db, userIds, start, end) {
    const map = new Map();
    if (!userIds.length || !start || !end) return map;
    const result = await db.query(`
        SELECT user_id, type, recorded_at
        FROM attendance_records
        WHERE user_id = ANY($1::int[])
          AND recorded_at >= $2::date
          AND recorded_at < ($3::date + INTERVAL '2 days')
        ORDER BY recorded_at ASC
    `, [userIds, start, end]);

    const byUser = new Map();
    result.rows.forEach((row) => {
        if (!byUser.has(row.user_id)) byUser.set(row.user_id, []);
        byUser.get(row.user_id).push(row);
    });

    userIds.forEach((userId) => {
        const records = byUser.get(userId) || [];
        const checkIns = records.filter((row) => row.type === 'check_in');
        checkIns.forEach((checkIn) => {
            const dateStr = normalizeDateOnly(checkIn.recorded_at);
            const key = `${userId}|${dateStr}`;
            if (map.has(key)) return;
            const checkInAt = new Date(checkIn.recorded_at);
            const windowEnd = new Date(checkInAt.getTime() + 20 * 60 * 60 * 1000);
            const checkOut = [...records].reverse().find((row) => {
                if (row.type !== 'check_out') return false;
                const at = new Date(row.recorded_at);
                return at >= checkInAt && at < windowEnd;
            });
            map.set(key, {
                checkIn: checkIn.recorded_at,
                checkOut: checkOut?.recorded_at || null
            });
        });
    });

    return map;
}

function hasAfterShiftRequest(requests, shift) {
    return (requests || []).some((row) => {
        const category = requestCategory(
            row.overtime_start,
            row.overtime_end,
            row.shift_start || shift?.start_time,
            row.shift_end || shift?.end_time
        );
        return category === 'Lembur Akhir' || category === 'Lembur';
    });
}

function mergeAutoIntoRow(row, auto) {
    if (!auto) return row;
    const existingHours = parseFloat(row.overtime_hours) || 0;
    const nextHours = roundHours(existingHours + auto.hours, auto.unit);
    const existingReason = row.overtime_reason || '';
    const reason = existingReason
        ? (existingReason.includes(auto.reason) ? existingReason : `${existingReason}; ${auto.reason}`)
        : auto.reason;

    let start = row.overtime_start || auto.start;
    let end = row.overtime_end || auto.end;
    if (row.overtime_start && row.overtime_end && auto.start && auto.end) {
        start = row.overtime_start;
        end = auto.end;
    }

    return {
        ...row,
        overtime_hours: nextHours,
        overtime_start: start,
        overtime_end: end,
        overtime_reason: reason,
        overtime_category: existingHours > 0 && row.overtime_category && row.overtime_category !== auto.category
            ? 'Lembur'
            : auto.category,
        overtime_auto: true,
        overtime_auto_hours: auto.hours,
        check_out_time: row.check_out_time || auto.checkOut || row.check_out_time
    };
}

async function resolveAutoOvertimeForDay({
    userId,
    date,
    checkIn,
    checkOut,
    isOffDay,
    requests,
    hasManualRecord,
    modes,
    context,
    unit
}) {
    if (!checkIn || !checkOut || hasManualRecord) return null;
    const holiday = classifyHolidayDate(date, isOffDay);
    const shift = resolveShift(context, userId, date);
    const rule = resolveRule(context, shift);

    if (holiday.isHoliday) {
        if (modes.holidayMode !== 'optional') return null;
        if ((requests || []).length > 0) return null;
        const auto = computeHolidayAuto({ rule, checkIn, checkOut, unit });
        return auto ? { ...auto, holiday, unit, checkOut } : null;
    }

    if (modes.afterShiftMode !== 'optional') return null;
    if (hasAfterShiftRequest(requests, shift)) return null;
    const auto = computeAfterShiftAuto({ date, shift, rule, checkOut, unit });
    return auto ? { ...auto, holiday, unit, checkOut } : null;
}

async function applyAutoOvertimeToRows(rows, db = pool) {
    if (!Array.isArray(rows) || rows.length === 0) return rows;
    const modes = await getOvertimeRequestModes(db);
    if (modes.afterShiftMode !== 'optional' && modes.holidayMode !== 'optional') {
        return rows;
    }

    const { unit } = await getOvertimeCalcSettings(db);
    const userIds = uniqueIds(rows);
    const { start, end } = dateBounds(rows);
    if (!userIds.length || !start || !end) return rows;

    const [context, requestMap, recordSet, offDaySet, attendanceMap] = await Promise.all([
        loadShiftContext(db, userIds, start, end),
        loadApprovedRequests(db, userIds, start, end),
        loadApprovedRecords(db, userIds, start, end),
        loadOffDays(db, userIds, start, end),
        loadAttendanceMap(db, userIds, start, end)
    ]);

    const resolved = [];
    for (const row of rows) {
        const date = rowDate(row);
        const key = `${row.user_id}|${date}`;
        const attendance = attendanceMap.get(key) || {};
        const checkIn = row.check_in_time || attendance.checkIn;
        const checkOut = row.check_out_time || attendance.checkOut;
        const auto = await resolveAutoOvertimeForDay({
            userId: row.user_id,
            date,
            checkIn,
            checkOut,
            isOffDay: row.is_off_day === true || row.is_off_day === 't' || offDaySet.has(key),
            requests: requestMap.get(key) || [],
            hasManualRecord: recordSet.has(key),
            modes,
            context,
            unit
        });
        resolved.push(mergeAutoIntoRow({
            ...row,
            check_in_time: checkIn || row.check_in_time,
            check_out_time: checkOut || row.check_out_time
        }, auto));
    }
    return resolved;
}

async function listAutoOvertimeDays({
    db = pool,
    userIds,
    start,
    end,
    unit
}) {
    const modes = await getOvertimeRequestModes(db);
    if (modes.afterShiftMode !== 'optional' && modes.holidayMode !== 'optional') {
        return [];
    }
    if (!userIds?.length || !start || !end) return [];

    const calcUnit = unit || (await getOvertimeCalcSettings(db)).unit;
    const [context, requestMap, recordSet, offDaySet, attendanceMap] = await Promise.all([
        loadShiftContext(db, userIds, start, end),
        loadApprovedRequests(db, userIds, start, end),
        loadApprovedRecords(db, userIds, start, end),
        loadOffDays(db, userIds, start, end),
        loadAttendanceMap(db, userIds, start, end)
    ]);

    const days = [];
    for (const [key, attendance] of attendanceMap.entries()) {
        const [userIdText, date] = key.split('|');
        const userId = parseInt(userIdText, 10);
        if (date < start || date > end) continue;
        const auto = await resolveAutoOvertimeForDay({
            userId,
            date,
            checkIn: attendance.checkIn,
            checkOut: attendance.checkOut,
            isOffDay: offDaySet.has(key),
            requests: requestMap.get(key) || [],
            hasManualRecord: recordSet.has(key),
            modes,
            context,
            unit: calcUnit
        });
        if (auto) {
            days.push({
                user_id: userId,
                date,
                check_in: attendance.checkIn,
                check_out: attendance.checkOut,
                ...auto
            });
        }
    }
    return days;
}

async function sumAutoOvertime(db, userId, rangeStart, rangeEnd, hourlyRate) {
    const endInclusive = (() => {
        const date = new Date(`${normalizeDateOnly(rangeEnd)}T12:00:00`);
        date.setDate(date.getDate() - 1);
        return normalizeDateOnly(date);
    })();
    if (!userId || !rangeStart || !endInclusive || endInclusive < normalizeDateOnly(rangeStart)) {
        return { hours: 0, amount: 0 };
    }

    const { unit } = await getOvertimeCalcSettings(db);
    const holidaySettings = await getHolidayOvertimePaySettings(db);
    const days = await listAutoOvertimeDays({
        db,
        userIds: [userId],
        start: normalizeDateOnly(rangeStart),
        end: endInclusive,
        unit
    });

    let hours = 0;
    let amount = 0;
    for (const day of days) {
        hours += day.hours;
        if (day.kind === 'holiday') {
            const holidayPay = holidayPayForType(day.holiday?.holidayType, hourlyRate, holidaySettings);
            amount += calcOvertimeAmount(
                day.hours,
                holidayPay.rate,
                holidayPay.multiplier == null ? 1 : holidayPay.multiplier,
                unit
            );
        } else {
            amount += calcOvertimeAmount(day.hours, hourlyRate, day.rule?.rate_multiplier || 1.5, unit);
        }
    }

    return {
        hours: roundHours(hours, unit),
        amount
    };
}

module.exports = {
    DEFAULT_RULE,
    normalizeRequestMode,
    getOvertimeRequestModes,
    normalizeRule,
    computeAfterShiftAuto,
    computeHolidayAuto,
    classifyHolidayDate,
    applyAutoOvertimeToRows,
    listAutoOvertimeDays,
    sumAutoOvertime
};
