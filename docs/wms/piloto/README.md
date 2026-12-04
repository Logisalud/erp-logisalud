# Piloto «como real» del WMS · noviembre

**Decisión de Sebas (2026-10-24).** Producción en diciembre. En noviembre corre un **piloto «como real» de al menos 2 semanas con Odoo como sistema oficial**.

## Estado al 29 de noviembre de 2026
> Reemplaza al estado del 15 de noviembre. Los números salen de la base real de hoy.

**Qué entra al piloto (alcance vigente)**
- **Como real:** entradas, calidad, movimientos, conteos y revisión diaria.
- **Pedidos:** el WMS **lee los pedidos reales** de Pedidos y las OC de Compras (con su fecha de emisión). Lo que el WMS avisa a Pedidos queda **retenido** mientras dure el piloto (`modo_piloto = si`); se libera al salir del piloto.
- **Salidas:** orden de salida, picking, conformidad, **Orden de Salida** (el documento que se descarga, con su guía asignada TTT1-…) y **guía electrónica**. En el piloto la guía se envía a Nubefact en **modo PRUEBA (cuenta DEMO)**: no es documento oficial. `guia_modo = WMS`; el modo `PANEL` (registrar una guía emitida afuera) queda como contingencia.
- **Transporte:** «Mis rutas» para el conductor y el auxiliar de transporte (Llegué, Entregado, No entregado, Rechazado, Incidencia), inspección de la unidad, ruta y vehículo de contingencia. **Maestro de transportistas de proveedores** (lo llena el Jefe de Transporte).
- **Sin embalaje** (`embalaje_activo = NO`) y **carga por conteo de bultos** (`carga_escaneo_qr = NO`); Lima = ubigeo 15 y 07.
- **Clientes:** seguimiento del pedido por **número de pedido + RUC** (5 pasos, «Van X de Y», botón al vendedor —en el piloto va a un número de prueba—, guía y estado de pagos) y **stock del cliente de almacenamiento** por enlace con token.
- **Vencimiento con solo mes y año:** se usa el **último día del mes** (`vencimiento_dia_por_defecto = ultimo`, decidido por Sebas el 14-nov).
- **Sigue solo en Odoo:** stock oficial, facturación, compras, toma y validación de pedidos y la guía oficial.
- El stock del piloto **no tiene que cuadrar** con Odoo. Al final, la información del piloto se **archiva** y los datos transaccionales se **reinician** con el script manual (`reinicio.md`; destructivo: solo cuando Sebas lo diga, con respaldo). El 1 de diciembre los correlativos se reinician.

**Lo que ya está en la base real** (a mano, sin la 0008, que va en el go-live): migraciones **0001 a 0074** (la **0075**, recepción simple, se aplica con el OK de Sebas) (el 0010 está reservado); 26 asignaciones de rol para 17 personas.

**Datos hoy:** 817 productos en el catálogo (774 activos, de ellos 382 códigos de bonificación BO, que heredan la ficha del producto normal; 43 inactivos) · 615 fichas regulatorias (595 con registro sanitario y vencimiento; 9 sin validar) · 268 lotes, todos de LOGISSA (310 saldos, 26,724 unidades) · **0 documentos regulatorios (COA, registro, BPM)** · 0 empresas en el maestro de transportistas · stock de los clientes de almacenamiento (DIPHASAC, AJR LABS, MEDIC PHARMA LAB, TRIAMED): **0** · movimiento del piloto: 1 solicitud de ingreso, 1 acta de recepción y 2 actas organolépticas.

