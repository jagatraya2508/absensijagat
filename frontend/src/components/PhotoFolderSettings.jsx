import { useEffect, useState } from 'react';
import { settingsAPI } from '../utils/api';
import Icon from './Icon';

function formatSize(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export default function PhotoFolderSettings() {
    const [info, setInfo] = useState(null);
    const [loading, setLoading] = useState(true);
    const [opening, setOpening] = useState('');
    const [deleting, setDeleting] = useState('');
    const [message, setMessage] = useState({ type: '', text: '' });
    const [browser, setBrowser] = useState(null);
    const [preview, setPreview] = useState(null);

    useEffect(() => {
        loadFolders();
    }, []);

    async function loadFolders() {
        setLoading(true);
        try {
            const data = await settingsAPI.getPhotoFolders();
            setInfo(data);
        } catch (error) {
            setMessage({ type: 'danger', text: error.message || 'Gagal memuat folder foto' });
        } finally {
            setLoading(false);
        }
    }

    async function handleOpen(folder) {
        setOpening(folder);
        setMessage({ type: '', text: '' });
        try {
            const data = await settingsAPI.openPhotoFolder(folder);
            setMessage({ type: 'success', text: data.message || 'Folder dibuka' });
        } catch (error) {
            setMessage({ type: 'danger', text: error.message || 'Gagal membuka folder' });
        } finally {
            setOpening('');
        }
    }

    async function handleBrowse(folder, page = 1) {
        setMessage({ type: '', text: '' });
        try {
            const data = await settingsAPI.getPhotoFolderFiles(folder, { page, page_size: 40 });
            setBrowser(data);
        } catch (error) {
            setMessage({ type: 'danger', text: error.message || 'Gagal membuka isi folder' });
        }
    }

    async function copyPath(value) {
        try {
            await navigator.clipboard.writeText(value);
            setMessage({ type: 'success', text: 'Lokasi folder disalin' });
        } catch (_) {
            setMessage({ type: 'danger', text: 'Gagal menyalin lokasi folder' });
        }
    }

    async function refreshAfterDelete(folderKey) {
        await loadFolders();
        if (folderKey && folderKey !== 'all' && browser?.key === folderKey) {
            const nextPage = browser.page || 1;
            try {
                const data = await settingsAPI.getPhotoFolderFiles(folderKey, { page: nextPage, page_size: 40 });
                if (data.files.length === 0 && nextPage > 1) {
                    await handleBrowse(folderKey, nextPage - 1);
                } else if (data.total === 0) {
                    setBrowser(null);
                } else {
                    setBrowser(data);
                }
            } catch (_) {
                setBrowser(null);
            }
        } else if (folderKey === 'all') {
            setBrowser(null);
        }
        setPreview(null);
    }

    async function handleDeleteFile(folder, filename) {
        if (!window.confirm(`Hapus file foto ${filename}?`)) return;
        setDeleting(filename);
        setMessage({ type: '', text: '' });
        try {
            const data = await settingsAPI.deletePhotoFile(folder, filename);
            setMessage({ type: 'success', text: data.message || 'Foto berhasil dihapus' });
            await refreshAfterDelete(folder);
        } catch (error) {
            setMessage({ type: 'danger', text: error.message || 'Gagal menghapus foto' });
        } finally {
            setDeleting('');
        }
    }

    async function handleDeleteFolder(folder) {
        if (!folder || folder.file_count === 0) return;
        if (!window.confirm(`Hapus semua ${folder.file_count} foto di folder ${folder.label}? Tindakan ini tidak bisa dibatalkan.`)) return;
        setDeleting(folder.key);
        setMessage({ type: '', text: '' });
        try {
            const data = await settingsAPI.deletePhotoFolder(folder.key);
            setMessage({ type: 'success', text: data.message || 'Foto folder berhasil dihapus' });
            await refreshAfterDelete(folder.key);
            if (folder.key === 'logo') window.location.reload();
        } catch (error) {
            setMessage({ type: 'danger', text: error.message || 'Gagal menghapus foto folder' });
        } finally {
            setDeleting('');
        }
    }

    async function handleDeleteAll() {
        if (!info || info.total_files === 0) return;
        if (!window.confirm(`Hapus SEMUA ${info.total_files} foto aplikasi? Tindakan ini tidak bisa dibatalkan.`)) return;
        const typed = window.prompt('Ketik HAPUS untuk mengonfirmasi penghapusan semua foto.');
        if (typed !== 'HAPUS') {
            setMessage({ type: 'danger', text: 'Penghapusan semua foto dibatalkan' });
            return;
        }
        setDeleting('all');
        setMessage({ type: '', text: '' });
        try {
            const data = await settingsAPI.deleteAllPhotos();
            setMessage({ type: 'success', text: data.message || 'Semua foto berhasil dihapus' });
            await refreshAfterDelete('all');
            window.location.reload();
        } catch (error) {
            setMessage({ type: 'danger', text: error.message || 'Gagal menghapus semua foto' });
        } finally {
            setDeleting('');
        }
    }

    return (
        <div className="card" style={{ overflow: 'visible' }}>
            <div className="card-header">
                <h2 className="card-title"><Icon name="FolderOpen" size={16} inline /> Folder Foto Aplikasi</h2>
            </div>

            <div style={{ padding: '0.5rem 0' }}>
                <p style={{ fontSize: '0.85rem', color: 'var(--gray-600)', marginBottom: '0.75rem' }}>
                    Semua foto aplikasi disimpan di folder upload server. Admin bisa membuka folder, melihat isinya, atau menghapus foto per file, per folder, maupun semua foto sekaligus.
                </p>

                {message.text && (
                    <div className={`alert alert-${message.type}`} style={{ marginBottom: '1rem' }}>
                        {message.text}
                    </div>
                )}

                {loading ? (
                    <div style={{ textAlign: 'center', padding: '1.5rem' }}>
                        <div className="loading-spinner" style={{ margin: '0 auto' }} />
                    </div>
                ) : info && (
                    <>
                        <div style={{
                            padding: '1rem',
                            border: '1px solid var(--gray-200)',
                            borderRadius: 'var(--radius-md)',
                            background: 'var(--gray-50)',
                            marginBottom: '1rem'
                        }}>
                            <div style={{ fontSize: '0.78rem', color: 'var(--gray-500)', marginBottom: '0.35rem' }}>Lokasi utama</div>
                            <div style={{ fontWeight: 600, wordBreak: 'break-all', marginBottom: '0.75rem' }}>{info.root_path}</div>
                            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                <button className="btn btn-primary" onClick={() => handleOpen('all')} disabled={!!opening || !!deleting}>
                                    <Icon name="FolderOpen" size={16} inline /> {opening === 'all' ? 'Membuka...' : 'Buka Folder Foto'}
                                </button>
                                <button className="btn btn-outline" onClick={() => copyPath(info.root_path)}>
                                    Salin Lokasi
                                </button>
                                <button className="btn btn-danger" onClick={handleDeleteAll} disabled={!!deleting || info.total_files === 0}>
                                    <Icon name="Trash2" size={16} inline /> {deleting === 'all' ? 'Menghapus...' : 'Hapus Semua Foto'}
                                </button>
                            </div>
                            {!info.can_open_folder && (
                                <p style={{ fontSize: '0.8rem', color: 'var(--gray-500)', margin: '0.75rem 0 0' }}>
                                    Server ini tidak bisa membuka folder otomatis. Salin lokasi di atas, lalu buka folder itu di komputer server.
                                </p>
                            )}
                        </div>

                        <div style={{ display: 'grid', gap: '0.75rem' }}>
                            {info.folders.map((folder) => (
                                <div key={folder.key} style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    gap: '0.75rem',
                                    flexWrap: 'wrap',
                                    alignItems: 'center',
                                    padding: '0.85rem 1rem',
                                    border: '1px solid var(--gray-200)',
                                    borderRadius: 'var(--radius-md)'
                                }}>
                                    <div>
                                        <div style={{ fontWeight: 600 }}>{folder.label}</div>
                                        <div style={{ fontSize: '0.78rem', color: 'var(--gray-500)' }}>{folder.description} · {folder.file_count} file</div>
                                        <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)', wordBreak: 'break-all' }}>{folder.path}</div>
                                    </div>
                                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                                        <button className="btn btn-outline" onClick={() => handleBrowse(folder.key)} disabled={folder.file_count === 0}>
                                            Lihat Foto
                                        </button>
                                        <button className="btn btn-outline" onClick={() => handleOpen(folder.key)} disabled={!!opening || !!deleting}>
                                            {opening === folder.key ? 'Membuka...' : 'Buka Folder'}
                                        </button>
                                        <button className="btn btn-danger" onClick={() => handleDeleteFolder(folder)} disabled={!!deleting || folder.file_count === 0}>
                                            {deleting === folder.key ? 'Menghapus...' : 'Hapus Folder'}
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </>
                )}
            </div>

            {browser && (
                <div style={{
                    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 9998,
                    display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '1rem'
                }} onClick={() => setBrowser(null)}>
                    <div className="card" style={{ width: 'min(920px, 100%)', maxHeight: '88vh', overflow: 'auto' }} onClick={(e) => e.stopPropagation()}>
                        <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                            <div>
                                <h2 className="card-title">{browser.label}</h2>
                                <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: 'var(--gray-500)' }}>{browser.total} file</p>
                            </div>
                            <div style={{ display: 'flex', gap: '0.4rem' }}>
                                <button
                                    className="btn btn-danger"
                                    disabled={!!deleting || browser.total === 0}
                                    onClick={() => handleDeleteFolder({ key: browser.key, label: browser.label, file_count: browser.total })}
                                >
                                    Hapus Folder
                                </button>
                                <button className="btn btn-outline" onClick={() => setBrowser(null)}>Tutup</button>
                            </div>
                        </div>
                        {browser.files.length === 0 ? (
                            <div className="empty-state"><p className="empty-state-text">Folder ini masih kosong</p></div>
                        ) : (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: '0.75rem', padding: '0.5rem 0 1rem' }}>
                                {browser.files.map((file) => (
                                    <div
                                        key={file.name}
                                        style={{ border: '1px solid var(--gray-200)', borderRadius: '10px', padding: '0.4rem', background: '#fff' }}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => setPreview(file)}
                                            style={{ border: 0, padding: 0, background: 'transparent', cursor: 'pointer', width: '100%', textAlign: 'left' }}
                                        >
                                            <img src={file.url} alt={file.name} style={{ width: '100%', height: 90, objectFit: 'cover', borderRadius: 8 }} />
                                            <div style={{ fontSize: '0.7rem', marginTop: '0.35rem', wordBreak: 'break-all' }}>{file.name}</div>
                                            <div style={{ fontSize: '0.68rem', color: 'var(--gray-500)' }}>{formatSize(file.size)}</div>
                                        </button>
                                        <button
                                            className="btn btn-danger"
                                            style={{ width: '100%', marginTop: '0.4rem', padding: '0.3rem 0.4rem', fontSize: '0.75rem' }}
                                            disabled={!!deleting}
                                            onClick={() => handleDeleteFile(browser.key, file.name)}
                                        >
                                            {deleting === file.name ? 'Menghapus...' : 'Hapus'}
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                        {browser.total_pages > 1 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                                <button className="btn btn-outline" disabled={browser.page <= 1} onClick={() => handleBrowse(browser.key, browser.page - 1)}>Sebelumnya</button>
                                <span style={{ fontSize: '0.8rem' }}>Halaman {browser.page} / {browser.total_pages}</span>
                                <button className="btn btn-outline" disabled={browser.page >= browser.total_pages} onClick={() => handleBrowse(browser.key, browser.page + 1)}>Berikutnya</button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {preview && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 9999, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '1rem' }}
                    onClick={() => setPreview(null)}>
                    <div style={{ textAlign: 'center', maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
                        <img src={preview.url} alt={preview.name} style={{ maxWidth: '100%', maxHeight: '75vh', borderRadius: 12 }} />
                        <p style={{ marginTop: '0.75rem', color: '#fff' }}>{preview.name}</p>
                        <button
                            className="btn btn-danger"
                            disabled={!!deleting}
                            onClick={() => handleDeleteFile(browser?.key, preview.name)}
                        >
                            Hapus Foto Ini
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
