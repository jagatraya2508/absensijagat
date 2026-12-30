// Use environment variable for production, fallback to /api for development (proxied by Vite)
const API_BASE = import.meta.env.VITE_API_URL || '/api';

// Helper to get auth token
function getToken() {
    return localStorage.getItem('token');
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isHtmlResponse(contentType, text) {
    if (contentType && contentType.includes('text/html')) return true;
    const trimmed = (text || '').trim();
    return trimmed.startsWith('<!') || trimmed.startsWith('<html') || trimmed.startsWith('<HTML');
}

function shouldRetry(status, html) {
    return html || status === 502 || status === 503 || status === 504;
}

// Helper for API requests
async function request(endpoint, options = {}, attempt = 1) {
    const { skipRetry, ...fetchOptions } = options;
    const maxAttempts = skipRetry ? 1 : 3;
    const token = getToken();

    const headers = {
        ...fetchOptions.headers,
    };

    // Don't set Content-Type for FormData
    if (!(options.body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
    }

    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    console.log(`Requesting: ${API_BASE}${endpoint}`);
    let response;
    try {
        response = await fetch(`${API_BASE}${endpoint}`, {
            ...fetchOptions,
            headers,
        });
    } catch (err) {
        if (attempt < maxAttempts) {
            await sleep(700 * attempt);
            return request(endpoint, options, attempt + 1);
        }
        throw new Error('Tidak dapat terhubung ke server. Pastikan backend sedang berjalan, lalu coba lagi.');
    }

    const contentType = response.headers.get('content-type');

    // Read text buffer once
    const text = await response.text();
    const html = isHtmlResponse(contentType, text);

    if (html || !text) {
        if (html && shouldRetry(response.status, html) && attempt < maxAttempts) {
            await sleep(700 * attempt);
            return request(endpoint, options, attempt + 1);
        }
        if (html) {
            console.error('Received HTML response:', text.substring(0, 100));
            throw new Error('Server backend tidak merespons. Tunggu hingga backend siap, lalu coba login lagi.');
        }
    }

    let data;
    try {
        data = text ? JSON.parse(text) : {};
    } catch (e) {
        if (attempt < maxAttempts && shouldRetry(response.status, false)) {
            await sleep(700 * attempt);
            return request(endpoint, options, attempt + 1);
        }
        console.error('Failed to parse JSON:', text.substring(0, 100));
        throw new Error('Server Error (Invalid JSON response)');
    }

    if (!response.ok) {
        throw new Error(data.error || `Request failed with status ${response.status}`);
    }

    return data;
}

async function downloadAuthenticatedFile(endpoint, filename) {
    const token = getToken();
    const response = await fetch(`${API_BASE}${endpoint}`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!response.ok || contentType.includes('application/json') || contentType.includes('text/html')) {
        let message = 'Gagal mengunduh file';
        if (response.status === 502 || response.status === 504) {
            message = 'Server terlalu lama memproses file. Coba persempit rentang tanggal lalu ulangi.';
        }
        try {
            if (contentType.includes('application/json')) {
                const data = await response.json();
                message = data.error || message;
            }
        } catch (_) { /* ignore */ }
        throw new Error(message);
    }
    const blob = await response.blob();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
}

// Auth API
export const authAPI = {
    login: (employee_id, password) =>
        request('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ employee_id, password }),
        }),

    register: (userData) =>
        request('/auth/register', {
            method: 'POST',
            body: JSON.stringify(userData),
        }),

    getMe: () => request('/auth/me'),

    getUsers: () => request('/auth/users'),

    deleteUser: (id) =>
        request(`/auth/users/${id}`, { method: 'DELETE' }),

    updateUser: (id, userData) =>
        request(`/auth/users/${id}`, {
            method: 'PUT',
            body: JSON.stringify(userData),
        }),

    // Change own password
    changePassword: (currentPassword, newPassword) =>
        request('/auth/change-password', {
            method: 'PUT',
            body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
        }),

    // Reset user password (admin only)
    resetPassword: (userId, newPassword) =>
        request(`/auth/reset-password/${userId}`, {
            method: 'PUT',
            body: JSON.stringify({ new_password: newPassword }),
        }),

    // Forgot password (trigger email)
    forgotPassword: (employee_id) =>
        request('/auth/forgot-password', {
            method: 'POST',
            body: JSON.stringify({ employee_id }),
        }),

    // Update own profile (off_day)
    updateProfile: (data) =>
        request('/auth/profile', {
            method: 'PUT',
            body: JSON.stringify(data),
        }),

    // Update own profile photo
    updateProfilePhoto: (formData) =>
        request('/auth/profile/photo', {
            method: 'PUT',
            body: formData,
        }),

    // Update menu preferences (hidden / unhidden menus)
    updateMenuPreferences: (hidden_menus) =>
        request('/auth/menu-preferences', {
            method: 'PUT',
            body: JSON.stringify({ hidden_menus }),
        }),

    downloadUserTemplate: () => {
        const token = getToken();
        return fetch(`${API_BASE}/auth/users/template`, {
            headers: { Authorization: `Bearer ${token}` },
        }).then(async (res) => {
            if (!res.ok) {
                let message = 'Gagal mengunduh template';
                try {
                    const data = await res.json();
                    message = data.error || message;
                } catch (_) { /* ignore */ }
                throw new Error(message);
            }
            const blob = await res.blob();
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = 'template-import-user.xlsx';
            link.click();
            URL.revokeObjectURL(link.href);
        });
    },

    importUsers: (formData) =>
        request('/auth/users/import', {
            method: 'POST',
            body: formData,
        }),
};

// Attendance API
export const attendanceAPI = {
    checkIn: (formData) =>
        request('/attendance/check-in', {
            method: 'POST',
            body: formData,
        }),

    checkOut: (formData) =>
        request('/attendance/check-out', {
            method: 'POST',
            body: formData,
        }),

    kioskAttend: (formData) =>
        request('/attendance/kiosk', {
            method: 'POST',
            body: formData,
        }),

    getToday: () => request('/attendance/today'),

    getDayInfo: (date, userId) => {
        const params = new URLSearchParams();
        if (date) params.set('date', date);
        if (userId) params.set('user_id', userId);
        const query = params.toString();
        return request(`/attendance/day-info${query ? `?${query}` : ''}`);
    },

    getHistory: (params = {}) => {
        const query = new URLSearchParams(params).toString();
        return request(`/attendance/history?${query}`);
    },

    getById: (id) => request(`/attendance/${id}`),

    delete: (id) => request(`/attendance/${id}`, { method: 'DELETE' }),
};

// Locations API
export const locationsAPI = {
    getAll: () => request('/locations'),

    getActive: (type) => request('/locations/active' + (type ? `?type=${type}` : '')),

    getById: (id) => request(`/locations/${id}`),

    create: (data) =>
        request('/locations', {
            method: 'POST',
            body: JSON.stringify(data),
        }),

    update: (id, data) =>
        request(`/locations/${id}`, {
            method: 'PUT',
            body: JSON.stringify(data),
        }),

    delete: (id) =>
        request(`/locations/${id}`, { method: 'DELETE' }),
};

// Reports API
export const reportsAPI = {
    getEmployees: () => request('/reports/employees'),
    getDaily: (startDate, endDate) => {
        const params = new URLSearchParams();
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);
        const query = params.toString();
        return request(`/reports/daily${query ? `?${query}` : ''}`);
    },

    getMonthly: (year, month) => {
        const params = new URLSearchParams();
        if (year) params.set('year', year);
        if (month) params.set('month', month);
        return request(`/reports/monthly?${params}`);
    },

    getEmployee: (id, startDate, endDate) => {
        const params = new URLSearchParams();
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);
        return request(`/reports/employee/${id}?${params}`);
    },

    getEmployeeDays: (id, startDate, endDate) => {
        const params = new URLSearchParams();
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);
        return request(`/reports/employee/${id}/days?${params}`);
    },

    getOff: (startDate, endDate) => {
        const params = new URLSearchParams();
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);
        return request(`/reports/off?${params}`);
    },

    // Export functions - return download URLs
    exportDailyPDF: (startDate, endDate) => {
        const params = new URLSearchParams();
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);
        return downloadAuthenticatedFile(`/reports/export/daily/pdf?${params}`, `laporan-absensi-${startDate}-sd-${endDate || startDate}.pdf`);
    },

    exportDailyExcel: (startDate, endDate) => {
        const params = new URLSearchParams();
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);
        return downloadAuthenticatedFile(`/reports/export/daily/excel?${params}`, `laporan-absensi-${startDate}-sd-${endDate || startDate}.xlsx`);
    },

    exportMonthlyPDF: (year, month) => {
        return downloadAuthenticatedFile(`/reports/export/monthly/pdf?year=${year}&month=${month}`, `laporan-bulanan-${year}-${month}.pdf`);
    },

    exportMonthlyExcel: (year, month) => {
        return downloadAuthenticatedFile(`/reports/export/monthly/excel?year=${year}&month=${month}`, `laporan-bulanan-${year}-${month}.xlsx`);
    },

    exportOffPDF: (startDate, endDate) => {
        return downloadAuthenticatedFile(`/reports/export/off/pdf?start_date=${startDate}&end_date=${endDate}`, `laporan-off-${startDate}-to-${endDate}.pdf`);
    },

    exportOffExcel: (startDate, endDate) => {
        return downloadAuthenticatedFile(`/reports/export/off/excel?start_date=${startDate}&end_date=${endDate}`, `laporan-off-${startDate}-to-${endDate}.xlsx`);
    },

    // History report (Riwayat Absensi)
    getHistory: (startDate, endDate, userId) => {
        const params = new URLSearchParams();
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);
        if (userId && userId !== 'all') params.set('user_id', userId);
        return request(`/reports/history?${params}`);
    },

    exportHistoryPDF: (startDate, endDate, userId) => {
        const params = new URLSearchParams();
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);
        if (userId && userId !== 'all') params.set('user_id', userId);
        return downloadAuthenticatedFile(`/reports/export/history/pdf?${params}`, `riwayat-absensi-${startDate}-to-${endDate}.pdf`);
    },

    exportHistoryExcel: (startDate, endDate, userId) => {
        const params = new URLSearchParams();
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);
        if (userId && userId !== 'all') params.set('user_id', userId);
        return downloadAuthenticatedFile(`/reports/export/history/excel?${params}`, `riwayat-absensi-${startDate}-to-${endDate}.xlsx`);
    },

    // Contract Expiry Report
    getContractExpiry: (parameter, department, division, search) => {
        const params = new URLSearchParams();
        if (parameter) params.set('parameter', parameter);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (search) params.set('search', search);
        return request(`/reports/contracts/expiring?${params}`);
    },

    exportContractPDF: (parameter, department, division, search) => {
        const params = new URLSearchParams();
        if (parameter) params.set('parameter', parameter);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (search) params.set('search', search);
        return downloadAuthenticatedFile(`/reports/export/contracts/pdf?${params}`, `laporan-habis-kontrak-${parameter || '3_months'}.pdf`);
    },

    getOvertimeReport: ({ start_date, end_date, department, division, source, search } = {}) => {
        const params = new URLSearchParams();
        if (start_date) params.set('start_date', start_date);
        if (end_date) params.set('end_date', end_date);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (source) params.set('source', source);
        if (search) params.set('search', search);
        return request(`/reports/overtime?${params}`);
    },

    exportOvertimePDF: ({ start_date, end_date, department, division, source, search } = {}) => {
        const token = localStorage.getItem('token');
        const params = new URLSearchParams();
        if (start_date) params.set('start_date', start_date);
        if (end_date) params.set('end_date', end_date);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (source) params.set('source', source);
        if (search) params.set('search', search);
        const url = `${API_BASE}/reports/export/overtime/pdf?${params}`;
        return fetch(url, { headers: { Authorization: `Bearer ${token}` } })
            .then(async (res) => {
                if (!res.ok) {
                    const data = await res.json().catch(() => ({}));
                    throw new Error(data.error || 'Gagal mengunduh PDF');
                }
                return res.blob();
            })
            .then((blob) => {
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = `laporan-lembur-${start_date || 'awal'}-to-${end_date || 'akhir'}.pdf`;
                link.click();
            });
    },

    exportOvertimeExcel: ({ start_date, end_date, department, division, source, search } = {}) => {
        const token = localStorage.getItem('token');
        const params = new URLSearchParams();
        if (start_date) params.set('start_date', start_date);
        if (end_date) params.set('end_date', end_date);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (source) params.set('source', source);
        if (search) params.set('search', search);
        const url = `${API_BASE}/reports/export/overtime/excel?${params}`;
        return fetch(url, { headers: { Authorization: `Bearer ${token}` } })
            .then(async (res) => {
                if (!res.ok) {
                    const data = await res.json().catch(() => ({}));
                    throw new Error(data.error || 'Gagal mengunduh Excel');
                }
                return res.blob();
            })
            .then((blob) => {
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = `laporan-lembur-${start_date || 'awal'}-to-${end_date || 'akhir'}.xlsx`;
                link.click();
            });
    },

    exportContractExcel: (parameter, department, division, search) => {
        const params = new URLSearchParams();
        if (parameter) params.set('parameter', parameter);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (search) params.set('search', search);
        return downloadAuthenticatedFile(`/reports/export/contracts/excel?${params}`, `laporan-habis-kontrak-${parameter || '3_months'}.xlsx`);
    },

    getLoanReport: ({ status, start_date, end_date, department, division, search } = {}) => {
        const params = new URLSearchParams();
        if (status) params.set('status', status);
        if (start_date) params.set('start_date', start_date);
        if (end_date) params.set('end_date', end_date);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (search) params.set('search', search);
        const query = params.toString();
        return request(`/reports/loans${query ? `?${query}` : ''}`);
    },
    exportLoanReport: ({ status, start_date, end_date, department, division, search } = {}) => {
        const params = new URLSearchParams();
        if (status) params.set('status', status);
        if (start_date) params.set('start_date', start_date);
        if (end_date) params.set('end_date', end_date);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (search) params.set('search', search);
        return downloadAuthenticatedFile(`/reports/export/loans/excel?${params}`, 'laporan-pinjaman.xlsx');
    },
    getBpjsReport: ({ year, month, department, division, search } = {}) => {
        const params = new URLSearchParams();
        if (year) params.set('year', year);
        if (month) params.set('month', month);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (search) params.set('search', search);
        return request(`/reports/bpjs?${params}`);
    },
    exportBpjsReport: ({ year, month, department, division, search } = {}) => {
        const params = new URLSearchParams();
        if (year) params.set('year', year);
        if (month) params.set('month', month);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (search) params.set('search', search);
        return downloadAuthenticatedFile(`/reports/export/bpjs/excel?${params}`, `laporan-bpjs-${year}-${String(month).padStart(2, '0')}.xlsx`);
    },
    getPphReport: ({ year, month, department, division, search } = {}) => {
        const params = new URLSearchParams();
        if (year) params.set('year', year);
        if (month) params.set('month', month);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (search) params.set('search', search);
        return request(`/reports/pph?${params}`);
    },
    exportPphReport: ({ year, month, department, division, search } = {}) => {
        const params = new URLSearchParams();
        if (year) params.set('year', year);
        if (month) params.set('month', month);
        if (department) params.set('department', department);
        if (division) params.set('division', division);
        if (search) params.set('search', search);
        return downloadAuthenticatedFile(`/reports/export/pph/excel?${params}`, `laporan-pph-${year}-${String(month).padStart(2, '0')}.xlsx`);
    },
};


