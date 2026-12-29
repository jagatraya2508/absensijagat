import Icon from '../components/Icon';
import { useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import CompanyCalendar from '../components/CompanyCalendar';
import { departmentsAPI, positionsAPI, shiftChangeRequestsAPI, settingsAPI } from '../utils/api';
import { hoursFromRange, formatOvertimeDuration, formatOvertimeEstimate } from '../utils/overtimeCalc';

const API = import.meta.env.VITE_API_URL || '/api';

const SHIFT_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'];

const TAB_ITEMS = [
    { key: 'schedules', icon: 'Clock', label: 'Jadwal Kerja' },
    { key: 'assignments', icon: 'Calendar', label: 'Penugasan Shift' },
    { key: 'shift_requests', icon: 'Repeat', label: 'Persetujuan Tukar Shift' },
    { key: 'calendar', icon: 'Calendar', label: 'Kalender' },
];

function formatTime(t) {
    if (!t) return '-';
    return String(t).substring(0, 5);
}

function toTimeInput(t) {
    if (!t) return '';
    return String(t).substring(0, 5);
}

function getShiftBreaks(shift) {
    let listed = shift?.breaks;
    if (typeof listed === 'string') {
        try { listed = JSON.parse(listed); } catch { listed = []; }
    }
    if (Array.isArray(listed) && listed.length > 0) {
        return listed.filter(b => b && b.start_time && b.end_time);
    }
    if (shift?.break_start && shift?.break_end) {
        return [{ name: 'Istirahat', start_time: shift.break_start, end_time: shift.break_end }];
    }
    return [];
}

const BREAK_PRESETS = [
    { name: 'ISOMA', start_time: '12:00', end_time: '13:00' },
    { name: 'Coffee Break 1', start_time: '10:00', end_time: '10:15' },
    { name: 'Coffee Break 2', start_time: '15:00', end_time: '15:15' },
];

function nextBreakPreset(existing = []) {
    const used = new Set(existing.map(b => (b.name || '').toLowerCase()));
    const preset = BREAK_PRESETS.find(p => !used.has(p.name.toLowerCase()));
    if (preset) return { ...preset };
    return { name: `Istirahat ${existing.length + 1}`, start_time: '12:00', end_time: '12:15' };
}

function defaultNormalShift(color = SHIFT_COLORS[0]) {
    return {
        name: 'Normal', shift_order: 1,
        start_time: '08:00', end_time: '17:00',
        is_overnight: false, color,
        breaks: [{ name: 'ISOMA', break_order: 1, start_time: '12:00', end_time: '13:00' }],
        break_start: '12:00', break_end: '13:00',
    };
}

function normalizeShiftForForm(s) {
    const breaks = getShiftBreaks(s).slice(0, 3).map((b, i) => ({
        name: b.name || `Istirahat ${i + 1}`,
        break_order: i + 1,
        start_time: toTimeInput(b.start_time),
        end_time: toTimeInput(b.end_time),
    }));
    return {
        ...s,
        start_time: toTimeInput(s.start_time),
        end_time: toTimeInput(s.end_time),
        breaks,
        break_start: breaks[0]?.start_time || '',
        break_end: breaks[0]?.end_time || '',
    };
}

function idsFromSchedule(sched, arrayKey, singleId, nameField, masters) {
    if (Array.isArray(sched?.[arrayKey])) {
        return sched[arrayKey].map(String).filter(Boolean);
    }
    if (singleId) return [String(singleId)];
    const names = String(sched?.[nameField] || '').split(',').map(s => s.trim()).filter(Boolean);
    return names
        .map(n => masters.find(m => m.name === n)?.id)
        .filter(Boolean)
        .map(String);
}

function PagedChecklist({ title, items, selectedIds, onToggle, onSelectAll, onClear, emptyLabel = 'Tidak ada data.' }) {
    const PAGE_SIZE = 8;
    const [page, setPage] = useState(1);
    const totalPages = Math.max(1, Math.ceil((items?.length || 0) / PAGE_SIZE));
    const pageSafe = Math.min(page, totalPages);
    const paged = (items || []).slice((pageSafe - 1) * PAGE_SIZE, pageSafe * PAGE_SIZE);
    const selectedSet = new Set((selectedIds || []).map(String));

    useEffect(() => { setPage(1); }, [items]);

    return (
        <div className="form-group">
            <label className="form-label">{title} ({selectedSet.size} dipilih)</label>
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                    onClick={onSelectAll}>Pilih Semua</button>
                <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                    onClick={onClear}>Hapus Semua</button>
            </div>
            <div style={{ border: '1px solid var(--gray-200)', borderRadius: 'var(--radius-md)', padding: '0.5rem' }}>
                {paged.map(item => {
                    const id = String(item.id);
                    const checked = selectedSet.has(id);
                    return (
                        <label key={id} style={{
                            display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.4rem 0.5rem',
                            cursor: 'pointer', borderRadius: 'var(--radius-sm)', color: 'var(--gray-900)', fontSize: '0.85rem',
                            background: checked ? 'rgba(59,130,246,0.15)' : 'transparent',
                        }}>
                            <input type="checkbox" checked={checked} onChange={() => onToggle(item.id)} />
                            <span style={{ fontWeight: 600, color: 'var(--gray-900)' }}>{item.name}</span>
                        </label>
                    );
                })}
                {(items || []).length === 0 && (
                    <p style={{ margin: 0, padding: '0.5rem', fontSize: '0.85rem', color: 'var(--gray-600)' }}>{emptyLabel}</p>
                )}
            </div>
            {(items || []).length > PAGE_SIZE && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '0.6rem', gap: '0.5rem' }}>
                    <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.7rem' }}
                        disabled={pageSafe <= 1}
                        onClick={() => setPage(p => Math.max(1, p - 1))}>
                        Sebelumnya
                    </button>
                    <span style={{ fontSize: '0.8rem', color: 'var(--gray-700)', fontWeight: 600 }}>
                        Halaman {pageSafe} dari {totalPages}
                    </span>
                    <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.7rem' }}
                        disabled={pageSafe >= totalPages}
                        onClick={() => setPage(p => Math.min(totalPages, p + 1))}>
                        Selanjutnya
                    </button>
                </div>
            )}
        </div>
    );
}

function timeToPercent(time) {
    const [h, m] = toTimeInput(time).split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return 0;
    return ((h * 60 + m) / 1440) * 100;
}

function breakSegments(brk) {
    if (!brk?.start_time || !brk?.end_time) return [];
    const start = timeToPercent(brk.start_time);
    const end = timeToPercent(brk.end_time);
    if (end > start) return [{ left: start, width: end - start }];
    return [
        { left: start, width: 100 - start },
        { left: 0, width: end },
    ];
}

