import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { attendanceAPI, announcementsAPI, scheduleAPI } from '../utils/api';
import { formatClockWib, formatDateWib, toYmdWib } from '../utils/appTime';
import ImageModal from '../components/ImageModal';
import Icon from '../components/Icon';
import WorkforceInsights from '../components/WorkforceInsights';

function toLocalDate(value) {
    const ymd = toYmdWib(value);
    const [year, month, day] = ymd.split('-').map(Number);
    return new Date(year, (month || 1) - 1, day || 1);
}

function formatDateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function isWeekend(date) {
    const day = date.getDay();
    return day === 0 || day === 6;
}

function lastWorkdayKeys(anchorDate, count = 5) {
    const keys = [];
    const cursor = toLocalDate(anchorDate);
    keys.push(formatDateKey(cursor));
    cursor.setDate(cursor.getDate() - 1);
    while (keys.length < count) {
        if (!isWeekend(cursor)) keys.push(formatDateKey(cursor));
        cursor.setDate(cursor.getDate() - 1);
    }
    return keys;
}

function buildDashboardHistory(records) {
    if (!Array.isArray(records) || records.length === 0) return [];

    const workRecords = records.filter((r) => r?.recorded_at && (r.type === 'check_in' || r.type === 'check_out'));
    const anchorSource = workRecords.length > 0 ? workRecords : records.filter((r) => r?.recorded_at);
    if (anchorSource.length === 0) return [];

    const lastWork = anchorSource.reduce((latest, record) => {
        const time = new Date(record.recorded_at);
        return time > latest ? time : latest;
    }, new Date(0));

    const workdayKeys = lastWorkdayKeys(lastWork, 5);
    const allowed = new Set(workdayKeys);
    const byDate = {};

    for (const record of records) {
        if (!record?.recorded_at) continue;
        const key = formatDateKey(toLocalDate(record.recorded_at));
        if (!allowed.has(key)) continue;
        if (!byDate[key]) byDate[key] = [];
        byDate[key].push(record);
    }

    return workdayKeys
        .filter((key) => byDate[key])
        .map((dateKey) => {
            const dayRecords = byDate[dateKey].sort((a, b) => new Date(a.recorded_at) - new Date(b.recorded_at));
            const checkIns = dayRecords.filter((r) => r.type === 'check_in');
            const checkOuts = dayRecords.filter((r) => r.type === 'check_out');
            return {
                dateKey,
                date: dayRecords[0].recorded_at,
                checkIn: checkIns[0] || null,
                checkOut: checkOuts[checkOuts.length - 1] || null,
                specials: dayRecords.filter((r) => r.type !== 'check_in' && r.type !== 'check_out')
            };
        })
        .filter((day) => day.checkIn || day.checkOut || day.specials.length > 0);
}

function MenuIcon({ name, className }) {
    return (
        <div className={`menu-icon ${className}`}>
            <Icon name={name} size={22} />
        </div>
    );
}


