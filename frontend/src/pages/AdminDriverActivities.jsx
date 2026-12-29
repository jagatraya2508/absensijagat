import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { driverActivitiesAPI, driverSalaryRatesAPI, vehicleTypesAPI } from '../utils/api';
import Icon from '../components/Icon';

const MONTHS = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function sameText(left, right) {
    return String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase();
}

function findStandardSalary(rates, driver, vehicleTypeId) {
    if (!driver || !vehicleTypeId) return null;
    const role = driver.driver_role === 'kenek' ? 'kenek' : 'supir';
    const match = rates.find((rate) => rate.crew_role === role
        && (rate.salary_type || 'daily') === 'daily'
        && String(rate.vehicle_type_id) === String(vehicleTypeId)
        && sameText(rate.division_name, driver.division)
        && sameText(rate.department_name, driver.department)
        && sameText(rate.position_name, driver.position));
    return match ? parseFloat(match.standard_salary) : null;
}

function activityNote(activity) {
    const parts = [activity?.rit_notes, activity?.notes]
        .map((value) => String(value || '').trim())
        .filter((value, index, all) => value && all.indexOf(value) === index);
    return parts.join('\n');
}

function driverOptionLabel(driver) {
    const role = driver.driver_role === 'kenek' ? 'Kenek' : (driver.driver_role === 'supir' ? 'Supir' : '');
    const detail = [role, driver.vehicle_type_name].filter(Boolean).join(' · ');
    return detail ? `${driver.name} (${detail})` : driver.name;
}

