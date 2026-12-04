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

      CREATE TABLE IF NOT EXISTS local_orders (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        customer_deadline TEXT NOT NULL,
        total_amount REAL NOT NULL DEFAULT 0,
        notes TEXT,
        garments_json TEXT NOT NULL DEFAULT '[]',
        version INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS local_tasks (
        id TEXT PRIMARY KEY,
        garment_id TEXT NOT NULL,
        title TEXT NOT NULL,
        assigned_to TEXT,
        status TEXT NOT NULL DEFAULT 'TODO',
        internal_deadline TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS local_payments (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        amount REAL NOT NULL,
        method TEXT NOT NULL,
        reference TEXT,
        paid_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS outbox_operations (
        id TEXT PRIMARY KEY,
        operation_id TEXT UNIQUE NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        payload TEXT NOT NULL,
        expected_version INTEGER,
        status TEXT NOT NULL DEFAULT 'PENDING',
        retry_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        last_attempt_at TEXT,
        error_message TEXT
      );
    `);

    // Ensure expected_version column exists on older local SQLite files
    try {
      this.db.run(`ALTER TABLE outbox_operations ADD COLUMN expected_version INTEGER`);
    } catch {
      // Column already exists
    }

    this.persist();
  }

  persist() {
    if (this.dbFilePath === ':memory:' || !this.db) return;
    fs.mkdirSync(path.dirname(this.dbFilePath), { recursive: true });
    const data = this.db.export();
    fs.writeFileSync(this.dbFilePath, Buffer.from(data));
  }

  _queryAll(sql, params = []) {
    if (!this.db) return [];
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }

  _enqueueOutbox(entityType, entityId, operation, payload, expectedVersion, now) {
    const operationId = randomUUID();
    this.db.run(
      `INSERT INTO outbox_operations
        (id, operation_id, entity_type, entity_id, operation, payload, expected_version, status, retry_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, ?)`,
      [
        randomUUID(),
        operationId,
        entityType,
        entityId,
        operation,
        JSON.stringify(payload),
        expectedVersion ?? null,
        now,
      ]
    );
    return operationId;
  }

  createCustomerOffline({ name, phone, notes }) {
    if (!this.db) throw new Error('Local store not initialized');
    const customerId = randomUUID();
    const now = new Date().toISOString();
    let operationId;

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run(
        `INSERT INTO local_customers (id, name, phone, notes, version, updated_at)
         VALUES (?, ?, ?, ?, 1, ?)`,
        [customerId, name, phone, notes ?? null, now]
      );
      operationId = this._enqueueOutbox('customer', customerId, 'CREATE', { name, phone, notes }, null, now);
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

  updateCustomerOffline({ id, name, phone, notes, expectedVersion }) {
    if (!this.db) throw new Error('Local store not initialized');
    const now = new Date().toISOString();
    let operationId;

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run(
        `UPDATE local_customers
         SET name = COALESCE(?, name),
             phone = COALESCE(?, phone),
             notes = COALESCE(?, notes),
             version = version + 1,
             updated_at = ?
         WHERE id = ?`,
        [name ?? null, phone ?? null, notes ?? null, now, id]
      );
      operationId = this._enqueueOutbox(
        'customer',
        id,
        'UPDATE',
        {
          ...(name !== undefined ? { name } : {}),
          ...(phone !== undefined ? { phone } : {}),
          ...(notes !== undefined ? { notes } : {}),
        },
        expectedVersion ?? null,
        now
      );
      this.db.run('COMMIT');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }

    return { operationId };
  }

  createOrderOffline({ customerId, customerDeadline, totalAmount, notes, garments }) {
    if (!this.db) throw new Error('Local store not initialized');
    const orderId = randomUUID();
    const now = new Date().toISOString();
    const garmentsWithIds = (garments || []).map((g) => ({
      ...g,
      id: g.id || randomUUID(),
      productionStatus: 'PENDING',
      qualityStatus: 'PENDING',
      fulfilmentStatus: 'NOT_READY',
    }));
    let operationId;

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run(
        `INSERT INTO local_orders (id, customer_id, status, customer_deadline, total_amount, notes, garments_json, version, updated_at)
         VALUES (?, ?, 'ACTIVE', ?, ?, ?, ?, 1, ?)`,
        [orderId, customerId, customerDeadline, totalAmount, notes ?? null, JSON.stringify(garmentsWithIds), now]
      );
      operationId = this._enqueueOutbox(
        'order',
        orderId,
        'CREATE',
        { customerId, customerDeadline, totalAmount, notes, garments: garmentsWithIds },
        null,
        now
      );
      this.db.run('COMMIT');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }

    return {
      order: {
        id: orderId,
        customerId,
        status: 'ACTIVE',
        customerDeadline,
        totalAmount,
        notes: notes ?? null,
        garments: garmentsWithIds,
        version: 1,
      },
      operationId,
    };
  }

  updateOrderOffline({ id, status, customerDeadline, totalAmount, notes, expectedVersion }) {
    if (!this.db) throw new Error('Local store not initialized');
    const now = new Date().toISOString();
    let operationId;

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run(
        `UPDATE local_orders
         SET status = COALESCE(?, status),
             customer_deadline = COALESCE(?, customer_deadline),
             total_amount = COALESCE(?, total_amount),
             notes = COALESCE(?, notes),
             version = version + 1,
             updated_at = ?
         WHERE id = ?`,
        [status ?? null, customerDeadline ?? null, totalAmount ?? null, notes ?? null, now, id]
      );
      operationId = this._enqueueOutbox(
        'order',
        id,
        'UPDATE',
        {
          ...(status !== undefined ? { status } : {}),
          ...(customerDeadline !== undefined ? { customerDeadline } : {}),
          ...(totalAmount !== undefined ? { totalAmount } : {}),
          ...(notes !== undefined ? { notes } : {}),
        },
        expectedVersion ?? null,
        now
      );
      this.db.run('COMMIT');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }

    return { operationId };
  }

  createTaskOffline({ garmentId, assignedTo, title, internalDeadline }) {
    if (!this.db) throw new Error('Local store not initialized');
    const taskId = randomUUID();
    const now = new Date().toISOString();
    let operationId;

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run(
        `INSERT INTO local_tasks (id, garment_id, title, assigned_to, status, internal_deadline, version, updated_at)
         VALUES (?, ?, ?, ?, 'TODO', ?, 1, ?)`,
        [taskId, garmentId, title, assignedTo ?? null, internalDeadline ?? null, now]
      );
      operationId = this._enqueueOutbox(
        'task',
        taskId,
        'CREATE',
        { garmentId, assignedTo: assignedTo ?? null, title, internalDeadline: internalDeadline ?? null },
        null,
        now
      );
      this.db.run('COMMIT');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }

    return { task: { id: taskId, garmentId, title, assignedTo: assignedTo ?? null, status: 'TODO' }, operationId };
  }

  updateTaskOffline({ id, status, assignedTo, notes, expectedVersion }) {
    if (!this.db) throw new Error('Local store not initialized');
    const now = new Date().toISOString();
    let operationId;

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run(
        `UPDATE local_tasks
         SET status = COALESCE(?, status),
             assigned_to = COALESCE(?, assigned_to),
             version = version + 1,
             updated_at = ?
         WHERE id = ?`,
        [status ?? null, assignedTo ?? null, now, id]
      );
      operationId = this._enqueueOutbox(
        'task',
        id,
        'UPDATE',
        {
          ...(status !== undefined ? { status } : {}),
          ...(assignedTo !== undefined ? { assignedTo } : {}),
          ...(notes !== undefined ? { notes } : {}),
        },
        expectedVersion ?? null,
        now
      );
      this.db.run('COMMIT');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }

    return { operationId };
  }

  recordPaymentOffline({ orderId, amount, method, reference, paidAt }) {
    if (!this.db) throw new Error('Local store not initialized');
    const paymentId = randomUUID();
    const now = new Date().toISOString();
    const paidAtIso = paidAt || now;
    let operationId;

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run(
        `INSERT INTO local_payments (id, order_id, amount, method, reference, paid_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [paymentId, orderId, amount, method, reference ?? null, paidAtIso, now]
      );
      operationId = this._enqueueOutbox(
        'payment',
        paymentId,
        'CREATE',
        { orderId, amount, method, reference, paidAt: paidAtIso },
        null,
        now
      );
      this.db.run('COMMIT');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }

    return { payment: { id: paymentId, orderId, amount, method, reference, paidAt: paidAtIso }, operationId };
  }

  listLocalCustomers() {
    return this._queryAll(
      `SELECT id, name, phone, notes, version, updated_at FROM local_customers ORDER BY updated_at DESC`
    );
  }

  listLocalOrders() {
    const rows = this._queryAll(
      `SELECT id, customer_id, status, customer_deadline, total_amount, notes, garments_json, version, updated_at
       FROM local_orders ORDER BY customer_deadline ASC`
    );
    return rows.map((r) => ({
      id: r.id,
      customerId: r.customer_id,
      status: r.status,
      customerDeadline: r.customer_deadline,
      totalAmount: r.total_amount,
      notes: r.notes,
      garments: JSON.parse(r.garments_json || '[]'),
      version: r.version,
      updatedAt: r.updated_at,
    }));
  }

  listLocalTasks() {
    return this._queryAll(
      `SELECT id, garment_id, title, assigned_to, status, internal_deadline, version, updated_at
       FROM local_tasks ORDER BY updated_at DESC`
    );
  }

  listLocalPayments(orderId) {
    if (orderId) {
      return this._queryAll(
        `SELECT id, order_id, amount, method, reference, paid_at, created_at
         FROM local_payments WHERE order_id = ? ORDER BY paid_at DESC`,
        [orderId]
      );
    }
    return this._queryAll(
      `SELECT id, order_id, amount, method, reference, paid_at, created_at FROM local_payments ORDER BY paid_at DESC`
    );
  }

  listPendingOutbox() {
    const rows = this._queryAll(
      `SELECT operation_id, entity_type, entity_id, operation, payload, expected_version, status, retry_count, created_at
       FROM outbox_operations WHERE status = 'PENDING' ORDER BY created_at ASC`
    );
    return rows.map((obj) => ({
      operationId: obj.operation_id,
      entityType: obj.entity_type,
      entityId: obj.entity_id,
      operation: obj.operation,
      payload: JSON.parse(obj.payload),
      ...(obj.expected_version ? { expectedVersion: obj.expected_version } : {}),
      status: obj.status,
      retryCount: obj.retry_count,
      createdAt: obj.created_at,
    }));
  }

  listConflictOutbox() {
    const rows = this._queryAll(
      `SELECT operation_id, entity_type, entity_id, operation, payload, expected_version, status, retry_count, created_at, last_attempt_at, error_message
       FROM outbox_operations WHERE status IN ('CONFLICT', 'REJECTED') ORDER BY created_at DESC`
    );
    return rows.map((obj) => ({
      operationId: obj.operation_id,
      entityType: obj.entity_type,
      entityId: obj.entity_id,
      operation: obj.operation,
      payload: JSON.parse(obj.payload),
      expectedVersion: obj.expected_version,
      status: obj.status,
      retryCount: obj.retry_count,
      createdAt: obj.created_at,
      lastAttemptAt: obj.last_attempt_at,
      errorMessage: obj.error_message,
    }));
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

  markOperationsFailed(items) {
    if (!this.db || !items.length) return;
    const now = new Date().toISOString();
    this.db.run('BEGIN TRANSACTION');
    try {
      for (const item of items) {
        this.db.run(
          `UPDATE outbox_operations
           SET status = ?, retry_count = retry_count + 1, last_attempt_at = ?, error_message = ?
           WHERE operation_id = ?`,
          [item.status, now, item.errorMessage || 'Sync failed', item.operationId]
        );
      }
      this.db.run('COMMIT');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  retryOutboxOperation(operationId) {
    if (!this.db) return;
    this.db.run(
      `UPDATE outbox_operations
       SET status = 'PENDING', expected_version = NULL, error_message = NULL
       WHERE operation_id = ?`,
      [operationId]
    );
    this.persist();
  }

  markOperationsAttempted(operationIds, errorMessage) {
    if (!this.db || !operationIds.length) return;
    const now = new Date().toISOString();
    this.db.run('BEGIN TRANSACTION');
    try {
      for (const opId of operationIds) {
        this.db.run(
          `UPDATE outbox_operations
           SET retry_count = retry_count + 1, last_attempt_at = ?, error_message = ?
           WHERE operation_id = ? AND status = 'PENDING'`,
          [now, errorMessage || 'Network sync failed', opId]
        );
      }
      this.db.run('COMMIT');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  dismissOutboxOperation(operationId) {
    if (!this.db) return;
    this.db.run(`DELETE FROM outbox_operations WHERE operation_id = ?`, [operationId]);
    this.persist();
  }

  getLastSyncedAt() {
    const rows = this._queryAll(`SELECT value FROM sync_meta WHERE key = 'last_synced_at'`);
    return rows.length ? rows[0].value : null;
  }

  _hasLocalSyncState(entityId) {
    const rows = this._queryAll(
      `SELECT 1 FROM outbox_operations WHERE entity_id = ? AND status IN ('PENDING', 'CONFLICT', 'REJECTED') LIMIT 1`,
      [entityId]
    );
    return rows.length > 0;
  }

  applyRemoteChanges({ serverTime, changes }) {
    if (!this.db) return;
    this.db.run('BEGIN TRANSACTION');
    try {
      for (const c of changes.customers || []) {
        if (this._hasLocalSyncState(c.id)) continue;
        this.db.run(
          `INSERT INTO local_customers (id, name, phone, notes, version, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             phone = excluded.phone,
             notes = excluded.notes,
             version = excluded.version,
             updated_at = excluded.updated_at`,
          [c.id, c.name, c.phone, c.notes ?? null, c.version ?? 1, c.updatedAt]
        );
      }

      for (const o of changes.orders || []) {
        if (this._hasLocalSyncState(o.id)) continue;
        this.db.run(
          `INSERT INTO local_orders (id, customer_id, status, customer_deadline, total_amount, notes, garments_json, version, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             customer_id = excluded.customer_id,
             status = excluded.status,
             customer_deadline = excluded.customer_deadline,
             total_amount = excluded.total_amount,
             notes = excluded.notes,
             garments_json = excluded.garments_json,
             version = excluded.version,
             updated_at = excluded.updated_at`,
          [
            o.id,
            o.customerId,
            o.status,
            o.customerDeadline,
            Number(o.totalAmount ?? 0),
            o.notes ?? null,
            JSON.stringify(o.garments || []),
            o.version ?? 1,
            o.updatedAt,
          ]
        );
      }

      for (const t of changes.tasks || []) {
        if (this._hasLocalSyncState(t.id)) continue;
        this.db.run(
          `INSERT INTO local_tasks (id, garment_id, title, assigned_to, status, internal_deadline, version, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             garment_id = excluded.garment_id,
             title = excluded.title,
             assigned_to = excluded.assigned_to,
             status = excluded.status,
             internal_deadline = excluded.internal_deadline,
             version = excluded.version,
             updated_at = excluded.updated_at`,
          [
            t.id,
            t.garmentId,
            t.title,
            t.assignedToId ?? null,
            t.status,
            t.internalDeadline ?? null,
            t.version ?? 1,
            t.updatedAt,
          ]
        );
      }

      for (const p of changes.payments || []) {
        this.db.run(
          `INSERT INTO local_payments (id, order_id, amount, method, reference, paid_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO NOTHING`,
          [p.id, p.orderId, Number(p.amount), p.method, p.reference ?? null, p.paidAt, p.createdAt]
        );
      }

      if (serverTime) {
        this.db.run(
          `INSERT INTO sync_meta (key, value) VALUES ('last_synced_at', ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
          [serverTime]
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
