const express = require('express');
const ExcelJS = require('exceljs');
const { pool } = require('../db');
const { authenticateToken, hasPermission } = require('../middleware/auth');

const router = express.Router();
const requireReportPermission = hasPermission('admin.reports');

function canViewReports(req, res, next) {
    if (req.user && (req.user.role === 'admin' || req.user.role === 'manager' || req.user.role === 'super_admin' || req.user.role === 'superadmin')) {
        return next();
    }
    return requireReportPermission(req, res, next);
}

function money(value) {
    return Math.round(parseFloat(value) || 0);
}

function toDateOnly(value) {
    if (!value) return '';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(date);
}

function parsePeriod(req) {
    const now = new Date();
    const year = parseInt(req.query.year, 10) || now.getFullYear();
    const month = parseInt(req.query.month, 10) || (now.getMonth() + 1);
    if (month < 1 || month > 12) return { error: 'Bulan tidak valid' };
    return { year, month };
}

function loanFilters(req) {
    return {
        status: String(req.query.status || '').trim(),
        startDate: String(req.query.start_date || '').slice(0, 10),
        endDate: String(req.query.end_date || '').slice(0, 10),
        department: String(req.query.department || '').trim(),
        division: String(req.query.division || '').trim(),
        search: String(req.query.search || '').trim()
    };
}

function payrollFilters(req) {
    const period = parsePeriod(req);
    if (period.error) return period;
    return {
        ...period,
        department: String(req.query.department || '').trim(),
        division: String(req.query.division || '').trim(),
        search: String(req.query.search || '').trim()
    };
}

async function fetchLoanReport(filters) {
    const params = [];
    const where = [];
    if (filters.status) {
        params.push(filters.status);
        where.push(`l.status = $${params.length}`);
    }
    if (filters.startDate) {
        params.push(filters.startDate);
        where.push(`l.loan_date >= $${params.length}::date`);
    }
    if (filters.endDate) {
        params.push(filters.endDate);
        where.push(`l.loan_date <= $${params.length}::date`);
    }
    if (filters.department) {
        params.push(filters.department);
        where.push(`ed.department = $${params.length}`);
    }
    if (filters.division) {
        params.push(filters.division);
        where.push(`ed.division = $${params.length}`);
    }
    if (filters.search) {
        params.push(`%${filters.search}%`);
        where.push(`(u.name ILIKE $${params.length} OR u.employee_id ILIKE $${params.length})`);
    }

    const result = await pool.query(`
        SELECT l.id, l.loan_date, l.amount, l.installment_amount, l.installment_period,
               l.total_installments, l.paid_installments, l.remaining_balance, l.status, l.description,
               u.employee_id, u.name,
               ed.department, ed.division, ed.position,
               COALESCE(pay.paid_amount, 0) AS paid_amount
        FROM employee_loans l
        JOIN users u ON u.id = l.user_id
        LEFT JOIN employee_details ed ON ed.user_id = u.id
        LEFT JOIN LATERAL (
            SELECT COALESCE(SUM(amount), 0) AS paid_amount
            FROM loan_payments
            WHERE loan_id = l.id
        ) pay ON TRUE
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY l.loan_date DESC, u.name ASC
    `, params);

    const records = result.rows.map((row) => ({
        id: row.id,
        employee_id: row.employee_id,
        name: row.name,
        department: row.department || '',
        division: row.division || '',
        position: row.position || '',
        loan_date: toDateOnly(row.loan_date),
        amount: money(row.amount),
        installment_amount: money(row.installment_amount),
        installment_period: row.installment_period || 'monthly',
        total_installments: parseInt(row.total_installments, 10) || 0,
        paid_installments: parseInt(row.paid_installments, 10) || 0,
        paid_amount: money(row.paid_amount),
        remaining_balance: money(row.remaining_balance),
        status: row.status,
        description: row.description || ''
    }));

    const summary = records.reduce((acc, row) => {
        acc.total_loans += 1;
        acc.total_amount += row.amount;
        acc.total_paid += row.paid_amount;
        acc.total_remaining += row.remaining_balance;
        if (row.status === 'active') acc.active_loans += 1;
        if (row.status === 'paid_off') acc.paid_off_loans += 1;
        if (row.status === 'cancelled') acc.cancelled_loans += 1;
        return acc;
    }, {
        total_loans: 0,
        active_loans: 0,
        paid_off_loans: 0,
        cancelled_loans: 0,
        total_amount: 0,
        total_paid: 0,
        total_remaining: 0
    });

    return { records, summary };
}