export default function AdminDriverActivities() {
    const { hasPermission } = useAuth();
    const canManage = hasPermission('admin.driver_activities');
    const now = new Date();
    const [month, setMonth] = useState(now.getMonth() + 1);
    const [year, setYear] = useState(now.getFullYear());
    const [drivers, setDrivers] = useState([]);
    const [selectedDriver, setSelectedDriver] = useState('');
    const [activities, setActivities] = useState([]);
    const [summary, setSummary] = useState([]);
    const [vehicleTypes, setVehicleTypes] = useState([]);
    const [salaryRates, setSalaryRates] = useState([]);
    const [loading, setLoading] = useState(false);
    const [showModal, setShowModal] = useState(false);
    const [editData, setEditData] = useState(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [activeView, setActiveView] = useState('list');

    const [formData, setFormData] = useState({
        user_id: '', activity_date: '', is_subuh: false,
        departure_time: '', rit_count: 1, rit_notes: '',
        is_overnight: false, notes: '', ritase_dekat: 0, ritase_jauh: 0,
        vehicle_type_id: ''
    });

    useEffect(() => {
        fetchDrivers();
        fetchVehicleTypes();
        driverSalaryRatesAPI.getAll().then(setSalaryRates).catch(() => setSalaryRates([]));
    }, []);

    async function fetchVehicleTypes() {
        try {
            const data = await vehicleTypesAPI.getAll();
            setVehicleTypes(data);
        } catch (e) {
            console.error('Failed to fetch vehicle types:', e);
        }
    }

    useEffect(() => {
        fetchActivities();
        fetchSummary();
    }, [month, year, selectedDriver]);

    async function fetchDrivers() {
        try {
            const data = await driverActivitiesAPI.getDrivers();
            setDrivers(data);
        } catch (e) {
            console.error('Failed to fetch drivers:', e);
        }
    }

    async function fetchActivities() {
        setLoading(true);
        try {
            const params = { month, year };
            if (selectedDriver) params.user_id = selectedDriver;
            const data = await driverActivitiesAPI.getAll(params);
            setActivities(data);
        } catch (e) {
            console.error('Failed to fetch activities:', e);
        } finally {
            setLoading(false);
        }
    }

    async function fetchSummary() {
        try {
            const data = await driverActivitiesAPI.getSummary(month, year);
            setSummary(data);
        } catch (e) {
            console.error('Failed to fetch summary:', e);
        }
    }

    function todayInputDate() {
        const now = new Date();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        return `${now.getFullYear()}-${month}-${day}`;
    }

    function openAddModal(date) {
        if (!canManage) return alert('Anda tidak memiliki akses untuk menambah data.');
        setEditData(null);
        const dId = selectedDriver || (drivers[0]?.id || '');
        const dObj = drivers.find(d => String(d.id) === String(dId));
        setFormData({
            user_id: dId,
            activity_date: date || todayInputDate(),
            is_subuh: false, departure_time: '', rit_count: 1,
            rit_notes: '', is_overnight: false, notes: '',
            ritase_dekat: 0, ritase_jauh: 0,
            vehicle_type_id: dObj?.vehicle_type_id || ''
        });
        setShowModal(true);
        setError('');
    }

    function openEditModal(act) {
        if (!canManage) return alert('Anda tidak memiliki akses untuk mengedit data.');
        setEditData(act);
        setFormData({
            user_id: act.user_id,
            activity_date: act.activity_date.split('T')[0],
            is_subuh: act.is_subuh,
            departure_time: act.departure_time || '',
            rit_count: act.rit_count || 1,
            rit_notes: '',
            is_overnight: act.is_overnight,
            notes: activityNote(act),
            ritase_dekat: act.ritase_dekat || 0,
            ritase_jauh: act.ritase_jauh || 0,
            vehicle_type_id: act.vehicle_type_id || act.driver_default_vehicle_id || ''
        });
        setShowModal(true);
        setError('');
    }

    function handleDriverSelect(userId) {
        const dObj = drivers.find(d => String(d.id) === String(userId));
        setFormData(prev => ({
            ...prev,
            user_id: userId,
            vehicle_type_id: dObj?.vehicle_type_id || ''
        }));
    }

    async function handleSave(e) {
        e.preventDefault();
        setSaving(true);
        setError('');
        try {
            if (editData) {
                await driverActivitiesAPI.update(editData.id, formData);
            } else {
                await driverActivitiesAPI.create(formData);
            }
            setSuccess(editData ? 'Data berhasil diupdate' : 'Data berhasil disimpan');
            setShowModal(false);
            fetchActivities();
            fetchSummary();
            setTimeout(() => setSuccess(''), 3000);
        } catch (err) {
            setError(err.message || 'Gagal menyimpan');
        } finally {
            setSaving(false);
        }
    }

    async function handleDelete(id) {
        if (!canManage) return alert('Anda tidak memiliki akses untuk menghapus data.');
        if (!window.confirm('Yakin hapus data ini?')) return;
        try {
            await driverActivitiesAPI.delete(id);
            setSuccess('Data berhasil dihapus');
            fetchActivities();
            fetchSummary();
            setTimeout(() => setSuccess(''), 3000);
        } catch (e) {
            alert('Gagal menghapus: ' + e.message);
        }
    }

    async function handleExportPDF() {
        try {
            await driverActivitiesAPI.exportSummaryPDF(month, year);
        } catch (e) {
            alert('Gagal export PDF: ' + e.message);
        }
    }

    async function handleExportExcel() {
        try {
            await driverActivitiesAPI.exportSummaryExcel(month, year);
        } catch (e) {
            alert('Gagal export Excel: ' + e.message);
        }
    }

    function handlePrint() {
        window.print();
    }

    function formatCurrency(val) {
        return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(val || 0);
    }

    // Generate calendar days
    const calendarDays = useMemo(() => {
        const daysInMonth = new Date(year, month, 0).getDate();
        const days = [];
        for (let d = 1; d <= daysInMonth; d++) {
            const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const dayOfWeek = new Date(year, month - 1, d).getDay();
            const dayActivities = activities.filter(a => a.activity_date.split('T')[0] === dateStr);
            days.push({ date: d, dateStr, dayOfWeek, activities: dayActivities });
        }
        return days;
    }, [activities, month, year]);

    const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

    // Summary stats
    const totalStats = useMemo(() => {
        return summary.reduce((acc, s) => ({
            subuh: acc.subuh + parseInt(s.total_subuh || 0),
            rit: acc.rit + parseInt(s.total_rit || 0),
            overnight: acc.overnight + parseInt(s.total_overnight || 0),
            extraRitDekat: acc.extraRitDekat + parseInt(s.total_ritase_dekat || 0),
            extraRitJauh: acc.extraRitJauh + parseInt(s.total_ritase_jauh || 0),
            subuhAmount: acc.subuhAmount + (s.total_subuh_amount || 0),
            ritAmount: acc.ritAmount + (s.total_rit_amount || 0),
            overnightAmount: acc.overnightAmount + (s.total_overnight_amount || 0),
            ritaseDekatAmount: acc.ritaseDekatAmount + (s.total_ritase_dekat_amount || 0),
            ritaseJauhAmount: acc.ritaseJauhAmount + (s.total_ritase_jauh_amount || 0),
            ritaseAmount: acc.ritaseAmount + (s.total_ritase_amount || 0),
            grandTotal: acc.grandTotal + (s.grand_total || 0),
        }), { subuh: 0, rit: 0, overnight: 0, extraRitDekat: 0, extraRitJauh: 0, subuhAmount: 0, ritAmount: 0, overnightAmount: 0, ritaseDekatAmount: 0, ritaseJauhAmount: 0, ritaseAmount: 0, grandTotal: 0 });
    }, [summary]);

    return (
        <div>
            <div className="page-header">
                <h1 className="page-title"><Icon name="Truck" size={16} inline /> Aktivitas Driver</h1>
                <p className="page-subtitle">Kelola aktivitas harian driver — Subuh, RIT, dan Menginap. Untuk pencatatan di HP, buka menu Catat Aktivitas Driver & Kenek.</p>
            </div>

            {success && (
                <div className="alert alert-success mb-3">
                    <span className="alert-icon"><Icon name="Check" size={16} inline /></span> {success}
                </div>
            )}

            {/* Filters & Controls */}
            <div className="card" style={{ marginBottom: '1.5rem' }}>
                <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                        <select className="form-input form-select" value={month} onChange={e => setMonth(parseInt(e.target.value))}
                            style={{ width: 140 }}>
                            {MONTHS.slice(1).map((m, i) => <option key={i+1} value={i+1}>{m}</option>)}
                        </select>
                        <select className="form-input form-select" value={year} onChange={e => setYear(parseInt(e.target.value))}
                            style={{ width: 100 }}>
                            {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
                        </select>
                        <select className="form-input form-select" value={selectedDriver}
                            onChange={e => setSelectedDriver(e.target.value)} style={{ width: 200 }}>
                            <option value="">Semua Driver</option>
                            {drivers.map(d => <option key={d.id} value={d.id}>{driverOptionLabel(d)}</option>)}
                        </select>
                        {drivers.length === 0 && (
                            <span style={{ fontSize: '0.78rem', color: 'var(--gray-500)' }}>
                                Daftar kosong. Atur sumbernya di Pengaturan, bagian Daftar Pilihan Driver.
                            </span>
                        )}
                        
                        <div style={{ display: 'flex', gap: '0.5rem', marginLeft: 'auto' }} className="hide-on-print">
                            <button onClick={handlePrint} className="btn btn-outline btn-sm" title="Print Data"
                                style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}>
                                <Icon name="Printer" size={16} inline /> Print
                            </button>
                            <button onClick={handleExportPDF} className="btn btn-outline btn-sm" title="Export PDF"
                                style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', color: '#ef4444', borderColor: '#ef4444' }}>
                                <Icon name="FileText" size={16} inline /> PDF
                            </button>
                            <button onClick={handleExportExcel} className="btn btn-outline btn-sm" title="Export Excel"
                                style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', color: '#10b981', borderColor: '#10b981' }}>
                                <Icon name="BarChart3" size={16} inline /> Excel
                            </button>
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button onClick={() => setActiveView('list')}
                            style={{
                                padding: '0.5rem 1rem', fontSize: '0.8rem', fontWeight: 600, border: 'none', borderRadius: 'var(--radius-md)',
                                background: activeView === 'list' ? 'linear-gradient(135deg, #3b82f6, #60a5fa)' : 'var(--gray-700)',
                                color: '#fff', cursor: 'pointer', transition: 'all 0.2s'
                            }}><Icon name="FileText" size={16} inline /> Daftar</button>
                        <button onClick={() => setActiveView('calendar')}
                            style={{
                                padding: '0.5rem 1rem', fontSize: '0.8rem', fontWeight: 600, border: 'none', borderRadius: 'var(--radius-md)',
                                background: activeView === 'calendar' ? 'linear-gradient(135deg, #6366f1, #818cf8)' : 'var(--gray-700)',
                                color: '#fff', cursor: 'pointer', transition: 'all 0.2s'
                            }}><Icon name="Calendar" size={16} inline /> Kalender</button>
                        <button onClick={() => setActiveView('summary')}
                            style={{
                                padding: '0.5rem 1rem', fontSize: '0.8rem', fontWeight: 600, border: 'none', borderRadius: 'var(--radius-md)',
                                background: activeView === 'summary' ? 'linear-gradient(135deg, #10b981, #34d399)' : 'var(--gray-700)',
                                color: '#fff', cursor: 'pointer', transition: 'all 0.2s'
                            }}><Icon name="BarChart3" size={16} inline /> Rekap</button>
                        {canManage && (
                            <button onClick={() => openAddModal('')}
                                style={{
                                    padding: '0.5rem 1rem', fontSize: '0.8rem', fontWeight: 600, border: 'none', borderRadius: 'var(--radius-md)',
                                    background: 'linear-gradient(135deg, #a855f7, #7c3aed)', color: '#fff', cursor: 'pointer'
                                }}>+ Tambah</button>
                        )}
                    </div>
                </div>
            </div>

            {/* Summary Cards */}
            <div className="driver-stat-grid">
                {[
                    { label: 'Total Subuh', value: totalStats.subuh + ' hari', amount: totalStats.subuhAmount, color: '#6366f1' },
                    { label: 'Total RIT', value: totalStats.rit + ' trip', amount: totalStats.ritAmount, color: '#f59e0b' },
                    { label: 'Ritase Dekat', value: totalStats.extraRitDekat + ' trip', amount: totalStats.ritaseDekatAmount, color: '#8b5cf6' },
                    { label: 'Ritase Jauh', value: totalStats.extraRitJauh + ' trip', amount: totalStats.ritaseJauhAmount, color: '#a855f7' },
                    { label: 'Menginap', value: totalStats.overnight + ' hari', amount: totalStats.overnightAmount, color: '#ef4444' },
                    { label: 'Grand Total', value: '', amount: totalStats.grandTotal, color: '#10b981', total: true },
                ].map((stat) => (
                    <div key={stat.label} className={`card driver-stat-card${stat.total ? ' is-total' : ''}`} style={{ borderLeft: `4px solid ${stat.color}` }}>
                        <div className="driver-stat-label">{stat.label}</div>
                        {stat.value && <div className="driver-stat-value" style={{ color: stat.color }}>{stat.value}</div>}
                        <div className="driver-stat-amount">{formatCurrency(stat.amount)}</div>
                    </div>
                ))}
            </div>

            {/* Calendar View */}
            {activeView === 'calendar' && (
                <div className="card">
                    <div className="card-header">
                        <h2 className="card-title"><Icon name="Calendar" size={16} inline /> Aktivitas {MONTHS[month]} {year}</h2>
                    </div>
                    {loading ? (
                        <div style={{ textAlign: 'center', padding: '2rem' }}>
                            <div className="loading-spinner" style={{ margin: '0 auto' }} />
                        </div>
                    ) : (
                        <div style={{ padding: '1rem' }}>
                            {/* Day header */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px', marginBottom: '4px' }}>
                                {dayNames.map(d => (
                                    <div key={d} style={{
                                        textAlign: 'center', padding: '0.5rem', fontWeight: 700, fontSize: '0.75rem',
                                        color: d === 'Min' || d === 'Sab' ? '#ef4444' : 'var(--gray-300)',
                                        background: 'rgba(255,255,255,0.03)', borderRadius: 'var(--radius-sm)'
                                    }}>{d}</div>
                                ))}
                            </div>
                            {/* Calendar grid */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px' }}>
                                {/* Empty cells for first week offset */}
                                {Array.from({ length: calendarDays[0]?.dayOfWeek || 0 }).map((_, i) => (
                                    <div key={`empty-${i}`} />
                                ))}
                                {calendarDays.map(day => {
                                    const dayActivities = day.activities || [];
                                    const isWeekend = day.dayOfWeek === 0 || day.dayOfWeek === 6;
                                    const hasData = dayActivities.length > 0;
                                    return (
                                        <div key={day.date}
                                            onClick={() => {
                                                if (dayActivities.length === 0) openAddModal(day.dateStr);
                                                else if (dayActivities.length === 1) openEditModal(dayActivities[0]);
                                            }}
                                            style={{
                                                minHeight: 80, padding: '0.4rem', borderRadius: 'var(--radius-sm)',
                                                background: hasData ? 'rgba(99,102,241,0.1)' : isWeekend ? 'rgba(239,68,68,0.05)' : 'rgba(255,255,255,0.02)',
                                                border: hasData ? '1px solid rgba(99,102,241,0.3)' : '1px solid rgba(255,255,255,0.05)',
                                                cursor: 'pointer', transition: 'all 0.2s', position: 'relative'
                                            }}
                                        >
                                            <div style={{
                                                fontSize: '0.75rem', fontWeight: 600, marginBottom: '0.25rem',
                                                color: isWeekend ? '#ef4444' : 'var(--gray-300)'
                                            }}>{day.date}</div>
                                            {dayActivities.map((act) => (
                                                <div key={act.id}
                                                    onClick={(e) => {
                                                        if (dayActivities.length < 2) return;
                                                        e.stopPropagation();
                                                        openEditModal(act);
                                                    }}
                                                    style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginBottom: 4 }}
                                                >
                                                    {act.vehicle_type_name && (
                                                        <span style={{ 
                                                            fontSize: '0.6rem', 
                                                            background: act.vehicle_type_id && act.driver_default_vehicle_id && String(act.vehicle_type_id) !== String(act.driver_default_vehicle_id) 
                                                                ? 'rgba(16,185,129,0.3)' 
                                                                : 'rgba(255,255,255,0.08)', 
                                                            padding: '1px 4px', 
                                                            borderRadius: 4, 
                                                            color: act.vehicle_type_id && act.driver_default_vehicle_id && String(act.vehicle_type_id) !== String(act.driver_default_vehicle_id) 
                                                                ? '#6ee7b7' 
                                                                : 'var(--gray-300)',
                                                            display: 'flex', alignItems: 'center', gap: '2px'
                                                        }}>
                                                            <Icon name="Truck" size={10} inline /> {act.vehicle_type_name}
                                                        </span>
                                                    )}
                                                    {act.is_subuh && (
                                                        <span style={{ fontSize: '0.6rem', background: 'rgba(99,102,241,0.3)', padding: '1px 4px', borderRadius: 4, color: '#a5b4fc' }}><Icon name="Moon" size={16} inline /> Subuh</span>
                                                    )}
                                                    <span style={{ fontSize: '0.6rem', background: 'rgba(245,158,11,0.3)', padding: '1px 4px', borderRadius: 4, color: '#fcd34d' }}>
                                                        <Icon name="RefreshCw" size={16} inline /> {act.rit_count} RIT
                                                    </span>
                                                    {act.rit_count > 1 && (
                                                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                                            {act.ritase_dekat > 0 && <span style={{ fontSize: '0.6rem', background: 'rgba(139,92,246,0.3)', padding: '1px 4px', borderRadius: 4, color: '#c4b5fd' }}><Icon name="Truck" size={16} inline /> {act.ritase_dekat} Dekat</span>}
                                                            {act.ritase_jauh > 0 && <span style={{ fontSize: '0.6rem', background: 'rgba(168,85,247,0.3)', padding: '1px 4px', borderRadius: 4, color: '#d8b4fe' }}><Icon name="Truck" size={16} inline /> {act.ritase_jauh} Jauh</span>}
                                                        </div>
                                                    )}
                                                    {act.is_overnight && (
                                                        <span style={{ fontSize: '0.6rem', background: 'rgba(239,68,68,0.3)', padding: '1px 4px', borderRadius: 4, color: '#fca5a5' }}><Icon name="Building2" size={16} inline /> Inap</span>
                                                    )}
                                                </div>
                                            ))}
                                            {!hasData && !isWeekend && (
                                                <div style={{ fontSize: '0.6rem', color: 'var(--gray-600)', textAlign: 'center', marginTop: 8 }}>+ tambah</div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Summary/Rekap View */}
            {activeView === 'summary' && (
                <div className="card">
                    <div className="card-header">
                        <h2 className="card-title"><Icon name="BarChart3" size={16} inline /> Rekap Driver — {MONTHS[month]} {year}</h2>
                    </div>
                    {summary.length === 0 ? (
                        <div className="empty-state">
                            <div className="empty-state-icon"><Icon name="Truck" size={16} inline /></div>
                            <p className="empty-state-text">Belum ada data aktivitas driver bulan ini</p>
                        </div>
                    ) : (
                        <div className="table-container">
                            <table className="table">
                                <thead>
                                    <tr>
                                        <th>Driver</th>
                                        <th style={{ textAlign: 'center' }}>Hari Kerja</th>
                                        <th style={{ textAlign: 'center' }}><Icon name="Moon" size={16} inline /> Subuh</th>
                                        <th style={{ textAlign: 'right' }}>Uang Subuh</th>
                                        <th style={{ textAlign: 'center' }}><Icon name="RefreshCw" size={16} inline /> Total RIT</th>
                                        <th style={{ textAlign: 'right' }}>Uang RIT</th>
                                        <th style={{ textAlign: 'center' }}><Icon name="Truck" size={16} inline /> Dekat+</th>
                                        <th style={{ textAlign: 'right' }}>Uang Dekat</th>
                                        <th style={{ textAlign: 'center' }}><Icon name="Truck" size={16} inline /> Jauh+</th>
                                        <th style={{ textAlign: 'right' }}>Uang Jauh</th>
                                        <th style={{ textAlign: 'center' }}><Icon name="Building2" size={16} inline /> Menginap</th>
                                        <th style={{ textAlign: 'right' }}>Uang Inap</th>
                                        <th style={{ textAlign: 'right', fontWeight: 700 }}>Total</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {summary.map(s => (
                                        <tr key={s.user_id}>
                                            <td>
                                                <div style={{ fontWeight: 600 }}>{s.user_name}</div>
                                                <div style={{ fontSize: '0.75rem', color: 'var(--gray-400)' }}>{s.employee_id}</div>
                                            </td>
                                            <td style={{ textAlign: 'center' }}>{s.total_days}</td>
                                            <td style={{ textAlign: 'center' }}>
                                                <span className="badge badge-info">{s.total_subuh}</span>
                                            </td>
                                            <td style={{ textAlign: 'right' }}>{formatCurrency(s.total_subuh_amount)}</td>
                                            <td style={{ textAlign: 'center' }}>
                                                <span className="badge badge-warning">{s.total_rit}</span>
                                            </td>
                                            <td style={{ textAlign: 'right' }}>{formatCurrency(s.total_rit_amount)}</td>
                                            <td style={{ textAlign: 'center' }}>
                                                <span className="badge" style={{ background: 'rgba(139,92,246,0.2)', color: '#c4b5fd' }}>{s.total_ritase_dekat}</span>
                                            </td>
                                            <td style={{ textAlign: 'right' }}>{formatCurrency(s.total_ritase_dekat_amount)}</td>
                                            <td style={{ textAlign: 'center' }}>
                                                <span className="badge" style={{ background: 'rgba(168,85,247,0.2)', color: '#d8b4fe' }}>{s.total_ritase_jauh}</span>
                                            </td>
                                            <td style={{ textAlign: 'right' }}>{formatCurrency(s.total_ritase_jauh_amount)}</td>
                                            <td style={{ textAlign: 'center' }}>
                                                <span className="badge badge-danger" style={{ background: 'rgba(239,68,68,0.2)', color: '#fca5a5' }}>{s.total_overnight}</span>
                                            </td>
                                            <td style={{ textAlign: 'right' }}>{formatCurrency(s.total_overnight_amount)}</td>
                                            <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--primary-400)' }}>
                                                {formatCurrency(s.grand_total)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr style={{ fontWeight: 700, borderTop: '2px solid var(--gray-600)' }}>
                                        <td colSpan={2}>TOTAL</td>
                                        <td style={{ textAlign: 'center' }}>{totalStats.subuh}</td>
                                        <td style={{ textAlign: 'right' }}>{formatCurrency(totalStats.subuhAmount)}</td>
                                        <td style={{ textAlign: 'center' }}>{totalStats.rit}</td>
                                        <td style={{ textAlign: 'right' }}>{formatCurrency(totalStats.ritAmount)}</td>
                                        <td style={{ textAlign: 'center' }}>{totalStats.extraRitDekat}</td>
                                        <td style={{ textAlign: 'right' }}>{formatCurrency(totalStats.ritaseDekatAmount)}</td>
                                        <td style={{ textAlign: 'center' }}>{totalStats.extraRitJauh}</td>
                                        <td style={{ textAlign: 'right' }}>{formatCurrency(totalStats.ritaseJauhAmount)}</td>
                                        <td style={{ textAlign: 'center' }}>{totalStats.overnight}</td>
                                        <td style={{ textAlign: 'right' }}>{formatCurrency(totalStats.overnightAmount)}</td>
                                        <td style={{ textAlign: 'right', color: '#10b981', fontSize: '1.1rem' }}>{formatCurrency(totalStats.grandTotal)}</td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {/* List View */}
            {activeView === 'list' && (
                <div className="card">
                    <div className="card-header">
                        <h2 className="card-title"><Icon name="FileText" size={16} inline /> Daftar Aktivitas — {MONTHS[month]} {year}</h2>
                    </div>
                    {loading ? (
                        <div style={{ textAlign: 'center', padding: '2rem' }}>
                            <div className="loading-spinner" style={{ margin: '0 auto' }} />
                        </div>
                    ) : activities.length === 0 ? (
                        <div className="empty-state">
                            <div className="empty-state-icon"><Icon name="Truck" size={16} inline /></div>
                            <p className="empty-state-text">Belum ada data aktivitas driver bulan ini</p>
                        </div>
                    ) : (
                        <div className="table-container">
                            <table className="table">
                                <thead>
                                    <tr>
                                        <th>Tanggal</th>
                                        <th>Driver</th>
                                        <th>Kendaraan</th>
                                        <th style={{ textAlign: 'center' }}>Subuh</th>
                                        <th style={{ textAlign: 'center' }}>RIT</th>
                                        <th style={{ textAlign: 'center' }}>Ritase Dekat</th>
                                        <th style={{ textAlign: 'center' }}>Ritase Jauh</th>
                                        <th style={{ textAlign: 'center' }}>Menginap</th>
                                        <th>Keterangan</th>
                                        {canManage && <th style={{ textAlign: 'right' }}>Aksi</th>}
                                    </tr>
                                </thead>
                                <tbody>
                                    {activities.sort((a, b) => new Date(a.activity_date) - new Date(b.activity_date)).map(act => (
                                        <tr key={act.id}>
                                            <td>{new Date(act.activity_date).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}</td>
                                            <td>
                                                <div style={{ fontWeight: 600 }}>{act.user_name}</div>
                                                <div style={{ fontSize: '0.75rem', color: 'var(--gray-400)' }}>{act.employee_id}</div>
                                            </td>
                                            <td>
                                                <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                                    <Icon name="Truck" size={14} inline /> {act.vehicle_type_name || act.driver_default_vehicle_name || 'Standar'}
                                                </div>
                                                {act.vehicle_type_id && act.driver_default_vehicle_id && String(act.vehicle_type_id) !== String(act.driver_default_vehicle_id) && (
                                                    <span className="badge badge-success" style={{ fontSize: '0.65rem', marginTop: '2px', display: 'inline-block' }}>
                                                        Unit Khusus ({formatCurrency(act.vehicle_daily_rate)})
                                                    </span>
                                                )}
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                {act.is_subuh ? <span style={{ color: '#6366f1' }}><Icon name="Moon" size={16} inline /> Ya {act.departure_time && `(${act.departure_time})`}</span> : '-'}
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                <span className="badge badge-warning">{act.rit_count}</span>
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                {act.ritase_dekat > 0 ? <span className="badge" style={{ background: 'rgba(139,92,246,0.2)', color: '#c4b5fd' }}>{act.ritase_dekat}</span> : '-'}
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                {act.ritase_jauh > 0 ? <span className="badge" style={{ background: 'rgba(168,85,247,0.2)', color: '#d8b4fe' }}>{act.ritase_jauh}</span> : '-'}
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                {act.is_overnight ? <span style={{ color: '#ef4444' }}><Icon name="Building2" size={16} inline /> Ya</span> : '-'}
                                            </td>
                                            <td style={{ whiteSpace: 'pre-line' }}>{activityNote(act) || '-'}</td>
                                            {canManage && (
                                                <td style={{ textAlign: 'right' }}>
                                                    <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                                                        <button onClick={() => openEditModal(act)} className="btn btn-sm btn-outline" style={{ padding: '0.25rem 0.5rem' }}><Icon name="Pencil" size={16} inline /> Edit</button>
                                                        <button onClick={() => handleDelete(act.id)} className="btn btn-sm btn-outline" style={{ padding: '0.25rem 0.5rem', color: '#ef4444', borderColor: '#ef4444' }}><Icon name="Trash2" size={16} inline /> Hapus</button>
                                                    </div>
                                                </td>
                                            )}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {/* Add/Edit Modal */}
            {showModal && (
                <div className="modal-overlay">
                    <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
                        <div className="modal-header">
                            <h3 className="modal-title">{editData ? 'Edit Aktivitas' : 'Tambah Aktivitas'}</h3>
                            <button className="modal-close" onClick={() => setShowModal(false)}><Icon name="X" size={16} /></button>
                        </div>
                        <form onSubmit={handleSave}>
                            <div className="modal-body">
                                {error && <div className="alert alert-danger mb-3"><span className="alert-icon"><Icon name="AlertTriangle" size={16} inline /></span> {error}</div>}

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                                    <div className="form-group">
                                        <label className="form-label">Driver</label>
                                        <select className="form-input form-select" value={formData.user_id}
                                            onChange={e => handleDriverSelect(parseInt(e.target.value))}
                                            disabled={!!editData} required>
                                            <option value="">Pilih Driver...</option>
                                            {drivers.map(d => <option key={d.id} value={d.id}>{driverOptionLabel(d)}</option>)}
                                        </select>
                                        {drivers.length === 0 && (
                                            <p style={{ margin: '0.35rem 0 0', fontSize: '0.75rem', color: 'var(--gray-500)' }}>
                                                Belum ada karyawan yang cocok. Atur divisi, departemen, atau jabatan di Pengaturan.
                                            </p>
                                        )}
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Tanggal</label>
                                        <input className="form-input" type="date" value={formData.activity_date}
                                            onChange={e => setFormData(prev => ({ ...prev, activity_date: e.target.value }))}
                                            required />
                                    </div>
                                </div>

                                {/* Vehicle selection for today */}
                                {(() => {
                                    const modalDriver = drivers.find(d => String(d.id) === String(formData.user_id));
                                    const defaultVeh = vehicleTypes.find(v => String(v.id) === String(modalDriver?.vehicle_type_id));
                                    const currentVeh = vehicleTypes.find(v => String(v.id) === String(formData.vehicle_type_id));
                                    const defaultMaster = findStandardSalary(salaryRates, modalDriver, modalDriver?.vehicle_type_id);
                                    const currentMaster = findStandardSalary(salaryRates, modalDriver, formData.vehicle_type_id || modalDriver?.vehicle_type_id);
                                    const defaultRate = defaultMaster != null
                                        ? defaultMaster
                                        : (parseFloat(defaultVeh?.daily_rate) || parseFloat(modalDriver?.vehicle_daily_rate) || parseFloat(modalDriver?.basic_salary) || 0);
                                    const currentRate = currentMaster != null
                                        ? currentMaster
                                        : (parseFloat(currentVeh?.daily_rate) || defaultRate);
                                    const isUpgraded = currentVeh && defaultVeh && currentRate > defaultRate;
                                    const isLowered = currentVeh && defaultVeh && currentRate < defaultRate;

                                    return (
                                        <div className="form-group" style={{ marginBottom: '1rem' }}>
                                            <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <span>Kendaraan yang Dibawa Hari Ini</span>
                                                {defaultVeh && (
                                                    <span style={{ fontSize: '0.75rem', color: 'var(--gray-400)' }}>
                                                        Standar: <strong style={{ color: 'var(--gray-200)' }}>{defaultVeh.name}</strong> ({formatCurrency(defaultRate)}/hari)
                                                    </span>
                                                )}
                                            </label>
                                            <select 
                                                className="form-input form-select" 
                                                value={formData.vehicle_type_id || ''}
                                                onChange={e => setFormData(prev => ({ ...prev, vehicle_type_id: e.target.value ? parseInt(e.target.value) : '' }))}
                                            >
                                                <option value="">Ikuti Kendaraan Standar Driver</option>
                                                {vehicleTypes.map(vt => {
                                                    const masterRate = findStandardSalary(salaryRates, modalDriver, vt.id);
                                                    const shownRate = masterRate != null ? masterRate : vt.daily_rate;
                                                    return (
                                                        <option key={vt.id} value={vt.id}>
                                                            {vt.name} — {formatCurrency(shownRate)} / hari
                                                        </option>
                                                    );
                                                })}
                                            </select>
                                            {isUpgraded && (
                                                <div style={{ marginTop: '0.4rem', fontSize: '0.75rem', color: '#10b981', display: 'flex', alignItems: 'center', gap: '0.35rem', background: 'rgba(16,185,129,0.1)', padding: '0.4rem 0.6rem', borderRadius: 6 }}>
                                                    <Icon name="CheckCircle2" size={14} inline /> 
                                                    <span><strong>Penyesuaian Armada:</strong> Bawa {currentVeh.name}, gaji harian naik menjadi <strong>{formatCurrency(currentRate)}</strong> untuk hari ini.</span>
                                                </div>
                                            )}
                                            {isLowered && (
                                                <div style={{ marginTop: '0.4rem', fontSize: '0.75rem', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '0.35rem', background: 'rgba(56,189,248,0.1)', padding: '0.4rem 0.6rem', borderRadius: 6 }}>
                                                    <Icon name="Info" size={14} inline /> 
                                                    <span><strong>Jaminan Tarif Minimum:</strong> Bawa {currentVeh.name}, gaji tetap mengikuti standar {defaultVeh.name} (<strong>{formatCurrency(defaultRate)}</strong>). Tidak dipotong!</span>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()}

                                {/* Driver options */}
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem', margin: '1rem 0' }}>
                                    {/* Subuh Toggle */}
                                    <div onClick={() => setFormData(prev => ({ ...prev, is_subuh: !prev.is_subuh }))}
                                        style={{
                                            padding: '1rem', borderRadius: 'var(--radius-md)', textAlign: 'center', cursor: 'pointer',
                                            background: formData.is_subuh ? 'rgba(99,102,241,0.2)' : 'rgba(255,255,255,0.03)',
                                            border: formData.is_subuh ? '2px solid #6366f1' : '2px solid rgba(255,255,255,0.1)',
                                            transition: 'all 0.2s'
                                        }}>
                                        <div style={{ fontSize: '1.5rem', marginBottom: 4 }}><Icon name="Moon" size={16} inline /></div>
                                        <div style={{ fontSize: '0.8rem', fontWeight: 600, color: formData.is_subuh ? '#818cf8' : 'var(--gray-400)' }}>
                                            Jalan Subuh
                                        </div>
                                        <div style={{ fontSize: '0.7rem', color: 'var(--gray-500)', marginTop: 2 }}>
                                            {formData.is_subuh ? 'Aktif' : 'Tidak'}
                                        </div>
                                    </div>

                                    {/* RIT Counter */}
                                    <div style={{
                                        padding: '1rem', borderRadius: 'var(--radius-md)', textAlign: 'center',
                                        background: 'rgba(245,158,11,0.1)', border: '2px solid rgba(245,158,11,0.3)'
                                    }}>
                                        <div style={{ fontSize: '1.5rem', marginBottom: 4 }}><Icon name="RefreshCw" size={16} inline /></div>
                                        <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#fbbf24', marginBottom: 6 }}>Jumlah RIT</div>
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
                                            <button type="button" onClick={() => {
                                                setFormData(prev => {
                                                    const newCount = Math.max(1, prev.rit_count - 1);
                                                    const totalRitase = Math.max(0, newCount - 1);
                                                    // auto-adjust dekat/jauh if needed
                                                    let d = prev.ritase_dekat, j = prev.ritase_jauh;
                                                    if (d + j > totalRitase) {
                                                        if (d > totalRitase) { d = totalRitase; j = 0; }
                                                        else { j = totalRitase - d; }
                                                    }
                                                    return { ...prev, rit_count: newCount, ritase_dekat: d, ritase_jauh: j };
                                                });
                                            }}
                                                style={{
                                                    width: 28, height: 28, borderRadius: '50%', border: 'none',
                                                    background: 'var(--gray-600)', color: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '1rem'
                                                }}>−</button>
                                            <span style={{ fontSize: '1.2rem', fontWeight: 700, color: '#fbbf24', minWidth: 24 }}>{formData.rit_count}</span>
                                            <button type="button" onClick={() => {
                                                setFormData(prev => {
                                                    const newCount = prev.rit_count + 1;
                                                    // default new ritase to dekat
                                                    return { ...prev, rit_count: newCount, ritase_dekat: prev.ritase_dekat + 1 };
                                                });
                                            }}
                                                style={{
                                                    width: 28, height: 28, borderRadius: '50%', border: 'none',
                                                    background: 'var(--gray-600)', color: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '1rem'
                                                }}>+</button>
                                        </div>
                                    </div>

                                    {/* Overnight Toggle */}
                                    <div onClick={() => setFormData(prev => ({ ...prev, is_overnight: !prev.is_overnight }))}
                                        style={{
                                            padding: '1rem', borderRadius: 'var(--radius-md)', textAlign: 'center', cursor: 'pointer',
                                            background: formData.is_overnight ? 'rgba(239,68,68,0.2)' : 'rgba(255,255,255,0.03)',
                                            border: formData.is_overnight ? '2px solid #ef4444' : '2px solid rgba(255,255,255,0.1)',
                                            transition: 'all 0.2s'
                                        }}>
                                        <div style={{ fontSize: '1.5rem', marginBottom: 4 }}><Icon name="Building2" size={16} inline /></div>
                                        <div style={{ fontSize: '0.8rem', fontWeight: 600, color: formData.is_overnight ? '#f87171' : 'var(--gray-400)' }}>
                                            Menginap
                                        </div>
                                        <div style={{ fontSize: '0.7rem', color: 'var(--gray-500)', marginTop: 2 }}>
                                            {formData.is_overnight ? 'Aktif' : 'Tidak'}
                                        </div>
                                    </div>
                                </div>

                                {/* Ritase Info Banner & Selection */}
                                {formData.rit_count > 1 && (
                                    <div style={{
                                        padding: '1rem', borderRadius: 'var(--radius-md)',
                                        background: 'rgba(139,92,246,0.1)', border: '1px solid rgba(139,92,246,0.3)',
                                        marginBottom: '1rem'
                                    }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                                            <span style={{ fontSize: '1.5rem' }}><Icon name="Truck" size={16} inline /></span>
                                            <div>
                                                <div style={{ fontWeight: 700, color: '#c4b5fd', fontSize: '0.85rem' }}>
                                                    Ritase Tambahan: {formData.rit_count - 1} trip
                                                </div>
                                                <div style={{ fontSize: '0.75rem', color: 'var(--gray-400)' }}>
                                                    Alokasikan ke jarak dekat atau jarak jauh.
                                                </div>
                                            </div>
                                        </div>

                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                                            <div>
                                                <label className="form-label" style={{ fontSize: '0.75rem', color: '#c4b5fd' }}>Ritase Dekat</label>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                    <button type="button" onClick={() => {
                                                        const newVal = Math.max(0, formData.ritase_dekat - 1);
                                                        setFormData(prev => ({ ...prev, ritase_dekat: newVal, ritase_jauh: (prev.rit_count - 1) - newVal }));
                                                    }} style={{ width: 28, height: 28, borderRadius: '50%', border: 'none', background: 'var(--gray-600)', color: '#fff', cursor: 'pointer' }}>−</button>
                                                    <span style={{ fontSize: '1.1rem', fontWeight: 700, minWidth: 24, textAlign: 'center' }}>{formData.ritase_dekat}</span>
                                                    <button type="button" onClick={() => {
                                                        const newVal = Math.min(formData.rit_count - 1, formData.ritase_dekat + 1);
                                                        setFormData(prev => ({ ...prev, ritase_dekat: newVal, ritase_jauh: (prev.rit_count - 1) - newVal }));
                                                    }} style={{ width: 28, height: 28, borderRadius: '50%', border: 'none', background: 'var(--gray-600)', color: '#fff', cursor: 'pointer' }}>+</button>
                                                </div>
                                            </div>
                                            <div>
                                                <label className="form-label" style={{ fontSize: '0.75rem', color: '#d8b4fe' }}>Ritase Jauh</label>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                    <button type="button" onClick={() => {
                                                        const newVal = Math.max(0, formData.ritase_jauh - 1);
                                                        setFormData(prev => ({ ...prev, ritase_jauh: newVal, ritase_dekat: (prev.rit_count - 1) - newVal }));
                                                    }} style={{ width: 28, height: 28, borderRadius: '50%', border: 'none', background: 'var(--gray-600)', color: '#fff', cursor: 'pointer' }}>−</button>
                                                    <span style={{ fontSize: '1.1rem', fontWeight: 700, minWidth: 24, textAlign: 'center' }}>{formData.ritase_jauh}</span>
                                                    <button type="button" onClick={() => {
                                                        const newVal = Math.min(formData.rit_count - 1, formData.ritase_jauh + 1);
                                                        setFormData(prev => ({ ...prev, ritase_jauh: newVal, ritase_dekat: (prev.rit_count - 1) - newVal }));
                                                    }} style={{ width: 28, height: 28, borderRadius: '50%', border: 'none', background: 'var(--gray-600)', color: '#fff', cursor: 'pointer' }}>+</button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {formData.is_subuh && (
                                    <div className="form-group">
                                        <label className="form-label">Jam Berangkat</label>
                                        <input className="form-input" type="time" value={formData.departure_time}
                                            onChange={e => setFormData(prev => ({ ...prev, departure_time: e.target.value }))} />
                                    </div>
                                )}

                                <div className="form-group">
                                    <label className="form-label">Keterangan</label>
                                    <textarea className="form-input" rows={2} value={formData.notes}
                                        onChange={e => setFormData(prev => ({ ...prev, notes: e.target.value }))}
                                        placeholder="Keterangan (opsional)" />
                                </div>
                            </div>
                            <div className="modal-footer">
                                {editData && canManage && (
                                    <button type="button" className="btn" onClick={() => { setShowModal(false); handleDelete(editData.id); }}
                                        style={{ marginRight: 'auto', background: 'rgba(239,68,68,0.2)', color: '#f87171', border: 'none', padding: '0.5rem 1rem', borderRadius: 'var(--radius-md)', cursor: 'pointer' }}>
                                        <Icon name="Trash2" size={16} inline /> Hapus
                                    </button>
                                )}
                                <button type="button" className="btn btn-outline" onClick={() => setShowModal(false)}>Batal</button>
                                <button type="submit" className="btn btn-primary" disabled={saving}>
                                    {saving ? 'Menyimpan...' : 'Simpan'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
