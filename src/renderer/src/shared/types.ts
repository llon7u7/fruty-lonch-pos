export interface Category {
  id: number
  name: string
  sort: number
  is_daily_menu: number
}

export interface Product {
  id: number
  name: string
  base_price: number
  price_by_size: boolean
  price_option_group_id: number | null
  description: string
  image_path: string
  is_active: number
  sort: number
  category_name: string | null
  option_group_ids: number[]
}

export interface OptionItem {
  id: number
  name: string
  price_delta: number
}

export interface OptionGroup {
  id: number
  name: string
  min_select: number
  max_select: number
  is_required: boolean
  source_category_id: number | null
  items: OptionItem[]
}

export interface FullOptionGroup {
  id: number
  name: string
  min_select: number
  max_select: number
  is_required: number
  is_price_by_size: boolean
  source_category_id: number | null
  items: Array<OptionItem & { sort: number }>
}

export interface DailyMenuEditorRow {
  daily_id: number | null
  product_id: number
  name: string
  description: string
  image_path: string
  category_name: string
  price: number
  price_by_size: boolean
  price_option_group_id: number | null
  price_override: number | null
  base_price: number
  sort: number
  is_active: boolean
  in_menu: boolean
}

export interface DailyMenuItem {
  daily_id: number
  product_id: number
  name: string
  description: string
  image_path: string
  category_name: string
  price: number
  price_by_size: boolean
  price_option_group_id: number | null
  sort: number
  option_groups: OptionGroup[]
}

export interface Brand {
  name: string
  slogan: string
}

export interface MenuTheme {
  name: string
  label: string
  colors: {
    primary: string
    secondary: string
    accent: string
    background: string
    surface: string
    text: string
    textMuted: string
  }
  font: { heading: string; body: string }
  layout: {
    columns: number
    showPrices: boolean
    showCategories: boolean
  }
  footnote: string
}

export interface ThemeResponse {
  theme: MenuTheme
  brand: Brand
}

export interface Settings {
  brand_name: string
  legal_name: string
  rfc: string
  slogan: string
  iva_rate: number
  currency: string
  menu_display_mode: 'list' | 'slides' | 'auto'
  ui_font_scale: number
  ui_button_scale: number
  orders_sound_enabled: boolean
  /** Nunca viene con valor: se escribe para cambiarla (el servidor la guarda con hash). */
  orders_complete_pin: string
  orders_complete_pin_set: boolean
  nota_amount: number
  usd_exchange_rate: number
  printer: {
    enabled: boolean
    interface: string
    vendor: string
    widthMM: number
    printerName: string
    ip: string
    port: number
  }
}

export interface Health {
  brand: string
  version: number
  iva: number
  time: string
}

export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'nota' | 'dollar'

export interface OrderPayment {
  method: PaymentMethod
  amount: number
  usd_amount?: number | null
}

export interface OrderLineOption {
  name: string
  price_delta: number
}

export interface OrderItemSummary {
  id: number
  product_id: number | null
  product_name: string
  unit_price: number
  qty: number
  subtotal: number
  category_name: string | null
  options: OrderLineOption[]
}

export interface OrderSummary {
  id: number
  order_number: number
  status: 'pendiente' | 'completado' | 'entregado' | 'cancelled'
  /** true si el pedido tiene algo del menú del día y por lo tanto pasa por la cocina. */
  kitchen: boolean
  created_at: string
  paid_at: string | null
  completed_at: string | null
  completed_by: string | null
  delivered_at: string | null
  delivered_by: string | null
  register_id: number | null
  register_name: string | null
  printed_at: string | null
  print_count: number
  subtotal: number
  iva: number
  total: number
  notes: string
  nota_label: string
  shift_id: number | null
  received: number
  change_given: number
  items: OrderItemSummary[]
  payments: OrderPayment[]
}

export interface CreateOrderLine {
  product_id: number
  qty: number
  options: Array<{ option_group_id: number; item_ids: number[] }>
}