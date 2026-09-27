"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const node_http = require("node:http");
const express = require("express");
const node_sqlite = require("node:sqlite");
const net = require("node:net");
const node_crypto = require("node:crypto");
const ws = require("ws");
function todayISO() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
}
function addDaysISO(base, days) {
  const d = /* @__PURE__ */ new Date(base + "T00:00:00");
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}
function nowISO() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function setSetting$1(db, key, value) {
  db.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, JSON.stringify(value));
}
function addCategory(db, name, sort) {
  const r = db.run("INSERT INTO categories (name, sort) VALUES (?, ?)", name, sort);
  return Number(r.lastInsertRowid);
}
function addOptionGroup(db, name, minSelect, maxSelect, isRequired, items) {
  const r = db.run(
    "INSERT INTO option_groups (name, min_select, max_select, is_required) VALUES (?, ?, ?, ?)",
    name,
    minSelect,
    maxSelect,
    isRequired
  );
  const groupId = Number(r.lastInsertRowid);
  items.forEach((item, i) => {
    db.run(
      "INSERT INTO option_group_items (group_id, name, price_delta, sort) VALUES (?, ?, ?, ?)",
      groupId,
      item.name,
      item.priceDelta,
      i
    );
  });
  return groupId;
}
function addProduct(db, name, categoryId, basePrice, optionGroupIds, sort, description) {
  const r = db.run(
    "INSERT INTO products (name, category_id, base_price, description, sort) VALUES (?, ?, ?, ?, ?)",
    name,
    categoryId,
    basePrice,
    description ?? "",
    sort
  );
  const productId = Number(r.lastInsertRowid);
  optionGroupIds.forEach((groupId, i) => {
    db.run(
      "INSERT INTO product_option_groups (product_id, option_group_id, sort) VALUES (?, ?, ?)",
      productId,
      groupId,
      i
    );
  });
  return productId;
}
function seedDemoData(db) {
  setSetting$1(db, "brand_name", "Fruty Lonch");
  setSetting$1(db, "slogan", "Comida fresca y rápida");
  setSetting$1(db, "iva_rate", 0.16);
  setSetting$1(db, "currency", "MXN");
  setSetting$1(db, "colors", {
    primary: "#26a060",
    secondary: "#17352a",
    accent: "#dcbf40",
    background: "#f8f7ef",
    surface: "#ffffff",
    text: "#17352a",
    textMuted: "#5f6d66"
  });
  setSetting$1(db, "menu_hero_image", "");
  setSetting$1(db, "menu_template", "default");
  setSetting$1(db, "printer", {
    enabled: false,
    interface: "",
    vendor: "3nStar",
    widthMM: 80,
    printerName: "",
    ip: "",
    port: 9100
  });
  const guisados = addCategory(db, "Guisados", 1);
  const tacos = addCategory(db, "Tacos", 2);
  const lonches = addCategory(db, "Lonches", 3);
  const bebidas = addCategory(db, "Bebidas", 4);
  const tiendita = addCategory(db, "Tiendita", 5);
  const guisadoSize = addOptionGroup(
    db,
    "Tamaño",
    1,
    1,
    1,
    [
      { name: "Chico", priceDelta: 0 },
      { name: "Mediano", priceDelta: 15 },
      { name: "Grande", priceDelta: 30 }
    ]
  );
  const guisadoGuarne = addOptionGroup(
    db,
    "Guarniciones (elige 2)",
    2,
    2,
    1,
    [
      { name: "Arroz", priceDelta: 0 },
      { name: "Frijoles", priceDelta: 0 },
      { name: "Ensalada", priceDelta: 0 },
      { name: "Papas", priceDelta: 0 }
    ]
  );
  const guisadoExtras = addOptionGroup(
    db,
    "Extras",
    0,
    3,
    0,
    [
      { name: "Guarnición extra", priceDelta: 10 },
      { name: "Queso", priceDelta: 8 },
      { name: "Tortillas extra (3)", priceDelta: 5 }
    ]
  );
  const tacoExtras = addOptionGroup(
    db,
    "Extras",
    0,
    2,
    0,
    [
      { name: "Piña", priceDelta: 5 },
      { name: "Queso", priceDelta: 8 }
    ]
  );
  const salsa = addOptionGroup(
    db,
    "Salsa",
    1,
    1,
    0,
    [
      { name: "Sin salsa", priceDelta: 0 },
      { name: "Roja", priceDelta: 0 },
      { name: "Verde", priceDelta: 0 }
    ]
  );
  const loncheSize = addOptionGroup(
    db,
    "Tamaño",
    1,
    1,
    1,
    [
      { name: "Chico", priceDelta: 0 },
      { name: "Mediano", priceDelta: 10 },
      { name: "Grande", priceDelta: 20 }
    ]
  );
  const aguaSize = addOptionGroup(
    db,
    "Tamaño",
    1,
    1,
    1,
    [
      { name: "Vaso", priceDelta: 0 },
      { name: "Medio litro", priceDelta: 5 },
      { name: "Un litro", priceDelta: 10 }
    ]
  );
  addProduct(db, "Guisado de res", guisados, 75, [guisadoSize, guisadoGuarne, guisadoExtras], 1, "Guisado del día con dos guarniciones");
  addProduct(db, "Guisado de pollo", guisados, 75, [guisadoSize, guisadoGuarne, guisadoExtras], 2, "Guisado del día con dos guarniciones");
  addProduct(db, "Rajas con queso", guisados, 80, [guisadoSize, guisadoGuarne], 3);
  addProduct(db, "Picadillo", guisados, 70, [guisadoSize, guisadoGuarne], 4);
  addProduct(db, "Taco de barbacoa", tacos, 18, [salsa, tacoExtras], 1);
  addProduct(db, "Taco de guisado", tacos, 18, [salsa, tacoExtras], 2);
  addProduct(db, "Taco de chicharrón", tacos, 18, [salsa, tacoExtras], 3);
  addProduct(db, "Lonche de pierna", lonches, 55, [loncheSize, salsa, tacoExtras], 1, "Lonche en telera o bolillo");
  addProduct(db, "Lonche de milanesa", lonches, 60, [loncheSize, salsa, tacoExtras], 2);
  addProduct(db, "Lonche de jamón con queso", lonches, 50, [loncheSize, salsa], 3);
  addProduct(db, "Agua fresca", bebidas, 25, [aguaSize], 1, "Horchata, jamaica o limón");
  addProduct(db, "Refresco", bebidas, 22, [], 2);
  addProduct(db, "Café de olla", bebidas, 25, [], 3);
  addProduct(db, "Sabritas", tiendita, 15, [], 1);
  addProduct(db, "Cacahuates japoneses", tiendita, 12, [], 2);
  addProduct(db, "Galletas", tiendita, 8, [], 3);
  addProduct(db, "Dulces", tiendita, 5, [], 4);
  const menuDays = [todayISO(), addDaysISO(todayISO(), 1)];
  const products = db.all("SELECT id FROM products ORDER BY id");
  for (const date of menuDays) {
    for (const product of products) {
      db.run(
        "INSERT INTO daily_menu (product_id, sell_date, price_override) VALUES (?, ?, NULL)",
        product.id,
        date
      );
    }
  }
  db.run(
    "INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)",
    nowISO(),
    "sistema",
    "Base de datos inicializada con datos de demostración"
  );
}
class Db {
  constructor(db) {
    this.db = db;
  }
  db;
  static open(dataDir) {
    fs.mkdirSync(dataDir, { recursive: true });
    const db = new node_sqlite.DatabaseSync(path.join(dataDir, "fruty-pos.db"));
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA foreign_keys = ON");
    const instance = new Db(db);
    instance.exec(SCHEMA);
    instance.migrate();
    instance.seed();
    instance.run("UPDATE categories SET is_daily_menu = 0 WHERE lower(name) = 'tiendita'");
    return instance;
  }
  migrate() {
    const categoryCols = this.all("PRAGMA table_info(categories)");
    if (!categoryCols.some((c) => c.name === "is_daily_menu")) {
      this.exec("ALTER TABLE categories ADD COLUMN is_daily_menu INTEGER NOT NULL DEFAULT 1");
    }
    this.run("UPDATE categories SET is_daily_menu = 0 WHERE lower(name) = 'tiendita'");
    const cols = this.all("PRAGMA table_info(orders)");
    if (!cols.some((c) => c.name === "received")) {
      this.exec("ALTER TABLE orders ADD COLUMN received REAL NOT NULL DEFAULT 0");
    }
    if (!cols.some((c) => c.name === "completed_at")) {
      this.exec("ALTER TABLE orders ADD COLUMN completed_at TEXT");
      this.exec("ALTER TABLE orders ADD COLUMN completed_by TEXT");
    }
  }
  exec(sql) {
    this.db.exec(sql);
  }
  all(sql, ...params) {
    return this.db.prepare(sql).all(...params);
  }
  get(sql, ...params) {
    return this.db.prepare(sql).get(...params);
  }
  run(sql, ...params) {
    return this.db.prepare(sql).run(...params);
  }
  withTransaction(fn) {
    this.db.exec("BEGIN");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
      }
      throw err;
    }
  }
  close() {
    this.db.close();
  }
  seed() {
    const current = this.get("SELECT COUNT(*) AS c FROM categories");
    const count = current?.c ?? 0;
    if (count === 0) seedDemoData(this);
  }
}
const SCHEMA = `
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
  is_required INTEGER NOT NULL DEFAULT 1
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
  status           TEXT NOT NULL DEFAULT 'open'
);

CREATE TABLE IF NOT EXISTS orders (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number INTEGER NOT NULL UNIQUE,
  created_at   TEXT NOT NULL,
  paid_at      TEXT,
  status       TEXT NOT NULL DEFAULT 'open',
  subtotal     REAL NOT NULL DEFAULT 0,
  iva          REAL NOT NULL DEFAULT 0,
  total        REAL NOT NULL DEFAULT 0,
  notes        TEXT DEFAULT '',
  received     REAL NOT NULL DEFAULT 0,
  shift_id     INTEGER REFERENCES shifts(id) ON DELETE SET NULL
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
`;
const DEFAULTS = {
  brand_name: "Fruty Lonch",
  slogan: "Comida fresca y rápida",
  iva_rate: 0.16,
  currency: "MXN",
  colors: {
    primary: "#26a060",
    secondary: "#17352a",
    accent: "#dcbf40",
    background: "#f8f7ef",
    surface: "#ffffff",
    text: "#17352a",
    textMuted: "#5f6d66"
  },
  menu_hero_image: "",
  menu_template: "default",
  menu_display_mode: "auto",
  orders_sound_enabled: true,
  orders_complete_pin: "",
  printer: {
    enabled: false,
    interface: "",
    vendor: "",
    widthMM: 80,
    printerName: "",
    ip: "",
    port: 9100
  }
};
function getSettings(db) {
  const rows = db.all("SELECT key, value FROM settings");
  const stored = {};
  for (const row of rows) {
    try {
      stored[row.key] = JSON.parse(row.value);
    } catch {
      stored[row.key] = row.value;
    }
  }
  const settings = { ...DEFAULTS, ...stored };
  const legacy = settings.colors.primary === "#c62828" && settings.colors.secondary === "#2e7d32" && settings.colors.accent === "#ffb300";
  if (legacy) settings.colors = { ...DEFAULTS.colors };
  return settings;
}
function setSetting(db, key, value) {
  db.run(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    JSON.stringify(value)
  );
}
const METHOD_LABELS = {
  cash: "Efectivo",
  card: "Tarjeta",
  transfer: "Transferencia"
};
const CP437 = {
  á: " ",
  é: "",
  í: "¡",
  ó: "¢",
  ú: "£",
  ñ: "¤",
  Á: "µ",
  É: "",
  Í: "Ö",
  Ó: "à",
  Ú: "é",
  Ñ: "¥",
  ü: "",
  Ü: "",
  "¿": "¨",
  "¡": "­"
};
function money(n) {
  const fixed = n.toFixed(2);
  const [int, dec] = fixed.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `$${grouped}.${dec}`;
}
function stripAccents(s) {
  return s.replace(/[áÁ]/g, "a").replace(/[éÉ]/g, "e").replace(/[íÍ]/g, "i").replace(/[óÓ]/g, "o").replace(/[úÚ]/g, "u").replace(/ñ/g, "n").replace(/Ñ/g, "N");
}
function cp437(s) {
  let out = "";
  for (const ch of s) out += CP437[ch] ?? ch;
  return out;
}
function maxChars(widthMM) {
  return widthMM <= 58 ? 32 : 44;
}
function wrap(text, cols) {
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  const out = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length <= cols) {
      line = (line + " " + w).trim();
    } else {
      if (line) out.push(line);
      const chunks = w.length > cols ? w.match(new RegExp(`.{1,${cols}}`, "g")) ?? [] : [];
      if (chunks.length > 0) {
        for (let i = 0; i < chunks.length - 1; i++) out.push(chunks[i]);
        line = chunks[chunks.length - 1];
      } else {
        out.push(w);
        line = "";
      }
    }
  }
  if (line) out.push(line);
  return out.length > 0 ? out : [""];
}
function align(text, cols, center) {
  if (center) return text;
  return text.length >= cols ? text : text.padEnd(cols, " ");
}
function formatDate(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function separator(cols) {
  return "-".repeat(cols);
}
function buildTicket(data, widthMM) {
  const cols = maxChars(widthMM);
  const lines = [];
  if (data.brand) lines.push({ text: data.brand.toUpperCase(), bold: true, center: true });
  if (data.slogan) lines.push({ text: data.slogan, center: true });
  lines.push({ text: `Ticket #${data.order_number}`, center: true });
  lines.push({ text: formatDate(data.created_at), center: true });
  lines.push({ text: separator(cols) });
  for (const item of data.items) {
    lines.push({ text: `${item.qty} x ${item.product_name}`, bold: true });
    for (const o of item.options) {
      const suffix = o.price_delta > 0 ? `  ${money(o.price_delta)}` : "";
      lines.push({ text: `  · ${o.name}${suffix}` });
    }
    lines.push({ text: `  ${money(item.subtotal)}`.padStart(cols, " ") });
  }
  lines.push({ text: separator(cols) });
  lines.push({ text: "Subtotal", center: true });
  lines.push({ text: money(data.subtotal), center: true, bold: true });
  if (data.iva > 0) {
    lines.push({ text: "IVA (16%)", center: true });
    lines.push({ text: money(data.iva), center: true, bold: true });
  }
  lines.push({ text: `TOTAL`, center: true, bold: true });
  lines.push({ text: money(data.total), center: true, bold: true });
  if (data.payments.length > 0) {
    lines.push({ text: separator(cols) });
    for (const p of data.payments) {
      lines.push({ text: `${METHOD_LABELS[p.method] ?? p.method}:`.padEnd(cols, " ") + money(p.amount) });
    }
  }
  if (data.received > 0) {
    const change = Math.max(data.received - data.total, 0);
    lines.push({ text: `Efectivo recibido:`.padEnd(cols - money(data.received).length) + money(data.received) });
    lines.push({ text: `Cambio:`.padEnd(cols - money(change).length) + money(change) });
  }
  if (data.notes) {
    lines.push({ text: separator(cols) });
    lines.push({ text: `Nota: ${data.notes}` });
  }
  lines.push({ text: separator(cols) });
  lines.push({ text: data.footer ?? "¡Gracias por su compra!", center: true, bold: true });
  lines.push({ text: "" });
  return {
    brand: data.brand,
    orderNumber: data.order_number,
    date: formatDate(data.created_at),
    lines,
    totals: {
      subtotal: data.subtotal,
      iva: data.iva,
      total: data.total,
      received: data.received,
      change: data.received > 0 ? Math.max(data.received - data.total, 0) : 0
    },
    payments: data.payments,
    notes: data.notes,
    footer: data.footer
  };
}
function renderESCPOS(ticket, widthMM) {
  const cols = maxChars(widthMM);
  const out = [];
  const push = (b) => {
    out.push(b);
  };
  const cmd = (...bytes) => {
    out.push(Buffer.from(bytes));
  };
  const feed = (n) => cmd(27, 100, n);
  cmd(27, 64);
  feed(1);
  for (const rawLine of ticket.lines) {
    const wrapped = wrap(stripAccents(rawLine.text), cols);
    for (const part of wrapped) {
      const line = align(part, cols, rawLine.center ?? false);
      const ready = cp437(line);
      if (rawLine.center) cmd(27, 97, 1);
      else cmd(27, 97, 0);
      if (rawLine.double) cmd(29, 33, 17);
      else cmd(29, 33, 0);
      if (rawLine.bold) cmd(27, 69, 1);
      else cmd(27, 69, 0);
      push(Buffer.from(ready, "latin1"));
      push(Buffer.from("\n"));
    }
  }
  cmd(27, 69, 0);
  cmd(29, 33, 0);
  feed(4);
  cmd(29, 86, 66, 0);
  return Buffer.concat(out);
}
function renderHTML(ticket, widthMM) {
  const mm = widthMM <= 58 ? "58mm" : "80mm";
  const escapeHTML = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const row = (line) => {
    const fontSize = line.double ? 1.35 : 1;
    const fontWeight = line.bold ? "bold" : "normal";
    const textAlign = line.center ? "center" : "left";
    return `<div style="width:100%;white-space:pre;font-size:${fontSize}em;font-weight:${fontWeight};text-align:${textAlign}">${escapeHTML(line.text)}</div>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8">
<style>@page { size: ${mm} auto; margin: 0; } html, body { margin: 0; }</style>
</head><body style="margin:0;width:${mm};font-family:'Courier New',monospace;font-size:12px;color:#000">
${ticket.lines.map(row).join("")}
</body></html>`;
}
function demoTicket() {
  return buildTicket(
    {
      brand: "Fruty Lonch",
      slogan: "Comida fresca y rápida",
      order_number: 1,
      created_at: (/* @__PURE__ */ new Date()).toISOString(),
      subtotal: 113,
      iva: 18.08,
      total: 131.08,
      received: 150,
      items: [
        {
          product_name: "Guisado de res",
          unit_price: 113,
          qty: 1,
          subtotal: 113,
          options: [
            { name: "Grande", price_delta: 30 },
            { name: "Arroz, Ensalada", price_delta: 0 },
            { name: "Queso", price_delta: 8 }
          ]
        }
      ],
      payments: [{ method: "cash", amount: 131.08 }]
    },
    80
  );
}
function sendViaUsbRaw(data) {
  return new Promise((resolve) => {
    const dev = "/dev/usb/lp0";
    fs.writeFile(dev, data, (err) => {
      if (err) resolve({ ok: false, message: `Fallo USB (3nStar): ${err.message}` });
      else resolve({ ok: true, message: "Ticket impreso por USB" });
    });
  });
}
function sendViaTcp(buffer, ip, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: ip, port }, () => {
      socket.write(buffer, () => {
        socket.destroy();
        resolve({ ok: true, message: "Ticket enviado a la impresora por red" });
      });
    });
    const kill = (message) => {
      socket.destroy();
      resolve({ ok: false, message });
    };
    socket.on("error", (err) => kill(`No se pudo conectar con la impresora (${err.message})`));
    socket.setTimeout(5e3, () => kill("Tiempo de espera agotado al conectar con la impresora"));
  });
}
async function sendViaDriver(html, printerName) {
  if (typeof process.versions.electron === "undefined") {
    return { ok: false, message: "La impresión por driver solo se puede probar dentro de la app (B8)." };
  }
  const electron = await import("electron");
  const win = new electron.BrowserWindow({
    show: false,
    webPreferences: { backgroundThrottling: false }
  });
  try {
    const printers = await win.webContents.getPrintersAsync();
    if (printerName && !printers.some((p) => p.name === printerName)) {
      return {
        ok: false,
        message: `No se encontró la impresora "${printerName}". Nombres disponibles: ${printers.map((p) => p.name).slice(0, 10).join(", ")}`
      };
    }
    await win.loadURL("data:text/html;base64," + Buffer.from(html, "utf8").toString("base64"));
    await new Promise((resolve) => setTimeout(resolve, 500));
    const options = {
      silent: true,
      printBackground: true,
      margins: { marginType: "none" }
    };
    if (printerName) options.deviceName = printerName;
    await win.webContents.print(options);
    return { ok: true, message: printerName ? `Ticket enviado a "${printerName}"` : "Ticket enviado a la impresora predeterminada" };
  } catch (err) {
    return { ok: false, message: `No se pudo imprimir: ${err instanceof Error ? err.message : String(err)}` };
  } finally {
    win.destroy();
  }
}
function normalize(input) {
  const base = {
    enabled: false,
    interface: "",
    vendor: "",
    widthMM: 80,
    printerName: "",
    ip: "",
    port: 9100
  };
  const config = { ...base, ...input ?? {} };
  config.widthMM = config.widthMM === 58 ? 58 : 80;
  config.port = Number.isFinite(config.port) && config.port > 0 ? config.port : 9100;
  return config;
}
class PrinterService {
  config;
  constructor(config = {}) {
    this.config = normalize(config);
  }
  getConfig() {
    return { ...this.config };
  }
  updateConfig(config) {
    this.config = normalize({ ...this.config, ...config });
  }
  send(ticket) {
    if (!this.config.enabled) {
      return Promise.resolve({
        ok: false,
        message: "Impresora no habilitada. Actívala en Ajustes."
      });
    }
    if (this.config.interface === "tcp") {
      if (!this.config.ip) {
        return Promise.resolve({ ok: false, message: "Falta la IP de la impresora en Ajustes." });
      }
      return sendViaTcp(renderESCPOS(ticket, this.config.widthMM), this.config.ip, this.config.port);
    }
    if (this.config.interface === "usb") {
      return sendViaUsbRaw(renderESCPOS(ticket, this.config.widthMM));
    }
    if (this.config.interface === "driver") {
      return sendViaDriver(renderHTML(ticket, this.config.widthMM), this.config.printerName);
    }
    return Promise.resolve({ ok: false, message: "Elige el tipo de impresora (USB o por red) en Ajustes." });
  }
  testPrint() {
    return this.send(demoTicket());
  }
  printTicket(ticket) {
    return this.send(ticket);
  }
}
const DEFAULT_THEME = {
  name: "default",
  label: "Fruty Lonch (plantilla predeterminada)",
  colors: {
    primary: "#26a060",
    secondary: "#17352a",
    accent: "#dcbf40",
    background: "#f8f7ef",
    surface: "#ffffff",
    text: "#17352a",
    textMuted: "#5f6d66"
  },
  font: {
    heading: "'Trebuchet MS', system-ui, sans-serif",
    body: "system-ui, sans-serif"
  },
  layout: {
    columns: 3,
    showPrices: true,
    showCategories: true
  },
  hero: {
    image: "",
    title: ""
  },
  footnote: "Gracias por su visita ♥",
  pos: {}
};
function defaultThemePath(templatesDir) {
  return path.join(templatesDir, "menu", DEFAULT_THEME.name, "theme.json");
}
function ensureDefaultTheme(templatesDir) {
  const target = defaultThemePath(templatesDir);
  if (fs.existsSync(target)) return;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(DEFAULT_THEME, null, 2), "utf8");
}
function writeMenuTheme(templatesDir, templateName, patch) {
  const dir = path.join(templatesDir, "menu", templateName);
  const file = path.join(dir, "theme.json");
  const current = readMenuTheme(templatesDir, templateName);
  const merged = { ...current, ...patch };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(merged, null, 2), "utf8");
  return merged;
}
function readMenuTheme(templatesDir, templateName) {
  const dir = path.join(templatesDir, "menu", templateName || DEFAULT_THEME.name);
  const file = path.join(dir, "theme.json");
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      const theme = { ...DEFAULT_THEME, ...parsed };
      const legacy = theme.colors.primary === "#c62828" && theme.colors.secondary === "#2e7d32" && theme.colors.accent === "#ffb300";
      if (legacy) theme.colors = { ...DEFAULT_THEME.colors };
      return theme;
    } catch {
      return DEFAULT_THEME;
    }
  }
  return DEFAULT_THEME;
}
function ok(res, data) {
  res.json({ ok: true, data });
}
function fail(res, status, error) {
  res.status(status).json({ ok: false, error });
}
function asInt(value) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}
function asNumOrNull(value) {
  if (value === null || value === void 0 || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}
const SESSION_TTL_MS = 8 * 60 * 60 * 1e3;
function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  const raw = typeof fwd === "string" ? fwd.split(",")[0].trim() : req.ip ?? req.socket?.remoteAddress;
  return (raw?.replace("::ffff:", "") ?? "").trim() || "local";
}
function hasComida(items) {
  return items.some((it) => {
    const c = (it.category_name ?? "").toLowerCase();
    return c !== "" && c !== "bebidas" && c !== "tiendita";
  });
}
function listCategories(db) {
  return db.all("SELECT id, name, sort, is_daily_menu FROM categories ORDER BY sort, id");
}
function listProducts(db) {
  return db.all(
    `SELECT p.id, p.name, p.base_price, p.description, p.image_path, p.is_active, p.sort,
            c.name AS category_name
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     ORDER BY c.sort, p.sort`
  );
}
function optionGroupIdsFor(db, productId) {
  return db.all(
    "SELECT option_group_id FROM product_option_groups WHERE product_id = ? ORDER BY sort",
    productId
  ).map((r) => r.option_group_id);
}
function listOptionGroups(db) {
  const groups = db.all(
    "SELECT id, name, min_select, max_select, is_required FROM option_groups ORDER BY id"
  );
  if (groups.length === 0) return [];
  const ids = groups.map((g) => g.id);
  const items = db.all(
    `SELECT group_id, id, name, price_delta, sort FROM option_group_items
     WHERE group_id IN (${ids.map(() => "?").join(",")}) ORDER BY sort`,
    ...ids
  );
  const byGroup = /* @__PURE__ */ new Map();
  for (const item of items) {
    const list = byGroup.get(item.group_id) ?? [];
    list.push(item);
    byGroup.set(item.group_id, list);
  }
  return groups.map((g) => ({
    ...g,
    is_required: g.is_required === 1,
    items: byGroup.get(g.id) ?? []
  }));
}
function buildDailyMenu(db, date, includeInactive, includePermanent) {
  const activeFilter = includeInactive ? "" : "AND p.is_active = 1";
  const permanentFilter = includePermanent ? "" : "AND c.is_daily_menu = 1";
  const rows = db.all(
    `SELECT dm.id AS daily_id, dm.price_override, p.id AS product_id, p.name, p.description,
            p.image_path, p.sort, p.base_price, p.is_active, c.name AS category_name
    FROM products p
    LEFT JOIN daily_menu dm ON dm.product_id = p.id AND dm.sell_date = ?
     LEFT JOIN categories c ON c.id = p.category_id
    WHERE (dm.id IS NOT NULL OR c.is_daily_menu = 0) ${permanentFilter} ${activeFilter}
     ORDER BY c.sort, p.sort`,
    date
  );
  const included = /* @__PURE__ */ new Map();
  for (const row of rows) included.set(row.product_id, row);
  const productIds = rows.map((r) => r.product_id);
  const groupsByProduct = /* @__PURE__ */ new Map();
  if (productIds.length > 0) {
    const inClause = productIds.map(() => "?").join(",");
    const groups = db.all(
      `SELECT pog.product_id, og.id, og.name, og.min_select, og.max_select, og.is_required
       FROM product_option_groups pog
       JOIN option_groups og ON og.id = pog.option_group_id
       WHERE pog.product_id IN (${inClause})
       ORDER BY pog.sort`,
      ...productIds
    );
    const groupIds = [...new Set(groups.map((g) => g.id))];
    const groupItems = groupIds.length > 0 ? db.all(
      `SELECT oi.group_id, oi.id, oi.name, oi.price_delta, oi.sort
             FROM option_group_items oi
             WHERE oi.group_id IN (${groupIds.map(() => "?").join(",")})
             ORDER BY oi.sort`,
      ...groupIds
    ) : [];
    const itemsByGroup = /* @__PURE__ */ new Map();
    for (const item of groupItems) {
      const list = itemsByGroup.get(item.group_id) ?? [];
      list.push(item);
      itemsByGroup.set(item.group_id, list);
    }
    for (const g of groups) {
      const list = groupsByProduct.get(g.product_id) ?? [];
      list.push({
        id: g.id,
        name: g.name,
        min_select: g.min_select,
        max_select: g.max_select,
        is_required: g.is_required === 1,
        items: (itemsByGroup.get(g.id) ?? []).map((i) => ({
          id: i.id,
          name: i.name,
          price_delta: i.price_delta
        }))
      });
      groupsByProduct.set(g.product_id, list);
    }
  }
  return rows.map((r) => ({
    daily_id: r.daily_id ?? null,
    product_id: r.product_id,
    name: r.name,
    description: r.description,
    image_path: r.image_path,
    category_name: r.category_name ?? "General",
    price: r.price_override ?? r.base_price,
    price_override: r.price_override,
    base_price: r.base_price,
    sort: r.sort,
    is_active: r.is_active === 1,
    in_menu: true,
    option_groups: groupsByProduct.get(r.product_id) ?? []
  }));
}
function validateOptionGroupShape(body) {
  if (!body || typeof body !== "object") return null;
  const b = body;
  const name = typeof b.name === "string" && b.name.trim() ? b.name.trim() : void 0;
  const minSelect = asInt(b.min_select) ?? 1;
  const maxSelect = asInt(b.max_select) ?? 1;
  const isRequired = b.is_required === true || b.is_required === 1;
  if (!name) return null;
  if (minSelect < 0 || maxSelect < 1 || minSelect > maxSelect) return null;
  if (!Array.isArray(b.items)) return null;
  const items = [];
  for (const raw of b.items) {
    if (!raw || typeof raw !== "object") return null;
    const item = raw;
    if (typeof item.name !== "string" || !item.name.trim()) return null;
    items.push({ name: item.name.trim(), priceDelta: asNumOrNull(item.price_delta) ?? 0 });
  }
  return { name, minSelect, maxSelect, isRequired, items };
}
function todayLocalISO() {
  const d = /* @__PURE__ */ new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function round2(n) {
  return Math.round(n * 100) / 100;
}
function orderSummary(db, orderId) {
  const order = db.get("SELECT * FROM orders WHERE id = ?", orderId);
  if (!order) return {};
  const items = db.all(
    `SELECT oi.*, c.name AS category_name
     FROM order_items oi
     LEFT JOIN products p ON p.id = oi.product_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE oi.order_id = ?
     ORDER BY oi.id`,
    orderId
  );
  const itemIds = items.map((i) => i.id);
  const options = itemIds.length > 0 ? db.all(
    `SELECT oio.order_item_id, oio.option_name AS name, oio.price_delta
           FROM order_item_options oio
           WHERE oio.order_item_id IN (${itemIds.map(() => "?").join(",")})
           ORDER BY oio.id`,
    ...itemIds
  ) : [];
  const payments = db.all("SELECT method, amount FROM payments WHERE order_id = ?", orderId);
  const optionsByItem = /* @__PURE__ */ new Map();
  for (const o of options) {
    const list = optionsByItem.get(o.order_item_id) ?? [];
    list.push({ name: o.name, price_delta: o.price_delta });
    optionsByItem.set(o.order_item_id, list);
  }
  return {
    id: order.id,
    order_number: order.order_number,
    status: order.status,
    created_at: order.created_at,
    paid_at: order.paid_at,
    completed_at: order.completed_at,
    completed_by: order.completed_by,
    subtotal: order.subtotal,
    iva: order.iva,
    total: order.total,
    notes: order.notes,
    received: order.received,
    shift_id: order.shift_id,
    items: items.map((i) => ({
      id: i.id,
      product_id: i.product_id,
      product_name: i.product_name,
      category_name: i.category_name ?? null,
      unit_price: i.unit_price,
      qty: i.qty,
      subtotal: i.subtotal,
      options: optionsByItem.get(i.id) ?? []
    })),
    payments
  };
}
function createApiRouter(db, dirs, printer, hub) {
  const router = express.Router();
  const sessions = /* @__PURE__ */ new Map();
  const sessionFor = (req) => {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return false;
    const session = sessions.get(token);
    if (!session) return false;
    if (session.expiresAt < Date.now()) {
      sessions.delete(token);
      return false;
    }
    return true;
  };
  const notifyMenuChanged = () => {
    hub.broadcast({ type: "menu_changed", time: (/* @__PURE__ */ new Date()).toISOString() });
  };
  router.get("/health", (_req, res) => {
    const settings = getSettings(db);
    ok(res, {
      brand: settings.brand_name,
      version: 1,
      iva: settings.iva_rate,
      time: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  router.get("/info", (req, res) => {
    const addresses = Object.values(os.networkInterfaces()).flatMap((items) => items ?? []).filter((item) => item.family === "IPv4" && !item.internal).map((item) => item.address);
    const host = req.get("host") ?? "";
    const portPart = host.includes(":") ? host.slice(host.lastIndexOf(":") + 1) : "";
    const port = Number(portPart) || 4780;
    ok(res, { port, addresses });
  });
  router.get("/settings", (_req, res) => {
    ok(res, getSettings(db));
  });
  router.put("/settings", (req, res) => {
    const body = req.body;
    if (!body || typeof body !== "object") {
      fail(res, 400, "Cuerpo inválido");
      return;
    }
    for (const [key, value] of Object.entries(body)) {
      if (value !== void 0) setSetting(db, key, value);
    }
    const updated = getSettings(db);
    printer.updateConfig(updated.printer);
    ok(res, updated);
    notifyMenuChanged();
  });
  router.get("/categories", (_req, res) => {
    ok(res, listCategories(db));
  });
  router.post("/categories", (req, res) => {
    const body = req.body;
    const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim() : null;
    if (!name) {
      fail(res, 400, "El nombre de la categoría es obligatorio");
      return;
    }
    const maxSort = asInt(body?.sort) ?? null;
    const sort = maxSort ?? (db.get("SELECT COALESCE(MAX(sort), 0) AS m FROM categories")?.m ?? 0) + 1;
    const isDailyMenu = body.is_daily_menu === false ? 0 : 1;
    const r = db.run("INSERT INTO categories (name, sort, is_daily_menu) VALUES (?, ?, ?)", name, sort, isDailyMenu);
    db.run(
      "INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)",
      (/* @__PURE__ */ new Date()).toISOString(),
      "catalogo",
      `Categoría creada: ${name}`
    );
    ok(res, { id: Number(r.lastInsertRowid) });
    notifyMenuChanged();
  });
  router.put("/categories/reorder", (req, res) => {
    const body = req.body;
    if (!Array.isArray(body?.ids)) {
      fail(res, 400, "Se esperaba una lista de ids");
      return;
    }
    const ids = body.ids;
    db.withTransaction(() => {
      ids.forEach((raw, index) => {
        const id = asInt(raw);
        if (id !== null) db.run("UPDATE categories SET sort = ? WHERE id = ?", index, id);
      });
    });
    ok(res, listCategories(db));
    notifyMenuChanged();
  });
  router.put("/categories/:id", (req, res) => {
    const id = asInt(req.params.id);
    if (id === null) {
      fail(res, 400, "Identificador inválido");
      return;
    }
    const body = req.body;
    const existing = db.get("SELECT * FROM categories WHERE id = ?", id);
    if (!existing) {
      fail(res, 404, "Categoría no encontrada");
      return;
    }
    const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim() : existing.name;
    const sort = asInt(body?.sort) ?? existing.sort;
    const isDailyMenu = body.is_daily_menu === void 0 ? existing.is_daily_menu : body.is_daily_menu === false ? 0 : 1;
    db.run("UPDATE categories SET name = ?, sort = ?, is_daily_menu = ? WHERE id = ?", name, sort, isDailyMenu, id);
    ok(res, { id });
    notifyMenuChanged();
  });
  router.delete("/categories/:id", (req, res) => {
    const id = asInt(req.params.id);
    if (id === null) {
      fail(res, 400, "Identificador inválido");
      return;
    }
    const used = db.get("SELECT COUNT(*) AS c FROM products WHERE category_id = ?", id);
    if ((used?.c ?? 0) > 0) {
      fail(res, 409, "La categoría tiene platillos. Mueve o desactiva sus platillos primero.");
      return;
    }
    const name = db.get("SELECT name FROM categories WHERE id = ?", id)?.name;
    db.run("DELETE FROM categories WHERE id = ?", id);
    db.run(
      "INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)",
      (/* @__PURE__ */ new Date()).toISOString(),
      "catalogo",
      `Categoría eliminada: ${name ?? id}`
    );
    ok(res, { id });
    notifyMenuChanged();
  });
  router.get("/products", (_req, res) => {
    ok(
      res,
      listProducts(db).map((p) => ({ ...p, option_group_ids: optionGroupIdsFor(db, p.id) }))
    );
  });
  router.post("/products", (req, res) => {
    const body = req.body;
    const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim() : null;
    const basePrice = asNumOrNull(body?.base_price);
    if (!name) {
      fail(res, 400, "El nombre del platillo es obligatorio");
      return;
    }
    if (basePrice === null || basePrice < 0) {
      fail(res, 400, "El precio base es obligatorio y no puede ser negativo");
      return;
    }
    const categoryId = asInt(body?.category_id);
    const description = typeof body?.description === "string" ? body.description : "";
    const imagePath = typeof body?.image_path === "string" ? body.image_path : "";
    const isActive = body?.is_active === false ? 0 : 1;
    const groupIds = Array.isArray(body?.option_group_ids) ? body.option_group_ids.map((x) => asInt(x)).filter((x) => x !== null) : [];
    const id = db.withTransaction(() => {
      const maxSort = db.get("SELECT COALESCE(MAX(sort), 0) AS m FROM products")?.m ?? 0;
      const r = db.run(
        "INSERT INTO products (name, category_id, base_price, description, image_path, is_active, sort) VALUES (?, ?, ?, ?, ?, ?, ?)",
        name,
        categoryId,
        basePrice,
        description,
        imagePath,
        isActive,
        maxSort + 1
      );
      const productId = Number(r.lastInsertRowid);
      groupIds.forEach((groupId, i) => {
        db.run(
          "INSERT INTO product_option_groups (product_id, option_group_id, sort) VALUES (?, ?, ?)",
          productId,
          groupId,
          i
        );
      });
      return productId;
    });
    db.run(
      "INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)",
      (/* @__PURE__ */ new Date()).toISOString(),
      "catalogo",
      `Platillo creado: ${name}`
    );
    ok(res, { id });
    notifyMenuChanged();
  });
  router.put("/products/:id", (req, res) => {
    const id = asInt(req.params.id);
    if (id === null) {
      fail(res, 400, "Identificador inválido");
      return;
    }
    const existing = db.get("SELECT * FROM products WHERE id = ?", id);
    if (!existing) {
      fail(res, 404, "Platillo no encontrado");
      return;
    }
    const body = req.body;
    const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim() : existing.name;
    const basePrice = asNumOrNull(body?.base_price) ?? existing.base_price;
    const categoryId = body?.category_id === void 0 || body?.category_id === null ? existing.category_id : asInt(body.category_id);
    const description = typeof body?.description === "string" ? body.description : existing.description;
    const imagePath = typeof body?.image_path === "string" ? body.image_path : existing.image_path;
    const isActive = body?.is_active === void 0 ? existing.is_active : body.is_active === false ? 0 : 1;
    const hasGroups = Array.isArray(body?.option_group_ids);
    db.withTransaction(() => {
      db.run(
        "UPDATE products SET name = ?, category_id = ?, base_price = ?, description = ?, image_path = ?, is_active = ? WHERE id = ?",
        name,
        categoryId,
        basePrice,
        description,
        imagePath,
        isActive,
        id
      );
      if (hasGroups) {
        const groupIds = body.option_group_ids.map((x) => asInt(x)).filter((x) => x !== null);
        db.run("DELETE FROM product_option_groups WHERE product_id = ?", id);
        groupIds.forEach((groupId, i) => {
          db.run(
            "INSERT INTO product_option_groups (product_id, option_group_id, sort) VALUES (?, ?, ?)",
            id,
            groupId,
            i
          );
        });
      }
    });
    ok(res, { id });
    notifyMenuChanged();
  });
  router.post("/products/:id/photo", (req, res) => {
    const id = asInt(req.params.id);
    if (id === null) {
      fail(res, 400, "Identificador inválido");
      return;
    }
    const existing = db.get("SELECT * FROM products WHERE id = ?", id);
    if (!existing) {
      fail(res, 404, "Platillo no encontrado");
      return;
    }
    const data = req.body?.data;
    if (typeof data !== "string" || !data) {
      fail(res, 400, "Se esperaba el campo data (base64 o data-url de la imagen)");
      return;
    }
    const match = /^data:([a-zA-Z\/0-9+\-.]+);base64,(.+)$/s.exec(data);
    const base64 = match ? match[2] : data;
    const mime = match ? match[1] : base64.startsWith("/9j/") ? "image/jpeg" : base64.startsWith("iVBORw0KGgo") ? "image/png" : base64.startsWith("UklGR") ? "image/webp" : "";
    const extByMime = {
      "image/png": "png",
      "image/jpeg": "jpg",
      "image/webp": "webp"
    };
    const ext = extByMime[mime];
    if (!ext) {
      fail(res, 400, "Formato no soportado (usa PNG, JPG o WebP)");
      return;
    }
    let raw;
    try {
      raw = Buffer.from(base64, "base64");
    } catch {
      fail(res, 400, "Imagen inválida");
      return;
    }
    if (raw.length === 0 || raw.length > 4 * 1024 * 1024) {
      fail(res, 400, "La imagen debe pesar hasta 4 MB");
      return;
    }
    const dir = path.join(dirs.dataDir, "uploads", "products");
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `${id}.${ext}`);
    fs.writeFileSync(filePath, raw);
    const newImage = `/files/products/${id}.${ext}`;
    if (existing.image_path && existing.image_path.startsWith("/files/") && existing.image_path !== newImage) {
      try {
        fs.unlinkSync(path.join(dir, path.posix.basename(decodeURIComponent(existing.image_path))));
      } catch {
      }
    }
    db.run("UPDATE products SET image_path = ? WHERE id = ?", newImage, id);
    ok(res, { id, image_path: newImage });
    notifyMenuChanged();
  });
  router.delete("/products/:id", (req, res) => {
    const id = asInt(req.params.id);
    if (id === null) {
      fail(res, 400, "Identificador inválido");
      return;
    }
    const existing = db.get("SELECT * FROM products WHERE id = ?", id);
    if (!existing) {
      fail(res, 404, "Platillo no encontrado");
      return;
    }
    if (existing.image_path && existing.image_path.startsWith("/files/")) {
      const relative = existing.image_path.replace(/^\//, "");
      const filePath = path.join(dirs.dataDir, relative.replace(/^files\//, ""));
      try {
        fs.unlinkSync(filePath);
      } catch {
      }
    }
    db.withTransaction(() => {
      db.run("DELETE FROM products WHERE id = ?", id);
      db.run(
        "INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)",
        (/* @__PURE__ */ new Date()).toISOString(),
        "catalogo",
        `Platillo eliminado: ${existing.name}`
      );
    });
    ok(res, { id });
    notifyMenuChanged();
  });
  router.get("/option-groups", (_req, res) => {
    ok(res, listOptionGroups(db));
  });
  router.post("/option-groups", (req, res) => {
    const shape = validateOptionGroupShape(req.body);
    if (!shape) {
      fail(res, 400, "Revisa el grupo: nombre obligatorio y rango de selección válido (mín ≤ máx)");
      return;
    }
    const id = db.withTransaction(() => {
      const r = db.run(
        "INSERT INTO option_groups (name, min_select, max_select, is_required) VALUES (?, ?, ?, ?)",
        shape.name,
        shape.minSelect,
        shape.maxSelect,
        shape.isRequired ? 1 : 0
      );
      const groupId = Number(r.lastInsertRowid);
      shape.items.forEach((item, index) => {
        db.run(
          "INSERT INTO option_group_items (group_id, name, price_delta, sort) VALUES (?, ?, ?, ?)",
          groupId,
          item.name,
          item.priceDelta,
          index
        );
      });
      return groupId;
    });
    ok(res, { id });
    notifyMenuChanged();
  });
  router.put("/option-groups/:id", (req, res) => {
    const id = asInt(req.params.id);
    if (id === null) {
      fail(res, 400, "Identificador inválido");
      return;
    }
    const existing = db.get("SELECT * FROM option_groups WHERE id = ?", id);
    if (!existing) {
      fail(res, 404, "Grupo de opciones no encontrado");
      return;
    }
    const shape = validateOptionGroupShape(req.body);
    if (!shape) {
      fail(res, 400, "Revisa el grupo: nombre obligatorio y rango de selección válido (mín ≤ máx)");
      return;
    }
    db.withTransaction(() => {
      db.run(
        "UPDATE option_groups SET name = ?, min_select = ?, max_select = ?, is_required = ? WHERE id = ?",
        shape.name,
        shape.minSelect,
        shape.maxSelect,
        shape.isRequired ? 1 : 0,
        id
      );
      db.run("DELETE FROM option_group_items WHERE group_id = ?", id);
      shape.items.forEach((item, index) => {
        db.run(
          "INSERT INTO option_group_items (group_id, name, price_delta, sort) VALUES (?, ?, ?, ?)",
          id,
          item.name,
          item.priceDelta,
          index
        );
      });
    });
    ok(res, { id });
    notifyMenuChanged();
  });
  router.delete("/option-groups/:id", (req, res) => {
    const id = asInt(req.params.id);
    if (id === null) {
      fail(res, 400, "Identificador inválido");
      return;
    }
    const existing = db.get("SELECT * FROM option_groups WHERE id = ?", id);
    if (!existing) {
      fail(res, 404, "Grupo de opciones no encontrado");
      return;
    }
    db.run("DELETE FROM option_groups WHERE id = ?", id);
    ok(res, { id });
    notifyMenuChanged();
  });
  router.get("/daily-menu", (req, res) => {
    const date = typeof req.query.date === "string" ? req.query.date : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const includeInactive = req.query.all === "1";
    ok(res, buildDailyMenu(db, date, includeInactive, req.query.include_permanent === "1"));
  });
  router.post("/daily-menu/upsert", (req, res) => {
    const body = req.body;
    const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
    const productId = asInt(body?.product_id);
    if (!date || productId === null) {
      fail(res, 400, "Fecha y producto son obligatorios");
      return;
    }
    const product = db.get("SELECT id FROM products WHERE id = ?", productId);
    if (!product) {
      fail(res, 404, "Platillo no encontrado");
      return;
    }
    const priceOverride = asNumOrNull(body?.price_override);
    db.run(
      `INSERT INTO daily_menu (product_id, sell_date, price_override) VALUES (?, ?, ?)
       ON CONFLICT(product_id, sell_date) DO UPDATE SET price_override = excluded.price_override`,
      productId,
      date,
      priceOverride
    );
    ok(res, { date, product_id: productId, price_override: priceOverride });
    notifyMenuChanged();
  });
  router.post("/daily-menu/remove", (req, res) => {
    const body = req.body;
    const date = typeof body?.date === "string" ? body.date : null;
    const productId = asInt(body?.product_id);
    if (!date || productId === null) {
      fail(res, 400, "Fecha y producto son obligatorios");
      return;
    }
    db.run("DELETE FROM daily_menu WHERE sell_date = ? AND product_id = ?", date, productId);
    ok(res, { removed: true });
    notifyMenuChanged();
  });
  router.post("/daily-menu/copy", (req, res) => {
    const body = req.body;
    const fromDate = typeof body?.from_date === "string" ? body.from_date : null;
    const toDate = typeof body?.to_date === "string" ? body.to_date : null;
    if (!fromDate || !toDate) {
      fail(res, 400, "Se necesitan las fechas de origen y destino");
      return;
    }
    const source = db.all(
      "SELECT product_id, price_override FROM daily_menu WHERE sell_date = ?",
      fromDate
    );
    db.withTransaction(() => {
      db.run("DELETE FROM daily_menu WHERE sell_date = ?", toDate);
      for (const row of source) {
        db.run(
          "INSERT INTO daily_menu (product_id, sell_date, price_override) VALUES (?, ?, ?)",
          row.product_id,
          toDate,
          row.price_override
        );
      }
    });
    db.run(
      "INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)",
      (/* @__PURE__ */ new Date()).toISOString(),
      "menu",
      `Menú del ${fromDate} copiado a ${toDate} (${source.length} platillos)`
    );
    ok(res, { copied: source.length });
    notifyMenuChanged();
  });
  router.post("/daily-menu/fill", (req, res) => {
    const body = req.body;
    const date = typeof body?.date === "string" ? body.date : null;
    if (!date) {
      fail(res, 400, "La fecha es obligatoria");
      return;
    }
    const active = db.all("SELECT id FROM products WHERE is_active = 1 ORDER BY sort, id");
    let added = 0;
    for (const product of active) {
      const exists = db.get(
        "SELECT COUNT(*) AS c FROM daily_menu WHERE sell_date = ? AND product_id = ?",
        date,
        product.id
      );
      if ((exists?.c ?? 0) === 0) {
        db.run(
          "INSERT INTO daily_menu (product_id, sell_date, price_override) VALUES (?, ?, NULL)",
          product.id,
          date
        );
        added += 1;
      }
    }
    ok(res, { added });
    notifyMenuChanged();
  });
  router.post("/daily-menu/clear", (req, res) => {
    const body = req.body;
    const date = typeof body?.date === "string" ? body.date : null;
    if (!date) {
      fail(res, 400, "La fecha es obligatoria");
      return;
    }
    db.run("DELETE FROM daily_menu WHERE sell_date = ?", date);
    ok(res, { cleared: true });
    notifyMenuChanged();
  });
  router.put("/theme", (req, res) => {
    const body = req.body ?? {};
    const settings = getSettings(db);
    const template = typeof body.template === "string" && body.template ? body.template : settings.menu_template;
    const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
    const theme = writeMenuTheme(dirs.templatesDir, template, {
      ...body.theme && typeof body.theme === "object" ? body.theme : {},
      ...body.colors && typeof body.colors === "object" ? { colors: body.colors } : {},
      ...body.pos && typeof body.pos === "object" ? { pos: body.pos } : {}
    });
    const next = { menu_template: template };
    if (typeof body.hero_image === "string") {
      if (date) next[`menu_hero_image_${date}`] = body.hero_image;
      else next.menu_hero_image = body.hero_image;
    }
    if (body.brand && typeof body.brand === "object") {
      const b = body.brand;
      if (typeof b.name === "string") next.brand_name = b.name;
      if (typeof b.slogan === "string") next.slogan = b.slogan;
      if (b.colors && typeof b.colors === "object") next.colors = b.colors;
      if (typeof b.hero_image === "string") {
        if (date) next[`menu_hero_image_${date}`] = b.hero_image;
        else next.menu_hero_image = b.hero_image;
      }
    }
    if (typeof body.colors === "object") next.colors = body.colors;
    for (const k of Object.keys(next)) setSetting(db, k, next[k]);
    const updated = getSettings(db);
    const datedHero = date ? db.get("SELECT value FROM settings WHERE key = ?", `menu_hero_image_${date}`)?.value : void 0;
    let heroImage = updated.menu_hero_image;
    if (datedHero) {
      try {
        heroImage = JSON.parse(datedHero);
      } catch {
        heroImage = datedHero;
      }
    }
    ok(res, { theme, brand: { name: updated.brand_name, slogan: updated.slogan, colors: updated.colors, hero_image: heroImage } });
    notifyMenuChanged();
  });
  router.get("/theme", (req, res) => {
    const settings = getSettings(db);
    const theme = readMenuTheme(dirs.templatesDir, settings.menu_template);
    const date = typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : null;
    const datedHero = date ? db.get("SELECT value FROM settings WHERE key = ?", `menu_hero_image_${date}`)?.value : void 0;
    let heroImage = settings.menu_hero_image;
    if (datedHero) {
      try {
        heroImage = JSON.parse(datedHero);
      } catch {
        heroImage = datedHero;
      }
    }
    theme.hero = { ...theme.hero, image: heroImage };
    ok(res, {
      theme,
      brand: {
        name: settings.brand_name,
        slogan: settings.slogan,
        colors: settings.colors,
        hero_image: heroImage
      }
    });
  });
  router.get("/orders", (req, res) => {
    const date = typeof req.query.date === "string" ? req.query.date : null;
    const status = typeof req.query.status === "string" ? req.query.status : null;
    const where = [];
    const params = [];
    if (date) {
      where.push("substr(created_at, 1, 10) = ?");
      params.push(date);
    }
    if (status) {
      where.push("status = ?");
      params.push(status);
    }
    const rows = db.all(
      `SELECT id FROM orders ${where.length > 0 ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY id DESC LIMIT 200`,
      ...params
    );
    ok(res, rows.map((r) => orderSummary(db, r.id)));
  });
  router.post("/auth/login", (req, res) => {
    const pin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";
    const expected = getSettings(db).orders_complete_pin;
    if (!expected) {
      fail(res, 400, "El PIN de completado aún no está configurado en Ajustes");
      return;
    }
    if (pin === "" || pin !== expected) {
      fail(res, 401, "PIN incorrecto");
      return;
    }
    for (const [token2, s] of sessions) {
      if (s.expiresAt < Date.now()) sessions.delete(token2);
    }
    const token = node_crypto.randomBytes(24).toString("hex");
    sessions.set(token, { expiresAt: Date.now() + SESSION_TTL_MS });
    ok(res, { token, expires_in: Math.floor(SESSION_TTL_MS / 1e3) });
  });
  router.get("/shifts", (_req, res) => {
    ok(res, db.all("SELECT id, opened_at, closed_at, cashier_name, opening_cash, closing_declared, status FROM shifts ORDER BY id DESC LIMIT 100"));
  });
  router.get("/shifts/open", (_req, res) => {
    ok(res, db.get("SELECT id, opened_at, closed_at, cashier_name, opening_cash, closing_declared, status FROM shifts WHERE status = 'open' ORDER BY id LIMIT 1") ?? null);
  });
  router.post("/shifts/open", (req, res) => {
    const body = req.body;
    const cashierName = typeof body?.cashier_name === "string" ? body.cashier_name.trim() : "";
    const openingCash = asNumOrNull(body?.opening_cash);
    if (!cashierName) {
      fail(res, 400, "Escribe el nombre del cajero");
      return;
    }
    if (openingCash === null || openingCash < 0) {
      fail(res, 400, "El efectivo inicial no es válido");
      return;
    }
    if (db.get("SELECT id FROM shifts WHERE status = 'open' LIMIT 1")) {
      fail(res, 409, "Ya existe un turno abierto");
      return;
    }
    const openedAt = (/* @__PURE__ */ new Date()).toISOString();
    const result = db.run(
      "INSERT INTO shifts (opened_at, cashier_name, opening_cash, status) VALUES (?, ?, ?, ?)",
      openedAt,
      cashierName,
      openingCash,
      "open"
    );
    db.run("INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)", openedAt, "turno", `Turno abierto por ${cashierName}`);
    ok(res, db.get("SELECT id, opened_at, closed_at, cashier_name, opening_cash, closing_declared, status FROM shifts WHERE id = ?", Number(result.lastInsertRowid)));
  });
  router.post("/shifts/:id/close", (req, res) => {
    const id = asInt(req.params.id);
    const declared = asNumOrNull(req.body?.closing_declared);
    if (id === null) {
      fail(res, 400, "Identificador inválido");
      return;
    }
    if (declared === null || declared < 0) {
      fail(res, 400, "El efectivo declarado no es válido");
      return;
    }
    const shift = db.get("SELECT id, cashier_name, status FROM shifts WHERE id = ?", id);
    if (!shift) {
      fail(res, 404, "Turno no encontrado");
      return;
    }
    if (shift.status !== "open") {
      fail(res, 409, "El turno ya está cerrado");
      return;
    }
    const closedAt = (/* @__PURE__ */ new Date()).toISOString();
    db.run("UPDATE shifts SET closed_at = ?, closing_declared = ?, status = ? WHERE id = ?", closedAt, declared, "closed", id);
    db.run("INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)", closedAt, "turno", `Turno cerrado por ${shift.cashier_name}`);
    ok(res, db.get("SELECT id, opened_at, closed_at, cashier_name, opening_cash, closing_declared, status FROM shifts WHERE id = ?", id));
  });
  router.get("/reports/summary", (req, res) => {
    const from = typeof req.query.from === "string" ? req.query.from : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const to = typeof req.query.to === "string" ? req.query.to : from;
    const paidWhere = "o.status = 'paid' AND substr(o.created_at, 1, 10) BETWEEN ? AND ?";
    const totals = db.get(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(o.subtotal), 0) AS subtotal, COALESCE(SUM(o.iva), 0) AS iva, COALESCE(SUM(o.total), 0) AS total FROM orders o WHERE ${paidWhere}`,
      from,
      to
    );
    const byMethod = db.all(`SELECT p.method, COALESCE(SUM(p.amount), 0) AS total, COUNT(DISTINCT p.order_id) AS orders FROM payments p JOIN orders o ON o.id = p.order_id WHERE ${paidWhere} GROUP BY p.method ORDER BY total DESC`, from, to);
    const byProduct = db.all(`SELECT oi.product_name, SUM(oi.qty) AS qty, COALESCE(SUM(oi.subtotal), 0) AS total FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${paidWhere} GROUP BY oi.product_name ORDER BY total DESC`, from, to);
    const byShift = db.all(`SELECT COALESCE(s.cashier_name, 'Sin turno') AS cashier_name, COUNT(o.id) AS orders, COALESCE(SUM(o.total), 0) AS total FROM orders o LEFT JOIN shifts s ON s.id = o.shift_id WHERE ${paidWhere} GROUP BY s.id ORDER BY total DESC`, from, to);
    ok(res, { from, to, totals, byMethod, byProduct, byShift });
  });
  router.get("/reports/cash-cut", (req, res) => {
    const shiftId = asInt(req.query.shift_id);
    if (shiftId === null) {
      fail(res, 400, "El turno es obligatorio");
      return;
    }
    const shift = db.get("SELECT id, opened_at, closed_at, cashier_name, opening_cash, closing_declared, status FROM shifts WHERE id = ?", shiftId);
    if (!shift) {
      fail(res, 404, "Turno no encontrado");
      return;
    }
    const byMethod = db.all(`SELECT p.method, COALESCE(SUM(p.amount), 0) AS total FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.shift_id = ? AND o.status = 'paid' GROUP BY p.method`, shiftId);
    const cashSales = byMethod.find((row) => row.method === "cash")?.total ?? 0;
    const expectedCash = Number(shift.opening_cash) + cashSales;
    const declared = shift.closing_declared;
    ok(res, { shift, byMethod, expectedCash, declaredCash: declared, variance: declared === null ? null : Number(declared) - expectedCash });
  });
  router.post("/shifts/:id/print", async (req, res) => {
    const id = asInt(req.params.id);
    if (id === null) {
      fail(res, 400, "Identificador inválido");
      return;
    }
    const shift = db.get("SELECT id, opened_at, cashier_name, opening_cash, closing_declared FROM shifts WHERE id = ?", id);
    if (!shift) {
      fail(res, 404, "Turno no encontrado");
      return;
    }
    const byMethod = db.all(`SELECT p.method, COALESCE(SUM(p.amount), 0) AS amount FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.shift_id = ? AND o.status = 'paid' GROUP BY p.method`, id);
    const cashSales = byMethod.find((row) => row.method === "cash")?.amount ?? 0;
    const expectedCash = Number(shift.opening_cash) + cashSales;
    const settings = getSettings(db);
    const ticket = buildTicket({
      brand: settings.brand_name,
      slogan: settings.slogan,
      footer: `Corte de turno · ${shift.cashier_name}`,
      order_number: shift.id,
      created_at: (/* @__PURE__ */ new Date()).toISOString(),
      notes: `Efectivo esperado ${expectedCash.toFixed(2)} · Declarado ${shift.closing_declared === null ? "pendiente" : shift.closing_declared.toFixed(2)}`,
      subtotal: byMethod.reduce((sum, row) => sum + row.amount, 0),
      iva: 0,
      total: byMethod.reduce((sum, row) => sum + row.amount, 0),
      received: shift.closing_declared ?? 0,
      items: [],
      payments: byMethod.map((row) => ({ method: row.method, amount: row.amount }))
    }, settings.printer.widthMM);
    ok(res, await printer.printTicket(ticket));
  });
  router.post("/orders", (req, res) => {
    const body = req.body;
    if (!Array.isArray(body?.items) || body.items.length === 0) {
      fail(res, 400, "El pedido no tiene platillos");
      return;
    }
    if (!Array.isArray(body?.payments) || body.payments.length === 0) {
      fail(res, 400, "Faltan los pagos");
      return;
    }
    const openShift = db.get("SELECT id FROM shifts WHERE status = 'open' ORDER BY id LIMIT 1");
    if (!openShift) {
      fail(res, 409, "Abre un turno antes de registrar ventas");
      return;
    }
    const ivaRate = getSettings(db).iva_rate;
    const date = todayLocalISO();
    const menuPrices = /* @__PURE__ */ new Map();
    const lines = [];
    for (const raw of body.items) {
      const line = raw;
      const productId = asInt(line.product_id);
      const qty = asInt(line.qty);
      if (productId === null || qty === null || qty < 1) {
        fail(res, 400, "Línea de pedido inválida");
        return;
      }
      if (!menuPrices.has(productId)) {
        const menu = db.get(
          `SELECT COALESCE(dm.price_override, p.base_price) AS price
           FROM products p
           LEFT JOIN daily_menu dm ON dm.product_id = p.id AND dm.sell_date = ?
           WHERE p.id = ? AND p.is_active = 1`,
          date,
          productId
        );
        if (!menu) {
          fail(res, 400, `El platillo ${productId} no está disponible`);
          return;
        }
        menuPrices.set(productId, menu.price);
      }
      const basePrice = menuPrices.get(productId) ?? 0;
      const groups = /* @__PURE__ */ new Map();
      const rows = db.all(
        `SELECT pog.option_group_id AS group_id, og.name AS group_name, og.min_select, og.max_select, og.is_required,
                oi.id AS item_id, oi.name AS item_name, oi.price_delta AS item_delta
         FROM product_option_groups pog
         JOIN option_groups og ON og.id = pog.option_group_id
         LEFT JOIN option_group_items oi ON oi.group_id = pog.option_group_id
         WHERE pog.product_id = ?
         ORDER BY pog.sort, oi.sort`,
        productId
      );
      for (const r of rows) {
        let g = groups.get(r.group_id);
        if (!g) {
          g = { name: r.group_name, min: r.min_select, max: r.max_select, required: r.is_required === 1, items: /* @__PURE__ */ new Map() };
          groups.set(r.group_id, g);
        }
        if (r.item_id !== null && r.item_name !== null) {
          g.items.set(r.item_id, { name: r.item_name, delta: r.item_delta ?? 0 });
        }
      }
      const sent = /* @__PURE__ */ new Map();
      for (const opt of line.options ?? []) {
        const gid = asInt(opt.option_group_id);
        if (gid === null || !groups.has(gid)) {
          fail(res, 400, "Grupo de opciones no pertenece al platillo");
          return;
        }
        const ids = [];
        for (const rawId of opt.item_ids ?? []) {
          const iid = asInt(rawId);
          if (iid === null) {
            fail(res, 400, "Opción inválida");
            return;
          }
          ids.push(iid);
        }
        sent.set(gid, ids);
      }
      const optionSnapshot = [];
      for (const [gid, g] of groups) {
        const ids = sent.get(gid) ?? [];
        const unique = new Set(ids);
        const count = unique.size;
        if (count < g.min || count > g.max) {
          fail(
            res,
            400,
            `Elige entre ${g.min} y ${g.max} opciones de "${g.name}"`
          );
          return;
        }
        for (const iid of unique) {
          const item = g.items.get(iid);
          if (!item) {
            fail(res, 400, "Opción inválida para el platillo");
            return;
          }
          optionSnapshot.push({ name: item.name, price_delta: item.delta });
        }
      }
      const itemUnit = basePrice + optionSnapshot.reduce((acc, o) => acc + o.price_delta, 0);
      lines.push({
        product_id: productId,
        qty,
        unit_price: round2(itemUnit),
        subtotal: round2(itemUnit * qty),
        options: optionSnapshot
      });
    }
    const subtotal = round2(lines.reduce((acc, l) => acc + l.subtotal, 0));
    const applyIva = body?.apply_iva === true;
    const iva = applyIva ? round2(subtotal * ivaRate) : 0;
    const total = round2(subtotal + iva);
    const allowedPayments = /* @__PURE__ */ new Set(["cash", "card", "transfer"]);
    let paid = 0;
    const payments = [];
    for (const p of body.payments) {
      const method = typeof p.method === "string" ? p.method : "";
      const amount = typeof p.amount === "number" ? p.amount : NaN;
      if (!allowedPayments.has(method) || !Number.isFinite(amount) || amount < 0) {
        fail(res, 400, "Método de pago o monto inválido");
        return;
      }
      payments.push({ method, amount: round2(amount) });
      paid += amount;
    }
    if (Math.abs(paid - total) > 5e-3) {
      fail(res, 400, `Los pagos no cubren el total (faltan ${round2(total - paid)})`);
      return;
    }
    const notes = typeof body?.notes === "string" ? body.notes.trim() : "";
    const received = typeof body?.received === "number" && body.received > 0 ? round2(body.received) : 0;
    const orderNumber = (db.get("SELECT COALESCE(MAX(order_number), 0) AS m FROM orders")?.m ?? 0) + 1;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const orderId = db.withTransaction(() => {
      const r = db.run(
        "INSERT INTO orders (order_number, created_at, paid_at, status, subtotal, iva, total, notes, received, shift_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        orderNumber,
        now,
        now,
        "paid",
        subtotal,
        iva,
        total,
        notes,
        received,
        openShift?.id ?? null
      );
      const id = Number(r.lastInsertRowid);
      for (const line of lines) {
        const ir = db.run(
          "INSERT INTO order_items (order_id, product_id, product_name, unit_price, qty, subtotal) VALUES (?, ?, ?, ?, ?, ?)",
          id,
          line.product_id,
          db.get("SELECT name FROM products WHERE id = ?", line.product_id)?.name ?? `Platillo ${line.product_id}`,
          line.unit_price,
          line.qty,
          line.subtotal
        );
        const itemId = Number(ir.lastInsertRowid);
        for (const o of line.options) {
          db.run(
            "INSERT INTO order_item_options (order_item_id, option_name, price_delta) VALUES (?, ?, ?)",
            itemId,
            o.name,
            o.price_delta
          );
        }
      }
      for (const p of payments) {
        db.run("INSERT INTO payments (order_id, method, amount) VALUES (?, ?, ?)", id, p.method, p.amount);
      }
      return id;
    });
    db.run(
      "INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)",
      now,
      "venta",
      `Venta #${orderNumber} registrada por $${total.toFixed(2)}`
    );
    const summary = orderSummary(db, orderId);
    hub.broadcast({ type: "order_created", data: summary });
    ok(res, summary);
  });
  router.post("/orders/:id/cancel", (req, res) => {
    const id = asInt(req.params.id);
    if (id === null) {
      fail(res, 400, "Identificador inválido");
      return;
    }
    const order = db.get(
      "SELECT order_number, status, total FROM orders WHERE id = ?",
      id
    );
    if (!order) {
      fail(res, 404, "Pedido no encontrado");
      return;
    }
    if (order.status !== "paid") {
      fail(res, 400, "Solo se puede cancelar un pedido cobrado");
      return;
    }
    db.run("UPDATE orders SET status = ? WHERE id = ?", "cancelled", id);
    db.run(
      "INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)",
      (/* @__PURE__ */ new Date()).toISOString(),
      "venta",
      `Pedido #${order.order_number} cancelado (reembolso $${order.total.toFixed(2)})`
    );
    ok(res, orderSummary(db, id));
  });
  router.post("/orders/:id/complete", (req, res) => {
    if (!sessionFor(req)) {
      fail(res, 401, "No autorizado: inicia sesión desde la pantalla de completado");
      return;
    }
    const id = asInt(req.params.id);
    if (id === null) {
      fail(res, 400, "Identificador inválido");
      return;
    }
    const order = db.get(
      "SELECT order_number, status FROM orders WHERE id = ?",
      id
    );
    if (!order) {
      fail(res, 404, "Pedido no encontrado");
      return;
    }
    if (order.status !== "paid") {
      fail(res, 400, "Solo se puede completar un pedido cobrado");
      return;
    }
    const summary = orderSummary(db, id);
    if (!hasComida(summary.items)) {
      fail(res, 400, "Este pedido no contiene comida");
      return;
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run("UPDATE orders SET status = ?, completed_at = ?, completed_by = ? WHERE id = ?", "completed", now, clientIp(req), id);
    db.run(
      "INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)",
      now,
      "venta",
      `Pedido #${order.order_number} completado (surtido)`
    );
    const updated = orderSummary(db, id);
    hub.broadcast({ type: "order_completed", data: updated });
    ok(res, updated);
  });
  router.post("/printer/test", async (_req, res) => {
    ok(res, await printer.testPrint());
  });
  router.post("/orders/:id/print", async (req, res) => {
    const id = asInt(req.params.id);
    const summary = id === null ? {} : orderSummary(db, id);
    if (!summary.id) {
      fail(res, 404, "Pedido no encontrado");
      return;
    }
    const settings = getSettings(db);
    const ticket = buildTicket(
      {
        brand: settings.brand_name,
        slogan: settings.slogan,
        footer: summary.iva > 0 ? `Esperamos que lo disfrutes · IVA ${Math.round(settings.iva_rate * 100)}%` : "Esperamos que lo disfrutes",
        order_number: summary.order_number,
        created_at: summary.created_at,
        notes: summary.notes,
        subtotal: summary.subtotal,
        iva: summary.iva,
        total: summary.total,
        received: summary.received,
        items: summary.items,
        payments: summary.payments
      },
      settings.printer.widthMM
    );
    ok(res, await printer.printTicket(ticket));
  });
  return router;
}
class WsHub {
  clients = /* @__PURE__ */ new Set();
  wss = new ws.WebSocketServer({ noServer: true });
  heartbeat;
  constructor(server) {
    server.on("upgrade", (req, socket, head) => {
      const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
      if (pathname === "/ws") {
        this.wss.handleUpgrade(req, socket, head, (ws2) => this.wss.emit("connection", ws2, req));
      } else {
        socket.destroy();
      }
    });
    this.wss.on("connection", (ws2) => {
      ws2.on("error", () => void 0);
      ws2.on("close", () => {
        this.clients.delete(ws2);
      });
      this.clients.add(ws2);
      ws2.send(JSON.stringify({ type: "hello", time: (/* @__PURE__ */ new Date()).toISOString() }));
    });
    this.heartbeat = setInterval(() => {
      this.broadcast({ type: "heartbeat" });
    }, 25e3);
    this.heartbeat.unref();
  }
  broadcast(msg) {
    const data = JSON.stringify(msg);
    for (const ws$1 of this.clients) {
      if (ws$1.readyState === ws.WebSocket.OPEN) ws$1.send(data);
    }
  }
  close() {
    clearInterval(this.heartbeat);
    this.wss.close();
    for (const ws2 of this.clients) ws2.close();
  }
}
const DEFAULT_PORT = 4780;
function backupDatabase(db, dataDir) {
  const source = path.join(dataDir, "fruty-pos.db");
  if (!fs.existsSync(source)) return;
  db.exec("PRAGMA wal_checkpoint(PASSIVE)");
  const backupDir = path.join(dataDir, "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[.:]/g, "-");
  fs.copyFileSync(source, path.join(backupDir, `fruty-pos-${stamp}.db`));
  const backups = fs.readdirSync(backupDir).filter((name) => name.endsWith(".db")).sort();
  for (const old of backups.slice(0, -30)) fs.rmSync(path.join(backupDir, old), { force: true });
}
function buildApp(db, dirs, printer) {
  const app = express();
  app.use(express.json());
  const server = node_http.createServer(app);
  const hub = new WsHub(server);
  app.use("/api", createApiRouter(db, dirs, printer, hub));
  app.use("/files", express.static(path.join(dirs.dataDir, "uploads")));
  app.use((req, res, next) => {
    if (req.path.startsWith("/assets/")) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    } else {
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
    }
    next();
  });
  const staticExists = fs.existsSync(path.join(dirs.staticDir, "index.html"));
  if (staticExists) {
    app.use(express.static(dirs.staticDir));
  }
  app.use((req, res) => {
    if (req.path.startsWith("/api")) {
      res.status(404).json({ ok: false, error: "Ruta no encontrada" });
      return;
    }
    if (staticExists) {
      res.sendFile(path.join(dirs.staticDir, "index.html"));
      return;
    }
    res.status(200).send(
      `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Fruty Lonch</title></head>
        <body style="font-family:system-ui;background:#fdf6ec;color:#212121;padding:2rem">
        <h1>Fruty Lonch</h1>
        <p>Servidor corriendo. En modo desarrollo abre la aplicación desde la ventana de Electron.</p>
        <p>Pantallas web (una vez construido el renderer): <a href="/menu">/menu</a> · <a href="/pedidos">/pedidos</a></p>
        <p>API: <a href="/api/health">/api/health</a></p>
        </body></html>`
    );
  });
  return { app, server, hub };
}
function startServer(dirs, port = DEFAULT_PORT) {
  ensureDefaultTheme(dirs.templatesDir);
  const db = Db.open(dirs.dataDir);
  backupDatabase(db, dirs.dataDir);
  const printer = new PrinterService(getSettings(db).printer);
  const { server, hub } = buildApp(db, dirs, printer);
  return new Promise((resolve, reject) => {
    const tryListen = (attempt) => {
      server.once("error", (err) => {
        if (err.code === "EADDRINUSE" && attempt < 10) {
          tryListen(attempt + 1);
        } else {
          server.close();
          reject(err);
        }
      });
      server.listen(port + attempt, "0.0.0.0", () => {
        resolve({
          port: port + attempt,
          server,
          db,
          dbPath: path.join(dirs.dataDir, "fruty-pos.db"),
          hub,
          printer
        });
      });
    };
    tryListen(0);
  });
}
function runStandalone() {
  const home = os.homedir();
  const dataDir = process.env["FRUTY_DATA_DIR"] ?? path.join(home, ".fruty-lonch-pos");
  const staticDir = process.env["FRUTY_STATIC_DIR"] ?? path.join(process.cwd(), "out", "renderer");
  const templatesDir = process.env["FRUTY_TEMPLATES_DIR"] ?? path.join(dataDir, "templates");
  const port = Number(process.env["FRUTY_PORT"] ?? DEFAULT_PORT);
  startServer({ dataDir, staticDir, templatesDir }, port).then((running) => {
    console.log(`[fruty] servidor listo en http://0.0.0.0:${running.port}`);
    console.log(`[fruty] base de datos en ${running.dbPath}`);
  }).catch((err) => {
    console.error("[fruty] error al iniciar el servidor:", err);
    process.exit(1);
  });
}
if (process.env["FRUTY_STANDALONE"] === "1") {
  runStandalone();
}
exports.DEFAULT_PORT = DEFAULT_PORT;
exports.WsHub = WsHub;
exports.startServer = startServer;
