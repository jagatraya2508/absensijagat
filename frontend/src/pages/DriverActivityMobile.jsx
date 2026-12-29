import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { driverActivitiesAPI, vehicleTypesAPI } from '../utils/api';
import { todayYmd } from '../utils/appTime';
import { useAuth } from '../context/AuthContext';
import Icon from '../components/Icon';

function dateOnly(value) {
    if (!value) return '';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    return todayYmd(new Date(value));
}

function driverLabel(driver) {
    const role = driver.driver_role === 'kenek' ? 'Kenek' : (driver.driver_role === 'supir' ? 'Supir' : '');
    return [driver.name, role].filter(Boolean).join(' · ');
}

function flagOn(value) {
    return value === true || value === 't' || value === 'true' || value === 1 || value === '1';
}

function summarizeToday(rows) {
    if (!rows.length) return null;
    const ritCount = rows.reduce((sum, row) => sum + (parseInt(row.rit_count, 10) || 0), 0);
    const subuhRow = rows.find((row) => flagOn(row.is_subuh));
    const departure = subuhRow?.departure_time ? String(subuhRow.departure_time).slice(0, 5) : '';
    return {
        ritCount: ritCount || rows.length,
        isSubuh: !!subuhRow,
        departure,
        isOvernight: rows.some((row) => flagOn(row.is_overnight))
    };
}

function emptyForm(driver, today) {
    return {
        user_id: driver?.id || '',
        activity_date: today,
        is_subuh: false,
        departure_time: '',
        rit_count: 1,
        rit_notes: '',
        is_overnight: false,
        notes: '',
        ritase_dekat: 0,
        ritase_jauh: 0,
        vehicle_type_id: driver?.vehicle_type_id || ''
    };
}

