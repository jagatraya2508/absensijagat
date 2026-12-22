export function normalizeOvertimeCalcUnit(value) {
    return value === 'per_minute' ? 'per_minute' : 'per_hour';
}

function timeToMinutes(value) {
    if (value == null || value === '') return null;
    const [hours, minutes] = String(value).substring(0, 5).split(':').map(Number);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
    return hours * 60 + minutes;
}

export function durationMinutes(start, end) {
    const startMinutes = timeToMinutes(start);
    const endMinutes = timeToMinutes(end);
    if (startMinutes == null || endMinutes == null) return 0;
    let diff = endMinutes - startMinutes;
    if (diff < 0) diff += 1440;
    return diff;
}

export function roundHours(hours, unit) {
    const value = parseFloat(hours) || 0;
    if (normalizeOvertimeCalcUnit(unit) === 'per_minute') {
        return Math.round(value * 10000) / 10000;
    }
    return Math.round(value * 10) / 10;
}

export function hoursFromRange(start, end, unit) {
    const minutes = durationMinutes(start, end);
    return roundHours(minutes / 60, unit);
}

export function minutesFromHours(hours) {
    return Math.max(0, Math.round((parseFloat(hours) || 0) * 60));
}

export function calcOvertimeAmount(hours, hourlyRate, multiplier = 1, unit = 'per_hour') {
    const rate = parseFloat(hourlyRate) || 0;
    const factorRaw = parseFloat(multiplier);
    const factor = Number.isFinite(factorRaw) ? factorRaw : 1;
    const billedHours = parseFloat(hours) || 0;

    if (normalizeOvertimeCalcUnit(unit) === 'per_minute') {
        return Math.round(minutesFromHours(billedHours) * (rate / 60) * factor);
    }

    return billedHours * rate * factor;
}

export function formatOvertimeDuration(hours) {
    const totalMinutes = minutesFromHours(hours);
    if (totalMinutes <= 0) return '0 jam';
    const wholeHours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (wholeHours > 0 && minutes > 0) return `${wholeHours} jam ${minutes} menit`;
    if (wholeHours > 0) return `${wholeHours} jam`;
    return `${minutes} menit`;
}

export function formatOvertimeEstimate(start, end, unit) {
    const hours = hoursFromRange(start, end, unit);
    if (normalizeOvertimeCalcUnit(unit) === 'per_minute') {
        return formatOvertimeDuration(hours);
    }
    return `${hours} jam`;
}
