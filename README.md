# Lista de la compra · Los Descalzos

Lista de la compra compartida, inventario y menús de campamento en calendario. Los cambios se ven al momento en todos los dispositivos.

- `web/`: React + Vite. Se publica en GitHub Pages: https://listacompra.gslosdescalzos.com
- `api/`: Node 24, Fastify y SQLite, en Docker. Pública en `https://api.mscjerez.es/v1/descalzos/listacompra`

## Qué hace

- **Lista**: añadir, editar, borrar (con deshacer) y marcar como comprado. Amarillo es intolerancia y rojo, alergia.
- **Inventario**: lo que ya hay. Se une a la lista por el nombre y se descuenta: hacen falta 33 L, hay 5 L, comprar 28 L. Entiende L/ml, kg/g, unidades, palabras («botes») y rangos («2L - 4L»). Si las unidades no cuadran, avisa para restar a mano.
- **Menú**: días en columnas y desayuno, almuerzo, merienda y cena en filas, con color por comida, personas y alergias.
- **Excel**: importa la pestaña «Lista de la compra» (Item, Cantidad, Descripción y, si están, Ya tengo, Aviso y Comprado). Exporta la lista y una pestaña por menú. Se lee y se crea en el navegador.
- **Cuenta**: cambiar la contraseña y, si eres administrador, crear, desactivar y cambiar la contraseña de otros usuarios.

## Cambios en directo

La web pide los datos una vez (`GET /state`) y deja abierta una conexión SSE (`GET /events`). Cada cambio sube una revisión y el servidor manda **solo lo que ha cambiado**; no hay consultas periódicas. Al reconectar se compara la revisión y solo se piden los datos si han cambiado. Con la pestaña en segundo plano se corta la conexión. El código está en `api/src/live.ts` y `web/src/store.ts`.

## En el móvil

- Pensada primero para el iPhone 16 (393 × 852). En pantallas estrechas las pestañas van abajo, las ventanas son hojas que se apartan del teclado y el menú enseña un día por pantalla; desde 700 px, cuadrícula completa.
- Tocar una fila marca el producto; el lápiz lo edita. Lo comprado baja a su grupo tras una pausa corta.
- **Sin cobertura**: `web/public/sw.js` guarda la web y `web/src/store.ts` la última copia de los datos. Marcar como comprado funciona sin conexión y se envía al volver; el resto de cambios necesita conexión.
- Al volver de segundo plano se abre otra conexión si la anterior lleva más de 26 s callada, porque iOS la corta sin avisar.

## En local

```bash
cd api && npm install && cp .env.example .env   # pon INITIAL_USERS=usuario:contraseña y ALLOWED_ORIGINS=http://localhost:5173
npm run dev
```

```bash
cd web && npm install && cp .env.example .env.local && npm run dev
```

`npm test` en cada carpeta. Para probar la importación con un Excel real: `EXCEL=/ruta/al/fichero.xlsx npm test` en `web/`.

## Desplegar la API

Copia `api/` a la Raspberry Pi (sin `node_modules`, `data` ni `.env`), rellena el `.env` con `COMPOSE_FILE=compose.yaml:compose.pi.yaml` y `CLIENT_IP_HEADER=x-real-ip`, y:

```bash
docker compose up -d --build
```

La ruta del gateway está en `traefik/dynamic/listacompra.yml` del repositorio del gateway. La de `/events` no puede llevar el middleware de buffering ni el límite de conexiones simultáneas.

Copia de seguridad (con la API en marcha):

```bash
docker compose exec api node -e "new (require('node:sqlite').DatabaseSync)('/data/lista.db').exec(\"VACUUM INTO '/tmp/copia.db'\")" && docker compose exec -T api cat /tmp/copia.db > lista-$(date +%F).db
```

Usuarios desde la terminal: `docker compose exec api node src/cli.ts user:list`, `user:add <usuario>`, `user:password <usuario>`, `user:rename <usuario> <nuevo>`.
