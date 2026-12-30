export function parseMoneyInput(raw) {
    if (raw === '' || raw == null) return '';
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : '';

    let text = String(raw).trim();
    if (!text) return '';

    const negative = text.startsWith('-');
    text = text.replace(/[^\d.,]/g, '');
    if (!text) return '';

    if (text.includes(',')) {
        text = text.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
        text = text.replace(/\./g, '');
    }

    const n = parseFloat(text);
    if (Number.isNaN(n)) return '';
    return negative ? -n : n;
}

export function formatMoneyInput(value) {
    if (value === '' || value == null) return '';
    const n = typeof value === 'number' ? value : parseMoneyInput(value);
    if (n === '' || !Number.isFinite(n)) return '';
    return new Intl.NumberFormat('id-ID', {
        maximumFractionDigits: 2
    }).format(n);
}

export function moneyNumber(value) {
    const parsed = parseMoneyInput(value);
    return parsed === '' ? 0 : parsed;
}
