import { spawn } from 'node:child_process'
import net from 'node:net'
import fs from 'node:fs'

export interface TicketLine {
  text: string
  bold?: boolean
  center?: boolean
  double?: boolean
}

export interface TicketTotals {
  subtotal: number
  iva: number
  total: number
  received: number
  change: number
}

export interface TicketPayment {
  method: string
  amount: number
  usd_amount?: number | null
}

export interface TicketData {
  brand: string
  orderNumber: number
  date: string
  lines: TicketLine[]
  totals: TicketTotals
  payments: TicketPayment[]
  notes?: string
  footer?: string
}

export interface PrintResult {
  ok: boolean
  message: string
}

export interface PrinterConfig {
  enabled: boolean
  interface: string
  vendor: string
  widthMM: number
  printerName: string
  ip: string
  port: number
}

export interface ReceiptOption {
  name: string
  price_delta: number
}

export interface ReceiptItem {
  product_name: string
  unit_price: number
  qty: number
  subtotal: number
  options: ReceiptOption[]
}

export interface ReceiptData {
  brand: string
  legal_name?: string
  rfc?: string
  slogan?: string
  footer?: string
  order_number: number
  register_name?: string
  reprint?: boolean
  created_at: string
  notes?: string
  subtotal: number
  iva: number
  total: number
  received: number
  change?: number
  items: ReceiptItem[]
  payments: TicketPayment[]
  nota?: boolean
  nota_label?: string
  kind?: 'venta' | 'corte'
  cash?: { opening: number; sales: number; dollarSales?: number; dollarUsd?: number; dollarChange?: number; out?: number; expected: number; declared: number | null }
  notaSummary?: Array<{ label: string; count: number; total: number }>
  supplierPayments?: Array<{ name: string; method: string; amount: number; concept?: string }>
}

const METHOD_LABELS: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  nota: 'Nota (comedor)',
  dollar: 'Dólares (MXN)'
}

const CP437: Record<string, string> = {
  á: '\xa0',
  é: '\x82',
  í: '\xa1',
  ó: '\xa2',
  ú: '\xa3',
  ñ: '\xa4',
  Á: '\xb5',
  É: '\x90',
  Í: '\xd6',
  Ó: '\xe0',
  Ú: '\xe9',
  Ñ: '\xa5',
  ü: '\x81',
  Ü: '\x9a',
  '¿': '\xa8',
  '¡': '\xad'
}

function money(n: number): string {
  const fixed = n.toFixed(2)
  const [int, dec] = fixed.split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `$${grouped}.${dec}`
}

