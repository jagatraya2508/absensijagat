const { pool } = require('../db');

const SETTING_KEY = 'visit_tracking_enabled';

async function isVisitTrackingEnabled() {
    const result = await pool.query(
        'SELECT value FROM settings WHERE key = $1',
        [SETTING_KEY]
    );
    return result.rows[0]?.value !== 'false';
}

async function requireVisitTracking(req, res, next) {
    try {
        if (await isVisitTrackingEnabled()) return next();
        return res.status(403).json({ error: 'Fitur tracking kunjungan sedang tidak digunakan' });
    } catch (error) {
        console.error('Visit tracking feature check error:', error);
        return res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
}

module.exports = {
    SETTING_KEY,
    isVisitTrackingEnabled,
    requireVisitTracking,
};
