import { useEffect, useMemo, useState } from 'react';
import { driverActivitiesAPI } from '../utils/api';
import { useSettings } from '../context/SettingsContext';
import { todayYmd } from '../utils/appTime';
import Icon from '../components/Icon';
import ListPagination, { slicePage } from '../components/ListPagination';

function monthStartYmd() {
    const today = todayYmd();
    return `${today.slice(0, 8)}01`;
}

function dateOnly(value) {
    if (!value) return '';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    return todayYmd(new Date(value));
}

function formatDateID(value) {
    const ymd = dateOnly(value);
    if (!ymd) return '-';
    return new Date(`${ymd}T12:00:00`).toLocaleDateString('id-ID', {
        day: 'numeric', month: 'short', year: 'numeric'
    });
}

function divisionLabel(row) {
    const value = String(row?.division || '').trim();
    return value || '-';
}

function selectedDivisions(ticks, divisions) {
    if (ticks.all) return 'all';
    const selected = divisions.filter((name) => ticks[name]);
    return selected.join('|') || 'none';
}

function divisionFilterLabel(ticks, divisions) {
    if (ticks.all) return 'All Karyawan';
    const labels = divisions.filter((name) => ticks[name]);
    return labels.join(', ') || 'Tidak ada divisi';
}

function defaultDivisionTicks(divisions) {
    const ticks = { all: true };
    divisions.forEach((name) => {
        ticks[name] = true;
    });
    return ticks;
}

const REPORT_SORT_COLUMNS = [
    { key: 'activity_date', label: 'Tanggal' },
    { key: 'user_name', label: 'Nama' },
    { key: 'division', label: 'Peran' },
    { key: 'vehicle', label: 'Kendaraan' },
    { key: 'daily_amount', label: 'Upah', align: 'right' },
    { key: 'subuh_amount', label: 'Jalan Subuh', align: 'right', driverTrip: true },
    { key: 'rit_count', label: 'RIT', align: 'center', driverTrip: true },
    { key: 'ritase_amount', label: 'Ritase', align: 'right', driverTrip: true },
    { key: 'overnight_amount', label: 'Menginap', align: 'right', driverTrip: true },
    { key: 'overtime_amount', label: 'Lembur', align: 'right' },
    { key: 'overtime_meal_amount', label: 'Makan Lembur', align: 'right' },
    { key: 'amount', label: 'Nominal', align: 'right' },
    { key: 'notes', label: 'Keterangan' }
];

function tripAllowanceAmount(row) {
    return (parseFloat(row?.subuh_amount) || 0)
        + (parseFloat(row?.rit_amount) || 0)
        + (parseFloat(row?.ritase_amount) || 0)
        + (parseFloat(row?.overnight_amount) || 0);
}

function visibleReportAmount(row, showDriverTrip) {
    const amount = parseFloat(row?.amount) || 0;
    return showDriverTrip ? amount : amount - tripAllowanceAmount(row);
}

function reportSortValue(row, key) {
    if (key === 'activity_date') return dateOnly(row.activity_date);
    if (key === 'user_name') return String(row.user_name || '').toLowerCase();
    if (key === 'division') return String(row.division || '').toLowerCase();
    if (key === 'vehicle') return String(row.vehicle_type_name || row.driver_default_vehicle_name || '').toLowerCase();
    if (key === 'daily_amount') return parseFloat(row.daily_amount) || 0;
    if (key === 'subuh_amount') return parseFloat(row.subuh_amount) || 0;
    if (key === 'rit_count') return parseInt(row.rit_count, 10) || 0;
    if (key === 'ritase_amount') return parseFloat(row.ritase_amount) || 0;
    if (key === 'overnight_amount') return parseFloat(row.overnight_amount) || 0;
    if (key === 'overtime_amount') return parseFloat(row.overtime_amount) || 0;
    if (key === 'overtime_meal_amount') return parseFloat(row.overtime_meal_amount) || 0;
    if (key === 'amount') return parseFloat(row.amount) || 0;
    if (key === 'notes') return String(activityNote(row) || '').toLowerCase();
    return dateOnly(row.activity_date);
}

