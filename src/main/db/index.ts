import { randomBytes, scryptSync } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DIAS_PRUEBA, hoyLocalISO, sumarDias } from '../license'
import { seedInitialData } from './seed'

export type SqlValue = string | number | bigint | null | Uint8Array

/** PIN de un usuario: nunca se guarda en claro, solo el hash con su sal. */
export function hashPin(pin: string, salt: string): string {
  return scryptSync(pin, salt, 64).toString('hex')
}

export class Db {
  private constructor(private db: DatabaseSync) {}

  static open(dataDir: string): Db {
    mkdirSync(dataDir, { recursive: true })
    const db = new DatabaseSync(join(dataDir, 'fruty-pos.db'))
    db.exec('PRAGMA journal_mode = WAL')
    db.exec('PRAGMA foreign_keys = ON')
    // Con dos cajas cobrando a la vez las escrituras se enciman; que espere el turno en vez de
    // tirar SQLITE_BUSY (el bloqueo dura microsegundos porque todo es síncrono).
    db.exec('PRAGMA busy_timeout = 5000')
    const instance = new Db(db)
    instance.exec(SCHEMA)
    instance.migrate()
    instance.seed()
    instance.run("UPDATE categories SET is_daily_menu = 0 WHERE lower(name) = 'tiendita'")
    return instance
  }