## Cómo funciona hoy la entrada (Sebas con Dirección Técnica, 3-dic; migración 0075)
1. **Solicitud de ingreso** (Entradas › Solicitudes): se arma antes de que llegue la mercadería, contra la guía y la factura del proveedor. De una OC se ve solo **lo que falta llegar**. Se corrige libremente hasta que el acta se emite.
2. **Registrar la llegada** (detalle de la solicitud): se elige solo la **posición de Recepción** (A-1 a A-5, A-M1). El stock entra ahí en ese momento, con lo que dice la solicitud. La **Cuarentena prevista** la pone el sistema (la primera libre) y se cambia hasta que el acta se emite.
3. **Revisar contra la guía** (mismo detalle): no hay verificación línea por línea. Si algo no coincide, «Ajustar esta línea» o «Quitar de esta solicitud» con su motivo; el stock de Recepción se corrige solo y queda el historial. Luego **«Todo coincide, generar el acta»**.
4. **Acta de recepción (4 firmas, en orden):** transportista → responsable de conteo → Jefe de Almacén → Dirección Técnica. Si alguien ve un error, se **edita la solicitud**: el acta se actualiza **con el mismo número** y las firmas ya puestas se **reinician** (quedan guardadas, no cuentan). Con la cuarta firma el acta **se emite**: ni el acta ni la solicitud cambian más y el stock pasa solo a Cuarentena.
5. **Error después de emitida:** se anula el acta con su motivo (el stock vuelve a Recepción), se corrige la solicitud (cantidad, lote o vencimiento; la solicitud nunca se anula) y se emite un **acta nueva con otro número**. Sus organolépticas se ponen al día.
6. **Acta organoléptica** por lote (Entradas › Actas organolépticas): Sandra la deja «Lista para firma de DT» y Katia decide el destino al firmar (Aprobado, Devolución o Baja).
7. **Mover a la ubicación final:** el lote aprobado queda en Cuarentena con el aviso «Mover a su ubicación definitiva» (destino sugerido según la empresa). Se ve en **Inicio › Mis tareas** y en **Movimientos › «Por mover a ubicación final»**; abre el movimiento precargado y otra persona lo verifica.

**«Dónde va el proceso y qué sigue»** es solo informativo (qué paso toca, quién lo hace y si te toca a ti): ya no lleva botones; cada acción está en su pantalla.

**Firmas.** Cada persona firma desde **su propio celular o PC, con su propio usuario** (no hay PIN ni celular compartido). La firma se **dibuja una vez y queda guardada en su perfil**; después basta «Firmar como…». En Inicio, **«Faltan tus firmas»** lista lo que le toca a cada uno (para Dirección Técnica es lo primero). Al transportista lo atiende quien recibe: lo **elige del maestro** (nombre, DNI y placa se autocompletan; si falta, lo agrega ahí mismo) y le da la pantalla para que dibuje su firma cada vez (**Borrar** / **Listo**).

**Ficha del producto.** Katia y Sandra la editan sin validación adicional: completar un dato vacío no pide motivo; corregir uno que ya tenía valor pide un motivo corto. Para **aprobar un lote** solo se exigen el **registro sanitario y su vencimiento** (parámetro `ficha_campos_obligatorios`, que cambian Dirección Técnica o el Administrador). Katia y Sandra también pueden **cambiar el nombre del producto** (con motivo e historial); es la única escritura del WMS en el catálogo de Compras (excepción PIL-8 aprobada por Sebas).

**Administrador en el piloto (0074, Sebas 2-dic).** Mientras dure el piloto, el Administrador también puede hacer lo de Dirección Técnica (firmar como DT, aprobar, autorizar bajas, validar productos). Su firma queda marcada «(Administrador, en lugar de Dirección Técnica · piloto)». En producción (`modo_piloto = no`) se apaga solo y vuelve a ser solo de Katia.

**Avisos del Jefe de Almacén.** Les llegan a Charlie (Jefe de Almacén) y a Jasury (Asistente de Almacén, con el rol de Jefe de Almacén desde el 29-nov; también puede firmar como Jefe).

## Estados de la Orden de Salida (nov-2026, confirmado con Dirección Técnica)
Creada · En picking · En conformidad · **Lista** (al terminar la conformidad; aquí se descarga la Orden de Salida en PDF, con su guía asignada) · **Guía electrónica enviada** · En ruta · Entregada (y, al costado, No entregada y Cancelada). La leyenda está dentro de la app: al pie de Salidas y en el detalle de cada orden, con texto e ícono (no solo color). El documento se queda en **PDF** (Sebas, 29-nov).

