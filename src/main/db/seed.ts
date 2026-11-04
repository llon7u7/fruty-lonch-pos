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

function addCategory(db: Db, name: string, sort: number, isDailyMenu = 1): number {
  const r = db.run('INSERT INTO categories (name, sort, is_daily_menu) VALUES (?, ?, ?)', name, sort, isDailyMenu)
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

/** Menú inicial con la lista de precios de Fruty Lonch (04-nov-2026). */
export function seedInitialData(db: Db): void {
  setSetting(db, 'brand_name', 'Fruty Lonch')
  setSetting(db, 'slogan', 'Comida fresca y rápida')
  setSetting(db, 'iva_rate', 0.16)
  setSetting(db, 'currency', 'MXN')
  setSetting(db, 'printer', {
    enabled: false,
    interface: '',
    vendor: '3nStar',
    widthMM: 80,
    printerName: '',
    ip: '',
    port: 9100
  })

  const desayunos = addCategory(db, 'Desayunos', 1)
  const comidas = addCategory(db, 'Comidas', 2)
  const tacos = addCategory(db, 'Tacos y más', 3)
  const hamburguesas = addCategory(db, 'Hamburguesas y más', 4)
  const ensaladas = addCategory(db, 'Ensaladas', 5)
  const baguettes = addCategory(db, 'Baguettes y sandwiches', 6)
  const frutas = addCategory(db, 'Frutas', 7, 0)
  const postres = addCategory(db, 'Postres', 8, 0)
  const bebidas = addCategory(db, 'Bebidas', 9, 0)

  const guarniciones = addOptionGroup(db, 'Guarniciones (elige 2)', 2, 2, 1, [
    { name: 'Arroz', priceDelta: 0 },
    { name: 'Frijoles', priceDelta: 0 },
    { name: 'Ensalada', priceDelta: 0 },
    { name: 'Papas', priceDelta: 0 }
  ])
  const tipoEnsalada = addOptionGroup(db, 'Tipo de ensalada', 1, 1, 1, [
    { name: 'César', priceDelta: 0 },
    { name: 'Atún', priceDelta: 0 },
    { name: 'Cítricos', priceDelta: 0 }
  ])

  addProduct(db, 'Huevo al gusto (3 huevos)', desayunos, 120, [], 1)
  addProduct(db, 'Chilaquiles CH', desayunos, 70, [], 2)
  addProduct(db, 'Chilaquiles GDE', desayunos, 90, [], 3)
  addProduct(db, 'Chilaquiles CH con pollo', desayunos, 95, [], 4)
  addProduct(db, 'Chilaquiles GDE con pollo', desayunos, 115, [], 5)
  addProduct(db, 'Hot cakes', desayunos, 35, [], 6)
  addProduct(db, 'Hot cakes con fruta', desayunos, 50, [], 7)
  addProduct(db, 'Molletes dulces (par)', desayunos, 60, [], 8)
  addProduct(db, 'Molletes salados', desayunos, 75, [], 9)
  addProduct(db, 'Molletes con carne', desayunos, 95, [], 10)
  addProduct(db, 'Tamales', desayunos, 30, [], 11)
  addProduct(db, 'Omelet', desayunos, 130, [], 12)

  addProduct(db, 'Guisado CH', comidas, 100, [guarniciones], 1, 'Con dos guarniciones')
  addProduct(db, 'Guisado GDE', comidas, 130, [guarniciones], 2, 'Con dos guarniciones')

  addProduct(db, 'Tacos de bistec', tacos, 30, [], 1)
  addProduct(db, 'Tacos de guisado', tacos, 30, [], 2)
  addProduct(db, 'Tacos de barbacoa', tacos, 30, [], 3)
  addProduct(db, 'Quesadilla sencilla de harina', tacos, 20, [], 4)
  addProduct(db, 'Quesadilla con carne de harina', tacos, 35, [], 5)
  addProduct(db, 'Quesadilla frita', tacos, 30, [], 6)
  addProduct(db, 'Quesadilla frita con carne', tacos, 40, [], 7)
  addProduct(db, 'Lonche sencillo', tacos, 65, [], 8)
  addProduct(db, 'Lonche combinado', tacos, 75, [], 9)
  addProduct(db, 'Sandwich', tacos, 50, [], 10)
  addProduct(db, 'Tortas ahogadas', tacos, 75, [], 11)
  addProduct(db, 'Flautas', tacos, 35, [], 12)
  addProduct(db, 'Cubanas', tacos, 95, [], 13)

  addProduct(db, 'Hamburguesa', hamburguesas, 90, [], 1)
  addProduct(db, 'Hamburguesa con papas', hamburguesas, 120, [], 2)
  addProduct(db, 'Hot dog', hamburguesas, 30, [], 3)
  addProduct(db, 'Papas a la francesa CH', hamburguesas, 65, [], 4)
  addProduct(db, 'Papas a la francesa GDE', hamburguesas, 80, [], 5)
  addProduct(db, 'Burro especial', hamburguesas, 120, [], 6)

  addProduct(db, 'Ensalada especial (un tamaño)', ensaladas, 120, [tipoEnsalada], 1, 'César, atún o cítricos')

  addProduct(db, 'Baguette', baguettes, 110, [], 1)
  addProduct(db, 'Club sandwich', baguettes, 120, [], 2)

  addProduct(db, 'Fruta CH', frutas, 65, [], 1)
  addProduct(db, 'Bote de fruta con limón', frutas, 50, [], 2)

  addProduct(db, 'Yogurt', postres, 30, [], 1)
  addProduct(db, 'Jericalla', postres, 30, [], 2)
  addProduct(db, 'Gelatina', postres, 25, [], 3)
  addProduct(db, 'Arroz con leche', postres, 25, [], 4)
  addProduct(db, 'Flan', postres, 25, [], 5)

  addProduct(db, 'Agua fresca 500 ml', bebidas, 25, [], 1)
  addProduct(db, 'Agua fresca 1 litro', bebidas, 35, [], 2)
  addProduct(db, 'Licuado 500 ml', bebidas, 35, [], 3)
  addProduct(db, 'Licuado 1 litro', bebidas, 55, [], 4)
  addProduct(db, 'Chocomilk 500 ml', bebidas, 30, [], 5)
  addProduct(db, 'Chocomilk 1 litro', bebidas, 50, [], 6)
  addProduct(db, 'Té / café', bebidas, 25, [], 7)
  addProduct(db, 'Café 500 ml', bebidas, 40, [], 8)
  addProduct(db, 'Refresco/jugo 400 ml', bebidas, 28, [], 9)
  addProduct(db, 'Refresco/jugo 600 ml', bebidas, 32, [], 10)
  addProduct(db, 'Agua 500 ml', bebidas, 20, [], 11)
  addProduct(db, 'Agua 1 litro', bebidas, 25, [], 12)
  addProduct(db, 'Leche para café / chocolate 1/2 litro', bebidas, 35, [], 13)
  addProduct(db, 'Leche para café / chocolate 1 litro', bebidas, 50, [], 14)
  addProduct(db, 'Leche 1/4 litro', bebidas, 20, [], 15)
  addProduct(db, 'Leche 1/2 litro', bebidas, 25, [], 16)
  addProduct(db, 'Leche 1 litro', bebidas, 35, [], 17)
  addProduct(db, 'Powerade', bebidas, 35, [], 18)

  const menuDays = [todayISO(), addDaysISO(todayISO(), 1)]
  const cocinados = db.all<{ id: number }>(
    `SELECT p.id FROM products p
       JOIN categories c ON c.id = p.category_id
      WHERE c.is_daily_menu = 1
      ORDER BY p.id`
  )
  for (const date of menuDays) {
    for (const product of cocinados) {
      db.run(
        'INSERT INTO daily_menu (product_id, sell_date, price_override) VALUES (?, ?, NULL)',
        product.id,
        date
      )
    }
  }

  const proveedores: Array<{ name: string; contact: string; notes: string }> = [
    { name: 'Abarrotes y botanas', contact: '', notes: 'Entrega los martes y viernes' },
    { name: 'Frutería y verdulería', contact: '', notes: 'Fruta y verdura del día' },
    { name: 'Refrescos y aguas', contact: '', notes: 'Botellas y refrescos para la tiendita' }
  ]
  for (const p of proveedores) {
    db.run(
      'INSERT INTO suppliers (name, contact, notes, is_active, created_at) VALUES (?, ?, ?, 1, ?)',
      p.name,
      p.contact,
      p.notes,
      nowISO()
    )
  }

  db.run(
    'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
    nowISO(),
    'sistema',
    'Base de datos inicializada con la lista de precios de Fruty Lonch'
  )
}
