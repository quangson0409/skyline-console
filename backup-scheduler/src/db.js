/**
 * MariaDB access for STORE=mariadb (Kolla Galera through ProxySQL on the VIP). mysql2 is loaded only here, so
 * STORE=file runs without any npm dependency.
 *
 * The adapter is the whole SQL surface the store and the lease use: query, transaction, the row lock suffix and the
 * upsert clause. test/helpers/sqlite-db.js implements the same surface on node:sqlite for the tests.
 */
const QUERY_TIMEOUT_MS = 5000;

export async function openMariaDb(db) {
  const mysql = await import('mysql2/promise');
  const pool = mysql.createPool({
    host: db.host,
    port: db.port,
    user: db.user,
    password: db.password,
    database: db.name,
    connectionLimit: 4,
    charset: 'utf8mb4',
    connectTimeout: 5000,
  });
  const run = async (conn, sql, params = []) => (await conn.query({ sql, values: params, timeout: QUERY_TIMEOUT_MS }))[0];
  await run(pool, 'SELECT 1');
  return {
    forUpdate: ' FOR UPDATE',
    onConflict: (cols) => `ON DUPLICATE KEY UPDATE ${cols.map((c) => `${c} = VALUES(${c})`).join(', ')}`,
    query: (sql, params) => run(pool, sql, params),
    async transaction(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await fn((sql, params) => run(conn, sql, params));
        await conn.commit();
        return result;
      } catch (e) {
        await conn.rollback().catch(() => {});
        throw e;
      } finally {
        conn.release();
      }
    },
    close: () => pool.end(),
  };
}