  private migrate(): void {
    const optionGroupCols = this.all<{ name: string }>('PRAGMA table_info(option_groups)')
    if (!optionGroupCols.some((c) => c.name === 'is_price_by_size')) {
      this.exec('ALTER TABLE option_groups ADD COLUMN is_price_by_size INTEGER NOT NULL DEFAULT 0')
    }
    if (!optionGroupCols.some((c) => c.name === 'source_category_id')) {
      this.exec('ALTER TABLE option_groups ADD COLUMN source_category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL')
    }
    const productCols = this.all<{ name: string }>('PRAGMA table_info(products)')
    if (!productCols.some((c) => c.name === 'price_by_size')) {
      this.exec('ALTER TABLE products ADD COLUMN price_by_size INTEGER NOT NULL DEFAULT 0')
    }
    if (!productCols.some((c) => c.name === 'price_option_group_id')) {
      this.exec('ALTER TABLE products ADD COLUMN price_option_group_id INTEGER')
    }
    this.run(
      `UPDATE option_groups
       SET is_price_by_size = 1
       WHERE id IN (
         SELECT pog.option_group_id
         FROM product_option_groups pog
         JOIN products p ON p.id = pog.product_id
         WHERE p.price_by_size = 1 AND lower(trim(option_groups.name)) = 'tamaño'
       )`
    )
    this.run(
      `UPDATE products
       SET price_option_group_id = (
         SELECT pog.option_group_id
         FROM product_option_groups pog
         JOIN option_groups og ON og.id = pog.option_group_id
         WHERE pog.product_id = products.id AND lower(trim(og.name)) = 'tamaño'
         ORDER BY pog.sort
         LIMIT 1
       )
       WHERE price_by_size = 1 AND price_option_group_id IS NULL`
    )
    const categoryCols = this.all<{ name: string }>('PRAGMA table_info(categories)')
    if (!categoryCols.some((c) => c.name === 'is_daily_menu')) {
      this.exec('ALTER TABLE categories ADD COLUMN is_daily_menu INTEGER NOT NULL DEFAULT 1')
    }
    this.run("UPDATE categories SET is_daily_menu = 0 WHERE lower(name) = 'tiendita'")
    const cols = this.all<{ name: string }>('PRAGMA table_info(orders)')
    if (!cols.some((c) => c.name === 'received')) {
      this.exec('ALTER TABLE orders ADD COLUMN received REAL NOT NULL DEFAULT 0')
    }
    if (!cols.some((c) => c.name === 'nota_label')) {
      this.exec("ALTER TABLE orders ADD COLUMN nota_label TEXT NOT NULL DEFAULT ''")
    }
    if (!cols.some((c) => c.name === 'completed_at')) {
      this.exec('ALTER TABLE orders ADD COLUMN completed_at TEXT')
      this.exec('ALTER TABLE orders ADD COLUMN completed_by TEXT')
    }
    if (!cols.some((c) => c.name === 'delivered_at')) {
      this.exec('ALTER TABLE orders ADD COLUMN delivered_at TEXT')
      this.exec('ALTER TABLE orders ADD COLUMN delivered_by TEXT')
    }
    // Estados del jefe: pendiente -> completado (cocina) -> entregado (caja). Los valores viejos
    // ('open'/'paid' = cobrado sin surtir, 'completed' = surtido y ya entregado) se renombran una
    // sola vez: al no quedar filas con el valor viejo, volver a correrlo no hace nada.
    this.run("UPDATE orders SET status = 'pendiente' WHERE status IN ('open', 'paid')")
    this.run("UPDATE orders SET status = 'entregado' WHERE status = 'completed'")
    this.run("UPDATE orders SET delivered_at = completed_at, delivered_by = completed_by WHERE status = 'entregado' AND delivered_at IS NULL")
    if (!cols.some((c) => c.name === 'register_id')) {
      this.exec('ALTER TABLE orders ADD COLUMN register_id INTEGER REFERENCES terminals(id) ON DELETE SET NULL')
    }
    if (!cols.some((c) => c.name === 'printed_at')) {
      this.exec('ALTER TABLE orders ADD COLUMN printed_at TEXT')
      this.exec('ALTER TABLE orders ADD COLUMN print_count INTEGER NOT NULL DEFAULT 0')
    }
    const paymentCols = this.all<{ name: string }>('PRAGMA table_info(payments)')
    if (!paymentCols.some((c) => c.name === 'usd_amount')) {
      this.exec('ALTER TABLE payments ADD COLUMN usd_amount REAL')
    }
    if (!paymentCols.some((c) => c.name === 'change_mxn')) {
      this.exec('ALTER TABLE payments ADD COLUMN change_mxn REAL')
    }
    const incidentCols = this.all<{ name: string }>('PRAGMA table_info(employee_incidents)')
    if (!incidentCols.some((c) => c.name === 'period_id')) {
      this.exec('ALTER TABLE employee_incidents ADD COLUMN period_id INTEGER REFERENCES employee_incident_periods(id)')
    }
    const shiftCols = this.all<{ name: string }>('PRAGMA table_info(shifts)')
    if (!shiftCols.some((c) => c.name === 'cut_snapshot')) {
      this.exec('ALTER TABLE shifts ADD COLUMN cut_snapshot TEXT')
    }
    if (!shiftCols.some((c) => c.name === 'cut_deleted_at')) {
      this.exec('ALTER TABLE shifts ADD COLUMN cut_deleted_at TEXT')
    }
    this.exec('CREATE INDEX IF NOT EXISTS idx_employee_incidents_period ON employee_incidents (period_id)')
    this.exec('CREATE INDEX IF NOT EXISTS idx_orders_register ON orders (register_id)')
    // Cajas: la base es la lista de puntos de venta (caja 1, caja 2...). Cada equipo elige la
    // suya en la pantalla "¿qué caja eres?" y la manda en cada llamada para que el pedido quede
    // de quién es. Se crean las dos porque el negocio tiene dos; si sobran, se pueden dar de
    // baja en Ajustes sin que afecte a los pedidos ya guardados.
    if (this.get<{ n: number }>('SELECT COUNT(*) AS n FROM terminals')?.n === 0) {
      for (const nombre of ['Caja 1', 'Caja 2']) {
        this.run('INSERT INTO terminals (name, created_at) VALUES (?, ?)', nombre, new Date().toISOString())
      }
    }
    // Licencia: la fila es única (id = 1) y arranca con el mes de prueba incluido, para que una
    // instalación nueva se pueda usar de inmediato. Las bases que ya existen la reciben aquí la
    // primera vez que abren.
    if (this.get<{ n: number }>('SELECT COUNT(*) AS n FROM license')?.n === 0) {
      this.run('INSERT INTO license (id, cliente, expira, emitido) VALUES (1, ?, ?, ?)', '', sumarDias(hoyLocalISO(), DIAS_PRUEBA), hoyLocalISO())
    }
    // Limpieza: pedidos que quedaron 'pendiente' sin nada del menú del día (papas, tiendita,
    // hielo, bebidas) nunca fueron a la cocina, así que se marcan entregados de una vez; si no se
    // quedarían atascados sin poder completarse ni entregarse.
    this.run(
      `UPDATE orders
          SET status = 'entregado',
              delivered_at = COALESCE(delivered_at, created_at),
              delivered_by = COALESCE(delivered_by, 'inmediato')
        WHERE status = 'pendiente'
          AND id NOT IN (
            SELECT oi.order_id
              FROM order_items oi
              LEFT JOIN products p ON p.id = oi.product_id
              LEFT JOIN categories c ON c.id = p.category_id
             WHERE c.is_daily_menu = 1 AND lower(c.name) <> 'bebidas'
          )`
    )
    this.migrateCompletePin()
    // Llaves de una versión vieja que nadie leía y que además se filtering en /api/settings.
    this.run("DELETE FROM settings WHERE key IN ('operator_pin', 'tunnel')")
  }

