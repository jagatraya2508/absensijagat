import { useEffect, useMemo, useState } from 'react';
import { reportsAPI, departmentsAPI, divisionsAPI } from '../utils/api';
import Icon from '../components/Icon';
import ListPagination, { slicePage } from '../components/ListPagination';
import { formatOvertimeDuration } from '../utils/overtimeCalc';

function monthBounds() {
    const now = new Date();
    const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const end = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}`;
    return { start, end };
}

function formatDateID(iso) {
    if (!iso) return '-';
    return new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', {
        day: 'numeric', month: 'short', year: 'numeric'
    });
}

function formatRupiah(value) {
    return `Rp ${Math.round(parseFloat(value) || 0).toLocaleString('id-ID')}`;
}

function formatMinuteRate(value) {
    return `Rp ${(parseFloat(value) || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export default function AdminOvertimeReport() {
    const initial = monthBounds();
    const [startDate, setStartDate] = useState(initial.start);
    const [endDate, setEndDate] = useState(initial.end);
    const [department, setDepartment] = useState('');
    const [division, setDivision] = useState('');
    const [source, setSource] = useState('all');
    const [search, setSearch] = useState('');
    const [searchInput, setSearchInput] = useState('');
    const [report, setReport] = useState(null);
    const [loading, setLoading] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [error, setError] = useState('');
    const [page, setPage] = useState(1);
    const [departmentOptions, setDepartmentOptions] = useState([]);
    const [divisionOptions, setDivisionOptions] = useState([]);

    useEffect(() => {
        departmentsAPI.getAll().then((rows) => {
            setDepartmentOptions((rows || []).map((r) => r.name).filter(Boolean));
        }).catch(() => {});
        divisionsAPI.getAll().then((rows) => {
            setDivisionOptions((rows || []).map((r) => r.name).filter(Boolean));
        }).catch(() => {});
    }, []);

    useEffect(() => {
        const timeout = setTimeout(() => setSearch(searchInput), 400);
        return () => clearTimeout(timeout);
    }, [searchInput]);

    useEffect(() => {
        fetchReport();
    }, [startDate, endDate, department, division, source, search]);

    useEffect(() => {
        setPage(1);
    }, [startDate, endDate, department, division, source, search]);

    async function fetchReport() {
        setLoading(true);
        setError('');
        try {
            const data = await reportsAPI.getOvertimeReport({
                start_date: startDate,
                end_date: endDate,
                department: department || undefined,
                division: division || undefined,
                source: source === 'all' ? undefined : source,
                search: search || undefined
            });
            setReport(data);
        } catch (err) {
            setReport(null);
            setError(err.message || 'Gagal memuat laporan lembur');
        } finally {
            setLoading(false);
        }
    }

    const records = report?.records || [];
    const summary = report?.summary || {};
    const paged = slicePage(records, page);

    const totals = useMemo(() => ({
        hours: summary.total_hours || 0,
        minutes: summary.total_minutes || 0,
        amount: summary.total_amount || 0
    }), [summary]);

    async function handleExportPDF() {
        setExporting(true);
        try {
            await reportsAPI.exportOvertimePDF({
                start_date: startDate,
                end_date: endDate,
                department: department || undefined,
                division: division || undefined,
                source: source === 'all' ? undefined : source,
                search: search || undefined
            });
        } catch (err) {
            alert(err.message || 'Gagal mengunduh PDF');
        } finally {
            setExporting(false);
        }
    }

    async function handleExportExcel() {
        setExporting(true);
        try {
            await reportsAPI.exportOvertimeExcel({
                start_date: startDate,
                end_date: endDate,
                department: department || undefined,
                division: division || undefined,
                source: source === 'all' ? undefined : source,
                search: search || undefined
            });
        } catch (err) {
            alert(err.message || 'Gagal mengunduh Excel');
        } finally {
            setExporting(false);
        }
    }

    function handlePrint() {
        if (records.length === 0) {
            alert('Tidak ada data untuk dicetak');
            return;
        }
        const head = '<tr><th>No</th><th>ID</th><th>Nama</th><th>Tanggal</th><th>Sumber</th><th>Jam Pengajuan</th><th>Masuk</th><th>Pulang</th><th>Durasi</th><th>Menit</th><th>Satuan</th><th>Dasar</th><th>Tarif/Jam</th><th>Pengali</th><th>Tarif/Menit</th><th>Nilai</th><th>Rumus</th></tr>';
        const body = records.map((row, index) => `<tr>
            <td>${index + 1}</td>
            <td>${escapeHtml(row.employee_id || '-')}</td>
            <td>${escapeHtml(row.name || '-')}</td>
            <td>${escapeHtml(formatDateID(row.date))}</td>
            <td>${escapeHtml(row.source_label || '-')}</td>
            <td>${escapeHtml(row.overtime_start && row.overtime_end ? `${row.overtime_start} - ${row.overtime_end}` : '-')}</td>
            <td>${escapeHtml(row.check_in || '-')}</td>
            <td>${escapeHtml(row.check_out || '-')}</td>
            <td>${escapeHtml(row.billed_duration || '-')}</td>
            <td>${escapeHtml(row.billed_minutes || 0)}</td>
            <td>${escapeHtml(row.calc_unit_label || '-')}</td>
            <td>${escapeHtml(row.duration_mode_label || '-')}</td>
            <td>${escapeHtml(formatRupiah(row.hourly_rate))}</td>
            <td>${escapeHtml(row.rate_multiplier || 1)}</td>
            <td>${escapeHtml(formatMinuteRate(row.minute_rate))}</td>
            <td>${escapeHtml(formatRupiah(row.amount))}</td>
            <td>${escapeHtml(row.formula || '-')}</td>
        </tr>`).join('');
        const win = window.open('', '_blank');
        if (!win) {
            alert('Izinkan pop-up untuk mencetak');
            return;
        }
        win.document.write(`<!DOCTYPE html><html><head><title>Laporan Lembur</title>
            <style>
                @page { size: A4 landscape; margin: 10mm; }
                body { font-family: Arial, sans-serif; color: #1a1a2e; }
                h1 { font-size: 16px; text-align: center; margin: 0 0 4px; }
                p { font-size: 11px; text-align: center; }
                table { width: 100%; border-collapse: collapse; font-size: 9px; }
                th, td { border: 1px solid #ccc; padding: 3px 4px; }
                th { background: #1e3a8a; color: #fff; }
            </style></head><body>
            <h1>LAPORAN LEMBUR</h1>
            <p>Periode ${formatDateID(startDate)} s/d ${formatDateID(endDate)} · ${summary.calc_unit_label || ''} · ${summary.duration_mode_label || ''}</p>
            <p>Durasi ${formatOvertimeDuration(totals.hours)} (${totals.minutes} menit) · Nilai ${formatRupiah(totals.amount)}</p>
            <table><thead>${head}</thead><tbody>${body}</tbody></table>
            </body></html>`);
        win.document.close();
        win.focus();
        win.print();
    }

    return (
        <div>
            <div className="page-header">
                <h1 className="page-title"><Icon name="Clock" size={16} inline /> Laporan Lembur</h1>
                <p className="page-subtitle">Rekap lembur lengkap beserta hitungan per jam atau per menit</p>
            </div>

            <div className="card report-filter-card mb-4">
                <div className="report-filters">
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Dari Tanggal</label>
                        <input type="date" className="form-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Sampai Tanggal</label>
                        <input type="date" className="form-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Departemen</label>
                        <select className="form-input form-select" value={department} onChange={(e) => setDepartment(e.target.value)}>
                            <option value="">Semua Departemen</option>
                            {departmentOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Divisi</label>
                        <select className="form-input form-select" value={division} onChange={(e) => setDivision(e.target.value)}>
                            <option value="">Semua Divisi</option>
                            {divisionOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Sumber</label>
                        <select className="form-input form-select" value={source} onChange={(e) => setSource(e.target.value)}>
                            <option value="all">Semua Sumber</option>
                            <option value="spl">Pengajuan Lembur</option>
                            <option value="auto">Lembur Otomatis</option>
                            <option value="record">Catatan / Libur</option>
                        </select>
                    </div>
                    <div className="form-group" style={{ marginBottom: 0 }}>
                        <label className="form-label">Cari Karyawan</label>
                        <input type="search" className="form-input" placeholder="Nama / ID..." value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
                    </div>
                </div>
            </div>

            {error && <div className="alert alert-danger mb-4">{error}</div>}

            {report && (
                <div className="report-stat-grid">
                    <div className="card status-card">
                        <div className="status-card-icon primary"><Icon name="Users" size={16} inline /></div>
                        <div className="status-card-content">
                            <h3>Karyawan</h3>
                            <p>{summary.total_employees || 0}</p>
                        </div>
                    </div>
                    <div className="card status-card">
                        <div className="status-card-icon warning"><Icon name="Clock" size={16} inline /></div>
                        <div className="status-card-content">
                            <h3>Total Durasi</h3>
                            <p>{formatOvertimeDuration(totals.hours)}</p>
                        </div>
                    </div>
                    <div className="card status-card">
                        <div className="status-card-icon info"><Icon name="Hourglass" size={16} inline /></div>
                        <div className="status-card-content">
                            <h3>Total Menit</h3>
                            <p>{totals.minutes}</p>
                        </div>
                    </div>
                    <div className="card status-card">
                        <div className="status-card-icon success"><Icon name="Banknote" size={16} inline /></div>
                        <div className="status-card-content">
                            <h3>Total Nilai</h3>
                            <p>{formatRupiah(totals.amount)}</p>
                        </div>
                    </div>
                </div>
            )}

            <div className="card">
                <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div>
                        <h2 className="card-title">Rincian Hitungan Lembur</h2>
                        <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--gray-500)' }}>
                            Satuan aktif: <strong>{summary.calc_unit_label || '-'}</strong> · Dasar durasi: <strong>{summary.duration_mode_label || '-'}</strong>
                        </p>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <button className="btn btn-outline" onClick={handlePrint}><Icon name="Printer" size={16} inline /> Print</button>
                        <button className="btn btn-outline" onClick={handleExportPDF} disabled={exporting}><Icon name="FileText" size={16} inline /> PDF</button>
                        <button className="btn btn-outline" onClick={handleExportExcel} disabled={exporting}><Icon name="BarChart3" size={16} inline /> Excel</button>
                    </div>
                </div>

                {loading ? (
                    <div style={{ textAlign: 'center', padding: '2rem' }}><div className="loading-spinner" style={{ margin: '0 auto' }} /></div>
                ) : records.length === 0 ? (
                    <div className="empty-state">
                        <p className="empty-state-text">Tidak ada data lembur pada periode ini</p>
                    </div>
                ) : (
                    <div className="table-container">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Karyawan</th>
                                    <th>Tanggal</th>
                                    <th>Pengajuan</th>
                                    <th>Absensi</th>
                                    <th>Durasi Pengajuan</th>
                                    <th>Durasi Dihitung</th>
                                    <th>Menit</th>
                                    <th>Satuan</th>
                                    <th>Tarif / Jam</th>
                                    <th>Tarif / Menit</th>
                                    <th>Pengali</th>
                                    <th>Nilai</th>
                                    <th>Rumus</th>
                                </tr>
                            </thead>
                            <tbody>
                                {paged.items.map((row) => (
                                    <tr key={`${row.source}-${row.user_id}-${row.date}-${row.spl_number}-${row.overtime_start}`}>
                                        <td>
                                            <div style={{ fontWeight: 600 }}>{row.name}</div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>{row.employee_id} · {row.department || '-'}</div>
                                        </td>
                                        <td>{formatDateID(row.date)}</td>
                                        <td>
                                            <div>{row.overtime_start && row.overtime_end ? `${row.overtime_start} - ${row.overtime_end}` : row.source_label}</div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>{row.spl_number} · {row.category}</div>
                                        </td>
                                        <td>{row.check_in || '-'} / {row.check_out || '-'}</td>
                                        <td>{row.requested_duration || '-'}</td>
                                        <td>
                                            <div>{row.billed_duration}</div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>{row.duration_mode_label}</div>
                                        </td>
                                        <td>{row.billed_minutes}</td>
                                        <td>{row.calc_unit_label}</td>
                                        <td>{formatRupiah(row.hourly_rate)}</td>
                                        <td>{formatMinuteRate(row.minute_rate)}</td>
                                        <td>{row.rate_multiplier}</td>
                                        <td style={{ fontWeight: 700 }}>{formatRupiah(row.amount)}</td>
                                        <td style={{ minWidth: 220, fontSize: '0.78rem' }}>{row.formula}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        <ListPagination page={page} total={records.length} onPageChange={setPage} itemLabel="lembur" />
                    </div>
                )}
            </div>
        </div>
    );
}
