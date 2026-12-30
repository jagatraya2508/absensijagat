const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { pool } = require('../db');
const { authenticateToken, isAdmin, hasPermission } = require('../middleware/auth');
const { PAYSLIP_FIELD_KEYS, resolvePayslipLayout } = require('../utils/payslipFields');
const {
    getPhotoFolderSummary,
    listPhotoFolderFiles,
    resolvePhotoFolder,
    canOpenNativeFolder,
    openNativeFolder,
    deleteImageFile,
    deleteFolderImages,
    deleteAllPhotoImages,
    clearPhotoReferences,
} = require('../utils/photoFolders');
const canEditPayslipLayout = hasPermission('admin.payslip_layout');
const canManageSettings = hasPermission('admin.settings');

// Configure multer for logo uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const dir = path.join(__dirname, '../uploads/logo');
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        cb(null, dir);
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        cb(null, `logo-${Date.now()}${ext}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 2 * 1024 * 1024 }, // 2MB limit
    fileFilter: (req, file, cb) => {
        const allowedTypes = /jpeg|jpg|png|svg/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        if (extname && mimetype) {
            return cb(null, true);
        }
        cb(new Error('Hanya file gambar (jpg, png, svg) yang diizinkan'));
    }
});

// Get all settings
router.get('/', async (req, res) => {
    try {
        const result = await pool.query('SELECT key, value FROM settings');
        const settings = {};
        result.rows.forEach(row => {
            settings[row.key] = row.value;
        });
        res.json(settings);
    } catch (error) {
        console.error('Get settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Get BPJS settings
router.get('/bpjs', authenticateToken, isAdmin, async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM bpjs_settings WHERE is_active = true ORDER BY id ASC');
        res.json(result.rows);
    } catch (error) {
        console.error('Get BPJS settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Update logo (Admin only)
router.post('/logo', authenticateToken, isAdmin, upload.single('logo'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'Tidak ada file yang diunggah' });
        }
        
        const logoType = req.body.type || 'app_logo'; // app_logo, login_logo, favicon_logo, login_center_logo
        // Validate logoType
        const allowedTypes = ['app_logo', 'login_logo', 'favicon_logo', 'login_center_logo'];
        if (!allowedTypes.includes(logoType)) {
             return res.status(400).json({ error: 'Tipe logo tidak valid' });
        }

        const logoPath = `/uploads/logo/${req.file.filename}`;
        
        // Use UPSERT so new settings like login_logo and favicon_logo can be created if they don't exist
        await pool.query(
            `INSERT INTO settings (key, value) VALUES ($1, $2)
             ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
            [logoType, logoPath]
        );
        
        res.json({
            message: 'Logo berhasil diperbarui',
            logoPath: logoPath,
            type: logoType
        });
    } catch (error) {
        console.error('Update logo error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Update theme colors (Admin only)
router.put('/theme', authenticateToken, isAdmin, async (req, res) => {
    try {
        const { primary_color, bg_color, card_bg_color, btn_bg_color, sidebar_color, header_color } = req.body;

        if (!primary_color || !bg_color) {
            return res.status(400).json({ error: 'primary_color dan bg_color wajib diisi' });
        }

        // Validate hex color format
        const hexRegex = /^#[0-9A-Fa-f]{6}$/;
        const optionalColors = [card_bg_color, btn_bg_color, sidebar_color, header_color];
        if (!hexRegex.test(primary_color) || !hexRegex.test(bg_color) || optionalColors.some((color) => color && !hexRegex.test(color))) {
            return res.status(400).json({ error: 'Format warna harus hex (contoh: #6D0000)' });
        }

        // Upsert theme_primary_color
        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('theme_primary_color', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [primary_color]
        );

        // Upsert theme_bg_color
        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('theme_bg_color', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [bg_color]
        );
        
        // Upsert theme_card_bg_color if provided
        if (card_bg_color) {
            await pool.query(
                `INSERT INTO settings (key, value) VALUES ('theme_card_bg_color', $1)
                 ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
                [card_bg_color]
            );
        }

        // Upsert theme_btn_bg_color if provided
        if (btn_bg_color) {
            await pool.query(
                `INSERT INTO settings (key, value) VALUES ('theme_btn_bg_color', $1)
                 ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
                [btn_bg_color]
            );
        }

        if (sidebar_color) {
            await pool.query(
                `INSERT INTO settings (key, value) VALUES ('theme_sidebar_color', $1)
                 ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
                [sidebar_color]
            );
        }

        if (header_color) {
            await pool.query(
                `INSERT INTO settings (key, value) VALUES ('theme_header_color', $1)
                 ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
                [header_color]
            );
        }

        res.json({
            message: 'Tema berhasil diperbarui',
            theme_primary_color: primary_color,
            theme_bg_color: bg_color,
            theme_card_bg_color: card_bg_color,
            theme_btn_bg_color: btn_bg_color,
            theme_sidebar_color: sidebar_color,
            theme_header_color: header_color
        });
    } catch (error) {
        console.error('Update theme error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Show or hide the company logo on the payslip (Admin only)
router.put('/payslip-logo', authenticateToken, isAdmin, async (req, res) => {
    try {
        const showLogo = req.body.show_logo === true || req.body.show_logo === 'true';
        const value = showLogo ? 'true' : 'false';

        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('payslip_show_logo', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [value]
        );

        res.json({ message: 'Pengaturan logo slip gaji berhasil disimpan', payslip_show_logo: value });
    } catch (error) {
        console.error('Update payslip logo setting error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

function compactPayslipFields(incoming) {
    const fields = {};
    const source = incoming && typeof incoming === 'object' ? incoming : {};
    PAYSLIP_FIELD_KEYS.forEach((key) => {
        if (source[key] === false) fields[key] = false;
    });
    return fields;
}

async function payslipScopeTarget(scope, userId) {
    if (scope === 'global') return { scopeType: 'global', scopeKey: '' };
    const user = await pool.query(
        `SELECT u.id, u.name, u.employee_id, ed.department
         FROM users u
         LEFT JOIN LATERAL (
            SELECT department FROM employee_details
            WHERE user_id = u.id AND COALESCE(department, '') <> ''
            ORDER BY id DESC LIMIT 1
         ) ed ON TRUE
         WHERE u.id = $1`,
        [userId]
    );
    if (user.rows.length === 0) {
        const error = new Error('Karyawan tidak ditemukan');
        error.status = 404;
        throw error;
    }
    if (scope === 'employee') {
        return { scopeType: 'employee', scopeKey: String(user.rows[0].id), user: user.rows[0] };
    }
    const department = (user.rows[0].department || '').trim();
    if (!department) {
        const error = new Error('Karyawan ini belum punya departemen');
        error.status = 400;
        throw error;
    }
    return { scopeType: 'department', scopeKey: department, user: user.rows[0] };
}

router.get('/payslip-fields', authenticateToken, canEditPayslipLayout, async (req, res) => {
    try {
        const userId = parseInt(req.query.user_id, 10);
        if (!userId) return res.status(400).json({ error: 'Karyawan wajib dipilih' });
        const user = await pool.query('SELECT id, name, employee_id FROM users WHERE id = $1', [userId]);
        if (user.rows.length === 0) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
        const layout = await resolvePayslipLayout(pool, userId);
        res.json({
            employee_name: user.rows[0].name,
            employee_id: user.rows[0].employee_id,
            department: layout.department,
            source: layout.source,
            global: layout.global,
            department_rule: layout.department_rule,
            employee_rule: layout.employee_rule,
        });
    } catch (error) {
        console.error('Get payslip fields error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.get('/payslip-layouts', authenticateToken, canEditPayslipLayout, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT pl.scope_type, pl.scope_key, pl.hide_zero, pl.fields,
                   u.name AS user_name, u.employee_id
            FROM payslip_layouts pl
            LEFT JOIN users u ON pl.scope_type = 'employee' AND u.id::text = pl.scope_key
            ORDER BY pl.scope_type, COALESCE(u.name, pl.scope_key)
        `);
        res.json(result.rows.map((row) => ({
            scope_type: row.scope_type,
            scope_key: row.scope_key,
            hide_zero: row.hide_zero,
            user_name: row.user_name,
            employee_id: row.employee_id,
        })));
    } catch (error) {
        console.error('List payslip layouts error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.put('/payslip-fields', authenticateToken, canEditPayslipLayout, async (req, res) => {
    try {
        const scope = ['department', 'employee'].includes(req.body.scope) ? req.body.scope : 'global';
        const fields = compactPayslipFields(req.body.fields);
        const hideZero = req.body.hide_zero === true;
        const value = JSON.stringify({ hide_zero: hideZero, fields });
        const target = await payslipScopeTarget(scope, req.body.user_id);

        if (target.scopeType === 'global') {
            await pool.query(
                `INSERT INTO settings (key, value) VALUES ('payslip_fields', $1)
                 ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
                [value]
            );
        } else {
            await pool.query(
                `INSERT INTO payslip_layouts (scope_type, scope_key, hide_zero, fields)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (scope_type, scope_key)
                 DO UPDATE SET hide_zero = EXCLUDED.hide_zero, fields = EXCLUDED.fields, updated_at = CURRENT_TIMESTAMP`,
                [target.scopeType, target.scopeKey, hideZero, JSON.stringify(fields)]
            );
        }

        const layout = req.body.user_id
            ? await resolvePayslipLayout(pool, req.body.user_id)
            : null;
        const globalRow = await pool.query(`SELECT value FROM settings WHERE key = 'payslip_fields'`);
        res.json({
            message: 'Tampilan slip gaji berhasil disimpan',
            payslip_fields: globalRow.rows[0]?.value || value,
            layout: layout ? {
                hide_zero: layout.hide_zero,
                fields: layout.fields,
                source: layout.source,
                department: layout.department,
            } : null,
        });
    } catch (error) {
        console.error('Update payslip fields error:', error);
        res.status(error.status || 500).json({ error: error.status ? error.message : 'Terjadi kesalahan server' });
    }
});

router.delete('/payslip-fields', authenticateToken, canEditPayslipLayout, async (req, res) => {
    try {
        const scope = req.query.scope === 'employee' ? 'employee' : 'department';
        if (req.query.scope_key) {
            await pool.query(
                'DELETE FROM payslip_layouts WHERE scope_type = $1 AND scope_key = $2',
                [scope, req.query.scope_key]
            );
            return res.json({ message: 'Aturan tampilan slip dihapus' });
        }
        const target = await payslipScopeTarget(scope, req.query.user_id);
        await pool.query(
            'DELETE FROM payslip_layouts WHERE scope_type = $1 AND scope_key = $2',
            [target.scopeType, target.scopeKey]
        );
        const layout = await resolvePayslipLayout(pool, req.query.user_id);
        res.json({
            message: 'Aturan tampilan slip dihapus',
            layout: {
                hide_zero: layout.hide_zero,
                fields: layout.fields,
                source: layout.source,
                department: layout.department,
            },
        });
    } catch (error) {
        console.error('Delete payslip layout error:', error);
        res.status(error.status || 500).json({ error: error.status ? error.message : 'Terjadi kesalahan server' });
    }
});

// Update company name (Admin only)
router.put('/company-name', authenticateToken, isAdmin, async (req, res) => {
    try {
        const { company_name } = req.body;

        const name = String(company_name || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
        if (!name) {
            return res.status(400).json({ error: 'Nama perusahaan wajib diisi' });
        }

        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('company_name', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [name]
        );

        res.json({ message: 'Nama perusahaan berhasil diperbarui', company_name: name });
    } catch (error) {
        console.error('Update company name error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

const LOGIN_BRAND_LIMITS = {
    login_brand_kicker: 80,
    login_brand_title: 120,
    login_brand_copy: 240,
};

// Update login panel copy (Admin only)
router.put('/login-brand', authenticateToken, isAdmin, async (req, res) => {
    try {
        const saved = {};
        for (const [key, max] of Object.entries(LOGIN_BRAND_LIMITS)) {
            const value = String(req.body[key] ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
            await pool.query(
                `INSERT INTO settings (key, value) VALUES ($1, $2)
                 ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
                [key, value]
            );
            saved[key] = value;
        }

        res.json({ message: 'Teks panel login berhasil diperbarui', ...saved });
    } catch (error) {
        console.error('Update login brand error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Remove an uploaded logo (Admin only). App and favicon logos stay required.
router.delete('/logo/:type', authenticateToken, isAdmin, async (req, res) => {
    try {
        const allowedTypes = ['login_center_logo', 'login_logo'];
        const logoType = req.params.type;
        if (!allowedTypes.includes(logoType)) {
            return res.status(400).json({ error: 'Tipe logo tidak valid' });
        }

        await pool.query(
            `INSERT INTO settings (key, value) VALUES ($1, '')
             ON CONFLICT (key) DO UPDATE SET value = '', updated_at = CURRENT_TIMESTAMP`,
            [logoType]
        );

        res.json({ message: 'Logo berhasil dihapus', type: logoType });
    } catch (error) {
        console.error('Remove logo error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Get leave settings
router.get('/leave', authenticateToken, isAdmin, async (req, res) => {
    try {
        const settingsResult = await pool.query('SELECT * FROM leave_settings LIMIT 1');
        const rulesResult = await pool.query('SELECT * FROM big_leave_rules ORDER BY min_years ASC');
        let approvalConfig = [];
        try {
            const { ensureOrgApprovalSchema } = require('../utils/leaveApproval');
            await ensureOrgApprovalSchema(pool);
            const cfgResult = await pool.query('SELECT * FROM leave_approval_config ORDER BY id ASC');
            approvalConfig = cfgResult.rows;
        } catch (e) {
            console.error('Load approval config error:', e.message);
        }

        res.json({
            settings: settingsResult.rows[0] || null,
            big_leave_rules: rulesResult.rows,
            approval_config: approvalConfig
        });
    } catch (error) {
        console.error('Get leave settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Update leave settings
router.put('/leave', authenticateToken, isAdmin, async (req, res) => {
    const client = await pool.connect();
    try {
        const { annual_leave_quota, late_deducts_leave, sick_deducts_leave, permission_deducts_leave, big_leave_rules, approval_config, leave_calculation_mode, hours_per_leave_day } = req.body;
        
        await client.query('BEGIN');
        
        const countRes = await client.query('SELECT id FROM leave_settings LIMIT 1');
        let settingsResult;
        const validMode = ['daily', 'hourly', 'both'].includes(leave_calculation_mode) ? leave_calculation_mode : 'both';
        const hoursPerDay = parseFloat(hours_per_leave_day) > 0 ? parseFloat(hours_per_leave_day) : 8.0;

        if (countRes.rows.length === 0) {
            settingsResult = await client.query(
                `INSERT INTO leave_settings (annual_leave_quota, late_deducts_leave, sick_deducts_leave, permission_deducts_leave, leave_calculation_mode, hours_per_leave_day)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING *`,
                [annual_leave_quota || 12, !!late_deducts_leave, !!sick_deducts_leave, !!permission_deducts_leave, validMode, hoursPerDay]
            );
        } else {
            settingsResult = await client.query(
                `UPDATE leave_settings 
                 SET annual_leave_quota = $1, 
                     late_deducts_leave = $2, 
                     sick_deducts_leave = $3, 
                     permission_deducts_leave = $4,
                     leave_calculation_mode = $5,
                     hours_per_leave_day = $6,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = $7
                 RETURNING *`,
                [
                    annual_leave_quota || 12, 
                    !!late_deducts_leave, 
                    !!sick_deducts_leave, 
                    !!permission_deducts_leave,
                    validMode,
                    hoursPerDay,
                    countRes.rows[0].id
                ]
            );
        }

        // Update big leave rules
        // For simplicity, we can delete all existing and re-insert
        await client.query('DELETE FROM big_leave_rules');
        
        const insertedRules = [];
        if (Array.isArray(big_leave_rules) && big_leave_rules.length > 0) {
            for (const rule of big_leave_rules) {
                if (rule.min_years && rule.leave_days) {
                    const r = await client.query(
                        `INSERT INTO big_leave_rules (min_years, leave_days, is_active) 
                         VALUES ($1, $2, $3) RETURNING *`,
                        [rule.min_years, rule.leave_days, rule.is_active !== false]
                    );
                    insertedRules.push(r.rows[0]);
                }
            }
        }

        const savedApproval = [];
        if (Array.isArray(approval_config)) {
            const { ensureOrgApprovalSchema } = require('../utils/leaveApproval');
            await ensureOrgApprovalSchema(pool);
            for (const cfg of approval_config) {
                if (!cfg.leave_type) continue;
                const levels = Math.max(1, Math.min(5, parseInt(cfg.approval_levels, 10) || 1));
                const fallback = cfg.fallback_to_admin !== false;
                const r = await client.query(
                    `INSERT INTO leave_approval_config (leave_type, approval_levels, fallback_to_admin, updated_at)
                     VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
                     ON CONFLICT (leave_type) DO UPDATE SET
                        approval_levels = EXCLUDED.approval_levels,
                        fallback_to_admin = EXCLUDED.fallback_to_admin,
                        updated_at = CURRENT_TIMESTAMP
                     RETURNING *`,
                    [cfg.leave_type, levels, fallback]
                );
                savedApproval.push(r.rows[0]);
            }
        }

        await client.query('COMMIT');
        
        res.json({
            message: 'Pengaturan cuti berhasil diperbarui',
            settings: settingsResult.rows[0],
            big_leave_rules: insertedRules,
            approval_config: savedApproval
        });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Update leave settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    } finally {
        client.release();
    }
});

// Update SMTP settings
router.put('/smtp', authenticateToken, isAdmin, async (req, res) => {
    const client = await pool.connect();
    try {
        const { smtp_host, smtp_port, smtp_user, smtp_pass, smtp_secure } = req.body;
        
        await client.query('BEGIN');
        
        const settingsToUpdate = {
            'smtp_host': smtp_host || '',
            'smtp_port': smtp_port || '',
            'smtp_user': smtp_user || '',
            'smtp_pass': smtp_pass || '',
            'smtp_secure': smtp_secure !== undefined ? smtp_secure.toString() : 'false'
        };

        for (const [key, value] of Object.entries(settingsToUpdate)) {
            await client.query(
                `INSERT INTO settings (key, value) VALUES ($1, $2)
                 ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
                [key, value]
            );
        }

        await client.query('COMMIT');
        
        res.json({ message: 'Pengaturan SMTP berhasil diperbarui' });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Update SMTP settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    } finally {
        client.release();
    }
});

// Minimum face-match percentage used by attendance and kiosk
router.put('/face-match', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const percent = parseInt(req.body.percent, 10);
        if (!Number.isInteger(percent) || percent < 50 || percent > 95) {
            return res.status(400).json({ error: 'Kemiripan wajah harus bilangan bulat antara 50 dan 95' });
        }

        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('face_match_percent', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [String(percent)]
        );

        res.json({ message: 'Batas kemiripan wajah berhasil disimpan', face_match_percent: percent });
    } catch (error) {
        console.error('Update face match setting error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Attendance location settings (require different checkout location & min distance)
router.get('/attendance-location', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT key, value FROM settings WHERE key IN ('require_different_location_checkout', 'min_checkout_distance_meters', 'checkout_location_rule_mode')`
        );
        const config = {
            require_different_location_checkout: false,
            checkout_location_rule_mode: 'specific',
            min_checkout_distance_meters: 0
        };
        result.rows.forEach(r => {
            if (r.key === 'require_different_location_checkout') {
                config.require_different_location_checkout = r.value === 'true';
            } else if (r.key === 'checkout_location_rule_mode') {
                config.checkout_location_rule_mode = r.value;
            } else if (r.key === 'min_checkout_distance_meters') {
                config.min_checkout_distance_meters = parseFloat(r.value) || 0;
            }
        });

        // Default synchronization if checkout_location_rule_mode wasn't initialized yet
        if (!result.rows.some(r => r.key === 'checkout_location_rule_mode')) {
            config.checkout_location_rule_mode = config.require_different_location_checkout ? 'all' : 'specific';
        }

        res.json(config);
    } catch (error) {
        console.error('Get attendance location settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.put('/attendance-location', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const { require_different_location_checkout, min_checkout_distance_meters, checkout_location_rule_mode } = req.body;
        
        let mode = checkout_location_rule_mode;
        if (!mode) {
            mode = (require_different_location_checkout === true || require_different_location_checkout === 'true') ? 'all' : 'specific';
        }
        if (!['specific', 'all', 'disabled'].includes(mode)) {
            mode = 'specific';
        }

        const reqDiff = mode === 'all' ? 'true' : 'false';
        const minDist = Math.max(0, parseFloat(min_checkout_distance_meters) || 0).toString();

        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('checkout_location_rule_mode', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [mode]
        );

        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('require_different_location_checkout', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [reqDiff]
        );

        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('min_checkout_distance_meters', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [minDist]
        );

        res.json({
            message: 'Pengaturan lokasi absensi berhasil disimpan',
            checkout_location_rule_mode: mode,
            require_different_location_checkout: mode === 'all',
            min_checkout_distance_meters: parseFloat(minDist)
        });
    } catch (error) {
        console.error('Update attendance location settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// ========== OVERTIME CALCULATION UNIT ==========
router.get('/overtime-calc', authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(`SELECT key, value FROM settings WHERE key IN ('overtime_calc_unit', 'overtime_duration_mode', 'overtime_after_shift_mode', 'holiday_overtime_request_mode')`);
        const map = {};
        result.rows.forEach((row) => { map[row.key] = row.value; });
        res.json({
            overtime_calc_unit: map.overtime_calc_unit === 'per_minute' ? 'per_minute' : 'per_hour',
            overtime_duration_mode: map.overtime_duration_mode === 'attendance' ? 'attendance' : 'full',
            overtime_after_shift_mode: map.overtime_after_shift_mode === 'optional' ? 'optional' : 'required',
            holiday_overtime_request_mode: map.holiday_overtime_request_mode === 'optional' ? 'optional' : 'required'
        });
    } catch (error) {
        console.error('Get overtime calc settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.put('/overtime-calc', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const overtime_calc_unit = req.body?.overtime_calc_unit === 'per_minute' ? 'per_minute' : 'per_hour';
        const overtime_duration_mode = req.body?.overtime_duration_mode === 'attendance' ? 'attendance' : 'full';
        const overtime_after_shift_mode = req.body?.overtime_after_shift_mode === 'optional' ? 'optional' : 'required';
        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('overtime_calc_unit', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [overtime_calc_unit]
        );
        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('overtime_duration_mode', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [overtime_duration_mode]
        );
        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('overtime_after_shift_mode', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [overtime_after_shift_mode]
        );
        res.json({
            message: 'Pengaturan hitung lembur berhasil disimpan',
            overtime_calc_unit,
            overtime_duration_mode,
            overtime_after_shift_mode
        });
    } catch (error) {
        console.error('Update overtime calc settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// ========== HOLIDAY OVERTIME SETTINGS ==========
router.get('/holiday-overtime', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT key, value FROM settings WHERE key IN (
                'holiday_overtime_enabled',
                'holiday_overtime_allow_checkin',
                'holiday_overtime_calc_mode',
                'holiday_overtime_rate_sunday',
                'holiday_overtime_rate_national',
                'holiday_overtime_rate_offday',
                'holiday_overtime_fixed_sunday',
                'holiday_overtime_fixed_national',
                'holiday_overtime_fixed_offday',
                'holiday_overtime_request_mode'
            )`
        );
        const config = {
            holiday_overtime_enabled: false,
            holiday_overtime_allow_checkin: true,
            holiday_overtime_request_mode: 'required',
            holiday_overtime_calc_mode: 'multiplier',
            holiday_overtime_rate_sunday: 2.0,
            holiday_overtime_rate_national: 3.0,
            holiday_overtime_rate_offday: 2.0,
            holiday_overtime_fixed_sunday: 50000,
            holiday_overtime_fixed_national: 75000,
            holiday_overtime_fixed_offday: 50000
        };
        result.rows.forEach(r => {
            if (r.key === 'holiday_overtime_enabled') config.holiday_overtime_enabled = false;
            else if (r.key === 'holiday_overtime_allow_checkin') config.holiday_overtime_allow_checkin = r.value === 'true';
            else if (r.key === 'holiday_overtime_calc_mode') config.holiday_overtime_calc_mode = r.value || 'multiplier';
            else if (r.key === 'holiday_overtime_rate_sunday') config.holiday_overtime_rate_sunday = parseFloat(r.value) || 2.0;
            else if (r.key === 'holiday_overtime_rate_national') config.holiday_overtime_rate_national = parseFloat(r.value) || 3.0;
            else if (r.key === 'holiday_overtime_rate_offday') config.holiday_overtime_rate_offday = parseFloat(r.value) || 2.0;
            else if (r.key === 'holiday_overtime_fixed_sunday') config.holiday_overtime_fixed_sunday = parseFloat(r.value) || 50000;
            else if (r.key === 'holiday_overtime_fixed_national') config.holiday_overtime_fixed_national = parseFloat(r.value) || 75000;
            else if (r.key === 'holiday_overtime_fixed_offday') config.holiday_overtime_fixed_offday = parseFloat(r.value) || 50000;
            else if (r.key === 'holiday_overtime_request_mode') config.holiday_overtime_request_mode = r.value === 'optional' ? 'optional' : 'required';
        });
        res.json(config);
    } catch (error) {
        console.error('Get holiday overtime settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.put('/holiday-overtime', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const {
            holiday_overtime_enabled,
            holiday_overtime_allow_checkin,
            holiday_overtime_calc_mode,
            holiday_overtime_rate_sunday,
            holiday_overtime_rate_national,
            holiday_overtime_rate_offday,
            holiday_overtime_fixed_sunday,
            holiday_overtime_fixed_national,
            holiday_overtime_fixed_offday,
            holiday_overtime_request_mode
        } = req.body;

        const upsert = async (key, value) => {
            await pool.query(
                `INSERT INTO settings (key, value) VALUES ($1, $2)
                 ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
                [key, String(value)]
            );
        };

        const calcMode = holiday_overtime_calc_mode === 'fixed' ? 'fixed' : 'multiplier';
        const requestMode = holiday_overtime_request_mode === 'optional' ? 'optional' : 'required';

        await upsert('holiday_overtime_enabled', 'false');
        await upsert('holiday_overtime_request_mode', requestMode);
        await upsert('holiday_overtime_allow_checkin', holiday_overtime_allow_checkin !== false ? 'true' : 'false');
        await upsert('holiday_overtime_calc_mode', calcMode);
        await upsert('holiday_overtime_rate_sunday', Math.max(0.1, parseFloat(holiday_overtime_rate_sunday) || 2.0));
        await upsert('holiday_overtime_rate_national', Math.max(0.1, parseFloat(holiday_overtime_rate_national) || 3.0));
        await upsert('holiday_overtime_rate_offday', Math.max(0.1, parseFloat(holiday_overtime_rate_offday) || 2.0));
        await upsert('holiday_overtime_fixed_sunday', Math.max(0, parseFloat(holiday_overtime_fixed_sunday) || 50000));
        await upsert('holiday_overtime_fixed_national', Math.max(0, parseFloat(holiday_overtime_fixed_national) || 75000));
        await upsert('holiday_overtime_fixed_offday', Math.max(0, parseFloat(holiday_overtime_fixed_offday) || 50000));

        res.json({
            message: 'Pengaturan lembur hari libur berhasil disimpan',
            holiday_overtime_enabled: false,
            holiday_overtime_allow_checkin: holiday_overtime_allow_checkin !== false,
            holiday_overtime_request_mode: requestMode,
            holiday_overtime_calc_mode: calcMode,
            holiday_overtime_rate_sunday: Math.max(0.1, parseFloat(holiday_overtime_rate_sunday) || 2.0),
            holiday_overtime_rate_national: Math.max(0.1, parseFloat(holiday_overtime_rate_national) || 3.0),
            holiday_overtime_rate_offday: Math.max(0.1, parseFloat(holiday_overtime_rate_offday) || 2.0),
            holiday_overtime_fixed_sunday: Math.max(0, parseFloat(holiday_overtime_fixed_sunday) || 50000),
            holiday_overtime_fixed_national: Math.max(0, parseFloat(holiday_overtime_fixed_national) || 75000),
            holiday_overtime_fixed_offday: Math.max(0, parseFloat(holiday_overtime_fixed_offday) || 50000)
        });
    } catch (error) {
        console.error('Update holiday overtime settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Employee table column configuration (accessible by users with admin.employees or admin.settings)
const canConfigEmployeeColumns = async (req, res, next) => {
    try {
        if (req.user?.role === 'admin') return next();
        const result = await pool.query(
            `SELECT 1 FROM role_permissions rp 
             JOIN roles r ON rp.role_id = r.id 
             WHERE r.name = $1 AND rp.permission_key IN ('admin.employees', 'admin.settings')`,
            [req.user?.role]
        );
        if (result.rows.length > 0) return next();
        return res.status(403).json({ error: 'Akses ditolak' });
    } catch (err) {
        return res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
};

router.get('/employee-columns', authenticateToken, canConfigEmployeeColumns, async (req, res) => {
    try {
        const result = await pool.query("SELECT value FROM settings WHERE key = 'employee_table_columns'");
        if (result.rows.length > 0 && result.rows[0].value) {
            try {
                return res.json({ columns: JSON.parse(result.rows[0].value) });
            } catch (e) {
                // Ignore json parse error and return null
            }
        }
        res.json({ columns: null });
    } catch (error) {
        console.error('Get employee table columns error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.put('/employee-columns', authenticateToken, canConfigEmployeeColumns, async (req, res) => {
    try {
        const { columns } = req.body;
        if (!columns || !Array.isArray(columns)) {
            return res.status(400).json({ error: 'Format data kolom tidak valid' });
        }
        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('employee_table_columns', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [JSON.stringify(columns)]
        );
        res.json({ message: 'Pengaturan kolom berhasil disimpan', columns });
    } catch (error) {
        console.error('Update employee table columns error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// ========== LATE DEDUCTION SETTINGS ==========
router.get('/late-deduction', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT key, value FROM settings WHERE key IN (
                'late_deduction_enabled',
                'late_deduction_mode',
                'late_deduction_rate_per_minute',
                'late_deduction_rate_per_hour',
                'late_deduction_hour_round',
                'late_grace_period_minutes',
                'late_deduct_grace_period',
                'late_exempt_approved_leave',
                'late_fallback_start_time',
                'late_fine_enabled',
                'late_fine_amount'
            )`
        );
        const config = {
            late_deduction_enabled: false,
            late_deduction_mode: 'per_minute',
            late_deduction_rate_per_minute: 1000,
            late_deduction_rate_per_hour: 25000,
            late_deduction_hour_round: 'round_up',
            late_grace_period_minutes: 0,
            late_deduct_grace_period: false,
            late_exempt_approved_leave: true,
            late_fallback_start_time: '08:00',
            late_fine_enabled: false,
            late_fine_amount: 0
        };
        result.rows.forEach(r => {
            if (r.key === 'late_deduction_enabled') config.late_deduction_enabled = r.value === 'true';
            else if (r.key === 'late_deduction_mode') config.late_deduction_mode = r.value || 'per_minute';
            else if (r.key === 'late_deduction_rate_per_minute') config.late_deduction_rate_per_minute = parseFloat(r.value) || 0;
            else if (r.key === 'late_deduction_rate_per_hour') config.late_deduction_rate_per_hour = parseFloat(r.value) || 0;
            else if (r.key === 'late_deduction_hour_round') config.late_deduction_hour_round = r.value || 'round_up';
            else if (r.key === 'late_grace_period_minutes') config.late_grace_period_minutes = parseInt(r.value, 10) || 0;
            else if (r.key === 'late_deduct_grace_period') config.late_deduct_grace_period = r.value === 'true';
            else if (r.key === 'late_exempt_approved_leave') config.late_exempt_approved_leave = r.value !== 'false';
            else if (r.key === 'late_fallback_start_time') config.late_fallback_start_time = r.value || '08:00';
            else if (r.key === 'late_fine_enabled') config.late_fine_enabled = r.value === 'true';
            else if (r.key === 'late_fine_amount') config.late_fine_amount = parseFloat(r.value) || 0;
        });
        res.json(config);
    } catch (error) {
        console.error('Get late deduction settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.put('/late-deduction', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const {
            late_deduction_enabled,
            late_deduction_mode,
            late_deduction_rate_per_minute,
            late_deduction_rate_per_hour,
            late_deduction_hour_round,
            late_grace_period_minutes,
            late_deduct_grace_period,
            late_exempt_approved_leave,
            late_fallback_start_time,
            late_fine_enabled,
            late_fine_amount
        } = req.body;

        const entries = [
            ['late_deduction_enabled', String(!!late_deduction_enabled)],
            ['late_deduction_mode', ['per_minute', 'per_hour'].includes(late_deduction_mode) ? late_deduction_mode : 'per_minute'],
            ['late_deduction_rate_per_minute', String(Math.max(0, parseFloat(late_deduction_rate_per_minute) || 0))],
            ['late_deduction_rate_per_hour', String(Math.max(0, parseFloat(late_deduction_rate_per_hour) || 0))],
            ['late_deduction_hour_round', ['round_up', 'prorated', 'exact_hour', 'round_up_daily'].includes(late_deduction_hour_round) ? late_deduction_hour_round : 'round_up'],
            ['late_grace_period_minutes', String(Math.max(0, parseInt(late_grace_period_minutes, 10) || 0))],
            ['late_deduct_grace_period', String(!!late_deduct_grace_period)],
            ['late_exempt_approved_leave', String(late_exempt_approved_leave !== false)],
            ['late_fallback_start_time', late_fallback_start_time ? String(late_fallback_start_time).trim() : '08:00'],
            ['late_fine_enabled', String(!!late_fine_enabled)],
            ['late_fine_amount', String(Math.max(0, parseFloat(late_fine_amount) || 0))]
        ];

        for (const [key, val] of entries) {
            await pool.query(
                `INSERT INTO settings (key, value) VALUES ($1, $2)
                 ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
                [key, val]
            );
        }

        res.json({ message: 'Pengaturan potongan keterlambatan berhasil disimpan' });
    } catch (error) {
        console.error('Update late deduction settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.get('/driver-picker', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const { getDriverPickerConfig } = require('../utils/driverPicker');
        const config = await getDriverPickerConfig();
        const [divisions, departments, positions] = await Promise.all([
            pool.query('SELECT id, name FROM divisions ORDER BY name ASC'),
            pool.query('SELECT id, name FROM departments ORDER BY name ASC'),
            pool.query('SELECT id, name FROM positions ORDER BY name ASC'),
        ]);
        res.json({
            mode: config.mode,
            values: config.values,
            options: {
                division: divisions.rows,
                department: departments.rows,
                position: positions.rows,
            },
        });
    } catch (error) {
        console.error('Get driver picker settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.get('/driver-activity-checkin', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT value FROM settings WHERE key = 'driver_activity_admin_skip_checkin'`
        );
        res.json({ allow_admin_skip_checkin: result.rows[0]?.value === 'true' });
    } catch (error) {
        console.error('Get driver activity check-in setting error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.put('/visit-tracking', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const enabled = req.body?.enabled === true || req.body?.enabled === 'true';
        const value = enabled ? 'true' : 'false';
        const mode = req.body?.mode === 'simple' ? 'simple' : 'detail';
        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('visit_tracking_enabled', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [value]
        );
        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('visit_tracking_mode', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [mode]
        );
        res.json({
            message: enabled
                ? `Fitur tracking kunjungan diaktifkan dengan mode ${mode === 'simple' ? 'simple' : 'detail'}`
                : 'Fitur tracking kunjungan disembunyikan',
            visit_tracking_enabled: value,
            visit_tracking_mode: mode
        });
    } catch (error) {
        console.error('Update visit tracking error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.put('/driver-vehicle-features', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const enabled = req.body?.enabled === true || req.body?.enabled === 'true';
        const value = enabled ? 'true' : 'false';
        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('driver_vehicle_features_enabled', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [value]
        );
        res.json({
            message: enabled
                ? 'Fitur supir dan kendaraan diaktifkan'
                : 'Fitur supir dan kendaraan disembunyikan',
            driver_vehicle_features_enabled: value
        });
    } catch (error) {
        console.error('Update driver vehicle features error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.put('/driver-activity-checkin', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const allow = req.body?.allow_admin_skip_checkin === true || req.body?.allow_admin_skip_checkin === 'true';
        await pool.query(
            `INSERT INTO settings (key, value) VALUES ('driver_activity_admin_skip_checkin', $1)
             ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP`,
            [allow ? 'true' : 'false']
        );
        res.json({
            message: 'Pengaturan proses aktivitas tanpa absen berhasil disimpan',
            allow_admin_skip_checkin: allow
        });
    } catch (error) {
        console.error('Update driver activity check-in setting error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.put('/driver-picker', authenticateToken, hasPermission('admin.settings'), async (req, res) => {
    try {
        const { DRIVER_PICKER_MODES, normalizeDriverPickerValues } = require('../utils/driverPicker');
        const mode = DRIVER_PICKER_MODES.includes(req.body?.mode) ? req.body.mode : 'flag';
        const values = normalizeDriverPickerValues(req.body?.values);
        if (mode !== 'flag' && values[mode].length === 0) {
            return res.status(400).json({ error: 'Pilih minimal satu nama yang boleh muncul di daftar driver' });
        }

        const entries = [
            ['driver_picker_mode', mode],
            ['driver_picker_values', JSON.stringify(values)],
        ];
        for (const [key, val] of entries) {
            await pool.query(
                `INSERT INTO settings (key, value) VALUES ($1, $2)
                 ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
                [key, val]
            );
        }
        res.json({ message: 'Pengaturan daftar driver berhasil disimpan', mode, values });
    } catch (error) {
        console.error('Update driver picker settings error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.get('/photo-folders', authenticateToken, canManageSettings, async (req, res) => {
    try {
        res.json(getPhotoFolderSummary());
    } catch (error) {
        console.error('Get photo folders error:', error);
        res.status(500).json({ error: 'Gagal memuat folder foto' });
    }
});

router.get('/photo-folders/:folder/files', authenticateToken, canManageSettings, async (req, res) => {
    try {
        const data = listPhotoFolderFiles(req.params.folder, req.query.page, req.query.page_size);
        if (!data) return res.status(400).json({ error: 'Folder foto tidak dikenali' });
        res.json(data);
    } catch (error) {
        console.error('List photo folder files error:', error);
        res.status(500).json({ error: 'Gagal memuat isi folder foto' });
    }
});

router.post('/photo-folders/delete-file', authenticateToken, canManageSettings, async (req, res) => {
    try {
        if (req.body?.confirm !== true) {
            return res.status(400).json({ error: 'Konfirmasi hapus foto diperlukan' });
        }
        const result = deleteImageFile(req.body?.folder, req.body?.filename);
        if (!result) return res.status(400).json({ error: 'File foto tidak valid' });
        if (result.deleted === 0) return res.status(404).json({ error: 'File foto tidak ditemukan' });
        await clearPhotoReferences(pool, result.paths);
        res.json({ message: 'Foto berhasil dihapus', deleted: result.deleted });
    } catch (error) {
        console.error('Delete photo file error:', error);
        res.status(500).json({ error: 'Gagal menghapus foto' });
    }
});

router.post('/photo-folders/delete-folder', authenticateToken, canManageSettings, async (req, res) => {
    try {
        if (req.body?.confirm !== true) {
            return res.status(400).json({ error: 'Konfirmasi hapus folder diperlukan' });
        }
        const result = deleteFolderImages(req.body?.folder);
        if (!result) return res.status(400).json({ error: 'Folder foto tidak dikenali' });
        await clearPhotoReferences(pool, result.paths, result.folder);
        res.json({
            message: `${result.deleted} foto di folder berhasil dihapus`,
            deleted: result.deleted,
        });
    } catch (error) {
        console.error('Delete photo folder error:', error);
        res.status(500).json({ error: 'Gagal menghapus foto folder' });
    }
});

router.post('/photo-folders/delete-all', authenticateToken, canManageSettings, async (req, res) => {
    try {
        if (req.body?.confirm !== true) {
            return res.status(400).json({ error: 'Konfirmasi hapus semua foto diperlukan' });
        }
        const result = deleteAllPhotoImages();
        await clearPhotoReferences(pool, result.paths, 'all');
        res.json({
            message: `${result.deleted} foto aplikasi berhasil dihapus`,
            deleted: result.deleted,
        });
    } catch (error) {
        console.error('Delete all photos error:', error);
        res.status(500).json({ error: 'Gagal menghapus semua foto' });
    }
});

router.post('/photo-folders/open', authenticateToken, canManageSettings, async (req, res) => {
    try {
        const folder = resolvePhotoFolder(req.body?.folder || 'all');
        if (!folder) return res.status(400).json({ error: 'Folder foto tidak dikenali' });
        if (!canOpenNativeFolder()) {
            return res.status(400).json({
                error: 'Folder tidak bisa dibuka otomatis di server ini. Salin lokasi folder lalu buka di komputer server.',
                path: folder.dir,
            });
        }
        await openNativeFolder(folder.dir);
        res.json({
            message: `Folder ${folder.label} dibuka`,
            path: folder.dir,
            folder: folder.key,
        });
    } catch (error) {
        console.error('Open photo folder error:', error);
        res.status(500).json({ error: 'Gagal membuka folder foto' });
    }
});

module.exports = router;


