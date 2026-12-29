const { pool } = require('../db');

function normalizeOvertimeCalcUnit(value) {
    return value === 'per_minute' ? 'per_minute' : 'per_hour';
}

async function getOvertimeCalcUnit(db = pool) {
    try {
        const result = await db.query(`SELECT value FROM settings WHERE key = 'overtime_calc_unit'`);
        return normalizeOvertimeCalcUnit(result.rows[0]?.value);
    } catch (_) {
        return 'per_hour';
    }
}

function normalizeOvertimeDurationMode(value) {
    return value === 'attendance' ? 'attendance' : 'full';
}

async function getOvertimeDurationMode(db = pool) {
    try {
        const result = await db.query(`SELECT value FROM settings WHERE key = 'overtime_duration_mode'`);
        return normalizeOvertimeDurationMode(result.rows[0]?.value);
    } catch (_) {
        return 'full';
    }
}

async function getOvertimeCalcSettings(db = pool) {
    return {
        unit: await getOvertimeCalcUnit(db),
        durationMode: await getOvertimeDurationMode(db)
    };
}

function normalizeDateOnly(value) {
    if (!value) return '';
    if (typeof value === 'string') return value.slice(0, 10);
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

function combineDateAndTime(dateValue, timeValue, addDays = 0) {
    const dateStr = normalizeDateOnly(dateValue);
    const timeStr = String(timeValue || '').substring(0, 5);
    if (!dateStr || !timeStr) return null;
    const date = new Date(`${dateStr}T${timeStr}:00`);
    if (Number.isNaN(date.getTime())) return null;
    if (addDays) date.setDate(date.getDate() + addDays);
    return date;
}

function approvedOvertimeWindow(dateValue, start, end) {
    const startAt = combineDateAndTime(dateValue, start);
    let endAt = combineDateAndTime(dateValue, end);
    if (!startAt || !endAt) return null;
    if (endAt <= startAt) {
        endAt = combineDateAndTime(dateValue, end, 1);
    }
    return { start: startAt, end: endAt };
}

function overlapMinutes(rangeA, rangeB) {
    if (!rangeA || !rangeB) return 0;
    const start = Math.max(rangeA.start.getTime(), rangeB.start.getTime());
    const end = Math.min(rangeA.end.getTime(), rangeB.end.getTime());
    return Math.max(0, Math.round((end - start) / 60000));
}

function hoursFromAttendanceOverlap({ date, start, end, checkIn, checkOut, unit }) {
    if (!checkIn || !checkOut) return 0;
    const approved = approvedOvertimeWindow(date, start, end);
    const attendance = {
        start: new Date(checkIn),
        end: new Date(checkOut)
    };
    if (!approved || Number.isNaN(attendance.start.getTime()) || Number.isNaN(attendance.end.getTime())) {
        return 0;
    }
    return hoursFromMinutes(overlapMinutes(approved, attendance), unit);
}

async function getAttendanceWindow(db, userId, dateValue) {
    const dateStr = normalizeDateOnly(dateValue);
    const checkin = await db.query(`
        SELECT recorded_at
        FROM attendance_records
        WHERE user_id = $1 AND type = 'check_in'
          AND recorded_at >= $2::date AND recorded_at < $2::date + 1
        ORDER BY recorded_at ASC
        LIMIT 1
    `, [userId, dateStr]);

    if (!checkin.rows[0]) {
        return { checkIn: null, checkOut: null };
    }

    const checkIn = checkin.rows[0].recorded_at;
    const checkout = await db.query(`
        SELECT recorded_at
        FROM attendance_records
        WHERE user_id = $1
          AND type = 'check_out'
          AND recorded_at >= $2
          AND recorded_at < ($2::timestamp + INTERVAL '20 hours')
        ORDER BY recorded_at DESC
        LIMIT 1
    `, [userId, checkIn]);

    return {
        checkIn,
        checkOut: checkout.rows[0]?.recorded_at || null
    };
}

// Batch version of getAttendanceWindow: returns check-out per item (same order), one query total.
async function getAttendanceCheckouts(db, items) {
    if (!items.length) return [];
    const result = await db.query(`
        SELECT x.ord, co.recorded_at AS check_out
        FROM unnest($1::int[], $2::date[]) WITH ORDINALITY AS x(user_id, day, ord)
        LEFT JOIN LATERAL (
            SELECT recorded_at
            FROM attendance_records
            WHERE user_id = x.user_id AND type = 'check_in'
              AND recorded_at >= x.day AND recorded_at < x.day + 1
            ORDER BY recorded_at ASC
            LIMIT 1
        ) ci ON true
        LEFT JOIN LATERAL (
            SELECT recorded_at
            FROM attendance_records
            WHERE user_id = x.user_id AND type = 'check_out'
              AND recorded_at >= ci.recorded_at
              AND recorded_at < ci.recorded_at + INTERVAL '20 hours'
            ORDER BY recorded_at DESC
            LIMIT 1
        ) co ON true
    `, [items.map((item) => item.userId), items.map((item) => normalizeDateOnly(item.date))]);

    const checkOuts = new Array(items.length).fill(null);
    for (const row of result.rows) {
        checkOuts[Number(row.ord) - 1] = row.check_out || null;
    }
    return checkOuts;
}

function timeToMinutes(value) {
    if (value == null || value === '') return null;
    const [hours, minutes] = String(value).substring(0, 5).split(':').map(Number);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
    return hours * 60 + minutes;
}

function durationMinutes(start, end) {
    const startMinutes = timeToMinutes(start);
    const endMinutes = timeToMinutes(end);
    if (startMinutes == null || endMinutes == null) return 0;
    let diff = endMinutes - startMinutes;
    if (diff < 0) diff += 1440;
    return diff;
}

function roundHours(hours, unit) {
    const value = parseFloat(hours) || 0;
    if (normalizeOvertimeCalcUnit(unit) === 'per_minute') {
        return Math.round(value * 10000) / 10000;
    }
    return Math.round(value * 10) / 10;
}

function hoursFromMinutes(minutes, unit) {
    const mins = Math.max(0, Math.round(parseFloat(minutes) || 0));
    return roundHours(mins / 60, unit);
}

function hoursFromRange(start, end, unit) {
    return hoursFromMinutes(durationMinutes(start, end), unit);
}

function minutesFromHours(hours) {
    return Math.max(0, Math.round((parseFloat(hours) || 0) * 60));
}

function calcOvertimeAmount(hours, hourlyRate, multiplier = 1, unit = 'per_hour') {
    const rate = parseFloat(hourlyRate) || 0;
    const factorRaw = parseFloat(multiplier);
    const factor = Number.isFinite(factorRaw) ? factorRaw : 1;
    const billedHours = parseFloat(hours) || 0;

    if (normalizeOvertimeCalcUnit(unit) === 'per_minute') {
        const minutes = minutesFromHours(billedHours);
        return Math.round(minutes * (rate / 60) * factor);
    }

    return billedHours * rate * factor;
}

function resolveSplHours({
    actualHours,
    estimatedHours,
    start,
    end,
    unit,
    durationMode = 'full',
    date,
    checkIn,
    checkOut
}) {
    if (actualHours != null && actualHours !== '') {
        return roundHours(actualHours, unit);
    }
    if (normalizeOvertimeDurationMode(durationMode) === 'attendance' && start && end) {
        return hoursFromAttendanceOverlap({ date, start, end, checkIn, checkOut, unit });
    }
    if (start && end) {
        return hoursFromRange(start, end, unit);
    }
    return roundHours(estimatedHours, unit);
}

function formatOvertimeDuration(hours) {
    const totalMinutes = minutesFromHours(hours);
    if (totalMinutes <= 0) return '0 jam';
    const wholeHours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (wholeHours > 0 && minutes > 0) return `${wholeHours} jam ${minutes} menit`;
    if (wholeHours > 0) return `${wholeHours} jam`;
    return `${minutes} menit`;
}

function resolveReportHours(row, unit, durationMode = 'full') {
    if (row?.overtime_actual_hours != null && row.overtime_actual_hours !== '') {
        return roundHours(row.overtime_actual_hours, unit);
    }
    if (row?.overtime_start && row?.overtime_end) {
        return resolveSplHours({
            estimatedHours: row.overtime_hours,
            start: row.overtime_start,
            end: row.overtime_end,
            unit,
            durationMode,
            date: row.report_date || row.attendance_date,
            checkIn: row.check_in_time,
            checkOut: row.check_out_time
        });
    }
    return roundHours(row?.overtime_hours, unit);
}

module.exports = {
    normalizeOvertimeCalcUnit,
    getOvertimeCalcUnit,
    normalizeOvertimeDurationMode,
    getOvertimeDurationMode,
    getOvertimeCalcSettings,
    normalizeDateOnly,
    combineDateAndTime,
    timeToMinutes,
    durationMinutes,
    roundHours,
    hoursFromMinutes,
    hoursFromRange,
    minutesFromHours,
    calcOvertimeAmount,
    hoursFromAttendanceOverlap,
    getAttendanceWindow,
    getAttendanceCheckouts,
    resolveSplHours,
    formatOvertimeDuration,
    resolveReportHours,
};
