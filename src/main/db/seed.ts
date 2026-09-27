import type { Db } from './index'

function localDate(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function todayISO(): string {
  return localDate(new Date())
}

function addDaysISO(base: string, days: number): string {
  const [y, m, d] = base.split('-').map(Number)
  return localDate(new Date(y || 1970, (m || 1) - 1, (d || 1) + days))
}

function nowISO(): string {
  return new Date().toISOString()
}

function setSetting(db: Db, key: string, value: unknown): void {
  db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value))
}

function addCategory(db: Db, name: string, sort: number): number {
  const r = db.run('INSERT INTO categories (name, sort) VALUES (?, ?)', name, sort)
  return Number(r.lastInsertRowid)
}

function addOptionGroup(
  db: Db,
  name: string,
  minSelect: number,
  maxSelect: number,
  isRequired: number,
  items: Array<{ name: string; priceDelta: number }>
): number {
  const r = db.run(
    'INSERT INTO option_groups (name, min_select, max_select, is_required) VALUES (?, ?, ?, ?)',
    name,
    minSelect,
    maxSelect,
    isRequired
  )
  const groupId = Number(r.lastInsertRowid)
  items.forEach((item, i) => {
    db.run(
      'INSERT INTO option_group_items (group_id, name, price_delta, sort) VALUES (?, ?, ?, ?)',
      groupId,
      item.name,
      item.priceDelta,
      i
    )
  })
  return groupId
}

function addProduct(
  db: Db,
  name: string,
  categoryId: number,
  basePrice: number,
  optionGroupIds: number[],
  sort: number,
  description?: string
): number {
  const r = db.run(
    'INSERT INTO products (name, category_id, base_price, description, sort) VALUES (?, ?, ?, ?, ?)',
    name,
    categoryId,
    basePrice,
    description ?? '',
    sort
  )
  const productId = Number(r.lastInsertRowid)
  optionGroupIds.forEach((groupId, i) => {
    db.run(
      'INSERT INTO product_option_groups (product_id, option_group_id, sort) VALUES (?, ?, ?)',
      productId,
      groupId,
      i
    )
  })
  return productId
}

