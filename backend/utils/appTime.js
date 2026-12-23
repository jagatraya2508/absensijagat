const APP_TIMEZONE = 'Asia/Jakarta';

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

module.exports = {
    APP_TIMEZONE,
    todayInAppTz,
    shiftDateOnly,
    applyAppTimezone
};
