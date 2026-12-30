import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SettingsProvider, useSettings } from './context/SettingsContext';
import Sidebar from './components/Sidebar';
import NotificationBell from './components/NotificationBell';
import Icon from './components/Icon';
import { useLiveLocationShare } from './hooks/useLiveLocationShare';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Attendance from './pages/Attendance';
import History from './pages/History';
import HistoryDetail from './pages/HistoryDetail';
import AdminLocations from './pages/AdminLocations';
import AdminUsers from './pages/AdminUsers';
import AdminReports from './pages/AdminReports';
import AdminContractReport from './pages/AdminContractReport';
import AdminOvertimeReport from './pages/AdminOvertimeReport';
import AdminStatutoryReport from './pages/AdminStatutoryReport';
import AdminFaceRegistration from './pages/AdminFaceRegistration';
import Leaves from './pages/Leaves';
import AdminLeaves from './pages/AdminLeaves';
import AdminAnnouncements from './pages/AdminAnnouncements';
import AdminSettings from './pages/AdminSettings';
import ChangePassword from './pages/ChangePassword';
import OffDays from './pages/OffDays';
import AdminEmployees from './pages/AdminEmployees';
import ManualAttendance from './pages/ManualAttendance';
import AdminManualAttendance from './pages/AdminManualAttendance';
import AdminRoles from './pages/AdminRoles';

import AdminLoans from './pages/AdminLoans';
import AdminPayroll from './pages/AdminPayroll';
import AdminTuang from './pages/AdminTuang';
import AdminAssessments from './pages/AdminAssessments';
import AdminRecruitment from './pages/AdminRecruitment';
import AdminWorkSchedule from './pages/AdminWorkSchedule';
import EmployeeSchedule from './pages/EmployeeSchedule';
import AdminDepartments from './pages/AdminDepartments';
import AdminPositions from './pages/AdminPositions';
import AdminEmploymentStatuses from './pages/AdminEmploymentStatuses';
import AdminDivisions from './pages/AdminDivisions';
import AdminVehicleTypes from './pages/AdminVehicleTypes';
import AdminDriverSalaryRates from './pages/AdminDriverSalaryRates';
import ManagerApprovals from './pages/ManagerApprovals';
import Overtime from './pages/Overtime';
import AdminDriverActivities from './pages/AdminDriverActivities';
import DriverActivityMobile from './pages/DriverActivityMobile';
import DriverActivityReport from './pages/DriverActivityReport';
import DriverTracking from './pages/DriverTracking';
import AdminDriverTracking from './pages/AdminDriverTracking';
import AdminTrackingReport from './pages/AdminTrackingReport';
import LicenseSettings from './pages/LicenseSettings';
import AdminAssets from './pages/AdminAssets';
import AdminCustomers from './pages/AdminCustomers';
import Kiosk from './pages/Kiosk';
import DailyWorkReport from './pages/DailyWorkReport';
import AdminDailyWorkReport from './pages/AdminDailyWorkReport';
import AdminOrganization from './pages/AdminOrganization';
import LeaveApprovals from './pages/LeaveApprovals';

function ProtectedRoute({ children, adminOnly = false, managerOrAdmin = false, permission = null, anyPermission = null, allowSupervisor = false, driverFeature = false, trackingFeature = false }) {
    const { user, loading, hasPermission, restrictedHomePath } = useAuth();
    const { loading: settingsLoading, driverVehicleEnabled, visitTrackingEnabled } = useSettings();
    const location = useLocation();

    if (loading || ((driverFeature || trackingFeature) && settingsLoading)) {
        return (
            <div className="loading-overlay">
                <div className="loading-spinner" />
            </div>
        );
    }

    if (!user) {
        return <Navigate to="/login" replace />;
    }

    const homePath = restrictedHomePath();
    if (homePath && location.pathname !== homePath) {
        return <Navigate to={homePath} replace />;
    }

    const isAdmin = user.role === 'admin' || user.role === 'super_admin' || user.role === 'superadmin';

    if (adminOnly && !isAdmin) {
        return <Navigate to="/" replace />;
    }

    const managerAccess = isAdmin || user.role === 'manager';
    const gated = !!(permission || anyPermission || allowSupervisor || managerOrAdmin);
    const hasAccess =
        (permission && hasPermission(permission)) ||
        (anyPermission && anyPermission.some((p) => hasPermission(p))) ||
        (allowSupervisor && !!user.is_supervisor) ||
        (managerOrAdmin && managerAccess);

    if (gated && !hasAccess) {
        return <Navigate to="/" replace />;
    }

    if (driverFeature && !driverVehicleEnabled) {
        return <Navigate to="/" replace />;
    }

    if (trackingFeature && !visitTrackingEnabled) {
        return <Navigate to="/" replace />;
    }

    return children;
}