function formatDate(d) {
    if (!d) return '-';
    return new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ============================================
// TIMELINE COMPONENT — visual 24h shift preview
// ============================================
function ShiftTimeline({ shifts }) {
    if (!shifts || shifts.length === 0) return null;

    return (
        <div className="shift-timeline-container">
            <div className="shift-timeline-labels">
                {[0, 3, 6, 9, 12, 15, 18, 21].map(h => (
                    <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
                        {String(h).padStart(2, '0')}
                    </span>
                ))}
            </div>
            <div className="shift-timeline-bar">
                {shifts.map((shift, i) => {
                    const start = timeToPercent(shift.start_time);
                    let end = timeToPercent(shift.end_time);
                    const isOvernight = shift.is_overnight || end <= start;
                    const breaks = getShiftBreaks(shift);

                    const breakOverlays = breaks.flatMap((brk, bIdx) =>
                        breakSegments(brk).map((seg, sIdx) => (
                            <div
                                key={`${i}-brk-${bIdx}-${sIdx}`}
                                className="shift-timeline-break"
                                style={{ left: `${seg.left}%`, width: `${seg.width}%` }}
                                title={`${brk.name || 'Istirahat'}: ${formatTime(brk.start_time)} - ${formatTime(brk.end_time)}`}
                            />
                        ))
                    );

                    if (isOvernight) {
                        return (
                            <div key={i}>
                                <div
                                    className="shift-timeline-block"
                                    style={{
                                        left: `${start}%`,
                                        width: `${100 - start}%`,
                                        background: shift.color || SHIFT_COLORS[i],
                                    }}
                                    title={`${shift.name}: ${formatTime(shift.start_time)} - ${formatTime(shift.end_time)}`}
                                >
                                    <span>{shift.name}</span>
                                </div>
                                <div
                                    className="shift-timeline-block"
                                    style={{
                                        left: '0%',
                                        width: `${end}%`,
                                        background: shift.color || SHIFT_COLORS[i],
                                        opacity: 0.7,
                                    }}
                                    title={`${shift.name} (lanjutan)`}
                                />
                                {breakOverlays}
                            </div>
                        );
                    }

                    return (
                        <div key={i}>
                            <div
                                className="shift-timeline-block"
                                style={{
                                    left: `${start}%`,
                                    width: `${end - start}%`,
                                    background: shift.color || SHIFT_COLORS[i],
                                }}
                                title={`${shift.name}: ${formatTime(shift.start_time)} - ${formatTime(shift.end_time)}`}
                            >
                                <span>{shift.name}</span>
                            </div>
                            {breakOverlays}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}


// ============================================
// MAIN COMPONENT
// ============================================
export default function AdminWorkSchedule() {
    const { user } = useAuth();
    const token = localStorage.getItem('token');
    const location = useLocation();

    const [activeTab, setActiveTab] = useState('schedules');
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState({ type: '', text: '' });

    // Shift change requests state
    const [shiftRequests, setShiftRequests] = useState([]);
    const [shiftReqLoading, setShiftReqLoading] = useState(false);
    const [shiftReqFilter, setShiftReqFilter] = useState({ status: '', department: '' });

    // Schedule data
    const [schedules, setSchedules] = useState([]);
    const [departments, setDepartments] = useState([]);
    const [positions, setPositions] = useState([]);
    const [employees, setEmployees] = useState([]);
    const [allShifts, setAllShifts] = useState([]);
    const EMP_PAGE_SIZE = 8;
    const [empPage, setEmpPage] = useState(1);

    // Modals
    const [showScheduleModal, setShowScheduleModal] = useState(false);
    const [showAssignModal, setShowAssignModal] = useState(false);
    const [showEditAssignModal, setShowEditAssignModal] = useState(false);
    const [showOvertimeModal, setShowOvertimeModal] = useState(false);
    const [showSplDetail, setShowSplDetail] = useState(null);

    // Schedule form
    const [scheduleForm, setScheduleForm] = useState({
        id: null, name: '', type: 'normal', shift_count: 1, department_ids: [], position_ids: [], is_default: false,
        shifts: [defaultNormalShift()],
        overtime_rule: { overtime_type: 'immediate', grace_period_minutes: 0, min_overtime_minutes: 30, max_overtime_hours: 4, rate_multiplier: 1.5 }
    });

    // Assignment data
    const [assignments, setAssignments] = useState([]);
    const [assignFilter, setAssignFilter] = useState({ start_date: '', end_date: '', department: '', user_id: '' });
    const [assignForm, setAssignForm] = useState({ user_ids: [], shift_id: '', dates: [], assign_mode: 'daily', start_date: '', end_date: '' });
    const [editAssignForm, setEditAssignForm] = useState({ id: '', user_id: '', shift_id: '', assignment_date: '', user_name: '' });

    // Overtime requests
    const [overtimeRequests, setOvertimeRequests] = useState([]);
    const [otFilter, setOtFilter] = useState({ month: new Date().getMonth() + 1, year: new Date().getFullYear(), department: '', status: '' });
    const [otForm, setOtForm] = useState({ date: '', shift_id: '', department: '', overtime_start: '', overtime_end: '', estimated_hours: '', reason: '', employee_ids: [] });
    const [otMode, setOtMode] = useState('single'); // 'single' or 'dual'
    const [dualBefore, setDualBefore] = useState({ start: '', end: '' });
    const [dualAfter, setDualAfter] = useState({ start: '', end: '' });
    const [overtimeCalcUnit, setOvertimeCalcUnit] = useState('per_hour');

    // Calendar
    const [calendarEvents, setCalendarEvents] = useState([]);
    const [calendarFilter, setCalendarFilter] = useState({ month: new Date().getMonth() + 1, year: new Date().getFullYear(), user_id: '' });

    // ============================================
    // FETCHERS
    // ============================================
    const fetchSchedules = useCallback(async () => {
        try {
            const res = await fetch(`${API}/work-schedules`, { headers: { Authorization: `Bearer ${token}` } });
            const data = await res.json();
            if (res.ok) setSchedules(Array.isArray(data) ? data : []);
            else console.error(data.error || 'Gagal memuat jadwal kerja');
        } catch (e) { console.error(e); }
    }, [token]);

    const fetchPositions = useCallback(async () => {
        try {
            const data = await positionsAPI.getAll();
            setPositions(Array.isArray(data) ? data : []);
        } catch (e) { console.error(e); }
    }, []);

    const fetchDepartments = useCallback(async () => {
        try {
            const data = await departmentsAPI.getAll();
            setDepartments(Array.isArray(data) ? data : []);
        } catch (e) { console.error(e); }
    }, []);

    const fetchEmployees = useCallback(async (dept) => {
        try {
            let url = `${API}/work-schedules/helpers/employees`;
            if (dept) url += `?department=${encodeURIComponent(dept)}`;
            const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
            const data = await res.json();
            if (res.ok) {
                setEmployees(data);
                setEmpPage(1);
            }
        } catch (e) { console.error(e); }
    }, [token]);

    const fetchAllShifts = useCallback(async () => {
        try {
            const res = await fetch(`${API}/work-schedules/shifts/all`, { headers: { Authorization: `Bearer ${token}` } });
            const data = await res.json();
            if (res.ok) setAllShifts(data);
        } catch (e) { console.error(e); }
    }, [token]);

    const fetchAssignments = useCallback(async () => {
        try {
            const params = new URLSearchParams();
            if (assignFilter.start_date) params.append('start_date', assignFilter.start_date);
            if (assignFilter.end_date) params.append('end_date', assignFilter.end_date);
            if (assignFilter.department) params.append('department', assignFilter.department);
            if (assignFilter.user_id) params.append('user_id', assignFilter.user_id);
            const res = await fetch(`${API}/work-schedules/assignments/list?${params}`, { headers: { Authorization: `Bearer ${token}` } });
            const data = await res.json();
            if (res.ok) setAssignments(data);
        } catch (e) { console.error(e); }
    }, [token, assignFilter]);

    const fetchOvertimeRequests = useCallback(async () => {
        try {
            const params = new URLSearchParams();
            if (otFilter.month) params.append('month', otFilter.month);
            if (otFilter.year) params.append('year', otFilter.year);
            if (otFilter.department) params.append('department', otFilter.department);
            if (otFilter.status) params.append('status', otFilter.status);
            const res = await fetch(`${API}/work-schedules/overtime-requests/list?${params}`, { headers: { Authorization: `Bearer ${token}` } });
            const data = await res.json();
            if (res.ok) setOvertimeRequests(data);
        } catch (e) { console.error(e); }
    }, [token, otFilter]);

    const fetchCalendarEvents = useCallback(async () => {
        try {
            const params = new URLSearchParams();
            if (calendarFilter.month) params.append('month', calendarFilter.month);
            if (calendarFilter.year) params.append('year', calendarFilter.year);
            if (calendarFilter.user_id) params.append('user_id', calendarFilter.user_id);
            
            const res = await fetch(`${API}/calendar?${params}`, { headers: { Authorization: `Bearer ${token}` } });
            const data = await res.json();
            if (res.ok) setCalendarEvents(data);
        } catch (e) { console.error(e); }
    }, [token, calendarFilter]);

    const fetchShiftRequests = useCallback(async () => {
        setShiftReqLoading(true);
        try {
            const params = {};
            if (shiftReqFilter.status) params.status = shiftReqFilter.status;
            if (shiftReqFilter.department) params.department = shiftReqFilter.department;
            const data = await shiftChangeRequestsAPI.getList(params);
            setShiftRequests(data || []);
        } catch (e) {
            console.error('Fetch shift requests error:', e);
        } finally {
            setShiftReqLoading(false);
        }
    }, [shiftReqFilter]);

    useEffect(() => {
        fetchSchedules();
        fetchDepartments();
        fetchPositions();
        fetchEmployees();
        fetchAllShifts();
        fetchShiftRequests();
        settingsAPI.getOvertimeCalc()
            .then((data) => setOvertimeCalcUnit(data?.overtime_calc_unit === 'per_minute' ? 'per_minute' : 'per_hour'))
            .catch(() => setOvertimeCalcUnit('per_hour'));
    }, [fetchSchedules, fetchDepartments, fetchPositions, fetchEmployees, fetchAllShifts, fetchShiftRequests]);

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const tabParam = params.get('tab');
        if (tabParam && ['schedules', 'assignments', 'shift_requests', 'calendar'].includes(tabParam)) {
            setActiveTab(tabParam);
        }
    }, [location.search]);

    useEffect(() => {
        if (activeTab === 'assignments') fetchAssignments();
        if (activeTab === 'shift_requests') fetchShiftRequests();
        if (activeTab === 'overtime') fetchOvertimeRequests();
        if (activeTab === 'calendar') fetchCalendarEvents();
    }, [activeTab, fetchAssignments, fetchShiftRequests, fetchOvertimeRequests, fetchCalendarEvents]);

    const handleApproveShiftReq = async (reqId, status) => {
        const isApprove = status === 'approved';
        const actionLabel = isApprove ? 'menyetujui' : 'menolak';
        const notes = window.prompt(`Masukkan catatan (opsional) untuk ${actionLabel} permohonan shift ini:`);
        if (notes === null) return;

        setLoading(true);
        try {
            const res = await shiftChangeRequestsAPI.updateStatus(reqId, status, notes);
            showMsg('success', res.message || 'Status pengajuan berhasil diperbarui');
            fetchShiftRequests();
            fetchAssignments();
        } catch (err) {
            showMsg('danger', err.message || 'Gagal memproses pengajuan');
        } finally {
            setLoading(false);
        }
    };

    function showMsg(type, text) {
        setMessage({ type, text });
        setTimeout(() => setMessage({ type: '', text: '' }), 4000);
    }

    // ============================================
    // SCHEDULE CRUD
    // ============================================
    function openNewSchedule() {
        setScheduleForm({
            id: null, name: '', type: 'normal', shift_count: 1, department_ids: [], position_ids: [], is_default: false,
            shifts: [defaultNormalShift()],
            overtime_rule: { overtime_type: 'immediate', grace_period_minutes: 0, min_overtime_minutes: 30, max_overtime_hours: 4, rate_multiplier: 1.5 }
        });
        setShowScheduleModal(true);
    }

    function openEditSchedule(sched) {
        const deptId = sched.department_id || departments.find(d => d.name === sched.department)?.id || '';
        const posId = sched.position_id || positions.find(p => p.name === sched.position)?.id || '';
        setScheduleForm({
            id: sched.id,
            name: sched.name,
            type: sched.type,
            shift_count: sched.shift_count,
            department_ids: idsFromSchedule(sched, 'department_ids', deptId, 'department', departments),
            position_ids: idsFromSchedule(sched, 'position_ids', posId, 'position', positions),
            is_default: sched.is_default,
            shifts: sched.shifts && sched.shifts.length > 0 ? sched.shifts.map(normalizeShiftForForm) : [defaultNormalShift()],
            overtime_rule: sched.overtime_rule && sched.overtime_rule.id ? sched.overtime_rule : { overtime_type: 'immediate', grace_period_minutes: 0, min_overtime_minutes: 30, max_overtime_hours: 4, rate_multiplier: 1.5 }
        });
        setShowScheduleModal(true);
    }

    function openDuplicateSchedule(sched) {
        setScheduleForm({
            id: null, // Null to create a new one
            name: `${sched.name} (Copy)`,
            type: sched.type,
            shift_count: sched.shift_count,
            department_ids: [],
            position_ids: idsFromSchedule(sched, 'position_ids', sched.position_id, 'position', positions),
            is_default: false, // Don't copy default status
            shifts: sched.shifts && sched.shifts.length > 0 ? sched.shifts.map(s => ({ ...normalizeShiftForForm(s), id: undefined })) : [defaultNormalShift()],
            overtime_rule: sched.overtime_rule && sched.overtime_rule.id ? { ...sched.overtime_rule, id: undefined } : { overtime_type: 'immediate', grace_period_minutes: 0, min_overtime_minutes: 30, max_overtime_hours: 4, rate_multiplier: 1.5 }
        });
        setShowScheduleModal(true);
    }

    function handleTypeChange(type) {
        const count = type === 'normal' ? 1 : 2;
        const newShifts = [];
        const shiftNames = ['Shift Pagi', 'Shift Siang', 'Shift Malam', 'Shift 4'];
        const defaultTimes = [
            { start: '06:00', end: '14:00' },
            { start: '14:00', end: '22:00' },
            { start: '22:00', end: '06:00' },
            { start: '06:00', end: '12:00' },
        ];

        if (type === 'normal') {
            newShifts.push(defaultNormalShift(SHIFT_COLORS[0]));
        } else {
            for (let i = 0; i < count; i++) {
                newShifts.push({
                    name: shiftNames[i], shift_order: i + 1,
                    start_time: defaultTimes[i].start, end_time: defaultTimes[i].end,
                    break_start: '', break_end: '',
                    breaks: [],
                    is_overnight: i === count - 1 && count >= 3,
                    color: SHIFT_COLORS[i]
                });
            }
        }
        setScheduleForm(f => ({ ...f, type, shift_count: count, shifts: newShifts }));
    }

    function handleShiftCountChange(count) {
        const c = parseInt(count);
        const shiftNames = ['Shift Pagi', 'Shift Siang', 'Shift Malam', 'Shift 4'];
        const defaultTimes = [
            { start: '06:00', end: '14:00' },
            { start: '14:00', end: '22:00' },
            { start: '22:00', end: '06:00' },
            { start: '06:00', end: '12:00' },
        ];
        const newShifts = [];
        for (let i = 0; i < c; i++) {
            const existing = scheduleForm.shifts[i];
            newShifts.push(existing || {
                name: shiftNames[i] || `Shift ${i + 1}`, shift_order: i + 1,
                start_time: defaultTimes[i]?.start || '06:00', end_time: defaultTimes[i]?.end || '14:00',
                break_start: '', break_end: '',
                breaks: [],
                is_overnight: false, color: SHIFT_COLORS[i]
            });
        }
        setScheduleForm(f => ({ ...f, shift_count: c, shifts: newShifts }));
    }

    function updateShift(idx, field, value) {
        setScheduleForm(f => {
            const s = [...f.shifts];
            s[idx] = { ...s[idx], [field]: value };
            return { ...f, shifts: s };
        });
    }

    function addBreak(shiftIdx) {
        setScheduleForm(f => {
            const s = [...f.shifts];
            const current = [...(s[shiftIdx].breaks || [])];
            if (current.length >= 3) return f;
            const preset = nextBreakPreset(current);
            current.push({ ...preset, break_order: current.length + 1 });
            s[shiftIdx] = {
                ...s[shiftIdx],
                breaks: current,
                break_start: current[0]?.start_time || '',
                break_end: current[0]?.end_time || '',
            };
            return { ...f, shifts: s };
        });
    }

    function updateBreak(shiftIdx, breakIdx, field, value) {
        setScheduleForm(f => {
            const s = [...f.shifts];
            const breaks = [...(s[shiftIdx].breaks || [])];
            breaks[breakIdx] = { ...breaks[breakIdx], [field]: value };
            s[shiftIdx] = {
                ...s[shiftIdx],
                breaks,
                break_start: breaks[0]?.start_time || '',
                break_end: breaks[0]?.end_time || '',
            };
            return { ...f, shifts: s };
        });
    }

    function removeBreak(shiftIdx, breakIdx) {
        setScheduleForm(f => {
            const s = [...f.shifts];
            const breaks = (s[shiftIdx].breaks || [])
                .filter((_, i) => i !== breakIdx)
                .map((b, i) => ({ ...b, break_order: i + 1 }));
            s[shiftIdx] = {
                ...s[shiftIdx],
                breaks,
                break_start: breaks[0]?.start_time || '',
                break_end: breaks[0]?.end_time || '',
            };
            return { ...f, shifts: s };
        });
    }

    async function saveSchedule() {
        setLoading(true);
        try {
            const method = scheduleForm.id ? 'PUT' : 'POST';
            const url = scheduleForm.id ? `${API}/work-schedules/${scheduleForm.id}` : `${API}/work-schedules`;
            const payload = {
                name: scheduleForm.name,
                type: scheduleForm.type,
                shift_count: scheduleForm.shift_count,
                department_ids: scheduleForm.department_ids || [],
                position_ids: scheduleForm.position_ids || [],
                is_default: scheduleForm.is_default,
                is_active: true,
                overtime_rule: scheduleForm.overtime_rule,
                shifts: (scheduleForm.shifts || []).map(shift => {
                    const breaks = (shift.breaks || [])
                        .filter(b => b.start_time && b.end_time)
                        .slice(0, 3)
                        .map((b, i) => ({
                            name: (b.name || `Istirahat ${i + 1}`).trim(),
                            break_order: i + 1,
                            start_time: b.start_time,
                            end_time: b.end_time,
                        }));
                    return {
                        ...shift,
                        breaks,
                        break_start: breaks[0]?.start_time || null,
                        break_end: breaks[0]?.end_time || null,
                    };
                }),
            };
            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify(payload)
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.error);
            }
            showMsg('success', `Jadwal kerja berhasil ${scheduleForm.id ? 'diperbarui' : 'dibuat'}`);
            setShowScheduleModal(false);
            fetchSchedules();
            fetchAllShifts();
        } catch (e) {
            showMsg('danger', e.message);
        } finally {
            setLoading(false);
        }
    }

    async function deleteSchedule(id) {
        if (!confirm('Yakin ingin menghapus jadwal kerja ini?')) return;
        try {
            await fetch(`${API}/work-schedules/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
            showMsg('success', 'Jadwal kerja berhasil dihapus');
            fetchSchedules();
            fetchAllShifts();
        } catch (e) {
            showMsg('danger', e.message);
        }
    }

    // ============================================
    // ASSIGNMENT
    // ============================================
    function generateDates(mode, startDate, endDate) {
        const dates = [];
        const start = new Date(startDate);
        const end = new Date(endDate);

        if (end < start) {
            throw new Error('Tanggal akhir tidak boleh lebih awal dari tanggal mulai');
        }

        const diffTime = Math.abs(end - start);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        if (diffDays > 366) {
            throw new Error('Rentang tanggal penugasan maksimal 1 tahun (365 hari) dalam sekali simpan.');
        }

        for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
            // For weekly mode, only include same day of week as start
            if (mode === 'weekly') {
                if (d.getDay() === start.getDay()) {
                    dates.push(d.toISOString().split('T')[0]);
                }
            } else {
                dates.push(d.toISOString().split('T')[0]);
            }
        }
        return dates;
    }

    async function saveAssignment() {
        setLoading(true);
        try {
            let dates = assignForm.dates;
            if (assignForm.assign_mode !== 'daily' && assignForm.start_date && assignForm.end_date) {
                dates = generateDates(assignForm.assign_mode, assignForm.start_date, assignForm.end_date);
            }
            if (!assignForm.user_ids.length || !assignForm.shift_id || !dates.length) {
                throw new Error('Pilih karyawan, shift, dan tanggal');
            }
            const res = await fetch(`${API}/work-schedules/assignments/bulk`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ user_ids: assignForm.user_ids, shift_id: assignForm.shift_id, dates })
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.error);
            }
            const data = await res.json();
            showMsg('success', data.message);
            setShowAssignModal(false);
            fetchAssignments();
        } catch (e) {
            showMsg('danger', e.message);
        } finally {
            setLoading(false);
        }
    }

    async function saveEditAssignment() {
        setLoading(true);
        try {
            if (!editAssignForm.shift_id || !editAssignForm.assignment_date) {
                throw new Error('Shift dan tanggal harus diisi');
            }
            const res = await fetch(`${API}/work-schedules/assignments/${editAssignForm.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({
                    shift_id: editAssignForm.shift_id,
                    assignment_date: editAssignForm.assignment_date,
                    user_id: editAssignForm.user_id
                })
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.error || 'Gagal memperbarui penugasan');
            }
            showMsg('success', 'Penugasan berhasil diperbarui');
            setShowEditAssignModal(false);
            fetchAssignments();
        } catch (e) {
            showMsg('danger', e.message);
        } finally {
            setLoading(false);
        }
    }

    async function deleteAssignment(id) {
        try {
            await fetch(`${API}/work-schedules/assignments/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
            fetchAssignments();
        } catch (e) {
            showMsg('danger', e.message);
        }
    }

    // ============================================
    // OVERTIME REQUESTS
    // ============================================
    function adjustTime(timeStr, hourOffset) {
        if (!timeStr) return '';
        const [h, m] = timeStr.substring(0, 5).split(':').map(Number);
        let totalMins = h * 60 + m + Math.round(hourOffset * 60);
        totalMins = ((totalMins % 1440) + 1440) % 1440;
        const resH = String(Math.floor(totalMins / 60)).padStart(2, '0');
        const resM = String(totalMins % 60).padStart(2, '0');
        return `${resH}:${resM}`;
    }

    function checkShiftOvertimeOverlap(otStartStr, otEndStr, shiftStartStr, shiftEndStr) {
        if (!otStartStr || !otEndStr || !shiftStartStr || !shiftEndStr) return false;
        const toM = (t) => {
            const parts = String(t).substring(0, 5).split(':').map(Number);
            return parts[0] * 60 + parts[1];
        };
        const otStart = toM(otStartStr);
        const otEnd = toM(otEndStr);
        const sStart = toM(shiftStartStr);
        const sEnd = toM(shiftEndStr);

        const otRanges = otStart < otEnd ? [[otStart, otEnd]] : [[otStart, 1440], [0, otEnd]];
        const shiftRanges = sStart < sEnd ? [[sStart, sEnd]] : [[sStart, 1440], [0, sEnd]];

        for (const [oa, ob] of otRanges) {
            for (const [sa, sb] of shiftRanges) {
                if (Math.max(oa, sa) < Math.min(ob, sb)) {
                    return true;
                }
            }
        }
        return false;
    }

    function getOvertimeCategory(otStartStr, otEndStr, shiftStartStr, shiftEndStr) {
        if (!otStartStr || !otEndStr) return null;
        if (!shiftStartStr || !shiftEndStr) return 'Lembur Bebas';
        const toM = (t) => {
            const parts = String(t).substring(0, 5).split(':').map(Number);
            return parts[0] * 60 + parts[1];
        };
        const otStart = toM(otStartStr);
        const otEnd = toM(otEndStr);
        const sStart = toM(shiftStartStr);
        const sEnd = toM(shiftEndStr);

        if (sStart < sEnd) {
            if (otEnd <= sStart || (otStart < sStart && otEnd <= sStart + 60)) {
                return 'Lembur Awal';
            }
            if (otStart >= sEnd || (otStart >= sEnd - 60 && otEnd > sEnd)) {
                return 'Lembur Akhir';
            }
            if (otStart < sStart) return 'Lembur Awal';
            if (otStart >= sEnd) return 'Lembur Akhir';
            return 'Lembur';
        } else {
            const midpoint = (sEnd + sStart) / 2;
            if (otStart >= midpoint && otStart < sStart) {
                return 'Lembur Awal';
            }
            if (otStart >= sEnd && otStart < midpoint) {
                return 'Lembur Akhir';
            }
            return 'Lembur';
        }
    }

    function calcHours(startStr, endStr) {
        return hoursFromRange(startStr, endStr, overtimeCalcUnit);
    }

    function calcEstimatedHours() {
        return calcHours(otForm.overtime_start, otForm.overtime_end);
    }

    async function saveOvertimeRequest() {
        setLoading(true);
        try {
            let body;
            const dualBeforeH = calcHours(dualBefore.start, dualBefore.end);
            const dualAfterH = calcHours(dualAfter.start, dualAfter.end);

            if (otMode === 'dual') {
                if (!dualBefore.start || !dualBefore.end || !dualAfter.start || !dualAfter.end) {
                    throw new Error('Harap lengkapi jam lembur Sebelum Shift dan Sesudah Shift');
                }
                body = {
                    date: otForm.date,
                    shift_id: otForm.shift_id,
                    department: otForm.department,
                    reason: otForm.reason,
                    employee_ids: otForm.employee_ids,
                    sessions: [
                        {
                            overtime_start: dualBefore.start,
                            overtime_end: dualBefore.end,
                            estimated_hours: dualBeforeH,
                            label: 'Sebelum Shift'
                        },
                        {
                            overtime_start: dualAfter.start,
                            overtime_end: dualAfter.end,
                            estimated_hours: dualAfterH,
                            label: 'Sesudah Shift'
                        }
                    ]
                };
            } else {
                const estimated = calcEstimatedHours();
                body = { ...otForm, estimated_hours: estimated };
            }

            const res = await fetch(`${API}/work-schedules/overtime-requests`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify(body)
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.error || 'Gagal membuat pengajuan lembur');
            }
            const resData = await res.json();
            const successMsg = (otMode === 'dual' && resData.created_count > 1)
                ? `Berhasil membuat ${resData.created_count} SPL (Sebelum & Sesudah Shift)`
                : 'Pengajuan lembur berhasil dibuat';
            showMsg('success', successMsg);
            setShowOvertimeModal(false);
            setOtMode('single');
            setDualBefore({ start: '', end: '' });
            setDualAfter({ start: '', end: '' });
            setOtForm({ date: '', shift_id: '', department: '', overtime_start: '', overtime_end: '', estimated_hours: '', reason: '', employee_ids: [] });
            fetchOvertimeRequests();
        } catch (e) {
            showMsg('danger', e.message);
        } finally {
            setLoading(false);
        }
    }

    async function updateOtStatus(id, status, notes) {
        try {
            const res = await fetch(`${API}/work-schedules/overtime-requests/${id}/status`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ status, admin_notes: notes })
            });
            if (!res.ok) throw new Error('Gagal update status');
            showMsg('success', `Status berhasil diubah ke ${status}`);
            fetchOvertimeRequests();
            setShowSplDetail(null);
        } catch (e) {
            showMsg('danger', e.message);
        }
    }

    async function deleteOtRequest(id) {
        if (!confirm('Yakin ingin menghapus pengajuan lembur ini?')) return;
        try {
            await fetch(`${API}/work-schedules/overtime-requests/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
            showMsg('success', 'Pengajuan lembur berhasil dihapus');
            fetchOvertimeRequests();
        } catch (e) {
            showMsg('danger', e.message);
        }
    }

    function toggleEmployeeSelection(id, list, setter, field) {
        setter(f => {
            const current = [...f[field]];
            const idx = current.indexOf(id);
            if (idx >= 0) current.splice(idx, 1);
            else current.push(id);
            return { ...f, [field]: current };
        });
    }

    function toggleScheduleMaster(field, id) {
        const sid = String(id);
        setScheduleForm(f => {
            const current = (f[field] || []).map(String);
            return {
                ...f,
                [field]: current.includes(sid) ? current.filter(x => x !== sid) : [...current, sid]
            };
        });
    }

    // ============================================
    // RENDER: TAB CONTENT
    // ============================================

    // --- TAB 1: SCHEDULES ---
    function renderSchedulesTab() {
        return (
            <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                    <div>
                        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--gray-800)' }}>Master Jadwal Kerja</h2>
                        <p style={{ fontSize: '0.8rem', color: 'var(--gray-600)' }}>Kelola tipe jadwal (Normal/Shift) beserta aturan lembur</p>
                    </div>
                    <button className="btn btn-primary" onClick={openNewSchedule}>+ Tambah Jadwal</button>
                </div>

                {schedules.length === 0 ? (
                    <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
                        <div style={{ fontSize: '3rem', marginBottom: '1rem' }}></div> <p style={{ color:'var(--gray-600)' }}>Belum ada jadwal kerja. Klik "Tambah Jadwal" untuk membuat.</p>
                    </div>
                ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(400px, 1fr))', gap: '1rem' }}>
                        {schedules.map(sched => (
                            <div key={sched.id} className="card" style={{ position: 'relative' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                                            <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--gray-800)' }}>{sched.name}</h3>
                                            <span className={`badge badge-${sched.type === 'normal' ? 'primary' : 'warning'}`}>
                                                {sched.type === 'normal' ? 'Normal' : `${sched.shift_count} Shift`}
                                            </span>
                                            {sched.is_default && <span className="badge badge-success">Default</span>}
                                        </div>
                                        {sched.department && (
                                            <span style={{ fontSize: '0.8rem', color: 'var(--gray-600)' }}>{sched.department}</span>
                                        )}
                                        {sched.position && (
                                            <span style={{ fontSize: '0.8rem', color: 'var(--gray-600)', marginLeft: '0.5rem' }}>{sched.position}</span>
                                        )}
                                    </div>
                                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                                        <button className="btn btn-outline" style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }} onClick={() => openDuplicateSchedule(sched)} title="Duplikasi Jadwal"><Icon name="Copy" size={14} /></button>
                                        <button className="btn btn-outline" style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }} onClick={() => openEditSchedule(sched)} title="Edit Jadwal"><Icon name="Pencil" size={14} /></button>
                                        <button className="btn btn-danger" style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }} onClick={() => deleteSchedule(sched.id)} title="Hapus Jadwal"><Icon name="Trash2" size={14} /></button>
                                    </div>
                                </div>

                                <div style={{ marginBottom: '1rem' }}>
                                    {sched.shifts && sched.shifts.map((s, i) => (
                                        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.5rem 0', borderBottom: '1px solid rgba(0,0,0,0.05)' }}>
                                            <div style={{ width: '12px', height: '12px', borderRadius: '50%', background: s.color || SHIFT_COLORS[i], flexShrink: 0 }} />
                                            <div style={{ flex: 1 }}>
                                                <span style={{ fontWeight: 600, color: 'var(--gray-800)', fontSize: '0.9rem' }}>{s.name}</span>
                                                {getShiftBreaks(s).length > 0 && (
                                                    <div style={{ fontSize: '0.72rem', color: 'var(--gray-600)', marginTop: '0.15rem' }}>
                                                        {getShiftBreaks(s).map((b, bi) => (
                                                            <span key={bi}>
                                                                {bi > 0 ? ' • ' : ''}
                                                                {b.name || 'Istirahat'} {formatTime(b.start_time)}-{formatTime(b.end_time)}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                            <span style={{ fontSize: '0.85rem', color: 'var(--gray-700)', fontFamily: 'monospace' }}>
                                                {formatTime(s.start_time)} - {formatTime(s.end_time)}
                                            </span>
                                            {s.is_overnight && <span style={{ fontSize: '0.7rem', color: 'var(--warning-500)' }}><Icon name="Moon" size={12} inline /> Overnight</span>}
                                        </div>
                                    ))}
                                </div>

                                <ShiftTimeline shifts={sched.shifts} />
                                {sched.overtime_rule && sched.overtime_rule.id && (
                                    <div style={{ marginTop: '0.75rem', padding: '0.75rem', background: 'rgba(245,158,11,0.1)', borderRadius: 'var(--radius-md)', fontSize: '0.8rem', color: 'var(--warning-500)' }}>
                                        <Icon name="Clock" size={14} inline /> Lembur: {sched.overtime_rule.overtime_type === 'immediate' ? 'Langsung setelah jam kerja' : `Setelah ${sched.overtime_rule.grace_period_minutes} menit`}
                                        {' • '}Min {sched.overtime_rule.min_overtime_minutes} menit
                                        {' • '}Maks {sched.overtime_rule.max_overtime_hours} jam
                                        {' • '}{sched.overtime_rule.rate_multiplier}x rate
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    // --- TAB 2: ASSIGNMENTS ---
    function renderAssignmentsTab() {
        return (
            <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                    <div>
                        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--gray-800)' }}>Penugasan Shift Karyawan</h2>
                        <p style={{ fontSize: '0.8rem', color: 'var(--gray-600)' }}>Atur shift per karyawan per hari, mingguan, atau bulanan</p>
                    </div>
                    <button className="btn btn-primary" onClick={() => {
                        setAssignForm({ user_ids: [], shift_id: '', dates: [], assign_mode: 'daily', start_date: '', end_date: '' });
                        setEmpPage(1);
                        setShowAssignModal(true);
                    }}>+ Assign Shift</button>
                </div>

                {/* Filters */}
                <div className="card" style={{ marginBottom: '1rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Tanggal Mulai</label>
                            <input type="date" className="form-input" value={assignFilter.start_date}
                                onChange={e => setAssignFilter(f => ({ ...f, start_date: e.target.value }))} />
                        </div>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Tanggal Akhir</label>
                            <input type="date" className="form-input" value={assignFilter.end_date}
                                onChange={e => setAssignFilter(f => ({ ...f, end_date: e.target.value }))} />
                        </div>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Departemen</label>
                            <select className="form-input form-select" value={assignFilter.department}
                                onChange={e => setAssignFilter(f => ({ ...f, department: e.target.value }))}>
                                <option value="">Semua</option>
                                {departments.map(d => <option key={d.id || d.name} value={d.name}>{d.name}</option>)}
                            </select>
                        </div>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Nama Karyawan</label>
                            <select className="form-input form-select" value={assignFilter.user_id}
                                onChange={e => setAssignFilter(f => ({ ...f, user_id: e.target.value }))}>
                                <option value="">Semua</option>
                                {employees.map(emp => (
                                    <option key={emp.id} value={emp.id}>
                                        {emp.name}{emp.employee_id ? ` (${emp.employee_id})` : ''}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <button className="btn btn-primary" style={{ height: '44px' }} onClick={fetchAssignments}>Filter</button>
                    </div>
                </div>

                <div className="card">
                    <div className="table-container">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Tanggal</th>
                                    <th>Karyawan</th>
                                    <th>Departemen</th>
                                    <th>Shift</th>
                                    <th>Jam Kerja</th>
                                    <th style={{ width: '60px' }}></th>
                                </tr>
                            </thead>
                            <tbody>
                                {assignments.length === 0 ? (
                                    <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--gray-600)', padding: '2rem' }}>Tidak ada data. Gunakan filter atau assign shift baru.</td></tr>
                                ) : assignments.map(a => (
                                    <tr key={a.id}>
                                        <td>{formatDate(a.assignment_date)}</td>
                                        <td>
                                            <div style={{ fontWeight: 600, color: 'var(--gray-800)' }}>{a.user_name}</div>
                                            <div style={{ fontSize: '0.75rem', color: 'var(--gray-600)' }}>{a.employee_id}</div>
                                        </td>
                                        <td>{a.department || '-'}</td>
                                        <td>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: a.color || '#3b82f6' }} />
                                                {a.shift_name}
                                            </div>
                                        </td>
                                        <td style={{ fontFamily: 'monospace' }}>{formatTime(a.start_time)} - {formatTime(a.end_time)}</td>
                                        <td>
                                            <div style={{ display: 'flex', gap: '0.25rem' }}>
                                                <button className="btn btn-outline" style={{ padding: '0.3rem 0.5rem', fontSize: '0.75rem' }} onClick={() => {
                                                    const d = a.assignment_date ? new Date(a.assignment_date) : new Date();
                                                    const localStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
                                                    setEditAssignForm({ id: a.id, user_id: a.user_id, shift_id: a.shift_id, assignment_date: localStr, user_name: a.user_name });
                                                    setShowEditAssignModal(true);
                                                }}><Icon name="Pencil" size={14} /></button>
                                                <button className="btn btn-danger" style={{ padding: '0.3rem 0.5rem', fontSize: '0.75rem' }} onClick={() => deleteAssignment(a.id)}><Icon name="Trash2" size={14} /></button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        );
    }

    // --- TAB 3: SHIFT CHANGE & SWAP REQUESTS ---
    function renderShiftRequestsTab() {
        return (
            <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                    <div>
                        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--gray-800)' }}>Persetujuan Perubahan & Tukar Shift</h2>
                        <p style={{ fontSize: '0.8rem', color: 'var(--gray-600)' }}>Tinjau dan proses permohonan pindah atau tukar shift dari karyawan</p>
                    </div>
                </div>

                {/* Filters */}
                <div className="card" style={{ marginBottom: '1rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Status</label>
                            <select className="form-input form-select" value={shiftReqFilter.status}
                                onChange={e => setShiftReqFilter(f => ({ ...f, status: e.target.value }))}>
                                <option value="">Semua Status</option>
                                <option value="pending">Menunggu Persetujuan</option>
                                <option value="approved">Disetujui</option>
                                <option value="rejected">Ditolak</option>
                            </select>
                        </div>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Departemen</label>
                            <select className="form-input form-select" value={shiftReqFilter.department}
                                onChange={e => setShiftReqFilter(f => ({ ...f, department: e.target.value }))}>
                                <option value="">Semua Departemen</option>
                                {departments.map(d => <option key={d.id || d.name} value={d.name}>{d.name}</option>)}
                            </select>
                        </div>
                        <button className="btn btn-primary" style={{ height: '42px' }} onClick={fetchShiftRequests}>Filter</button>
                    </div>
                </div>

                {/* Table */}
                <div className="card">
                    {shiftReqLoading ? (
                        <div style={{ padding: '2rem', textAlign: 'center' }}>
                            <div className="loading-spinner" style={{ margin: '0 auto 0.75rem' }} />
                            <span style={{ color: 'var(--gray-500)', fontSize: '0.85rem' }}>Memuat data pengajuan shift...</span>
                        </div>
                    ) : (
                        <div className="table-container">
                            <table className="table">
                                <thead>
                                    <tr>
                                        <th>Tgl Shift</th>
                                        <th>Karyawan Pemohon</th>
                                        <th>Tipe</th>
                                        <th>Perubahan Shift</th>
                                        <th>Rekan Kerja</th>
                                        <th>Alasan</th>
                                        <th>Status</th>
                                        <th style={{ textAlign: 'center' }}>Aksi / Catatan</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {shiftRequests.length === 0 ? (
                                        <tr>
                                            <td colSpan={8} style={{ textAlign: 'center', color: 'var(--gray-500)', padding: '2.5rem' }}>
                                                Tidak ada data pengajuan shift yang sesuai filter.
                                            </td>
                                        </tr>
                                    ) : shiftRequests.map(r => (
                                        <tr key={r.id}>
                                            <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                                                {formatDate(r.request_date)}
                                            </td>
                                            <td>
                                                <div style={{ fontWeight: 600, color: 'var(--gray-800)' }}>{r.user_name}</div>
                                                <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>
                                                    {r.user_employee_id} {r.user_department ? `• ${r.user_department}` : ''}
                                                </div>
                                            </td>
                                            <td>
                                                {r.request_type === 'swap' ? (
                                                    <span className="badge badge-info" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                                        <Icon name="Repeat" size={11} inline /> Tukar Shift
                                                    </span>
                                                ) : (
                                                    <span className="badge badge-warning" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                                        <Icon name="ArrowRightLeft" size={11} inline /> Pindah Shift
                                                    </span>
                                                )}
                                            </td>
                                            <td>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}>
                                                    <span style={{
                                                        padding: '0.15rem 0.5rem',
                                                        borderRadius: 'var(--radius-sm)',
                                                        background: r.current_shift_color ? `${r.current_shift_color}25` : 'var(--gray-100)',
                                                        color: r.current_shift_color || 'var(--gray-800)',
                                                        fontWeight: 600
                                                    }}>
                                                        {r.current_shift_name ? `${r.current_shift_name} (${formatTime(r.current_shift_start)})` : 'Shift Reguler'}
                                                    </span>
                                                    <Icon name="ArrowRight" size={12} style={{ color: 'var(--gray-400)' }} />
                                                    <span style={{
                                                        padding: '0.15rem 0.5rem',
                                                        borderRadius: 'var(--radius-sm)',
                                                        background: r.target_shift_color ? `${r.target_shift_color}25` : 'rgba(16,185,129,0.15)',
                                                        color: r.target_shift_color || '#059669',
                                                        fontWeight: 700
                                                    }}>
                                                        {r.target_shift_name} ({formatTime(r.target_shift_start)}-{formatTime(r.target_shift_end)})
                                                    </span>
                                                </div>
                                            </td>
                                            <td>
                                                {r.request_type === 'swap' ? (
                                                    <div>
                                                        <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{r.target_user_name}</div>
                                                        <div style={{ fontSize: '0.72rem', color: 'var(--gray-500)' }}>
                                                            {r.target_employee_id} {r.target_department ? `• ${r.target_department}` : ''}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <span style={{ color: 'var(--gray-400)', fontSize: '0.8rem' }}>-</span>
                                                )}
                                            </td>
                                            <td style={{ maxWidth: '220px', fontSize: '0.82rem' }}>
                                                {r.reason}
                                            </td>
                                            <td>
                                                {r.status === 'pending' && <span className="badge badge-warning">Menunggu</span>}
                                                {r.status === 'approved' && <span className="badge badge-success">Disetujui</span>}
                                                {r.status === 'rejected' && <span className="badge badge-danger">Ditolak</span>}
                                                {r.status === 'cancelled' && <span className="badge badge-secondary">Dibatalkan</span>}
                                            </td>
                                            <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                                                {r.status === 'pending' ? (
                                                    <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'center' }}>
                                                        <button
                                                            className="btn btn-success"
                                                            style={{ padding: '0.35rem 0.65rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '3px' }}
                                                            onClick={() => handleApproveShiftReq(r.id, 'approved')}
                                                        >
                                                            <Icon name="Check" size={13} inline /> Setujui
                                                        </button>
                                                        <button
                                                            className="btn btn-danger"
                                                            style={{ padding: '0.35rem 0.65rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '3px' }}
                                                            onClick={() => handleApproveShiftReq(r.id, 'rejected')}
                                                        >
                                                            <Icon name="X" size={13} inline /> Tolak
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div style={{ fontSize: '0.78rem', color: 'var(--gray-600)' }}>
                                                        {r.approval_notes ? `Catatan: ${r.approval_notes}` : '-'}
                                                        {r.approved_by_name && <div style={{ fontSize: '0.72rem', color: 'var(--gray-400)' }}>oleh {r.approved_by_name}</div>}
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    function renderOvertimeTab() {
        const statusColors = { pending: 'warning', approved: 'success', rejected: 'danger', completed: 'primary' };
        const statusLabels = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', completed: 'Selesai' };

        return (
            <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                    <div>
                        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--gray-800)' }}>Surat Perintah Lembur (SPL)</h2>
                        <p style={{ fontSize: '0.8rem', color: 'var(--gray-600)' }}>Kelola pengajuan lembur beserta approval</p>
                    </div>
                    <button className="btn btn-primary" onClick={() => {
                        setOtForm({ date: '', shift_id: '', department: '', overtime_start: '', overtime_end: '', estimated_hours: '', reason: '', employee_ids: [] });
                        setOtMode('single');
                        setDualBefore({ start: '', end: '' });
                        setDualAfter({ start: '', end: '' });
                        setEmpPage(1);
                        setShowOvertimeModal(true);
                    }}>+ Ajukan Lembur</button>
                </div>

                {/* Filters */}
                <div className="card" style={{ marginBottom: '1rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Bulan</label>
                            <select className="form-input form-select" value={otFilter.month}
                                onChange={e => setOtFilter(f => ({ ...f, month: e.target.value }))}>
                                {Array.from({ length: 12 }, (_, i) => (
                                    <option key={i + 1} value={i + 1}>{new Date(2024, i).toLocaleDateString('id-ID', { month: 'long' })}</option>
                                ))}
                            </select>
                        </div>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Tahun</label>
                            <input type="number" className="form-input" value={otFilter.year}
                                onChange={e => setOtFilter(f => ({ ...f, year: e.target.value }))} />
                        </div>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Status</label>
                            <select className="form-input form-select" value={otFilter.status}
                                onChange={e => setOtFilter(f => ({ ...f, status: e.target.value }))}>
                                <option value="">Semua</option>
                                <option value="pending">Menunggu</option>
                                <option value="approved">Disetujui</option>
                                <option value="rejected">Ditolak</option>
                                <option value="completed">Selesai</option>
                            </select>
                        </div>
                        <button className="btn btn-primary" style={{ height: '44px' }} onClick={fetchOvertimeRequests}>Filter</button> </div> </div> {/* SPL Cards */} {overtimeRequests.length === 0 ? ( <div className="card" style={{ textAlign:'center', padding: '3rem' }}>
                        <div style={{ fontSize: '3rem', marginBottom: '1rem' }}></div> <p style={{ color:'var(--gray-600)' }}>Belum ada pengajuan lembur untuk periode ini.</p>
                    </div>
                ) : (
                    <div style={{ display: 'grid', gap: '1rem' }}>
                        {overtimeRequests.map(ot => (
                            <div key={ot.id} className="card" style={{ cursor: 'pointer', transition: 'all 0.2s' }}
                                onClick={() => setShowSplDetail(ot)}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                                            <span style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--primary-400)', fontSize: '0.9rem' }}>{ot.spl_number}</span>
                                            <span className={`badge badge-${statusColors[ot.status]}`}>{statusLabels[ot.status]}</span>
                                            {ot.overtime_category && (
                                                <span className={`badge ${ot.overtime_category === 'Lembur Awal' ? 'badge-info' : ot.overtime_category === 'Lembur Akhir' ? 'badge-warning' : 'badge-secondary'}`} style={{ fontSize: '0.75rem' }}>
                                                    {ot.overtime_category === 'Lembur Awal' ? '🌅 Lembur Awal' : ot.overtime_category === 'Lembur Akhir' ? '🌆 Lembur Akhir' : ot.overtime_category}
                                                </span>
                                            )}
                                        </div>
                                        <div style={{ display: 'flex', gap: '1.5rem', fontSize: '0.85rem', color: 'var(--gray-700)', flexWrap: 'wrap' }}>
                                            <span>{formatDate(ot.date)}</span>
                                            <span style={{ fontWeight: 600 }}>{formatTime(ot.overtime_start)} - {formatTime(ot.overtime_end)}</span>
                                            <span><Icon name="Clock" size={14} inline /> {formatOvertimeDuration(ot.estimated_hours)}</span>
                                            {ot.shift_name && <span style={{ color: 'var(--primary-400)' }}>Shift: {ot.shift_name}</span>}
                                            {ot.department && <span>{ot.department}</span>}
                                        </div>
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                        <div style={{ fontSize: '0.8rem', color: 'var(--gray-600)' }}>Karyawan</div>
                                        <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--gray-800)' }}>{ot.employees?.length || 0}</div>
                                    </div>
                                </div>
                                <div style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--gray-600)' }}>
                                    {ot.reason?.substring(0, 100)}{ot.reason?.length > 100 ?'...' : ''}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    // --- TAB 4: CALENDAR ---
    function renderCalendarTab() {
        return (
            <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                    <div>
                        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--gray-800)' }}>Kalender Perusahaan</h2>
                        <p style={{ fontSize: '0.8rem', color: 'var(--gray-600)' }}>Visualisasi jadwal kerja, shift, libur, cuti, dan lembur</p>
                    </div>
                </div>
                
                <div className="card" style={{ marginBottom: '1rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Bulan</label>
                            <select className="form-input form-select" value={calendarFilter.month}
                                onChange={e => setCalendarFilter(f => ({ ...f, month: e.target.value }))}>
                                {Array.from({ length: 12 }, (_, i) => (
                                    <option key={i + 1} value={i + 1}>{new Date(2024, i).toLocaleDateString('id-ID', { month: 'long' })}</option>
                                ))}
                            </select>
                        </div>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Tahun</label>
                            <input type="number" className="form-input" value={calendarFilter.year}
                                onChange={e => setCalendarFilter(f => ({ ...f, year: e.target.value }))} />
                        </div>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label className="form-label">Karyawan</label>
                            <select className="form-input form-select" value={calendarFilter.user_id}
                                onChange={e => setCalendarFilter(f => ({ ...f, user_id: e.target.value }))}>
                                <option value="">Semua Karyawan</option>
                                {employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                            </select>
                        </div>
                        <button className="btn btn-primary" style={{ height: '44px' }} onClick={fetchCalendarEvents}>Filter</button>
                    </div>
                </div>
                <CompanyCalendar
                    events={calendarEvents}
                    date={new Date(calendarFilter.year, calendarFilter.month - 1, 1)}
                    onSelectEvent={(event) => alert(
                        event.title + '\n' + event.start.toLocaleString() + ' - ' + event.end.toLocaleString()
                    )}
                    onNavigate={(date) => {
                        setCalendarFilter(f => ({ ...f, month: date.getMonth() + 1, year: date.getFullYear() }));
                    }}
                />
            </div>
        );
    }

    function renderScheduleModal() {
        if (!showScheduleModal) return null;
        return (
            <div className="modal-overlay">
                <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '760px', maxHeight: '90vh', overflow: 'auto' }}>
                    <div className="modal-header">
                        <h2 className="modal-title">{scheduleForm.id ? 'Edit' : 'Tambah'} Jadwal Kerja</h2>
                        <button className="modal-close" onClick={() => setShowScheduleModal(false)}><Icon name="X" size={16} /></button>
                    </div>

                    <div style={{ padding: '1.5rem' }}>
                        <div className="form-group">
                            <label className="form-label">Nama Jadwal *</label>
                            <input className="form-input" value={scheduleForm.name}
                                onChange={e => setScheduleForm(f => ({ ...f, name: e.target.value }))}
                                placeholder="e.g. Jadwal Normal Kantor, 3 Shift Pabrik" />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                            <PagedChecklist
                                title="Departemen"
                                items={departments}
                                selectedIds={scheduleForm.department_ids}
                                onToggle={(id) => toggleScheduleMaster('department_ids', id)}
                                onSelectAll={() => setScheduleForm(f => ({ ...f, department_ids: departments.map(d => String(d.id)) }))}
                                onClear={() => setScheduleForm(f => ({ ...f, department_ids: [] }))}
                                emptyLabel="Belum ada departemen."
                            />
                            <PagedChecklist
                                title="Jabatan (Opsional)"
                                items={positions}
                                selectedIds={scheduleForm.position_ids}
                                onToggle={(id) => toggleScheduleMaster('position_ids', id)}
                                onSelectAll={() => setScheduleForm(f => ({ ...f, position_ids: positions.map(p => String(p.id)) }))}
                                onClear={() => setScheduleForm(f => ({ ...f, position_ids: [] }))}
                                emptyLabel="Belum ada jabatan."
                            />
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1rem' }}>
                            <div className="form-group">
                                <label className="form-label">Tipe *</label>
                                <select className="form-input form-select" value={scheduleForm.type}
                                    onChange={e => handleTypeChange(e.target.value)}>
                                    <option value="normal">Normal (1 Shift)</option>
                                    <option value="shift">Shift</option>
                                </select>
                            </div>
                            {scheduleForm.type === 'shift' && (
                                <div className="form-group">
                                    <label className="form-label">Jumlah Shift</label>
                                    <select className="form-input form-select" value={scheduleForm.shift_count}
                                        onChange={e => handleShiftCountChange(e.target.value)}>
                                        <option value="2">2 Shift</option>
                                        <option value="3">3 Shift</option>
                                        <option value="4">4 Shift</option>
                                    </select>
                                </div>
                            )}
                            <div className="form-group" style={{ display: 'flex', alignItems: 'center', paddingTop: '1.5rem' }}>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', color: 'var(--gray-700)', fontSize: '0.9rem' }}>
                                    <input type="checkbox" checked={scheduleForm.is_default}
                                        onChange={e => setScheduleForm(f => ({ ...f, is_default: e.target.checked }))} />
                                    Jadikan Default
                                </label>
                            </div>
                        </div>

                        {/* Shifts detail */}
                        <div style={{ margin: '1.5rem 0' }}>
                            <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--gray-800)', marginBottom: '1rem' }}>
                                Detail {scheduleForm.type ==='normal' ? 'Jam Kerja' : 'Shift'}
                            </h3>
                            {scheduleForm.shifts.map((shift, idx) => (
                                <div key={idx} style={{
                                    padding: '1rem', marginBottom: '0.75rem',
                                    background: 'var(--gray-50)', borderRadius: 'var(--radius-md)',
                                    borderLeft: `4px solid ${shift.color || SHIFT_COLORS[idx]}`
                                }}>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '0.75rem' }}>
                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                            <label className="form-label" style={{ fontSize: '0.75rem' }}>Nama Shift</label>
                                            <input className="form-input" value={shift.name}
                                                onChange={e => updateShift(idx, 'name', e.target.value)} style={{ fontSize: '0.85rem' }} />
                                        </div>
                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                            <label className="form-label" style={{ fontSize: '0.75rem' }}>Jam Mulai</label>
                                            <input type="time" className="form-input" value={shift.start_time}
                                                onChange={e => updateShift(idx, 'start_time', e.target.value)} style={{ fontSize: '0.85rem' }} />
                                        </div>
                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                            <label className="form-label" style={{ fontSize: '0.75rem' }}>Jam Selesai</label>
                                            <input type="time" className="form-input" value={shift.end_time}
                                                onChange={e => updateShift(idx, 'end_time', e.target.value)} style={{ fontSize: '0.85rem' }} />
                                        </div>
                                        <div className="form-group" style={{ marginBottom: 0 }}>
                                            <label className="form-label" style={{ fontSize: '0.75rem' }}>Warna</label>
                                            <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                                                {SHIFT_COLORS.map(c => (
                                                    <div key={c} onClick={() => updateShift(idx, 'color', c)}
                                                        style={{
                                                            width: '24px', height: '24px', borderRadius: '50%', background: c, cursor: 'pointer',
                                                            border: shift.color === c ? '3px solid white' : '2px solid transparent',
                                                            transition: 'all 0.15s'
                                                        }} />
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                    <div style={{ marginTop: '0.85rem', paddingTop: '0.75rem', borderTop: '1px dashed rgba(0,0,0,0.08)' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', gap: '0.5rem' }}>
                                            <label className="form-label" style={{ fontSize: '0.75rem', margin: 0 }}>
                                                Istirahat ({(shift.breaks || []).length}/3)
                                            </label>
                                            <button
                                                type="button"
                                                className="btn btn-outline"
                                                disabled={(shift.breaks || []).length >= 3}
                                                onClick={() => addBreak(idx)}
                                                style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
                                            >
                                                <Icon name="Plus" size={12} inline /> Tambah Istirahat
                                            </button>
                                        </div>
                                        {(shift.breaks || []).length === 0 && (
                                            <p style={{ fontSize: '0.75rem', color: 'var(--gray-500)', margin: 0 }}>
                                                Tidak ada istirahat. Tambah sampai 3 kali (mis. Coffee Break 1, Coffee Break 2, ISOMA).
                                            </p>
                                        )}
                                        {(shift.breaks || []).map((brk, bIdx) => (
                                            <div key={bIdx} style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr auto', gap: '0.5rem', marginBottom: '0.5rem', alignItems: 'end' }}>
                                                <div className="form-group" style={{ marginBottom: 0 }}>
                                                    <label className="form-label" style={{ fontSize: '0.7rem' }}>Nama</label>
                                                    <input className="form-input" value={brk.name || ''}
                                                        placeholder={`Istirahat ${bIdx + 1}`}
                                                        onChange={e => updateBreak(idx, bIdx, 'name', e.target.value)}
                                                        style={{ fontSize: '0.85rem' }} />
                                                </div>
                                                <div className="form-group" style={{ marginBottom: 0 }}>
                                                    <label className="form-label" style={{ fontSize: '0.7rem' }}>Mulai</label>
                                                    <input type="time" className="form-input" value={brk.start_time || ''}
                                                        onChange={e => updateBreak(idx, bIdx, 'start_time', e.target.value)}
                                                        style={{ fontSize: '0.85rem' }} />
                                                </div>
                                                <div className="form-group" style={{ marginBottom: 0 }}>
                                                    <label className="form-label" style={{ fontSize: '0.7rem' }}>Selesai</label>
                                                    <input type="time" className="form-input" value={brk.end_time || ''}
                                                        onChange={e => updateBreak(idx, bIdx, 'end_time', e.target.value)}
                                                        style={{ fontSize: '0.85rem' }} />
                                                </div>
                                                <button type="button" className="btn btn-outline" title="Hapus istirahat"
                                                    onClick={() => removeBreak(idx, bIdx)}
                                                    style={{ padding: '0.4rem 0.5rem' }}>
                                                    <Icon name="Trash2" size={14} />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.75rem', cursor: 'pointer', color: 'var(--gray-700)', fontSize: '0.8rem' }}>
                                        <input type="checkbox" checked={shift.is_overnight || false}
                                            onChange={e => updateShift(idx, 'is_overnight', e.target.checked)} />
                                        Shift melewati tengah malam (overnight)
                                    </label>
                                </div>
                            ))}
                            <div style={{ marginTop: '1rem' }}>
                                <label className="form-label" style={{ fontSize: '0.75rem' }}>Preview Timeline 24 Jam</label>
                                <ShiftTimeline shifts={scheduleForm.shifts} />
                            </div>
                        </div>

                        {/* Overtime Rule */}
                        <div style={{ margin: '1.5rem 0', padding: '1rem', background: 'rgba(245,158,11,0.05)', borderRadius: 'var(--radius-md)', border: '1px solid rgba(245,158,11,0.15)' }}>
                            <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--warning-500)', marginBottom: '1rem' }}><Icon name="Clock" size={16} inline /> Aturan Lembur</h3>
                            <p style={{ fontSize: '0.8rem', color: 'var(--gray-600)', marginTop: '-0.5rem', marginBottom: '1rem' }}>
                                Dipakai saat pengaturan lembur tanpa pengajuan aktif. Toleransi, minimal, dan maksimal mengikuti jadwal ini. Lembur sebelum shift tetap melalui pengajuan.
                            </p>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '0.75rem' }}>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label className="form-label" style={{ fontSize: '0.75rem' }}>Tipe Lembur</label>
                                    <select className="form-input form-select" value={scheduleForm.overtime_rule.overtime_type}
                                        onChange={e => setScheduleForm(f => ({ ...f, overtime_rule: { ...f.overtime_rule, overtime_type: e.target.value } }))}>
                                        <option value="immediate">Langsung setelah jam kerja</option>
                                        <option value="after_grace">Setelah toleransi waktu</option>
                                    </select>
                                </div>
                                {scheduleForm.overtime_rule.overtime_type === 'after_grace' && (
                                    <div className="form-group" style={{ marginBottom: 0 }}>
                                        <label className="form-label" style={{ fontSize: '0.75rem' }}>Toleransi (menit)</label>
                                        <input type="number" className="form-input" value={scheduleForm.overtime_rule.grace_period_minutes}
                                            onChange={e => setScheduleForm(f => ({ ...f, overtime_rule: { ...f.overtime_rule, grace_period_minutes: parseInt(e.target.value) || 0 } }))} />
                                    </div>
                                )}
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label className="form-label" style={{ fontSize: '0.75rem' }}>Min. Lembur (menit)</label>
                                    <input type="number" className="form-input" value={scheduleForm.overtime_rule.min_overtime_minutes}
                                        onChange={e => setScheduleForm(f => ({ ...f, overtime_rule: { ...f.overtime_rule, min_overtime_minutes: parseInt(e.target.value) || 0 } }))} />
                                </div>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label className="form-label" style={{ fontSize: '0.75rem' }}>Maks Lembur (jam)</label>
                                    <input type="number" step="0.5" className="form-input" value={scheduleForm.overtime_rule.max_overtime_hours}
                                        onChange={e => setScheduleForm(f => ({ ...f, overtime_rule: { ...f.overtime_rule, max_overtime_hours: parseFloat(e.target.value) || 0 } }))} />
                                </div>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label className="form-label" style={{ fontSize: '0.75rem' }}>Pengali Rate</label>
                                    <input type="number" step="0.1" className="form-input" value={scheduleForm.overtime_rule.rate_multiplier}
                                        onChange={e => setScheduleForm(f => ({ ...f, overtime_rule: { ...f.overtime_rule, rate_multiplier: parseFloat(e.target.value) || 1 } }))} />
                                </div>
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                            <button className="btn btn-outline" onClick={() => setShowScheduleModal(false)}>Batal</button>
                            <button className="btn btn-primary" onClick={saveSchedule} disabled={loading || !scheduleForm.name}>
                                {loading ? 'Menyimpan...' : 'Simpan'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // --- ASSIGNMENT MODAL ---
    function renderAssignModal() {
        if (!showAssignModal) return null;

        const groupedShifts = {};
        allShifts.forEach(s => {
            const key = s.schedule_name + (s.department ? ` (${s.department})` : '');
            if (!groupedShifts[key]) groupedShifts[key] = [];
            groupedShifts[key].push(s);
        });

        return (
            <div className="modal-overlay">
                <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '650px', maxHeight: '90vh', overflow: 'auto' }}>
                    <div className="modal-header">
                        <h2 className="modal-title">Assign Shift Karyawan</h2>
                        <button className="modal-close" onClick={() => setShowAssignModal(false)}><Icon name="X" size={16} /></button>
                    </div>

                    <div style={{ padding: '1.5rem' }}>
                        {/* Mode */}
                        <div className="form-group">
                            <label className="form-label">Mode Penugasan</label>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                                {[{ k: 'daily', l: 'Harian' }, { k: 'range', l: 'Rentang Tanggal' }, { k: 'weekly', l: 'Mingguan' }].map(m => (
                                    <button key={m.k} className={`btn ${assignForm.assign_mode === m.k ? 'btn-primary' : 'btn-outline'}`}
                                        style={{ flex: 1, fontSize: '0.8rem', padding: '0.5rem' }}
                                        onClick={() => setAssignForm(f => ({ ...f, assign_mode: m.k, dates: [], start_date: '', end_date: '' }))}>
                                        <Icon name="Calendar" size={16} inline /> {m.l}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Date inputs */}
                        {assignForm.assign_mode === 'daily' ? (
                            <div className="form-group">
                                <label className="form-label">Pilih Tanggal (bisa lebih dari satu)</label>
                                <input type="date" className="form-input"
                                    onChange={e => {
                                        const d = e.target.value;
                                        if (d && !assignForm.dates.includes(d)) {
                                            setAssignForm(f => ({ ...f, dates: [...f.dates, d].sort() }));
                                        }
                                    }} />
                                {assignForm.dates.length > 0 && (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.5rem' }}>
                                        {assignForm.dates.map(d => (
                                            <span key={d} className="badge badge-primary" style={{ cursor: 'pointer', padding: '0.3rem 0.6rem' }}
                                                onClick={() => setAssignForm(f => ({ ...f, dates: f.dates.filter(x => x !== d) }))}>
                                                {formatDate(d)} </span> ))} </div> )} </div> ) : ( <div style={{ display:'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                                <div className="form-group">
                                    <label className="form-label">Tanggal Mulai</label>
                                    <input type="date" className="form-input" value={assignForm.start_date}
                                        onChange={e => setAssignForm(f => ({ ...f, start_date: e.target.value }))} />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Tanggal Akhir</label>
                                    <input type="date" className="form-input" value={assignForm.end_date}
                                        onChange={e => setAssignForm(f => ({ ...f, end_date: e.target.value }))} />
                                </div>
                            </div>
                        )}

                        {/* Shift selection */}
                        <div className="form-group">
                            <label className="form-label">Pilih Shift *</label>
                            <select className="form-input form-select" value={assignForm.shift_id}
                                onChange={e => setAssignForm(f => ({ ...f, shift_id: e.target.value }))}>
                                <option value="">-- Pilih Shift --</option>
                                {Object.entries(groupedShifts).map(([group, shifts]) => (
                                    <optgroup key={group} label={group}>
                                        {shifts.map(s => (
                                            <option key={s.id} value={s.id}>
                                                {s.name} ({formatTime(s.start_time)} - {formatTime(s.end_time)})
                                            </option>
                                        ))}
                                    </optgroup>
                                ))}
                            </select>
                        </div>

                        {/* Employee pagination */}
                        {(() => {
                            const shiftEmployees = employees.filter(emp => emp.uses_shift === true);
                            const empTotalPages = Math.max(1, Math.ceil(shiftEmployees.length / EMP_PAGE_SIZE));
                            const empPageSafe = Math.min(empPage, empTotalPages);
                            const pagedEmployees = shiftEmployees.slice((empPageSafe - 1) * EMP_PAGE_SIZE, empPageSafe * EMP_PAGE_SIZE);
                            return (
                        <div className="form-group">
                            <label className="form-label">Pilih Karyawan * ({assignForm.user_ids.length} dipilih)</label>
                            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                                <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                                    onClick={() => setAssignForm(f => ({ ...f, user_ids: shiftEmployees.map(e => e.id) }))}>Pilih Semua</button>
                                <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                                    onClick={() => setAssignForm(f => ({ ...f, user_ids: [] }))}>Hapus Semua</button>
                            </div>
                            <div style={{ border: '1px solid var(--gray-200)', borderRadius: 'var(--radius-md)', padding: '0.5rem' }}>
                                {pagedEmployees.map(emp => (
                                    <label key={emp.id} style={{
                                        display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.4rem 0.5rem',
                                        cursor: 'pointer', borderRadius: 'var(--radius-sm)', color: 'var(--gray-900)', fontSize: '0.85rem',
                                        background: assignForm.user_ids.includes(emp.id) ? 'rgba(59,130,246,0.15)' : 'transparent',
                                        transition: 'background 0.15s'
                                    }}>
                                        <input type="checkbox" checked={assignForm.user_ids.includes(emp.id)}
                                            onChange={() => toggleEmployeeSelection(emp.id, assignForm.user_ids, setAssignForm, 'user_ids')} />
                                        <span style={{ fontWeight: 600, color: 'var(--gray-900)' }}>
                                            {emp.name}{emp.employee_id ? ` (${emp.employee_id})` : ''}
                                        </span>
                                        {emp.department && <span style={{ fontSize: '0.7rem', color: 'var(--gray-600)', marginLeft: 'auto' }}>{emp.department}</span>}
                                    </label>
                                ))}
                                {shiftEmployees.length === 0 && (
                                    <p style={{ margin: 0, padding: '0.5rem', fontSize: '0.85rem', color: 'var(--gray-600)' }}>Tidak ada karyawan kena shift.</p>
                                )}
                            </div>
                            {shiftEmployees.length > EMP_PAGE_SIZE && (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '0.6rem', gap: '0.5rem' }}>
                                    <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.7rem' }}
                                        disabled={empPageSafe <= 1}
                                        onClick={() => setEmpPage(p => Math.max(1, p - 1))}>
                                        Sebelumnya
                                    </button>
                                    <span style={{ fontSize: '0.8rem', color: 'var(--gray-700)', fontWeight: 600 }}>
                                        Halaman {empPageSafe} dari {empTotalPages}
                                    </span>
                                    <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.7rem' }}
                                        disabled={empPageSafe >= empTotalPages}
                                        onClick={() => setEmpPage(p => Math.min(empTotalPages, p + 1))}>
                                        Selanjutnya
                                    </button>
                                </div>
                            )}
                        </div>
                            );
                        })()}

                        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                            <button className="btn btn-outline" onClick={() => setShowAssignModal(false)}>Batal</button>
                            <button className="btn btn-primary" onClick={saveAssignment} disabled={loading}>
                                {loading ? 'Menyimpan...' : 'Simpan Penugasan'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // --- OVERTIME REQUEST MODAL ---
    function renderOvertimeModal() {
        if (!showOvertimeModal) return null;

        const groupedShifts = {};
        allShifts.forEach(s => {
            const key = s.schedule_name + (s.department ? ` (${s.department})` : '');
            if (!groupedShifts[key]) groupedShifts[key] = [];
            groupedShifts[key].push(s);
        });

        const selectedShift = otForm.shift_id ? allShifts.find(s => String(s.id) === String(otForm.shift_id)) : null;
        const isOverlap = selectedShift ? checkShiftOvertimeOverlap(otForm.overtime_start, otForm.overtime_end, selectedShift.start_time, selectedShift.end_time) : false;
        const currentCategory = selectedShift ? getOvertimeCategory(otForm.overtime_start, otForm.overtime_end, selectedShift.start_time, selectedShift.end_time) : (otForm.overtime_start && otForm.overtime_end ? 'Lembur Bebas' : '');

        function applyBeforeShift(hours) {
            if (!selectedShift) return;
            const end = selectedShift.start_time.substring(0, 5);
            const start = adjustTime(end, -hours);
            setOtForm(f => ({ ...f, overtime_start: start, overtime_end: end }));
        }

        function applyAfterShift(hours) {
            if (!selectedShift) return;
            const start = selectedShift.end_time.substring(0, 5);
            const end = adjustTime(start, hours);
            setOtForm(f => ({ ...f, overtime_start: start, overtime_end: end }));
        }

        const isDualBeforeOverlap = selectedShift && dualBefore.start && dualBefore.end
            ? checkShiftOvertimeOverlap(dualBefore.start, dualBefore.end, selectedShift.start_time, selectedShift.end_time)
            : false;
        const isDualAfterOverlap = selectedShift && dualAfter.start && dualAfter.end
            ? checkShiftOvertimeOverlap(dualAfter.start, dualAfter.end, selectedShift.start_time, selectedShift.end_time)
            : false;

        const dualBeforeHours = calcHours(dualBefore.start, dualBefore.end);
        const dualAfterHours = calcHours(dualAfter.start, dualAfter.end);
        const totalDualHours = overtimeCalcUnit === 'per_minute'
            ? Math.round((dualBeforeHours + dualAfterHours) * 10000) / 10000
            : Math.round((dualBeforeHours + dualAfterHours) * 10) / 10;

        function applyDualBefore(hours) {
            if (!selectedShift) return;
            const end = selectedShift.start_time.substring(0, 5);
            const start = adjustTime(end, -hours);
            setDualBefore({ start, end });
        }

        function applyDualAfter(hours) {
            if (!selectedShift) return;
            const start = selectedShift.end_time.substring(0, 5);
            const end = adjustTime(start, hours);
            setDualAfter({ start, end });
        }

        function applyDualCombo(beforeH, afterH) {
            if (!selectedShift) return;
            setOtMode('dual');
            const beforeEnd = selectedShift.start_time.substring(0, 5);
            const beforeStart = adjustTime(beforeEnd, -beforeH);
            setDualBefore({ start: beforeStart, end: beforeEnd });

            const afterStart = selectedShift.end_time.substring(0, 5);
            const afterEnd = adjustTime(afterStart, afterH);
            setDualAfter({ start: afterStart, end: afterEnd });
        }

        return (
            <div className="modal-overlay">
                <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '650px', maxHeight: '90vh', overflow: 'auto' }}>
                    <div className="modal-header">
                        <h2 className="modal-title">Pengajuan Lembur (SPL)</h2>
                        <button className="modal-close" onClick={() => setShowOvertimeModal(false)}><Icon name="X" size={16} /></button>
                    </div>
                    <div style={{ padding: '1.5rem' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                            <div className="form-group">
                                <label className="form-label">Tanggal Lembur *</label>
                                <input type="date" className="form-input" value={otForm.date}
                                    onChange={e => setOtForm(f => ({ ...f, date: e.target.value }))} />
                            </div>
                            <div className="form-group">
                                <label className="form-label">Departemen</label>
                                <select className="form-input form-select" value={otForm.department}
                                    onChange={e => {
                                        setOtForm(f => ({ ...f, department: e.target.value }));
                                        fetchEmployees(e.target.value);
                                    }}>
                                    <option value="">Semua</option>
                                    {departments.map(d => <option key={d.id || d.name} value={d.name}>{d.name}</option>)}
                                </select>
                            </div>
                        </div>

                        <div className="form-group">
                            <label className="form-label">Shift Terkait (Opsional)</label>
                            <select className="form-input form-select" value={otForm.shift_id}
                                onChange={e => setOtForm(f => ({ ...f, shift_id: e.target.value }))}>
                                <option value="">-- Pilih Shift untuk Deteksi Otomatis & Shortcut --</option>
                                {Object.entries(groupedShifts).map(([group, shifts]) => (
                                    <optgroup key={group} label={group}>
                                        {shifts.map(s => (
                                            <option key={s.id} value={s.id}>{s.name} ({formatTime(s.start_time)} - {formatTime(s.end_time)})</option>
                                        ))}
                                    </optgroup>
                                ))}
                            </select>
                        </div>

                        {/* Mode Toggle when shift is selected */}
                        {selectedShift && (
                            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.85rem' }}>
                                <button
                                    type="button"
                                    className={`btn ${otMode === 'single' ? 'btn-primary' : 'btn-outline'}`}
                                    style={{ flex: 1, fontSize: '0.8rem', padding: '0.45rem 0.6rem' }}
                                    onClick={() => setOtMode('single')}
                                >
                                    1 Sesi (Sebelum ATAU Sesudah)
                                </button>
                                <button
                                    type="button"
                                    className={`btn ${otMode === 'dual' ? 'btn-primary' : 'btn-outline'}`}
                                    style={{ flex: 1, fontSize: '0.8rem', padding: '0.45rem 0.6rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem' }}
                                    onClick={() => {
                                        setOtMode('dual');
                                        if (!dualBefore.start) {
                                            const bEnd = selectedShift.start_time.substring(0, 5);
                                            const bStart = adjustTime(bEnd, -1);
                                            setDualBefore({ start: bStart, end: bEnd });
                                        }
                                        if (!dualAfter.start) {
                                            const aStart = selectedShift.end_time.substring(0, 5);
                                            const aEnd = adjustTime(aStart, 1);
                                            setDualAfter({ start: aStart, end: aEnd });
                                        }
                                    }}
                                >
                                    <Icon name="Zap" size={14} inline /> ⚡ 2 Sesi Sekaligus (Sebelum & Sesudah Shift)
                                </button>
                            </div>
                        )}

                        {/* MODE 1: SINGLE SESSION */}
                        {otMode === 'single' && (
                            <>
                                {/* Shortcut Buttons for Overtime Time */}
                                {selectedShift && (
                                    <div style={{
                                        background: 'rgba(59, 130, 246, 0.08)',
                                        border: '1px solid rgba(59, 130, 246, 0.25)',
                                        borderRadius: 'var(--radius-md)',
                                        padding: '0.75rem',
                                        marginBottom: '0.85rem'
                                    }}>
                                        <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--primary-400)', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.35rem' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                                <Icon name="Zap" size={14} inline /> Shortcut Pengisian Jam Lembur ({selectedShift.name}: {formatTime(selectedShift.start_time)} - {formatTime(selectedShift.end_time)})
                                            </div>
                                            <button type="button" className="btn btn-outline" style={{ fontSize: '0.72rem', padding: '0.15rem 0.45rem', borderColor: 'var(--primary-400)', color: 'var(--primary-400)' }}
                                                onClick={() => {
                                                    setOtMode('dual');
                                                    applyDualCombo(1, 1);
                                                }}>
                                                ⚡ Ajukan Sebelum & Sesudah Sekaligus?
                                            </button>
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                                                <span style={{ fontSize: '0.75rem', color: '#06b6d4', fontWeight: 600 }}>🌅 Sebelum Shift:</span>
                                                <button type="button" className="btn btn-outline" style={{ fontSize: '0.72rem', padding: '0.2rem 0.5rem', borderColor: '#06b6d4', color: '#06b6d4' }}
                                                    onClick={() => applyBeforeShift(1)}>
                                                    1 Jam ({adjustTime(selectedShift.start_time, -1)} - {formatTime(selectedShift.start_time)})
                                                </button>
                                                <button type="button" className="btn btn-outline" style={{ fontSize: '0.72rem', padding: '0.2rem 0.5rem', borderColor: '#06b6d4', color: '#06b6d4' }}
                                                    onClick={() => applyBeforeShift(2)}>
                                                    2 Jam ({adjustTime(selectedShift.start_time, -2)} - {formatTime(selectedShift.start_time)})
                                                </button>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                                                <span style={{ fontSize: '0.75rem', color: '#f59e0b', fontWeight: 600 }}>🌆 Sesudah Shift:</span>
                                                <button type="button" className="btn btn-outline" style={{ fontSize: '0.72rem', padding: '0.2rem 0.5rem', borderColor: '#f59e0b', color: '#f59e0b' }}
                                                    onClick={() => applyAfterShift(1)}>
                                                    1 Jam ({formatTime(selectedShift.end_time)} - {adjustTime(selectedShift.end_time, 1)})
                                                </button>
                                                <button type="button" className="btn btn-outline" style={{ fontSize: '0.72rem', padding: '0.2rem 0.5rem', borderColor: '#f59e0b', color: '#f59e0b' }}
                                                    onClick={() => applyAfterShift(2)}>
                                                    2 Jam ({formatTime(selectedShift.end_time)} - {adjustTime(selectedShift.end_time, 2)})
                                                </button>
                                                <button type="button" className="btn btn-outline" style={{ fontSize: '0.72rem', padding: '0.2rem 0.5rem', borderColor: '#f59e0b', color: '#f59e0b' }}
                                                    onClick={() => applyAfterShift(3)}>
                                                    3 Jam ({formatTime(selectedShift.end_time)} - {adjustTime(selectedShift.end_time, 3)})
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
                                    <div className="form-group">
                                        <label className="form-label">Jam Mulai *</label>
                                        <input type="time" className="form-input" value={otForm.overtime_start}
                                            onChange={e => setOtForm(f => ({ ...f, overtime_start: e.target.value }))} />
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Jam Selesai *</label>
                                        <input type="time" className="form-input" value={otForm.overtime_end}
                                            onChange={e => setOtForm(f => ({ ...f, overtime_end: e.target.value }))} />
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Estimasi (jam)</label>
                                        <input type="text" className="form-input" readOnly value={formatOvertimeEstimate(otForm.overtime_start, otForm.overtime_end, overtimeCalcUnit)} style={{ background: 'rgba(255,255,255,0.02)' }} />
                                    </div>
                                </div>

                                {/* Overlap Error Warning Alert */}
                                {isOverlap && (
                                    <div className="alert alert-danger mb-3" style={{ fontSize: '0.82rem', padding: '0.6rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                        <Icon name="AlertTriangle" size={16} inline />
                                        <span><strong>Peringatan Jam Lembur:</strong> Jam lembur bertabrakan dengan jam kerja reguler shift <strong>{selectedShift.name}</strong> ({formatTime(selectedShift.start_time)} - {formatTime(selectedShift.end_time)}). Lembur harus dilakukan sebelum shift dimulai atau setelah shift selesai.</span>
                                    </div>
                                )}

                                {/* Category detection badge preview */}
                                {!isOverlap && otForm.overtime_start && otForm.overtime_end && (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem', fontSize: '0.82rem' }}>
                                        <span style={{ color: 'var(--gray-400)' }}>Kategori Lembur:</span>
                                        <span className={`badge ${currentCategory === 'Lembur Awal' ? 'badge-info' : currentCategory === 'Lembur Akhir' ? 'badge-warning' : 'badge-secondary'}`}>
                                            {currentCategory === 'Lembur Awal' ? '🌅 Lembur Awal (Sebelum Masuk Shift)' : currentCategory === 'Lembur Akhir' ? '🌆 Lembur Akhir (Setelah Pulang Shift)' : 'Lembur Bebas'}
                                        </span>
                                    </div>
                                )}
                            </>
                        )}

                        {/* MODE 2: DUAL SESSIONS (SEBELUM & SESUDAH SHIFT SEKALIGUS) */}
                        {otMode === 'dual' && selectedShift && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '0.85rem' }}>
                                {/* Combo Shortcuts */}
                                <div style={{
                                    background: 'rgba(59, 130, 246, 0.08)',
                                    border: '1px dashed rgba(59, 130, 246, 0.4)',
                                    borderRadius: 'var(--radius-md)',
                                    padding: '0.75rem'
                                }}>
                                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--primary-400)', marginBottom: '0.45rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                        <Icon name="Zap" size={14} inline /> Shortcut Paket Lembur (Sebelum + Sesudah Shift)
                                    </div>
                                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                                        <button type="button" className="btn btn-outline" style={{ fontSize: '0.73rem', padding: '0.25rem 0.55rem' }}
                                            onClick={() => applyDualCombo(1, 1)}>
                                            ⚡ 1j Sblm + 1j Ssdh (Total 2 Jam)
                                        </button>
                                        <button type="button" className="btn btn-outline" style={{ fontSize: '0.73rem', padding: '0.25rem 0.55rem' }}
                                            onClick={() => applyDualCombo(1, 2)}>
                                            ⚡ 1j Sblm + 2j Ssdh (Total 3 Jam)
                                        </button>
                                        <button type="button" className="btn btn-outline" style={{ fontSize: '0.73rem', padding: '0.25rem 0.55rem' }}
                                            onClick={() => applyDualCombo(2, 2)}>
                                            ⚡ 2j Sblm + 2j Ssdh (Total 4 Jam)
                                        </button>
                                        <button type="button" className="btn btn-outline" style={{ fontSize: '0.73rem', padding: '0.25rem 0.55rem' }}
                                            onClick={() => applyDualCombo(2, 3)}>
                                            ⚡ 2j Sblm + 3j Ssdh (Total 5 Jam)
                                        </button>
                                    </div>
                                </div>

                                {/* Sesi 1: Sebelum Shift */}
                                <div style={{
                                    background: 'rgba(6, 182, 212, 0.06)',
                                    border: '1px solid rgba(6, 182, 212, 0.3)',
                                    borderRadius: 'var(--radius-md)',
                                    padding: '0.75rem'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.3rem' }}>
                                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#06b6d4', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                            🌅 Sesi 1: Lembur Awal (Sebelum Shift: masuk jam {formatTime(selectedShift.start_time)})
                                        </span>
                                        <div style={{ display: 'flex', gap: '0.3rem' }}>
                                            <button type="button" className="btn btn-outline" style={{ fontSize: '0.7rem', padding: '0.15rem 0.4rem', borderColor: '#06b6d4', color: '#06b6d4' }}
                                                onClick={() => applyDualBefore(1)}>1 Jam</button>
                                            <button type="button" className="btn btn-outline" style={{ fontSize: '0.7rem', padding: '0.15rem 0.4rem', borderColor: '#06b6d4', color: '#06b6d4' }}
                                                onClick={() => applyDualBefore(2)}>2 Jam</button>
                                        </div>
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem' }}>
                                        <div>
                                            <label className="form-label" style={{ fontSize: '0.72rem' }}>Jam Mulai</label>
                                            <input type="time" className="form-input" value={dualBefore.start}
                                                onChange={e => setDualBefore(d => ({ ...d, start: e.target.value }))} />
                                        </div>
                                        <div>
                                            <label className="form-label" style={{ fontSize: '0.72rem' }}>Jam Selesai</label>
                                            <input type="time" className="form-input" value={dualBefore.end}
                                                onChange={e => setDualBefore(d => ({ ...d, end: e.target.value }))} />
                                        </div>
                                        <div>
                                            <label className="form-label" style={{ fontSize: '0.72rem' }}>Estimasi</label>
                                            <input type="text" className="form-input" readOnly value={formatOvertimeEstimate(dualBefore.start, dualBefore.end, overtimeCalcUnit)} style={{ background: 'rgba(255,255,255,0.02)' }} />
                                        </div>
                                    </div>
                                    {isDualBeforeOverlap && (
                                        <div style={{ color: 'var(--danger-500)', fontSize: '0.75rem', marginTop: '0.4rem' }}>
                                            ⚠️ Jam sesi 1 bertabrakan dengan shift ({formatTime(selectedShift.start_time)} - {formatTime(selectedShift.end_time)})
                                        </div>
                                    )}
                                </div>

                                {/* Sesi 2: Sesudah Shift */}
                                <div style={{
                                    background: 'rgba(245, 158, 11, 0.06)',
                                    border: '1px solid rgba(245, 158, 11, 0.3)',
                                    borderRadius: 'var(--radius-md)',
                                    padding: '0.75rem'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.3rem' }}>
                                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#f59e0b', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                            🌆 Sesi 2: Lembur Akhir (Sesudah Shift: pulang jam {formatTime(selectedShift.end_time)})
                                        </span>
                                        <div style={{ display: 'flex', gap: '0.3rem' }}>
                                            <button type="button" className="btn btn-outline" style={{ fontSize: '0.7rem', padding: '0.15rem 0.4rem', borderColor: '#f59e0b', color: '#f59e0b' }}
                                                onClick={() => applyDualAfter(1)}>1 Jam</button>
                                            <button type="button" className="btn btn-outline" style={{ fontSize: '0.7rem', padding: '0.15rem 0.4rem', borderColor: '#f59e0b', color: '#f59e0b' }}
                                                onClick={() => applyDualAfter(2)}>2 Jam</button>
                                            <button type="button" className="btn btn-outline" style={{ fontSize: '0.7rem', padding: '0.15rem 0.4rem', borderColor: '#f59e0b', color: '#f59e0b' }}
                                                onClick={() => applyDualAfter(3)}>3 Jam</button>
                                        </div>
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem' }}>
                                        <div>
                                            <label className="form-label" style={{ fontSize: '0.72rem' }}>Jam Mulai</label>
                                            <input type="time" className="form-input" value={dualAfter.start}
                                                onChange={e => setDualAfter(d => ({ ...d, start: e.target.value }))} />
                                        </div>
                                        <div>
                                            <label className="form-label" style={{ fontSize: '0.72rem' }}>Jam Selesai</label>
                                            <input type="time" className="form-input" value={dualAfter.end}
                                                onChange={e => setDualAfter(d => ({ ...d, end: e.target.value }))} />
                                        </div>
                                        <div>
                                            <label className="form-label" style={{ fontSize: '0.72rem' }}>Estimasi</label>
                                            <input type="text" className="form-input" readOnly value={formatOvertimeEstimate(dualAfter.start, dualAfter.end, overtimeCalcUnit)} style={{ background: 'rgba(255,255,255,0.02)' }} />
                                        </div>
                                    </div>
                                    {isDualAfterOverlap && (
                                        <div style={{ color: 'var(--danger-500)', fontSize: '0.75rem', marginTop: '0.4rem' }}>
                                            ⚠️ Jam sesi 2 bertabrakan dengan shift ({formatTime(selectedShift.start_time)} - {formatTime(selectedShift.end_time)})
                                        </div>
                                    )}
                                </div>

                                {/* Combined Summary Alert */}
                                <div style={{
                                    background: 'rgba(59, 130, 246, 0.12)',
                                    border: '1px solid rgba(59, 130, 246, 0.4)',
                                    borderRadius: 'var(--radius-md)',
                                    padding: '0.6rem 0.75rem',
                                    fontSize: '0.8rem',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '0.2rem'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <span style={{ fontWeight: 600, color: 'var(--primary-300)' }}>Total Estimasi Lembur:</span>
                                        <span style={{ fontWeight: 700, fontSize: '0.95rem', color: '#fff' }}>{formatOvertimeDuration(totalDualHours)} ({formatOvertimeDuration(dualBeforeHours)} + {formatOvertimeDuration(dualAfterHours)})</span>
                                    </div>
                                    <div style={{ fontSize: '0.72rem', color: 'var(--gray-400)' }}>
                                        ℹ️ Kedua sesi lembur akan diajukan bersamaan dan otomatis menerbitkan 2 nomor SPL resmi yang berbeda.
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="form-group">
                            <label className="form-label">Alasan Lembur *</label>
                            <textarea className="form-input" rows={3} value={otForm.reason}
                                onChange={e => setOtForm(f => ({ ...f, reason: e.target.value }))}
                                placeholder="Jelaskan alasan dan pekerjaan lembur..." />
                        </div>

                        {/* Employee pagination */}
                        {(() => {
                            const empTotalPages = Math.max(1, Math.ceil(employees.length / EMP_PAGE_SIZE));
                            const empPageSafe = Math.min(empPage, empTotalPages);
                            const pagedEmployees = employees.slice((empPageSafe - 1) * EMP_PAGE_SIZE, empPageSafe * EMP_PAGE_SIZE);
                            return (
                        <div className="form-group">
                            <label className="form-label">Karyawan Lembur * ({otForm.employee_ids.length} dipilih)</label>
                            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                                <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                                    onClick={() => setOtForm(f => ({ ...f, employee_ids: employees.map(e => e.id) }))}>Pilih Semua</button>
                                <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }}
                                    onClick={() => setOtForm(f => ({ ...f, employee_ids: [] }))}>Hapus Semua</button>
                            </div>
                            <div style={{ border: '1px solid var(--gray-200)', borderRadius: 'var(--radius-md)', padding: '0.5rem' }}>
                                {pagedEmployees.map(emp => (
                                    <label key={emp.id} style={{
                                        display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.4rem 0.5rem',
                                        cursor: 'pointer', borderRadius: 'var(--radius-sm)', color: 'var(--gray-900)', fontSize: '0.85rem',
                                        background: otForm.employee_ids.includes(emp.id) ? 'rgba(59,130,246,0.15)' : 'transparent',
                                    }}>
                                        <input type="checkbox" checked={otForm.employee_ids.includes(emp.id)}
                                            onChange={() => toggleEmployeeSelection(emp.id, otForm.employee_ids, setOtForm, 'employee_ids')} />
                                        <span style={{ fontWeight: 600, color: 'var(--gray-900)' }}>
                                            {emp.name}{emp.employee_id ? ` (${emp.employee_id})` : ''}
                                        </span>
                                    </label>
                                ))}
                                {employees.length === 0 && (
                                    <p style={{ margin: 0, padding: '0.5rem', fontSize: '0.85rem', color: 'var(--gray-600)' }}>Tidak ada karyawan.</p>
                                )}
                            </div>
                            {employees.length > EMP_PAGE_SIZE && (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '0.6rem', gap: '0.5rem' }}>
                                    <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.7rem' }}
                                        disabled={empPageSafe <= 1}
                                        onClick={() => setEmpPage(p => Math.max(1, p - 1))}>
                                        Sebelumnya
                                    </button>
                                    <span style={{ fontSize: '0.8rem', color: 'var(--gray-700)', fontWeight: 600 }}>
                                        Halaman {empPageSafe} dari {empTotalPages}
                                    </span>
                                    <button type="button" className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '0.3rem 0.7rem' }}
                                        disabled={empPageSafe >= empTotalPages}
                                        onClick={() => setEmpPage(p => Math.min(empTotalPages, p + 1))}>
                                        Selanjutnya
                                    </button>
                                </div>
                            )}
                        </div>
                            );
                        })()}

                        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '1.5rem' }}>
                            <button className="btn btn-outline" onClick={() => setShowOvertimeModal(false)}>Batal</button>
                            <button className="btn btn-primary" onClick={saveOvertimeRequest}
                                disabled={
                                    loading || !otForm.date || !otForm.reason || !otForm.employee_ids.length ||
                                    (otMode === 'dual'
                                        ? (!dualBefore.start || !dualBefore.end || !dualAfter.start || !dualAfter.end || isDualBeforeOverlap || isDualAfterOverlap)
                                        : (!otForm.overtime_start || !otForm.overtime_end || isOverlap)
                                    )
                                }>
                                {loading ? 'Menyimpan...' : (otMode === 'dual' ? 'Ajukan 2 SPL Sekaligus' : 'Ajukan Lembur')}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // --- SPL DETAIL MODAL ---
    function renderSplDetailModal() {
        if (!showSplDetail) return null;
        const ot = showSplDetail;
        const statusColors = { pending: 'warning', approved: 'success', rejected: 'danger', completed: 'primary' };
        const statusLabels = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', completed: 'Selesai' };

        return (
            <div className="modal-overlay">
                <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '650px', maxHeight: '90vh', overflow: 'auto' }}>
                    <div className="modal-header">
                        <h2 className="modal-title">Detail SPL</h2>
                        <button className="modal-close" onClick={() => setShowSplDetail(null)}><Icon name="X" size={16} /></button>
                    </div>

                    <div style={{ padding: '1.5rem' }}>
                        {/* SPL Header */}
                        <div style={{ textAlign: 'center', marginBottom: '1.5rem', padding: '1.5rem', background: 'rgba(255,255,255,0.03)', borderRadius: 'var(--radius-lg)' }}>
                            <div style={{ fontSize: '0.8rem', color: 'var(--gray-600)', marginBottom: '0.25rem' }}>SURAT PERINTAH LEMBUR</div>
                            <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--primary-400)', fontFamily: 'monospace' }}>{ot.spl_number}</div>
                            <span className={`badge badge-${statusColors[ot.status]}`} style={{ marginTop: '0.5rem' }}>
                                {statusLabels[ot.status]}
                            </span>
                        </div>

                        {/* Info Grid */}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.5rem' }}>
                            <div>
                                <span style={{ fontSize: '0.75rem', color: 'var(--gray-600)' }}>Tanggal</span>
                                <div style={{ fontWeight: 600, color: 'var(--gray-800)' }}>{formatDate(ot.date)}</div>
                            </div>
                            <div>
                                <span style={{ fontSize: '0.75rem', color: 'var(--gray-600)' }}>Jam Lembur</span>
                                <div style={{ fontWeight: 600, color: 'var(--gray-800)', fontFamily: 'monospace' }}>
                                    {formatTime(ot.overtime_start)} - {formatTime(ot.overtime_end)} ({formatOvertimeDuration(ot.estimated_hours)})
                                </div>
                                {ot.overtime_category && (
                                    <div style={{ marginTop: '0.25rem' }}>
                                        <span className={`badge ${ot.overtime_category === 'Lembur Awal' ? 'badge-info' : ot.overtime_category === 'Lembur Akhir' ? 'badge-warning' : 'badge-secondary'}`} style={{ fontSize: '0.7rem' }}>
                                            {ot.overtime_category === 'Lembur Awal' ? '🌅 Lembur Awal' : ot.overtime_category === 'Lembur Akhir' ? '🌆 Lembur Akhir' : ot.overtime_category}
                                        </span>
                                    </div>
                                )}
                            </div>
                            {ot.department && (
                                <div>
                                    <span style={{ fontSize: '0.75rem', color: 'var(--gray-600)' }}>Departemen</span>
                                    <div style={{ fontWeight: 600, color: 'var(--gray-800)' }}>{ot.department}</div>
                                </div>
                            )}
                            <div>
                                <span style={{ fontSize: '0.75rem', color: 'var(--gray-600)' }}>Diajukan Oleh</span>
                                <div style={{ fontWeight: 600, color: 'var(--gray-800)' }}>{ot.requested_by_name || '-'}</div>
                            </div>
                            {ot.approved_by_name && (
                                <div>
                                    <span style={{ fontSize: '0.75rem', color: 'var(--gray-600)' }}>Disetujui Oleh</span>
                                    <div style={{ fontWeight: 600, color: 'var(--gray-800)' }}>{ot.approved_by_name}</div>
                                </div>
                            )}
                        </div>

                        {/* Reason */}
                        <div style={{ marginBottom: '1.5rem' }}>
                            <span style={{ fontSize: '0.75rem', color: 'var(--gray-600)' }}>Alasan</span>
                            <div style={{ padding: '0.75rem', background: 'rgba(255,255,255,0.03)', borderRadius: 'var(--radius-md)', color: 'var(--gray-200)', fontSize: '0.9rem', marginTop: '0.25rem' }}>
                                {ot.reason}
                            </div>
                        </div>

                        {/* Employees */}
                        <div style={{ marginBottom: '1.5rem' }}>
                            <h3 style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--gray-800)', marginBottom: '0.75rem' }}>
                                Karyawan ({ot.employees?.length || 0})
                            </h3>
                            <div className="table-container">
                                <table className="table">
                                    <thead>
                                        <tr>
                                            <th>Nama</th>
                                            <th>ID</th>
                                            <th>Jam Aktual</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {ot.employees?.map((emp, i) => (
                                            <tr key={i}>
                                                <td style={{ fontWeight: 600, color: 'var(--gray-800)' }}>{emp.user_name}</td>
                                                <td>{emp.employee_id}</td>
                                                <td>{emp.actual_hours ? formatOvertimeDuration(emp.actual_hours) : '-'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Admin notes */}
                        {ot.admin_notes && (
                            <div style={{ marginBottom: '1.5rem', padding: '0.75rem', background: 'rgba(59,130,246,0.1)', borderRadius: 'var(--radius-md)', fontSize: '0.85rem' }}>
                                <span style={{ fontWeight: 600, color: 'var(--primary-400)' }}>Catatan Admin:</span> {ot.admin_notes}
                            </div>
                        )}

                        {/* Action buttons */}
                        {ot.status === 'pending' && (user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'superadmin') && (
                            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '1rem' }}>
                                <button className="btn btn-danger" onClick={() => {
                                    const notes = prompt('Catatan penolakan (opsional):');
                                    updateOtStatus(ot.id, 'rejected', notes);
                                }}>Tolak</button>
                                <button className="btn btn-success" onClick={() => {
                                    const notes = prompt('Catatan approval (opsional):');
                                    updateOtStatus(ot.id, 'approved', notes);
                                }}>Setujui</button>
                            </div>
                        )}
                        {ot.status === 'approved' && (user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'superadmin') && (
                            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '1rem' }}>
                                <button className="btn btn-primary" onClick={() => updateOtStatus(ot.id, 'completed')}>
                                    Tandai Selesai
                                </button>
                            </div>
                        )}
                        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '0.75rem' }}>
                            <button className="btn btn-danger" style={{ fontSize: '0.8rem' }} onClick={() => { deleteOtRequest(ot.id); setShowSplDetail(null); }}>Hapus SPL</button>
                            <button className="btn btn-outline" onClick={() => setShowSplDetail(null)}>Tutup</button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    function renderEditAssignModal() {
        if (!showEditAssignModal) return null;
        const groupedShifts = {};
        allShifts.forEach(s => {
            const key = s.schedule_name + (s.department ? ` (${s.department})` : '');
            if (!groupedShifts[key]) groupedShifts[key] = [];
            groupedShifts[key].push(s);
        });

        return (
            <div className="modal-overlay">
                <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '400px' }}>
                    <div className="modal-header">
                        <h2 className="modal-title">Edit Penugasan Shift</h2>
                        <button className="modal-close" onClick={() => setShowEditAssignModal(false)}><Icon name="X" size={16} /></button>
                    </div>
                    <div style={{ padding: '1.5rem' }}>
                        <div className="form-group">
                            <label className="form-label">Karyawan</label>
                            <input className="form-input" disabled value={editAssignForm.user_name} style={{ background: 'rgba(255,255,255,0.02)' }} />
                        </div>
                        <div className="form-group">
                            <label className="form-label">Tanggal Penugasan</label>
                            <input type="date" className="form-input" value={editAssignForm.assignment_date}
                                onChange={e => setEditAssignForm(f => ({ ...f, assignment_date: e.target.value }))} />
                        </div>
                        <div className="form-group">
                            <label className="form-label">Shift</label>
                            <select className="form-input form-select" value={editAssignForm.shift_id}
                                onChange={e => setEditAssignForm(f => ({ ...f, shift_id: e.target.value }))}>
                                <option value="">-- Pilih Shift --</option>
                                {Object.entries(groupedShifts).map(([group, shifts]) => (
                                    <optgroup key={group} label={group}>
                                        {shifts.map(s => (
                                            <option key={s.id} value={s.id}>{s.name} ({formatTime(s.start_time)} - {formatTime(s.end_time)})</option>
                                        ))}
                                    </optgroup>
                                ))}
                            </select>
                        </div>
                        <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem' }}>
                            <button className="btn btn-outline" style={{ flex: 1 }} onClick={() => setShowEditAssignModal(false)}>Batal</button>
                            <button className="btn btn-primary" style={{ flex: 1 }} onClick={saveEditAssignment} disabled={loading}>{loading ? 'Menyimpan...' : 'Simpan'}</button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // ============================================
    // MAIN RENDER
    // ============================================
    return (
        <div>
            <div className="page-header">
                <h1 className="page-title">Jadwal Kerja & Lembur</h1>
                <p className="page-subtitle">Kelola jadwal kerja, penugasan shift, dan pengajuan lembur (SPL)</p>
            </div>
            {message.text && (
                <div className={`alert alert-${message.type}`} style={{ marginBottom: '1.5rem' }}>
                    <span className="alert-icon">{message.type === 'success' ? <Icon name="CheckCircle2" size={16} inline /> : <Icon name="AlertTriangle" size={16} inline />}</span>
                    {message.text}
                </div>
            )}

            {/* Tabs */}
            <div style={{
                display: 'flex', gap: '0.25rem', marginBottom: '1.5rem',
                background: 'rgba(0,0,0,0.05)', borderRadius: 'var(--radius-lg)',
                padding: '0.35rem'
            }}>
                {TAB_ITEMS.map(tab => {
                    const pendingCount = tab.key === 'shift_requests' ? shiftRequests.filter(r => r.status === 'pending').length : 0;
                    return (
                        <button
                            key={tab.key}
                            onClick={() => setActiveTab(tab.key)}
                            style={{
                                flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
                                padding: '0.75rem 1rem', border: 'none', borderRadius: 'var(--radius-md)',
                                cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem',
                                transition: 'all 0.2s',
                                background: activeTab === tab.key ? 'var(--gradient-primary)' : 'transparent',
                                color: activeTab === tab.key ? 'white' : 'var(--gray-400)',
                                boxShadow: activeTab === tab.key ? 'var(--shadow-glow)' : 'none',
                                fontFamily: 'inherit'
                            }}
                        >
                            <span><Icon name={tab.icon} size={16} inline /></span> {tab.label}
                            {pendingCount > 0 && (
                                <span className="badge badge-warning" style={{ fontSize: '0.7rem', padding: '0.15rem 0.45rem', borderRadius: '10px' }}>
                                    {pendingCount}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>

            {/* Tab Content */}
            {activeTab === 'schedules' && renderSchedulesTab()}
            {activeTab === 'assignments' && renderAssignmentsTab()}
            {activeTab === 'shift_requests' && renderShiftRequestsTab()}
            {activeTab === 'overtime' && renderOvertimeTab()}
            {activeTab === 'calendar' && renderCalendarTab()}

            {/* Modals */}
            {renderScheduleModal()}
            {renderAssignModal()}
            {renderEditAssignModal()}
            {renderOvertimeModal()}
            {renderSplDetailModal()}
        </div>
    );
}
