import { useEffect, useMemo, useState } from 'react';
import { employeesAPI } from '../utils/api';
import Icon from './Icon';

const SERIES = ['#2563eb', '#f97316', '#7c3aed', '#b91c1c', '#0284c7', '#059669', '#d97706', '#db2777', '#4f46e5', '#0f766e'];

const TENURE_BUCKETS = [
    { key: 'lt1', label: '< 1 thn', test: (years) => years < 1 },
    { key: 'y1', label: '1–3 thn', test: (years) => years >= 1 && years < 3 },
    { key: 'y3', label: '3–5 thn', test: (years) => years >= 3 && years < 5 },
    { key: 'y5', label: '5–10 thn', test: (years) => years >= 5 && years < 10 },
    { key: 'y10', label: '> 10 thn', test: (years) => years >= 10 }
];

function useDesktop(minWidth = 1024) {
    const query = `(min-width: ${minWidth}px)`;
    const [matches, setMatches] = useState(() => window.matchMedia(query).matches);

    useEffect(() => {
        const media = window.matchMedia(query);
        const onChange = () => setMatches(media.matches);
        onChange();
        media.addEventListener('change', onChange);
        return () => media.removeEventListener('change', onChange);
    }, [query]);

    return matches;
}

function colorFor(label, index) {
    const key = String(label || '').toLowerCase();
    if (/permanen|permanent|tetap/.test(key)) return '#2563eb';
    if (/kontrak|contract/.test(key)) return '#f97316';
    if (/magang|intern|probation/.test(key)) return '#7c3aed';
    if (/owner|pemilik|direktur/.test(key)) return '#2563eb';
    if (/manager|manajer/.test(key)) return '#f97316';
    if (/staff|staf|karyawan/.test(key)) return '#7c3aed';
    if (/supervisor|spv/.test(key)) return '#b91c1c';
    if (key === 'perempuan') return '#38bdf8';
    if (key === 'laki-laki') return '#1d4ed8';
    if (/belum/.test(key)) return '#cbd5e1';
    return SERIES[index % SERIES.length];
}

function formatPct(count, total) {
    if (!total) return '0%';
    const value = (count / total) * 100;
    return `${value.toFixed(1).replace(/\.0$/, '')}%`;
}

function genderLabel(value) {
    const key = String(value || '').trim().toLowerCase();
    if (['laki-laki', 'laki laki', 'pria', 'male', 'l', 'm'].includes(key)) return 'Laki-laki';
    if (['perempuan', 'wanita', 'female', 'p', 'f'].includes(key)) return 'Perempuan';
    if (!key) return 'Belum diisi';
    return String(value).trim();
}

function serviceYears(joinDate) {
    if (!joinDate) return null;
    const start = new Date(joinDate);
    if (Number.isNaN(start.getTime())) return null;
    const elapsed = Date.now() - start.getTime();
    if (elapsed < 0) return 0;
    return elapsed / (365.25 * 24 * 60 * 60 * 1000);
}

function countBy(rows, pick) {
    const map = new Map();
    for (const row of rows) {
        const label = pick(row) || 'Belum diisi';
        map.set(label, (map.get(label) || 0) + 1);
    }
    return [...map.entries()]
        .map(([label, count], index) => ({ label, count, color: colorFor(label, index) }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'id'));
}

function buildTenure(rows) {
    const counts = TENURE_BUCKETS.map((bucket) => ({ ...bucket, count: 0, color: '#2563eb' }));
    let unknown = 0;
    for (const row of rows) {
        const years = serviceYears(row.join_date);
        if (years == null) {
            unknown += 1;
            continue;
        }
        const bucket = counts.find((item) => item.test(years));
        if (bucket) bucket.count += 1;
    }
    const items = counts.map(({ label, count, color }) => ({ label, count, color }));
    if (unknown > 0) items.push({ label: 'Belum diisi', count: unknown, color: '#cbd5e1' });
    return items;
}

