import { useEffect, useMemo, useState } from 'react';
import { driverTrackingAPI } from '../utils/api';
import { todayYmd } from '../utils/appTime';
import { TRACKING_TYPES, getTrackingTypeMeta } from '../utils/tracking';
import Icon from '../components/Icon';
import ListPagination, { slicePage } from '../components/ListPagination';

function monthStartYmd() {
    const today = todayYmd();
    return `${today.slice(0, 8)}01`;
}

function formatDateID(value) {
    if (!value) return '-';
    return new Date(`${String(value).slice(0, 10)}T12:00:00`).toLocaleDateString('id-ID', {
        day: 'numeric', month: 'short', year: 'numeric'
    });
}

function formatDateTime(value) {
    if (!value) return '-';
    return new Date(value).toLocaleString('id-ID', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
}

function formatRupiah(value) {
    return `Rp ${Math.round(parseFloat(value) || 0).toLocaleString('id-ID')}`;
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function mapsHref(lat, lng) {
    if (lat == null || lng == null || lat === '' || lng === '') return '';
    return `https://www.google.com/maps?q=${lat},${lng}`;
}

export default function AdminTrackingReport() {
    const [startDate, setStartDate] = useState(monthStartYmd());
    const [endDate, setEndDate] = useState(todayYmd());
    const [userId, setUserId] = useState('');
    const [trackingType, setTrackingType] = useState('');
    const [status, setStatus] = useState('');
    const [customer, setCustomer] = useState('');
    const [customerInput, setCustomerInput] = useState('');
    const [people, setPeople] = useState([]);
    const [records, setRecords] = useState([]);
    const [summary, setSummary] = useState({});
    const [loading, setLoading] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [error, setError] = useState('');
    const [page, setPage] = useState(1);
    const [imageModal, setImageModal] = useState({ open: false, src: '', caption: '' });

    const filters = useMemo(() => ({
        start_date: startDate,
        end_date: endDate,
        user_id: userId || undefined,
        tracking_type: trackingType || undefined,
        status: status || undefined,
        customer: customer || undefined,
    }), [startDate, endDate, userId, trackingType, status, customer]);

    useEffect(() => {
        const timeout = setTimeout(() => setCustomer(customerInput.trim()), 400);
        return () => clearTimeout(timeout);
    }, [customerInput]);

    useEffect(() => {
        setPage(1);
        fetchReport();
    }, [filters]);

    async function fetchReport() {
        setLoading(true);
        setError('');
        try {
            const data = await driverTrackingAPI.getReport(filters);
            setRecords(data.records || []);
            setSummary(data.summary || {});
            setPeople(data.people || []);
        } catch (err) {
            setRecords([]);
            setSummary({});
            setError(err.message || 'Gagal memuat laporan tracking');
        } finally {
            setLoading(false);
        }
    }

    const paged = slicePage(records, page);

    async function handleExportPDF() {
        setExporting(true);
        try {
            await driverTrackingAPI.exportReportPDF(filters);
        } catch (err) {
            alert(err.message || 'Gagal mengunduh PDF');
        } finally {
            setExporting(false);
        }
    }

    async function handleExportExcel() {
        setExporting(true);
        try {
            await driverTrackingAPI.exportReportExcel(filters);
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
        const body = records.map((row, index) => `
            <tr>
                <td>${index + 1}</td>
                <td>${escapeHtml(formatDateID(row.tracking_date))}</td>
                <td>${escapeHtml(row.driver_name || '-')}<br>${escapeHtml(row.employee_id || '')}</td>
                <td>${escapeHtml(row.type_label || '-')}</td>
                <td>${escapeHtml(row.customer_name || '-')}</td>
                <td>${escapeHtml(formatDateTime(row.checkin_time))}<br>${escapeHtml(row.checkin_coord || '-')}</td>
                <td>${escapeHtml(formatDateTime(row.checkout_time))}<br>${escapeHtml(row.checkout_coord || '-')}</td>
                <td>${escapeHtml(row.duration_label || '-')}</td>
                <td>${escapeHtml(row.status_label || '-')}</td>
                <td>${escapeHtml(row.notes || '-')}</td>
            </tr>
        `).join('');
        const win = window.open('', '_blank');
        if (!win) return;
        win.document.write(`<!doctype html><html><head><title>Laporan Tracking Kunjungan</title>
            <style>
                body { font-family: Arial, sans-serif; padding: 16px; }
                h1 { font-size: 18px; margin: 0 0 8px; }
                p { margin: 0 0 12px; font-size: 12px; }
                table { width: 100%; border-collapse: collapse; font-size: 11px; }
                th, td { border: 1px solid #ccc; padding: 4px 6px; text-align: left; vertical-align: top; }
                th { background: #1e3a8a; color: #fff; }
            </style></head><body>
            <h1>LAPORAN TRACKING KUNJUNGAN</h1>
            <p>Periode ${escapeHtml(formatDateID(startDate))} s/d ${escapeHtml(formatDateID(endDate))}</p>
            <p>Kunjungan ${summary.total || 0} · Orang ${summary.people || 0} · Customer ${summary.customers || 0} · Aktif ${summary.active || 0} · Selesai ${summary.completed || 0} · Durasi ${escapeHtml(summary.duration_label || '-')}</p>
            <table>
                <thead>
                    <tr>
                        <th>No</th><th>Tanggal</th><th>Nama</th><th>Jenis</th><th>Customer</th>
                        <th>Check-in</th><th>Check-out</th><th>Durasi</th><th>Status</th><th>Keterangan</th>
                    </tr>
                </thead>
                <tbody>${body}</tbody>
            </table>
            </body></html>`);
        win.document.close();
        win.focus();
        win.print();
    }

    return (
        <div>
            <div className="page-header">
                <h1 className="page-title"><Icon name="MapPin" size={16} inline /> Laporan Tracking Kunjungan</h1>
                <p className="page-subtitle">Rekap lengkap check-in, check-out, koordinat, durasi, customer, dan keterangan kunjungan</p>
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
                        <label className="form-label">Karyawan</label>
                        <select className="form-input form-select" value={userId} onChange={(e) => setUserId(e.target.value)}>
                            <option value="">Semua Karyawan</option>
                            {people.map((person) => (
                                <option key={person.id} value={person.id}>{person.name} ({person.employee_id})</option>
                            ))}
                        </select>
                    </div>
                    <div className="form-group">
                        <label className="form-label">Jenis</label>
                        <select className="form-input form-select" value={trackingType} onChange={(e) => setTrackingType(e.target.value)}>
                            <option value="">Semua Jenis</option>
                            {Object.values(TRACKING_TYPES).map((type) => (
                                <option key={type.key} value={type.key}>{type.label}</option>
                            ))}
                        </select>
                    </div>
                    <div className="form-group">
                        <label className="form-label">Status</label>
                        <select className="form-input form-select" value={status} onChange={(e) => setStatus(e.target.value)}>
                            <option value="">Semua Status</option>
                            <option value="checked_in">Aktif</option>
                            <option value="completed">Selesai</option>
                        </select>
                    </div>
                    <div className="form-group">
                        <label className="form-label">Customer</label>
                        <input type="text" className="form-input" placeholder="Cari nama customer..." value={customerInput} onChange={(e) => setCustomerInput(e.target.value)} />
                    </div>
                </div>
            </div>

            {error && <div className="alert alert-danger mb-4">{error}</div>}

            <div className="report-stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
                <div className="card status-card">
                    <div className="status-card-icon primary"><Icon name="MapPin" size={16} inline /></div>
                    <div className="status-card-content"><h3>Kunjungan</h3><p>{summary.total || 0}</p></div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon success"><Icon name="Users" size={16} inline /></div>
                    <div className="status-card-content"><h3>Orang</h3><p>{summary.people || 0}</p></div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon warning"><Icon name="Store" size={16} inline /></div>
                    <div className="status-card-content"><h3>Customer</h3><p>{summary.customers || 0}</p></div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon success"><Icon name="Circle" size={16} inline /></div>
                    <div className="status-card-content"><h3>Aktif</h3><p>{summary.active || 0}</p></div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon primary"><Icon name="CheckCircle2" size={16} inline /></div>
                    <div className="status-card-content"><h3>Selesai</h3><p>{summary.completed || 0}</p></div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon warning"><Icon name="Clock" size={16} inline /></div>
                    <div className="status-card-content"><h3>Total Durasi</h3><p>{summary.duration_label || '0m'}</p></div>
                </div>
            </div>

            <div className="card">
                <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div>
                        <h2 className="card-title">Rincian Tracking</h2>
                        <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--gray-500)' }}>
                            {formatDateID(startDate)} s/d {formatDateID(endDate)}
                        </p>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <button className="btn btn-outline" onClick={handlePrint}><Icon name="Printer" size={16} inline /> Print</button>
                        <button className="btn btn-outline" onClick={handleExportPDF} disabled={exporting}><Icon name="FileText" size={16} inline /> PDF</button>
                        <button className="btn btn-outline" onClick={handleExportExcel} disabled={exporting}><Icon name="BarChart3" size={16} inline /> Excel</button>
                    </div>
                </div>

                {loading ? (
                    <div style={{ textAlign: 'center', padding: '2rem' }}>
                        <div className="loading-spinner" style={{ margin: '0 auto' }} />
                    </div>
                ) : records.length === 0 ? (
                    <div className="empty-state">
                        <p className="empty-state-text">Tidak ada data tracking pada filter ini</p>
                    </div>
                ) : (
                    <>
                        <div className="table-container">
                            <table className="table">
                                <thead>
                                    <tr>
                                        <th>Tanggal</th>
                                        <th>Nama</th>
                                        <th>Jenis</th>
                                        <th>Customer</th>
                                        <th>Check-in</th>
                                        <th>Check-out</th>
                                        <th>Durasi</th>
                                        <th>Status</th>
                                        <th>Tagihan</th>
                                        <th>Keterangan</th>
                                        <th>Foto</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {paged.items.map((row) => (
                                        <tr key={row.id}>
                                            <td style={{ whiteSpace: 'nowrap' }}>{formatDateID(row.tracking_date)}</td>
                                            <td style={{ minWidth: 140 }}>
                                                <div style={{ fontWeight: 600 }}>{row.driver_name}</div>
                                                <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>{row.employee_id}</div>
                                                {(row.division || row.department) && (
                                                    <div style={{ fontSize: '0.72rem', color: 'var(--gray-500)' }}>{[row.division, row.department].filter(Boolean).join(' · ')}</div>
                                                )}
                                            </td>
                                            <td style={{ whiteSpace: 'nowrap' }}>{getTrackingTypeMeta(row.tracking_type).label}</td>
                                            <td style={{ minWidth: 150 }}>
                                                <div style={{ fontWeight: 600 }}>{row.customer_name}</div>
                                                {row.address && <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>{row.address}</div>}
                                            </td>
                                            <td style={{ minWidth: 170 }}>
                                                <div style={{ whiteSpace: 'nowrap' }}>{formatDateTime(row.checkin_time)}</div>
                                                {row.checkin_coord !== '-' && (
                                                    <div style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                                                        {row.checkin_coord}{' '}
                                                        <a href={mapsHref(row.checkin_latitude, row.checkin_longitude)} target="_blank" rel="noreferrer">Buka Maps</a>
                                                    </div>
                                                )}
                                            </td>
                                            <td style={{ minWidth: 170 }}>
                                                <div style={{ whiteSpace: 'nowrap' }}>{formatDateTime(row.checkout_time)}</div>
                                                {row.checkout_coord !== '-' && (
                                                    <div style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                                                        {row.checkout_coord}{' '}
                                                        <a href={mapsHref(row.checkout_latitude, row.checkout_longitude)} target="_blank" rel="noreferrer">Buka Maps</a>
                                                    </div>
                                                )}
                                            </td>
                                            <td style={{ whiteSpace: 'nowrap' }}>{row.duration_label}</td>
                                            <td>
                                                <span className={`badge ${row.status === 'completed' ? 'badge-primary' : 'badge-success'}`}>
                                                    {row.status_label}
                                                </span>
                                            </td>
                                            <td>
                                                {row.tracking_type === 'collection' ? (
                                                    <div style={{ fontSize: '0.78rem' }}>
                                                        {row.invoice_number && <div>INV {row.invoice_number}</div>}
                                                        {row.amount_billed != null && <div>Tagihan {formatRupiah(row.amount_billed)}</div>}
                                                        {row.amount_collected != null && <div>Tertagih {formatRupiah(row.amount_collected)}</div>}
                                                        {row.collection_status && <div>{row.collection_status}{row.payment_method ? ` · ${row.payment_method}` : ''}</div>}
                                                        {!row.invoice_number && row.amount_billed == null && !row.collection_status && '-'}
                                                    </div>
                                                ) : '-'}
                                            </td>
                                            <td style={{ maxWidth: 220, whiteSpace: 'pre-line' }}>{row.notes || '-'}</td>
                                            <td>
                                                <div style={{ display: 'flex', gap: '0.25rem' }}>
                                                    {row.checkin_photo_path && (
                                                        <img src={row.checkin_photo_path} alt="Check-in" style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover', cursor: 'pointer' }}
                                                            onClick={() => setImageModal({ open: true, src: row.checkin_photo_path, caption: `Check-in - ${row.customer_name}` })} />
                                                    )}
                                                    {row.checkout_photo_path && (
                                                        <img src={row.checkout_photo_path} alt="Check-out" style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover', cursor: 'pointer' }}
                                                            onClick={() => setImageModal({ open: true, src: row.checkout_photo_path, caption: `Check-out - ${row.customer_name}` })} />
                                                    )}
                                                    {!row.checkin_photo_path && !row.checkout_photo_path && '-'}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <ListPagination page={page} total={records.length} onPageChange={setPage} itemLabel="kunjungan" />
                    </>
                )}
            </div>

            {imageModal.open && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 9999, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '1rem' }}
                    onClick={() => setImageModal({ ...imageModal, open: false })}>
                    <div style={{ textAlign: 'center', maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
                        <img src={imageModal.src} alt={imageModal.caption} style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 'var(--radius-lg)' }} />
                        <p style={{ marginTop: '0.75rem', color: 'var(--gray-300)' }}>{imageModal.caption}</p>
                    </div>
                </div>
            )}
        </div>
    );
}
