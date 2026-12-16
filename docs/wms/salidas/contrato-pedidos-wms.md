# Contrato Pedidos → WMS: pedidos listos para operaciones (S3)

Estado: **diseño aprobado por Sebas (D-80, 2026-10-14); la ejecución queda diferida hasta la salida a producción del WMS** — no se crea la ruta en Pedidos ni las variables en producción antes. Contrato del lado del WMS, probado contra un doble (`apps/wms/tests/services/fuente-pedidos.test.ts`). **No se tocó Pedidos.** Para que el
WMS traiga pedidos reales, Pedidos tiene que exponer la ruta de abajo (cambio **aditivo**, necesita la aprobación de Sebas) y las dos variables del WMS
tienen que configurarse (en producción, también con su aprobación). Mientras tanto, la bandeja funciona con la fuente de demostración y, sin
configurar, dice «La conexión con Pedidos todavía no está configurada» y sigue con lo ya importado.

## Ruta que expone Pedidos

`GET {WMS_PEDIDOS_URL}/integracion/wms/pedidos-listos`

Devuelve los pedidos en `READY_FOR_OPERATIONS` (los que Operaciones ya puede tomar), cada uno con su **versión**: un número entero desde 1 que sube cada
vez que el pedido se modifica después de quedar listo. Sin service role del otro proyecto y sin exponer tablas.

```json
{
  "generado_en": "2026-10-14T15:00:00Z",
  "pedidos": [
    {
      "pedidoId": "uuid-o-id-estable-del-pedido",
      "numero": "123",
      "version": 2,
      "estado": "READY_FOR_OPERATIONS",
      "fecha": "2026-10-13",
      "modificadoEn": "2026-10-14T09:12:00Z",
      "cliente": {
        "id": "uuid-del-cliente", "nombre": "Botica Salud Total SAC", "ruc": "20512345671",
        "direccion": "Av. Arequipa 1450, Lince", "distrito": "Lince",
        "coordenadas": { "lat": -12.0867, "lng": -77.0336 },
        "ventanaCita": "L-V 8:00-12:00"
      },
      "zona_reparto": { "codigo": "CENTRO", "nombre": "Centro", "orden_ruta": 3 },
      "orden_distrito": 6, "dia_planificado": 1, "fecha_planificada": "2026-10-19",
      "vendedor": "Nombre del vendedor", "condicionPago": "Contado", "factura": "F001-00045", "observaciones": "Entrega con cadena de frío.",
      "lineas": [
        { "lineaId": "id-estable-de-la-línea", "productoCodigo": "LIZI-10", "descripcion": "Lizinopril 10 mg", "cantidad": 20 }
      ]
    }
  ]
}
```

Reglas del contrato (las valida el dominio del WMS y otra vez la base de datos, `wms.registrar_importacion_pedidos`):

- `pedidoId` y `lineaId` son **estables** entre versiones (así el WMS sabe qué línea cambió de cantidad, cuál se agregó y cuál se quitó).
- `productoCodigo` es el **código de producto que ya comparten Compras y el WMS**. Un código que el WMS no tiene se importa igual y se marca «No está en el catálogo del WMS».
- `cantidad` entera mayor que cero; `version` entera desde 1; `estado` es `READY_FOR_OPERATIONS` o `CANCELLED` (ver abajo).
- Un pedido mal formado se **descarta con su motivo** y no tumba a los demás.
- `numero` es el **correlativo de Pedidos** (p. ej. `"123"`), como texto; no lleva prefijo `PED-AAAA-`.
- **Ruteo (campos opcionales, solo lectura):** Pedidos ya definió las zonas de reparto, el orden de visita y el plan semanal; el WMS no lo rehace, lo recibe por pedido para filtrar su bandeja y precargar el orden de las paradas:
  - `zona_reparto`: `{ codigo, nombre, orden_ruta }` o `null`. `orden_ruta` es el orden en que se recorren las zonas saliendo del almacén.
  - `orden_distrito`: número (orden del distrito dentro de la zona) o `null`.
  - `dia_planificado`: día ISO `1..7` (1 = lunes) en que toca esa zona según el plan semanal, o `null`. Si la zona toca más de un día, es el **próximo** a partir de hoy en hora de Lima (si hoy toca, es hoy; sábado y domingo pasan al lunes).
  - `fecha_planificada`: `AAAA-MM-DD` de ese día, o `null`.
  - Pedido sin ubigeo, o con un destino que no está en ninguna zona (provincia): los cuatro van en `null`; nunca se inventa un valor. Una zona que no figura en el plan lleva `zona_reparto` y `orden_distrito`, pero `dia_planificado` y `fecha_planificada` en `null`.
  - Son valores del momento de la consulta: el día planificado se recalcula cada vez que se pide la lista.