function dollars(n: number): string {
  return `US${money(n)}`
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function stripAccents(s: string): string {
  return s
    .replace(/[áÁ]/g, 'a')
    .replace(/[éÉ]/g, 'e')
    .replace(/[íÍ]/g, 'i')
    .replace(/[óÓ]/g, 'o')
    .replace(/[úÚ]/g, 'u')
    .replace(/ñ/g, 'n')
    .replace(/Ñ/g, 'N')
}

function cp437(s: string): string {
  let out = ''
  for (const ch of s) out += CP437[ch] ?? ch
  return out
}

function maxChars(widthMM: number): number {
  return widthMM <= 58 ? 32 : 44
}

function wrap(text: string, cols: number): string[] {
  const words = text.split(/\s+/).filter((w) => w.length > 0)
  const out: string[] = []
  let line = ''
  for (const w of words) {
    if ((line + ' ' + w).trim().length <= cols) {
      line = (line + ' ' + w).trim()
    } else {
      if (line) out.push(line)
      const chunks = w.length > cols ? w.match(new RegExp(`.{1,${cols}}`, 'g')) ?? [] : []
      if (chunks.length > 0) {
        for (let i = 0; i < chunks.length - 1; i++) out.push(chunks[i])
        line = chunks[chunks.length - 1]
      } else {
        out.push(w)
        line = ''
      }
    }
  }
  if (line) out.push(line)
  return out.length > 0 ? out : ['']
}

function align(text: string, cols: number, center: boolean): string {
  if (center) return text
  return text.length >= cols ? text : text.padEnd(cols, ' ')
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function separator(cols: number): string {
  return '-'.repeat(cols)
}

export function buildTicket(data: ReceiptData, widthMM: number): TicketData {
  const cols = maxChars(widthMM)
  const lines: TicketLine[] = []
  const isCut = data.kind === 'corte'
  const moneyRow = (label: string, value: string): void => {
    if (label.length + 1 + value.length <= cols) {
      lines.push({ text: label.padEnd(cols - value.length) + value })
      return
    }
    for (const part of wrap(label, cols)) lines.push({ text: part })
    lines.push({ text: value.padStart(cols) })
  }

  if (data.legal_name) lines.push({ text: data.legal_name, center: true })
  if (data.rfc) lines.push({ text: `RFC: ${data.rfc}`, center: true })
  if (data.brand) lines.push({ text: data.brand.toUpperCase(), bold: true, center: true })
  if (data.slogan) lines.push({ text: data.slogan, center: true })
  lines.push({
    text: isCut ? `Corte de turno #${data.order_number}` : `Ticket #${data.order_number}`,
    bold: true,
    double: true,
    center: true
  })
  lines.push({ text: formatDate(data.created_at), center: true })
  if (data.register_name) lines.push({ text: `Caja: ${data.register_name}`, center: true })
  if (data.reprint) {
    lines.push({ text: '*** REIMPRESIÓN ***', center: true, bold: true, double: true })
    lines.push({ text: 'Esta copia no se entrega al cliente', center: true })
  }
  lines.push({ text: separator(cols) })

  if (data.nota) {
    if (data.nota_label) lines.push({ text: `Comedor: ${data.nota_label}`, center: true })
    lines.push({ text: data.footer ?? '¡Gracias por su consumo!', center: true, bold: true })
    lines.push({ text: '' })
    return {
      brand: data.brand,
      orderNumber: data.order_number,
      date: formatDate(data.created_at),
      lines,
      totals: { subtotal: 0, iva: 0, total: 0, received: 0, change: 0 },
      payments: [],
      notes: undefined,
      footer: data.footer
    }
  }

  for (const item of data.items) {
    lines.push({ text: `${item.qty} x ${item.product_name}`, bold: true })
    for (const o of item.options) {
      const suffix = o.price_delta > 0 ? `  ${money(o.price_delta)}` : ''
      lines.push({ text: `  · ${o.name}${suffix}` })
    }
    lines.push({ text: `  ${money(item.subtotal)}`.padStart(cols, ' ') })
  }
  if (data.items.length > 0) lines.push({ text: separator(cols) })
  if (isCut) {
    lines.push({ text: 'Ventas del turno', center: true })
    lines.push({ text: money(data.total), center: true, bold: true, double: true })
  } else {
    lines.push({ text: 'Subtotal', center: true })
    lines.push({ text: money(data.subtotal), center: true, bold: true })
    if (data.iva > 0) {
      lines.push({ text: 'IVA (16%)', center: true })
      lines.push({ text: money(data.iva), center: true, bold: true })
    }
    lines.push({ text: `TOTAL`, center: true, bold: true })
    lines.push({ text: money(data.total), center: true, bold: true, double: true })
  }

  if (data.payments.length > 0) {
    lines.push({ text: separator(cols) })
    for (const p of data.payments) {
      lines.push({ text: `${METHOD_LABELS[p.method] ?? p.method}:`.padEnd(cols, ' ') + money(p.amount) })
          if (p.usd_amount !== undefined && p.usd_amount !== null) {
            moneyRow('Recibido en USD:', dollars(p.usd_amount))
          }
    }
  }
  if (data.notaSummary && data.notaSummary.length > 0) {
    lines.push({ text: separator(cols) })
    lines.push({ text: 'Boletos por comedor', center: true, bold: true })
    for (const entry of data.notaSummary) {
      moneyRow(`${entry.label} (${entry.count} boletos):`, money(entry.total))
    }
  }
  if (data.supplierPayments && data.supplierPayments.length > 0) {
    lines.push({ text: separator(cols) })
    lines.push({ text: 'Pagos a proveedores', center: true, bold: true })
    for (const s of data.supplierPayments) {
      moneyRow(`${s.name}:`, `${METHOD_LABELS[s.method] ?? s.method} ${money(s.amount)}`)
      if (s.concept) lines.push({ text: `  ${s.concept}` })
    }
  }
  if (data.cash) {
    lines.push({ text: separator(cols) })
    moneyRow('Efectivo inicial:', money(data.cash.opening))
    moneyRow('Efectivo en ventas:', money(data.cash.sales))
    if (data.cash.dollarUsd) {
      moneyRow(`Dólares (${dollars(data.cash.dollarUsd)}):`, money(data.cash.dollarSales ?? 0))
    }
    if (data.cash.dollarChange) moneyRow('Cambio de dólar (MXN):', money(data.cash.dollarChange))
    if (data.cash.out) moneyRow('Pagos a proveedores:', `-${money(data.cash.out)}`)
    moneyRow('Efectivo esperado:', money(data.cash.expected))
    if (data.cash.declared !== null) {
      moneyRow('Efectivo declarado:', money(data.cash.declared))
      const diff = round2(data.cash.declared - data.cash.expected)
      moneyRow('Diferencia:', `${diff > 0 ? '+' : ''}${money(diff)}`)
    }
  } else if (data.received > 0 || (data.change ?? 0) > 0) {
    if (data.received > 0) moneyRow('Efectivo recibido:', money(data.received))
    const change = data.change ?? Math.max(data.received - data.total, 0)
    if (change > 0) moneyRow('Cambio en MXN:', money(change))
  }

  if (data.notes) {
    lines.push({ text: separator(cols) })
    lines.push({ text: `Nota: ${data.notes}` })
  }
  lines.push({ text: separator(cols) })
  lines.push({ text: data.footer ?? '¡Gracias por su compra!', center: true, bold: true })
  lines.push({ text: '' })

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
      change: data.change ?? (data.received > 0 ? Math.max(data.received - data.total, 0) : 0)
    },
    payments: data.payments,
    notes: data.notes,
    footer: data.footer
  }
}

