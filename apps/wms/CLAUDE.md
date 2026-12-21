# apps/wms

WMS de Logisalud. Documentos de negocio en `docs/wms/` (raíz del monorepo).
Alcance actual: entradas y movimientos internos (las salidas están en diagnóstico: `docs/wms/salidas/diagnostico-y-plan.md`). **Antes de tocar nada lee
`docs/wms/gate-0.md`, `docs/wms/progreso.md` y `docs/wms/decisiones-pendientes.md`.**

## Obligaciones para todas las sesiones

**Documentos (si se contradicen, gana el de arriba y se reporta):**
1. `docs/wms/reglas-negocio.md` · 2. `topologia.md` · 3. `procesos/*.xlsx` (hoja 03_TO-BE) ·
4. `formatos/` (los PDF generados respetan sus campos y códigos) · 5. `experiencia.md` ·
6. `vision.md` (norte, NO instrucciones) · 7. `layouts/` y `CONTEXTO.md`.
Los documentos viven en `main`; el código, en `feat/wms-batch-1`. Se traen con `git merge origin/main`.

**Prohibido sin aprobación expresa del usuario:** PR o merge a main; migraciones, deploy o
variables en producción; crear el proyecto Vercel (solo Preview, y solo si lo aprueba);
cualquier cambio en compras, pedidos o cobranzas que no sea aditivo (vistas, grants);
usar la base de producción para pruebas (Supabase MCP: solo lectura de esquemas).