- No hay precios ni importes: el WMS no calcula ni valida lo tributario.

## Firma HMAC

Cada solicitud lleva dos encabezados:

| Encabezado | Valor |
|---|---|
| `x-wms-timestamp` | Segundos Unix (UTC) del momento de la solicitud |
| `x-wms-firma` | `sha256=` + HMAC-SHA256 en hexadecimal con el secreto compartido |

Texto que se firma (cuatro líneas separadas por `\n`): `timestamp`, método en mayúsculas, ruta **completa con su `/api` y su query** (`/api/integracion/wms/pedidos-listos`: el WMS firma la ruta tal como la pide, porque su `WMS_PEDIDOS_URL` termina en `/api`) y el SHA-256
hexadecimal del cuerpo (vacío en un `GET`). Pedidos **rechaza con 401/403** si falta algún encabezado, si la firma no coincide (comparación en tiempo
constante) o si el `timestamp` se aparta más de **300 segundos** de su reloj: una captura no se puede repetir. El secreto se rota cambiando la variable
en ambos lados. La implementación de referencia (y su verificador, que Pedidos puede copiar) está en `apps/wms/services/pedidos/firma.ts`.

## Variables del WMS (solo en el entorno; producción únicamente con aprobación de Sebas)

| Variable | Qué es |
|---|---|
| `WMS_PEDIDOS_URL` | Base de la API de Pedidos, sin la ruta (p. ej. `https://pedidos.logisalud.pe/api`) |
| `WMS_PEDIDOS_SECRETO` | El secreto compartido de la firma |

## Pedido cancelado (SA-3, D-128 y D-129)

Cuando el vendedor cancela un pedido en Pedidos (por ejemplo, porque no hay stock y el cliente no quiere esperar), Pedidos lo entrega como **una versión nueva** con `estado: "CANCELLED"`:

```json
{ "pedidoId": "uuid", "numero": "123", "version": 3, "estado": "CANCELLED", "fecha": "2026-10-13", "modificadoEn": "2026-10-15T09:00:00Z",
  "motivoCancelacion": "El cliente prefiere esperar al próximo mes", "canceladoPor": "Rosa Paredes",
  "cliente": { "id": "…", "nombre": "…" }, "lineas": [ { "lineaId": "…", "productoCodigo": "…", "descripcion": "…", "cantidad": 20 } ] }
```

- `motivoCancelacion` es **obligatorio** (sin él el pedido se descarta con su motivo); `canceladoPor` es opcional. El pedido trae sus líneas como estaban.
- La misma regla de versión: tiene que ser mayor que la vigente (o el pedido llega cancelado por primera vez).
- Efecto en el WMS: si el pedido tenía una Orden de Salida, **se cancela y libera todo** (reservas y asignaciones). Si el picking ya había empezado, primero se devuelve lo picado a su ubicación con un movimiento verificado por otra persona y recién entonces se cierra. El pedido queda en la bandeja como «Cancelado en Pedidos» con su motivo, no se puede planificar y los datos del quiebre de stock quedan para el reporte futuro. Una orden que ya salió no se toca: se avisa al Jefe de Transporte.
- **Versión nueva sin cancelar:** el WMS ya no solo avisa: actualiza solo la Orden de Salida (línea quitada → se cancela y libera; cantidad reducida → libera lo sobrante; línea agregada o aumentada → se asigna por FEFO) y no deja pendientes: **lo que Pedidos quita o reduce se cancela**. Por eso `lineaId` debe ser estable.
- **Factura (solo lectura):** el campo `factura` del pedido (p. ej. `F001-00045`) lo muestra la Orden de Salida como «facturada F001-00045»; mientras falte, «pendiente». Nadie la digita en el WMS. Ver `../contrato-pedidos-guia.md`.

