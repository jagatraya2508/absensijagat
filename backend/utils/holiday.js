const Holidays = require('date-holidays');
const { pool } = require('../db');

const hd = new Holidays('ID');

async function detectHoliday(userId, dateValue, db = pool) {
    const dateStr = String(dateValue || '').slice(0, 10);
    const todayDate = new Date(`${dateStr}T12:00:00`);
    const dayOfWeek = todayDate.getDay();

    let holidayType = null;
    let holidayName = '';

    const offDayCheck = await db.query(
        'SELECT id FROM user_off_days WHERE user_id = $1 AND off_date = $2',
        [userId, dateStr]
    );
    if (offDayCheck.rows.length > 0) {
        holidayType = 'offday';
        holidayName = 'Hari Libur Karyawan';
    }

    if (dayOfWeek === 0) {
        holidayType = 'sunday';
        holidayName = 'Hari Minggu';
    }

    const natMatch = hd.isHoliday(dateStr);
    if (natMatch && Array.isArray(natMatch)) {
        const pub = natMatch.find((h) => h.type === 'public');
        if (pub) {
            holidayType = 'national';
            holidayName = pub.name;
        }
    }

    return { holidayType, holidayName, isHoliday: !!holidayType };
}

async function isHolidayDate(userId, dateValue, db = pool) {
    const result = await detectHoliday(userId, dateValue, db);
    return result.isHoliday;
}

async function getHolidayOvertimePaySettings(db = pool) {
    const result = await db.query(`
        SELECT key, value FROM settings
        WHERE key IN (
            'holiday_overtime_calc_mode',
            'holiday_overtime_rate_sunday',
            'holiday_overtime_rate_national',
            'holiday_overtime_rate_offday',
            'holiday_overtime_fixed_sunday',
            'holiday_overtime_fixed_national',
            'holiday_overtime_fixed_offday'
        )
    `);
    const map = {};
    result.rows.forEach((row) => { map[row.key] = row.value; });
    return {
        calcMode: map.holiday_overtime_calc_mode === 'fixed' ? 'fixed' : 'multiplier',
        rateSunday: parseFloat(map.holiday_overtime_rate_sunday) || 2.0,
        rateNational: parseFloat(map.holiday_overtime_rate_national) || 3.0,
        rateOffday: parseFloat(map.holiday_overtime_rate_offday) || 2.0,
        fixedSunday: parseFloat(map.holiday_overtime_fixed_sunday) || 50000,
        fixedNational: parseFloat(map.holiday_overtime_fixed_national) || 75000,
        fixedOffday: parseFloat(map.holiday_overtime_fixed_offday) || 50000
    };
}

function holidayPayForType(holidayType, hourlyRate, holidaySettings) {
    if (!holidayType) return { rate: hourlyRate, multiplier: null };
    if (holidaySettings.calcMode === 'fixed') {
        const rate = holidayType === 'sunday' ? holidaySettings.fixedSunday
            : holidayType === 'national' ? holidaySettings.fixedNational
            : holidaySettings.fixedOffday;
        return { rate, multiplier: 1 };
    }
    const multiplier = holidayType === 'sunday' ? holidaySettings.rateSunday
        : holidayType === 'national' ? holidaySettings.rateNational
        : holidaySettings.rateOffday;
    return { rate: hourlyRate, multiplier };
}

module.exports = {
    detectHoliday,
    isHolidayDate,
    getHolidayOvertimePaySettings,
    holidayPayForType
};