// Leaves API
export const leavesAPI = {
    // Create new leave request
    create: (formData) => request('/leaves', {
        method: 'POST',
        body: formData, // FormData for file upload
    }),

    // Get my leave requests
    getMy: (status) => {
        const params = status ? `?status=${status}` : '';
        return request(`/leaves/my${params}`);
    },

    // Get all leave requests (admin)
    getAll: (status, userId) => {
        const params = new URLSearchParams();
        if (status) params.set('status', status);
        if (userId) params.set('user_id', userId);
        return request(`/leaves/all?${params}`);
    },

    // Get pending count (admin / approver)
    getPendingCount: () => request('/leaves/pending-count'),

    getPendingForMe: () => request('/leaves/pending-for-me'),

    // Approve/reject leave request
    updateStatus: (id, status, adminNotes, extra = {}) => request(`/leaves/${id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status, admin_notes: adminNotes, ...extra }),
    }),

    // Get my leave quota info
    getQuota: () => request('/leaves/my-quota'),

    kioskCreate: (formData) => request('/leaves/kiosk', {
        method: 'POST',
        body: formData,
    }),

    kioskQuota: (userId) => request(`/leaves/kiosk-quota/${userId}`),

    // Delete leave request
    delete: (id) => request(`/leaves/${id}`, { method: 'DELETE' }),
};

// Face API
export const faceAPI = {
    // Register face for user (admin)
    register: (userId, faceDescriptor) => request(`/face/register/${userId}`, {
        method: 'POST',
        body: JSON.stringify({ face_descriptor: faceDescriptor }),
    }),

    // Self register face (employee)
    registerSelf: (faceDescriptor) => request('/face/register-self', {
        method: 'POST',
        body: JSON.stringify({ face_descriptor: faceDescriptor }),
    }),

    // Check if current user has face registered
    getStatus: () => request('/face/status'),

    // Get face descriptor for current user
    getMyDescriptor: () => request('/face/my-descriptor'),

    // Get all users with face status (admin)
    getUsersStatus: () => request('/face/users-status'),

    // Delete face registration (admin)
    delete: (userId) => request(`/face/${userId}`, { method: 'DELETE' }),

    // Get all face descriptors (admin, for kiosk)
    getAllDescriptors: () => request('/face/all-descriptors'),
};

// Announcements API
export const announcementsAPI = {
    getAll: () => request('/announcements'),
    getActive: () => request('/announcements/active'),
    create: (data) => request('/announcements', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/announcements/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/announcements/${id}`, { method: 'DELETE' }),
};

