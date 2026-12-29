const APP_TIMEZONE = 'Asia/Jakarta';

export function todayYmd(date = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: APP_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(date);
}

export function toYmdWib(value) {
    if (!value) return '';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return todayYmd(date);
}

export function formatClockWib(value) {
    if (!value) return '';
    return new Date(value).toLocaleTimeString('id-ID', {
        timeZone: APP_TIMEZONE,
        hour: '2-digit',
        minute: '2-digit'
    });
}

export function formatDateWib(value, options = {}) {
    if (!value) return '';
    return new Date(value).toLocaleDateString('id-ID', {
        timeZone: APP_TIMEZONE,
        ...options
    });
}

export function formatDateTimeWib(value, options = {}) {
    if (!value) return '';
    return new Date(value).toLocaleString('id-ID', {
        timeZone: APP_TIMEZONE,
        ...options
    });
}