  /**
   * El PIN de completado se guardaba en claro (y se devolvía en /api/settings). Se pasa a hash;
   * si ya había uno puesto se convierte aquí para que no vuelva a quedar en claro en la base.
   */
  private migrateCompletePin(): void {
    if (this.get("SELECT value FROM settings WHERE key = 'orders_complete_pin_hash'")) return
    const row = this.get<{ value: string }>("SELECT value FROM settings WHERE key = 'orders_complete_pin'")
    if (!row) return
    let pin = ''
    try {
      const parsed: unknown = JSON.parse(row.value)
      pin = typeof parsed === 'string' ? parsed : ''
    } catch {
      pin = row.value
    }
    this.run("DELETE FROM settings WHERE key = 'orders_complete_pin'")
    if (pin === '') return
    const salt = randomBytes(16).toString('hex')
    this.run(
      'INSERT INTO settings (key, value) VALUES (?, ?)',
      'orders_complete_pin_hash',
      `${salt}:${hashPin(pin, salt)}`
    )
  }

  exec(sql: string): void {
    this.db.exec(sql)
  }

  all<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): T[] {
    return this.db.prepare(sql).all(...params) as unknown as T[]
  }

  get<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): T | undefined {
    return this.db.prepare(sql).get(...params) as unknown as T | undefined
  }

  run(sql: string, ...params: SqlValue[]): { changes: number | bigint; lastInsertRowid: number | bigint } {
    return this.db.prepare(sql).run(...params)
  }

  withTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (err) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // la transacción ya no se puede revertir
      }
      throw err
    }
  }

  close(): void {
    this.db.close()
  }

  private seed(): void {
    const current = this.get<{ c: number }>('SELECT COUNT(*) AS c FROM categories')
    const count = current?.c ?? 0
    if (count === 0) seedInitialData(this)
  }
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  is_daily_menu INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS option_groups (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  min_select  INTEGER NOT NULL DEFAULT 1,
  max_select  INTEGER NOT NULL DEFAULT 1,
  is_required INTEGER NOT NULL DEFAULT 1,
  is_price_by_size INTEGER NOT NULL DEFAULT 0,
  source_category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS option_group_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id    INTEGER NOT NULL REFERENCES option_groups(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  price_delta REAL NOT NULL DEFAULT 0,
  sort        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  base_price  REAL NOT NULL DEFAULT 0,
  price_by_size INTEGER NOT NULL DEFAULT 0,
  price_option_group_id INTEGER,
  description TEXT DEFAULT '',
  image_path  TEXT DEFAULT '',
  is_active   INTEGER NOT NULL DEFAULT 1,
  sort        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS product_option_groups (
  product_id     INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  option_group_id INTEGER NOT NULL REFERENCES option_groups(id) ON DELETE CASCADE,
  sort           INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, option_group_id)
);

CREATE TABLE IF NOT EXISTS daily_menu (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id     INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sell_date      TEXT NOT NULL,
  price_override REAL,
  UNIQUE (product_id, sell_date)
);
CREATE INDEX IF NOT EXISTS idx_daily_menu_date ON daily_menu (sell_date);

CREATE TABLE IF NOT EXISTS shifts (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  opened_at        TEXT NOT NULL,
  closed_at        TEXT,
  cashier_name     TEXT DEFAULT '',
  opening_cash     REAL NOT NULL DEFAULT 0,
  closing_declared REAL,
  cut_snapshot     TEXT,
  cut_deleted_at   TEXT,
  status           TEXT NOT NULL DEFAULT 'open'
);

CREATE TABLE IF NOT EXISTS employee_incident_periods (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  start_date  TEXT NOT NULL UNIQUE,
  end_date    TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS employee_incidents (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_id         INTEGER NOT NULL REFERENCES shifts(id),
  period_id        INTEGER REFERENCES employee_incident_periods(id),
  work_date        TEXT NOT NULL,
  employee_name    TEXT NOT NULL,
  work_shift       TEXT NOT NULL,
  incident         TEXT NOT NULL,
  medical_expenses REAL NOT NULL DEFAULT 0,
  vacation         INTEGER NOT NULL DEFAULT 0,
  comments         TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_employee_incidents_work_date ON employee_incidents (work_date DESC, id DESC);

CREATE TABLE IF NOT EXISTS orders (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number INTEGER NOT NULL UNIQUE,
  created_at   TEXT NOT NULL,
  paid_at      TEXT,
  status       TEXT NOT NULL DEFAULT 'pendiente',
  subtotal     REAL NOT NULL DEFAULT 0,
  iva          REAL NOT NULL DEFAULT 0,
  total        REAL NOT NULL DEFAULT 0,
  notes        TEXT DEFAULT '',
  received     REAL NOT NULL DEFAULT 0,
  shift_id     INTEGER REFERENCES shifts(id) ON DELETE SET NULL,
  register_id  INTEGER REFERENCES terminals(id) ON DELETE SET NULL,
  printed_at   TEXT,
  print_count  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at);
CREATE INDEX IF NOT EXISTS idx_orders_shift ON orders (shift_id);
CREATE TABLE IF NOT EXISTS order_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id   INTEGER,
  product_name TEXT NOT NULL,
  unit_price   REAL NOT NULL,
  qty          INTEGER NOT NULL DEFAULT 1,
  subtotal     REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id);

CREATE TABLE IF NOT EXISTS order_item_options (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  order_item_id INTEGER NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  option_name   TEXT NOT NULL,
  price_delta   REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  method   TEXT NOT NULL,
  amount   REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  type       TEXT NOT NULL,
  message    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppliers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  contact    TEXT NOT NULL DEFAULT '',
  notes      TEXT NOT NULL DEFAULT '',
  is_active  INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS supplier_payments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  shift_id    INTEGER NOT NULL REFERENCES shifts(id),
  method      TEXT NOT NULL,
  amount      REAL NOT NULL,
  concept     TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  created_by  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_shift ON supplier_payments (shift_id);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_supplier ON supplier_payments (supplier_id);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_created ON supplier_payments (created_at);

CREATE TABLE IF NOT EXISTS terminals (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  is_active  INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS license (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  cliente     TEXT    NOT NULL DEFAULT '',
  codigo      TEXT    NOT NULL DEFAULT '',
  expira      TEXT    NOT NULL DEFAULT '',
  emitido     TEXT    NOT NULL DEFAULT '',
  bloqueada   INTEGER NOT NULL DEFAULT 0,
  caja        TEXT    NOT NULL DEFAULT '',
  admin_hash  TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  pin_hash   TEXT NOT NULL,
  pin_salt   TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT 'cajero',
  is_active  INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
`