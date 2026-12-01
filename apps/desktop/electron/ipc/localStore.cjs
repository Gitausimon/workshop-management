const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const initSqlJs = require('sql.js');

class LocalWorkshopStore {
  constructor(dbFilePath) {
    this.dbFilePath = dbFilePath;
    this.db = null;
  }

  async init() {
    const SQL = await initSqlJs();
    if (this.dbFilePath !== ':memory:' && fs.existsSync(this.dbFilePath)) {
      const buffer = fs.readFileSync(this.dbFilePath);
      this.db = new SQL.Database(buffer);
    } else {
      this.db = new SQL.Database();
    }

    this.db.run(`
      CREATE TABLE IF NOT EXISTS local_customers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        notes TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS outbox_operations (
        id TEXT PRIMARY KEY,
        operation_id TEXT UNIQUE NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        retry_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        last_attempt_at TEXT,
        error_message TEXT
      );
    `);

    this.persist();
  }

  persist() {
    if (this.dbFilePath === ':memory:' || !this.db) return;
    fs.mkdirSync(path.dirname(this.dbFilePath), { recursive: true });
    const data = this.db.export();
    fs.writeFileSync(this.dbFilePath, Buffer.from(data));
  }

  createCustomerOffline({ name, phone, notes }) {
    if (!this.db) throw new Error('Local store not initialized');
    const customerId = randomUUID();
    const operationId = randomUUID();
    const now = new Date().toISOString();

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run(
        `INSERT INTO local_customers (id, name, phone, notes, version, updated_at)
         VALUES (?, ?, ?, ?, 1, ?)`,
        [customerId, name, phone, notes ?? null, now]
      );

      const payload = JSON.stringify({ name, phone, notes });
      this.db.run(
        `INSERT INTO outbox_operations
          (id, operation_id, entity_type, entity_id, operation, payload, status, retry_count, created_at)
         VALUES (?, ?, 'customer', ?, 'CREATE', ?, 'PENDING', 0, ?)`,
        [randomUUID(), operationId, customerId, payload, now]
      );

      this.db.run('COMMIT');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }

    return {
      customer: { id: customerId, name, phone, notes: notes ?? null, version: 1, updated_at: now },
      operationId,
    };
  }

  listLocalCustomers() {
    if (!this.db) return [];
    const res = this.db.exec(
      `SELECT id, name, phone, notes, version, updated_at FROM local_customers ORDER BY updated_at DESC`
    );
    if (!res.length) return [];
    const cols = res[0].columns;
    return res[0].values.map((row) =>
      Object.fromEntries(cols.map((c, idx) => [c, row[idx]]))
    );
  }

  listPendingOutbox() {
    if (!this.db) return [];
    const res = this.db.exec(
      `SELECT operation_id, entity_type, entity_id, operation, payload, status, retry_count, created_at
       FROM outbox_operations WHERE status = 'PENDING' ORDER BY created_at ASC`
    );
    if (!res.length) return [];
    const cols = res[0].columns;
    return res[0].values.map((row) => {
      const obj = Object.fromEntries(cols.map((c, idx) => [c, row[idx]]));
      return {
        operationId: obj.operation_id,
        entityType: obj.entity_type,
        entityId: obj.entity_id,
        operation: obj.operation,
        payload: JSON.parse(obj.payload),
        status: obj.status,
        retryCount: obj.retry_count,
        createdAt: obj.created_at,
      };
    });
  }

  markOperationsSynced(operationIds) {
    if (!this.db || !operationIds.length) return;
    const now = new Date().toISOString();
    this.db.run('BEGIN TRANSACTION');
    try {
      for (const opId of operationIds) {
        this.db.run(
          `UPDATE outbox_operations SET status = 'SYNCED', last_attempt_at = ? WHERE operation_id = ?`,
          [now, opId]
        );
      }
      this.db.run('COMMIT');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }
}

module.exports = { LocalWorkshopStore };