async function resolvePayrollRuns(year, month) {
    const runs = await pool.query(`
        SELECT id, period_type, status, week_start, week_end
        FROM payroll_runs
        WHERE period_year = $1 AND period_month = $2
        ORDER BY period_type, week_start NULLS FIRST, id
    `, [year, month]);
    const monthly = runs.rows.filter((row) => row.period_type === 'monthly');
    const chosen = monthly.length ? monthly : runs.rows.filter((row) => row.period_type === 'weekly');
    return {
        runs: chosen,
        source: monthly.length ? 'monthly' : (chosen.length ? 'weekly' : 'none')
    };
}

async function fetchPayrollStatutory(filters) {
    const resolved = await resolvePayrollRuns(filters.year, filters.month);
    if (!resolved.runs.length) {
        return {
            records: [],
            summary: emptyStatutorySummary(),
            source: 'none',
            run_status: null
        };
    }

    const params = [resolved.runs.map((row) => row.id)];
    const where = ['pi.payroll_run_id = ANY($1::int[])'];
    if (filters.department) {
        params.push(filters.department);
        where.push(`ed.department = $${params.length}`);
    }
    if (filters.division) {
        params.push(filters.division);
        where.push(`ed.division = $${params.length}`);
    }
    if (filters.search) {
        params.push(`%${filters.search}%`);
        where.push(`(u.name ILIKE $${params.length} OR u.employee_id ILIKE $${params.length} OR COALESCE(ed.npwp, '') ILIKE $${params.length})`);
    }

    const result = await pool.query(`
        SELECT u.id AS user_id, u.employee_id, u.name,
               ed.department, ed.division, ed.position,
               ed.npwp, ed.tax_status, ed.bpjs_kesehatan_no, ed.bpjs_ketenagakerjaan_no,
               COALESCE(ed.bpjs_kes_enrolled, true) AS bpjs_kes_enrolled,
               COALESCE(ed.bpjs_jht_enrolled, true) AS bpjs_jht_enrolled,
               COALESCE(ed.bpjs_jp_enrolled, true) AS bpjs_jp_enrolled,
               COALESCE(ed.bpjs_jkk_enrolled, true) AS bpjs_jkk_enrolled,
               COALESCE(ed.bpjs_jkm_enrolled, true) AS bpjs_jkm_enrolled,
               COALESCE(ed.pph21_enabled, true) AS pph21_enabled,
               SUM(pi.basic_salary) AS basic_salary,
               SUM(pi.gross_income) AS gross_income,
               SUM(pi.bpjs_kes_employee) AS bpjs_kes_employee,
               SUM(pi.bpjs_kes_company) AS bpjs_kes_company,
               SUM(pi.bpjs_jht_employee) AS bpjs_jht_employee,
               SUM(pi.bpjs_jht_company) AS bpjs_jht_company,
               SUM(pi.bpjs_jp_employee) AS bpjs_jp_employee,
               SUM(pi.bpjs_jp_company) AS bpjs_jp_company,
               SUM(pi.bpjs_jkk) AS bpjs_jkk,
               SUM(pi.bpjs_jkm) AS bpjs_jkm,
               SUM(pi.pph21_amount) AS pph21_amount
        FROM payroll_items pi
        JOIN users u ON u.id = pi.user_id
        LEFT JOIN employee_details ed ON ed.user_id = u.id
        WHERE ${where.join(' AND ')}
        GROUP BY u.id, u.employee_id, u.name, ed.department, ed.division, ed.position,
                 ed.npwp, ed.tax_status, ed.bpjs_kesehatan_no, ed.bpjs_ketenagakerjaan_no,
                 ed.bpjs_kes_enrolled, ed.bpjs_jht_enrolled, ed.bpjs_jp_enrolled,
                 ed.bpjs_jkk_enrolled, ed.bpjs_jkm_enrolled, ed.pph21_enabled
        ORDER BY u.name ASC
    `, params);

    const records = result.rows.map((row) => {
        const kesEmployee = money(row.bpjs_kes_employee);
        const kesCompany = money(row.bpjs_kes_company);
        const jhtEmployee = money(row.bpjs_jht_employee);
        const jhtCompany = money(row.bpjs_jht_company);
        const jpEmployee = money(row.bpjs_jp_employee);
        const jpCompany = money(row.bpjs_jp_company);
        const jkk = money(row.bpjs_jkk);
        const jkm = money(row.bpjs_jkm);
        const employeeTotal = kesEmployee + jhtEmployee + jpEmployee;
        const companyTotal = kesCompany + jhtCompany + jpCompany + jkk + jkm;
        return {
            user_id: row.user_id,
            employee_id: row.employee_id,
            name: row.name,
            department: row.department || '',
            division: row.division || '',
            position: row.position || '',
            npwp: row.npwp || '',
            tax_status: row.tax_status || 'TK/0',
            bpjs_kesehatan_no: row.bpjs_kesehatan_no || '',
            bpjs_ketenagakerjaan_no: row.bpjs_ketenagakerjaan_no || '',
            bpjs_kes_enrolled: row.bpjs_kes_enrolled !== false,
            bpjs_jht_enrolled: row.bpjs_jht_enrolled !== false,
            bpjs_jp_enrolled: row.bpjs_jp_enrolled !== false,
            bpjs_jkk_enrolled: row.bpjs_jkk_enrolled !== false,
            bpjs_jkm_enrolled: row.bpjs_jkm_enrolled !== false,
            pph21_enabled: row.pph21_enabled !== false,
            basic_salary: money(row.basic_salary),
            gross_income: money(row.gross_income),
            bpjs_kes_employee: kesEmployee,
            bpjs_kes_company: kesCompany,
            bpjs_jht_employee: jhtEmployee,
            bpjs_jht_company: jhtCompany,
            bpjs_jp_employee: jpEmployee,
            bpjs_jp_company: jpCompany,
            bpjs_jkk: jkk,
            bpjs_jkm: jkm,
            bpjs_employee_total: employeeTotal,
            bpjs_company_total: companyTotal,
            bpjs_total: employeeTotal + companyTotal,
            pph21_amount: money(row.pph21_amount)
        };
    });

    const summary = records.reduce((acc, row) => {
        acc.employee_count += 1;
        acc.basic_salary += row.basic_salary;
        acc.gross_income += row.gross_income;
        acc.bpjs_kes_employee += row.bpjs_kes_employee;
        acc.bpjs_kes_company += row.bpjs_kes_company;
        acc.bpjs_jht_employee += row.bpjs_jht_employee;
        acc.bpjs_jht_company += row.bpjs_jht_company;
        acc.bpjs_jp_employee += row.bpjs_jp_employee;
        acc.bpjs_jp_company += row.bpjs_jp_company;
        acc.bpjs_jkk += row.bpjs_jkk;
        acc.bpjs_jkm += row.bpjs_jkm;
        acc.bpjs_employee_total += row.bpjs_employee_total;
        acc.bpjs_company_total += row.bpjs_company_total;
        acc.bpjs_total += row.bpjs_total;
        acc.pph21_amount += row.pph21_amount;
        if (row.pph21_amount > 0) acc.pph_employee_count += 1;
        return acc;
    }, emptyStatutorySummary());

    return {
        records,
        summary,
        source: resolved.source,
        run_status: resolved.runs.every((row) => row.status === 'finalized') ? 'finalized' : 'draft'
    };
}

