import { useState, useEffect } from 'react';
import { positionsAPI } from '../utils/api';
import Icon from '../components/Icon';

export default function AdminPositions() {
    const [positions, setPositions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showModal, setShowModal] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [search, setSearch] = useState('');
    
    const defaultFormData = {
        id: null,
        name: '',
        description: '',
        use_custom_late_deduction: false,
        late_deduction_enabled: true,
        late_deduction_mode: 'per_minute',
        late_deduction_rate_per_minute: 1000,
        late_deduction_rate_per_hour: 25000,
        late_deduction_hour_round: 'round_up',
        late_grace_period_minutes: 0,
        late_deduct_grace_period: false,
        late_fine_enabled: false,
        late_fine_amount: 0
    };

    const [formData, setFormData] = useState(defaultFormData);

    const [showImportModal, setShowImportModal] = useState(false);
    const [importFile, setImportFile] = useState(null);
    const [importing, setImporting] = useState(false);
    const [importResult, setImportResult] = useState(null);
    const [importError, setImportError] = useState('');
    const [downloadingTemplate, setDownloadingTemplate] = useState(false);

    useEffect(() => {
        fetchPositions();
    }, []);

    async function fetchPositions() {
        try {
            const data = await positionsAPI.getAll();
            setPositions(data);
        } catch (err) {
            console.error('Failed to fetch positions:', err);
            setError('Gagal memuat data jabatan');
        } finally {
            setLoading(false);
        }
    }

    function openModal(pos = null) {
        if (pos) {
            setFormData({
                id: pos.id,
                name: pos.name,
                description: pos.description || '',
                use_custom_late_deduction: pos.use_custom_late_deduction === true,
                late_deduction_enabled: pos.late_deduction_enabled !== false,
                late_deduction_mode: pos.late_deduction_mode || 'per_minute',
                late_deduction_rate_per_minute: parseFloat(pos.late_deduction_rate_per_minute) || 1000,
                late_deduction_rate_per_hour: parseFloat(pos.late_deduction_rate_per_hour) || 25000,
                late_deduction_hour_round: pos.late_deduction_hour_round || 'round_up',
                late_grace_period_minutes: parseInt(pos.late_grace_period_minutes, 10) || 0,
                late_deduct_grace_period: pos.late_deduct_grace_period === true,
                late_fine_enabled: pos.late_fine_enabled === true,
                late_fine_amount: parseFloat(pos.late_fine_amount) || 0
            });
        } else {
            setFormData({ ...defaultFormData });
        }
        setError('');
        setSuccess('');
        setShowModal(true);
    }

    async function handleSave(e) {
        e.preventDefault();
        if (!formData.name) {
            setError('Nama jabatan harus diisi');
            return;
        }

        setSaving(true);
        setError('');
        
        try {
            const payload = {
                name: formData.name,
                description: formData.description,
                use_custom_late_deduction: formData.use_custom_late_deduction === true,
                late_deduction_enabled: formData.late_deduction_enabled !== false,
                late_deduction_mode: formData.late_deduction_mode || 'per_minute',
                late_deduction_rate_per_minute: parseFloat(formData.late_deduction_rate_per_minute) || 0,
                late_deduction_rate_per_hour: parseFloat(formData.late_deduction_rate_per_hour) || 0,
                late_deduction_hour_round: formData.late_deduction_hour_round || 'round_up',
                late_grace_period_minutes: parseInt(formData.late_grace_period_minutes, 10) || 0,
                late_deduct_grace_period: formData.late_deduct_grace_period === true,
                late_fine_enabled: formData.late_fine_enabled === true,
                late_fine_amount: parseFloat(formData.late_fine_amount) || 0
            };

            if (formData.id) {
                await positionsAPI.update(formData.id, payload);
                setSuccess('Berhasil memperbarui jabatan');
            } else {
                await positionsAPI.create(payload);
                setSuccess('Berhasil menambahkan jabatan baru');
            }
            setShowModal(false);
            fetchPositions();
        } catch (err) {
            setError(err.message || 'Gagal menyimpan data');
        } finally {
            setSaving(false);
        }
    }

    function openImportModal() {
        setImportFile(null);
        setImportResult(null);
        setImportError('');
        setShowImportModal(true);
    }

    async function handleDownloadTemplate() {
        setDownloadingTemplate(true);
        try {
            await positionsAPI.downloadTemplate();
        } catch (err) {
            alert(err.message || 'Gagal mengunduh template');
        } finally {
            setDownloadingTemplate(false);
        }
    }

    async function handleImportPositions() {
        if (!importFile) {
            setImportError('Pilih file Excel terlebih dahulu');
            return;
        }

        setImporting(true);
        setImportError('');
        setImportResult(null);

        try {
            const formDataUpload = new FormData();
            formDataUpload.append('file', importFile);
            const result = await positionsAPI.import(formDataUpload);
            setImportResult(result);
            const saved = (result.imported || 0) + (result.updated || 0);
            if (saved > 0) {
                setSuccess(`${result.imported || 0} jabatan ditambahkan, ${result.updated || 0} jabatan diperbarui`);
                fetchPositions();
            }
        } catch (err) {
            setImportError(err.message || 'Gagal mengimpor jabatan');
        } finally {
            setImporting(false);
        }
    }

    async function handleDelete(id) {
        if (!window.confirm('Apakah Anda yakin ingin menghapus jabatan ini?')) return;
        
        try {
            await positionsAPI.delete(id);
            setSuccess('Jabatan berhasil dihapus');
            fetchPositions();
        } catch (err) {
            setError(err.message || 'Gagal menghapus jabatan');
        }
    }

    const filteredData = positions.filter(d => 
        d.name.toLowerCase().includes(search.toLowerCase())
    );

    return (
        <div>
            <div className="page-header">
                <h1 className="page-title"><Icon name="Award" size={16} inline /> Master Jabatan</h1>
                <p className="page-subtitle">Kelola daftar jabatan perusahaan</p>
            </div>

            {success && (
                <div className="alert alert-success mb-3">
                    <span className="alert-icon"><Icon name="Check" size={16} inline /></span> {success}
                </div>
            )}
            {error && !showModal && (
                <div className="alert alert-danger mb-3">
                    <span className="alert-icon"><Icon name="AlertTriangle" size={16} inline /></span> {error}
                </div>
            )}

            <div className="card">
                <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <h2 className="card-title" style={{ margin: 0 }}>Daftar Jabatan</h2>
                        <button
                            className="btn"
                            onClick={handleDownloadTemplate}
                            disabled={downloadingTemplate}
                            title="Unduh template Excel untuk import jabatan"
                            style={{
                                padding: '0.55rem 1rem', fontSize: '0.8rem', fontWeight: 600,
                                background: 'linear-gradient(135deg, #0ea5e9, #38bdf8)', color: '#fff',
                                border: 'none', borderRadius: 'var(--radius-md)',
                                display: 'flex', alignItems: 'center', gap: '0.4rem',
                                cursor: downloadingTemplate ? 'wait' : 'pointer',
                                opacity: downloadingTemplate ? 0.7 : 1
                            }}
                        >
                            {downloadingTemplate ? 'Mengunduh...' : 'Template'}
                        </button>
                        <button
                            className="btn"
                            onClick={openImportModal}
                            title="Upload jabatan dari Excel"
                            style={{
                                padding: '0.55rem 1rem', fontSize: '0.8rem', fontWeight: 600,
                                background: 'linear-gradient(135deg, #f59e0b, #fbbf24)', color: '#fff',
                                border: 'none', borderRadius: 'var(--radius-md)',
                                display: 'flex', alignItems: 'center', gap: '0.4rem',
                                cursor: 'pointer'
                            }}
                        >
                            <Icon name="Upload" size={16} inline /> Upload Excel
                        </button>
                        <button className="btn btn-primary" onClick={() => openModal()}>
                            <Icon name="Plus" size={16} inline /> Tambah Jabatan
                        </button>
                    </div>
                    <input
                        type="text"
                        className="form-input"
                        placeholder="Cari jabatan..."
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        style={{ maxWidth: 300, margin: 0 }}
                    />
                </div>

                {loading ? (
                    <div style={{ padding: '3rem', textAlign: 'center' }}>
                        <div className="loading-spinner" style={{ margin: '0 auto' }}></div>
                    </div>
                ) : filteredData.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-state-icon"><Icon name="Award" size={16} inline /></div>
                        <p className="empty-state-text">Belum ada data jabatan</p>
                        <button className="btn btn-outline" onClick={() => openModal()}>
                            Tambah Jabatan Sekarang
                        </button>
                    </div>
                ) : (
                    <div className="table-container">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th style={{ width: '70px' }}>ID</th>
                                    <th>Nama Jabatan</th>
                                    <th>Keterangan</th>
                                    <th>Aturan Pot. Telat</th>
                                    <th style={{ width: '150px', textAlign: 'center' }}>Aksi</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredData.map(pos => (
                                    <tr key={pos.id}>
                                        <td style={{ color: 'var(--gray-400)' }}>#{pos.id}</td>
                                        <td style={{ fontWeight: 500 }}>{pos.name}</td>
                                        <td style={{ color: 'var(--gray-300)' }}>{pos.description || '-'}</td>
                                        <td>
                                            {!pos.use_custom_late_deduction ? (
                                                <span style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '0.3rem',
                                                    padding: '0.2rem 0.55rem',
                                                    borderRadius: '9999px',
                                                    fontSize: '0.75rem',
                                                    fontWeight: 500,
                                                    background: 'rgba(100, 116, 139, 0.12)',
                                                    color: 'var(--gray-400, #94a3b8)',
                                                    border: '1px solid rgba(100, 116, 139, 0.25)'
                                                }}>
                                                    🌐 Ikut Global
                                                </span>
                                            ) : !pos.late_deduction_enabled ? (
                                                <span style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '0.3rem',
                                                    padding: '0.2rem 0.55rem',
                                                    borderRadius: '9999px',
                                                    fontSize: '0.75rem',
                                                    fontWeight: 600,
                                                    background: 'rgba(16, 185, 129, 0.15)',
                                                    color: '#10b981',
                                                    border: '1px solid rgba(16, 185, 129, 0.3)'
                                                }}>
                                                    🛡️ Bebas Potongan
                                                </span>
                                            ) : (
                                                <span style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '0.3rem',
                                                    padding: '0.2rem 0.55rem',
                                                    borderRadius: '9999px',
                                                    fontSize: '0.75rem',
                                                    fontWeight: 600,
                                                    background: 'rgba(59, 130, 246, 0.15)',
                                                    color: '#3b82f6',
                                                    border: '1px solid rgba(59, 130, 246, 0.3)'
                                                }}>
                                                    ⚡ Rp {Number(pos.late_deduction_mode === 'per_minute' ? (pos.late_deduction_rate_per_minute || 0) : (pos.late_deduction_rate_per_hour || 0)).toLocaleString('id-ID')} / {pos.late_deduction_mode === 'per_minute' ? 'menit' : 'jam'}
                                                </span>
                                            )}
                                        </td>
                                        <td style={{ textAlign: 'center' }}>
                                            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
                                                <button 
                                                    className="btn btn-outline" 
                                                    style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem' }}
                                                    onClick={() => openModal(pos)}
                                                >
                                                    <Icon name="Pencil" size={16} inline /> Edit
                                                </button>
                                                <button 
                                                    className="btn btn-outline" 
                                                    style={{ padding: '0.25rem 0.5rem', fontSize: '0.8rem', color: 'var(--danger-500)', borderColor: 'var(--danger-500)' }}
                                                    onClick={() => handleDelete(pos.id)}
                                                >
                                                    <Icon name="Trash2" size={16} inline /> Hapus
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {showImportModal && (
                <div className="modal-overlay">
                    <div className="modal-content" style={{ maxWidth: '680px' }}>
                        <div className="modal-header">
                            <h2 className="modal-title">Upload Jabatan dari Excel</h2>
                            <button className="modal-close" onClick={() => setShowImportModal(false)}>&times;</button>
                        </div>
                        <div style={{ padding: '1.5rem' }}>
                            {importError && (
                                <div className="alert alert-danger mb-3">
                                    <Icon name="AlertTriangle" size={16} inline /> {importError}
                                </div>
                            )}

                            <div className="alert alert-info mb-3">
                                <Icon name="Info" size={16} inline /> Unduh template resmi, isi <strong>Nama</strong> jabatan, lalu unggah file .xlsx.
                                Keterangan opsional. Nama yang sudah ada akan diperbarui.
                            </div>

                            <div className="form-group">
                                <label className="form-label">File Excel (.xlsx)</label>
                                <input
                                    type="file"
                                    className="form-input"
                                    accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                                    onChange={(e) => {
                                        setImportFile(e.target.files?.[0] || null);
                                        setImportResult(null);
                                        setImportError('');
                                    }}
                                />
                                {importFile && (
                                    <p style={{ marginTop: '0.5rem', fontSize: '0.85rem', color: 'var(--gray-500)' }}>
                                        File dipilih: {importFile.name}
                                    </p>
                                )}
                            </div>

                            {importResult && (
                                <div style={{ marginTop: '0.5rem' }}>
                                    <div className={`alert mb-3 ${(importResult.imported || 0) + (importResult.updated || 0) > 0 ? 'alert-success' : 'alert-warning'}`}>
                                        {(importResult.imported || 0) + (importResult.updated || 0) > 0 ? 'CheckCircle2' : 'AlertTriangle'}{' '}
                                        Ditambah: <strong>{importResult.imported || 0}</strong>
                                        {' · '}Diperbarui: <strong>{importResult.updated || 0}</strong>
                                        {' · '}Gagal: <strong>{importResult.failed || 0}</strong>
                                    </div>

                                    {importResult.results?.length > 0 && (
                                        <div className="table-container" style={{ maxHeight: 240, overflowY: 'auto' }}>
                                            <table className="table" style={{ fontSize: '0.8rem' }}>
                                                <thead>
                                                    <tr>
                                                        <th>Baris</th>
                                                        <th>Nama</th>
                                                        <th>Status</th>
                                                        <th>Keterangan</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {importResult.results.map((item) => (
                                                        <tr key={`${item.row}-${item.name}`}>
                                                            <td>{item.row}</td>
                                                            <td>{item.name}</td>
                                                            <td>
                                                                <span style={{
                                                                    fontWeight: 600,
                                                                    color: item.status === 'success'
                                                                        ? 'var(--success-500, #10b981)'
                                                                        : 'var(--danger-500)'
                                                                }}>
                                                                    {item.status === 'success' ? 'Berhasil' : 'Gagal'}
                                                                </span>
                                                            </td>
                                                            <td>{item.message}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginTop: '1rem' }}>
                                <button
                                    type="button"
                                    className="btn btn-outline"
                                    onClick={handleDownloadTemplate}
                                    disabled={downloadingTemplate}
                                >
                                    {downloadingTemplate ? 'Mengunduh...' : 'Unduh Template'}
                                </button>
                                <div style={{ display: 'flex', gap: '0.75rem' }}>
                                    <button type="button" className="btn btn-outline" onClick={() => setShowImportModal(false)}>
                                        Tutup
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-primary"
                                        onClick={handleImportPositions}
                                        disabled={importing || !importFile}
                                    >
                                        {importing ? 'Mengimpor...' : 'Unggah & Import'}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal */}
            {showModal && (
                <div className="modal-overlay">
                    <div className="modal" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">{formData.id ? 'Edit Jabatan' : 'Tambah Jabatan'}</h3>
                            <button className="modal-close" onClick={() => setShowModal(false)}><Icon name="X" size={16} /></button>
                        </div>
                        <form onSubmit={handleSave}>
                            <div className="modal-body">
                                {error && (
                                    <div className="alert alert-danger mb-3">
                                        <span className="alert-icon"><Icon name="AlertTriangle" size={16} inline /></span> {error}
                                    </div>
                                )}
                                <div className="form-group">
                                    <label className="form-label">Nama Jabatan</label>
                                    <input 
                                        type="text" 
                                        className="form-input" 
                                        value={formData.name} 
                                        onChange={e => setFormData({...formData, name: e.target.value})} 
                                        placeholder="Contoh: Manager, Supervisor, Staff"
                                        required 
                                        autoFocus
                                    />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Keterangan (Opsional)</label>
                                    <textarea 
                                        className="form-input" 
                                        value={formData.description} 
                                        onChange={e => setFormData({...formData, description: e.target.value})} 
                                        rows="2"
                                        placeholder="Penjelasan singkat mengenai jabatan..."
                                    ></textarea>
                                </div>

                                {/* Custom Late Deduction Section */}
                                <div style={{
                                    marginTop: '1rem',
                                    padding: '0.9rem',
                                    borderRadius: 'var(--radius-md, 8px)',
                                    border: '1px solid var(--border-color, #334155)',
                                    background: 'var(--bg-card, rgba(30, 41, 59, 0.5))'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <div>
                                            <div style={{ fontWeight: 600, fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                                <Icon name="Calculator" size={15} inline /> Aturan Potongan Keterlambatan
                                            </div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--gray-400, #94a3b8)', marginTop: '0.15rem' }}>
                                                {formData.use_custom_late_deduction 
                                                    ? 'Jabatan ini memakai aturan keterlambatan khusus' 
                                                    : 'Mengikuti aturan global di menu Pengaturan'}
                                            </div>
                                        </div>
                                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}>
                                            <input
                                                type="checkbox"
                                                checked={formData.use_custom_late_deduction}
                                                onChange={e => setFormData({ ...formData, use_custom_late_deduction: e.target.checked })}
                                                style={{ width: 16, height: 16, cursor: 'pointer' }}
                                            />
                                            Aturan Khusus
                                        </label>
                                    </div>

                                    {formData.use_custom_late_deduction && (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.85rem', paddingTop: '0.85rem', borderTop: '1px solid var(--border-color, rgba(148, 163, 184, 0.2))' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.55rem 0.75rem', background: 'rgba(15, 23, 42, 0.4)', borderRadius: '6px', border: '1px solid var(--border-color, #334155)' }}>
                                                <div>
                                                    <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>Status Pemotongan</div>
                                                    <div style={{ fontSize: '0.72rem', color: 'var(--gray-400, #94a3b8)' }}>
                                                        {formData.late_deduction_enabled 
                                                            ? 'Karyawan jabatan ini akan dipotong gajinya jika telat' 
                                                            : 'Bebaskan jabatan ini dari potongan keterlambatan (Exempt)'}
                                                    </div>
                                                </div>
                                                <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600, color: formData.late_deduction_enabled ? '#3b82f6' : '#10b981' }}>
                                                    <input
                                                        type="checkbox"
                                                        checked={formData.late_deduction_enabled}
                                                        onChange={e => setFormData({ ...formData, late_deduction_enabled: e.target.checked })}
                                                        style={{ width: 15, height: 15, cursor: 'pointer' }}
                                                    />
                                                    {formData.late_deduction_enabled ? 'Dipicu Potongan' : 'Bebas Potongan'}
                                                </label>
                                            </div>

                                            {formData.late_deduction_enabled && (
                                                <>
                                                    <div>
                                                        <label className="form-label" style={{ fontSize: '0.78rem', marginBottom: '0.3rem' }}>Mode Perhitungan</label>
                                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem' }}>
                                                            <button
                                                                type="button"
                                                                className={`btn ${formData.late_deduction_mode === 'per_minute' ? 'btn-primary' : 'btn-outline'}`}
                                                                style={{ padding: '0.4rem', fontSize: '0.78rem', justifyContent: 'center' }}
                                                                onClick={() => setFormData({ ...formData, late_deduction_mode: 'per_minute' })}
                                                            >
                                                                Per Menit
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className={`btn ${formData.late_deduction_mode === 'per_hour' ? 'btn-primary' : 'btn-outline'}`}
                                                                style={{ padding: '0.4rem', fontSize: '0.78rem', justifyContent: 'center' }}
                                                                onClick={() => setFormData({ ...formData, late_deduction_mode: 'per_hour' })}
                                                            >
                                                                Per Jam
                                                            </button>
                                                        </div>
                                                    </div>

                                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                                            <label className="form-label" style={{ fontSize: '0.78rem' }}>
                                                                Tarif {formData.late_deduction_mode === 'per_minute' ? 'per Menit (Rp)' : 'per Jam (Rp)'}
                                                            </label>
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                step="100"
                                                                className="form-input"
                                                                style={{ padding: '0.4rem 0.6rem', fontSize: '0.85rem' }}
                                                                value={formData.late_deduction_mode === 'per_minute' ? formData.late_deduction_rate_per_minute : formData.late_deduction_rate_per_hour}
                                                                onChange={e => {
                                                                    const val = Math.max(0, parseFloat(e.target.value) || 0);
                                                                    if (formData.late_deduction_mode === 'per_minute') {
                                                                        setFormData({ ...formData, late_deduction_rate_per_minute: val });
                                                                    } else {
                                                                        setFormData({ ...formData, late_deduction_rate_per_hour: val });
                                                                    }
                                                                }}
                                                            />
                                                        </div>
                                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                                            <label className="form-label" style={{ fontSize: '0.78rem' }}>Toleransi (Menit)</label>
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                step="1"
                                                                className="form-input"
                                                                style={{ padding: '0.4rem 0.6rem', fontSize: '0.85rem' }}
                                                                value={formData.late_grace_period_minutes}
                                                                onChange={e => setFormData({ ...formData, late_grace_period_minutes: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                                                            />
                                                        </div>
                                                    </div>

                                                    {formData.late_deduction_mode === 'per_hour' && (
                                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                                            <label className="form-label" style={{ fontSize: '0.78rem' }}>Pembulatan Jam</label>
                                                            <select
                                                                className="form-input"
                                                                style={{ padding: '0.4rem 0.6rem', fontSize: '0.82rem' }}
                                                                value={formData.late_deduction_hour_round}
                                                                onChange={e => setFormData({ ...formData, late_deduction_hour_round: e.target.value })}
                                                            >
                                                                <option value="round_up">Bulat Ke Atas per Periode (15 mnt = 1 jam)</option>
                                                                <option value="round_up_daily">Bulat Ke Atas per Hari (Harian dibulatkan ke atas)</option>
                                                                <option value="prorated">Prorata Menit (menit / 60 * tarif)</option>
                                                                <option value="exact_hour">Jam Penuh Saja (hanya kelipatan 60 menit)</option>
                                                            </select>
                                                        </div>
                                                    )}

                                                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', fontSize: '0.78rem', color: 'var(--gray-300, #cbd5e1)' }}>
                                                        <input
                                                            type="checkbox"
                                                            checked={formData.late_deduct_grace_period}
                                                            onChange={e => setFormData({ ...formData, late_deduct_grace_period: e.target.checked })}
                                                            style={{ width: 14, height: 14, cursor: 'pointer' }}
                                                        />
                                                        Potong seluruh menit jika lewat toleransi
                                                    </label>

                                                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', fontSize: '0.78rem', color: 'var(--gray-300, #cbd5e1)' }}>
                                                        <input
                                                            type="checkbox"
                                                            checked={formData.late_fine_enabled}
                                                            onChange={e => setFormData({ ...formData, late_fine_enabled: e.target.checked })}
                                                            style={{ width: 14, height: 14, cursor: 'pointer' }}
                                                        />
                                                        Tambah denda tetap per 1 kali terlambat
                                                    </label>
                                                    {formData.late_fine_enabled && (
                                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                                            <label className="form-label" style={{ fontSize: '0.78rem' }}>Nominal Denda per 1 Kali Terlambat (Rp)</label>
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                step="1000"
                                                                className="form-input"
                                                                style={{ padding: '0.4rem 0.6rem', fontSize: '0.85rem' }}
                                                                value={formData.late_fine_amount}
                                                                onChange={e => setFormData({ ...formData, late_fine_amount: Math.max(0, parseFloat(e.target.value) || 0) })}
                                                            />
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="modal-footer">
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
