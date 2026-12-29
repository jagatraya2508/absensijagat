import { useEffect, useMemo, useRef, useState } from 'react';
import { departmentsAPI, divisionsAPI, reportsAPI } from '../utils/api';
import Icon from '../components/Icon';
import ListPagination, { slicePage } from '../components/ListPagination';
import { toYmdWib } from '../utils/appTime';

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function formatRupiah(value) {
    return `Rp ${Math.round(parseFloat(value) || 0).toLocaleString('id-ID')}`;
}

function formatDateID(iso) {
    const ymd = toYmdWib(iso);
    if (!ymd) return '-';
    return new Date(`${ymd}T00:00:00`).toLocaleDateString('id-ID', {
        day: 'numeric', month: 'short', year: 'numeric'
    });
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function statusLabel(status) {
    if (status === 'active') return 'Aktif';
    if (status === 'paid_off') return 'Lunas';
    if (status === 'cancelled') return 'Dibatalkan';
    return status || '-';
}

const CONFIG = {
    loans: {
        title: 'Laporan Pinjaman',
        subtitle: 'Rekap pinjaman karyawan, cicilan, dan sisa saldo',
        icon: 'Wallet',
        empty: 'Tidak ada data pinjaman'
    },
    bpjs: {
        title: 'Laporan BPJS',
        subtitle: 'Rekap iuran BPJS karyawan dan perusahaan dari payroll',
        icon: 'Shield',
        empty: 'Belum ada payroll untuk periode ini'
    },
    pph: {
        title: 'Laporan PPH',
        subtitle: 'Rekap PPh 21 karyawan dari payroll',
        icon: 'FileText',
        empty: 'Belum ada payroll untuk periode ini'
    }
};

export default function AdminStatutoryReport({ kind }) {
    const config = CONFIG[kind];
    const now = new Date();
    const [year, setYear] = useState(now.getFullYear());
    const [month, setMonth] = useState(now.getMonth() + 1);
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [status, setStatus] = useState('');
    const [department, setDepartment] = useState('');
    const [division, setDivision] = useState('');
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
            setDepartmentOptions((rows || []).map((row) => row.name).filter(Boolean));
        }).catch(() => {});
        divisionsAPI.getAll().then((rows) => {
            setDivisionOptions((rows || []).map((row) => row.name).filter(Boolean));
        }).catch(() => {});
    }, []);

    useEffect(() => {
        const timeout = setTimeout(() => setSearch(searchInput), 400);
        return () => clearTimeout(timeout);
    }, [searchInput]);

    useEffect(() => {
        fetchReport();
    }, [kind, year, month, startDate, endDate, status, department, division, search]);

    useEffect(() => {
        setPage(1);
    }, [kind, year, month, startDate, endDate, status, department, division, search]);

    async function fetchReport() {
        setLoading(true);
        setError('');
        try {
            const params = { department, division, search };
            let data;
            if (kind === 'loans') data = await reportsAPI.getLoanReport({ ...params, status, start_date: startDate, end_date: endDate });
            else if (kind === 'bpjs') data = await reportsAPI.getBpjsReport({ ...params, year, month });
            else data = await reportsAPI.getPphReport({ ...params, year, month });
            setReport(data);
        } catch (err) {
            setReport(null);
            setError(err.message || 'Gagal memuat laporan');
        } finally {
            setLoading(false);
        }
    }

    const records = report?.records || [];
    const summary = report?.summary || {};
    const paged = slicePage(records, page);
    const [tableOverflow, setTableOverflow] = useState(false);
    const tableWrapRef = useRef(null);

    const columns = useMemo(() => {
        if (kind === 'loans') {
            return [
                ['name', 'Karyawan'],
                ['department', 'Departemen'],
                ['division', 'Divisi'],
                ['loan_date', 'Tanggal', (row) => formatDateID(row.loan_date)],
                ['amount', 'Jumlah', (row) => formatRupiah(row.amount), 'right'],
                ['installment_amount', 'Cicilan', (row) => formatRupiah(row.installment_amount), 'right'],
                ['installment_period', 'Periode', (row) => row.installment_period === 'weekly' ? 'Mingguan' : 'Bulanan'],
                ['paid_amount', 'Terbayar', (row) => formatRupiah(row.paid_amount), 'right'],
                ['remaining_balance', 'Sisa', (row) => formatRupiah(row.remaining_balance), 'right'],
                ['status', 'Status', (row) => statusLabel(row.status)]
            ];
        }
        if (kind === 'bpjs') {
            return [
                ['employee_id', 'ID'],
                ['name', 'Nama'],
                ['bpjs_kesehatan_no', 'No BPJS Kes'],
                ['bpjs_ketenagakerjaan_no', 'No BPJS TK'],
                ['bpjs_kes_enrolled', 'Kes', (row) => row.bpjs_kes_enrolled ? 'Ya' : 'Tidak'],
                ['bpjs_jht_enrolled', 'JHT', (row) => row.bpjs_jht_enrolled ? 'Ya' : 'Tidak'],
                ['basic_salary', 'Gaji Pokok', (row) => formatRupiah(row.basic_salary), 'right'],
                ['bpjs_kes_employee', 'Kes Kar.', (row) => formatRupiah(row.bpjs_kes_employee), 'right'],
                ['bpjs_kes_company', 'Kes Perush.', (row) => formatRupiah(row.bpjs_kes_company), 'right'],
                ['bpjs_jht_employee', 'JHT Kar.', (row) => formatRupiah(row.bpjs_jht_employee), 'right'],
                ['bpjs_jht_company', 'JHT Perush.', (row) => formatRupiah(row.bpjs_jht_company), 'right'],
                ['bpjs_jp_employee', 'JP Kar.', (row) => formatRupiah(row.bpjs_jp_employee), 'right'],
                ['bpjs_jp_company', 'JP Perush.', (row) => formatRupiah(row.bpjs_jp_company), 'right'],
                ['bpjs_jkk', 'JKK', (row) => formatRupiah(row.bpjs_jkk), 'right'],
                ['bpjs_jkm', 'JKM', (row) => formatRupiah(row.bpjs_jkm), 'right'],
                ['bpjs_total', 'Total', (row) => formatRupiah(row.bpjs_total), 'right']
            ];
        }
        return [
            ['employee_id', 'ID'],
            ['name', 'Nama'],
            ['npwp', 'NPWP'],
            ['tax_status', 'Status Pajak'],
            ['gross_income', 'Gaji Kotor', (row) => formatRupiah(row.gross_income), 'right'],
            ['bpjs_jht_employee', 'JHT Kar.', (row) => formatRupiah(row.bpjs_jht_employee), 'right'],
            ['bpjs_jp_employee', 'JP Kar.', (row) => formatRupiah(row.bpjs_jp_employee), 'right'],
            ['pph21_amount', 'PPh 21', (row) => formatRupiah(row.pph21_amount), 'right'],
            ['pph21_enabled', 'PPh Aktif', (row) => row.pph21_enabled ? 'Ya' : 'Tidak']
        ];
    }, [kind]);

    const displayColumns = useMemo(() => {
        if (kind !== 'bpjs') return columns;
        return [
            ['name', 'Karyawan'],
            ['bpjs_numbers', 'No BPJS', (row) => `${row.bpjs_kesehatan_no || '-'} / ${row.bpjs_ketenagakerjaan_no || '-'}`],
            ['basic_salary', 'Gaji Pokok', (row) => formatRupiah(row.basic_salary), 'right'],
            ['bpjs_kes_pair', 'Kesehatan', (row) => `${formatRupiah(row.bpjs_kes_employee)} / ${formatRupiah(row.bpjs_kes_company)}`, 'right'],
            ['bpjs_jht_pair', 'JHT', (row) => `${formatRupiah(row.bpjs_jht_employee)} / ${formatRupiah(row.bpjs_jht_company)}`, 'right'],
            ['bpjs_jp_pair', 'JP', (row) => `${formatRupiah(row.bpjs_jp_employee)} / ${formatRupiah(row.bpjs_jp_company)}`, 'right'],
            ['bpjs_jkk', 'JKK', (row) => formatRupiah(row.bpjs_jkk), 'right'],
            ['bpjs_jkm', 'JKM', (row) => formatRupiah(row.bpjs_jkm), 'right'],
            ['bpjs_total', 'Total', (row) => formatRupiah(row.bpjs_total), 'right']
        ];
    }, [kind, columns]);

    useEffect(() => {
        const wrap = tableWrapRef.current;
        if (!wrap) {
            setTableOverflow(false);
            return undefined;
        }
        const update = () => setTableOverflow(wrap.scrollWidth > wrap.clientWidth + 4);
        update();
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, [kind, records, loading, page, displayColumns]);

    function statusBadge(status) {
        const cls = status === 'active' ? 'badge-warning' : status === 'paid_off' ? 'badge-success' : 'badge-danger';
        return <span className={`badge ${cls}`}>{statusLabel(status)}</span>;
    }

    function renderCell(row, column) {
        if (column[0] === 'status' && kind === 'loans') return statusBadge(row.status);
        if ((column[0] === 'bpjs_kes_enrolled' || column[0] === 'bpjs_jht_enrolled' || column[0] === 'pph21_enabled')) {
            const on = !!row[column[0]];
            return <span className={`badge ${on ? 'badge-success' : 'badge-secondary'}`}>{on ? 'Ya' : 'Tidak'}</span>;
        }
        if (column[0] === 'name' && (kind === 'loans' || kind === 'bpjs')) {
            return (
                <div>
                    <div style={{ fontWeight: 600 }}>{row.name || '-'}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>{row.employee_id || '-'}</div>
                </div>
            );
        }
        if (column[0] === 'bpjs_numbers') {
            return (
                <div>
                    <div>{row.bpjs_kesehatan_no || '-'}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>{row.bpjs_ketenagakerjaan_no || '-'}</div>
                </div>
            );
        }
        if (column[0] === 'bpjs_kes_pair' || column[0] === 'bpjs_jht_pair' || column[0] === 'bpjs_jp_pair') {
            const employeeKey = column[0] === 'bpjs_kes_pair' ? 'bpjs_kes_employee' : column[0] === 'bpjs_jht_pair' ? 'bpjs_jht_employee' : 'bpjs_jp_employee';
            const companyKey = column[0] === 'bpjs_kes_pair' ? 'bpjs_kes_company' : column[0] === 'bpjs_jht_pair' ? 'bpjs_jht_company' : 'bpjs_jp_company';
            return (
                <div>
                    <div>{formatRupiah(row[employeeKey])}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>{formatRupiah(row[companyKey])}</div>
                </div>
            );
        }
        if (column[0] === 'name') return <span style={{ fontWeight: 600 }}>{row.name || '-'}</span>;
        if (column[0] === 'remaining_balance' || column[0] === 'bpjs_total' || column[0] === 'pph21_amount') {
            return <span style={{ fontWeight: 700 }}>{cellValue(row, column)}</span>;
        }
        return cellValue(row, column);
    }

    function cellValue(row, column) {
        const [, , render] = column;
        if (render) return render(row);
        const value = row[column[0]];
        return value === 0 ? '0' : (value || '-');
    }

    async function handleExportExcel() {
        setExporting(true);
        try {
            const params = { department, division, search };
            if (kind === 'loans') await reportsAPI.exportLoanReport({ ...params, status, start_date: startDate, end_date: endDate });
            else if (kind === 'bpjs') await reportsAPI.exportBpjsReport({ ...params, year, month });
            else await reportsAPI.exportPphReport({ ...params, year, month });
        } catch (err) {
            alert(err.message || 'Gagal mengunduh Excel');
        } finally {
            setExporting(false);
        }
    }

    function handlePrint() {
        if (!records.length) {
            alert('Tidak ada data untuk dicetak');
            return;
        }
        const head = `<tr><th>No</th>${columns.map((column) => `<th>${escapeHtml(column[1])}</th>`).join('')}</tr>`;
        const body = records.map((row, index) => `<tr><td>${index + 1}</td>${columns.map((column) => `<td>${escapeHtml(column[0] === 'name' && kind === 'loans' ? `${row.name || '-'} (${row.employee_id || '-'})` : cellValue(row, column))}</td>`).join('')}</tr>`).join('');
        const win = window.open('', '_blank');
        if (!win) {
            alert('Izinkan pop-up untuk mencetak');
            return;
        }
        win.document.write(`<!DOCTYPE html><html><head><title>${escapeHtml(config.title)}</title>
            <style>
                @page { size: A4 landscape; margin: 10mm; }
                body { font-family: Arial, sans-serif; color: #1a1a2e; }
                h1 { font-size: 16px; text-align: center; margin: 0 0 4px; }
                p { font-size: 11px; text-align: center; }
                table { width: 100%; border-collapse: collapse; font-size: 10px; }
                th, td { border: 1px solid #ccc; padding: 3px 5px; }
                th { background: #1e3a8a; color: #fff; }
            </style></head><body>
            <h1>${escapeHtml(config.title)}</h1>
            <p>${escapeHtml(config.subtitle)}</p>
            <table><thead>${head}</thead><tbody>${body}</tbody></table>
            </body></html>`);
        win.document.close();
        win.focus();
        win.print();
    }

    return (
        <div style={{ minWidth: 0, maxWidth: '100%' }}>
            <div className="page-header">
                <h1 className="page-title"><Icon name={config.icon} size={16} inline /> {config.title}</h1>
                <p className="page-subtitle">{config.subtitle}</p>
            </div>

            <div className="card report-filter-card mb-4">
                <div className="report-filters">
                    {kind !== 'loans' && (
                        <>
                            <div className="form-group" style={{ marginBottom: 0 }}>
                                <label className="form-label">Bulan</label>
                                <select className="form-input form-select" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
                                    {MONTHS.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}
                                </select>
                            </div>
                            <div className="form-group" style={{ marginBottom: 0 }}>
                                <label className="form-label">Tahun</label>
                                <input className="form-input" type="number" value={year} onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())} />
                            </div>
                        </>
                    )}
                    {kind === 'loans' && (
                        <>
                            <div className="form-group" style={{ marginBottom: 0 }}>
                                <label className="form-label">Dari Tanggal</label>
                                <input className="form-input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                            </div>
                            <div className="form-group" style={{ marginBottom: 0 }}>
                                <label className="form-label">Sampai Tanggal</label>
                                <input className="form-input" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                            </div>
                            <div className="form-group" style={{ marginBottom: 0 }}>
                                <label className="form-label">Status</label>
                                <select className="form-input form-select" value={status} onChange={(e) => setStatus(e.target.value)}>
                                    <option value="">Semua Status</option>
                                    <option value="active">Aktif</option>
                                    <option value="paid_off">Lunas</option>
                                    <option value="cancelled">Dibatalkan</option>
                                </select>
                            </div>
                        </>
                    )}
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
                        <label className="form-label">Cari</label>
                        <input className="form-input" type="search" placeholder="Nama / ID" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
                    </div>
                </div>
            </div>

            {error && <div className="alert alert-danger mb-4">{error}</div>}

            {report && (
                <div className="report-stat-grid">
                    {kind === 'loans' && (
                        <>
                            <div className="card status-card">
                                <div className="status-card-icon warning"><Icon name="Wallet" size={16} inline /></div>
                                <div className="status-card-content"><h3>Pinjaman Aktif</h3><p>{summary.active_loans || 0}</p></div>
                            </div>
                            <div className="card status-card">
                                <div className="status-card-icon primary"><Icon name="Banknote" size={16} inline /></div>
                                <div className="status-card-content"><h3>Total Pinjaman</h3><p>{formatRupiah(summary.total_amount)}</p></div>
                            </div>
                            <div className="card status-card">
                                <div className="status-card-icon success"><Icon name="CheckCircle2" size={16} inline /></div>
                                <div className="status-card-content"><h3>Sudah Terbayar</h3><p>{formatRupiah(summary.total_paid)}</p></div>
                            </div>
                            <div className="card status-card">
                                <div className="status-card-icon danger"><Icon name="Clock" size={16} inline /></div>
                                <div className="status-card-content"><h3>Sisa Pinjaman</h3><p>{formatRupiah(summary.total_remaining)}</p></div>
                            </div>
                        </>
                    )}
                    {kind === 'bpjs' && (
                        <>
                            <div className="card status-card">
                                <div className="status-card-icon primary"><Icon name="Users" size={16} inline /></div>
                                <div className="status-card-content"><h3>Karyawan</h3><p>{summary.employee_count || 0}</p></div>
                            </div>
                            <div className="card status-card">
                                <div className="status-card-icon warning"><Icon name="User" size={16} inline /></div>
                                <div className="status-card-content"><h3>Iuran Karyawan</h3><p>{formatRupiah(summary.bpjs_employee_total)}</p></div>
                            </div>
                            <div className="card status-card">
                                <div className="status-card-icon info"><Icon name="Building2" size={16} inline /></div>
                                <div className="status-card-content"><h3>Iuran Perusahaan</h3><p>{formatRupiah(summary.bpjs_company_total)}</p></div>
                            </div>
                            <div className="card status-card">
                                <div className="status-card-icon success"><Icon name="Shield" size={16} inline /></div>
                                <div className="status-card-content"><h3>Total Iuran</h3><p>{formatRupiah(summary.bpjs_total)}</p></div>
                            </div>
                        </>
                    )}
                    {kind === 'pph' && (
                        <>
                            <div className="card status-card">
                                <div className="status-card-icon primary"><Icon name="Users" size={16} inline /></div>
                                <div className="status-card-content"><h3>Karyawan</h3><p>{summary.employee_count || 0}</p></div>
                            </div>
                            <div className="card status-card">
                                <div className="status-card-icon warning"><Icon name="FileText" size={16} inline /></div>
                                <div className="status-card-content"><h3>Kena PPh</h3><p>{summary.pph_employee_count || 0}</p></div>
                            </div>
                            <div className="card status-card">
                                <div className="status-card-icon info"><Icon name="Banknote" size={16} inline /></div>
                                <div className="status-card-content"><h3>Gaji Kotor</h3><p>{formatRupiah(summary.gross_income)}</p></div>
                            </div>
                            <div className="card status-card">
                                <div className="status-card-icon success"><Icon name="Calculator" size={16} inline /></div>
                                <div className="status-card-content"><h3>Total PPh 21</h3><p>{formatRupiah(summary.pph21_amount)}</p></div>
                            </div>
                        </>
                    )}
                </div>
            )}

            <div className="card" style={{ minWidth: 0, maxWidth: '100%' }}>
                <div className="card-header report-card-header">
                    <div>
                        <h2 className="card-title">
                            {kind === 'loans' ? 'Daftar Pinjaman' : kind === 'bpjs' ? 'Rincian Iuran BPJS' : 'Rincian PPh 21'}
                            {report && <small style={{ fontWeight: 400, marginLeft: '0.5rem', opacity: 0.7 }}>({records.length} data)</small>}
                        </h2>
                        {kind !== 'loans' && report?.source === 'weekly' && (
                            <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--gray-500)' }}>
                                Angka diambil dari payroll mingguan karena payroll bulanan belum ada
                                {report?.run_status === 'draft' ? ' · status draft' : ''}
                            </p>
                        )}
                        {kind !== 'loans' && report?.source !== 'weekly' && report?.run_status === 'draft' && (
                            <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--gray-500)' }}>Payroll periode ini masih draft.</p>
                        )}
                        {kind === 'bpjs' && (
                            <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--gray-500)' }}>
                                Nominal iuran ditampilkan karyawan / perusahaan
                                {tableOverflow ? ' · geser tabel ke samping untuk kolom lainnya' : ''}
                            </p>
                        )}
                    </div>
                    <div className="report-export-actions">
                        <button type="button" className="btn btn-outline" onClick={handlePrint} disabled={!records.length}>
                            <Icon name="Printer" size={16} inline /> Print
                        </button>
                        <button type="button" className="btn btn-success" onClick={handleExportExcel} disabled={exporting || !records.length}>
                            <Icon name="BarChart3" size={16} inline /> {exporting ? 'Mengunduh...' : 'Excel'}
                        </button>
                    </div>
                </div>

                {loading ? (
                    <div style={{ textAlign: 'center', padding: '2rem' }}>
                        <div className="loading-spinner" style={{ margin: '0 auto' }} />
                    </div>
                ) : records.length === 0 ? (
                    <div className="empty-state"><p className="empty-state-text">{config.empty}</p></div>
                ) : (
                    <>
                        <div className="table-container" ref={tableWrapRef}>
                            <table className="table statutory-report-table">
                                <thead>
                                    <tr>
                                        <th style={{ width: 50 }}>No</th>
                                        {displayColumns.map((column) => (
                                            <th key={column[0]} style={{ textAlign: column[3] || 'left', whiteSpace: 'nowrap' }}>{column[1]}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {paged.items.map((row, index) => (
                                        <tr key={row.id || row.user_id}>
                                            <td>{(paged.pageSafe - 1) * 10 + index + 1}</td>
                                            {displayColumns.map((column) => (
                                                <td key={column[0]} style={{ textAlign: column[3] || 'left', whiteSpace: 'nowrap' }}>
                                                    {renderCell(row, column)}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <ListPagination page={page} total={records.length} onPageChange={setPage} itemLabel="baris" />
                    </>
                )}
            </div>
        </div>
    );
}