export default function Dashboard() {
    const { user, hasPermission, logout } = useAuth();
    const { settings, driverVehicleEnabled, visitTrackingEnabled } = useSettings();
    const navigate = useNavigate();
    const [todayStatus, setTodayStatus] = useState(null);
    const [history, setHistory] = useState([]);
    const [announcements, setAnnouncements] = useState([]);
    const [loading, setLoading] = useState(true);

    // Image Modal State
    const [selectedImg, setSelectedImg] = useState({ src: '', caption: '', isOpen: false });

    useEffect(() => {
        fetchData();
    }, [user?.id]);

    async function fetchData() {
        try {
            const historyParams = { limit: 60 };
            if (user?.id) historyParams.user_id = user.id;
            const [statusData, historyData, announcementsData] = await Promise.all([
                attendanceAPI.getToday(),
                attendanceAPI.getHistory(historyParams),
                announcementsAPI.getActive()
            ]);
            setTodayStatus(statusData);
            setHistory(historyData);
            setAnnouncements(announcementsData);
        } catch (error) {
            console.error('Failed to fetch data:', error);
        } finally {
            setLoading(false);
        }
    }

    function formatTime(dateString) {
        return formatClockWib(dateString);
    }

    function formatDate(dateString) {
        return formatDateWib(dateString, {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
    }

    const dashboardHistory = buildDashboardHistory(history);

    if (loading) {
        return (
            <div className="loading-overlay" style={{ position: 'relative', minHeight: '50vh' }}>
                <div className="loading-spinner" />
            </div>
        );
    }

    const today = new Date().toLocaleDateString('id-ID', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });


    return (
        <div>
            <div className="page-header">
                <h1 className="page-title">Selamat datang, {user?.name?.split(' ')[0]}</h1>
                <p className="page-subtitle">{today}</p>
            </div>

            {hasPermission('admin.employees') && <WorkforceInsights />}

            {/* Status Absensi Hari Ini */}
            <div className="grid grid-2 mb-4">
                <div className="card status-card">
                    <div className={`status-card-icon ${todayStatus?.checked_in ? 'success' : 'warning'}`}>
                        {todayStatus?.checked_in ? <Icon name="Check" size={22} /> : <Icon name="Circle" size={22} />}
                    </div>
                    <div className="status-card-content">
                        <h3>Check-in</h3>
                        <p>{todayStatus?.check_in ? formatTime(todayStatus.check_in.recorded_at) : 'Belum'}</p>
                    </div>
                </div>

                <div className="card status-card">
                    <div className={`status-card-icon ${todayStatus?.checked_out ? 'success' : 'warning'}`}>
                        {todayStatus?.checked_out ? <Icon name="Check" size={22} /> : <Icon name="Circle" size={22} />}
                    </div>
                    <div className="status-card-content">
                        <h3>Check-out</h3>
                        <p>{todayStatus?.check_out ? formatTime(todayStatus.check_out.recorded_at) : 'Belum'}</p>
                    </div>
                </div>
            </div>

            {/* Attendance Buttons - Compact & Side by Side */}
            {(todayStatus?.is_holiday || todayStatus?.is_off_day) && (
                <div
                    style={{
                        background: 'rgba(99, 102, 241, 0.15)',
                        border: '1px solid rgba(99, 102, 241, 0.4)',
                        borderRadius: 'var(--radius-lg)',
                        padding: '1rem 1.25rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                        marginBottom: '1rem'
                    }}
                >
                    <span style={{ fontSize: '1.8rem' }}><Icon name="Palmtree" size={16} inline /></span>
                    <div>
                        <div style={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--theme-primary)' }}>
                            Hari Ini Libur{todayStatus?.holiday_name ? ` · ${todayStatus.holiday_name}` : ''}
                        </div>
                        <div style={{ fontSize: '0.85rem', color: 'var(--gray-700)' }}>
                            Absensi tetap bisa dilakukan. Lembur hanya terhitung jika ada pengajuan yang disetujui.
                        </div>
                    </div>
                </div>
            )}
            <div className="attendance-action-grid gap-3 mb-4">
                <Link
                    to="/attendance?type=check-in"
                    className={`btn-attendance-compact ${todayStatus?.checked_in ? 'disabled' : 'primary'}`}
                    style={{ pointerEvents: todayStatus?.checked_in ? 'none' : 'auto' }}
                >
                    <div className="icon-wrapper">
                        <span className="icon"><Icon name="Download" size={16} inline /></span>
                    </div>
                    <div className="text-wrapper">
                        <span className="label">Check-in</span>
                        <span className="sub-label">{todayStatus?.checked_in ? 'Sudah Absen' : 'Masuk Kerja'}</span>
                    </div>
                    {todayStatus?.checked_in && <div className="status-badge"><Icon name="Check" size={16} inline /></div>}
                </Link>

                <Link
                    to="/attendance?type=check-out"
                    className={`btn-attendance-compact ${(!todayStatus?.checked_in || todayStatus?.checked_out) ? 'disabled' : 'danger'}`}
                    style={{ pointerEvents: (!todayStatus?.checked_in || todayStatus?.checked_out) ? 'none' : 'auto' }}
                >
                    <div className="icon-wrapper">
                        <span className="icon"><Icon name="Upload" size={16} inline /></span>
                    </div>
                    <div className="text-wrapper">
                        <span className="label">Check-out</span>
                        <span className="sub-label">{todayStatus?.checked_out ? 'Sudah Absen' : 'Pulang Kerja'}</span>
                    </div>
                    {todayStatus?.checked_out && <div className="status-badge"><Icon name="Check" size={16} inline /></div>}
                </Link>
            </div>

            {/* Riwayat Absensi Terbaru — 5 hari kerja dari tanggal kerja terakhir */}
            {dashboardHistory.length > 0 && (
                <div className="card mb-4">
                    <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                        <h2 className="card-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <Icon name="History" size={18} /> Riwayat Absensi
                        </h2>
                        <Link to="/history" className="btn btn-outline" style={{ width: 'auto', padding: '0.4rem 0.85rem', fontSize: '0.8rem' }}>
                            Lihat Semua
                        </Link>
                    </div>
                    <div className="dashboard-history-list">
                        {dashboardHistory.map((day) => (
                            <div key={day.dateKey} className="dashboard-history-day">
                                <div className="dashboard-history-date">{formatDate(day.date)}</div>
                                {day.specials.map((record) => (
                                    <div key={record.id} className="dashboard-history-special">
                                        <span className={`badge ${record.type === 'leave' ? 'badge-primary' : 'badge-secondary'}`}>
                                            {record.type === 'leave' ? 'Izin' : record.type === 'off_day' ? 'Libur' : record.type}
                                        </span>
                                    </div>
                                ))}
                                {(day.checkIn || day.checkOut) && (
                                    <div className="history-io-pair dashboard-history-pair">
                                        <div className={`history-io-slot dashboard-history-slot ${day.checkIn ? 'is-in' : 'is-empty'}`}>
                                            {day.checkIn ? (
                                                <>
                                                    <span className="badge badge-primary">Masuk</span>
                                                    <span className="history-io-time">{formatTime(day.checkIn.recorded_at)}</span>
                                                </>
                                            ) : (
                                                <span>Belum absen masuk</span>
                                            )}
                                        </div>
                                        <div className={`history-io-slot dashboard-history-slot ${day.checkOut ? 'is-out' : 'is-empty'}`}>
                                            {day.checkOut ? (
                                                <>
                                                    <span className="badge badge-warning">Pulang</span>
                                                    <span className="history-io-time">{formatTime(day.checkOut.recorded_at)}</span>
                                                </>
                                            ) : (
                                                <span>Belum absen pulang</span>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Announcements */}
            {announcements.length > 0 && (
                <div className="mb-4">
                    <div style={{ marginBottom: '0.75rem' }}>
                        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--theme-primary)', margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                            <Icon name="Megaphone" size={18} /> Pengumuman
                        </h2>
                    </div>
                    {announcements.map(item => (
                        <div key={item.id} className="card-glass mb-3" style={{
                            background: 'linear-gradient(to right, rgba(59, 130, 246, 0.1), rgba(37, 99, 235, 0.05))',
                            borderLeft: '4px solid var(--primary-500)',
                            padding: '1rem 1.5rem',
                            position: 'relative',
                            overflow: 'hidden'
                        }}>
                            <div style={{ position: 'absolute', top: 8, right: 8, opacity: 0.08 }}>
                                <Icon name="Megaphone" size={72} />
                            </div>
                            <div className="d-flex align-items-center gap-3 mb-2">
                                <div style={{
                                    background: 'var(--primary-500)',
                                    color: 'white',
                                    width: 32,
                                    height: 32,
                                    borderRadius: '50%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}>
                                    <Icon name="Megaphone" size={16} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'var(--theme-primary)' }}>
                                        {item.title}
                                    </h3>
                                    <span style={{ fontSize: '0.75rem', color: 'var(--gray-600)' }}>
                                        {formatDate(item.created_at)}
                                    </span>
                                </div>
                            </div>
                            <div style={{ paddingLeft: '3.25rem' }}>
                                <p style={{ margin: 0, whiteSpace: 'pre-line', color: 'var(--gray-800)', lineHeight: '1.6' }}>
                                    {item.content}
                                </p>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Quick Actions & Menus (Talenta Style) */}
            <div className="mb-4">
                {/* ===== MENU KARYAWAN ===== */}
                <div className="menu-grid">
                    <Link to="/attendance" className="menu-item">
                        <MenuIcon name="Camera" className="bg-blue-100 text-blue-600" />
                        <span className="menu-label">Absensi</span>
                    </Link>
                    {/* Kiosk Mode */}
                    {hasPermission('admin.kiosk') && (
                        <Link to="/kiosk" className="menu-item">
                            <MenuIcon name="Monitor" className="bg-blue-100 text-blue-600" />
                            <span className="menu-label">Mode Kiosk</span>
                        </Link>
                    )}
                    {driverVehicleEnabled && hasPermission('admin.driver_activities') && (
                        <Link to="/driver-activity" className="menu-item">
                            <MenuIcon name="Truck" className="bg-orange-100 text-orange-600" />
                            <span className="menu-label">Catat Driver</span>
                        </Link>
                    )}
                    <Link to="/history" className="menu-item">
                        <MenuIcon name="History" className="bg-cyan-100 text-cyan-600" />
                        <span className="menu-label">Riwayat</span>
                    </Link>
                    <Link to="/schedule" className="menu-item">
                        <MenuIcon name="Calendar" className="bg-purple-100 text-purple-600" />
                        <span className="menu-label">Kalender</span>
                    </Link>
                    {/* Tracking - sesuai tugas yang diaktifkan */}
                    {visitTrackingEnabled && (user?.use_tracking || user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'superadmin') && (
                        <Link to="/driver-tracking" className="menu-item">
                            <MenuIcon name="MapPin" className="bg-teal-100 text-teal-600" />
                            <span className="menu-label">Tracking</span>
                        </Link>
                    )}

                    {hasPermission('admin.assets') && (
                        <Link to="/admin/assets" className="menu-item">
                            <MenuIcon name="Package" className="bg-slate-100 text-slate-600" />
                            <span className="menu-label">Manajemen Aset</span>
                        </Link>
                    )}

                    <Link to="/change-password" className="menu-item">
                        <MenuIcon name="KeyRound" className="bg-slate-100 text-slate-600" />
                        <span className="menu-label">Ubah Password</span>
                    </Link>

                    {/* Logout button for mobile */}
                    <button
                        className="menu-item"
                        onClick={() => { logout(); navigate('/login'); }}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', width: '100%' }}
                    >
                        <MenuIcon name="LogOut" className="bg-red-100 text-red-600" />
                        <span className="menu-label">Logout</span>
                    </button>
                </div>

                <div className="dashboard-section-header">
                    <span className="dashboard-section-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                        <Icon name="ClipboardList" size={16} /> Pengajuan
                    </span>
                    <span className="dashboard-section-line" />
                </div>
                <div className="menu-grid mb-4">
                    <Link to="/overtime" className="menu-item">
                        <MenuIcon name="Clock" className="bg-orange-100 text-orange-600" />
                        <span className="menu-label">Lembur</span>
                    </Link>
                    <Link to="/manual-attendance" className="menu-item">
                        <MenuIcon name="ClipboardPen" className="bg-amber-100 text-amber-600" />
                        <span className="menu-label">Absen</span>
                    </Link>
                    <Link to="/leaves" className="menu-item">
                        <MenuIcon name="FileText" className="bg-green-100 text-green-600" />
                        <span className="menu-label">Izin & Cuti</span>
                    </Link>
                </div>

                {/* ===== MENU MANAGER ===== */}
                {(user?.role === 'manager' || hasPermission('manager.approvals') || hasPermission('manager.leave_approvals') || hasPermission('manager.tuang') || user?.is_supervisor || hasPermission('admin.leaves') || hasPermission('admin.work_schedule') || hasPermission('admin.manual_attendance') || hasPermission('admin.off_days') || hasPermission('admin.announcements') || hasPermission('admin.driver_activities') || hasPermission('admin.driver_tracking') || hasPermission('admin.loans') || hasPermission('admin.payroll') || hasPermission('admin.assessments') || hasPermission('admin.recruitment') || hasPermission('admin.assets') || hasPermission('admin.reports') || hasPermission('admin.daily_work_report')) && (
                    <>
                        <div className="dashboard-section-header">
                            <span className="dashboard-section-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                                <Icon name="CheckCircle2" size={16} /> Task Pimpinan
                            </span>
                            <span className="dashboard-section-line" />
                        </div>
                        <div className="menu-grid">
                            {((driverVehicleEnabled && hasPermission('admin.driver_activities')) || (visitTrackingEnabled && hasPermission('admin.driver_tracking'))) && (
                                <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: 'var(--gray-600)', fontSize: '0.85rem' }}>
                                    <Icon name="Car" size={16} /> {driverVehicleEnabled ? 'Supir & Kendaraan' : 'Tracking Kunjungan'}
                                </div>
                            )}
                            {driverVehicleEnabled && hasPermission('admin.driver_activities') && (
                                <Link to="/admin/driver-activities" className="menu-item">
                                    <MenuIcon name="Truck" className="bg-orange-100 text-orange-600" />
                                    <span className="menu-label">Aktivitas Driver</span>
                                </Link>
                            )}
                            {visitTrackingEnabled && hasPermission('admin.driver_tracking') && (
                                <Link to="/admin/driver-tracking" className="menu-item">
                                    <MenuIcon name="MapPin" className="bg-teal-100 text-teal-600" />
                                    <span className="menu-label">Tracking Kunjungan</span>
                                </Link>
                            )}
                            {((user?.role === 'manager' || user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'superadmin' || hasPermission('manager.approvals')) || (hasPermission('manager.leave_approvals') || user?.is_supervisor || hasPermission('admin.leaves')) || (hasPermission('admin.work_schedule') || hasPermission('manager.approvals') || user?.is_supervisor) || hasPermission('admin.manual_attendance')) && (
                                <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: 'var(--gray-600)', fontSize: '0.85rem' }}>
                                    <Icon name="CheckCircle2" size={16} /> Persetujuan
                                </div>
                            )}
                            {(user?.role === 'manager' || user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'superadmin' || hasPermission('manager.approvals')) && (
                                <Link to="/approvals" className="menu-item">
                                    <MenuIcon name="CheckCircle2" className="bg-emerald-100 text-emerald-600" />
                                    <span className="menu-label">Persetujuan Lembur</span>
                                </Link>
                            )}
                            {(hasPermission('manager.leave_approvals') || user?.is_supervisor || hasPermission('admin.leaves')) && (
                                <Link to="/leave-approvals" className="menu-item">
                                    <MenuIcon name="ClipboardCheck" className="bg-lime-100 text-lime-600" />
                                    <span className="menu-label">Persetujuan Izin</span>
                                </Link>
                            )}
                            {(hasPermission('admin.work_schedule') || hasPermission('manager.approvals') || user?.is_supervisor) && (
                                <Link to="/admin/work-schedule?tab=shift_requests" className="menu-item">
                                    <MenuIcon name="Repeat" className="bg-violet-100 text-violet-600" />
                                    <span className="menu-label">Persetujuan Shift</span>
                                </Link>
                            )}
                            {hasPermission('admin.manual_attendance') && (
                                <Link to="/admin/manual-attendance" className="menu-item">
                                    <MenuIcon name="ClipboardList" className="bg-cyan-100 text-cyan-600" />
                                    <span className="menu-label">Persetujuan Absen</span>
                                </Link>
                            )}
                            {hasPermission('admin.leaves') && (
                                <Link to="/admin/leaves" className="menu-item">
                                    <MenuIcon name="FileText" className="bg-green-100 text-green-600" />
                                    <span className="menu-label">Kelola Izin</span>
                                </Link>
                            )}
                            {hasPermission('admin.off_days') && (
                                <Link to="/off-days" className="menu-item">
                                    <MenuIcon name="CalendarOff" className="bg-red-100 text-red-600" />
                                    <span className="menu-label">Atur Libur</span>
                                </Link>
                            )}
                            {hasPermission('admin.announcements') && (
                                <Link to="/admin/announcements" className="menu-item">
                                    <MenuIcon name="Megaphone" className="bg-yellow-100 text-yellow-600" />
                                    <span className="menu-label">Pengumuman</span>
                                </Link>
                            )}
                            {(hasPermission('admin.payroll') || hasPermission('manager.tuang') || hasPermission('admin.loans')) && (
                                <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: 'var(--gray-600)', fontSize: '0.85rem' }}>
                                    <Icon name="Banknote" size={16} /> Penggajian
                                </div>
                            )}
                            {hasPermission('admin.payroll') && (
                                <Link to="/admin/payroll" className="menu-item">
                                    <MenuIcon name="Banknote" className="bg-emerald-100 text-emerald-600" />
                                    <span className="menu-label">Perhitungan Gaji</span>
                                </Link>
                            )}
                            {hasPermission('manager.tuang') && (
                                <Link to="/admin/tuang" className="menu-item">
                                    <MenuIcon name="Banknote" className="bg-orange-100 text-orange-600" />
                                    <span className="menu-label">Insentif Tuang</span>
                                </Link>
                            )}
                            {hasPermission('admin.loans') && (
                                <Link to="/admin/loans" className="menu-item">
                                    <MenuIcon name="Wallet" className="bg-amber-100 text-amber-600" />
                                    <span className="menu-label">Pinjaman</span>
                                </Link>
                            )}
                            {hasPermission('admin.assessments') && (
                                <Link to="/admin/assessments" className="menu-item">
                                    <MenuIcon name="ClipboardList" className="bg-indigo-100 text-indigo-600" />
                                    <span className="menu-label">Nilai Kedisiplinan</span>
                                </Link>
                            )}
                            {hasPermission('admin.recruitment') && (
                                <Link to="/admin/recruitment" className="menu-item">
                                    <MenuIcon name="Briefcase" className="bg-purple-100 text-purple-600" />
                                    <span className="menu-label">Recruitment</span>
                                </Link>
                            )}
                            {(user?.role === 'manager' || hasPermission('admin.reports')) && (
                                <Link to="/admin/reports" className="menu-item">
                                    <MenuIcon name="BarChart3" className="bg-orange-100 text-orange-600" />
                                    <span className="menu-label">Laporan</span>
                                </Link>
                            )}
                            {visitTrackingEnabled && hasPermission('admin.driver_tracking') && (
                                <Link to="/admin/tracking-report" className="menu-item">
                                    <MenuIcon name="MapPin" className="bg-teal-100 text-teal-600" />
                                    <span className="menu-label">Laporan Tracking</span>
                                </Link>
                            )}
                        </div>
                    </>
                )}

                {/* ===== MENU ADMIN - MASTER DATA ===== */}
                {(hasPermission('admin.locations') || hasPermission('admin.departments') || hasPermission('admin.positions') || hasPermission('admin.employment_statuses') || hasPermission('admin.divisions') || hasPermission('admin.vehicle_types') || hasPermission('admin.driver_salary_rates') || hasPermission('admin.employees') || hasPermission('admin.organization') || hasPermission('admin.face_registration') || hasPermission('admin.work_schedule') || (visitTrackingEnabled && hasPermission('admin.customers'))) && (
                    <>
                        <div className="dashboard-section-header">
                            <span className="dashboard-section-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                                <Icon name="Box" size={16} /> Master Data
                            </span>
                            <span className="dashboard-section-line" />
                        </div>
                        <div className="menu-grid">
                            {hasPermission('admin.employees') && (
                                <Link to="/admin/employees" className="menu-item">
                                    <MenuIcon name="User" className="bg-purple-100 text-purple-600" />
                                    <span className="menu-label">Data Karyawan</span>
                                </Link>
                            )}
                            {hasPermission('admin.face_registration') && (
                                <Link to="/admin/face-registration" className="menu-item">
                                    <MenuIcon name="ScanFace" className="bg-indigo-100 text-indigo-600" />
                                    <span className="menu-label">Registrasi Wajah</span>
                                </Link>
                            )}
                            {hasPermission('admin.locations') && (
                                <Link to="/admin/locations" className="menu-item">
                                    <MenuIcon name="MapPin" className="bg-red-100 text-red-600" />
                                    <span className="menu-label">Kelola Lokasi</span>
                                </Link>
                            )}
                            {hasPermission('admin.departments') && (
                                <Link to="/admin/departments" className="menu-item">
                                    <MenuIcon name="Building2" className="bg-blue-100 text-blue-600" />
                                    <span className="menu-label">Departemen</span>
                                </Link>
                            )}
                            {hasPermission('admin.positions') && (
                                <Link to="/admin/positions" className="menu-item">
                                    <MenuIcon name="Award" className="bg-amber-100 text-amber-600" />
                                    <span className="menu-label">Jabatan</span>
                                </Link>
                            )}
                            {hasPermission('admin.employment_statuses') && (
                                <Link to="/admin/employment-statuses" className="menu-item">
                                    <MenuIcon name="Briefcase" className="bg-indigo-100 text-indigo-600" />
                                    <span className="menu-label">Status Karyawan</span>
                                </Link>
                            )}
                            {hasPermission('admin.divisions') && (
                                <Link to="/admin/divisions" className="menu-item">
                                    <MenuIcon name="Folder" className="bg-teal-100 text-teal-600" />
                                    <span className="menu-label">Divisi</span>
                                </Link>
                            )}
                            {driverVehicleEnabled && hasPermission('admin.vehicle_types') && (
                                <Link to="/admin/vehicle-types" className="menu-item">
                                    <MenuIcon name="Truck" className="bg-cyan-100 text-cyan-600" />
                                    <span className="menu-label">Kendaraan</span>
                                </Link>
                            )}
                            {driverVehicleEnabled && hasPermission('admin.driver_salary_rates') && (
                                <Link to="/admin/driver-salary-rates" className="menu-item">
                                    <MenuIcon name="Banknote" className="bg-emerald-100 text-emerald-600" />
                                    <span className="menu-label">Gaji Supir & Kenek</span>
                                </Link>
                            )}
                            {(hasPermission('admin.employees') || hasPermission('admin.organization')) && (
                                <Link to="/admin/organization" className="menu-item">
                                    <MenuIcon name="Network" className="bg-slate-100 text-slate-600" />
                                    <span className="menu-label">Struktur Organisasi</span>
                                </Link>
                            )}
                            {hasPermission('admin.work_schedule') && (
                                <Link to="/admin/work-schedule" className="menu-item">
                                    <MenuIcon name="CalendarClock" className="bg-teal-100 text-teal-600" />
                                    <span className="menu-label">Jadwal Kerja</span>
                                </Link>
                            )}
                            {visitTrackingEnabled && hasPermission('admin.customers') && (
                                <Link to="/admin/customers" className="menu-item">
                                    <MenuIcon name="Store" className="bg-rose-100 text-rose-600" />
                                    <span className="menu-label">Customer</span>
                                </Link>
                            )}
                        </div>
                    </>
                )}

                {/* ===== MENU ADMIN - OPERASIONAL ===== */}
                {(hasPermission('admin.users') || hasPermission('admin.roles') || hasPermission('admin.settings') || hasPermission('admin.license')) && (
                    <>
                        <div className="dashboard-section-header">
                            <span className="dashboard-section-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                                <Icon name="Settings" size={16} /> Admin Panel
                            </span>
                            <span className="dashboard-section-line" />
                        </div>
                        <div className="menu-grid">
                            {hasPermission('admin.users') && (
                                <Link to="/admin/users" className="menu-item">
                                    <MenuIcon name="Users" className="bg-pink-100 text-pink-600" />
                                    <span className="menu-label">Kelola User</span>
                                </Link>
                            )}
                            {hasPermission('admin.roles') && (
                                <Link to="/admin/roles" className="menu-item">
                                    <MenuIcon name="Shield" className="bg-rose-100 text-rose-600" />
                                    <span className="menu-label">Kelola Role</span>
                                </Link>
                            )}
                            {hasPermission('admin.settings') && (
                                <Link to="/admin/settings" className="menu-item">
                                    <MenuIcon name="Settings" className="bg-slate-100 text-slate-600" />
                                    <span className="menu-label">Pengaturan</span>
                                </Link>
                            )}
                            {hasPermission('admin.license') && (
                                <Link to="/admin/license" className="menu-item">
                                    <MenuIcon name="KeyRound" className="bg-amber-100 text-amber-600" />
                                    <span className="menu-label">License</span>
                                </Link>
                            )}
                        </div>
                    </>
                )}
            </div>


            {/* Detail Absensi Hari Ini */}
            {(todayStatus?.check_in || todayStatus?.check_out) && (
                <div className="card mb-4">
                    <div className="card-header">
                        <h2 className="card-title">Detail Hari Ini</h2>
                    </div>

                    <div className="grid grid-2">
                        {todayStatus?.check_in && (
                            <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
                                {todayStatus.check_in.photo_path && todayStatus.check_in.photo_path !== 'manual' ? (
                                    <img
                                        src={todayStatus.check_in.photo_path}
                                        alt="Check-in"
                                        className="photo-thumb-lg"
                                        onClick={() => setSelectedImg({
                                            src: todayStatus.check_in.photo_path,
                                            caption: `Check-in - ${formatDate(todayStatus.check_in.recorded_at)} ${formatTime(todayStatus.check_in.recorded_at)}`,
                                            isOpen: true
                                        })}
                                    />
                                ) : user?.photo ? (
                                    <img
                                        src={user.photo}
                                        alt="Check-in Fallback"
                                        className="photo-thumb-lg"
                                        style={{ objectFit: 'cover' }}
                                    />
                                ) : (
                                    <div 
                                        className="photo-thumb-lg"
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            background: 'var(--primary-500)',
                                            color: 'white',
                                            fontSize: '1.5rem',
                                            fontWeight: 'bold',
                                            textTransform: 'uppercase'
                                        }}
                                    >
                                        {(user?.name || '?').charAt(0)}
                                    </div>
                                )}
                                <div>
                                    <div className="text-muted" style={{ fontSize: '0.75rem' }}>Check-in</div>
                                    <div style={{ fontWeight: 600, marginBottom: '0.25rem' }}>
                                        {formatTime(todayStatus.check_in.recorded_at)}
                                    </div>
                                    <div style={{ fontSize: '0.85rem', color: 'var(--gray-300)' }}>
                                        {todayStatus.check_in.location_name || 'Lokasi tidak diketahui'}
                                    </div>
                                    <span className={`badge ${todayStatus.check_in.is_valid ? 'badge-success' : 'badge-warning'}`}>
                                        {todayStatus.check_in.is_valid ? 'Valid' : `${Math.round(todayStatus.check_in.distance_meters)}m dari kantor`}
                                    </span>
                                </div>
                            </div>
                        )}

                        {todayStatus?.check_out && (
                            <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
                                {todayStatus.check_out.photo_path && todayStatus.check_out.photo_path !== 'manual' ? (
                                    <img
                                        src={todayStatus.check_out.photo_path}
                                        alt="Check-out"
                                        className="photo-thumb-lg"
                                        onClick={() => setSelectedImg({
                                            src: todayStatus.check_out.photo_path,
                                            caption: `Check-out - ${formatDate(todayStatus.check_out.recorded_at)} ${formatTime(todayStatus.check_out.recorded_at)}`,
                                            isOpen: true
                                        })}
                                    />
                                ) : user?.photo ? (
                                    <img
                                        src={user.photo}
                                        alt="Check-out Fallback"
                                        className="photo-thumb-lg"
                                        style={{ objectFit: 'cover' }}
                                    />
                                ) : (
                                    <div 
                                        className="photo-thumb-lg"
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            background: 'var(--primary-500)',
                                            color: 'white',
                                            fontSize: '1.5rem',
                                            fontWeight: 'bold',
                                            textTransform: 'uppercase'
                                        }}
                                    >
                                        {(user?.name || '?').charAt(0)}
                                    </div>
                                )}
                                <div>
                                    <div className="text-muted" style={{ fontSize: '0.75rem' }}>Check-out</div>
                                    <div style={{ fontWeight: 600, marginBottom: '0.25rem' }}>
                                        {formatTime(todayStatus.check_out.recorded_at)}
                                    </div>
                                    <div style={{ fontSize: '0.85rem', color: 'var(--gray-300)' }}>
                                        {todayStatus.check_out.location_name || 'Lokasi tidak diketahui'}
                                    </div>
                                    <span className={`badge ${todayStatus.check_out.is_valid ? 'badge-success' : 'badge-warning'}`}>
                                        {todayStatus.check_out.is_valid ? 'Valid' : `${Math.round(todayStatus.check_out.distance_meters)}m dari kantor`}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            <ImageModal
                isOpen={selectedImg.isOpen}
                onClose={() => setSelectedImg({ ...selectedImg, isOpen: false })}
                imgSrc={selectedImg.src}
                caption={selectedImg.caption}
            />


        </div>
    );
}
