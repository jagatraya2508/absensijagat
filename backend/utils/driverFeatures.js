const { pool } = require('../db');

const SETTING_KEY = 'driver_vehicle_features_enabled';

async function isDriverVehicleEnabled() {
    const result = await pool.query(
        'SELECT value FROM settings WHERE key = $1',
        [SETTING_KEY]
    );
    return result.rows[0]?.value !== 'false';
}

async function requireDriverVehicleFeatures(req, res, next) {
    try {
        if (await isDriverVehicleEnabled()) return next();
        return res.status(403).json({ error: 'Fitur supir dan kendaraan sedang tidak digunakan' });
    } catch (error) {
        console.error('Driver vehicle feature check error:', error);
        return res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
}

module.exports = {
    SETTING_KEY,
    isDriverVehicleEnabled,
    requireDriverVehicleFeatures,
};
