import Icon from '../components/Icon';
import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import ListPagination, { slicePage } from '../components/ListPagination';

const API = import.meta.env.VITE_API || '';

const MONTHS = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const PERIOD_MODES = [
    { value: 'month', label: 'Per Bulan' },
    { value: 'range', label: 'Dari-Sampai Bulan' },
    { value: 'year', label: 'Satu Tahun' }
];

function periodLabel(item) {
    const type = item.period_type || 'month';
    const startMonth = MONTHS[(item.period_month || 1) - 1];
    const endMonth = MONTHS[((item.period_end_month || item.period_month) || 1) - 1];
    const startYear = item.period_year;
    const endYear = item.period_end_year || item.period_year;
    if (type === 'year') return `Tahun ${startYear}`;
    if (type === 'range') return `${startMonth} ${startYear} – ${endMonth} ${endYear}`;
    return `${startMonth} ${startYear}`;
}

function applyPeriodMode(current, mode) {
    if (mode === 'year') {
        return {
            ...current,
            period_type: 'year',
            period_month: 1,
            period_end_month: 12,
            period_end_year: current.period_year
        };
    }
    if (mode === 'range') {
        return {
            ...current,
            period_type: 'range',
            period_end_month: current.period_end_month || current.period_month,
            period_end_year: current.period_end_year || current.period_year
        };
    }
    return {
        ...current,
        period_type: 'month',
        period_end_month: current.period_month,
        period_end_year: current.period_year
    };
}

function periodQuery(mode, month, year, endMonth, endYear) {
    const params = new URLSearchParams({ mode, year: String(year) });
    if (mode === 'month') {
        params.set('month', String(month));
    } else if (mode === 'range') {
        params.set('start_month', String(month));
        params.set('start_year', String(year));
        params.set('end_month', String(endMonth));
        params.set('end_year', String(endYear));
    }
    return params.toString();
}

const DEFAULT_WEIGHTS = { attendance: 40, attitude: 30, performance: 30 };

function weightTotal(weights) {
    return Math.round(((Number(weights.attendance) || 0) + (Number(weights.attitude) || 0) + (Number(weights.performance) || 0)) * 100) / 100;
}

function getGradeColor(grade) {
    switch (grade) {
        case 'A': return 'badge-success';
        case 'B': return 'badge-primary';
        case 'C': return 'badge-warning';
        case 'D': return 'badge-danger';
        default: return 'badge-danger';
    }
}

