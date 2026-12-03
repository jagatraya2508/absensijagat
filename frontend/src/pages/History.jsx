import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { attendanceAPI, authAPI, reportsAPI } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import Icon from '../components/Icon';

const HISTORY_PAGE_SIZE = 10;

function toYmd(value) {
    if (!value) return '';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function todayYmd() {
    return toYmd(new Date());
}

function minutesOf(value) {
    if (!value) return null;
    const match = String(value).match(/(\d{1,2}):(\d{2})/);
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
}

function formatClock(value) {
    if (!value) return '';
    return new Date(value).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function formatDay(ymd) {
    const [year, month, day] = ymd.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString('id-ID', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
    });
}

function leaveLabel(leaveType) {
    switch (leaveType) {
        case 'late': return 'Izin terlambat';
        case 'leave': return 'Cuti';
        case 'sick': return 'Sakit';
        case 'change_off': return 'Tukar libur';
        default: return 'Izin';
    }
}

function buildRows(records) {
    const groups = new Map();
    for (const record of records || []) {
        const date = toYmd(record.recorded_at);
        if (!date) continue;
        const key = `${record.user_id || 'unknown'}|${date}`;
        if (!groups.has(key)) {
            groups.set(key, {
                key,
                date,
                user_id: record.user_id,
                name: record.user_name,
                employee_id: record.employee_id,
                position: record.position,
                department: record.department,
                photo: record.user_photo,
                shift_name: record.shift_name || '',
                schedule_in: record.schedule_in || '',
                schedule_out: record.schedule_out || '',
                schedule_break_start: record.schedule_break_start || '',
                schedule_break_end: record.schedule_break_end || '',
                checkIns: [],
                checkOuts: [],
                leave: null,
                off: false
            });
        }
        const group = groups.get(key);
        if (!group.shift_name && record.shift_name) {
            group.shift_name = record.shift_name;
            group.schedule_in = record.schedule_in || '';
            group.schedule_out = record.schedule_out || '';
            group.schedule_break_start = record.schedule_break_start || '';
            group.schedule_break_end = record.schedule_break_end || '';
        }
        if (record.type === 'check_in') group.checkIns.push(record);
        else if (record.type === 'check_out') group.checkOuts.push(record);
        else if (record.type === 'off_day') group.off = true;
        else if (record.type === 'leave') group.leave = record;
    }

    const rows = [];
    for (const group of groups.values()) {
        group.checkIns.sort((a, b) => new Date(a.recorded_at) - new Date(b.recorded_at));
        group.checkOuts.sort((a, b) => new Date(a.recorded_at) - new Date(b.recorded_at));
        const count = Math.max(group.checkIns.length, group.checkOuts.length, 1);
        for (let index = 0; index < count; index += 1) {
            const checkIn = group.checkIns[index] || null;
            const checkOut = group.checkOuts[index] || null;
            if (index > 0 && !checkIn && !checkOut) continue;
            const scheduleIn = minutesOf(group.schedule_in);
            const scheduleOut = minutesOf(group.schedule_out);
            const inMinutes = checkIn ? minutesOf(formatClock(checkIn.recorded_at)) : null;
            const outMinutes = checkOut ? minutesOf(formatClock(checkOut.recorded_at)) : null;
            rows.push({
                ...group,
                pair: index,
                checkIn,
                checkOut,
                late: scheduleIn != null && inMinutes != null && inMinutes > scheduleIn,
                early: scheduleOut != null && outMinutes != null && outMinutes < scheduleOut
            });
        }
    }
    return rows;
}

function summarize(rows) {
    const today = todayYmd();
    const stats = {
        onTime: 0,
        late: 0,
        early: 0,
        noOut: 0,
        noIn: 0,
        invalid: 0,
        dayOff: 0,
        izinTerlambat: 0,
        cuti: 0
    };
    for (const row of rows) {
        if (row.pair !== 0) continue;
        if (row.off && !row.checkIn && !row.leave) stats.dayOff += 1;
        if (row.leave?.leave_type === 'late') stats.izinTerlambat += 1;
        if (row.leave?.leave_type === 'leave') stats.cuti += 1;
        if (!row.checkIn && !row.off && !row.leave) stats.noIn += 1;
        if (row.checkIn && !row.checkOut && row.date < today) stats.noOut += 1;
        if (row.checkIn) {
            if (row.checkIn.is_valid === false) stats.invalid += 1;
            else if (row.late) stats.late += 1;
            else stats.onTime += 1;
        }
        if (row.early) stats.early += 1;
        if (row.checkOut && row.checkOut.is_valid === false) stats.invalid += 1;
    }
    return stats;
}

function TimeLink({ record, tone }) {
    if (!record || String(record.id).startsWith('leave_') || String(record.id).startsWith('off_')) {
        return <span className="history-time-empty">-</span>;
    }
    return (
        <Link to={`/history/${record.id}`} className={`history-time-link ${tone || ''}`}>
            {formatClock(record.recorded_at)}
        </Link>
    );
}

export default function History() {
    const { user } = useAuth();
    const [records, setRecords] = useState([]);
    const [users, setUsers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const _today = new Date();
    const _firstDay = `${_today.getFullYear()}-${String(_today.getMonth() + 1).padStart(2, '0')}-01`;
    const _lastDayObj = new Date(_today.getFullYear(), _today.getMonth() + 1, 0);
    const _lastDay = `${_today.getFullYear()}-${String(_today.getMonth() + 1).padStart(2, '0')}-${String(_lastDayObj.getDate()).padStart(2, '0')}`;

    const [startDate, setStartDate] = useState(_firstDay);
    const [endDate, setEndDate] = useState(_lastDay);
    const [selectedUser, setSelectedUser] = useState('all');
    const [sortOrder, setSortOrder] = useState('desc');
    const [page, setPage] = useState(1);
    const [exporting, setExporting] = useState(false);

    const isAdmin = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'superadmin';

    useEffect(() => {
        if (isAdmin) fetchUsers();
        fetchHistory();
    }, []);

    async function fetchUsers() {
        try {
            const data = await authAPI.getUsers();
            setUsers(data || []);
        } catch (err) {
            console.error('Failed to fetch users:', err);
        }
    }

    async function fetchHistory() {
        setLoading(true);
        setError('');
        try {
            const params = { limit: 5000 };
            if (startDate) params.start_date = startDate;
            if (endDate) params.end_date = endDate;
            if (isAdmin && selectedUser) params.user_id = selectedUser;
            const data = await attendanceAPI.getHistory(params);
            setRecords(data || []);
        } catch (err) {
            console.error('Failed to fetch history:', err);
            setError(err.message || 'Gagal memuat riwayat absensi');
            setRecords([]);
        } finally {
            setLoading(false);
        }
    }

    function handleFilter(e) {
        e.preventDefault();
        setPage(1);
        fetchHistory();
    }

    const rows = useMemo(() => {
        const built = buildRows(records);
        built.sort((a, b) => {
            const dateCmp = sortOrder === 'asc' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date);
            if (dateCmp) return dateCmp;
            return (a.name || '').localeCompare(b.name || '', 'id');
        });
        return built;
    }, [records, sortOrder]);

    const stats = useMemo(() => summarize(rows), [rows]);
    const totalPages = Math.max(1, Math.ceil(rows.length / HISTORY_PAGE_SIZE));
    const pageSafe = Math.min(Math.max(1, page), totalPages);
    const pagedRows = rows.slice((pageSafe - 1) * HISTORY_PAGE_SIZE, pageSafe * HISTORY_PAGE_SIZE);
    const pageStart = rows.length === 0 ? 0 : (pageSafe - 1) * HISTORY_PAGE_SIZE + 1;
    const pageEnd = Math.min(pageSafe * HISTORY_PAGE_SIZE, rows.length);
    const pageNumbers = useMemo(() => {
        if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
        const pages = new Set([1, totalPages, pageSafe, pageSafe - 1, pageSafe + 1]);
        if (pageSafe <= 3) {
            pages.add(2);
            pages.add(3);
            pages.add(4);
        }
        if (pageSafe >= totalPages - 2) {
            pages.add(totalPages - 1);
            pages.add(totalPages - 2);
            pages.add(totalPages - 3);
        }
        const sorted = [...pages].filter((item) => item >= 1 && item <= totalPages).sort((a, b) => a - b);
        const result = [];
        sorted.forEach((item, index) => {
            if (index > 0 && item - sorted[index - 1] > 1) result.push(`ellipsis-${sorted[index - 1]}`);
            result.push(item);
        });
        return result;
    }, [totalPages, pageSafe]);
    const pagerBtnStyle = (active, disabled) => ({
        minWidth: 36,
        height: 36,
        padding: '0 0.55rem',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 'var(--radius-md)',
        border: active ? '1px solid var(--primary, #7f1d1d)' : '1px solid var(--gray-200)',
        background: active ? 'var(--primary, #7f1d1d)' : '#fff',
        color: active ? '#fff' : 'var(--gray-800)',
        fontWeight: 600,
        fontSize: '0.85rem',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1
    });

    const summaryItems = [
        ['Tepat waktu', stats.onTime],
        ['Terlambat', stats.late],
        ['Pulang awal', stats.early],
        ['Belum pulang', stats.noOut],
        ['Tanpa masuk', stats.noIn],
        ['Tidak valid', stats.invalid],
        ['Libur', stats.dayOff],
        ['Izin terlambat', stats.izinTerlambat],
        ['Cuti', stats.cuti]
    ];

    return (
        <div>
            <div className="page-header">
                <h1 className="page-title"><Icon name="ClipboardList" size={16} inline /> Riwayat Absensi</h1>
                <p className="page-subtitle">
                    {isAdmin ? 'Lihat riwayat absensi semua karyawan' : 'Lihat riwayat absensi Anda'}
                </p>
            </div>

            <div className="card mb-4">
                <form onSubmit={handleFilter} style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                    {isAdmin && (
                        <div className="form-group" style={{ marginBottom: 0, minWidth: '200px' }}>
                            <label className="form-label">Karyawan</label>
                            <select className="form-input form-select" value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)}>
                                <option value="all">Semua Karyawan</option>
                                {users.map((item) => (
                                    <option key={item.id} value={item.id}>{item.name} ({item.employee_id})</option>
                                ))}
                            </select>
                        </div>
                    )}
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Tanggal Mulai</label>
                        <input type="date" className="form-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Tanggal Akhir</label>
                        <input type="date" className="form-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Urutkan</label>
                        <select className="form-input form-select" value={sortOrder} onChange={(e) => { setSortOrder(e.target.value); setPage(1); }}>
                            <option value="desc">Terbaru</option>
                            <option value="asc">Terlama</option>
                        </select>
                    </div>
                    <button type="submit" className="btn btn-primary"><Icon name="Search" size={16} inline /> Filter</button>
                    <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => {
                            setStartDate(_firstDay);
                            setEndDate(_lastDay);
                            setSelectedUser('all');
                            setPage(1);
                            setTimeout(fetchHistory, 0);
                        }}
                    >
                        Reset
                    </button>
                    {isAdmin && (
                        <>
                            <button type="button" className="btn btn-outline" disabled={exporting} onClick={async () => {
                                setExporting(true);
                                try {
                                    await reportsAPI.exportHistoryPDF(startDate || _firstDay, endDate || _lastDay, selectedUser);
                                } catch (err) {
                                    console.error('Export PDF failed:', err);
                                    alert('Gagal mengunduh PDF');
                                } finally {
                                    setExporting(false);
                                }
                            }}>
                                <Icon name="FileText" size={16} inline /> PDF
                            </button>
                            <button type="button" className="btn btn-success" disabled={exporting} onClick={async () => {
                                setExporting(true);
                                try {
                                    await reportsAPI.exportHistoryExcel(startDate || _firstDay, endDate || _lastDay, selectedUser);
                                } catch (err) {
                                    console.error('Export Excel failed:', err);
                                    alert('Gagal mengunduh Excel');
                                } finally {
                                    setExporting(false);
                                }
                            }}>
                                <Icon name="BarChart3" size={16} inline /> Excel
                            </button>
                        </>
                    )}
                </form>
            </div>

            {error && (
                <div className="alert alert-danger mb-3">
                    <span className="alert-icon"><Icon name="AlertTriangle" size={16} inline /></span>
                    {error}
                </div>
            )}

            {loading ? (
                <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
                    <div className="loading-spinner" style={{ margin: '0 auto' }} />
                </div>
            ) : rows.length === 0 ? (
                <div className="card">
                    <div className="empty-state">
                        <div className="empty-state-icon"><Icon name="ClipboardList" size={16} inline /></div>
                        <p className="empty-state-text">Tidak ada riwayat absensi</p>
                    </div>
                </div>
            ) : (
                <>
                    <div className="history-summary">
                        {summaryItems.map(([label, value]) => (
                            <div key={label} className="history-summary-item">
                                <strong>{value}</strong>
                                <span>{label}</span>
                            </div>
                        ))}
                    </div>

                    <div className="card history-table-card">
                        <p className="history-table-hint">Klik jam absen untuk membuka foto dan koordinat.</p>
                        <div className="history-table-scroll">
                            <table className="history-table">
                                <thead>
                                    <tr>
                                        <th>Nama karyawan</th>
                                        <th>Tanggal</th>
                                        <th>Shift</th>
                                        <th>Jadwal masuk</th>
                                        <th>Jadwal pulang</th>
                                        <th>Absen masuk</th>
                                        <th>Absen pulang</th>
                                        <th>Kode</th>
                                        <th>Kode izin</th>
                                        <th>Istirahat mulai</th>
                                        <th>Istirahat selesai</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {pagedRows.map((row) => {
                                        const timeOff = row.leave ? leaveLabel(row.leave.leave_type) : '-';
                                        const code = row.off && !row.checkIn
                                            ? 'Libur'
                                            : (row.checkIn ? 'H' : (row.leave ? timeOff : '-'));
                                        const inTone = !row.checkIn ? '' : (row.checkIn.is_valid === false ? 'invalid' : (row.late ? 'late' : 'on-time'));
                                        const outTone = !row.checkOut ? '' : (row.checkOut.is_valid === false ? 'invalid' : (row.early ? 'early' : ''));
                                        return (
                                            <tr key={`${row.key}-${row.pair}`}>
                                                <td>
                                                    <div className="history-person">
                                                        <span className="history-person-avatar">{(row.name || '?').charAt(0)}</span>
                                                        <span>
                                                            <strong>{row.name || '-'}</strong>
                                                            <small>
                                                                {[row.employee_id, row.position || row.department].filter(Boolean).join(' | ')}
                                                            </small>
                                                        </span>
                                                    </div>
                                                </td>
                                                <td>{formatDay(row.date)}</td>
                                                <td>{row.shift_name || '-'}</td>
                                                <td>{row.schedule_in || '-'}</td>
                                                <td>{row.schedule_out || '-'}</td>
                                                <td><TimeLink record={row.checkIn} tone={inTone} /></td>
                                                <td><TimeLink record={row.checkOut} tone={outTone} /></td>
                                                <td><span className={`history-code ${code === 'H' ? 'is-present' : ''} ${row.leave ? 'is-leave' : ''}`}>{code}</span></td>
                                                <td className={row.leave ? 'history-leave-label' : ''}>{timeOff}</td>
                                                <td>{row.schedule_break_start || '-'}</td>
                                                <td>{row.schedule_break_end || '-'}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                        <div className="history-pager">
                            <span>Menampilkan {pageStart}-{pageEnd} dari {rows.length} riwayat</span>
                            <div>
                                <button type="button" className="btn btn-outline" title="Halaman pertama" disabled={pageSafe <= 1} onClick={() => setPage(1)} style={pagerBtnStyle(false, pageSafe <= 1)}>
                                    <Icon name="ChevronsLeft" size={16} />
                                </button>
                                <button type="button" className="btn btn-outline" title="Halaman sebelumnya" disabled={pageSafe <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} style={pagerBtnStyle(false, pageSafe <= 1)}>
                                    <Icon name="ChevronLeft" size={16} />
                                </button>
                                {pageNumbers.map((item) => (
                                    typeof item === 'number' ? (
                                        <button key={item} type="button" className="btn btn-outline" onClick={() => setPage(item)} style={pagerBtnStyle(item === pageSafe, false)}>
                                            {item}
                                        </button>
                                    ) : (
                                        <span key={item} className="history-pager-ellipsis">…</span>
                                    )
                                ))}
                                <button type="button" className="btn btn-outline" title="Halaman berikutnya" disabled={pageSafe >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))} style={pagerBtnStyle(false, pageSafe >= totalPages)}>
                                    <Icon name="ChevronRight" size={16} />
                                </button>
                                <button type="button" className="btn btn-outline" title="Halaman terakhir" disabled={pageSafe >= totalPages} onClick={() => setPage(totalPages)} style={pagerBtnStyle(false, pageSafe >= totalPages)}>
                                    <Icon name="ChevronsRight" size={16} />
                                </button>
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