export default function DriverActivityMobile() {
    const { logout, isDriverActivityOnly } = useAuth();
    const navigate = useNavigate();
    const driverOnly = isDriverActivityOnly();
    const today = todayYmd();
    const [drivers, setDrivers] = useState([]);
    const [vehicleTypes, setVehicleTypes] = useState([]);
    const [activities, setActivities] = useState([]);
    const [search, setSearch] = useState('');
    const [selectedDriver, setSelectedDriver] = useState(null);
    const [editId, setEditId] = useState(null);
    const [formData, setFormData] = useState(emptyForm(null, today));
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    useEffect(() => {
        loadAll();
    }, []);

    async function loadAll() {
        setLoading(true);
        setError('');
        try {
            const month = parseInt(today.slice(5, 7), 10);
            const year = parseInt(today.slice(0, 4), 10);
            const [driverRows, vehicleRows, activityRows] = await Promise.all([
                driverActivitiesAPI.getDrivers(),
                vehicleTypesAPI.getAll().catch(() => []),
                driverActivitiesAPI.getAll({ month, year })
            ]);
            setDrivers(driverRows || []);
            setVehicleTypes(vehicleRows || []);
            setActivities((activityRows || []).filter((row) => dateOnly(row.activity_date) === today));
        } catch (err) {
            setError(err.message || 'Gagal memuat data driver');
        } finally {
            setLoading(false);
        }
    }

    const todayByDriver = useMemo(() => {
        const map = new Map();
        activities.forEach((row) => {
            const key = String(row.user_id);
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(row);
        });
        return map;
    }, [activities]);

    const filteredDrivers = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return drivers;
        return drivers.filter((driver) =>
            String(driver.name || '').toLowerCase().includes(q)
            || String(driver.employee_id || '').toLowerCase().includes(q)
        );
    }, [drivers, search]);

    function openDriver(driver) {
        const existing = (todayByDriver.get(String(driver.id)) || [])[0] || null;
        setSelectedDriver(driver);
        setEditId(existing?.id || null);
        setError('');
        setSuccess('');
        if (existing) {
            setFormData({
                user_id: driver.id,
                activity_date: today,
                is_subuh: !!existing.is_subuh,
                departure_time: existing.departure_time ? String(existing.departure_time).slice(0, 5) : '',
                rit_count: existing.rit_count || 1,
                rit_notes: existing.rit_notes || '',
                is_overnight: !!existing.is_overnight,
                notes: existing.notes || existing.rit_notes || '',
                ritase_dekat: existing.ritase_dekat || 0,
                ritase_jauh: existing.ritase_jauh || 0,
                vehicle_type_id: existing.vehicle_type_id || driver.vehicle_type_id || ''
            });
        } else {
            setFormData(emptyForm(driver, today));
        }
    }

    function changeRit(delta) {
        setFormData((prev) => {
            const ritCount = Math.max(1, (prev.rit_count || 1) + delta);
            const extra = Math.max(0, ritCount - 1);
            let dekat = prev.ritase_dekat || 0;
            let jauh = prev.ritase_jauh || 0;
            if (delta > 0) dekat += 1;
            if (dekat + jauh > extra) {
                if (dekat > extra) {
                    dekat = extra;
                    jauh = 0;
                } else {
                    jauh = extra - dekat;
                }
            }
            if (extra === 0) {
                dekat = 0;
                jauh = 0;
            }
            return { ...prev, rit_count: ritCount, ritase_dekat: dekat, ritase_jauh: jauh };
        });
    }

    async function handleSave(e) {
        e.preventDefault();
        if (!formData.user_id) return;
        setSaving(true);
        setError('');
        try {
            if (editId) {
                await driverActivitiesAPI.update(editId, formData);
            } else {
                await driverActivitiesAPI.create(formData);
            }
            setSuccess(`${selectedDriver?.name || 'Driver'} tersimpan`);
            setSelectedDriver(null);
            setEditId(null);
            await loadAll();
        } catch (err) {
            setError(err.message || 'Gagal menyimpan aktivitas');
        } finally {
            setSaving(false);
        }
    }

    const recordedCount = todayByDriver.size;

    return (
        <div className="driver-gate">
            <div className="page-header">
                <h1 className="page-title"><Icon name="Truck" size={16} inline /> Catat Aktivitas Driver & Kenek</h1>
                <p className="page-subtitle">
                    {driverOnly
                        ? 'Akun ini hanya untuk mencatat aktivitas driver hari ini.'
                        : 'Untuk HP di depan. Absensi tetap bisa dipakai dari menu Absensi.'}
                </p>
                {driverOnly && (
                    <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => { logout(); navigate('/login'); }}
                    >
                        Keluar
                    </button>
                )}
            </div>

            {success && (
                <div className="alert alert-success mb-3">
                    <span className="alert-icon"><Icon name="Check" size={16} inline /></span> {success}
                </div>
            )}
            {error && !selectedDriver && (
                <div className="alert alert-danger mb-3">
                    <span className="alert-icon"><Icon name="AlertTriangle" size={16} inline /></span> {error}
                </div>
            )}

            {!selectedDriver ? (
                <>
                    <div className="card driver-gate-summary">
                        <div>
                            <div className="driver-gate-date">{new Date(`${today}T12:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
                            <div className="driver-gate-count">{recordedCount} dari {drivers.length} driver sudah dicatat hari ini</div>
                        </div>
                        {!driverOnly && (
                            <Link to="/admin/driver-activities" className="btn btn-outline btn-sm">Rekap Admin</Link>
                        )}
                    </div>

                    <input
                        className="form-input driver-gate-search"
                        type="search"
                        placeholder="Cari nama atau ID driver"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />

                    {loading ? (
                        <div style={{ textAlign: 'center', padding: '2rem' }}>
                            <div className="loading-spinner" style={{ margin: '0 auto' }} />
                        </div>
                    ) : filteredDrivers.length === 0 ? (
                        <div className="empty-state">
                            <p className="empty-state-text">Tidak ada driver yang cocok</p>
                        </div>
                    ) : (
                        <div className="driver-gate-list">
                            {filteredDrivers.map((driver) => {
                                const rows = todayByDriver.get(String(driver.id)) || [];
                                const recorded = summarizeToday(rows);
                                return (
                                    <button
                                        key={driver.id}
                                        type="button"
                                        className={`driver-gate-item${recorded ? ' is-done' : ''}`}
                                        onClick={() => openDriver(driver)}
                                    >
                                        <div className="driver-gate-item-main">
                                            <div className="driver-gate-item-top">
                                                <div>
                                                    <div className="driver-gate-name">{driverLabel(driver)}</div>
                                                    <div className="driver-gate-meta">{driver.employee_id}{driver.vehicle_type_name ? ` · ${driver.vehicle_type_name}` : ''}</div>
                                                </div>
                                                <div className="driver-gate-status">
                                                    {recorded ? 'Sudah dicatat' : 'Belum dicatat'}
                                                </div>
                                            </div>
                                            <div className="driver-gate-facts">
                                                <span className={`driver-gate-fact${recorded ? ' is-rit' : ''}`}>
                                                    RIT {recorded ? recorded.ritCount : '—'}
                                                </span>
                                                <span className={`driver-gate-fact${recorded?.isSubuh ? ' is-subuh' : ''}`}>
                                                    Jalan Subuh {recorded ? (recorded.isSubuh ? `Ya${recorded.departure ? ` ${recorded.departure}` : ''}` : 'Tidak') : '—'}
                                                </span>
                                                <span className={`driver-gate-fact${recorded?.isOvernight ? ' is-inap' : ''}`}>
                                                    Menginap {recorded ? (recorded.isOvernight ? 'Ya' : 'Tidak') : '—'}
                                                </span>
                                            </div>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </>
            ) : (
                <form className="card driver-gate-form" onSubmit={handleSave}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => { setSelectedDriver(null); setError(''); }}>
                        Kembali ke daftar
                    </button>
                    <h2 className="driver-gate-form-title">{driverLabel(selectedDriver)}</h2>
                    <p className="driver-gate-meta">{selectedDriver.employee_id} · {new Date(`${today}T12:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>

                    {error && (
                        <div className="alert alert-danger mb-3">
                            <span className="alert-icon"><Icon name="AlertTriangle" size={16} inline /></span> {error}
                        </div>
                    )}

                    <label className="form-label">Kendaraan hari ini</label>
                    <select
                        className="form-input form-select"
                        value={formData.vehicle_type_id || ''}
                        onChange={(e) => setFormData((prev) => ({ ...prev, vehicle_type_id: e.target.value ? parseInt(e.target.value, 10) : '' }))}
                    >
                        <option value="">Ikuti kendaraan standar driver</option>
                        {vehicleTypes.map((vt) => (
                            <option key={vt.id} value={vt.id}>{vt.name}</option>
                        ))}
                    </select>

                    <div className="driver-gate-toggles">
                        <button
                            type="button"
                            className={`driver-gate-toggle${formData.is_subuh ? ' is-on subuh' : ''}`}
                            onClick={() => setFormData((prev) => ({ ...prev, is_subuh: !prev.is_subuh }))}
                        >
                            <Icon name="Moon" size={22} />
                            <span>Jalan Subuh</span>
                            <small>{formData.is_subuh ? 'Ya' : 'Tidak'}</small>
                        </button>
                        <div className="driver-gate-toggle rit">
                            <Icon name="RefreshCw" size={22} />
                            <span>Jumlah RIT</span>
                            <div className="driver-gate-stepper">
                                <button type="button" onClick={() => changeRit(-1)}>−</button>
                                <strong>{formData.rit_count}</strong>
                                <button type="button" onClick={() => changeRit(1)}>+</button>
                            </div>
                        </div>
                        <button
                            type="button"
                            className={`driver-gate-toggle${formData.is_overnight ? ' is-on inap' : ''}`}
                            onClick={() => setFormData((prev) => ({ ...prev, is_overnight: !prev.is_overnight }))}
                        >
                            <Icon name="Building2" size={22} />
                            <span>Menginap</span>
                            <small>{formData.is_overnight ? 'Ya' : 'Tidak'}</small>
                        </button>
                    </div>

                    {formData.is_subuh && (
                        <div className="form-group">
                            <label className="form-label">Jam berangkat</label>
                            <input
                                className="form-input"
                                type="time"
                                value={formData.departure_time}
                                onChange={(e) => setFormData((prev) => ({ ...prev, departure_time: e.target.value }))}
                            />
                        </div>
                    )}

                    {formData.rit_count > 1 && (
                        <div className="driver-gate-ritase">
                            <div>Ritase tambahan: {formData.rit_count - 1} trip</div>
                            <div className="driver-gate-ritase-row">
                                <span>Dekat</span>
                                <div className="driver-gate-stepper">
                                    <button type="button" onClick={() => setFormData((prev) => {
                                        const dekat = Math.max(0, (prev.ritase_dekat || 0) - 1);
                                        return { ...prev, ritase_dekat: dekat, ritase_jauh: (prev.rit_count - 1) - dekat };
                                    })}>−</button>
                                    <strong>{formData.ritase_dekat}</strong>
                                    <button type="button" onClick={() => setFormData((prev) => {
                                        const dekat = Math.min(prev.rit_count - 1, (prev.ritase_dekat || 0) + 1);
                                        return { ...prev, ritase_dekat: dekat, ritase_jauh: (prev.rit_count - 1) - dekat };
                                    })}>+</button>
                                </div>
                            </div>
                            <div className="driver-gate-ritase-row">
                                <span>Jauh</span>
                                <div className="driver-gate-stepper">
                                    <button type="button" onClick={() => setFormData((prev) => {
                                        const jauh = Math.max(0, (prev.ritase_jauh || 0) - 1);
                                        return { ...prev, ritase_jauh: jauh, ritase_dekat: (prev.rit_count - 1) - jauh };
                                    })}>−</button>
                                    <strong>{formData.ritase_jauh}</strong>
                                    <button type="button" onClick={() => setFormData((prev) => {
                                        const jauh = Math.min(prev.rit_count - 1, (prev.ritase_jauh || 0) + 1);
                                        return { ...prev, ritase_jauh: jauh, ritase_dekat: (prev.rit_count - 1) - jauh };
                                    })}>+</button>
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="form-group">
                        <label className="form-label">Keterangan</label>
                        <textarea
                            className="form-input"
                            rows={2}
                            value={formData.notes}
                            onChange={(e) => setFormData((prev) => ({ ...prev, notes: e.target.value }))}
                            placeholder="Opsional"
                        />
                    </div>

                    <button type="submit" className="btn btn-primary driver-gate-save" disabled={saving}>
                        {saving ? 'Menyimpan...' : (editId ? 'Update Catatan Hari Ini' : 'Simpan Catatan Hari Ini')}
                    </button>
                </form>
            )}
        </div>
    );
}
