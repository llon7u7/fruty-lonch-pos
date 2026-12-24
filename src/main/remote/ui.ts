/**
 * Página del panel remoto. Se sirve como tres recursos propios (HTML, CSS y JS) para que la política
 * de seguridad (CSP) pueda prohibir scripts y estilos en línea. Todo dato que viene de la base se
 * pinta con textContent: nunca con innerHTML.
 */
export const PAGE_HTML = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Fruty Lonch · Panel de oficina</title>
<link rel="stylesheet" href="/app.css">
</head>
<body>
<div id="app"></div>
<script src="/app.js"></script>
</body>
</html>
`

export const PAGE_CSS = String.raw`
:root{
  --bg:#f3f5f7; --surface:#fff; --ink:#1f2430; --muted:#5b6475; --line:#dde1e8;
  --accent:#7a2e62; --accent-ink:#fff; --accent-soft:#f3e8f0; --good:#2f7d4f; --bad:#b3261e;
  color-scheme: light;
}
@media (prefers-color-scheme: dark){
  :root{ --bg:#15171c; --surface:#1e2128; --ink:#e8eaf0; --muted:#9aa3b5; --line:#2e333d;
    --accent:#d58bbd; --accent-ink:#1b1220; --accent-soft:#2a1f27; --good:#6fcf97; --bad:#ff8a80; color-scheme: dark; }
}
*{box-sizing:border-box}
html{font-size:16px}
body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 "Segoe UI",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif;-webkit-text-size-adjust:100%}
h1,h2,h3{line-height:1.2;margin:0}
h1{font-size:1.25rem;font-weight:650}
h2{font-size:1.1rem;font-weight:650;margin-bottom:.75rem}
h3{font-size:.95rem;font-weight:650;margin:1.5rem 0 .5rem;color:var(--muted)}
button,input,select{font:inherit;color:inherit}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.num{font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.topbar{display:flex;align-items:center;gap:1rem;padding:.75rem 1rem;background:var(--surface);border-bottom:1px solid var(--line)}
.topbar .grow{flex:1}
.tabs{display:flex;gap:.25rem;padding:0 1rem;background:var(--surface);border-bottom:1px solid var(--line);overflow-x:auto}
.tab{appearance:none;background:none;border:0;border-bottom:3px solid transparent;padding:.75rem 1rem;cursor:pointer;color:var(--muted);font-weight:600;white-space:nowrap}
.tab[aria-selected=true]{color:var(--ink);border-bottom-color:var(--accent)}
main{max-width:1040px;margin:0 auto;padding:1.25rem 1rem 3rem}
.card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:1rem 1.1rem;margin-bottom:1rem}
.row{display:flex;flex-wrap:wrap;gap:.75rem;align-items:end}
.row label{display:flex;flex-direction:column;gap:.25rem;font-size:.85rem;color:var(--muted)}
input,select{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:.5rem .65rem;min-height:2.5rem}
.btn{appearance:none;border:1px solid var(--accent);background:var(--accent);color:var(--accent-ink);border-radius:8px;padding:.5rem 1rem;min-height:2.5rem;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}
.btn.ghost{background:transparent;color:var(--accent)}
.btn:disabled{opacity:.6;cursor:wait}
.tablewrap{overflow-x:auto;border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;font-size:.92rem}
th,td{padding:.55rem .75rem;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{font-weight:600;color:var(--muted);background:var(--bg);white-space:nowrap}
tr:last-child td{border-bottom:0}
th.num,td.num{text-align:right}
tr.pick td:first-child button{appearance:none;background:none;border:0;padding:0;color:var(--accent);font-weight:650;cursor:pointer;text-decoration:underline}
tr.on td{background:var(--accent-soft)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:.75rem;margin-bottom:.5rem}
.kpi{border:1px solid var(--line);border-radius:8px;padding:.6rem .8rem}
.kpi .v{font-size:1.35rem;font-weight:650;font-variant-numeric:tabular-nums}
.kpi .l{font-size:.82rem;color:var(--muted)}
.good{color:var(--good)} .bad{color:var(--bad)}
.muted{color:var(--muted)}
.note{font-size:.88rem;color:var(--muted);margin:.5rem 0 0}
.err{color:var(--bad);margin:.75rem 0 0;min-height:1.4rem}
.login{max-width:360px;margin:12vh auto;padding:0 1rem}
.login form{display:flex;flex-direction:column;gap:.9rem}
.login label{display:flex;flex-direction:column;gap:.25rem;font-size:.9rem;color:var(--muted)}
.empty{padding:1.25rem;color:var(--muted)}
@media (max-width:560px){ main{padding:1rem .75rem 2.5rem} .card{padding:.85rem} }
@media (prefers-reduced-motion: reduce){ *{scroll-behavior:auto!important;transition:none!important} }
`

export const PAGE_JS = String.raw`
(function () {
  'use strict';
  var app = document.getElementById('app');
  var money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
  var METHODS = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia', nota: 'Nota (comedor)', dollar: 'Dólares' };
  var STATUS = { open: 'Abierto', closed: 'Cerrado' };

  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === false || v === null || v === undefined) return;
      if (k === 'class') el.className = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(el, x); }); return; }
    el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fmtDT(s) { if (!s) return '—'; var d = new Date(s); return isNaN(d) ? s : d.toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }); }
  function fmtDay(s) {
    var p = String(s).split('-'); if (p.length !== 3) return s;
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }
  function method(m) { return METHODS[m] || m; }

  function api(path) {
    return fetch(path, { credentials: 'same-origin' }).then(function (r) {
      if (r.status === 401) { showLogin(); throw new Error('Sesión vencida'); }
      return r.json().then(function (j) { if (!j.ok) throw new Error(j.error || 'Error'); return j.data; });
    });
  }
  function post(path, body) {
    return fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); });
  }
  function del(path) {
    return fetch(path, { method: 'DELETE', credentials: 'same-origin' }).then(function (r) {
      if (r.status === 401) { showLogin(); throw new Error('Sesión vencida'); }
      return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || 'No se pudo eliminar'); return j.data; });
    });
  }

  function table(cols, rows, onPick, onDelete, canDelete) {
    if (!rows.length) return h('div', { class: 'tablewrap' }, h('div', { class: 'empty' }, 'Sin datos en este periodo.'));
    return h('div', { class: 'tablewrap' }, h('table', null,
      h('thead', null, h('tr', null, cols.map(function (c) { return h('th', { class: c.num ? 'num' : false }, c.t); }).concat(onDelete ? [h('th', null, 'Acciones')] : []))),
      h('tbody', null, rows.map(function (r, i) {
        var tr = h('tr', { class: onPick ? 'pick' : false, 'data-i': i }, r.map(function (v, j) {
          var td = h('td', { class: cols[j].num ? 'num' : false });
          if (onPick && j === 0) add(td, h('button', { type: 'button', onclick: function () { onPick(i); } }, v)); else add(td, v);
          return td;
        }));
        if (onDelete) {
          var action = h('td');
          if (!canDelete || canDelete(i)) add(action, h('button', { class: 'btn ghost', type: 'button', onclick: function () { onDelete(i); } }, 'Eliminar'));
          add(tr, action);
        }
        return tr;
      }))));
  }
  function kpi(label, value, cls) { return h('div', { class: 'kpi' }, h('div', { class: 'v ' + (cls || '') }, value), h('div', { class: 'l' }, label)); }
  function loading() { return h('p', { class: 'muted' }, 'Cargando…'); }
  function showErr(box, e) { clear(box); if (e.message !== 'Sesión vencida') add(box, h('p', { class: 'err', role: 'alert' }, e.message)); }

  /* ---------- Acceso ---------- */
  function showLogin() {
    clear(app);
    var err = h('p', { class: 'err', role: 'alert' });
    var user = h('input', { id: 'u', name: 'username', autocomplete: 'username', required: true, autofocus: true });
    var pass = h('input', { id: 'p', name: 'password', type: 'password', autocomplete: 'current-password', required: true });
    var btn = h('button', { class: 'btn', type: 'submit' }, 'Entrar');
    var form = h('form', { onsubmit: function (ev) {
      ev.preventDefault(); btn.disabled = true; clear(err);
      post('/api/login', { username: user.value, password: pass.value }).then(function (r) {
        btn.disabled = false;
        if (r.body.ok) { start(); } else { add(err, r.body.error || 'No se pudo entrar'); pass.value = ''; pass.focus(); }
      }).catch(function () { btn.disabled = false; add(err, 'No se pudo conectar con la caja. Revisa que Tailscale esté activo.'); });
    } },
      h('label', { for: 'u' }, 'Usuario', user), h('label', { for: 'p' }, 'Contraseña', pass), btn, err);
    app.appendChild(h('div', { class: 'login' }, h('h1', null, 'Fruty Lonch · Panel de oficina'), h('p', { class: 'note' }, 'Consulta de cortes, ventas e incidencias.'), form));
  }

  /* ---------- Estructura ---------- */
  var views = { cortes: viewCortes, ventas: viewVentas, incidencias: viewIncidencias };
  var labels = { cortes: 'Cortes de caja', ventas: 'Ventas', incidencias: 'Incidencias' };
  function start() {
    clear(app);
    var main = h('main', { id: 'main' });
    var tabs = h('div', { class: 'tabs', role: 'tablist' });
    function select(key) {
      Array.prototype.forEach.call(tabs.children, function (t) { t.setAttribute('aria-selected', String(t.getAttribute('data-k') === key)); });
      clear(main); views[key](main); history.replaceState(null, '', '#' + key);
    }
    Object.keys(views).forEach(function (k) {
      tabs.appendChild(h('button', { class: 'tab', role: 'tab', type: 'button', 'data-k': k, 'aria-selected': 'false', onclick: function () { select(k); } }, labels[k]));
    });
    app.appendChild(h('header', { class: 'topbar' }, h('h1', { class: 'grow' }, 'Fruty Lonch · Panel de oficina'),
      h('button', { class: 'btn ghost', type: 'button', onclick: function () { post('/api/logout').then(showLogin); } }, 'Salir')));
    app.appendChild(tabs); app.appendChild(main);
    var k = location.hash.slice(1); select(views[k] ? k : 'cortes');
  }

  /* ---------- Cortes ---------- */
  function viewCortes(main) {
    var list = h('div'), detail = h('div');
    var shifts = [];
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'Cortes y turnos recientes'), h('p', { class: 'note' }, 'Al cerrar un turno se conserva su corte. Eliminarlo solo lo quita de este panel; las ventas y pagos permanecen.'), list));
    main.appendChild(detail);
    function load() {
      clear(list); clear(detail); add(list, loading());
      api('/api/shifts').then(function (rows) {
        shifts = rows;
        clear(list);
        add(list, table(
          [{ t: 'Turno' }, { t: 'Cajero' }, { t: 'Abierto' }, { t: 'Cerrado' }, { t: 'Estado' }, { t: 'Pedidos', num: true }, { t: 'Ventas', num: true }],
          shifts.map(function (s) { return ['#' + s.id, s.cashier_name, fmtDT(s.opened_at), fmtDT(s.closed_at), STATUS[s.status] || s.status, String(s.orders), money.format(s.sales)]; }),
          function (i) {
            Array.prototype.forEach.call(list.querySelectorAll('tbody tr'), function (tr, n) { tr.className = n === i ? 'pick on' : 'pick'; });
            showCut(detail, shifts[i].id);
          },
          function (i) {
            var shift = shifts[i];
            if (!window.confirm('¿Ocultar el corte del turno #' + shift.id + ' de este panel? Se conservarán todas las ventas y pagos.')) return;
            del('/api/cuts/' + shift.id).then(load).catch(function (e) { showErr(list, e); });
          },
          function (i) { return shifts[i].status === 'closed'; }));
        add(list, h('p', { class: 'note' }, 'Elige un turno para ver su corte completo.'));
      }).catch(function (e) { showErr(list, e); });
    }
    load();
  }
  function showCut(box, id) {
    clear(box); add(box, loading());
    api('/api/cash-cut?shift_id=' + id).then(function (c) {
      clear(box);
      var v = c.variance;
      box.appendChild(h('div', { class: 'card' },
        h('h2', null, 'Corte del turno #' + c.shift.id + ' · ' + c.shift.cashier_name),
        h('div', { class: 'kpis' },
          kpi('Ventas del turno (' + c.sales.orders + ' pedidos)', money.format(c.sales.total)),
          kpi('Efectivo esperado en caja', money.format(c.expectedCash)),
          kpi('Efectivo declarado', c.declaredCash === null ? 'Turno abierto' : money.format(c.declaredCash)),
          kpi('Diferencia', v === null ? '—' : money.format(v), v === null ? '' : (Math.abs(v) < 0.005 ? 'good' : 'bad'))),
        h('p', { class: 'note' }, 'Esperado = fondo inicial (' + money.format(c.shift.opening_cash) + ') + efectivo y dólares − pagos a proveedores en efectivo (' + money.format(c.cashOut) + ').'),
        h('h3', null, 'Ventas por método de pago'),
        table([{ t: 'Método' }, { t: 'Total', num: true }], c.byMethod.map(function (m) { return [method(m.method), money.format(m.total)]; })),
        c.notaSummary.length ? [h('h3', null, 'Notas del comedor'), table([{ t: 'Referencia' }, { t: 'Pedidos', num: true }, { t: 'Total', num: true }], c.notaSummary.map(function (n) { return [n.label, String(n.count), money.format(n.total)]; }))] : null,
        h('h3', null, 'Pagos a proveedores'),
        table([{ t: 'Proveedor' }, { t: 'Método' }, { t: 'Concepto' }, { t: 'Monto', num: true }], c.supplierPayments.map(function (p) { return [p.supplier_name, method(p.method), p.concept || '—', money.format(p.amount)]; })),
        h('p', null, h('a', { class: 'btn ghost', href: '/api/cash-cut.csv?shift_id=' + id }, 'Descargar corte (CSV)'))));
    }).catch(function (e) { showErr(box, e); });
  }

  /* ---------- Ventas ---------- */
  function viewVentas(main) {
    var now = new Date(), past = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    var from = h('input', { id: 'f', type: 'date', value: iso(past) }), to = h('input', { id: 't', type: 'date', value: iso(now) });
    var out = h('div');
    function run() {
      clear(out); add(out, loading());
      api('/api/summary?from=' + from.value + '&to=' + to.value).then(function (s) {
        clear(out);
        out.appendChild(h('div', { class: 'card' },
          h('div', { class: 'kpis' }, kpi('Pedidos', String(s.totals.orders)), kpi('Subtotal', money.format(s.totals.subtotal)), kpi('IVA', money.format(s.totals.iva)), kpi('Total vendido', money.format(s.totals.total))),
          h('h3', null, 'Por día'), table([{ t: 'Día' }, { t: 'Pedidos', num: true }, { t: 'Total', num: true }], s.byDay.map(function (d) { return [fmtDay(d.day), String(d.orders), money.format(d.total)]; })),
          h('h3', null, 'Por método de pago'), table([{ t: 'Método' }, { t: 'Pedidos', num: true }, { t: 'Total', num: true }], s.byMethod.map(function (m) { return [method(m.method), String(m.orders), money.format(m.total)]; })),
          h('h3', null, 'Por turno / cajero'), table([{ t: 'Cajero' }, { t: 'Pedidos', num: true }, { t: 'Total', num: true }], s.byShift.map(function (m) { return [m.cashier_name, String(m.orders), money.format(m.total)]; })),
          h('h3', null, 'Por producto'), table([{ t: 'Producto' }, { t: 'Cantidad', num: true }, { t: 'Total', num: true }], s.byProduct.map(function (p) { return [p.product_name, String(p.qty), money.format(p.total)]; })),
          h('h3', null, 'Pagos a proveedores (' + money.format(s.suppliers.total) + ')'), table([{ t: 'Proveedor' }, { t: 'Pagos', num: true }, { t: 'Total', num: true }], s.suppliers.bySupplier.map(function (p) { return [p.name, String(p.payments), money.format(p.total)]; })),
          h('p', null, h('a', { class: 'btn ghost', href: '/api/summary.csv?from=' + from.value + '&to=' + to.value }, 'Descargar reporte (CSV)'))));
      }).catch(function (e) { showErr(out, e); });
    }
    main.appendChild(h('div', { class: 'card' }, h('div', { class: 'row' },
      h('label', { for: 'f' }, 'Desde', from), h('label', { for: 't' }, 'Hasta', to), h('button', { class: 'btn', type: 'button', onclick: run }, 'Consultar'))));
    main.appendChild(out); run();
  }

  /* ---------- Incidencias ---------- */
  function viewIncidencias(main) {
    var sel = h('select', { id: 'per' }), out = h('div');
    main.appendChild(h('div', { class: 'card' }, h('div', { class: 'row' }, h('label', { for: 'per' }, 'Periodo (martes a lunes)', sel)),
      h('p', { class: 'note' }, 'Puedes eliminar incidencias; archivar la semana se sigue haciendo desde la caja.')));
    main.appendChild(out);
    function load() {
      clear(out); add(out, loading());
      api('/api/incidents?period_id=' + sel.value).then(function (r) {
        clear(out);
        out.appendChild(h('div', { class: 'card' },
          h('div', { class: 'kpis' }, kpi('Incidencias', String(r.totals.count)), kpi('Gastos médicos', money.format(r.totals.medical_expenses)), kpi('Vacaciones', String(r.totals.vacation))),
          table([{ t: 'Fecha' }, { t: 'Empleado' }, { t: 'Turno' }, { t: 'Incidencia' }, { t: 'Gasto médico', num: true }, { t: 'Vacaciones' }, { t: 'Comentarios' }],
            r.incidents.map(function (i) { return [fmtDay(i.work_date), i.employee_name, i.work_shift, i.incident, i.medical_expenses ? money.format(i.medical_expenses) : '—', i.vacation ? 'Sí' : 'No', i.comments || '']; }),
            null,
            function (i) {
              var incident = r.incidents[i];
              if (!window.confirm('¿Eliminar permanentemente la incidencia de ' + incident.employee_name + ' del ' + fmtDay(incident.work_date) + '?')) return;
              del('/api/incidents/' + incident.id).then(load).catch(function (e) { showErr(out, e); });
            }),
          h('p', null, h('a', { class: 'btn ghost', href: '/api/incidents.csv?period_id=' + sel.value }, 'Descargar incidencias (CSV)'))));
      }).catch(function (e) { showErr(out, e); });
    }
    sel.addEventListener('change', load);
    api('/api/incident-periods').then(function (ps) {
      if (!ps.length) { add(out, h('div', { class: 'card empty' }, 'Todavía no hay periodos de incidencias.')); return; }
      ps.forEach(function (p) {
        sel.appendChild(h('option', { value: p.id }, fmtDay(p.start_date) + ' al ' + fmtDay(p.end_date) + (p.is_current ? ' (semana actual)' : p.archived_at ? ' (archivada)' : '') + ' · ' + p.count));
      });
      load();
    }).catch(function (e) { showErr(out, e); });
  }

  api('/api/me').then(start).catch(function () { /* showLogin ya se mostró si fue 401 */ });
})();
`