function emptyStatutorySummary() {
    return {
        employee_count: 0,
        basic_salary: 0,
        gross_income: 0,
        bpjs_kes_employee: 0,
        bpjs_kes_company: 0,
        bpjs_jht_employee: 0,
        bpjs_jht_company: 0,
        bpjs_jp_employee: 0,
        bpjs_jp_company: 0,
        bpjs_jkk: 0,
        bpjs_jkm: 0,
        bpjs_employee_total: 0,
        bpjs_company_total: 0,
        bpjs_total: 0,
        pph21_amount: 0,
        pph_employee_count: 0
    };
}

function statusLabel(status) {
    if (status === 'active') return 'Aktif';
    if (status === 'paid_off') return 'Lunas';
    if (status === 'cancelled') return 'Dibatalkan';
    return status || '-';
}

function periodLabel(period) {
    return period === 'weekly' ? 'Mingguan' : 'Bulanan';
}

async function sendExcel(res, filename, title, subtitle, headers, rows) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(title.slice(0, 31));
    sheet.mergeCells(1, 1, 1, headers.length);
    sheet.getCell('A1').value = title;
    sheet.getCell('A1').font = { bold: true, size: 14 };
    sheet.getCell('A2').value = subtitle;
    sheet.addRow([]);
    const headerRow = sheet.addRow(headers);
    headerRow.font = { bold: true };
    rows.forEach((row) => sheet.addRow(row));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
    await workbook.xlsx.write(res);
    res.end();
}

router.get('/loans', authenticateToken, canViewReports, async (req, res) => {
    try {
        res.json(await fetchLoanReport(loanFilters(req)));
    } catch (error) {
        console.error('Loan report error:', error);
        res.status(500).json({ error: 'Gagal memuat laporan pinjaman' });
    }
});

