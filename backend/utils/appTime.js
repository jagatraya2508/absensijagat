const APP_TIMEZONE = 'Asia/Jakarta';
const NOW_WIB_SQL = `(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')`;

function todayInAppTz(date = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: APP_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(date);
}

function shiftDateOnly(ymd, days) {
    const [year, month, day] = String(ymd).split('-').map(Number);
    const utc = new Date(Date.UTC(year, month - 1, day + Number(days || 0), 12, 0, 0));
    return utc.toISOString().slice(0, 10);
}

function applyAppTimezone() {
    process.env.TZ = APP_TIMEZONE;
}

function parseTimestampWithoutTzAsJakarta(value) {
    if (value == null || value === '') return null;
    const text = String(value).trim();
    if (!text) return null;
    if (/[zZ]|[+-]\d{2}(?::?\d{2})?$/.test(text)) {
        const parsed = new Date(text);
        return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    const normalized = text.includes('T') ? text : text.replace(' ', 'T');
    const parsed = new Date(`${normalized}+07:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

module.exports = {
    APP_TIMEZONE,
    NOW_WIB_SQL,
    todayInAppTz,
    shiftDateOnly,
    applyAppTimezone,
    parseTimestampWithoutTzAsJakarta
};