## Cómo se comporta el WMS

- **Idempotente:** importar dos veces lo mismo no duplica; una versión más vieja que la vigente no pisa nada.
- **Versión nueva:** la anterior queda como historia, el pedido pasa a «Cambió: revisar» con lo que cambió en palabras y se crea la alerta
  `PEDIDO_CAMBIADO` para el Jefe de Transporte (si el pedido ya tenía una salida, la alerta cuenta qué se hizo con ella, SA-3). Nadie pisa nada en silencio.
- **Si Pedidos no responde** (o rechaza la firma, o contesta algo inválido): queda el intento fallido, la bandeja sigue con lo ya importado y muestra
  «Última actualización hace X».
- **Cuándo se importa:** hoy, al pulsar «Actualizar desde Pedidos» (Jefe de Transporte o Jefe de Almacén). La importación programada (Vercel Cron) llega con la
  planificación de rutas (S4); no necesita nada nuevo del contrato.
- **Para consolidar Pedidos con este proyecto:** se cambia el adaptador (`services/pedidos/fuente-pedidos.ts`) por uno SQL; el dominio y la base de datos no cambian.

## Ventas manuales «por conciliar» (SA-2, tipo A)
Una venta que no llegó por la bandeja se crea en el WMS con el **número de pedido** y los datos del cliente escritos a mano (RUC, razón social, dirección, ubigeo); queda `por_conciliar`. Cuando exista la conexión real (D-80), el WMS hará esto al importar o al consultar ese número en Pedidos (punto de enganche: el puerto `FuentePedidos`, `services/pedidos/fuente-pedidos.ts`; hoy lo reemplaza la unión por número de pedido en `wms.trg_unir_pedido_a_orden_manual`):
1. **El pedido existe** y está `READY_FOR_OPERATIONS`; si no, la orden sigue «por conciliar» con el aviso.
2. **El cliente coincide** (RUC); si no, aviso al Jefe de Transporte (hoy ya lo avisa la unión). Los datos del cliente se toman del pedido y reemplazan lo escrito a mano.
3. **Las líneas** de la orden se comparan con las del pedido; las diferencias las decide el vendedor del pedido (SA-3).
4. Al conciliar: `por_conciliar = false`, la referencia pasa a `pedido_id` y se vincula `pedidos_despacho.salida_id`.
El aviso de guía emitida a Pedidos lleva `pedido_numero` aunque la orden siga por conciliar (campo `por_conciliar`): con él Pedidos encuentra su pedido y factura. A Pedidos solo se le avisa de ventas.

## Búsqueda de pedidos para la orden tipo A (14-dic-2026)

`GET /api/integracion/wms/buscar-pedidos?q=<texto>`: misma firma HMAC y mismo secreto que `pedidos-listos`; **solo lectura**.
- `q` de 3 a 80 caracteres: «3611» o «PED-3611» busca por número; 8 a 11 dígitos, por RUC o DNI del cliente; lo demás, por razón social (`ilike`, sin comodines).
- Devuelve `{ pedidos: [...] }`, hasta 8, los más recientes primero, **sin borradores** (`DRAFT`): `pedidoId`, `numero`, `estado`, `fecha`, `cliente { ruc, razonSocial, direccion, ubigeo }`, `vendedor`.
- En el WMS, el campo «N.° de pedido» de la orden tipo A busca desde 3 letras y, al elegir, llena el cliente, la dirección, el ubigeo y el vendedor. Se puede seguir escribiendo el número a mano. Un pedido que ya llegó por la bandeja o que ya tiene orden sigue mostrando su aviso.