function axisScale(maxValue) {
    const steps = 4;
    const raw = Math.max(maxValue, 1) / steps;
    const tick = Math.max(1, Math.ceil(raw));
    const top = tick * steps;
    return {
        top,
        ticks: [top, tick * 3, tick * 2, tick, 0]
    };
}

function StackedBar({ items, total }) {
    const safeTotal = total || 1;
    return (
        <div className="insight-stack">
            <div className="insight-stack-scale">
                <span>0%</span>
                <span>100%</span>
            </div>
            <div className="insight-stack-track" aria-hidden="true">
                {items.map((item) => (
                    <div
                        key={item.label}
                        className="insight-stack-seg"
                        style={{ width: `${(item.count / safeTotal) * 100}%`, background: item.color }}
                        title={`${item.label}: ${item.count}`}
                    />
                ))}
            </div>
            <div className="insight-total-row">
                <span>Total</span>
                <strong>{total}</strong>
            </div>
        </div>
    );
}

function Legend({ items, total }) {
    return (
        <div className="insight-legend">
            {items.map((item) => (
                <div key={item.label} className="insight-legend-row">
                    <span className="insight-dot" style={{ background: item.color }} />
                    <span className="insight-legend-name">{item.label}</span>
                    <span className="insight-legend-count">{item.count}</span>
                    <span className="insight-legend-pct">{formatPct(item.count, total)}</span>
                </div>
            ))}
        </div>
    );
}

function ColumnChart({ items }) {
    const max = Math.max(0, ...items.map((item) => item.count));
    const scale = axisScale(max);
    return (
        <div className="insight-columns">
            <div className="insight-columns-y">
                {scale.ticks.map((tick) => (
                    <span key={tick}>{tick}</span>
                ))}
            </div>
            <div className="insight-columns-main">
                <div className="insight-columns-plot">
                    {scale.ticks.map((tick, index) => (
                        <span
                            key={tick}
                            className="insight-columns-grid"
                            style={{ top: `${(index / (scale.ticks.length - 1)) * 100}%` }}
                        />
                    ))}
                    <div className="insight-columns-bars">
                        {items.map((item) => (
                            <div key={item.label} className="insight-col-track">
                                <div
                                    className="insight-col-bar"
                                    style={{
                                        height: item.count > 0 ? `max(3px, ${(item.count / scale.top) * 100}%)` : '0%',
                                        background: item.color
                                    }}
                                    title={`${item.label}: ${item.count}`}
                                />
                            </div>
                        ))}
                    </div>
                </div>
                <div className="insight-columns-labels">
                    {items.map((item) => (
                        <span key={item.label} className="insight-col-label">{item.label}</span>
                    ))}
                </div>
            </div>
        </div>
    );
}

function Donut({ items, total }) {
    const radius = 38;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    const slices = items.filter((item) => item.count > 0);

    return (
        <div className="insight-donut-wrap">
            <svg viewBox="0 0 120 120" className="insight-donut" role="img" aria-label={`Total ${total} karyawan`}>
                <circle cx="60" cy="60" r={radius} fill="none" stroke="#e8eef5" strokeWidth="16" />
                {slices.map((item) => {
                    const length = total ? (item.count / total) * circumference : 0;
                    const dash = `${length} ${circumference - length}`;
                    const node = (
                        <circle
                            key={item.label}
                            cx="60"
                            cy="60"
                            r={radius}
                            fill="none"
                            stroke={item.color}
                            strokeWidth="16"
                            strokeDasharray={dash}
                            strokeDashoffset={-offset}
                            transform="rotate(-90 60 60)"
                        />
                    );
                    offset += length;
                    return node;
                })}
                <text x="60" y="64" textAnchor="middle" className="insight-donut-total">{total}</text>
            </svg>
        </div>
    );
}

function InsightCard({ title, hint, department, departments, onDepartment, children }) {
    return (
        <section className="card insight-card">
            <header className="insight-card-head">
                <h2>{title}</h2>
                <span className="insight-info" title={hint}>
                    <Icon name="Info" size={14} />
                </span>
            </header>
            <div className="insight-card-body">{children}</div>
            <label className="insight-filter">
                <span>Filter</span>
                <select value={department} onChange={(event) => onDepartment(event.target.value)}>
                    <option value="">Semua departemen</option>
                    {departments.map((name) => (
                        <option key={name} value={name}>{name}</option>
                    ))}
                </select>
            </label>
        </section>
    );
}