export function renderESCPOS(ticket: TicketData, widthMM: number): Buffer {
  const cols = maxChars(widthMM)
  const out: Buffer[] = []
  const push = (b: Buffer): void => { out.push(b) }
  const cmd = (...bytes: number[]): void => { out.push(Buffer.from(bytes)) }
  const feed = (n: number): void => cmd(0x1b, 0x64, n)

  cmd(0x1b, 0x40)
  feed(1)
  for (const rawLine of ticket.lines) {
    const wrapped = wrap(stripAccents(rawLine.text).replace(/[\u0000-\u001F\u007F]/g, ' '), cols)
    for (const part of wrapped) {
      const line = align(part, cols, rawLine.center ?? false)
      const ready = cp437(line)
      cmd(0x1b, 0x61, 0x01)
      if (rawLine.double) cmd(0x1d, 0x21, 0x11)
      else cmd(0x1d, 0x21, 0x00)
      if (rawLine.bold) cmd(0x1b, 0x45, 0x01)
      else cmd(0x1b, 0x45, 0x00)
      push(Buffer.from(ready, 'latin1'))
      push(Buffer.from('\n'))
    }
  }
  cmd(0x1b, 0x45, 0x00)
  cmd(0x1d, 0x21, 0x00)
  feed(4)
  cmd(0x1d, 0x56, 0x42, 0x00)
  return Buffer.concat(out)
}

export function renderHTML(ticket: TicketData, widthMM: number): string {
  const mm = widthMM <= 58 ? '58mm' : '80mm'
  const escapeHTML = (text: string): string =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const row = (line: TicketLine): string => {
    const fontSize = line.double ? 1.6 : 1
    const fontWeight = line.bold ? 'bold' : 'normal'
    const textAlign = line.center ? 'center' : 'left'
    return `<div style="width:100%;white-space:pre;font-size:${fontSize}em;font-weight:${fontWeight};text-align:${textAlign}">${escapeHTML(line.text)}</div>`
  }
  return `<!doctype html><html><head><meta charset="utf-8">
<style>@page { size: ${mm} auto; margin: 0; } html, body { margin: 0; }</style>
</head><body style="margin:0;width:${mm};font-family:'Courier New',monospace;font-size:10px;color:#000">
${ticket.lines.map(row).join('')}
</body></html>`
}

export function demoTicket(): TicketData {
  return buildTicket(
    {
      brand: 'Fruty Lonch',
      legal_name: 'Francisco Morales Figueroa',
      rfc: 'MOFF630819L53',
      slogan: 'Comida fresca y rápida',
      order_number: 1,
      created_at: new Date().toISOString(),
      subtotal: 113,
      iva: 18.08,
      total: 131.08,
      received: 150,
      items: [
        {
          product_name: 'Guisado de res',
          unit_price: 113,
          qty: 1,
          subtotal: 113,
          options: [
            { name: 'Grande', price_delta: 30 },
            { name: 'Arroz, Ensalada', price_delta: 0 },
            { name: 'Queso', price_delta: 8 }
          ]
        }
      ],
      payments: [{ method: 'cash', amount: 131.08 }]
    },
    80
  )
}