**CI en verde antes de cualquier merge:** nunca se hace (ni se propone) un merge con la CI de GitHub
Actions en rojo, aunque Vercel esté en verde. Vercel solo prueba que compila; la CI corre dominio, base de
datos, build y E2E en los 4 viewports. Si la CI está roja, primero se arregla (o se reporta y se espera la
decisión del usuario). Antes de pedir la aprobación de un PR se revisa el resultado del job
«apps/wms — dominio, base de datos, build y E2E» y se informa su estado. (Origen: 2026-10-10, la CI del WMS
estuvo roja desde el 8-oct en el paso `test:e2e` y se mergearon #169 y #170 mirando solo Vercel.)

**Avisos al usuario:** no informes las actualizaciones automáticas de los comentarios de Vercel ni de Supabase en los PR (despliegues, vistas previas, «ignorado», etc.). Informa solo cuando **una CI termine**, cuando **algo falle** o cuando **necesites una decisión** del usuario. (Origen: 2026-10-14, instrucción de Sebas.)

**Funciones (default-deny):** en Postgres toda función nace con EXECUTE para PUBLIC. Toda migración del WMS termina con
`revoke execute on all functions in schema wms from public;` y concede a `authenticated` solo lo que la aplicación llama (o
usan las políticas y los triggers que corren con el rol de quien escribe). `tests/db/aislamiento.test.ts` lleva la lista
cerrada: una función nueva obliga a decidirla ahí. (Origen: 2026-10-14, S1: cualquier persona autenticada podía llamar
`registrar_audit` o los ayudantes `_…`.)

**Usuarios de cliente (D-68):** el interruptor `acceso_clientes_habilitado` sigue **apagado** hasta que SEC1 esté en
producción; no se crea ningún usuario de cliente ni se enciende desde la aplicación.

**Fechas de vencimiento y vigencia:** todo campo de vencimiento o vigencia usa `components/campo-vencimiento.tsx` (botón de calendario y se puede seguir escribiendo `30/06/2028`, `2028-06-30` o `06/2028`), tanto controlado (`value`/`onChange`) como en formularios nativos (`name`/`defaultValue`). Un formulario nuevo con fecha se suma a `e2e/fecha-vencimiento.spec.ts` (verifica el selector) y `tests/components/campos-de-fecha.test.ts` falla si se escribe un campo a mano. (Origen: 2026-10-14, Sebas: el vencimiento del paso 3 de la solicitud de ingreso seguía en texto.)

**Paginación:** toda lectura de más de 1.000 filas usa `traerTodo`, que ordena siempre por la clave única de
la tabla (`services/supabase/claves.ts`). Una tabla nueva se registra ahí antes de leerla. Paginar con
`.range()` sin orden determinista repite y pierde filas.

**Datos y reglas:** schema `wms` en el Supabase consolidado; RLS desde la primera migración;
ninguna API route salta RLS con service role; reglas sanitarias, de zona y de propietario en
dominio **y** en base de datos; saldos derivados de un ledger append-only; nada se borra ni se
oculta (correcciones = reversas vinculadas); actas firmadas inmutables (solo anulación con
motivo y reemisión vinculada); concurrencia con locks en funciones SQL; topología, propietarios y
asignaciones (con vigencia y documento) son configuración, no código. Las migraciones se
escriben re-ejecutables y **se aplican a mano** (nunca al mergear).

**Operaciones sobre una base real:** si una herramienta falla o se cuelga durante una operación sobre una base real
(Supabase MCP u otra), **detente y avisa al usuario**. No cambies de método, no reintentes con otra herramienta ni modifiques el SQL
(quitar líneas, partir en bloques, etc.) sin su aprobación expresa. Después de un fallo solo se hacen lecturas para reportar el estado.
(Origen: 2026-10-08, `apply_migration` se colgó sobre erp-cobranzas y se siguió por otro camino sin avisar.)

**Decisiones:** técnicas y reversibles → decide y documenta en un ADR. De negocio, sanitarias,
regulatorias, destructivas o de fuente de verdad → detén solo esa pieza, regístrala en
`decisiones-pendientes.md` y sigue con lo demás. Mantén `progreso.md` al día.

**Versiones:** Next 14.2.29 exacto, React 18 (`useFormState`), `@supabase/ssr ^0.5.2`,
Tailwind ^3.3, `exceljs` 4.4.0 (XLSX), `@react-pdf/renderer` (actas). No agregues `xlsx` (SheetJS).

**Capturas de pantalla (regla de Sebas, 2026-11-07): no se usan.** Ni a ojo, ni con Playwright, ni con el MCP de Playwright: no se toman, no se abren, no se leen y no se guardan. `capturar()` de `e2e/ayudas.ts` es una función vacía a propósito: no la vuelvas a hacer escribir imágenes, y una prueba nueva no debe llamar a `page.screenshot`. Las pantallas se verifican con aserciones (texto, roles, `data-testid`, `sinDesborde`). Las de `docs/wms/screenshots/` son históricas y no se regeneran. Si algo no se puede verificar sin verlo, se dice y se pregunta; no se abre una captura.

**Skills:**
- No se revisan pantallas a ojo ni con capturas (consumen mucho uso): se prueban con tests automáticos; el diseño sigue PRODUCT.md y DESIGN.md. `@playwright/test` sigue para los E2E con aserciones (en los 4 viewports); no se abren ni leen sus capturas, ni se usa el MCP de Playwright ni la skill Impeccable.
- Reutiliza `@logisalud/auth` y `@logisalud/design-system` (preset Tailwind y `BrandMark`; no
  trae componentes de UI).

**Experiencia:** "alegre en la superficie, riguroso por debajo". Paridad funcional PC/teléfono
con distinta presentación (mapa completo en PC/tablet; en teléfono, búsqueda y ubicación en
texto). Español peruano con **tuteo** (el código viejo de compras usa voseo: aquí no), nada en
inglés. Cada pantalla tiene vacío, cargando, error y éxito (en el código). Estados con texto + ícono, nunca
solo color. Mobile-first. No se revisan pantallas a ojo ni con capturas (consumen mucho uso): se prueban con tests automáticos; el diseño sigue PRODUCT.md y DESIGN.md. Firma del transportista en pantalla táctil.

**Cierre de cada batch:** dominio, tests en verde (dominio, componentes, base de datos y E2E con aserciones), sin regresiones en Compras/Pedidos y docs al día → reporta en `progreso.md`, abre el PR hacia main con la URL de Preview y **detente hasta que el usuario apruebe**. No se revisan pantallas a ojo ni con capturas (consumen mucho uso): se prueban con tests automáticos; el diseño sigue PRODUCT.md y DESIGN.md. Si algo falla, detente y reporta.

## Tests E2E (Playwright)

- Se corren desde la raíz: `npm run test:e2e --workspace erp-logisalud-wms`.
- Config en `playwright.config.ts`. **No fijes `executablePath` en el código.**
  El Chromium se toma de la variable de entorno `PLAYWRIGHT_CHROMIUM_PATH`;
  si no existe, Playwright usa su navegador por defecto.
- Contenedor de Claude Code (trae Chromium preinstalado; `playwright install`
  no se corre ahí):

  ```bash
  export PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium
  ```

- CI y máquinas locales: no definir la variable y correr
  `npx playwright install chromium` una vez.
- Para verificar pantallas, viewport móvil de referencia: 390×844.

## MCP de Playwright (pendiente)

`.mcp.json` en la raíz lo declara, pero no se cargó en la sesión. Activarlo:
aprobar el servidor del proyecto (`/mcp`), reiniciar la sesión, y agregar a
los `args` `"--executable-path", "/opt/pw-browsers/chromium"` en el contenedor.
Mientras tanto, verificar con Playwright directo.

## Comandos y pruebas

- Desde la raíz: `npm run dev:wms`, `build:wms`, `test:wms` (dominio y componentes), `test:db:wms` (base de datos), `test:e2e:wms`.
- **Modo demostración local:** `WMS_DEMO_LOCAL=1 npm run dev:wms` (datos de prueba en memoria, banner DEMO, sin base real).
  Usa por defecto los datos de prueba de Odoo (`docs/wms/demo-odoo.md`); `WMS_DEMO_DATOS=sintetico` los cambia por los sintéticos (lo fijan vitest, Playwright y `e2e-por-viewport.sh`).
  En Vercel solo se activa en Preview con `WMS_DEMO=1`; en producción la app **se niega a arrancar** si hay una bandera puesta.
- **Órdenes de ejemplo (SA-1):** en demo/Preview la demo siembra 24 órdenes de ejemplo en cada etapa y tipo (lista en `domain/ejemplos.ts`). `WMS_DEMO_EJEMPLOS=0` las apaga (vitest, Playwright y `e2e-por-viewport.sh` lo hacen para la suite de siempre); `WMS_DEMO_EJEMPLOS=vacio` deja la demo sin ninguna salida. Los E2E de los ejemplos y del vacío corren en servidores propios (ver `e2e-por-viewport.sh`).
- **Guía del piloto (0036):** el parámetro `guia_modo` (`WMS` | `PANEL`) decide si la orden pide «Emitir guía» (Nubefact) o «Registrar guía emitida» (se emitió en el panel). En la demo, `WMS_DEMO_GUIA_MODO=PANEL` lo enciende (por defecto `WMS`); `e2e/guia-panel.spec.ts` corre en su propio servidor (puerto +3). Hojas por rol, Go/No-Go y pendientes: `docs/wms/piloto/`.
- **PDF en la Preview (D-177):** `WMS_PREVIEW_URL=https://… npm run test:preview-pdf --workspace erp-logisalud-wms` abre cada PDF en una URL desplegada (la CI lo corre sola al terminar el despliegue; secreto opcional `VERCEL_AUTOMATION_BYPASS_SECRET`).
- **Pruebas de base de datos:** `npm run test:db:wms` levanta el Postgres 16 local (`scripts/db-local.sh`; en CI corre en Postgres 17, la versión de producción) y corre las migraciones
  contra un schema `auth` simulado. No cubre PostgREST, GoTrue ni Storage (docs/wms/gate-0.md §G.1).
- **E2E en 4 viewports:** `npm run build:wms` y luego
  `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium apps/wms/scripts/e2e-por-viewport.sh` (reinicia el servidor entre viewports).
  Ya no se guardan capturas: `capturar()` de `e2e/ayudas.ts` no escribe nada (las pantallas se verifican con aserciones). Las que ya están en `docs/wms/screenshots/` son históricas.
- Migraciones: `apps/wms/supabase/migrations/` (0001–0009 y 0011–0051; **la 0008 NO va en la ventana del piloto: va al final, en el go-live (PIL-16)**; el 0010 está reservado; por pieza: 0028 SA-2, 0029 SA-3, 0030 SA-6, 0031 SB-A rutas y conductor, 0032 SB-B proveedor/guías/muestras, 0033 SB-C dictamen/baja/producto nuevo/temperatura, 0034 SB-D baja de guía/motivos/Administrador, 0035 SB-E Administrador todo lo operativo y productos «por validar», 0036 piloto: guía emitida en el panel, `guia_modo`, 0037 piloto: «Salida de Cuarentena» solo de Cuarentena a Aprobados y responsable de la revisión diaria = auxiliar, 0038 piloto: `modo_piloto`, copia inmutable de las OC y avisos a Pedidos retenidos, 0039 piloto: firma del acta en orden y firma dibujada con huella, 0040 piloto: vencimiento mes/año, vida útil, corrección auditada de fecha, «sin material de envase» y formato organoléptico versionado, 0041 piloto PIL-8: Compras crea los productos y el WMS los completa, 0042 piloto: carga de ensayo marcada «piloto» con informe de validación obligatorio, 0043 piloto: «Mis rutas» del conductor y el auxiliar de transporte, 0047 piloto: seguimiento para el cliente (`/seguimiento`, APAGADO en el piloto; `docs/wms/piloto/seguimiento-cliente.md`), 0046 piloto: ruteo de Pedidos (zona de reparto y día planificado) en la copia del pedido, 0045 piloto: sincronización automática de las OC al abrir Entradas (cada 30 min, con candado), 0048 piloto: «Revisar Compras ahora» guarda la copia en Supabase (UPDATE con WHERE por `pg_safeupdate`), 0051 piloto: las vistas de OC de Compras traen la fecha de emisión (la lista de OC la muestra y la busca), 0050 piloto: el código de bonificación (BO) usa la ficha regulatoria de su producto normal (una sola ficha, `wms.producto_base_de`, `sincronizar_bonificaciones`), 0049 piloto: el corte de las 16:00 solo avisa, no bloquea (parámetro `corte_planificacion_estricto`, «no»), 0061 piloto: sin embalaje (`embalaje_activo` = NO), Lima = ubigeo 15 y 07, etiqueta solo provincia y carga por conteo de bultos (`carga_escaneo_qr` = NO; el QR queda apagado; demo: `WMS_DEMO_EMBALAJE=NO` y `WMS_DEMO_CARGA_QR=NO`), 0069 seguimiento del pedido para el cliente (pantalla móvil de 5 pasos, «Van X de Y», WhatsApp al vendedor con `contactos_vendedores`, guía de remisión, carita; reutiliza pedido + RUC; Administrador: Control › Seguimiento a clientes; `docs/wms/salidas/seguimiento-de-pedidos.md`), 0068 seguimiento del pedido: estado de pagos del cliente («estás al día» o sus documentos vencidos), leído de Cobranzas (`seguimiento_deuda_habilitado`, APAGADO de fábrica; `docs/wms/piloto/seguimiento-cliente.md`), 0067 stock del cliente de almacenamiento: página de solo lectura con enlace de token (`/stock/<enlace>`, APAGADA de fábrica: parámetro `stock_cliente_habilitado`; `docs/wms/piloto/stock-cliente.md`), 0066 piloto: el número de una pre-guía cancelada (nunca enviada a Nubefact) se reutiliza en la siguiente pre-guía o guía, 0080 «Mis rutas»: estados claros (entregado completo o con diferencia, rechazado por el cliente, no se pudo entregar, con motivos de lista), sin foto por pedido y una sola foto de la unidad antes de salir (`wms.ruta_fotos_unidad`, `registrar_foto_unidad`), 0081 corrección de fecha y hora en las actas firmadas sin tocar lo firmado (`wms.actas_ajustes_fecha`, `ajustar_fecha_acta`: Jefe de Almacén fecha, horas y su firma; DT su firma) y fotos de la conformidad (`wms.conformidad_fotos`, `registrar_foto_conformidad`), 0082 solo Dirección Técnica cambia la fecha y hora de las actas (fecha, horas y todas las firmas), sin marcas en pantalla, PDF ni Excel, 0083 en el piloto no se confirma el correlativo real de la serie de guías (`confirmar_correlativo_guia` lo rechaza con `modo_piloto = si`), 0084 el stock sale al emitir la guía (SALIDA vinculada a la guía; anularla antes de salir lo repone con REVERSA; `confirmar_salida_ruta` ya no descuenta), 0085 facturación desde la pre-guía (rol `facturacion`, `wms.comprobantes`, series FFF1/FC01, precios leídos de Pedidos; en el piloto solo Nubefact DEMO), 0086 «Pendiente anular esta guía»: la guía o pre-guía de un pedido dejado fuera de la salida en la carga se marca con el motivo y no se factura (`guias_pendientes_de_anular`, derivado, sin tocar la guía), 0087 stock del almacén hacia Pedidos, APAGADO hasta el go-live (`stock_para_pedidos` con token y firma; `stock_pedidos_habilitado`; ver `docs/wms/salidas/contrato-pedidos-wms.md`), 0088 devoluciones DEV-01 fases A y B (casos `DEV-AAAA-NNNNN`, matriz de aprobación, conteo y verificación por otra persona, nota de crédito registrada por Facturación, baja de guía en el rechazo total y bandeja interna de avisos; fase B: recojo en Lima programado y retirado, hitos de Green (`wms.devolucion_hitos`), canje, alerta de nota demorada a los 2 días hábiles, enlace público de provincia `/devolucion/<enlace>` con RUC, intentos limitados y vencimiento (`wms.devolucion_enlaces`; anon: `devolucion_por_enlace`, `enviar_devolucion_por_enlace`), formato LS-POE.57.01 en PDF y reporte en Indicadores; roles `gestor_devoluciones` y `aprobador_devoluciones`; `docs/wms/devoluciones-en-espera.md` y `docs/wms/devoluciones/guion-de-pruebas-devoluciones.md`), 0089 «Rechazado por el cliente» en Mis rutas: aviso a Natalia (`aprobador_devoluciones`) en la bandeja de devoluciones en el momento (`devolucion_avisos` sin caso, con `parada_id`; tipos RECHAZO_EN_RUTA y RECHAZO_DESHECHO) y el conductor deshace el rechazo con motivo (`deshacer_rechazo_parada`, evento RECHAZO_DESHECHO enlazado por `deshace_evento`; solo con la ruta sin cerrar y sin caso de devolución abierto desde el rechazo; si estaba pendiente de cierre vuelve a EN_RUTA y el aviso del Jefe de Transporte queda atendido), 0090 nota de crédito: la causa sale de una lista cerrada con «Otro motivo» obligatorio (`wms.comprobantes.causa`, `crear_nota_credito` con `p_causa`) y la pestaña de notas muestra «¿Por qué salen las notas?»; además «Nueva factura» sin orden (`crear_factura_sin_pedido`, `sin_pedido`, no mueve stock) y «Nueva nota de crédito» de una factura fuera del WMS (`crear_nota_credito_externa`, `referencia_externa`/`referencia_fecha`), con cliente y precios leídos de Pedidos (`buscar-clientes`, `precios-cliente`), 0091 «NO APLICA» en el registro sanitario = el producto no lleva registro: no pide vencimiento y no bloquea aprobar sus lotes (`producto_completo`, `validar_movimiento`, `validar_carga_inicial`, `editar_regulatorio`, `crear_producto`, `validar_producto`; dominio `rsNoAplica`, situación `NO_APLICA` «No lleva registro»), 0092 devoluciones en un solo módulo: tres tipos («Volvió en el camión», «Recojo posterior», «Cambio mano a mano»), el caso aprobado crea su solicitud de ingreso tipo Devolución (`devolucion_casos.solicitud_id`, trigger `devolucion_crea_ingreso`; sin factura o boleta, `crear_ingreso_de_devolucion`), la firma del Responsable del conteo en el acta cuenta el caso y avisa a Facturación (`devolucion_conteo_por_acta`), motivo `NO_ENTREGADO`, `reprogramar` con aviso a Natalia al emitirse la nota, `devoluciones_avisadas_por_conductor` y `crear_retorno` rechaza una orden que ya tiene su DEV, 0093 «Registrar devolución», paso 2: las últimas 20 órdenes con guía sin devolución para elegir sin escribir (`ordenes_recientes_para_devolucion`), 0044 piloto: registro de reinicios `wms.reinicios`; el script manual `scripts/reinicio-piloto.mjs`, ver `docs/wms/piloto/reinicio.md`), re-ejecutables, **se aplican a mano**; seed de topología generado (y `seeds/0002_transporte_inicial.sql`, escrito a mano: conductores y vehículo, después de la 0031) con
  `npm run seed:topologia --workspace erp-logisalud-wms`. Ver `docs/wms/aplicar-migraciones.md`.
- **Nubefact en la Preview (SB-B, D-167):** con `WMS_DEMO=1` en Vercel, `NUBEFACT_RUTA` + `NUBEFACT_TOKEN` (solo Preview) hacen que la demo use la cuenta DEMO de Nubefact; sin ellas, el simulador. Nunca imprimas ni registres sus valores. En producción la app no arranca sin `WMS_MODO_PILOTO=1` (piloto) o `WMS_GO_LIVE=1` (nunca las dos); `NUBEFACT_RUTA` solo se permite con `WMS_MODO_PILOTO=1`. El cliente real de Nubefact exige `NUBEFACT_ENTORNO=DEMO` en el piloto y `PRODUCCION` en el go-live. En la demo, `WMS_DEMO_MODO_PILOTO=1` enciende el modo piloto (banner, marca de agua, avisos a Pedidos retenidos; `e2e/modo-piloto.spec.ts`, puerto +4). La serie de guías es TTT1 y no se emite una guía real sin correlativo inicial confirmado (`docs/wms/nubefact.md`).
- **Aviso «guía lista, ya puede facturar» (Resend):** al crearse la pre-guía de un pedido (con su número reservado y sus productos y lotes) el WMS le escribe a quien factura; si esa pre-guía se cancela porque el pedido ya no sale, le avisa «NO factures». En el modo de guía desde el panel, avisa al registrarse la guía. Se enciende con tres variables de Vercel: `RESEND_API_KEY`, `RESEND_FROM` (remitente verificado en Resend) y `AVISO_FACTURACION_CORREOS` (lista separada por comas). Sin alguna de ellas queda apagado; un fallo del correo nunca frena la guía. En el piloto el asunto lleva «[PILOTO]» y el cuerpo dice que no se factura. Nunca imprimas el valor de la clave.
- Diseño: `PRODUCT.md` y `DESIGN.md` de esta carpeta; ADR en `docs/wms/adr/`.