export default function WorkforceInsights() {
    const desktop = useDesktop(1024);
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [filters, setFilters] = useState({
        status: '',
        tenure: '',
        position: '',
        gender: ''
    });

    useEffect(() => {
        if (!desktop) return undefined;
        let active = true;
        setLoading(true);
        employeesAPI.getInsights()
            .then((data) => {
                if (active) setRows(Array.isArray(data) ? data : []);
            })
            .catch((err) => {
                if (active) setError(err.message || 'Gagal memuat grafik');
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [desktop]);

    const departments = useMemo(() => {
        const names = new Set(rows.map((row) => row.department).filter(Boolean));
        return [...names].sort((a, b) => a.localeCompare(b, 'id'));
    }, [rows]);

    const scoped = useMemo(() => {
        const pick = (key) => (filters[key]
            ? rows.filter((row) => (row.department || '') === filters[key])
            : rows);
        return {
            status: pick('status'),
            tenure: pick('tenure'),
            position: pick('position'),
            gender: pick('gender')
        };
    }, [rows, filters]);

    if (!desktop) return null;

    const statusItems = countBy(scoped.status, (row) => row.employment_status);
    const positionItems = countBy(scoped.position, (row) => row.position);
    const genderOrder = ['Perempuan', 'Laki-laki', 'Belum diisi'];
    const genderItems = countBy(scoped.gender, (row) => genderLabel(row.gender))
        .sort((a, b) => {
            const ai = genderOrder.indexOf(a.label);
            const bi = genderOrder.indexOf(b.label);
            if (ai === -1 && bi === -1) return b.count - a.count;
            if (ai === -1) return 1;
            if (bi === -1) return -1;
            return ai - bi;
        });
    const tenureItems = buildTenure(scoped.tenure);

    function setFilter(key, value) {
        setFilters((prev) => ({ ...prev, [key]: value }));
    }

    return (
        <div className="workforce-insights" aria-label="Ringkasan karyawan">
            {loading && (
                <div className="card insight-card insight-card-message">Memuat grafik karyawan...</div>
            )}
            {!loading && error && (
                <div className="card insight-card insight-card-message">{error}</div>
            )}
            {!loading && !error && (
                <>
                    <InsightCard
                        title="Status Karyawan"
                        hint="Perbandingan status kepegawaian karyawan aktif."
                        department={filters.status}
                        departments={departments}
                        onDepartment={(value) => setFilter('status', value)}
                    >
                        <StackedBar items={statusItems} total={scoped.status.length} />
                        <Legend items={statusItems} total={scoped.status.length} />
                    </InsightCard>

                    <InsightCard
                        title="Masa Kerja"
                        hint="Dihitung dari tanggal masuk. Kelompok 3–5 tahun ikut ditampilkan agar tidak ada data yang terlewat."
                        department={filters.tenure}
                        departments={departments}
                        onDepartment={(value) => setFilter('tenure', value)}
                    >
                        <ColumnChart items={tenureItems} />
                    </InsightCard>

                    <InsightCard
                        title="Jabatan"
                        hint="Sebaran jabatan karyawan aktif."
                        department={filters.position}
                        departments={departments}
                        onDepartment={(value) => setFilter('position', value)}
                    >
                        <StackedBar items={positionItems} total={scoped.position.length} />
                        <Legend items={positionItems} total={scoped.position.length} />
                    </InsightCard>

                    <InsightCard
                        title="Keberagaman Gender"
                        hint="Sebaran jenis kelamin karyawan aktif."
                        department={filters.gender}
                        departments={departments}
                        onDepartment={(value) => setFilter('gender', value)}
                    >
                        <Donut items={genderItems} total={scoped.gender.length} />
                        <Legend items={genderItems} total={scoped.gender.length} />
                    </InsightCard>
                </>
            )}
        </div>
    );
}