function sendViaUsbRaw(data: Buffer): Promise<PrintResult> {
  return new Promise((resolve) => {
    const dev = '/dev/usb/lp0'
    fs.writeFile(dev, data, (err) => {
      if (err) resolve({ ok: false, message: `Fallo USB (3nStar): ${err.message}` })
      else resolve({ ok: true, message: 'Ticket impreso por USB' })
    })
  })
}

function sendViaTcp(buffer: Buffer, ip: string, port: number): Promise<PrintResult> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: ip, port }, () => {
      socket.write(buffer, () => {
        socket.destroy()
        resolve({ ok: true, message: 'Ticket enviado a la impresora por red' })
      })
    })
    const kill = (message: string): void => {
      socket.destroy()
      resolve({ ok: false, message })
    }
    socket.on('error', (err) => kill(`No se pudo conectar con la impresora (${err.message})`))
    socket.setTimeout(5000, () => kill('Tiempo de espera agotado al conectar con la impresora'))
  })
}

function sendViaWindowsRaw(data: Buffer, printerName: string): Promise<PrintResult> {
  const encodedName = Buffer.from(printerName, 'utf8').toString('base64')
  const script = `
$ErrorActionPreference = 'Stop'
$printerName = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedName}'))
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class FrutyRawPrinter {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public class DocInfo {
        [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
        [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
        [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
    }

    [DllImport("winspool.drv", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool OpenPrinter(string name, out IntPtr printer, IntPtr defaults);
    [DllImport("winspool.drv", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool GetDefaultPrinter(StringBuilder name, ref int size);
    [DllImport("winspool.drv", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern int StartDocPrinter(IntPtr printer, int level, DocInfo info);
    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool StartPagePrinter(IntPtr printer);
    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool WritePrinter(IntPtr printer, byte[] bytes, int count, out int written);
    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool EndPagePrinter(IntPtr printer);
    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool EndDocPrinter(IntPtr printer);
    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool ClosePrinter(IntPtr printer);

    private static string DefaultPrinterName() {
        int size = 0;
        GetDefaultPrinter(null, ref size);
        var name = new StringBuilder(size);
        if (!GetDefaultPrinter(name, ref size))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        return name.ToString();
    }

    public static void Print(string name, byte[] bytes) {
        if (String.IsNullOrWhiteSpace(name))
            name = DefaultPrinterName();
        IntPtr printer;
        if (!OpenPrinter(name, out printer, IntPtr.Zero))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        bool documentStarted = false;
        bool pageStarted = false;
        try {
            var info = new DocInfo { pDocName = "Fruty Lonch POS", pDataType = "RAW" };
            if (StartDocPrinter(printer, 1, info) == 0)
                throw new Win32Exception(Marshal.GetLastWin32Error());
            documentStarted = true;
            if (!StartPagePrinter(printer))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            pageStarted = true;
            int offset = 0;
            while (offset < bytes.Length) {
                int count = Math.Min(4096, bytes.Length - offset);
                var chunk = new byte[count];
                Array.Copy(bytes, offset, chunk, 0, count);
                int written;
                if (!WritePrinter(printer, chunk, count, out written) || written <= 0)
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                offset += written;
            }
            if (!EndPagePrinter(printer))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            pageStarted = false;
            if (!EndDocPrinter(printer))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            documentStarted = false;
        } finally {
            if (pageStarted) EndPagePrinter(printer);
            if (documentStarted) EndDocPrinter(printer);
            ClosePrinter(printer);
        }
    }
}
'@
try {
    $encodedData = [Console]::In.ReadToEnd()
    [FrutyRawPrinter]::Print($printerName, [Convert]::FromBase64String($encodedData))
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
`

  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'pipe']
    })
    let stderr = ''
    let settled = false
    const finish = (result: PrintResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      resolve(result)
    }
    const timeout = setTimeout(() => {
      child.kill()
      finish({ ok: false, message: 'Tiempo de espera agotado al enviar el ticket a Windows.' })
    }, 15000)

    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => { stderr += chunk })
    child.on('error', (err) => {
      finish({ ok: false, message: `No se pudo iniciar la impresión RAW de Windows: ${err.message}` })
    })
    child.on('close', (code) => {
      finish(code === 0
      ? { ok: true, message: printerName
        ? `Ticket y comando de corte enviados a "${printerName}"`
        : 'Ticket y comando de corte enviados a la impresora predeterminada de Windows' }
        : { ok: false, message: `Falló la impresión RAW de Windows: ${stderr.trim() || `PowerShell terminó con código ${code}`}` })
    })
    child.stdin.on('error', (err) => {
      child.kill()
      finish({ ok: false, message: `No se pudieron enviar los datos a Windows: ${err.message}` })
    })
    child.stdin.end(data.toString('base64'))
  })
}

