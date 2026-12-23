const APP_TIMEZONE = 'Asia/Jakarta';

export function todayYmd(date = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: APP_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(date);
}
