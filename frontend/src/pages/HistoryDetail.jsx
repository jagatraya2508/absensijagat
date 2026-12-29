import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { attendanceAPI } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import Icon from '../components/Icon';
import { formatDateTimeWib } from '../utils/appTime';

function formatWhen(value) {
    return formatDateTimeWib(value, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

export default function HistoryDetail() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const [record, setRecord] = useState(null);
    const [photoUrl, setPhotoUrl] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const isAdmin = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'superadmin';

    useEffect(() => {
        let active = true;
        let objectUrl = '';
        setLoading(true);
        setPhotoUrl('');
        setRecord(null);

        attendanceAPI.getById(id)
            .then(async (data) => {
                if (!active) return;
                setRecord(data);
                if (!data.photo_path || data.photo_path === 'manual') return;
                const apiBase = import.meta.env.VITE_API_URL || '/api';
                const token = localStorage.getItem('token');
                const response = await fetch(`${apiBase}/attendance/${id}/photo`, {
                    headers: token ? { Authorization: `Bearer ${token}` } : {}
                });
                if (!response.ok || !active) return;
                const blob = await response.blob();
                const type = blob.type || response.headers.get('content-type') || '';
                if (!active || !type.startsWith('image/')) return;
                objectUrl = URL.createObjectURL(blob);
                setPhotoUrl(objectUrl);
            })
            .catch((err) => {
                if (active) setError(err.message || 'Gagal memuat detail absensi');
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [id]);

    function goBack() {
        if (window.history.length > 1) navigate(-1);
        else navigate('/history');
    }

    async function handleDelete() {
        if (!window.confirm('Hapus data absensi ini? Foto dan data tidak bisa dikembalikan.')) return;
        try {
            await attendanceAPI.delete(id);
            goBack();
        } catch (err) {
            alert(err.message || 'Gagal menghapus data absensi');
        }
    }

    const latitude = record?.latitude != null ? Number(record.latitude) : null;
    const longitude = record?.longitude != null ? Number(record.longitude) : null;
    const hasCoords = Number.isFinite(latitude) && Number.isFinite(longitude) && !(latitude === 0 && longitude === 0);
    const isCheckIn = record?.type === 'check_in';

    return (
        <div>
            <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                <div>
                    <button type="button" className="btn btn-outline" onClick={goBack} style={{ marginBottom: '0.75rem' }}>
                        <Icon name="ArrowLeft" size={16} inline /> Kembali
                    </button>
                    <h1 className="page-title">Detail Absensi</h1>
                    <p className="page-subtitle">Foto dan koordinat jam absen</p>
                </div>
                {isAdmin && record && (
                    <button type="button" className="btn btn-danger" onClick={handleDelete}>
                        <Icon name="Trash2" size={16} inline /> Hapus
                    </button>
                )}
            </div>

            {loading ? (
                <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
                    <div className="loading-spinner" style={{ margin: '0 auto' }} />
                </div>
            ) : error ? (
                <div className="alert alert-danger">{error}</div>
            ) : (
                <div className="history-detail-grid">
                    <div className="card">
                        <div className="history-detail-head">
                            <span className={`badge ${isCheckIn ? 'badge-primary' : 'badge-warning'}`}>
                                {isCheckIn ? 'Masuk' : 'Pulang'}
                            </span>
                            <span className={`badge ${record.is_valid ? 'badge-success' : 'badge-warning'}`}>
                                {record.is_valid ? 'Valid' : 'Tidak valid'}
                            </span>
                        </div>
                        <h2 style={{ margin: '0.8rem 0 0.2rem' }}>{record.user_name}</h2>
                        <p style={{ margin: 0, color: 'var(--gray-600)' }}>
                            {[record.employee_id, record.position, record.department].filter(Boolean).join(' • ')}
                        </p>
                        <p style={{ marginTop: '0.8rem', fontWeight: 700 }}>{formatWhen(record.recorded_at)}</p>
                        <div className="history-detail-photo">
                            {photoUrl ? (
                                <img src={photoUrl} alt={isCheckIn ? 'Foto masuk' : 'Foto pulang'} />
                            ) : (
                                <div className="history-detail-empty">Tidak ada foto</div>
                            )}
                        </div>
                    </div>

                    <div className="card">
                        <h2 className="card-title"><Icon name="MapPin" size={16} inline /> Koordinat</h2>
                        <div className="history-detail-facts">
                            <div>
                                <span>Lokasi</span>
                                <strong>{record.location_name || 'Lokasi tidak diketahui'}</strong>
                            </div>
                            <div>
                                <span>Koordinat</span>
                                <strong>{hasCoords ? `${latitude.toFixed(6)}, ${longitude.toFixed(6)}` : '-'}</strong>
                            </div>
                            <div>
                                <span>Jarak</span>
                                <strong>{record.distance_meters != null ? `${Math.round(record.distance_meters)} m` : '-'}</strong>
                            </div>
                            {record.notes && (
                                <div>
                                    <span>Catatan</span>
                                    <strong>{record.notes}</strong>
                                </div>
                            )}
                        </div>
                        {hasCoords && (
                            <>
                                <a
                                    className="btn btn-outline"
                                    href={`https://www.google.com/maps?q=${latitude},${longitude}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    style={{ marginTop: '1rem' }}
                                >
                                    <Icon name="Map" size={16} inline /> Buka peta
                                </a>
                                <iframe
                                    title="Peta absensi"
                                    className="history-detail-map"
                                    src={`https://www.openstreetmap.org/export/embed.html?bbox=${longitude - 0.01}%2C${latitude - 0.01}%2C${longitude + 0.01}%2C${latitude + 0.01}&layer=mapnik&marker=${latitude}%2C${longitude}`}
                                />
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