function AppLayout({ children }) {
    const { user } = useAuth();
    const { visitTrackingEnabled } = useSettings();
    const navigate = useNavigate();
    const location = useLocation();
    const [sidebarOpen, setSidebarOpen] = useState(false);
    useLiveLocationShare(visitTrackingEnabled ? user : null);

    useEffect(() => {
        setSidebarOpen(false);
    }, [location.pathname]);

    useEffect(() => {
        if (!sidebarOpen) return undefined;
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = previous;
        };
    }, [sidebarOpen]);

    return (
        <div className={`app-container${sidebarOpen ? ' sidebar-open' : ''}`}>
            <button
                type="button"
                className="mobile-menu-btn"
                onClick={() => setSidebarOpen((open) => !open)}
                aria-label={sidebarOpen ? 'Tutup menu' : 'Buka menu'}
            >
                {sidebarOpen ? <Icon name="X" size={22} /> : <Icon name="Menu" size={22} />}
            </button>
            {sidebarOpen && (
                <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />
            )}
            <Sidebar isOpen={sidebarOpen} onNavigate={() => setSidebarOpen(false)} />
            <main className="main-content">
                <header className="app-topbar">
                    <div className="app-topbar-actions">
                        <NotificationBell />
                        <button
                            type="button"
                            className="app-userchip"
                            title={user?.name || 'Profil'}
                            onClick={() => navigate('/change-password')}
                        >
                            {user?.photo ? (
                                <img
                                    src={user.photo}
                                    alt=""
                                    className="sidebar-user-avatar"
                                    style={{ width: 32, height: 32, objectFit: 'cover', padding: 0 }}
                                />
                            ) : (
                                <div className="sidebar-user-avatar" style={{ width: 32, height: 32, fontSize: 14 }}>
                                    {user?.name?.charAt(0) || '?'}
                                </div>
                            )}
                            <span className="app-userchip-meta">
                                <span className="app-userchip-name">{user?.name || 'Pengguna'}</span>
                                <span className="app-userchip-role">{user?.role?.replaceAll('_', ' ') || 'karyawan'}</span>
                            </span>
                        </button>
                    </div>
                </header>
                <div className="app-page">
                    {children}
                </div>
            </main>
        </div>
    );
}

import Careers from './pages/Careers';

