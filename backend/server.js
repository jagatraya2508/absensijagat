require('dotenv').config();
const { applyAppTimezone } = require('./utils/appTime');
applyAppTimezone();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { pool, ensurePrerequisiteUniques, ensureWorkScheduleSchema, ensurePayrollPeriodSchema, ensureAssessmentPeriodSchema, ensureAppTimezone } = require('./db');
const { ensureOrgApprovalSchema } = require('./utils/leaveApproval');
const { ensureNotificationSchema } = require('./utils/notifications');
const { ensureSystemRoles } = require('./utils/systemRoles');

// Import routes
const authRoutes = require('./routes/auth');
const attendanceRoutes = require('./routes/attendance');
const locationsRoutes = require('./routes/locations');
const reportsRoutes = require('./routes/reports');
const leavesRoutes = require('./routes/leaves');
const faceRoutes = require('./routes/face');
const announcementsRoutes = require('./routes/announcements');
const settingsRoutes = require('./routes/settings');
const licenseRoutes = require('./routes/license');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Create uploads directory if not exists
const uploadsDir = path.join(__dirname, 'uploads/attendance');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

// Serve static files (uploaded photos)
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/locations', locationsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/reports', require('./routes/statutoryReports'));
app.use('/api/leaves', leavesRoutes);
app.use('/api/face', faceRoutes);
app.use('/api/announcements', announcementsRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/license', licenseRoutes);
app.use('/api/departments', require('./routes/departments'));
app.use('/api/positions', require('./routes/positions'));
app.use('/api/employment-statuses', require('./routes/employmentStatuses'));
app.use('/api/divisions', require('./routes/divisions'));
app.use('/api/schedule', require('./routes/schedule'));
app.use('/api/off-days', require('./routes/offDays'));
app.use('/api/employees', require('./routes/employees'));
app.use('/api/overtime', require('./routes/overtime'));
app.use('/api/loans', require('./routes/loans'));
app.use('/api/payroll', require('./routes/payroll'));
app.use('/api/tuang', require('./routes/tuang'));
app.use('/api/assessments', require('./routes/assessments'));
app.use('/api/recruitment', require('./routes/recruitment'));
app.use('/api/work-schedules', require('./routes/workSchedules'));
app.use('/api/shift-change-requests', require('./routes/shiftChangeRequests'));
const { requireDriverVehicleFeatures } = require('./utils/driverFeatures');
app.use('/api/driver-activities', require('./routes/driverActivities'));
const { requireVisitTracking } = require('./utils/visitTracking');
app.use('/api/driver-tracking', requireVisitTracking, require('./routes/driverTracking'));
app.use('/api/customers', requireVisitTracking, require('./routes/customers'));
app.use('/api/assets', require('./routes/assets'));
app.use('/api/vehicle-types', requireDriverVehicleFeatures, require('./routes/vehicleTypes'));
app.use('/api/driver-salary-rates', requireDriverVehicleFeatures, require('./routes/driverSalaryRates'));
app.use('/api/calendar', require('./routes/calendar'));
app.use('/api/manual-attendances', require('./routes/manual_attendances'));
app.use('/api/roles', require('./routes/roles'));
app.use('/api/daily-work-reports', require('./routes/dailyWorkReports'));
app.use('/api/backup', require('./routes/backup'));
app.use('/api/organization', require('./routes/organization'));
app.use('/api/notifications', require('./routes/notifications'));

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Initialize database tables
async function initDatabase() {
    try {
        await ensurePrerequisiteUniques();
        const schemaPath = path.join(__dirname, 'db/schema.sql');
        const schema = fs.readFileSync(schemaPath, 'utf8');
        await pool.query(schema);
        await ensureAppTimezone();
        await pool.query(`
          INSERT INTO settings (key, value) VALUES ('holiday_overtime_enabled', 'false')
          ON CONFLICT (key) DO UPDATE SET value = 'false', updated_at = CURRENT_TIMESTAMP
        `);
        await pool.query(`
          INSERT INTO settings (key, value) VALUES ('driver_vehicle_features_enabled', 'true')
          ON CONFLICT (key) DO NOTHING
        `);
        await pool.query(`
          INSERT INTO settings (key, value) VALUES ('visit_tracking_enabled', 'true')
          ON CONFLICT (key) DO NOTHING
        `);
        await pool.query(`
          INSERT INTO settings (key, value) VALUES ('visit_tracking_mode', 'detail')
          ON CONFLICT (key) DO NOTHING
        `);
        await ensureOrgApprovalSchema(pool);
        await ensureNotificationSchema(pool);
        await ensureSystemRoles(pool);
        console.log('Database initialized successfully');
    } catch (error) {
        console.error('Error initializing database:', error);
    }
    try {
        await ensureWorkScheduleSchema();
        await ensurePayrollPeriodSchema();
        await ensureAssessmentPeriodSchema();
        console.log('Work schedule schema ready');
    } catch (error) {
        console.error('Error patching work schedule schema:', error);
    }
}

// Error handler middleware
app.use((err, req, res, next) => {
    console.error('SERVER ERROR:', err);
    res.status(err.status || 500).json({
        error: err.message || 'Terjadi kesalahan server internal'
    });
});

// Start server
const server = app.listen(PORT, '0.0.0.0', async () => {
    console.log(`Server running on http://127.0.0.1:${PORT}`);
    await initDatabase();
});
server.timeout = 15 * 60 * 1000;
server.requestTimeout = 15 * 60 * 1000;
server.headersTimeout = 16 * 60 * 1000;

module.exports = app;