function sortReportRows(rows, sortConfig) {
    const key = sortConfig?.key || 'activity_date';
    const dir = sortConfig?.direction === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
        const aVal = reportSortValue(a, key);
        const bVal = reportSortValue(b, key);
        if (aVal < bVal) return -1 * dir;
        if (aVal > bVal) return 1 * dir;
        const dateCmp = dateOnly(a.activity_date).localeCompare(dateOnly(b.activity_date));
        if (dateCmp !== 0) return dateCmp;
        return String(a.user_name || '').localeCompare(String(b.user_name || ''), 'id');
    });
}

function flagOn(value) {
    return value === true || value === 't' || value === 'true' || value === 1 || value === '1';
}

function activityNote(activity) {
    const parts = [activity?.rit_notes, activity?.notes]
        .map((value) => String(value || '').trim())
        .filter((value, index, all) => value && all.indexOf(value) === index);
    return parts.join('\n');
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatCurrency(value) {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(value || 0);
}

export default function DriverActivityReport() {
    const { driverVehicleEnabled } = useSettings();
    const showDriverTrip = driverVehicleEnabled;
    const reportColumns = REPORT_SORT_COLUMNS.filter((column) => showDriverTrip || !column.driverTrip);
    const [startDate, setStartDate] = useState(monthStartYmd());
    const [endDate, setEndDate] = useState(todayYmd());
    const [divisions, setDivisions] = useState([]);
    const [crewTicks, setCrewTicks] = useState({ all: true });
    const [selectedUserId, setSelectedUserId] = useState('');
    const [drivers, setDrivers] = useState([]);
    const divisionFilter = selectedDivisions(crewTicks, divisions);
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [page, setPage] = useState(1);
    const [exporting, setExporting] = useState(false);
    const [sortConfig, setSortConfig] = useState({ key: 'activity_date', direction: 'asc' });

    useEffect(() => {
        driverActivitiesAPI.getReportDivisions()
            .then((data) => {
                const list = Array.isArray(data) ? data : [];
                setDivisions(list);
                setCrewTicks(defaultDivisionTicks(list));
            })
            .catch(() => {
                setDivisions([]);
                setCrewTicks({ all: true });
            });
    }, []);

    useEffect(() => {
        if (!divisions.length && divisionFilter !== 'all') return;
        driverActivitiesAPI.getReportPeople({ divisions: divisionFilter })
            .then((data) => setDrivers(data || []))
            .catch(() => setDrivers([]));
    }, [divisionFilter, divisions.length]);

    const nameOptions = drivers;

    useEffect(() => {
        if (selectedUserId && !nameOptions.some((driver) => String(driver.id) === String(selectedUserId))) {
            setSelectedUserId('');
        }
    }, [nameOptions, selectedUserId]);

    useEffect(() => {
        fetchReport();
    }, [startDate, endDate, divisionFilter, selectedUserId]);

    useEffect(() => {
        setPage(1);
    }, [startDate, endDate, divisionFilter, selectedUserId, sortConfig]);

    async function fetchReport() {
        if (!startDate || !endDate) return;
        if (startDate > endDate) {
            setError('Tanggal awal tidak boleh setelah tanggal akhir');
            setRows([]);
            return;
        }
        if (!divisions.length && divisionFilter !== 'all') return;
        setLoading(true);
        setError('');
        try {
            const data = await driverActivitiesAPI.getReport({
                start_date: startDate,
                end_date: endDate,
                divisions: divisionFilter,
                user_id: selectedUserId
            });
            setRows(data?.rows || []);
        } catch (err) {
            setRows([]);
            setError(err.message || 'Gagal memuat laporan aktivitas');
        } finally {
            setLoading(false);
        }
    }

    const summary = useMemo(() => {
        return rows.reduce((acc, row) => ({
            records: acc.records + 1,
            people: acc.people.add(String(row.user_id)),
            rit: acc.rit + (parseInt(row.rit_count, 10) || 0),
            subuh: acc.subuh + (flagOn(row.is_subuh) ? 1 : 0),
            overnight: acc.overnight + (flagOn(row.is_overnight) ? 1 : 0),
            subuh_amount: acc.subuh_amount + (parseFloat(row.subuh_amount) || 0),
            ritase_amount: acc.ritase_amount + (parseFloat(row.ritase_amount) || 0),
            overnight_amount: acc.overnight_amount + (parseFloat(row.overnight_amount) || 0),
            daily_amount: acc.daily_amount + (parseFloat(row.daily_amount) || 0),
            overtime_amount: acc.overtime_amount + (parseFloat(row.overtime_amount) || 0),
            overtime_meal_amount: acc.overtime_meal_amount + (parseFloat(row.overtime_meal_amount) || 0),
            amount: acc.amount + visibleReportAmount(row, showDriverTrip)
        }), { records: 0, people: new Set(), rit: 0, subuh: 0, overnight: 0, subuh_amount: 0, ritase_amount: 0, overnight_amount: 0, daily_amount: 0, overtime_amount: 0, overtime_meal_amount: 0, amount: 0 });
    }, [rows, showDriverTrip]);

    const sortedRows = useMemo(() => sortReportRows(rows, sortConfig), [rows, sortConfig]);
    const paged = slicePage(sortedRows, page);
    const selectedDriver = drivers.find((driver) => String(driver.id) === String(selectedUserId));
    const roleFilterLabel = divisionFilterLabel(crewTicks, divisions);
    const exportParams = {
        start_date: startDate,
        end_date: endDate,
        divisions: divisionFilter,
        user_id: selectedUserId,
        sort_by: sortConfig.key,
        sort_dir: sortConfig.direction
    };

    function handleSort(key) {
        setSortConfig((prev) => ({
            key,
            direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
        }));
    }

    function sortIcon(key) {
        if (sortConfig.key !== key) return <Icon name="ArrowUpDown" size={12} />;
        return sortConfig.direction === 'asc' ? <Icon name="ChevronUp" size={12} /> : <Icon name="ChevronDown" size={12} />;
    }

    function toggleCrewTick(id) {
        setCrewTicks((prev) => {
            if (id === 'all') {
                const nextAll = !prev.all;
                const next = { all: nextAll };
                divisions.forEach((name) => {
                    next[name] = nextAll;
                });
                return next;
            }
            const next = { ...prev, all: false, [id]: !prev[id] };
            next.all = divisions.length > 0 && divisions.every((name) => next[name]);
            return next;
        });
    }

    async function handleExportPDF() {
        setExporting(true);
        try {
            await driverActivitiesAPI.exportReportPDF(exportParams);
        } catch (err) {
            alert(err.message || 'Gagal mengunduh PDF');
        } finally {
            setExporting(false);
        }
    }

    async function handleExportExcel() {
        setExporting(true);
        try {
            await driverActivitiesAPI.exportReportExcel(exportParams);
        } catch (err) {
            alert(err.message || 'Gagal mengunduh Excel');
        } finally {
            setExporting(false);
        }
    }

    function handlePrint() {
        const win = window.open('', '_blank');
        if (!win) return;
        const tripCells = (row) => showDriverTrip ? `
                <td>${escapeHtml(formatCurrency(row.subuh_amount))}</td>
                <td>${escapeHtml(row.rit_count || 0)}</td>
                <td>${escapeHtml(formatCurrency(row.ritase_amount))}</td>
                <td>${escapeHtml(formatCurrency(row.overnight_amount))}</td>` : '';
        const body = sortedRows.map((row) => `
            <tr>
                <td>${escapeHtml(formatDateID(row.activity_date))}</td>
                <td>${escapeHtml(row.user_name)}<br>${escapeHtml(row.employee_id || '')}</td>
                <td>${escapeHtml(divisionLabel(row))}</td>
                <td>${escapeHtml(row.vehicle_type_name || row.driver_default_vehicle_name || '-')}</td>
                <td>${escapeHtml(formatCurrency(row.daily_amount))}</td>
                ${tripCells(row)}
                <td>${escapeHtml(formatCurrency(row.overtime_amount))}</td>
                <td>${escapeHtml(formatCurrency(row.overtime_meal_amount))}</td>
                <td>${escapeHtml(formatCurrency(visibleReportAmount(row, showDriverTrip)))}</td>
                <td>${escapeHtml(activityNote(row) || '-')}</td>
            </tr>
        `).join('');
        win.document.write(`<!doctype html><html><head><title>Laporan Aktivitas Naker</title>
            <style>
                body { font-family: Arial, sans-serif; padding: 16px; }
                h1 { font-size: 18px; margin: 0 0 8px; }
                p { margin: 0 0 12px; font-size: 12px; }
                table { width: 100%; border-collapse: collapse; font-size: 11px; }
                th, td { border: 1px solid #ccc; padding: 4px 6px; text-align: left; }
                th { background: #1e3a8a; color: #fff; }
            </style></head><body>
            <h1>LAPORAN AKTIVITAS NAKER</h1>
            <p>Periode ${escapeHtml(formatDateID(startDate))} s/d ${escapeHtml(formatDateID(endDate))} · ${escapeHtml(roleFilterLabel)}${selectedDriver ? ` · ${escapeHtml(selectedDriver.name)}` : ''}</p>
            <p>Catatan ${summary.records} · Orang ${summary.people.size}${showDriverTrip ? ` · RIT ${summary.rit} · Subuh ${summary.subuh} · Menginap ${summary.overnight}` : ''} · Upah ${escapeHtml(formatCurrency(summary.daily_amount))} · Lembur ${escapeHtml(formatCurrency(summary.overtime_amount))} · Makan Lembur ${escapeHtml(formatCurrency(summary.overtime_meal_amount))} · Total ${escapeHtml(formatCurrency(summary.amount))}</p>
            <table>
                <thead>
                    <tr>
                        <th>Tanggal</th><th>Nama</th><th>Peran</th><th>Kendaraan</th>
                        <th>Upah</th>${showDriverTrip ? '<th>Jalan Subuh</th><th>RIT</th><th>Ritase</th><th>Menginap</th>' : ''}
                        <th>Lembur</th><th>Makan Lembur</th><th>Nominal</th><th>Keterangan</th>
                    </tr>
                </thead>
                <tbody>${body || `<tr><td colspan="${showDriverTrip ? 13 : 9}">Tidak ada data</td></tr>`}</tbody>
                <tfoot>
                    <tr>
                        <td colspan="4"><strong>TOTAL</strong></td>
                        <td><strong>${escapeHtml(formatCurrency(summary.daily_amount))}</strong></td>
                        ${showDriverTrip ? `
                        <td><strong>${escapeHtml(formatCurrency(summary.subuh_amount))}</strong></td>
                        <td><strong>${escapeHtml(summary.rit)}</strong></td>
                        <td><strong>${escapeHtml(formatCurrency(summary.ritase_amount))}</strong></td>
                        <td><strong>${escapeHtml(formatCurrency(summary.overnight_amount))}</strong></td>` : ''}
                        <td><strong>${escapeHtml(formatCurrency(summary.overtime_amount))}</strong></td>
                        <td><strong>${escapeHtml(formatCurrency(summary.overtime_meal_amount))}</strong></td>
                        <td><strong>${escapeHtml(formatCurrency(summary.amount))}</strong></td>
                        <td></td>
                    </tr>
                </tfoot>
            </table>
            </body></html>`);
        win.document.close();
        win.focus();
        win.print();
    }

    return (
        <div>
            <div className="page-header">
                <h1 className="page-title"><Icon name="Truck" size={16} inline /> Laporan Aktivitas Naker</h1>
                <p className="page-subtitle">{showDriverTrip
                    ? 'Rekap upah, lembur, uang makan lembur, RIT, jalan subuh, dan menginap berdasarkan tanggal, nama, dan divisi'
                    : 'Rekap upah, lembur, dan uang makan lembur berdasarkan tanggal, nama, dan divisi'}</p>
            </div>

            <div className="card report-filter-card mb-4">
                <div className="report-filters">
                    <div className="form-group">
                        <label className="form-label">Dari Tanggal</label>
                        <input type="date" className="form-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                    </div>
                    <div className="form-group">
                        <label className="form-label">Sampai Tanggal</label>
                        <input type="date" className="form-input" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
                    </div>
                    <div className="form-group">
                        <label className="form-label">Nama Karyawan</label>
                        <select className="form-input form-select" value={selectedUserId} onChange={(e) => setSelectedUserId(e.target.value)}>
                            <option value="">Semua Nama</option>
                            {nameOptions.map((driver) => (
                                <option key={driver.id} value={driver.id}>
                                    {driver.name} ({divisionLabel(driver)})
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
                <div className="report-crew-ticks">
                    <label className={`report-crew-tick${crewTicks.all ? ' is-on' : ''}`}>
                        <input
                            type="checkbox"
                            checked={!!crewTicks.all}
                            onChange={() => toggleCrewTick('all')}
                        />
                        All Karyawan
                    </label>
                    {divisions.map((name) => (
                        <label key={name} className={`report-crew-tick${crewTicks[name] ? ' is-on' : ''}`}>
                            <input
                                type="checkbox"
                                checked={!!crewTicks[name]}
                                onChange={() => toggleCrewTick(name)}
                            />
                            {name}
                        </label>
                    ))}
                </div>
            </div>

            {error && <div className="alert alert-danger mb-4">{error}</div>}

            <div className="report-stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                <div className="card status-card">
                    <div className="status-card-icon primary"><Icon name="Users" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>Orang</h3>
                        <p>{summary.people.size}</p>
                    </div>
                </div>
                {showDriverTrip && (
                <div className="card status-card">
                    <div className="status-card-icon warning"><Icon name="RefreshCw" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>Total RIT</h3>
                        <p>{summary.rit}</p>
                    </div>
                </div>
                )}
                {showDriverTrip && (
                <div className="card status-card">
                    <div className="status-card-icon info"><Icon name="Moon" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>Jalan Subuh</h3>
                        <p>{summary.subuh}</p>
                    </div>
                </div>
                )}
                {showDriverTrip && (
                <div className="card status-card">
                    <div className="status-card-icon success"><Icon name="Building2" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>Menginap</h3>
                        <p>{summary.overnight}</p>
                    </div>
                </div>
                )}
                <div className="card status-card">
                    <div className="status-card-icon primary"><Icon name="Banknote" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>Total Upah</h3>
                        <p>{formatCurrency(summary.daily_amount)}</p>
                    </div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon warning"><Icon name="Clock" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>Total Lembur</h3>
                        <p>{formatCurrency(summary.overtime_amount)}</p>
                    </div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon warning"><Icon name="Wallet" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>Total Makan Lembur</h3>
                        <p>{formatCurrency(summary.overtime_meal_amount)}</p>
                    </div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon success"><Icon name="Banknote" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>Total Nominal</h3>
                        <p>{formatCurrency(summary.amount)}</p>
                    </div>
                </div>
            </div>

            <div className="card">
                <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div>
                        <h2 className="card-title">Rincian Aktivitas</h2>
                        <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--gray-500)' }}>
                            {formatDateID(startDate)} s/d {formatDateID(endDate)} · {roleFilterLabel}
                            {selectedDriver ? ` · ${selectedDriver.name}` : ''}
                        </p>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <button className="btn btn-outline" onClick={handlePrint}>
                            <Icon name="Printer" size={16} inline /> Print
                        </button>
                        <button className="btn btn-outline" onClick={handleExportPDF} disabled={exporting}>
                            <Icon name="FileText" size={16} inline /> PDF
                        </button>
                        <button className="btn btn-outline" onClick={handleExportExcel} disabled={exporting}>
                            <Icon name="BarChart3" size={16} inline /> Excel
                        </button>
                    </div>
                </div>

                {loading ? (
                    <div style={{ textAlign: 'center', padding: '2rem' }}>
                        <div className="loading-spinner" style={{ margin: '0 auto' }} />
                    </div>
                ) : rows.length === 0 ? (
                    <div className="empty-state">
                        <p className="empty-state-text">Tidak ada aktivitas pada filter ini</p>
                    </div>
                ) : (
                    <div className="table-container">
                        <table className="table">
                            <thead>
                                <tr>
                                    {reportColumns.map((column) => (
                                        <th
                                            key={column.key}
                                            className={`sortable${sortConfig.key === column.key ? ' active' : ''}`}
                                            style={column.align ? { textAlign: column.align } : undefined}
                                            onClick={() => handleSort(column.key)}
                                        >
                                            {column.label}
                                            {sortIcon(column.key)}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {paged.items.map((row) => (
                                    <tr key={row.id}>
                                        <td style={{ whiteSpace: 'nowrap' }}>{formatDateID(row.activity_date)}</td>
                                        <td>
                                            <div style={{ fontWeight: 600 }}>{row.user_name}</div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>{row.employee_id}</div>
                                        </td>
                                        <td>{divisionLabel(row)}</td>
                                        <td>{row.vehicle_type_name || row.driver_default_vehicle_name || '-'}</td>
                                        <td style={{ textAlign: 'right' }}>{formatCurrency(row.daily_amount)}</td>
                                        {showDriverTrip && <td style={{ textAlign: 'right' }}>{formatCurrency(row.subuh_amount)}</td>}
                                        {showDriverTrip && <td style={{ textAlign: 'center' }}>{row.rit_count || 0}</td>}
                                        {showDriverTrip && <td style={{ textAlign: 'right' }}>{formatCurrency(row.ritase_amount)}</td>}
                                        {showDriverTrip && <td style={{ textAlign: 'right' }}>{formatCurrency(row.overnight_amount)}</td>}
                                        <td style={{ textAlign: 'right' }}>{formatCurrency(row.overtime_amount)}</td>
                                        <td style={{ textAlign: 'right' }}>{formatCurrency(row.overtime_meal_amount)}</td>
                                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatCurrency(visibleReportAmount(row, showDriverTrip))}</td>
                                        <td style={{ whiteSpace: 'pre-line' }}>{activityNote(row) || '-'}</td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr>
                                    <td colSpan={4} style={{ fontWeight: 700 }}>TOTAL</td>
                                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatCurrency(summary.daily_amount)}</td>
                                    {showDriverTrip && <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatCurrency(summary.subuh_amount)}</td>}
                                    {showDriverTrip && <td style={{ textAlign: 'center', fontWeight: 700 }}>{summary.rit}</td>}
                                    {showDriverTrip && <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatCurrency(summary.ritase_amount)}</td>}
                                    {showDriverTrip && <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatCurrency(summary.overnight_amount)}</td>}
                                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatCurrency(summary.overtime_amount)}</td>
                                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatCurrency(summary.overtime_meal_amount)}</td>
                                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatCurrency(summary.amount)}</td>
                                    <td></td>
                                </tr>
                            </tfoot>
                        </table>
                        <ListPagination page={page} total={rows.length} onPageChange={setPage} itemLabel="aktivitas" />
                    </div>
                )}
            </div>
        </div>
    );
}
