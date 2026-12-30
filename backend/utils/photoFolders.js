const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const UPLOADS_ROOT = path.join(__dirname, '../uploads');
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg']);

const PHOTO_FOLDERS = [
    { key: 'attendance', label: 'Foto Absensi', description: 'Selfie check-in dan check-out' },
    { key: 'tracking', label: 'Foto Tracking', description: 'Foto check-in dan check-out kunjungan' },
    { key: 'manual_attendance', label: 'Foto Absensi Manual', description: 'Lampiran absensi manual' },
    { key: 'leave', label: 'Foto Izin & Cuti', description: 'Lampiran pengajuan izin dan cuti' },
    { key: 'profiles', label: 'Foto Profil', description: 'Foto profil karyawan' },
    { key: 'logo', label: 'Logo', description: 'Logo perusahaan dan login' },
    { key: 'recruitment', label: 'Foto Recruitment', description: 'Berkas foto pelamar' },
    { key: 'assets', label: 'Foto Aset', description: 'Foto inventaris aset' },
];

function ensureUploadsRoot() {
    if (!fs.existsSync(UPLOADS_ROOT)) {
        fs.mkdirSync(UPLOADS_ROOT, { recursive: true });
    }
}

function resolvePhotoFolder(folderKey) {
    ensureUploadsRoot();
    if (!folderKey || folderKey === 'all') {
        return { key: 'all', label: 'Semua Foto Aplikasi', dir: UPLOADS_ROOT };
    }
    const folder = PHOTO_FOLDERS.find((item) => item.key === folderKey);
    if (!folder) return null;
    const dir = path.join(UPLOADS_ROOT, folder.key);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const resolved = path.resolve(dir);
    const root = path.resolve(UPLOADS_ROOT);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
    return { ...folder, dir: resolved };
}

function listImageFiles(dir) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && IMAGE_EXT.has(path.extname(entry.name).toLowerCase()))
        .map((entry) => {
            const fullPath = path.join(dir, entry.name);
            const stat = fs.statSync(fullPath);
            return {
                name: entry.name,
                size: stat.size,
                modified_at: stat.mtime.toISOString(),
            };
        })
        .sort((a, b) => new Date(b.modified_at) - new Date(a.modified_at));
}

function countImages(dir) {
    return listImageFiles(dir).length;
}

function canOpenNativeFolder() {
    if (process.platform === 'win32' || process.platform === 'darwin') return true;
    return Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
}

function openNativeFolder(dir) {
    return new Promise((resolve, reject) => {
        let command;
        let args;
        if (process.platform === 'win32') {
            command = 'explorer.exe';
            args = [dir];
        } else if (process.platform === 'darwin') {
            command = 'open';
            args = [dir];
        } else {
            command = 'xdg-open';
            args = [dir];
        }
        const child = spawn(command, args, { detached: true, stdio: 'ignore' });
        child.on('error', reject);
        child.unref();
        resolve();
    });
}

function getPhotoFolderSummary() {
    ensureUploadsRoot();
    const folders = PHOTO_FOLDERS.map((folder) => {
        const resolved = resolvePhotoFolder(folder.key);
        return {
            key: folder.key,
            label: folder.label,
            description: folder.description,
            path: resolved.dir,
            file_count: countImages(resolved.dir),
        };
    });
    return {
        root_path: path.resolve(UPLOADS_ROOT),
        can_open_folder: canOpenNativeFolder(),
        platform: process.platform,
        total_files: folders.reduce((sum, folder) => sum + folder.file_count, 0),
        folders,
    };
}

function safePhotoFileName(name) {
    const raw = String(name || '');
    const base = path.basename(raw);
    if (!base || base !== raw) return null;
    if (!IMAGE_EXT.has(path.extname(base).toLowerCase())) return null;
    return base;
}

function deleteImageFile(folderKey, fileName) {
    const folder = resolvePhotoFolder(folderKey);
    const safeName = safePhotoFileName(fileName);
    if (!folder || folder.key === 'all' || !safeName) return null;
    const fullPath = path.resolve(folder.dir, safeName);
    if (!fullPath.startsWith(folder.dir + path.sep)) return null;
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
        return { deleted: 0, paths: [] };
    }
    fs.unlinkSync(fullPath);
    return { deleted: 1, paths: [`/uploads/${folder.key}/${safeName}`] };
}

function deleteFolderImages(folderKey) {
    const folder = resolvePhotoFolder(folderKey);
    if (!folder || folder.key === 'all') return null;
    const files = listImageFiles(folder.dir);
    const paths = [];
    files.forEach((file) => {
        const fullPath = path.join(folder.dir, file.name);
        if (fs.existsSync(fullPath)) {
            fs.unlinkSync(fullPath);
            paths.push(`/uploads/${folder.key}/${file.name}`);
        }
    });
    return { deleted: paths.length, paths, folder: folder.key };
}

