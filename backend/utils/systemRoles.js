async function ensureLockedRole(pool, name, label, permissionKey) {
    await pool.query(`
        INSERT INTO roles (name, label, is_system)
        VALUES ($1, $2, true)
        ON CONFLICT (name) DO NOTHING
    `, [name, label]);

    await pool.query(`
        UPDATE roles
        SET label = $2, is_system = true
        WHERE name = $1 AND (label IS DISTINCT FROM $2 OR is_system IS DISTINCT FROM true)
    `, [name, label]);

    await pool.query(`
        INSERT INTO role_permissions (role_id, permission_key)
        SELECT r.id, $2
        FROM roles r
        WHERE r.name = $1
        ON CONFLICT (role_id, permission_key) DO NOTHING
    `, [name, permissionKey]);

    await pool.query(`
        DELETE FROM role_permissions rp
        USING roles r
        WHERE rp.role_id = r.id
          AND r.name = $1
          AND rp.permission_key <> $2
    `, [name, permissionKey]);
}

async function ensureSystemRoles(pool) {
    await pool.query(`
        INSERT INTO roles (name, label, is_system)
        VALUES
            ('admin', 'Administrator', true),
            ('employee', 'Karyawan', true),
            ('manager', 'Pimpinan / Manager', true),
            ('kiosk', 'Operator Kiosk', true),
            ('driver_activity', 'Aktivitas Driver', true)
        ON CONFLICT (name) DO NOTHING
    `);

    await ensureLockedRole(pool, 'kiosk', 'Operator Kiosk', 'admin.kiosk');
    await ensureLockedRole(pool, 'driver_activity', 'Aktivitas Driver', 'admin.driver_activities');
}

module.exports = { ensureSystemRoles };
