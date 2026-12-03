import { useEffect, useMemo, useState } from 'react';
import { organizationAPI } from '../utils/api';
import Icon from '../components/Icon';

function resolveMediaUrl(path) {
    if (!path || path === 'manual') return '';
    const value = String(path).trim();
    if (!value) return '';
    if (/^(https?:|blob:|data:)/i.test(value)) return value;
    const normalized = value.startsWith('/') ? value : `/${value}`;
    const api = import.meta.env.VITE_API_URL;
    if (api && /^https?:/i.test(api)) {
        return `${api.replace(/\/api\/?$/, '')}${normalized}`;
    }
    return normalized;
}

function ProfileAvatar({ photo, fallbackPhoto, name, size = 32 }) {
    const sources = [resolveMediaUrl(photo), resolveMediaUrl(fallbackPhoto)].filter(Boolean);
    const [index, setIndex] = useState(0);
    const src = sources[index];

    return (
        <div style={{
            width: size,
            height: size,
            borderRadius: '50%',
            overflow: 'hidden',
            flexShrink: 0,
            background: 'var(--gray-200)',
            color: '#111',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 700,
            fontSize: size * 0.4,
            border: '1px solid var(--gray-300)'
        }}>
            {src ? (
                <img
                    src={src}
                    alt={name || ''}
                    onError={() => setIndex((i) => i + 1)}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
            ) : (name || '?').charAt(0)}
        </div>
    );
}

function countDescendants(node) {
    return (node.children || []).reduce((sum, child) => sum + 1 + countDescendants(child), 0);
}

function arrangeCone(nodes) {
    const next = (nodes || []).map((node) => ({
        ...node,
        children: arrangeCone(node.children || [])
    }));
    const leads = next.filter((node) => node.children.length > 0);
    const staff = next.filter((node) => node.children.length === 0);
    const mid = Math.ceil(staff.length / 2);
    return [...staff.slice(0, mid), ...leads, ...staff.slice(mid)];
}

function OrgCard({ node, isApex }) {
    const [open, setOpen] = useState(true);
    const hasChildren = node.children && node.children.length > 0;

    return (
        <li>
            <div className={`org-card${isApex ? ' org-card-apex' : ''}`}>
                <ProfileAvatar photo={node.photo} fallbackPhoto={node.attendance_photo} name={node.name} size={40} />
                <div className="org-card-body">
                    <div className="org-card-name">{node.name}</div>
                    <div className="org-card-meta">
                        {node.position || node.role}
                        {node.department ? ` • ${node.department}` : ''}
                    </div>
                </div>
                {hasChildren && (
                    <button
                        type="button"
                        className="org-card-toggle"
                        onClick={() => setOpen((value) => !value)}
                        aria-expanded={open}
                        title={open ? 'Tutup bawahan' : 'Buka bawahan'}
                    >
                        <Icon name={open ? 'ChevronUp' : 'ChevronDown'} size={14} />
                        <span>{node.children.length}</span>
                    </button>
                )}
            </div>
            {hasChildren && open && (
                <ul>
                    {node.children.map((child) => (
                        <OrgCard key={child.id} node={child} />
                    ))}
                </ul>
            )}
        </li>
    );
}

function OrgPyramid({ root }) {
    return (
        <div className="org-pyramid">
            <ul className="org-tree">
                <OrgCard node={root} isApex />
            </ul>
        </div>
    );
}