function AppRoutes() {
    const { user, loading } = useAuth();

    if (loading) {
        return (
            <div className="loading-overlay">
                <div className="loading-spinner" />
            </div>
        );
    }

    return (
        <Routes>
            <Route path="/careers" element={<Careers />} />

            <Route
                path="/login"
                element={user ? <Navigate to="/" replace /> : <Login />}
            />

            <Route
                path="/"
                element={
                    <ProtectedRoute>
                        <AppLayout>
                            <Dashboard />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/attendance"
                element={
                    <ProtectedRoute>
                        <AppLayout>
                            <Attendance />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/history"
                element={
                    <ProtectedRoute>
                        <AppLayout>
                            <History />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/history/:id"
                element={
                    <ProtectedRoute>
                        <AppLayout>
                            <HistoryDetail />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/change-password"
                element={
                    <ProtectedRoute>
                        <AppLayout>
                            <ChangePassword />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/off-days"
                element={
                    <ProtectedRoute permission="admin.off_days">
                        <AppLayout>
                            <OffDays />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/locations"
                element={
                    <ProtectedRoute permission="admin.locations">
                        <AppLayout>
                            <AdminLocations />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/users"
                element={
                    <ProtectedRoute permission="admin.users">
                        <AppLayout>
                            <AdminUsers />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/roles"
                element={
                    <ProtectedRoute permission="admin.roles">
                        <AppLayout>
                            <AdminRoles />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/reports"
                element={
                    <ProtectedRoute permission="admin.reports" managerOrAdmin>
                        <AppLayout>
                            <AdminReports />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/contract-report"
                element={
                    <ProtectedRoute permission="admin.reports" managerOrAdmin>
                        <AppLayout>
                            <AdminContractReport />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/overtime-report"
                element={
                    <ProtectedRoute permission="admin.reports" managerOrAdmin>
                        <AppLayout>
                            <AdminOvertimeReport />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/loan-report"
                element={
                    <ProtectedRoute permission="admin.reports" managerOrAdmin>
                        <AppLayout>
                            <AdminStatutoryReport kind="loans" />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/bpjs-report"
                element={
                    <ProtectedRoute permission="admin.reports" managerOrAdmin>
                        <AppLayout>
                            <AdminStatutoryReport kind="bpjs" />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/pph-report"
                element={
                    <ProtectedRoute permission="admin.reports" managerOrAdmin>
                        <AppLayout>
                            <AdminStatutoryReport kind="pph" />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/face-registration"
                element={
                    <ProtectedRoute permission="admin.face_registration">
                        <AppLayout>
                            <AdminFaceRegistration />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/leaves"
                element={
                    <ProtectedRoute>
                        <AppLayout>
                            <Leaves />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/overtime"
                element={
                    <ProtectedRoute>
                        <AppLayout>
                            <Overtime />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/daily-work-report"
                element={
                    <ProtectedRoute>
                        <AppLayout>
                            <DailyWorkReport />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/manual-attendance"
                element={
                    <ProtectedRoute>
                        <AppLayout>
                            <ManualAttendance />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/schedule"
                element={
                    <ProtectedRoute>
                        <AppLayout>
                            <EmployeeSchedule />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/leaves"
                element={
                    <ProtectedRoute permission="admin.leaves">
                        <AppLayout>
                            <AdminLeaves />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/leave-approvals"
                element={
                    <ProtectedRoute allowSupervisor anyPermission={['admin.leaves', 'manager.leave_approvals']}>
                        <AppLayout>
                            <LeaveApprovals />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/manual-attendance"
                element={
                    <ProtectedRoute permission="admin.manual_attendance">
                        <AppLayout>
                            <AdminManualAttendance />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/approvals"
                element={
                    <ProtectedRoute managerOrAdmin anyPermission={['manager.approvals']}>
                        <AppLayout>
                            <ManagerApprovals />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/announcements"
                element={
                    <ProtectedRoute permission="admin.announcements">
                        <AppLayout>
                            <AdminAnnouncements />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/settings"
                element={
                    <ProtectedRoute permission="admin.settings">
                        <AppLayout>
                            <AdminSettings />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/license"
                element={
                    <ProtectedRoute permission="admin.license">
                        <AppLayout>
                            <LicenseSettings />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/employees"
                element={
                    <ProtectedRoute permission="admin.employees">
                        <AppLayout>
                            <AdminEmployees />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/organization"
                element={
                    <ProtectedRoute anyPermission={['admin.employees', 'admin.organization']}>
                        <AppLayout>
                            <AdminOrganization />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />



            <Route
                path="/admin/loans"
                element={
                    <ProtectedRoute permission="admin.loans">
                        <AppLayout>
                            <AdminLoans />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/tuang"
                element={
                    <ProtectedRoute permission="manager.tuang">
                        <AppLayout>
                            <AdminTuang />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/payroll"
                element={
                    <ProtectedRoute permission="admin.payroll">
                        <AppLayout>
                            <AdminPayroll />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/assessments"
                element={
                    <ProtectedRoute permission="admin.assessments">
                        <AppLayout>
                            <AdminAssessments />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/recruitment"
                element={
                    <ProtectedRoute permission="admin.recruitment">
                        <AppLayout>
                            <AdminRecruitment />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/work-schedule"
                element={
                    <ProtectedRoute permission="admin.work_schedule">
                        <AppLayout>
                            <AdminWorkSchedule />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/departments"
                element={
                    <ProtectedRoute permission="admin.departments">
                        <AppLayout>
                            <AdminDepartments />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/positions"
                element={
                    <ProtectedRoute permission="admin.positions">
                        <AppLayout>
                            <AdminPositions />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/employment-statuses"
                element={
                    <ProtectedRoute permission="admin.employment_statuses">
                        <AppLayout>
                            <AdminEmploymentStatuses />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/divisions"
                element={
                    <ProtectedRoute permission="admin.divisions">
                        <AppLayout>
                            <AdminDivisions />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/driver-salary-rates"
                element={
                    <ProtectedRoute permission="admin.driver_salary_rates" driverFeature>
                        <AppLayout>
                            <AdminDriverSalaryRates />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/vehicle-types"
                element={
                    <ProtectedRoute permission="admin.vehicle_types" driverFeature>
                        <AppLayout>
                            <AdminVehicleTypes />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route path="/admin/driver-vehicles" element={<Navigate to="/admin/driver-activities" replace />} />

            <Route
                path="/driver-activity"
                element={
                    <ProtectedRoute permission="admin.driver_activities" driverFeature>
                        <AppLayout>
                            <DriverActivityMobile />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/driver-activities"
                element={
                    <ProtectedRoute permission="admin.driver_activities" driverFeature>
                        <AppLayout>
                            <AdminDriverActivities />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/driver-activity-report"
                element={
                    <ProtectedRoute permission="admin.driver_activities">
                        <AppLayout>
                            <DriverActivityReport />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/driver-tracking"
                element={
                    <ProtectedRoute trackingFeature>
                        <AppLayout>
                            <DriverTracking />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/driver-tracking"
                element={
                    <ProtectedRoute permission="admin.driver_tracking" trackingFeature>
                        <AppLayout>
                            <AdminDriverTracking />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/tracking-report"
                element={
                    <ProtectedRoute permission="admin.driver_tracking" trackingFeature>
                        <AppLayout>
                            <AdminTrackingReport />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/assets"
                element={
                    <ProtectedRoute permission="admin.assets">
                        <AppLayout>
                            <AdminAssets />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/customers"
                element={
                    <ProtectedRoute permission="admin.customers" trackingFeature>
                        <AppLayout>
                            <AdminCustomers />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route
                path="/kiosk"
                element={
                    <ProtectedRoute permission="admin.kiosk">
                        <Kiosk />
                    </ProtectedRoute>
                }
            />

            <Route
                path="/admin/daily-work-report"
                element={
                    <ProtectedRoute>
                        <AppLayout>
                            <AdminDailyWorkReport />
                        </AppLayout>
                    </ProtectedRoute>
                }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
    );
}

export default function App() {
    return (
        <BrowserRouter>
            <SettingsProvider>
                <AuthProvider>
                    <AppRoutes />
                </AuthProvider>
            </SettingsProvider>
        </BrowserRouter>
    );
}
