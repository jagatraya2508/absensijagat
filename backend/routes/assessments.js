const express = require('express');
const router = express.Router();
const { pool } = require('../db');
const { authenticateToken, hasPermission } = require('../middleware/auth');
const canAssess = hasPermission('admin.assessments');

function lastDayOfMonth(year, month) {
    return new Date(year, month, 0).getDate();
}

function pad(value) {
    return String(value).padStart(2, '0');
}

function toDateString(year, month, day) {
    return `${year}-${pad(month)}-${pad(day)}`;
}

function parsePeriodInput(input = {}) {
    const mode = String(input.mode || input.period_type || '').toLowerCase();
    const year = parseInt(input.year || input.period_year || input.start_year, 10);
    const month = parseInt(input.month || input.period_month || input.start_month, 10);
    const endMonth = parseInt(input.end_month || input.period_end_month, 10);
    const endYear = parseInt(input.end_year || input.period_end_year, 10);

    let periodType = mode;
    if (!periodType) {
        if (Number.isInteger(endMonth) && Number.isInteger(endYear) && (endMonth !== month || endYear !== year)) {
            periodType = 'range';
        } else {
            periodType = 'month';
        }
    }

    if (periodType === 'year') {
        if (!Number.isInteger(year)) return { error: 'Tahun harus diisi' };
        return {
            period_type: 'year',
            period_month: 1,
            period_year: year,
            period_end_month: 12,
            period_end_year: year,
            startDate: `${year}-01-01`,
            endDate: `${year}-12-31`
        };
    }

    if (periodType === 'range') {
        if (!Number.isInteger(month) || !Number.isInteger(year) || !Number.isInteger(endMonth) || !Number.isInteger(endYear)) {
            return { error: 'Bulan awal, bulan akhir, dan tahun harus diisi' };
        }
        if (month < 1 || month > 12 || endMonth < 1 || endMonth > 12) {
            return { error: 'Bulan tidak valid' };
        }
        if (endYear < year || (endYear === year && endMonth < month)) {
            return { error: 'Periode akhir harus sama atau setelah periode awal' };
        }
        return {
            period_type: 'range',
            period_month: month,
            period_year: year,
            period_end_month: endMonth,
            period_end_year: endYear,
            startDate: toDateString(year, month, 1),
            endDate: toDateString(endYear, endMonth, lastDayOfMonth(endYear, endMonth))
        };
    }

    if (!Number.isInteger(month) || !Number.isInteger(year)) {
        return { error: 'Bulan dan tahun harus diisi' };
    }
    if (month < 1 || month > 12) {
        return { error: 'Bulan tidak valid' };
    }
    return {
        period_type: 'month',
        period_month: month,
        period_year: year,
        period_end_month: month,
        period_end_year: year,
        startDate: toDateString(year, month, 1),
        endDate: toDateString(year, month, lastDayOfMonth(year, month))
    };
}

const DEFAULT_WEIGHTS = { attendance: 40, attitude: 30, performance: 30 };

function gradeFromScore(finalScore) {
    if (finalScore >= 90) return 'A';
    if (finalScore >= 80) return 'B';
    if (finalScore >= 70) return 'C';
    if (finalScore >= 60) return 'D';
    return 'E';
}