router.get('/export/loans/excel', authenticateToken, canViewReports, async (req, res) => {
    try {
        const data = await fetchLoanReport(loanFilters(req));
        await sendExcel(
            res,
            'laporan-pinjaman.xlsx',
            'LAPORAN REKAP PINJAMAN',
            `Total pinjaman ${data.summary.total_loans} | Sisa ${data.summary.total_remaining}`,
            ['No', 'ID', 'Nama', 'Departemen', 'Divisi', 'Tanggal', 'Jumlah', 'Cicilan', 'Periode', 'Terbayar', 'Sisa', 'Status', 'Keterangan'],
            data.records.map((row, index) => [
                index + 1, row.employee_id, row.name, row.department, row.division,
                row.loan_date || '',
                row.amount, row.installment_amount, periodLabel(row.installment_period),
                row.paid_amount, row.remaining_balance, statusLabel(row.status), row.description
            ])
        );
    } catch (error) {
        console.error('Export loan report error:', error);
        res.status(500).json({ error: 'Gagal membuat Excel laporan pinjaman' });
    }
});

router.get('/bpjs', authenticateToken, canViewReports, async (req, res) => {
    try {
        const filters = payrollFilters(req);
        if (filters.error) return res.status(400).json({ error: filters.error });
        const data = await fetchPayrollStatutory(filters);
        res.json({ ...data, year: filters.year, month: filters.month });
    } catch (error) {
        console.error('BPJS report error:', error);
        res.status(500).json({ error: 'Gagal memuat laporan BPJS' });
    }
});

router.get('/export/bpjs/excel', authenticateToken, canViewReports, async (req, res) => {
    try {
        const filters = payrollFilters(req);
        if (filters.error) return res.status(400).json({ error: filters.error });
        const data = await fetchPayrollStatutory(filters);
        await sendExcel(
            res,
            `laporan-bpjs-${filters.year}-${String(filters.month).padStart(2, '0')}.xlsx`,
            'LAPORAN BPJS',
            `Periode ${filters.month}/${filters.year} | Sumber ${data.source} | Total iuran ${data.summary.bpjs_total}`,
            ['No', 'ID', 'Nama', 'No BPJS Kes', 'No BPJS TK', 'Gaji Pokok', 'Kes Karyawan', 'Kes Perusahaan', 'JHT Karyawan', 'JHT Perusahaan', 'JP Karyawan', 'JP Perusahaan', 'JKK', 'JKM', 'Total Karyawan', 'Total Perusahaan', 'Total Iuran'],
            data.records.map((row, index) => [
                index + 1, row.employee_id, row.name, row.bpjs_kesehatan_no, row.bpjs_ketenagakerjaan_no, row.basic_salary,
                row.bpjs_kes_employee, row.bpjs_kes_company, row.bpjs_jht_employee, row.bpjs_jht_company,
                row.bpjs_jp_employee, row.bpjs_jp_company, row.bpjs_jkk, row.bpjs_jkm,
                row.bpjs_employee_total, row.bpjs_company_total, row.bpjs_total
            ])
        );
    } catch (error) {
        console.error('Export BPJS report error:', error);
        res.status(500).json({ error: 'Gagal membuat Excel laporan BPJS' });
    }
});

router.get('/pph', authenticateToken, canViewReports, async (req, res) => {
    try {
        const filters = payrollFilters(req);
        if (filters.error) return res.status(400).json({ error: filters.error });
        const data = await fetchPayrollStatutory(filters);
        res.json({ ...data, year: filters.year, month: filters.month });
    } catch (error) {
        console.error('PPH report error:', error);
        res.status(500).json({ error: 'Gagal memuat laporan PPH' });
    }
});

router.get('/export/pph/excel', authenticateToken, canViewReports, async (req, res) => {
    try {
        const filters = payrollFilters(req);
        if (filters.error) return res.status(400).json({ error: filters.error });
        const data = await fetchPayrollStatutory(filters);
        await sendExcel(
            res,
            `laporan-pph-${filters.year}-${String(filters.month).padStart(2, '0')}.xlsx`,
            'LAPORAN PPH 21',
            `Periode ${filters.month}/${filters.year} | Sumber ${data.source} | Total PPh ${data.summary.pph21_amount}`,
            ['No', 'ID', 'Nama', 'NPWP', 'Status Pajak', 'Gaji Kotor', 'JHT Karyawan', 'JP Karyawan', 'PPh 21', 'PPh Aktif'],
            data.records.map((row, index) => [
                index + 1, row.employee_id, row.name, row.npwp, row.tax_status, row.gross_income,
                row.bpjs_jht_employee, row.bpjs_jp_employee, row.pph21_amount, row.pph21_enabled ? 'Ya' : 'Tidak'
            ])
        );
    } catch (error) {
        console.error('Export PPH report error:', error);
        res.status(500).json({ error: 'Gagal membuat Excel laporan PPH' });
    }
});

module.exports = router;