export default function AdminOrganization() {
    const [data, setData] = useState({ members: [], tree: [], unassigned: [], stats: {} });
    const [loading, setLoading] = useState(true);
    const [savingId, setSavingId] = useState(null);
    const [search, setSearch] = useState('');
    const [placement, setPlacement] = useState('all');
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    useEffect(() => {
        fetchOrg();
    }, []);

    async function fetchOrg() {
        setLoading(true);
        try {
            const result = await organizationAPI.getTree();
            setData(result);
            setError('');
        } catch (err) {
            setError(err.message || 'Gagal memuat struktur organisasi');
        } finally {
            setLoading(false);
        }
    }

    async function setExcluded(userId, excluded) {
        setSavingId(userId);
        setError('');
        setSuccess('');
        try {
            await organizationAPI.setExcluded(userId, excluded);
            setSuccess(excluded
                ? 'User dikeluarkan dari bagan organisasi'
                : 'User dimasukkan kembali ke bagan organisasi');
            await fetchOrg();
        } catch (err) {
            setError(err.message || 'Gagal mengubah status struktur');
        } finally {
            setSavingId(null);
        }
    }

    async function assignSupervisor(userId, supervisorId) {
        setSavingId(userId);
        setError('');
        setSuccess('');
        try {
            await organizationAPI.setSupervisor(userId, supervisorId || null);
            setSuccess('Atasan berhasil diperbarui');
            await fetchOrg();
        } catch (err) {
            setError(err.message || 'Gagal menetapkan atasan');
        } finally {
            setSavingId(null);
        }
    }

    const chart = useMemo(() => {
        const roots = arrangeCone(data.tree || []);
        const pyramids = roots
            .filter((node) => (node.children || []).length > 0)
            .sort((a, b) => countDescendants(b) - countDescendants(a) || (a.name || '').localeCompare(b.name || '', 'id'));
        const pool = roots.filter((node) => (node.children || []).length === 0);
        return { pyramids, pool };
    }, [data.tree]);

    const filteredMembers = useMemo(() => {
        const q = search.trim().toLowerCase();
        return (data.members || []).filter((m) => {
            if (placement === 'in' && m.org_excluded) return false;
            if (placement === 'out' && !m.org_excluded) return false;
            if (!q) return true;
            return (m.name || '').toLowerCase().includes(q) ||
                (m.employee_id || '').toLowerCase().includes(q) ||
                (m.department || '').toLowerCase().includes(q) ||
                (m.position || '').toLowerCase().includes(q) ||
                (m.role || '').toLowerCase().includes(q) ||
                (m.supervisor_name || '').toLowerCase().includes(q);
        });
    }, [data.members, search, placement]);

    function supervisorChoices(member) {
        return (data.members || []).filter((candidate) => {
            if (candidate.id === member.id) return false;
            if (!candidate.org_excluded) return true;
            return Number(candidate.id) === Number(member.supervisor_id);
        });
    }

    return (
        <div>
            <div className="page-header">
                <h1 className="page-title"><Icon name="Building2" size={16} inline /> Struktur Organisasi</h1>
                <p className="page-subtitle" style={{ color: '#111' }}>Tentukan atasan tiap karyawan. Rantai ini dipakai untuk approval izin & cuti bertingkat.</p>
            </div>

            {error && <div className="alert alert-danger mb-4"><Icon name="AlertTriangle" size={16} inline /> {error}</div>}
            {success && <div className="alert alert-success mb-4"><Icon name="CheckCircle2" size={16} inline /> {success}</div>}

            <div className="grid grid-4 mb-4">
                <div className="card status-card">
                    <div className="status-card-icon primary"><Icon name="Users" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>{data.stats?.total || 0}</h3>
                        <p>Total orang</p>
                    </div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon warning"><Icon name="Link" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>{data.stats?.with_supervisor || 0}</h3>
                        <p>Sudah punya atasan</p>
                    </div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon danger"><Icon name="AlertTriangle" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>{data.stats?.unassigned || 0}</h3>
                        <p>Belum punya atasan</p>
                    </div>
                </div>
                <div className="card status-card">
                    <div className="status-card-icon secondary"><Icon name="EyeOff" size={16} inline /></div>
                    <div className="status-card-content">
                        <h3>{data.stats?.excluded || 0}</h3>
                        <p>Tidak masuk struktur</p>
                    </div>
                </div>
            </div>

            <div className="card mb-4">
                <div className="card-header">
                    <h2 className="card-title"><Icon name="TreePine" size={16} inline /> Bagan Organisasi</h2>
                    <button className="btn btn-outline" onClick={fetchOrg} disabled={loading}><Icon name="RefreshCw" size={16} inline /> Refresh</button>
                </div>
                {loading ? (
                    <div style={{ textAlign: 'center', padding: '2rem' }}>
                        <div className="loading-spinner" style={{ margin: '0 auto' }} />
                    </div>
                ) : (data.tree || []).length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-state-icon"><Icon name="Building2" size={16} inline /></div>
                        <p className="empty-state-text">
                            {(data.members || []).length
                                ? 'Semua user dikecualikan dari bagan. Hilangkan centang Kecualikan di tabel bawah agar mereka muncul lagi.'
                                : 'Belum ada data karyawan'}
                        </p>
                    </div>
                ) : (
                    <div>
                        <p style={{ fontSize: '0.85rem', color: '#111', marginBottom: '1rem' }}>
                            Pimpinan tertinggi di puncak, bawahan melebar ke bawah. Orang yang belum punya atasan dan belum membawahi siapa pun tampil terpisah di bawah bagan.
                        </p>
                        {chart.pyramids.length === 0 ? (
                            <div className="empty-state" style={{ padding: '1.25rem 0 0.5rem' }}>
                                <div className="empty-state-icon"><Icon name="TreePine" size={16} inline /></div>
                                <p className="empty-state-text">
                                    Belum ada rantai atasan, jadi bagan belum bisa mengerucut. Tetapkan atasan di tabel bawah — orang paling atas adalah yang tidak punya atasan tetapi membawahi orang lain.
                                </p>
                            </div>
                        ) : (
                            <div className="org-chart-scroll">
                                {chart.pyramids.map((node) => (
                                    <OrgPyramid key={node.id} root={node} />
                                ))}
                            </div>
                        )}
                        {chart.pool.length > 0 && (
                            <div className="org-pool">
                                <div className="org-pool-title">
                                    Belum masuk rantai ({chart.pool.length})
                                </div>
                                <div className="org-pool-grid">
                                    {chart.pool.map((node) => (
                                        <div key={node.id} className="org-card org-card-pool">
                                            <ProfileAvatar photo={node.photo} fallbackPhoto={node.attendance_photo} name={node.name} size={32} />
                                            <div className="org-card-body">
                                                <div className="org-card-name">{node.name}</div>
                                                <div className="org-card-meta">
                                                    {node.position || node.role}
                                                    {node.department ? ` • ${node.department}` : ''}
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <div className="card">
                <div className="card-header">
                    <h2 className="card-title"><Icon name="User" size={16} inline /> Tetapkan Atasan</h2>
                    <input
                        className="form-input"
                        placeholder="Cari nama / NIK / departemen..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        style={{ width: 260 }}
                    />
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', marginBottom: '0.85rem' }}>
                    {[
                        ['all', 'Semua'],
                        ['in', 'Masuk struktur'],
                        ['out', 'Dikecualikan']
                    ].map(([key, label]) => (
                        <button
                            key={key}
                            type="button"
                            className={`btn ${placement === key ? 'btn-primary' : 'btn-outline'}`}
                            onClick={() => setPlacement(key)}
                            style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
                        >
                            {label}
                        </button>
                    ))}
                    <span style={{ fontSize: '0.8rem', color: 'var(--gray-600)' }}>
                        Centang user yang tidak boleh tampil di bagan, misalnya Administrator.
                    </span>
                </div>
                <div style={{ overflowX: 'auto' }}>
                    <table className="table" style={{ width: '100%' }}>
                        <thead>
                            <tr>
                                <th>Karyawan</th>
                                <th>Departemen / Jabatan</th>
                                <th>Atasan langsung</th>
                                <th>Kecualikan</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredMembers.map((member) => (
                                <tr key={member.id} style={member.org_excluded ? { opacity: 0.72 } : undefined}>
                                    <td>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                                            <ProfileAvatar photo={member.photo} fallbackPhoto={member.attendance_photo} name={member.name} />
                                            <div>
                                                <div style={{ fontWeight: 600 }}>{member.name}</div>
                                                <div style={{ fontSize: '0.75rem', color: '#111' }}>{member.employee_id} • {member.role}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td>
                                        <div>{member.department || '-'}</div>
                                        <div style={{ fontSize: '0.75rem', color: '#111' }}>{member.position || '-'}</div>
                                    </td>
                                    <td>
                                        <select
                                            className="form-input form-select"
                                            value={member.supervisor_id || ''}
                                            disabled={savingId === member.id || member.org_excluded}
                                            onChange={(e) => assignSupervisor(member.id, e.target.value)}
                                        >
                                            <option value="">— Tidak ada atasan —</option>
                                            {supervisorChoices(member).map((m) => (
                                                <option key={m.id} value={m.id}>
                                                    {m.name} {m.position ? `(${m.position})` : ''}{m.org_excluded ? ' — tidak di bagan' : ''}
                                                </option>
                                            ))}
                                        </select>
                                    </td>
                                    <td>
                                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}>
                                            <input
                                                type="checkbox"
                                                checked={!!member.org_excluded}
                                                disabled={savingId === member.id}
                                                onChange={(e) => setExcluded(member.id, e.target.checked)}
                                            />
                                            {member.org_excluded ? 'Tidak di bagan' : 'Di bagan'}
                                        </label>
                                    </td>
                                </tr>
                            ))}
                            {filteredMembers.length === 0 && (
                                <tr>
                                    <td colSpan={4} style={{ textAlign: 'center', color: '#111', padding: '1.5rem' }}>
                                        Tidak ada data
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
