#!/bin/bash
# Prueba de la suscripción de punta a punta, en una base aparte.
cd /home/cris/Downloads/fruty-lonch-pos || exit 1
API=http://127.0.0.1:4981/api
DB=/tmp/lic/fruty-pos.db

pkill -f "main/server\.js$" 2>/dev/null
sleep 1
rm -rf /tmp/lic
(FRUTY_STANDALONE=1 FRUTY_DATA_DIR=/tmp/lic FRUTY_PORT=4981 FRUTY_CAJA="Caja 1" \
  FRUTY_STATIC_DIR="$PWD/out/renderer" nohup node out/main/server.js > /tmp/lic.log 2>&1 &)
sleep 5

SALIDA=$(node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --meses 1 --llave-admin --guardar /tmp/code.txt)
LLAVE=$(echo "$SALIDA" | grep -A1 'Llave de admin' | tail -1 | tr -d ' ')
CODE=$(cat /tmp/code.txt)
CODE=$(cat /tmp/code.txt)
echo "llave de administracion: $CODE" >/dev/null

ver() {
  curl -s -H "x-fruty-terminal: $1" $API/license | python3 -c "
import json,sys
d=json.load(sys.stdin)['data']
txt = d['mensajeCajaSecundaria'] or d['mensaje'] or '(sin aviso)'
print(f\"  $2 -> {d['stage']:<10} vende={str(d['estaCajaVende']):<5} | {txt}\")"
}
vence() { node -e "const {DatabaseSync}=require('node:sqlite'); new DatabaseSync('$DB').prepare('UPDATE license SET expira=? WHERE id=1').run(process.argv[1])" "$1"; }
cobrar() {
  curl -s -o /dev/null -w "%{http_code}" -X POST -H "x-fruty-terminal: $1" -H 'content-type: application/json' \
    -d '{"items":[],"payments":[]}' $API/orders
}

echo "== sin licencia, recien instalada =="
ver "Caja 1" "caja 1"

echo
echo "== 1. activa (pago al dia) =="
curl -s -o /dev/null -X POST -H 'content-type: application/json' -d "{\"codigo\":\"$CODE\"}" $API/license/activate
ver "Caja 1" "caja 1"
ver "Caja 2" "caja 2"
echo "  POST /orders caja 1 -> $(cobrar "Caja 1") (409 = llego al codigo normal, no a la licencia)"

echo
echo "== 2. cortesia (vencio hace 2 dias, sobran 5 de los 7) =="
vence 2026-09-26
ver "Caja 1" "caja 1"
echo "  POST /orders caja 1 -> $(cobrar "Caja 1") (409 = todavia vende)"
echo "  POST /orders caja 2 -> $(cobrar "Caja 2") (409 = todavia vende)"

echo
echo "== 3. una sola caja (vencio hace 13 dias) =="
vence 2026-09-15
ver "Caja 1" "caja 1"
ver "Caja 2" "caja 2"
echo "  POST /orders caja 1 -> $(cobrar "Caja 1") (409 = sigue vendiendo)"
echo "  POST /orders caja 2 -> $(cobrar "Caja 2") (402 = ya no puede cobrar)"

echo
echo "== 4. bloqueada desde la laptop del dueno =="
echo "  (llave que voy a mandar: [$LLAVE], $(echo -n "$LLAVE" | wc -c) caracteres)"
curl -s -o /dev/null -X PUT -H "x-fruty-admin: $LLAVE" -H 'content-type: application/json' -d '{"bloqueada":true}' $API/license/lock
ver "Caja 1" "caja 1"
echo "  POST /orders caja 1 -> $(cobrar "Caja 1") (402 = ninguna caja cobra)"
echo "  sin llave:            $(curl -s -o /dev/null -w '%{http_code}' -X PUT -H 'x-fruty-admin: inventada' -H 'content-type: application/json' -d '{"bloqueada":true}' $API/license/lock) (403)"

echo
echo "== 5. le pego un codigo nuevo y queda todo desbloqueado =="
NUEVO=$(node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --meses 2 | grep -o 'FRUTY-[A-Za-z0-9._-]*' | head -1)
curl -s -o /dev/null -X POST -H 'content-type: application/json' -d "{\"codigo\":\"$NUEVO\"}" $API/license/activate
ver "Caja 1" "caja 1"
echo "  POST /orders caja 1 -> $(cobrar "Caja 1") (409 = vuelve a vender)"
echo "  POST /orders caja 2 -> $(cobrar "Caja 2") (409 = vuelven las dos cajas)"

echo
echo "== 6. el corte y los pedidos siguen funcionando con todo bloqueado =="
curl -s -o /dev/null -X PUT -H "x-fruty-admin: $LLAVE" -H 'content-type: application/json' -d '{"bloqueada":true}' $API/license/lock
echo "  GET /orders   -> $(curl -s -o /dev/null -w '%{http_code}' -H 'x-fruty-terminal: Caja 1' "$API/orders")"
# abrir un turno tiene que podererse aunque este todo bloqueado: sin turno no hay corte
echo "  POST /shifts (abrir turno) -> $(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'x-fruty-terminal: Caja 1' -H 'content-type: application/json' -d '{"cashier_name":"Prueba","opening_cash":0}' $API/shifts/open) (200 = se pudo abrir)"
TURNO=$(curl -s -H 'x-fruty-terminal: Caja 1' "$API/shifts" | python3 -c "import json,sys; d=json.load(sys.stdin)['data']; print(d[0]['id'] if isinstance(d,list) and d else '')")
echo "  GET /reports/cash-cut -> $(curl -s -o /dev/null -w '%{http_code}' -H 'x-fruty-terminal: Caja 1' "$API/reports/cash-cut?shift_id=$TURNO")"
echo "  GET /shifts   -> $(curl -s -o /dev/null -w '%{http_code}' -H 'x-fruty-terminal: Caja 1' "$API/shifts")"
pkill -f "main/server\.js$" 2>/dev/null