function deleteAllPhotoImages() {
    let deleted = 0;
    const paths = [];
    PHOTO_FOLDERS.forEach((folder) => {
        const result = deleteFolderImages(folder.key);
        deleted += result.deleted;
        paths.push(...result.paths);
    });
    return { deleted, paths };
}

async function clearPhotoReferences(pool, paths, folderKey = null) {
    if (!pool) return;
    const exactPaths = Array.isArray(paths) ? paths.filter(Boolean) : [];
    const likePrefix = folderKey && folderKey !== 'all' ? `/uploads/${folderKey}/%` : null;

    const run = async (sql, params) => {
        try {
            await pool.query(sql, params);
        } catch (error) {
            console.warn('Clear photo reference skipped:', error.message);
        }
    };

    if (exactPaths.length > 0) {
        await run(`UPDATE attendance_records SET photo_path = 'manual' WHERE photo_path = ANY($1::text[])`, [exactPaths]);
        await run(`UPDATE leave_requests SET attachment_path = NULL WHERE attachment_path = ANY($1::text[])`, [exactPaths]);
        await run(`UPDATE manual_attendances SET attachment_path = NULL WHERE attachment_path = ANY($1::text[])`, [exactPaths]);
        await run(`UPDATE users SET photo = NULL WHERE photo = ANY($1::text[])`, [exactPaths]);
        await run(`UPDATE candidates SET photo_path = NULL WHERE photo_path = ANY($1::text[])`, [exactPaths]);
        await run(`UPDATE assets SET photo_path = NULL WHERE photo_path = ANY($1::text[])`, [exactPaths]);
        await run(`UPDATE driver_tracking SET checkin_photo_path = NULL WHERE checkin_photo_path = ANY($1::text[])`, [exactPaths]);
        await run(`UPDATE driver_tracking SET checkout_photo_path = NULL WHERE checkout_photo_path = ANY($1::text[])`, [exactPaths]);
        await run(`UPDATE settings SET value = '' WHERE value = ANY($1::text[])`, [exactPaths]);
    }

    if (likePrefix) {
        await run(`UPDATE attendance_records SET photo_path = 'manual' WHERE photo_path LIKE $1`, [likePrefix]);
        await run(`UPDATE leave_requests SET attachment_path = NULL WHERE attachment_path LIKE $1`, [likePrefix]);
        await run(`UPDATE manual_attendances SET attachment_path = NULL WHERE attachment_path LIKE $1`, [likePrefix]);
        await run(`UPDATE users SET photo = NULL WHERE photo LIKE $1`, [likePrefix]);
        await run(`UPDATE candidates SET photo_path = NULL WHERE photo_path LIKE $1`, [likePrefix]);
        await run(`UPDATE assets SET photo_path = NULL WHERE photo_path LIKE $1`, [likePrefix]);
        await run(`UPDATE driver_tracking SET checkin_photo_path = NULL WHERE checkin_photo_path LIKE $1`, [likePrefix]);
        await run(`UPDATE driver_tracking SET checkout_photo_path = NULL WHERE checkout_photo_path LIKE $1`, [likePrefix]);
        await run(`UPDATE settings SET value = '' WHERE value LIKE $1`, [likePrefix]);
    } else if (folderKey === 'all') {
        for (const folder of PHOTO_FOLDERS) {
            await clearPhotoReferences(pool, [], folder.key);
        }
    }
}

function listPhotoFolderFiles(folderKey, page = 1, pageSize = 40) {
    const folder = resolvePhotoFolder(folderKey);
    if (!folder || folder.key === 'all') return null;
    const files = listImageFiles(folder.dir).map((file) => ({
        ...file,
        url: `/uploads/${folder.key}/${file.name}`,
    }));
    const safePageSize = Math.min(80, Math.max(1, Number(pageSize) || 40));
    const total = files.length;
    const totalPages = Math.max(1, Math.ceil(total / safePageSize));
    const safePage = Math.min(totalPages, Math.max(1, Number(page) || 1));
    const start = (safePage - 1) * safePageSize;
    return {
        key: folder.key,
        label: folder.label,
        path: folder.dir,
        page: safePage,
        page_size: safePageSize,
        total,
        total_pages: totalPages,
        files: files.slice(start, start + safePageSize),
    };
}

module.exports = {
    PHOTO_FOLDERS,
    resolvePhotoFolder,
    getPhotoFolderSummary,
    listPhotoFolderFiles,
    canOpenNativeFolder,
    openNativeFolder,
    deleteImageFile,
    deleteFolderImages,
    deleteAllPhotoImages,
    clearPhotoReferences,
};