export function seedDemoData(db: Db): void {
  setSetting(db, 'brand_name', 'Fruty Lonch')
  setSetting(db, 'slogan', 'Comida fresca y rápida')
  setSetting(db, 'iva_rate', 0.16)
  setSetting(db, 'currency', 'MXN')
  setSetting(db, 'colors', {
    primary: '#26a060',
    secondary: '#17352a',
    accent: '#dcbf40',
    background: '#f8f7ef',
    surface: '#ffffff',
    text: '#17352a',
    textMuted: '#5f6d66'
  })
  setSetting(db, 'menu_hero_image', '')
  setSetting(db, 'menu_template', 'default')
  setSetting(db, 'printer', {
    enabled: false,
    interface: '',
    vendor: '3nStar',
    widthMM: 80,
    printerName: '',
    ip: '',
    port: 9100
  })

  const guisados = addCategory(db, 'Guisados', 1)
  const tacos = addCategory(db, 'Tacos', 2)
  const lonches = addCategory(db, 'Lonches', 3)
  const bebidas = addCategory(db, 'Bebidas', 4)
  const tiendita = addCategory(db, 'Tiendita', 5)

  const guisadoSize = addOptionGroup(
    db,
    'Tamaño',
    1,
    1,
    1,
    [
      { name: 'Chico', priceDelta: 0 },
      { name: 'Mediano', priceDelta: 15 },
      { name: 'Grande', priceDelta: 30 }
    ]
  )
  const guisadoGuarne = addOptionGroup(
    db,
    'Guarniciones (elige 2)',
    2,
    2,
    1,
    [
      { name: 'Arroz', priceDelta: 0 },
      { name: 'Frijoles', priceDelta: 0 },
      { name: 'Ensalada', priceDelta: 0 },
      { name: 'Papas', priceDelta: 0 }
    ]
  )
  const guisadoExtras = addOptionGroup(
    db,
    'Extras',
    0,
    3,
    0,
    [
      { name: 'Guarnición extra', priceDelta: 10 },
      { name: 'Queso', priceDelta: 8 },
      { name: 'Tortillas extra (3)', priceDelta: 5 }
    ]
  )

  const tacoExtras = addOptionGroup(
    db,
    'Extras',
    0,
    2,
    0,
    [
      { name: 'Piña', priceDelta: 5 },
      { name: 'Queso', priceDelta: 8 }
    ]
  )
  const salsa = addOptionGroup(
    db,
    'Salsa',
    1,
    1,
    0,
    [
      { name: 'Sin salsa', priceDelta: 0 },
      { name: 'Roja', priceDelta: 0 },
      { name: 'Verde', priceDelta: 0 }
    ]
  )

  const loncheSize = addOptionGroup(
    db,
    'Tamaño',
    1,
    1,
    1,
    [
      { name: 'Chico', priceDelta: 0 },
      { name: 'Mediano', priceDelta: 10 },
      { name: 'Grande', priceDelta: 20 }
    ]
  )

  const aguaSize = addOptionGroup(
    db,
    'Tamaño',
    1,
    1,
    1,
    [
      { name: 'Vaso', priceDelta: 0 },
      { name: 'Medio litro', priceDelta: 5 },
      { name: 'Un litro', priceDelta: 10 }
    ]
  )

  addProduct(db, 'Guisado de res', guisados, 75, [guisadoSize, guisadoGuarne, guisadoExtras], 1, 'Guisado del día con dos guarniciones')
  addProduct(db, 'Guisado de pollo', guisados, 75, [guisadoSize, guisadoGuarne, guisadoExtras], 2, 'Guisado del día con dos guarniciones')
  addProduct(db, 'Rajas con queso', guisados, 80, [guisadoSize, guisadoGuarne], 3)
  addProduct(db, 'Picadillo', guisados, 70, [guisadoSize, guisadoGuarne], 4)

  addProduct(db, 'Taco de barbacoa', tacos, 18, [salsa, tacoExtras], 1)
  addProduct(db, 'Taco de guisado', tacos, 18, [salsa, tacoExtras], 2)
  addProduct(db, 'Taco de chicharrón', tacos, 18, [salsa, tacoExtras], 3)

  addProduct(db, 'Lonche de pierna', lonches, 55, [loncheSize, salsa, tacoExtras], 1, 'Lonche en telera o bolillo')
  addProduct(db, 'Lonche de milanesa', lonches, 60, [loncheSize, salsa, tacoExtras], 2)
  addProduct(db, 'Lonche de jamón con queso', lonches, 50, [loncheSize, salsa], 3)

  addProduct(db, 'Agua fresca', bebidas, 25, [aguaSize], 1, 'Horchata, jamaica o limón')
  addProduct(db, 'Refresco', bebidas, 22, [], 2)
  addProduct(db, 'Café de olla', bebidas, 25, [], 3)

  addProduct(db, 'Sabritas', tiendita, 15, [], 1)
  addProduct(db, 'Cacahuates japoneses', tiendita, 12, [], 2)
  addProduct(db, 'Galletas', tiendita, 8, [], 3)
  addProduct(db, 'Dulces', tiendita, 5, [], 4)

  const menuDays = [todayISO(), addDaysISO(todayISO(), 1)]
  const products = db.all<{ id: number }>('SELECT id FROM products ORDER BY id')
  for (const date of menuDays) {
    for (const product of products) {
      db.run(
        'INSERT INTO daily_menu (product_id, sell_date, price_override) VALUES (?, ?, NULL)',
        product.id,
        date
      )
    }
  }

  const demoSuppliers: Array<[string, string, string]> = [
    ['Sabritas', 'Proveedor de papas y botanas', 'Entrega los martes y viernes'],
    ['Panadería Don Pan', 'Pan blanco y dulce todos los días', 'Paga el sábado'],
    ['Refrescos y Aguas', 'Botellas y refrescos para la tiendita', '']
  ]
  for (const [name, notes, contact] of demoSuppliers) {
    db.run('INSERT INTO suppliers (name, contact, notes, is_active, created_at) VALUES (?, ?, ?, 1, ?)', name, contact, notes, nowISO())
  }

  db.run(
    'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
    nowISO(),
    'sistema',
    'Base de datos inicializada con datos de demostración'
  )
}