## Clientes y precios para facturar sin pedido (0090, 15-dic-2026)

Para «Nueva factura» y «Nueva nota de crédito» del WMS. Misma firma HMAC y mismo secreto que `pedidos-listos`; **solo lectura** (no crea pedidos ni toca stock).
- `GET /api/integracion/wms/buscar-clientes?q=<texto>`: `q` de 2 a 80 caracteres; 8 a 11 dígitos busca el RUC o DNI exacto, lo demás por razón social o nombre comercial. Solo clientes `ACTIVO` o `PENDIENTE_DE_VALIDACION`. Devuelve `{ clientes: [...] }`, hasta 8: `clienteId`, `nombre`, `documento`, `direccion`, `tipoComprobante`, `vendedor { nombre, codigo }`, `condicionPago { nombre, dias }`.
- `GET /api/integracion/wms/precios-cliente?cliente=<uuid>&q=<texto>`: productos activos por código o descripción (hasta 15) con el precio vigente de la lista del canal del cliente (`precioUnitario`, con IGV; `null` si no está en su lista) y su afectación (`afectacion`, `tasaIgv`). 404 si el cliente no existe.
- En el WMS el precio se puede cambiar; la pantalla avisa «Precio cambiado» frente al de la lista.

## Stock del almacén hacia Pedidos (0087, 14-dic-2026) — APAGADO hasta el go-live

Pedidos pregunta y el WMS responde (GET firmado; nada escribe en el otro lado).

- **Ruta del WMS:** `GET /wms/api/integracion/stock-pedidos`. Se firma con el mismo `WMS_PEDIDOS_SECRETO` y los encabezados `x-wms-timestamp` / `x-wms-firma`; la cadena firmada lleva la ruta **sin** el basePath: `/api/integracion/stock-pedidos`.
- **Doble llave:** además de la firma, la ruta usa un token (`WMS_STOCK_PEDIDOS_TOKEN` en el WMS) cuyo SHA-256 vive en `wms.parametros.stock_pedidos_token_hash`. La función `wms.stock_para_pedidos` la llama el rol `anon` y sin ese token no devuelve nada.
- **Interruptor:** `stock_pedidos_habilitado` (de fábrica `false`; la aplicación no lo puede cambiar). Apagado responde 503 `APAGADO`.
- **Qué responde:** por producto (código) y lote, la cantidad exacta: solo APROBADO en áreas de Aprobados, de Logisalud, menos lo comprometido; sin vencidos; `vence_pronto` si vence en menos de 90 días (`stock_pedidos_dias_vence_pronto`). Además `sin_reservar` (órdenes abiertas sin stock asignado) y `pedidos_considerados` (pedidos que el WMS ya tomó como orden).
- **En Pedidos:** `STOCK_DESDE_WMS=1` lo enciende (apagado, sigue el archivo del almacén). El disponible = lotes − `sin_reservar` − líneas de los pedidos enviados y no despachados que NO están en `pedidos_considerados`. Los que vencen pronto se cuentan y el buscador lo dice («Stock: 102 (20 vencen en menos de 90 días)»). Si el WMS no responde, vuelve al archivo y lo registra.

**Para encenderlo (el 1-ene-2027, con el stock inicial cargado y con OK de Sebas):** aplicar la 0087 en el WMS; generar un token, guardar su SHA-256 en `stock_pedidos_token_hash` y el token en `WMS_STOCK_PEDIDOS_TOKEN` (WMS, producción); `WMS_URL` en Pedidos (la URL pública del WMS con `/wms`); poner `stock_pedidos_habilitado = 'true'` (administrador de la base) y `STOCK_DESDE_WMS=1` en Pedidos.