export default function AdminAssessments() {
    const { user } = useAuth();
    const [assessments, setAssessments] = useState([]);
    const [employees, setEmployees] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showModal, setShowModal] = useState(false);
    const [calculating, setCalculating] = useState(false);

    const now = new Date();
    const [filterMode, setFilterMode] = useState('month');
    const [filterMonth, setFilterMonth] = useState(now.getMonth() + 1);
    const [filterYear, setFilterYear] = useState(now.getFullYear());
    const [filterEndMonth, setFilterEndMonth] = useState(now.getMonth() + 1);
    const [filterEndYear, setFilterEndYear] = useState(now.getFullYear());

    const [form, setForm] = useState({
        user_id: '',
        period_type: 'month',
        period_month: now.getMonth() + 1,
        period_year: now.getFullYear(),
        period_end_month: now.getMonth() + 1,
        period_end_year: now.getFullYear(),
        total_working_days: 0,
        present_days: 0,
        late_days: 0,
        absent_days: 0,
        leave_days: 0,
        overtime_days: 0,
        attendance_score: 0,
        attitude_score: 80,
        performance_score: 80,
        notes: ''
    });

    const [editId, setEditId] = useState(null);
    const [lookupQuery, setLookupQuery] = useState('');
    const [lookupOpen, setLookupOpen] = useState(false);
    const [lookupPage, setLookupPage] = useState(1);
    const [weights, setWeights] = useState(DEFAULT_WEIGHTS);
    const [weightForm, setWeightForm] = useState(DEFAULT_WEIGHTS);
    const [savingWeights, setSavingWeights] = useState(false);

    const token = localStorage.getItem('token');
    const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };

    useEffect(() => {
        fetchAssessments();
        fetchEmployees();
    }, [filterMode, filterMonth, filterYear, filterEndMonth, filterEndYear]);

    useEffect(() => {
        fetchWeights();
    }, []);

    async function fetchAssessments() {
        try {
            setLoading(true);
            const query = periodQuery(filterMode, filterMonth, filterYear, filterEndMonth, filterEndYear);
            const res = await fetch(`${API}/api/assessments?${query}`, { headers });
            if (res.ok) {
                const data = await res.json();
                setAssessments(data);
            }
        } catch (err) {
            console.error('Fetch assessments error:', err);
        } finally {
            setLoading(false);
        }
    }

    async function fetchWeights() {
        try {
            const res = await fetch(`${API}/api/assessments/weights`, { headers });
            if (res.ok) {
                const data = await res.json();
                const next = {
                    attendance: Number.isFinite(Number(data.attendance)) ? Number(data.attendance) : DEFAULT_WEIGHTS.attendance,
                    attitude: Number.isFinite(Number(data.attitude)) ? Number(data.attitude) : DEFAULT_WEIGHTS.attitude,
                    performance: Number.isFinite(Number(data.performance)) ? Number(data.performance) : DEFAULT_WEIGHTS.performance
                };
                setWeights(next);
                setWeightForm(next);
            }
        } catch (err) {
            console.error('Fetch assessment weights error:', err);
        }
    }

    async function saveWeights() {
        const next = {
            attendance: Number(weightForm.attendance),
            attitude: Number(weightForm.attitude),
            performance: Number(weightForm.performance)
        };
        if ([next.attendance, next.attitude, next.performance].some((value) => !Number.isFinite(value) || value < 0 || value > 100)) {
            alert('Setiap persentase harus antara 0 dan 100');
            return;
        }
        if (weightTotal(next) !== 100) {
            alert('Total persentase kehadiran, sikap, dan kinerja harus 100%');
            return;
        }
        try {
            setSavingWeights(true);
            const res = await fetch(`${API}/api/assessments/weights`, {
                method: 'PUT',
                headers,
                body: JSON.stringify(next)
            });
            const data = await res.json();
            if (!res.ok) {
                alert(data.error || 'Gagal menyimpan persentase');
                return;
            }
            const saved = {
                attendance: Number(data.attendance),
                attitude: Number(data.attitude),
                performance: Number(data.performance)
            };
            setWeights(saved);
            setWeightForm(saved);
            fetchAssessments();
        } catch (err) {
            console.error('Save assessment weights error:', err);
            alert('Gagal menyimpan persentase');
        } finally {
            setSavingWeights(false);
        }
    }

    async function fetchEmployees() {
        try {
            const res = await fetch(`${API}/api/assessments/employees`, { headers });
            if (res.ok) {
                const data = await res.json();
                setEmployees(data);
            }
        } catch (err) {
            console.error('Fetch employees error:', err);
        }
    }

    async function calculateScore() {
        if (!form.user_id) return alert('Pilih karyawan terlebih dahulu');
        if (form.period_type === 'range' && (form.period_end_year < form.period_year || (form.period_end_year === form.period_year && form.period_end_month < form.period_month))) {
            return alert('Periode akhir harus sama atau setelah periode awal');
        }
        try {
            setCalculating(true);
            const query = periodQuery(form.period_type, form.period_month, form.period_year, form.period_end_month, form.period_end_year);
            const res = await fetch(
                `${API}/api/assessments/calculate/${form.user_id}?${query}`,
                { headers }
            );
            const data = await res.json();
            if (res.ok) {
                setForm(prev => ({
                    ...prev,
                    total_working_days: data.stats.total_working_days,
                    present_days: data.stats.present_days,
                    late_days: data.stats.late_days,
                    absent_days: data.stats.absent_days,
                    leave_days: data.stats.leave_days,
                    overtime_days: data.stats.overtime_days,
                    attendance_score: data.stats.attendance_score
                }));
            } else {
                alert(data.error || 'Gagal menghitung penilaian');
            }
        } catch (err) {
            console.error('Calculate error:', err);
        } finally {
            setCalculating(false);
        }
    }

    const selectedEmployee = employees.find((emp) => String(emp.id) === String(form.user_id));
    const selectedLabel = selectedEmployee ? `${selectedEmployee.name} (${selectedEmployee.employee_id})` : '';
    const employeeMatches = useMemo(() => {
        const query = lookupQuery.trim().toLowerCase();
        const filtering = query && query !== selectedLabel.toLowerCase();
        if (!filtering) return employees;
        return employees.filter((emp) => `${emp.name || ''} ${emp.employee_id || ''} ${emp.department || ''} ${emp.division || ''}`.toLowerCase().includes(query));
    }, [employees, lookupQuery, selectedLabel]);
    const pagedEmployees = slicePage(employeeMatches, lookupPage, 6);

    useEffect(() => {
        setLookupPage(1);
    }, [lookupQuery]);

    async function handleSubmit(e) {
        e.preventDefault();
        if (!form.user_id) {
            alert('Pilih karyawan terlebih dahulu');
            return;
        }
        if (form.period_type === 'range' && (form.period_end_year < form.period_year || (form.period_end_year === form.period_year && form.period_end_month < form.period_month))) {
            alert('Periode akhir harus sama atau setelah periode awal');
            return;
        }
        try {
            const url = editId ? `${API}/api/assessments/${editId}` : `${API}/api/assessments`;
            const method = editId ? 'PUT' : 'POST';
            const res = await fetch(url, {
                method,
                headers,
                body: JSON.stringify(form)
            });
            if (res.ok) {
                setShowModal(false);
                resetForm();
                fetchAssessments();
            } else {
                const data = await res.json();
                alert(data.error || 'Gagal menyimpan');
            }
        } catch (err) {
            console.error('Submit error:', err);
        }
    }

    async function handleDelete(id) {
        if (!confirm('Hapus penilaian ini?')) return;
        try {
            const res = await fetch(`${API}/api/assessments/${id}`, { method: 'DELETE', headers });
            if (res.ok) fetchAssessments();
        } catch (err) {
            console.error('Delete error:', err);
        }
    }

    function resetForm() {
        setForm({
            user_id: '',
            period_type: filterMode,
            period_month: filterMode === 'year' ? 1 : filterMonth,
            period_year: filterYear,
            period_end_month: filterMode === 'year' ? 12 : (filterMode === 'range' ? filterEndMonth : filterMonth),
            period_end_year: filterMode === 'range' ? filterEndYear : filterYear,
            total_working_days: 0,
            present_days: 0,
            late_days: 0,
            absent_days: 0,
            leave_days: 0,
            overtime_days: 0,
            attendance_score: 0,
            attitude_score: 80,
            performance_score: 80,
            notes: ''
        });
        setEditId(null);
        setLookupQuery('');
        setLookupOpen(false);
        setLookupPage(1);
    }

    function chooseEmployee(emp) {
        setForm((current) => ({ ...current, user_id: emp.id }));
        setLookupQuery(`${emp.name} (${emp.employee_id})`);
        setLookupOpen(false);
    }

    function openEdit(a) {
        setForm({
            user_id: a.user_id,
            period_type: a.period_type || 'month',
            period_month: a.period_month,
            period_year: a.period_year,
            period_end_month: a.period_end_month || a.period_month,
            period_end_year: a.period_end_year || a.period_year,
            total_working_days: a.total_working_days,
            present_days: a.present_days,
            late_days: a.late_days,
            absent_days: a.absent_days,
            leave_days: a.leave_days,
            overtime_days: a.overtime_days,
            attendance_score: parseFloat(a.attendance_score),
            attitude_score: parseFloat(a.attitude_score),
            performance_score: parseFloat(a.performance_score),
            notes: a.notes || ''
        });
        setEditId(a.id);
        setLookupQuery(a.employee_name ? `${a.employee_name} (${a.emp_id})` : '');
        setLookupOpen(false);
        setShowModal(true);
    }

    function openNew() {
        resetForm();
        setLookupOpen(true);
        setShowModal(true);
    }

    // Calculate preview final score
    const previewFinalScore = ((parseFloat(form.attendance_score) || 0) * weights.attendance / 100) +
        ((parseFloat(form.attitude_score) || 0) * weights.attitude / 100) +
        ((parseFloat(form.performance_score) || 0) * weights.performance / 100);
    let previewGrade = 'E';
    if (previewFinalScore >= 90) previewGrade = 'A';
    else if (previewFinalScore >= 80) previewGrade = 'B';
    else if (previewFinalScore >= 70) previewGrade = 'C';
    else if (previewFinalScore >= 60) previewGrade = 'D';

    // Summary stats
    const avgScore = assessments.length > 0
        ? (assessments.reduce((s, a) => s + parseFloat(a.final_score), 0) / assessments.length).toFixed(1)
        : 0;
    const gradeA = assessments.filter(a => a.grade === 'A').length;
    const gradeB = assessments.filter(a => a.grade === 'B').length;
    const gradeLow = assessments.filter(a => a.grade === 'D' || a.grade === 'E').length;

    return (
        <div>
            <div className="page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                    <h1 className="page-title"><Icon name="ClipboardList" size={16} inline /> Nilai Kedisiplinan</h1>
                    <p className="page-subtitle">Evaluasi kedisiplinan pegawai berdasarkan kehadiran</p>
                </div>
                <button className="btn btn-primary" onClick={openNew} style={{ marginTop: '0.25rem' }}>+ Buat Penilaian</button>
            </div>

            {/* Summary Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
                <div className="card status-card">
                    <div className="status-card-icon primary"><Icon name="BarChart3" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>Total Penilaian</h3>
                        <p>{assessments.length}</p>
                    </div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon success">⭐</div>
                    <div className="status-card-content">
                        <h3>Rata-rata Skor</h3>
                        <p>{avgScore}</p>
                    </div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon success"><Icon name="Trophy" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>Grade A & B</h3>
                        <p>{gradeA + gradeB}</p>
                    </div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon danger"><Icon name="AlertTriangle" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>Grade D & E</h3>
                        <p>{gradeLow}</p>
                    </div>
                </div>
            </div>

            {/* Filter */}
            <div className="card" style={{ marginBottom: '1.5rem' }}>
                <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Periode</label>
                        <select className="form-input form-select" value={filterMode}
                            onChange={e => {
                                const mode = e.target.value;
                                setFilterMode(mode);
                                if (mode === 'year') {
                                    setFilterMonth(1);
                                    setFilterEndMonth(12);
                                    setFilterEndYear(filterYear);
                                } else if (mode === 'month') {
                                    setFilterEndMonth(filterMonth);
                                    setFilterEndYear(filterYear);
                                }
                            }}
                            style={{ width: '190px' }}>
                            {PERIOD_MODES.map((mode) => (
                                <option key={mode.value} value={mode.value}>{mode.label}</option>
                            ))}
                        </select>
                    </div>
                    {filterMode !== 'year' && (
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">{filterMode === 'range' ? 'Dari Bulan' : 'Bulan'}</label>
                            <select className="form-input form-select" value={filterMonth}
                                onChange={e => {
                                    const month = parseInt(e.target.value);
                                    setFilterMonth(month);
                                    if (filterMode === 'month') {
                                        setFilterEndMonth(month);
                                        setFilterEndYear(filterYear);
                                    }
                                }}
                                style={{ width: '160px' }}>
                                {MONTHS.map((m, i) => (
                                    <option key={i} value={i + 1}>{m}</option>
                                ))}
                            </select>
                        </div>
                    )}
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">{filterMode === 'range' ? 'Dari Tahun' : 'Tahun'}</label>
                        <select className="form-input form-select" value={filterYear}
                            onChange={e => {
                                const year = parseInt(e.target.value);
                                setFilterYear(year);
                                if (filterMode !== 'range') setFilterEndYear(year);
                            }}
                            style={{ width: '120px' }}>
                            {[2024, 2025, 2026, 2027].map(y => (
                                <option key={y} value={y}>{y}</option>
                            ))}
                        </select>
                    </div>
                    {filterMode === 'range' && (
                        <>
                            <div className="form-group" style={{ marginBottom: 0 }}>
                                <label className="form-label">Sampai Bulan</label>
                                <select className="form-input form-select" value={filterEndMonth}
                                    onChange={e => setFilterEndMonth(parseInt(e.target.value))}
                                    style={{ width: '160px' }}>
                                    {MONTHS.map((m, i) => (
                                        <option key={i} value={i + 1}>{m}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="form-group" style={{ marginBottom: 0 }}>
                                <label className="form-label">Sampai Tahun</label>
                                <select className="form-input form-select" value={filterEndYear}
                                    onChange={e => setFilterEndYear(parseInt(e.target.value))}
                                    style={{ width: '120px' }}>
                                    {[2024, 2025, 2026, 2027].map(y => (
                                        <option key={y} value={y}>{y}</option>
                                    ))}
                                </select>
                            </div>
                        </>
                    )}
                </div>
            </div>

            <div className="card" style={{ marginBottom: '1.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-start', marginBottom: '1rem' }}>
                    <div>
                        <h3 style={{ margin: 0, fontSize: '1rem' }}>Persentase Perhitungan</h3>
                        <p style={{ margin: '0.35rem 0 0', color: 'var(--gray-500)', fontSize: '0.85rem' }}>
                            Atur bobot skor kehadiran, sikap, dan kinerja. Total harus 100%.
                        </p>
                    </div>
                    <div style={{ fontWeight: 700, color: weightTotal(weightForm) === 100 ? 'var(--success-500)' : 'var(--danger-500)' }}>
                        Total {weightTotal(weightForm)}%
                    </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '1rem', alignItems: 'end' }}>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Kehadiran (%)</label>
                        <input type="number" className="form-input" min="0" max="100" step="0.01"
                            value={weightForm.attendance}
                            onChange={e => setWeightForm((current) => ({ ...current, attendance: e.target.value }))} />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Sikap (%)</label>
                        <input type="number" className="form-input" min="0" max="100" step="0.01"
                            value={weightForm.attitude}
                            onChange={e => setWeightForm((current) => ({ ...current, attitude: e.target.value }))} />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Kinerja (%)</label>
                        <input type="number" className="form-input" min="0" max="100" step="0.01"
                            value={weightForm.performance}
                            onChange={e => setWeightForm((current) => ({ ...current, performance: e.target.value }))} />
                    </div>
                    <button type="button" className="btn btn-primary" onClick={saveWeights} disabled={savingWeights}>
                        {savingWeights ? 'Menyimpan...' : 'Simpan Persentase'}
                    </button>
                </div>
            </div>

            {/* Assessments Table */}
            <div className="card">
                {loading ? (
                    <div style={{ textAlign: 'center', padding: '2rem' }}>
                        <div className="loading-spinner" />
                    </div>
                ) : assessments.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--gray-400)' }}>
                        <p style={{ fontSize: '3rem', marginBottom: '1rem' }}><Icon name="ClipboardList" size={16} inline /></p>
                        <p>Belum ada penilaian untuk periode ini</p>
                        <button className="btn btn-primary" style={{ marginTop: '1rem' }} onClick={openNew}>
                            + Buat Penilaian Pertama
                        </button>
                    </div>
                ) : (
                    <div className="table-container">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Karyawan</th>
                                    <th>Periode</th>
                                    <th>Departemen</th>
                                    <th>Hadir</th>
                                    <th>Telat</th>
                                    <th>Absen</th>
                                    <th>Skor Kehadiran ({weights.attendance}%)</th>
                                    <th>Skor Sikap ({weights.attitude}%)</th>
                                    <th>Skor Kinerja ({weights.performance}%)</th>
                                    <th>Skor Akhir</th>
                                    <th>Grade</th>
                                    <th>Aksi</th>
                                </tr>
                            </thead>
                            <tbody>
                                {assessments.map(a => (
                                    <tr key={a.id}>
                                        <td>
                                            <div style={{ fontWeight: 600 }}>{a.employee_name}</div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--gray-400)' }}>{a.emp_id}</div>
                                        </td>
                                        <td>{periodLabel(a)}</td>
                                        <td>{a.department || '-'}</td>
                                        <td>{a.present_days}/{a.total_working_days}</td>
                                        <td style={{ color: a.late_days > 0 ? 'var(--warning-500)' : 'inherit' }}>
                                            {a.late_days}
                                        </td>
                                        <td style={{ color: a.absent_days > 0 ? 'var(--danger-500)' : 'inherit' }}>
                                            {a.absent_days}
                                        </td>
                                        <td>{parseFloat(a.attendance_score).toFixed(1)}</td>
                                        <td>{parseFloat(a.attitude_score).toFixed(1)}</td>
                                        <td>{parseFloat(a.performance_score).toFixed(1)}</td>
                                        <td style={{ fontWeight: 700, fontSize: '1.1rem' }}>
                                            {parseFloat(a.final_score).toFixed(1)}
                                        </td>
                                        <td>
                                            <span className={`badge ${getGradeColor(a.grade)}`} style={{ fontSize: '1rem', padding: '0.4rem 1rem' }}>
                                                {a.grade}
                                            </span>
                                        </td>
                                        <td>
                                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                                <button className="btn btn-outline" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
                                                    onClick={() => openEdit(a)}><Icon name="Pencil" size={16} inline /></button>
                                                <button className="btn btn-danger" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
                                                    onClick={() => handleDelete(a.id)}><Icon name="Trash2" size={16} inline /></button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Modal */}
            {showModal && (
                <div className="modal-overlay">
                    <div className="modal-content" onClick={e => e.stopPropagation()} style={{
                        maxWidth: '920px',
                        width: '95%',
                        maxHeight: '92vh',
                        display: 'flex',
                        flexDirection: 'column',
                        overflow: 'hidden'
                    }}>
                        <div className="modal-header">
                            <h2 className="modal-title">{editId ? 'Edit Penilaian' : 'Buat Penilaian Baru'}</h2>
                            <button className="modal-close" onClick={() => setShowModal(false)}><Icon name="X" size={16} inline /></button>
                        </div>
                        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                            <div className="modal-body" style={{ overflowY: 'auto', flex: 1 }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(180px, 1fr)', gap: '1rem' }}>
                                <div className="form-group assessment-employee-lookup">
                                    <label className="form-label">Karyawan *</label>
                                    <input
                                        type="search"
                                        className="form-input"
                                        placeholder="Cari nama atau ID karyawan"
                                        value={lookupQuery}
                                        disabled={!!editId}
                                        onChange={(event) => {
                                            const value = event.target.value;
                                            setLookupQuery(value);
                                            setLookupOpen(true);
                                            if (selectedLabel && value !== selectedLabel) {
                                                setForm((current) => ({ ...current, user_id: '' }));
                                            }
                                        }}
                                        onClick={() => { if (!editId) setLookupOpen(true); }}
                                        onFocus={() => { if (!editId) setLookupOpen(true); }}
                                        onBlur={() => setTimeout(() => setLookupOpen(false), 150)}
                                    />
                                    {lookupOpen && !editId && (
                                        <div className="report-lookup-list" onMouseDown={(event) => event.preventDefault()}>
                                            {employeeMatches.length === 0 ? (
                                                <div className="report-lookup-empty">Karyawan tidak ditemukan</div>
                                            ) : pagedEmployees.items.map((emp) => (
                                                <button
                                                    type="button"
                                                    key={emp.id}
                                                    className="report-lookup-item"
                                                    onMouseDown={(event) => {
                                                        event.preventDefault();
                                                        chooseEmployee(emp);
                                                    }}
                                                >
                                                    <span>{emp.name}</span>
                                                    <small>{emp.employee_id}{emp.department || emp.division ? ` · ${emp.department || emp.division}` : ''}</small>
                                                </button>
                                            ))}
                                            <div className="report-lookup-pages">
                                                <ListPagination
                                                    page={pagedEmployees.pageSafe}
                                                    total={employeeMatches.length}
                                                    pageSize={6}
                                                    onPageChange={setLookupPage}
                                                    itemLabel="karyawan"
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Periode *</label>
                                    <select className="form-input form-select" value={form.period_type || 'month'}
                                        onChange={e => setForm(f => applyPeriodMode(f, e.target.value))}
                                        disabled={!!editId}>
                                        {PERIOD_MODES.map((mode) => (
                                            <option key={mode.value} value={mode.value}>{mode.label}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '1rem', marginBottom: '0.25rem' }}>
                                {form.period_type !== 'year' && (
                                    <div className="form-group">
                                        <label className="form-label">{form.period_type === 'range' ? 'Dari Bulan *' : 'Bulan *'}</label>
                                        <select className="form-input form-select" value={form.period_month}
                                            onChange={e => {
                                                const month = parseInt(e.target.value);
                                                setForm(f => ({
                                                    ...f,
                                                    period_month: month,
                                                    period_end_month: f.period_type === 'month' ? month : f.period_end_month,
                                                    period_end_year: f.period_type === 'month' ? f.period_year : f.period_end_year
                                                }));
                                            }}
                                            disabled={!!editId}>
                                            {MONTHS.map((m, i) => (
                                                <option key={i} value={i + 1}>{m}</option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                                <div className="form-group">
                                    <label className="form-label">{form.period_type === 'range' ? 'Dari Tahun *' : 'Tahun *'}</label>
                                    <select className="form-input form-select" value={form.period_year}
                                        onChange={e => {
                                            const year = parseInt(e.target.value);
                                            setForm(f => ({
                                                ...f,
                                                period_year: year,
                                                period_end_year: f.period_type === 'range' ? f.period_end_year : year,
                                                period_month: f.period_type === 'year' ? 1 : f.period_month,
                                                period_end_month: f.period_type === 'year' ? 12 : (f.period_type === 'month' ? f.period_month : f.period_end_month)
                                            }));
                                        }}
                                        disabled={!!editId}>
                                        {[2024, 2025, 2026, 2027].map(y => (
                                            <option key={y} value={y}>{y}</option>
                                        ))}
                                    </select>
                                </div>
                                {form.period_type === 'range' && (
                                    <>
                                        <div className="form-group">
                                            <label className="form-label">Sampai Bulan *</label>
                                            <select className="form-input form-select" value={form.period_end_month}
                                                onChange={e => setForm(f => ({ ...f, period_end_month: parseInt(e.target.value) }))}
                                                disabled={!!editId}>
                                                {MONTHS.map((m, i) => (
                                                    <option key={i} value={i + 1}>{m}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="form-group">
                                            <label className="form-label">Sampai Tahun *</label>
                                            <select className="form-input form-select" value={form.period_end_year}
                                                onChange={e => setForm(f => ({ ...f, period_end_year: parseInt(e.target.value) }))}
                                                disabled={!!editId}>
                                                {[2024, 2025, 2026, 2027].map(y => (
                                                    <option key={y} value={y}>{y}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Auto-calculate button */}
                            <div style={{ marginBottom: '1rem' }}>
                                <button type="button" className="btn btn-success" onClick={calculateScore}
                                    disabled={calculating || !form.user_id} style={{ width: '100%' }}>
                                    {calculating ? 'Menghitung...' : 'Hitung Otomatis dari Data Kehadiran'}
                                </button>
                            </div>

                            {/* Attendance Stats */}
                            <div className="card" style={{ marginBottom: '1rem', background: 'rgba(59, 130, 246, 0.1)', border: '1px solid rgba(59, 130, 246, 0.2)' }}>
                                <h3 style={{ fontSize: '0.9rem', marginBottom: '0.75rem', color: 'var(--primary-400)' }}><Icon name="BarChart3" size={16} inline /> Data Kehadiran</h3>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem' }}>
                                    <div>
                                        <span style={{ fontSize: '0.75rem', color: 'var(--gray-400)' }}>Hari Kerja</span>
                                        <p style={{ fontWeight: 700, fontSize: '1.2rem' }}>{form.total_working_days}</p>
                                    </div>
                                    <div>
                                        <span style={{ fontSize: '0.75rem', color: 'var(--gray-400)' }}>Hadir</span>
                                        <p style={{ fontWeight: 700, fontSize: '1.2rem', color: 'var(--success-500)' }}>{form.present_days}</p>
                                    </div>
                                    <div>
                                        <span style={{ fontSize: '0.75rem', color: 'var(--gray-400)' }}>Terlambat</span>
                                        <p style={{ fontWeight: 700, fontSize: '1.2rem', color: 'var(--warning-500)' }}>{form.late_days}</p>
                                    </div>
                                    <div>
                                        <span style={{ fontSize: '0.75rem', color: 'var(--gray-400)' }}>Tidak Hadir</span>
                                        <p style={{ fontWeight: 700, fontSize: '1.2rem', color: 'var(--danger-500)' }}>{form.absent_days}</p>
                                    </div>
                                    <div>
                                        <span style={{ fontSize: '0.75rem', color: 'var(--gray-400)' }}>Cuti/Izin</span>
                                        <p style={{ fontWeight: 700, fontSize: '1.2rem' }}>{form.leave_days}</p>
                                    </div>
                                    <div>
                                        <span style={{ fontSize: '0.75rem', color: 'var(--gray-400)' }}>Lembur</span>
                                        <p style={{ fontWeight: 700, fontSize: '1.2rem', color: 'var(--primary-400)' }}>{form.overtime_days}</p>
                                    </div>
                                </div>
                            </div>

                            {/* Scores */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label className="form-label">Skor Kehadiran ({weights.attendance}%)</label>
                                    <input type="number" className="form-input" min="0" max="100" step="0.01"
                                        value={form.attendance_score}
                                        onChange={e => setForm(f => ({ ...f, attendance_score: e.target.value }))} />
                                </div>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label className="form-label">Skor Sikap ({weights.attitude}%)</label>
                                    <input type="number" className="form-input" min="0" max="100" step="0.01"
                                        value={form.attitude_score}
                                        onChange={e => setForm(f => ({ ...f, attitude_score: e.target.value }))} />
                                </div>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label className="form-label">Skor Kinerja ({weights.performance}%)</label>
                                    <input type="number" className="form-input" min="0" max="100" step="0.01"
                                        value={form.performance_score}
                                        onChange={e => setForm(f => ({ ...f, performance_score: e.target.value }))} />
                                </div>
                            </div>

                            {/* Preview Score */}
                            <div className="card" style={{
                                marginBottom: '1rem',
                                background: previewGrade === 'A' ? 'rgba(16, 185, 129, 0.1)' :
                                    previewGrade === 'B' ? 'rgba(59, 130, 246, 0.1)' :
                                        previewGrade === 'C' ? 'rgba(245, 158, 11, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                                textAlign: 'center',
                                padding: '1.25rem'
                            }}>
                                <div style={{ fontSize: '0.8rem', color: 'var(--gray-400)', marginBottom: '0.25rem' }}>Skor Akhir</div>
                                <div style={{ fontSize: '2rem', fontWeight: 800 }}>{previewFinalScore.toFixed(1)}</div>
                                <span className={`badge ${getGradeColor(previewGrade)}`} style={{ fontSize: '1.2rem', padding: '0.5rem 1.5rem', marginTop: '0.5rem' }}>
                                    Grade {previewGrade}
                                </span>
                            </div>

                            <div className="form-group" style={{ marginBottom: 0 }}>
                                <label className="form-label">Catatan</label>
                                <textarea className="form-input" rows="3" value={form.notes}
                                    onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                                    placeholder="Catatan tambahan..." />
                            </div>
                            </div>

                            <div className="modal-footer">
                                <button type="button" className="btn btn-outline" onClick={() => setShowModal(false)}>Batal</button>
                                <button type="submit" className="btn btn-primary">
                                    {editId ? 'Perbarui' : 'Simpan'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