export const settingsAPI = {
    getAll: () => request('/settings'),
    updateLogo: (formData) => request('/settings/logo', {
        method: 'POST',
        body: formData, // FormData for file upload
    }),
    removeLogo: (type) => request(`/settings/logo/${type}`, { method: 'DELETE' }),
    updateLoginBrand: (data) => request('/settings/login-brand', {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    getBpjs: () => request('/settings/bpjs'),
    updateTheme: (colors) => request('/settings/theme', {
        method: 'PUT',
        body: JSON.stringify(colors),
    }),
    getLeave: () => request('/settings/leave'),
    updateLeave: (data) => request('/settings/leave', {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    updateSmtp: (data) => request('/settings/smtp', {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    updatePayslipLogo: (showLogo) => request('/settings/payslip-logo', {
        method: 'PUT',
        body: JSON.stringify({ show_logo: showLogo }),
    }),
    getPayslipLayoutOptions: (userId) => request(`/settings/payslip-fields?user_id=${userId}`),
    getPayslipLayouts: () => request('/settings/payslip-layouts'),
    updatePayslipFields: (config) => request('/settings/payslip-fields', {
        method: 'PUT',
        body: JSON.stringify({
            hide_zero: !!config.hideZero,
            fields: config.fields,
            scope: config.scope || 'global',
            user_id: config.userId || null,
        }),
    }),
    deletePayslipLayout: (scope, userId) => request(`/settings/payslip-fields?scope=${scope}&user_id=${userId}`, {
        method: 'DELETE',
    }),
    deletePayslipLayoutByKey: (scope, scopeKey) => request(`/settings/payslip-fields?scope=${scope}&scope_key=${encodeURIComponent(scopeKey)}`, {
        method: 'DELETE',
    }),
    updateFaceMatch: (percent) => request('/settings/face-match', {
        method: 'PUT',
        body: JSON.stringify({ percent }),
    }),
    getAttendanceLocation: () => request('/settings/attendance-location'),
    updateAttendanceLocation: (data) => request('/settings/attendance-location', {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    getEmployeeColumns: () => request('/settings/employee-columns'),
    updateEmployeeColumns: (columns) => request('/settings/employee-columns', {
        method: 'PUT',
        body: JSON.stringify({ columns }),
    }),
    getOvertimeCalc: () => request('/settings/overtime-calc'),
    updateOvertimeCalc: (data) => request('/settings/overtime-calc', {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    getHolidayOvertime: () => request('/settings/holiday-overtime'),
    updateHolidayOvertime: (data) => request('/settings/holiday-overtime', {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    getLateDeduction: () => request('/settings/late-deduction'),
    updateLateDeduction: (data) => request('/settings/late-deduction', {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    getDriverPicker: () => request('/settings/driver-picker'),
    updateDriverPicker: (data) => request('/settings/driver-picker', {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    updateDriverVehicleFeatures: (enabled) => request('/settings/driver-vehicle-features', {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
    }),
    updateVisitTracking: (enabled, mode = 'detail') => request('/settings/visit-tracking', {
        method: 'PUT',
        body: JSON.stringify({ enabled, mode }),
    }),
    getDriverActivityCheckin: () => request('/settings/driver-activity-checkin'),
    updateDriverActivityCheckin: (data) => request('/settings/driver-activity-checkin', {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    getPhotoFolders: () => request('/settings/photo-folders'),
    getPhotoFolderFiles: (folder, params = {}) => {
        const query = new URLSearchParams(
            Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
        ).toString();
        return request(`/settings/photo-folders/${folder}/files${query ? `?${query}` : ''}`);
    },
    openPhotoFolder: (folder = 'all') => request('/settings/photo-folders/open', {
        method: 'POST',
        body: JSON.stringify({ folder }),
    }),
    deletePhotoFile: (folder, filename) => request('/settings/photo-folders/delete-file', {
        method: 'POST',
        body: JSON.stringify({ folder, filename, confirm: true }),
    }),
    deletePhotoFolder: (folder) => request('/settings/photo-folders/delete-folder', {
        method: 'POST',
        body: JSON.stringify({ folder, confirm: true }),
    }),
    deleteAllPhotos: () => request('/settings/photo-folders/delete-all', {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
    }),
};

// Database backup & restore (admin only)
export const backupAPI = {
    getInfo: () => request('/backup/info'),
    download: async () => {
        const token = localStorage.getItem('token');
        const response = await fetch(`${API_BASE}/backup/download`, {
            headers: { Authorization: `Bearer ${token}` },
        });

        if (!response.ok) {
            let message = 'Gagal membuat backup';
            try {
                const data = await response.json();
                message = data.error || message;
            } catch (_) { /* ignore */ }
            throw new Error(message);
        }

        const disposition = response.headers.get('Content-Disposition') || '';
        const match = disposition.match(/filename="?([^"]+)"?/i);
        const filename = match?.[1] || `absensi-backup-${new Date().toISOString().slice(0, 10)}.sql`;

        const blob = await response.blob();
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = filename;
        link.click();
        URL.revokeObjectURL(link.href);
    },
    restore: (formData) => request('/backup/restore', {
        method: 'POST',
        body: formData,
        skipRetry: true,
    }),
};

// Schedule API
export const scheduleAPI = {
    getOffDays: () => request('/schedule/off-days'),
    addOffDays: (dates) => request('/schedule/off-days', {
        method: 'POST',
        body: JSON.stringify({ off_dates: dates }),
    }),
    deleteOffDay: (date) => request(`/schedule/off-days/${date}`, {
        method: 'DELETE',
    }),
};

// Off Days API (Admin per user)
export const offDaysAPI = {
    getEmployees: () => request('/off-days/employees'),
    getByUser: (userId) => request(`/off-days/${userId}`),

    add: (userId, date) => request('/off-days', {
        method: 'POST',
        body: JSON.stringify({ user_id: userId, date }),
    }),

    delete: (id) => request(`/off-days/${id}`, { method: 'DELETE' }),
};

// Employees API (HR Detail)
export const employeesAPI = {
    getAll: () => request('/employees'),
    getInsights: () => request('/employees/insights'),
    getById: (id) => request(`/employees/${id}`),
    update: (id, data) => request(`/employees/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    setReceivesTuang: (id, receives_tuang) => request(`/employees/${id}/receives-tuang`, {
        method: 'PATCH',
        body: JSON.stringify({ receives_tuang }),
    }),
    setStatutoryDeductions: (userIds, enabled) => request('/employees/statutory-deductions', {
        method: 'POST',
        body: JSON.stringify({ user_ids: userIds, enabled }),
    }),
    setActive: (id, isActive) => request(`/employees/${id}/active`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: isActive }),
    }),
    remove: (id) => request(`/employees/${id}`, { method: 'DELETE' }),
    getDocuments: (id) => request(`/employees/${id}/documents`),
    uploadDocument: (id, formData) => request(`/employees/${id}/documents`, {
        method: 'POST',
        body: formData, // FormData for file upload
    }),
    deleteDocument: (id, docId) => request(`/employees/${id}/documents/${docId}`, {
        method: 'DELETE',
    }),

    downloadTemplate: () => {
        const token = getToken();
        return fetch(`${API_BASE}/employees/template`, {
            headers: { Authorization: `Bearer ${token}` },
        }).then(async (res) => {
            if (!res.ok) {
                let message = 'Gagal mengunduh template';
                try {
                    const data = await res.json();
                    message = data.error || message;
                } catch (_) { /* ignore */ }
                throw new Error(message);
            }
            const blob = await res.blob();
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = 'template-import-karyawan.xlsx';
            link.click();
            URL.revokeObjectURL(link.href);
        });
    },

    import: (formData) =>
        request('/employees/import', {
            method: 'POST',
            body: formData,
        }),
};

export const organizationAPI = {
    getTree: () => request('/organization'),
    getMembers: () => request('/organization/members'),
    setSupervisor: (userId, supervisorId) => request(`/organization/${userId}/supervisor`, {
        method: 'PUT',
        body: JSON.stringify({ supervisor_id: supervisorId || null }),
    }),
    setExcluded: (userId, excluded) => request(`/organization/${userId}/exclusion`, {
        method: 'PUT',
        body: JSON.stringify({ excluded: !!excluded }),
    }),
};

// Overtime API
export const overtimeAPI = {
    getAll: (params = {}) => {
        const query = new URLSearchParams(params).toString();
        return request(`/overtime?${query}`);
    },
    create: (data) => request('/overtime', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/overtime/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    updateStatus: (id, status) => request(`/overtime/${id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
    }),
    delete: (id) => request(`/overtime/${id}`, { method: 'DELETE' }),
};

// Loans API
export const loansAPI = {
    getEmployees: () => request('/loans/employees'),
    getAll: (params = {}) => {
        const query = new URLSearchParams(params).toString();
        return request(`/loans?${query}`);
    },
    getById: (id) => request(`/loans/${id}`),
    create: (data) => request('/loans', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/loans/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    recordPayment: (id, data) => request(`/loans/${id}/payment`, {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/loans/${id}`, { method: 'DELETE' }),
};

// Payroll API
export const payrollAPI = {
    getAll: () => request('/payroll'),
    getById: (id) => request(`/payroll/${id}`),
    generate: (data) => request('/payroll/generate', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    finalize: (id) => request(`/payroll/${id}/finalize`, {
        method: 'PUT',
    }),
    getSlip: (runId, userId) => request(`/payroll/${runId}/slip/${userId}`),
    delete: (id) => request(`/payroll/${id}`, { method: 'DELETE' }),
    exportPdf: (id, year, month) =>
        downloadAuthenticatedFile(`/payroll/${id}/export/pdf`, `payroll-${year}-${month}.pdf`),
    exportExcel: (id, year, month) =>
        downloadAuthenticatedFile(`/payroll/${id}/export/excel`, `payroll-${year}-${month}.xlsx`),
    exportSlipPdf: (runId, userId, employeeId) =>
        downloadAuthenticatedFile(`/payroll/${runId}/slip/${userId}/pdf`, `slip-gaji-${employeeId}.pdf`),
    exportSlipExcel: (runId, userId, employeeId) =>
        downloadAuthenticatedFile(`/payroll/${runId}/slip/${userId}/excel`, `slip-gaji-${employeeId}.xlsx`),
};

export const tuangAPI = {
    getAll: (params = {}) => {
        const query = new URLSearchParams(params).toString();
        return request(`/tuang?${query}`);
    },
    getSummary: (month, year) => request(`/tuang/summary?month=${month}&year=${year}`),
    getEmployees: (params = {}) => {
        const query = new URLSearchParams(params).toString();
        return request(`/tuang/employees${query ? `?${query}` : ''}`);
    },
    getDepartments: () => request('/tuang/departments'),
    bulkSave: (data) => request('/tuang/bulk', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
};

// Departments API
export const departmentsAPI = {
    getAll: () => request('/departments'),
    create: (data) => request('/departments', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/departments/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/departments/${id}`, { method: 'DELETE' }),
};

export const employmentStatusesAPI = {
    getAll: () => request('/employment-statuses'),
    create: (data) => request('/employment-statuses', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/employment-statuses/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/employment-statuses/${id}`, { method: 'DELETE' }),
};

export const driverSalaryRatesAPI = {
    getAll: () => request('/driver-salary-rates'),
    getCrewOptions: () => request('/driver-salary-rates/crew-options'),
    create: (data) => request('/driver-salary-rates', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/driver-salary-rates/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/driver-salary-rates/${id}`, { method: 'DELETE' }),
};

export const divisionsAPI = {
    getAll: () => request('/divisions'),
    create: (data) => request('/divisions', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/divisions/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/divisions/${id}`, { method: 'DELETE' }),
};

// Positions API
export const positionsAPI = {
    getAll: () => request('/positions'),
    create: (data) => request('/positions', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/positions/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/positions/${id}`, { method: 'DELETE' }),

    downloadTemplate: () => {
        const token = getToken();
        return fetch(`${API_BASE}/positions/template`, {
            headers: { Authorization: `Bearer ${token}` },
        }).then(async (res) => {
            if (!res.ok) {
                let message = 'Gagal mengunduh template';
                try {
                    const data = await res.json();
                    message = data.error || message;
                } catch (_) { /* ignore */ }
                throw new Error(message);
            }
            const blob = await res.blob();
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = 'template-import-jabatan.xlsx';
            link.click();
            URL.revokeObjectURL(link.href);
        });
    },

    import: (formData) =>
        request('/positions/import', {
            method: 'POST',
            body: formData,
        }),
};

function downloadDriverActivityFile(path, params, extension) {
    const token = localStorage.getItem('token');
    const query = new URLSearchParams(
        Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
    ).toString();
    const url = `${API_BASE}${path}?${query}`;
    return fetch(url, { headers: { Authorization: `Bearer ${token}` } })
        .then(async (res) => {
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.error || `Gagal mengunduh ${extension.toUpperCase()}`);
            }
            return res.blob();
        })
        .then((blob) => {
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            const prefix = path.includes('driver-tracking') ? 'laporan-tracking-kunjungan' : 'laporan-aktivitas-naker';
            link.download = `${prefix}-${params.start_date || 'awal'}-${params.end_date || 'akhir'}.${extension}`;
            link.click();
        });
}

// Driver Activities API
export const driverActivitiesAPI = {
    getAll: (params = {}) => {
        const query = new URLSearchParams(
            Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
        ).toString();
        return request(`/driver-activities?${query}`);
    },
    getReport: (params = {}) => {
        const query = new URLSearchParams(
            Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
        ).toString();
        return request(`/driver-activities/report?${query}`);
    },
    getReportPeople: (params = {}) => {
        const query = new URLSearchParams(
            Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
        ).toString();
        return request(`/driver-activities/report-people${query ? `?${query}` : ''}`);
    },
    getReportDivisions: () => request('/driver-activities/report-divisions'),
    exportReportPDF: (params = {}) => downloadDriverActivityFile('/driver-activities/export/report/pdf', params, 'pdf'),
    exportReportExcel: (params = {}) => downloadDriverActivityFile('/driver-activities/export/report/excel', params, 'xlsx'),
    getSummary: (month, year) => request(`/driver-activities/summary?month=${month}&year=${year}`),
    getDrivers: (params = {}) => {
        const query = new URLSearchParams(
            Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
        ).toString();
        return request(`/driver-activities/drivers${query ? `?${query}` : ''}`);
    },
    getCheckinStatus: (userId, date) => request(`/driver-activities/checkin-status?user_id=${encodeURIComponent(userId)}&date=${encodeURIComponent(date)}`),
    create: (data) => request('/driver-activities', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/driver-activities/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/driver-activities/${id}`, { method: 'DELETE' }),
    bulkCreate: (activities) => request('/driver-activities/bulk', {
        method: 'POST',
        body: JSON.stringify({ activities }),
    }),
    exportSummaryPDF: (month, year) => {
        const token = localStorage.getItem('token');
        const url = `${API_BASE}/driver-activities/export/summary/pdf?month=${month}&year=${year}`;
        return fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
            .then(res => res.blob())
            .then(blob => {
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = `rekap-driver-${year}-${month}.pdf`;
                link.click();
            });
    },
    exportSummaryExcel: (month, year) => {
        const token = localStorage.getItem('token');
        const url = `${API_BASE}/driver-activities/export/summary/excel?month=${month}&year=${year}`;
        return fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
            .then(res => res.blob())
            .then(blob => {
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = `rekap-driver-${year}-${month}.xlsx`;
                link.click();
            });
    },
};

// Driver Tracking API
export const driverTrackingAPI = {
    // Driver endpoints
    getMyToday: () => request('/driver-tracking/my-today'),
    getMyHistory: (params = {}) => {
        const query = new URLSearchParams(params).toString();
        return request(`/driver-tracking/my-history?${query}`);
    },
    checkin: (formData) => request('/driver-tracking/checkin', {
        method: 'POST',
        body: formData, // FormData for file upload
    }),
    checkout: (id, formData) => request(`/driver-tracking/${id}/checkout`, {
        method: 'PUT',
        body: formData, // FormData for file upload
    }),
    // Admin endpoints
    getAll: (params = {}) => {
        const query = new URLSearchParams(params).toString();
        return request(`/driver-tracking?${query}`);
    },
    getDrivers: () => request('/driver-tracking/drivers'),
    getReport: (params = {}) => {
        const query = new URLSearchParams(
            Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
        ).toString();
        return request(`/driver-tracking/report?${query}`);
    },
    exportReportPDF: (params = {}) => downloadDriverActivityFile('/driver-tracking/export/report/pdf', params, 'pdf'),
    exportReportExcel: (params = {}) => downloadDriverActivityFile('/driver-tracking/export/report/excel', params, 'xlsx'),
    getById: (id) => request(`/driver-tracking/${id}`),
    delete: (id) => request(`/driver-tracking/${id}`, { method: 'DELETE' }),
    pingLive: (data) => request('/driver-tracking/live', {
        method: 'POST',
        body: JSON.stringify(data),
        skipRetry: true,
    }),
    getLive: () => request('/driver-tracking/live', { skipRetry: true }),
};

// Customers API
export const customersAPI = {
    search: (q = '') => request(`/customers/search?q=${encodeURIComponent(q)}`),
    getDirectory: (params = {}) => {
        const query = new URLSearchParams({
            page: params.page || 1,
            limit: params.limit || 10,
            q: params.q || '',
        }).toString();
        return request(`/customers/directory?${query}`);
    },
    getAll: () => request('/customers'),
    getCodeSettings: () => request('/customers/code-settings'),
    updateCodeSettings: (data) => request('/customers/code-settings', {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    create: (data) => request('/customers', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/customers/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/customers/${id}`, { method: 'DELETE' }),

    downloadTemplate: () => {
        const token = getToken();
        return fetch(`${API_BASE}/customers/template`, {
            headers: { Authorization: `Bearer ${token}` },
        }).then(async (res) => {
            if (!res.ok) {
                let message = 'Gagal mengunduh template';
                try {
                    const data = await res.json();
                    message = data.error || message;
                } catch (_) { /* ignore */ }
                throw new Error(message);
            }
            const blob = await res.blob();
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = 'template-import-customer.xlsx';
            link.click();
            URL.revokeObjectURL(link.href);
        });
    },

    import: (formData) =>
        request('/customers/import', {
            method: 'POST',
            body: formData,
        }),
};

// License API
export const licenseAPI = {
    activate: (licenseKey) => request('/license/activate', {
        method: 'POST',
        body: JSON.stringify({ license_key: licenseKey }),
    }),
    getInfo: () => request('/license/info'),
    getStatus: () => request('/license/status'),
};

// Vehicle Types API
export const vehicleTypesAPI = {
    getAll: () => request('/vehicle-types'),
    create: (data) => request('/vehicle-types', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/vehicle-types/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/vehicle-types/${id}`, { method: 'DELETE' }),
};

// Manual Attendance API
export const manualAttendanceAPI = {
    // Create new manual attendance request
    create: (data) => request('/manual-attendances', {
        method: 'POST',
        body: data instanceof FormData ? data : JSON.stringify(data),
    }),

    // Get my requests
    getMy: () => request('/manual-attendances/my'),

    // Get all requests (admin)
    getAll: (status) => {
        const query = status && status !== 'all' ? `?status=${status}` : '';
        return request(`/manual-attendances/all${query}`);
    },

    // Approve/reject request (admin)
    updateStatus: (id, status, adminNotes) => request(`/manual-attendances/${id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status, admin_notes: adminNotes }),
    }),

    // Delete request
    delete: (id) => request(`/manual-attendances/${id}`, { method: 'DELETE' }),
};

// Roles API
export const rolesAPI = {
    getAll: () => request('/roles'),
    getPermissions: () => request('/roles/permissions'),
    create: (data) => request('/roles', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/roles/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/roles/${id}`, { method: 'DELETE' }),

    downloadTemplate: () => {
        const token = getToken();
        return fetch(`${API_BASE}/roles/template`, {
            headers: { Authorization: `Bearer ${token}` },
        }).then(async (res) => {
            if (!res.ok) {
                let message = 'Gagal mengunduh template';
                try {
                    const data = await res.json();
                    message = data.error || message;
                } catch (_) { /* ignore */ }
                throw new Error(message);
            }
            const blob = await res.blob();
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = 'template-import-role.xlsx';
            link.click();
            URL.revokeObjectURL(link.href);
        });
    },

    import: (formData) =>
        request('/roles/import', {
            method: 'POST',
            body: formData,
        }),
};

// Daily Work Report API
export const dailyWorkReportAPI = {
    // Employee endpoints
    getAll: (params = {}) => {
        const query = new URLSearchParams(params).toString();
        return request(`/daily-work-reports${query ? `?${query}` : ''}`);
    },
    getById: (id) => request(`/daily-work-reports/${id}`),
    create: (data) => request('/daily-work-reports', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/daily-work-reports/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    delete: (id) => request(`/daily-work-reports/${id}`, { method: 'DELETE' }),

    // Items
    addItem: (reportId, data) => request(`/daily-work-reports/${reportId}/items`, {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    updateItem: (itemId, data) => request(`/daily-work-reports/items/${itemId}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    deleteItem: (itemId) => request(`/daily-work-reports/items/${itemId}`, { method: 'DELETE' }),

    // Pending & Schedule
    getPending: () => request('/daily-work-reports/pending/all'),
    getSchedule: (days = 30) => request(`/daily-work-reports/schedule/upcoming?days=${days}`),

    // Admin endpoints
    adminGetAll: (params = {}) => {
        const query = new URLSearchParams(params).toString();
        return request(`/daily-work-reports/admin/all${query ? `?${query}` : ''}`);
    },
    adminGetStats: (date) => request(`/daily-work-reports/admin/stats${date ? `?date=${date}` : ''}`),
    adminReview: (id, data) => request(`/daily-work-reports/admin/${id}/review`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
};

export const shiftChangeRequestsAPI = {
    getMy: (params = {}) => {
        const q = new URLSearchParams(params).toString();
        return request(`/shift-change-requests/my${q ? `?${q}` : ''}`);
    },
    getList: (params = {}) => {
        const q = new URLSearchParams(params).toString();
        return request(`/shift-change-requests/list${q ? `?${q}` : ''}`);
    },
    getUserShift: (userId, date) => {
        const params = new URLSearchParams();
        if (userId) params.set('user_id', userId);
        if (date) params.set('date', date);
        return request(`/shift-change-requests/user-shift?${params.toString()}`);
    },
    getColleagues: () => request('/shift-change-requests/colleagues'),
    create: (data) => request('/shift-change-requests', {
        method: 'POST',
        body: JSON.stringify(data)
    }),
    updateStatus: (id, status, approvalNotes) => request(`/shift-change-requests/${id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status, approval_notes: approvalNotes })
    }),
    delete: (id) => request(`/shift-change-requests/${id}`, {
        method: 'DELETE'
    })
};

export const notificationsAPI = {
    list: () => request('/notifications'),
    markRead: (id) => request(`/notifications/${id}/read`, { method: 'POST' }),
    markAllRead: () => request('/notifications/read-all', { method: 'POST' }),
};

export default {
    authAPI,
    attendanceAPI,
    locationsAPI,
    reportsAPI,
    leavesAPI,
    faceAPI,
    announcementsAPI,
    settingsAPI,
    backupAPI,
    scheduleAPI,
    offDaysAPI,
    employeesAPI,
    organizationAPI,
    overtimeAPI,
    loansAPI,
    payrollAPI,
    tuangAPI,
    departmentsAPI,
    employmentStatusesAPI,
    divisionsAPI,
    driverSalaryRatesAPI,
    positionsAPI,
    driverActivitiesAPI,
    driverTrackingAPI,
    customersAPI,
    licenseAPI,
    vehicleTypesAPI,
    manualAttendanceAPI,
    rolesAPI,
    dailyWorkReportAPI,
    notificationsAPI,
    shiftChangeRequestsAPI
};