function parseWeight(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function normalizeWeights(input = {}) {
    const attendance = parseWeight(input.attendance ?? input.assessment_weight_attendance, DEFAULT_WEIGHTS.attendance);
    const attitude = parseWeight(input.attitude ?? input.assessment_weight_attitude, DEFAULT_WEIGHTS.attitude);
    const performance = parseWeight(input.performance ?? input.assessment_weight_performance, DEFAULT_WEIGHTS.performance);
    return { attendance, attitude, performance };
}

function validateWeights(weights) {
    const values = [weights.attendance, weights.attitude, weights.performance];
    if (values.some((value) => !Number.isFinite(value) || value < 0 || value > 100)) {
        return 'Setiap persentase harus antara 0 dan 100';
    }
    const total = Math.round((weights.attendance + weights.attitude + weights.performance) * 100) / 100;
    if (total !== 100) {
        return 'Total persentase kehadiran, sikap, dan kinerja harus 100%';
    }
    return null;
}

async function loadAssessmentWeights() {
    const result = await pool.query(
        `SELECT key, value FROM settings
         WHERE key IN ('assessment_weight_attendance', 'assessment_weight_attitude', 'assessment_weight_performance')`
    );
    const stored = {};
    result.rows.forEach((row) => {
        stored[row.key] = row.value;
    });
    const weights = normalizeWeights({
        attendance: stored.assessment_weight_attendance,
        attitude: stored.assessment_weight_attitude,
        performance: stored.assessment_weight_performance
    });
    return validateWeights(weights) ? { ...DEFAULT_WEIGHTS } : weights;
}

function computeFinalScore(attendanceScore, attitudeScore, performanceScore, weights) {
    const finalScore = (attendanceScore * weights.attendance / 100)
        + (attitudeScore * weights.attitude / 100)
        + (performanceScore * weights.performance / 100);
    return Math.round(finalScore * 100) / 100;
}

async function saveAssessmentWeights(weights) {
    await pool.query(
        `INSERT INTO settings (key, value) VALUES
            ('assessment_weight_attendance', $1),
            ('assessment_weight_attitude', $2),
            ('assessment_weight_performance', $3)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
        [String(weights.attendance), String(weights.attitude), String(weights.performance)]
    );
}

async function recalculateAssessmentScores(weights) {
    const rows = await pool.query(
        `SELECT id, attendance_score, attitude_score, performance_score FROM discipline_assessments`
    );
    for (const row of rows.rows) {
        const finalScore = computeFinalScore(
            parseFloat(row.attendance_score) || 0,
            parseFloat(row.attitude_score) || 0,
            parseFloat(row.performance_score) || 0,
            weights
        );
        await pool.query(
            `UPDATE discipline_assessments
             SET final_score = $1, grade = $2, updated_at = CURRENT_TIMESTAMP
             WHERE id = $3`,
            [finalScore, gradeFromScore(finalScore), row.id]
        );
    }
    return rows.rowCount;
}

function countWeekdays(startDate, endDate) {
    const [startYear, startMonth, startDay] = startDate.split('-').map(Number);
    const [endYear, endMonth, endDay] = endDate.split('-').map(Number);
    const cursor = new Date(startYear, startMonth - 1, startDay);
    const end = new Date(endYear, endMonth - 1, endDay);
    let total = 0;
    while (cursor <= end) {
        const day = cursor.getDay();
        if (day !== 0 && day !== 6) total += 1;
        cursor.setDate(cursor.getDate() + 1);
    }
    return total;
}

// Get all assessments (with filters)
router.get('/', authenticateToken, canAssess, async (req, res) => {
    try {
        const { user_id } = req.query;
        let query = `
            SELECT da.*, u.name as employee_name, u.employee_id as emp_id,
                   ed.department, ed.position,
                   assessor.name as assessor_name
            FROM discipline_assessments da
            JOIN users u ON da.user_id = u.id
            LEFT JOIN employee_details ed ON da.user_id = ed.user_id
            LEFT JOIN users assessor ON da.assessed_by = assessor.id
        `;
        const params = [];
        const conditions = [];

        const hasPeriodFilter = req.query.mode || req.query.month || req.query.year
            || req.query.start_month || req.query.start_year || req.query.end_month || req.query.end_year
            || req.query.period_type || req.query.period_month || req.query.period_year;

        if (hasPeriodFilter) {
            const period = parsePeriodInput(req.query);
            if (period.error) {
                return res.status(400).json({ error: period.error });
            }
            params.push(period.startDate, period.endDate);
            conditions.push(`
                make_date(da.period_year, da.period_month, 1) <= $${params.length}::date
                AND (
                    make_date(
                        COALESCE(da.period_end_year, da.period_year),
                        COALESCE(da.period_end_month, da.period_month),
                        1
                    ) + INTERVAL '1 month' - INTERVAL '1 day'
                ) >= $${params.length - 1}::date
            `);
        }
        if (user_id) {
            params.push(parseInt(user_id));
            conditions.push(`da.user_id = $${params.length}`);
        }

        if (conditions.length > 0) {
            query += ` WHERE ${conditions.join(' AND ')}`;
        }

        query += ` ORDER BY da.period_year DESC, da.period_month DESC, da.period_end_year DESC, da.period_end_month DESC, u.name ASC`;

        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (error) {
        console.error('Get assessments error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.get('/weights', authenticateToken, canAssess, async (req, res) => {
    try {
        const weights = await loadAssessmentWeights();
        res.json(weights);
    } catch (error) {
        console.error('Get assessment weights error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

router.put('/weights', authenticateToken, canAssess, async (req, res) => {
    try {
        const weights = normalizeWeights(req.body);
        const error = validateWeights(weights);
        if (error) {
            return res.status(400).json({ error });
        }
        await saveAssessmentWeights(weights);
        const updated = await recalculateAssessmentScores(weights);
        res.json({ ...weights, recalculated: updated });
    } catch (error) {
        console.error('Update assessment weights error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Calculate discipline score automatically from attendance data
router.get('/calculate/:userId', authenticateToken, canAssess, async (req, res) => {
    try {
        const { userId } = req.params;
        const period = parsePeriodInput(req.query);
        if (period.error) {
            return res.status(400).json({ error: period.error });
        }

        const { startDate, endDate } = period;

        // Count total working days (exclude weekends and off days)
        const offDaysResult = await pool.query(
            `SELECT COUNT(*) as count FROM user_off_days WHERE user_id = $1 AND off_date BETWEEN $2 AND $3`,
            [userId, startDate, endDate]
        );
        const offDays = parseInt(offDaysResult.rows[0].count);

        const totalWeekdays = countWeekdays(startDate, endDate);
        const totalWorkingDays = totalWeekdays - offDays;

        // Count present days (days with check_in)
        const presentResult = await pool.query(
            `SELECT COUNT(DISTINCT DATE(recorded_at)) as count 
             FROM attendance_records 
             WHERE user_id = $1 AND type = 'check_in' 
             AND DATE(recorded_at) BETWEEN $2 AND $3`,
            [userId, startDate, endDate]
        );
        const presentDays = parseInt(presentResult.rows[0].count);

        // Count late days (check_in after 09:00)
        const lateResult = await pool.query(
            `SELECT COUNT(DISTINCT DATE(recorded_at)) as count 
             FROM attendance_records 
             WHERE user_id = $1 AND type = 'check_in' 
             AND DATE(recorded_at) BETWEEN $2 AND $3
             AND EXTRACT(HOUR FROM recorded_at) >= 9`,
            [userId, startDate, endDate]
        );
        const lateDays = parseInt(lateResult.rows[0].count);

        // Count approved leave days
        const leaveResult = await pool.query(
            `SELECT COALESCE(SUM(
                LEAST(end_date, $3::date) - GREATEST(start_date, $2::date) + 1
            ), 0) as count
             FROM leave_requests
             WHERE user_id = $1 AND status = 'approved'
             AND start_date <= $3 AND end_date >= $2`,
            [userId, startDate, endDate]
        );
        const leaveDays = parseInt(leaveResult.rows[0].count);

        // Count overtime days
        const overtimeResult = await pool.query(
            `SELECT COUNT(DISTINCT date) as count 
             FROM overtime_records 
             WHERE user_id = $1 AND status = 'approved'
             AND COALESCE(description, '') NOT LIKE 'Lembur otomatis%'
             AND date BETWEEN $2 AND $3`,
            [userId, startDate, endDate]
        );
        const overtimeDays = parseInt(overtimeResult.rows[0].count);

        // Calculate absent days
        const absentDays = Math.max(0, totalWorkingDays - presentDays - leaveDays);

        // Calculate attendance score (0-100)
        // Formula: (present_days / total_working_days) * 100 - (late_days * 2) + (overtime_days * 1)
        let attendanceScore = 0;
        if (totalWorkingDays > 0) {
            attendanceScore = (presentDays / totalWorkingDays) * 100;
            attendanceScore -= lateDays * 2; // Penalty for late
            attendanceScore += overtimeDays * 1; // Bonus for overtime
            attendanceScore = Math.max(0, Math.min(100, attendanceScore));
        }

        // Get user info
        const userResult = await pool.query(
            `SELECT u.name, u.employee_id, ed.department, ed.position
             FROM users u
             LEFT JOIN employee_details ed ON u.id = ed.user_id
             WHERE u.id = $1`,
            [userId]
        );

        res.json({
            user: userResult.rows[0] || {},
            period,
            stats: {
                total_working_days: totalWorkingDays,
                present_days: presentDays,
                late_days: lateDays,
                absent_days: absentDays,
                leave_days: leaveDays,
                overtime_days: overtimeDays,
                attendance_score: Math.round(attendanceScore * 100) / 100
            }
        });
    } catch (error) {
        console.error('Calculate assessment error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Create or update assessment
router.post('/', authenticateToken, canAssess, async (req, res) => {
    try {
        const {
            user_id,
            total_working_days, present_days, late_days, absent_days,
            leave_days, overtime_days, attendance_score,
            attitude_score, performance_score, notes
        } = req.body;

        if (!user_id) {
            return res.status(400).json({ error: 'Karyawan harus dipilih' });
        }

        const period = parsePeriodInput(req.body);
        if (period.error) {
            return res.status(400).json({ error: period.error });
        }

        const weights = await loadAssessmentWeights();
        const attScore = parseFloat(attendance_score) || 0;
        const attdScore = parseFloat(attitude_score) || 0;
        const perfScore = parseFloat(performance_score) || 0;
        const finalScore = computeFinalScore(attScore, attdScore, perfScore, weights);
        const grade = gradeFromScore(finalScore);

        // Upsert
        const result = await pool.query(
            `INSERT INTO discipline_assessments 
             (user_id, period_type, period_month, period_year, period_end_month, period_end_year,
              total_working_days, present_days, late_days,
              absent_days, leave_days, overtime_days, attendance_score, attitude_score,
              performance_score, final_score, grade, notes, assessed_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
             ON CONFLICT (user_id, period_type, period_year, period_month, period_end_year, period_end_month)
             DO UPDATE SET
                total_working_days = EXCLUDED.total_working_days,
                present_days = EXCLUDED.present_days,
                late_days = EXCLUDED.late_days,
                absent_days = EXCLUDED.absent_days,
                leave_days = EXCLUDED.leave_days,
                overtime_days = EXCLUDED.overtime_days,
                attendance_score = EXCLUDED.attendance_score,
                attitude_score = EXCLUDED.attitude_score,
                performance_score = EXCLUDED.performance_score,
                final_score = EXCLUDED.final_score,
                grade = EXCLUDED.grade,
                notes = EXCLUDED.notes,
                assessed_by = EXCLUDED.assessed_by,
                updated_at = CURRENT_TIMESTAMP
             RETURNING *`,
            [user_id, period.period_type, period.period_month, period.period_year,
                period.period_end_month, period.period_end_year, total_working_days || 0,
                present_days || 0, late_days || 0, absent_days || 0,
                leave_days || 0, overtime_days || 0, attScore,
                attdScore, perfScore, finalScore,
                grade, notes || null, req.user.id]
        );

        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error('Create assessment error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Update assessment
router.put('/:id', authenticateToken, canAssess, async (req, res) => {
    try {
        const { id } = req.params;
        const {
            attitude_score, performance_score, attendance_score, notes
        } = req.body;

        const weights = await loadAssessmentWeights();
        const attScore = parseFloat(attendance_score) || 0;
        const attdScore = parseFloat(attitude_score) || 0;
        const perfScore = parseFloat(performance_score) || 0;
        const finalScore = computeFinalScore(attScore, attdScore, perfScore, weights);
        const grade = gradeFromScore(finalScore);

        const result = await pool.query(
            `UPDATE discipline_assessments 
             SET attitude_score = $1, performance_score = $2, attendance_score = $3,
                 final_score = $4, grade = $5, notes = $6, assessed_by = $7,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $8 RETURNING *`,
            [attdScore, perfScore, attScore, finalScore, grade, notes || null, req.user.id, id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Penilaian tidak ditemukan' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error('Update assessment error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Delete assessment
router.delete('/:id', authenticateToken, canAssess, async (req, res) => {
    try {
        const { id } = req.params;
        const result = await pool.query('DELETE FROM discipline_assessments WHERE id = $1 RETURNING *', [id]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Penilaian tidak ditemukan' });
        }

        res.json({ message: 'Penilaian berhasil dihapus' });
    } catch (error) {
        console.error('Delete assessment error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

// Get employees list for assessment dropdown
router.get('/employees', authenticateToken, canAssess, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT u.id, u.name, u.employee_id,
                    COALESCE(ed.department, '') AS department,
                    COALESCE(ed.division, '') AS division,
                    COALESCE(ed.position, '') AS position
             FROM users u
             LEFT JOIN LATERAL (
                SELECT department, division, position
                FROM employee_details
                WHERE user_id = u.id
                ORDER BY id DESC
                LIMIT 1
             ) ed ON true
             WHERE u.role NOT IN ('admin', 'super_admin', 'superadmin', 'kiosk', 'driver_activity')
               AND COALESCE(u.is_active, true) = true
             ORDER BY u.name`
        );
        res.json(result.rows);
    } catch (error) {
        console.error('Get employees error:', error);
        res.status(500).json({ error: 'Terjadi kesalahan server' });
    }
});

module.exports = router;