## Pendientes para producción (1 de diciembre)
Marcados con su dueño.

| # | Qué falta | Dueño |
|---|---|---|
| 1 | **Datos de productos que esperan a Dirección Técnica:** 9 fichas sin validar; GNR217 y DHP408 (fechas mal cargadas); DRN031 y DRN048; ficha de DHP218; crear Mucosan B Adulto. | Katia, Sebas |
| 2 | **Stock al 1 de diciembre** de cada cliente y de Logisalud, con lote y vencimiento (hoja «Stock al 1 de diciembre» del Excel maestro; misma carga inicial con informe «Lista para cargar»). Lo que entre después va por Recepciones. | Sebas, Katia |
| 3 | **COA por lote:** subir la carpeta de PDF con **Documentos → Cargar COA en bloque** (el nombre del archivo lleva el código del lote). Se hace **después** de cargar el stock, porque el lote debe existir. | Katia, Sandra |
| 4 | **Qué pide cada cliente** (COA, registro sanitario, BPM, copias) y los **códigos propios de cada cliente** (para su página de stock y su Kardex). | Katia, Sebas |
| 5 | **Datos del formato de destrucción** (LS-FR.56.01; ver D-102 en `decisiones-pendientes.md`). | Sebas (los pasa) |
| 6 | **Probar Nubefact de punta a punta en la cuenta DEMO:** «Probar conexión», emitir, consultar y anular una guía. Luego producción: credenciales y el **correlativo nuevo del 1 de diciembre** (hoy sin confirmar). | Roberto, equipo técnico; Sebas |
| 7 | **Contadora:** baja de guías ante SUNAT, conductor distinto en la guía, retenciones. | Sebas |
| 8 | **Flota y transportistas:** completar vehículos y personal de transporte propio, y cargar el **maestro de transportistas de proveedores** (hoy vacío; también se llena solo desde las actas). | Roberto, Maricielo |
| 9 | **Temperatura:** definir qué pasa con una lectura sobre 24.9 °C. Hoy alerta y no cambia nada. Opciones: tolerancia documentada y aprobada por Katia, o excursión con justificación. **No se ajusta ni se borra una lectura.** | Sebas, Katia |
| 10 | **«No tienes acceso a esta página»:** pasar la captura de quién lo ve y en qué pantalla. | Sebas |
| 11 | **Devoluciones en espera:** diseño acordado sin construir (`../devoluciones-en-espera.md`); falta subir el archivo del proceso DEV-01. | Sebas |
| 12 | **Salida a producción:** quitar el modo piloto (variable `WMS_MODO_PILOTO`→`WMS_GO_LIVE=1` y parámetro `modo_piloto = no`), aplicar la **0008**, reiniciar los datos del piloto y hacer la **carga definitiva** (ensayo con informe), conectar los avisos a Pedidos, respaldo de Supabase del mismo día y de los archivos del Storage, dirección propia del seguimiento y protección de la Preview. | Equipo técnico; aprueba Sebas |
| 13 | **Criterios Go/No-Go** (`go-no-go.md`): al menos 2 semanas de piloto, saldos sin filas 10 días hábiles seguidos, conteos ≥ 98 %. | Sebas |
| 14 | **Recorrido de prueba** de cada persona con su hoja (`hojas-por-rol/`) y de todos los flujos de punta a punta, con el flujo nuevo de entradas. | Charlie, Roberto |

**Resuelto:** acta organoléptica versión 2; formato de conformidad SML (no hace falta: está el ranking); seguimiento al cliente; modo de la guía (`WMS`); día por defecto del vencimiento (último); estados de la Orden de Salida y documento en PDF; ajustes 0–13 tras la prueba del equipo (migraciones 0070 a 0073 aplicadas el 29-nov); fecha de emisión de las OC (0051 aplicada el 29-nov); perfiles de acceso del equipo (incluidos transporte y Jasury).