async function sendViaDriver(ticket: TicketData, printerName: string, widthMM: number): Promise<PrintResult> {
  if (typeof process.versions.electron === 'undefined') {
    return { ok: false, message: 'La impresión por driver solo se puede probar dentro de la app (B8).' }
  }
  const electron = await import('electron')
  const win = new electron.BrowserWindow({
    show: false,
    x: -32000,
    y: -32000,
    frame: false,
    webPreferences: { backgroundThrottling: false }
  })
  try {
    const printers = await win.webContents.getPrintersAsync()
    if (printerName && !printers.some((p) => p.name === printerName)) {
      return {
        ok: false,
        message: `No se encontró la impresora "${printerName}". Nombres disponibles: ${printers.map((p) => p.name).slice(0, 10).join(', ')}`
      }
    }
    if (process.platform === 'win32') {
      return await sendViaWindowsRaw(renderESCPOS(ticket, widthMM), printerName)
    }
    const html = renderHTML(ticket, widthMM)
    await win.loadURL('data:text/html;base64,' + Buffer.from(html, 'utf8').toString('base64'))
    win.showInactive()
    await new Promise((resolve) => setTimeout(resolve, 600))
    const options: { silent: boolean; printBackground: boolean; deviceName?: string; margins: { marginType: 'none' } } = {
      silent: true,
      printBackground: true,
      margins: { marginType: 'none' }
    }
    if (printerName) options.deviceName = printerName
    await win.webContents.print(options)
    await new Promise((resolve) => setTimeout(resolve, 2000))
    return { ok: true, message: printerName ? `Ticket enviado a "${printerName}"` : 'Ticket enviado a la impresora predeterminada' }
  } catch (err) {
    return { ok: false, message: `No se pudo imprimir: ${err instanceof Error ? err.message : String(err)}` }
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
}

function normalize(input: Partial<PrinterConfig>): PrinterConfig {
  const base: PrinterConfig = {
    enabled: false,
    interface: '',
    vendor: '',
    widthMM: 80,
    printerName: '',
    ip: '',
    port: 9100
  }
  const config = { ...base, ...(input ?? {}) }
  config.widthMM = config.widthMM === 58 ? 58 : 80
  config.port = Number.isFinite(config.port) && config.port > 0 ? config.port : 9100
  return config
}

export class PrinterService {
  private config: PrinterConfig

  constructor(config: Partial<PrinterConfig> = {}) {
    this.config = normalize(config)
  }

  getConfig(): PrinterConfig {
    return { ...this.config }
  }

  updateConfig(config: Partial<PrinterConfig>): void {
    this.config = normalize({ ...this.config, ...config })
  }

  private send(ticket: TicketData): Promise<PrintResult> {
    if (!this.config.enabled) {
      return Promise.resolve({
        ok: false,
        message: 'Impresora no habilitada. Actívala en Ajustes.'
      })
    }
    if (this.config.interface === 'tcp') {
      if (!this.config.ip) {
        return Promise.resolve({ ok: false, message: 'Falta la IP de la impresora en Ajustes.' })
      }
      return sendViaTcp(renderESCPOS(ticket, this.config.widthMM), this.config.ip, this.config.port)
    }
    if (this.config.interface === 'usb') {
      return sendViaUsbRaw(renderESCPOS(ticket, this.config.widthMM))
    }
    if (this.config.interface === 'driver') {
      return sendViaDriver(ticket, this.config.printerName, this.config.widthMM)
    }
    return Promise.resolve({ ok: false, message: 'Elige el tipo de impresora (USB o por red) en Ajustes.' })
  }

  testPrint(): Promise<PrintResult> {
    return this.send(demoTicket())
  }

  printTicket(ticket: TicketData): Promise<PrintResult> {
    return this.send(ticket)
  }
}