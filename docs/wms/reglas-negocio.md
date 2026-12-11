# Reglas de negocio WMS — CERRADAS

> **Decisión D-31 (2026-10-08, ratificada por Sebas):** *«Devolución no es un estado»* queda **reemplazada**. Existe el estado sanitario `DEVOLUCIONES` («Devoluciones»): una devolución nace en el Área de Devoluciones en ese estado, nunca pasa por Cuarentena y su Acta Organoléptica la lleva a Aprobado o a Bajas/Rechazados. Lo que se conserva de la regla antigua: el **origen del ingreso es un dato separado del estado** (`partidas.origen`, `ingresos.tipo`) y los reportes pueden filtrar por origen. Cualquier texto que diga lo contrario es histórico.
Fuentes: docs/wms/procesos/ (hoja 03_TO-BE), docs/wms/formatos/, docs/wms/layouts/, docs/wms/topologia.md. Si algo difiere, avisa; no elijas.

## Alcance actual
Solo entradas y movimientos internos. Las salidas (preparación, despacho, transporte) se construyen después de su mapeo; el modelo debe admitirlas sin rehacerse.

## Salidas (decididas por Sebas, 2026-10-14; diagnóstico en `docs/wms/salidas/diagnostico-y-plan.md`)
Nada de esto está construido. Las reglas cerradas de arriba se mantienen; lo siguiente es lo que Sebas fijó al abrir el bloque de Salidas:
- **Se extiende el WMS; no se rediseña lo existente.** Entradas, calidad, movimientos, conteos, revisión diaria, Kardex, reportes e indicadores ya están aprobados.
- **Selección de lotes en la salida A: solo FEFO (D-62), entre los lotes con al menos 60 días de vida útil (D-71).** El WMS asigna siempre el lote Aprobado, sin bloqueo, no vencido y con cantidad suficiente que vence primero; no se toca Pedidos. **FEFO es la propuesta por defecto y se puede editar (D-79):** el Jefe de Almacén, el Jefe de Transporte y los auxiliares de almacén pueden elegir otros lotes de una línea **antes del picking**, sin motivo obligatorio y sin tener que elegir un lote que venza después. Las reglas de seguridad siguen en dominio y base de datos: Aprobado, sin bloqueo, mismo producto y propietario, 60 días de vida útil, cantidad suficiente (nunca negativo) y suma = cantidad de la línea. Si el lote elegido no es el que vence primero, se avisa («Hay un lote que vence antes (L2501, vence 11/2027)») y se puede continuar. Se registra solo: la asignación FEFO original, la anterior, la final, quién y cuándo (motivo opcional); trazabilidad: lote asignado → cambio → lote despachado. Sin stock suficiente: alerta al Jefe de Transporte antes del picking. Si el picker no encuentra el lote: discrepancia y propuesta del siguiente FEFO válido. *(Reemplaza la regla anterior de «lote o vencimiento pedido por línea» y «vencimiento mínimo por cliente»; esas dos quedan como fase posterior, D-62b.)*
- **Orden de picking:** el WMS asigna lote y ubicación a cada línea y genera la orden (ubicación, producto, lote, vencimiento, cantidad) ordenada por recorrido; en el teléfono y como hoja imprimible desde el primer día.
- **COA:** por lote, se adjunta en la recepción; la carpeta existente se importa con la carga masiva (D-66).
- **Documentos después de la conformidad:** la GRE y la factura se emiten con los lotes realmente despachados, tomados de lo confirmado. La GRE no se conecta con SUNAT: el WMS registra su número. «Listo para carga» = conforme + embalado + con GRE + paquete documental completo.
- **Paquete documental (D-63):** COA por lote, registro sanitario por producto y certificado BPM por fabricante, con vigencia; el maestro del cliente dice qué exige; solo Dirección Técnica sube o reemplaza documentos regulatorios, con historial; el Jefe de Transporte imprime el paquete de un pedido o ruta en un solo PDF; alerta si falta o vence algo antes de «Listo para carga».
- **Roles:** Roberto es solo `jefe_transporte`; el reemplazo del Jefe de Almacén es Jasury; un usuario puede tener varios roles; la conformidad es un permiso propio.
- **Solo se despacha stock Aprobado del propietario del pedido.** Quien prepara no es quien verifica (picking y conformidad).
- **El stock sale al emitir la guía (2026-12-11, Sebas):** el descuento definitivo se hace al crearse la guía electrónica (o registrarse la del panel); anular la guía antes de la salida lo repone con una reversa vinculada.
- **Facturación desde la pre-guía (2026-12-11, Sebas; D-216):** la factura se arma con lo despachado por lote y los precios de Pedidos al momento; una sola factura viva por orden; la nota de crédito no devuelve más de lo facturado; en el piloto solo se emite en Nubefact DEMO.
- **Rack → staging:** el movimiento se registra cuando Conformidad verifica (D-51); mientras tanto las unidades quedan reservadas y visibles «en tránsito».
- **Reserva:** Pedidos gobierna la reserva comercial; el WMS, la asignación física de lote y ubicación (ver diagnóstico §4.2).
- **Retornos:** «No entregado» vuelve a la zona de retorno reservado sin evaluación de Katia y sigue reservado al cliente. Solo «Rechazado» entra por el flujo de devolución existente (estado Devoluciones, acta organoléptica, decisión de Katia).
- **Fuera de la primera fase:** emisión de la GRE ante SUNAT (el WMS registra el N.° de guía); GPS; RUT-14; prellenar la orden de un cliente leyendo su GRE.
- **Dos tipos de salida (D-67):** **A) Distribución** (Logissa; el pedido nace en Pedidos; FEFO; factura y GRE de Logissa) y **B) por cuenta de un cliente de almacenamiento** (Diphasac, AJR Labs, Medic Pharma Lab, Triamed): el cliente emite su factura y su GRE, su usuario crea la **orden de salida** en el WMS con el **lote que él indica** (se valida: existe, es de su propietario, Aprobado, sin bloqueo y con cantidad suficiente), Logisalud pica, conforma, embala y despacha; el cliente ve su **disponible real** (saldo − comprometido). **Entrega al transportista del cliente = salida confirmada.** El LS-FR.43.03 solo aplica si transporta Logisalud. Un usuario de cliente **solo ve y opera el stock de su propietario** (RLS en la base de datos; D-68).
- **Vencidos:** el stock de Logissa **nunca** sale vencido (va por Bajas). Un cliente puede ordenar la salida de un lote vencido solo con motivo pesquisa DIGEMID, destrucción o devolución al proveedor y con aprobación de Dirección Técnica (pendiente de que Katia confirme, D-69).
- **Vida útil mínima de 60 días** para los pedidos de venta de Logissa (D-71); **salidas sin venta de Logissa: solo muestras**, autorizadas por el rol «autoriza salidas sin venta», con GRE sin factura, sin ese mínimo y nunca vencidas; Logisalud no destruye ni recibe pesquisas (D-70). En el stock de clientes la orden de salida lleva un **motivo** (venta, pesquisa DIGEMID, destrucción, devolución al proveedor, muestra): factura solo si es venta, GRE del cliente siempre.
- **Códigos de producto:** uno de distribución, el del proveedor (nunca se elimina) y uno por cada cliente de almacenamiento; la búsqueda encuentra por cualquiera (D-73).
- **Ubicaciones:** nomenclatura Rack-Columna.Nivel, niveles 1 a 4 de abajo hacia arriba; el piso (B, C, D, E-1 a E-7) no tiene niveles; el recorrido de picking sigue la posición física de cada columna (D-65).
- **Transporte:** roles Conductor y Auxiliar de transporte (usuarios principales en ruta, desde el teléfono) y permisos propios para el Jefe de Transporte. Roles, no nombres.
- **LS-FR.43.03** (formato controlado, LS-POE.07.05): el usuario genera la ruta y el WMS genera el documento; firmas de Conductor y Dirección Técnica físicas mientras Calidad no apruebe otra cosa. **Definido por Dirección Técnica el 2026-10-17 (OS-7, D-111):** USUARIO = el Jefe de Transporte que prepara la ruta; «N.° de cajas» = bultos (caja master); la temperatura sale del **data logger Elitech GSP-6**: **al cerrar la ruta** se adjunta el archivo descargado (se guarda tal cual) y se registran la **mínima y la máxima** (el rango del formato, 15–25 °C, solo marca el cierre); se **imprime una copia antes de la salida** que viaja con el conductor (queda registrada; liberar sin imprimir advierte, no bloquea); las firmas físicas se **suben como escaneo** ligado a la ruta (cambiarlo pide motivo y deja la versión anterior); **conservación: 5 años**, en físico y en digital. Siguen pendientes: el formato del archivo del data logger y qué hacer con una temperatura fuera de rango (D-112).

## Transición
- **Odoo desaparece y el WMS lo reemplaza (Sebas, 2026-10-14): no se integra con Odoo ni se vuelve a usar tras el corte.**
- El WMS opera en paralelo a Odoo hasta tener salidas; recién entonces lo reemplaza.
- Carga inicial: exportación de Odoo tras el inventario general (dato real).
- En Odoo, LWDIP = almacén DHP (Diphasac).

## Roles
| Persona | Rol |
|---|---|
| Katia Zapata | Dirección Técnica: decide estados, valida productos, aprueba ajustes |
| Sandra López | Asistente DT: evaluación organoléptica, alta de productos, cierre documental |
| Charlie Chancco | Jefe de Almacén (así se llama el cargo en la interfaz y en el acta, como en LS-FR.03.05) |
| Jasury | Reemplazo de Charlie (verifica movimientos y resuelve diferencias) |
| Roberto | **Jefe de Transporte** (rol propio `jefe_transporte`, sin permisos de Jefe de Almacén; decidido 2026-10-14) |
| Christians, Jose Carlos, Alberto, Milka | Auxiliares de almacén |
El equipo usa teléfonos personales.

## Propietarios del stock
- Logissa: stock propio, comprado.
- Diphasac, Triamed, Medic Pharma Lab, AJR Labs: clientes que guardan su mercadería; no la comercializamos.
- Diphasac es también proveedor.
- Todo saldo tiene propietario.
- Posiciones de almacenamiento: un solo propietario fijo (ver topologia.md).
- Áreas compartidas (Recepción, Cuarentena, Embalaje, Despacho): una posición puede tener varios propietarios a la vez.
- La asignación de posiciones a un propietario tiene vigencia (desde/hasta) y referencia al contrato o adenda que la sustenta. Un cambio de asignación nunca mueve stock por sí solo.
- Diphasac → Logissa: solo por conducto regular (compra local con movimiento físico). El inventario nuevo nace en Cuarentena (supuesto, pendiente de Katia).

## Maestro de productos
- Maestro único para todo propietario; incluye productos que no compramos.
- Registro sanitario y su vencimiento son atributos del producto.
- **Datos regulatorios (D-37, 2026-10-08):** solo Katia (Dirección Técnica) y Sandra (asistente) los crean y editan, con la **misma autoridad y sin validación adicional**:
  registro sanitario, vencimiento del registro, forma farmacéutica, concentración, fabricante y condición de almacenamiento. Se aplica en la base de datos
  (RLS + `wms.editar_regulatorio`/`crear_producto`; sin DML directo). Cada cambio guarda campo, valor anterior, valor nuevo, usuario y fecha.
  **Gerencia, 27-nov-2026 (migración 0071):** editar la ficha **no requiere firma ni validación adicional** (Katia y Sandra, misma autoridad; solo historial; si edita el
  Administrador, el producto sigue quedando «por validar»). **Completar un dato vacío no pide motivo** (el historial dice «Dato completado (estaba vacío)»); **corregir uno
  que ya tenía valor pide un motivo corto**. **Aprobar un lote exige solo el registro sanitario vigente y su vencimiento**: los demás datos de la ficha no bloquean. Los datos
  que bloquean son el parámetro `ficha_campos_obligatorios` (por defecto `registro_sanitario,rs_vence`; Dirección Técnica o el Administrador suman otros en
  «Productos por completar»; el registro y su vencimiento van siempre) y los usan `wms.producto_completo`/`validar_movimiento` y el dominio (`productoCompleto`).
  Si falta un dato, Sandra o Katia lo completan **en la misma pantalla del acta organoléptica** y Katia firma. **Dar de baja o rechazar no exige la ficha.**
  Las actas firmadas conservan los datos como estaban al firmarse.
- **Nombre del producto (Gerencia, 27-nov-2026; excepción expresa a PIL-8):** Katia y Sandra (no el Administrador) cambian el **nombre** (`catalogo.productos.descripcion`,
  de Compras) desde la ficha del producto o desde el acta organoléptica, con **motivo obligatorio**. Una sola función, `wms.renombrar_producto`, que nunca toca el código ni otra
  columna; historial en `wms.producto_nombre_cambios` (nombre anterior y nuevo, usuario, fecha y motivo). Revertir = volver al nombre anterior desde el historial (otro cambio, con
  su motivo). **Presentación y principio activo siguen en solo lectura** (se corrigen en Compras).
  Presentación y principio activo viven en `catalogo.productos` (Compras): ver `regulatorio-duplicidad.md` (decisión pendiente).
- *(Reemplazado por D-37: «Sandra crea el producto; Katia lo valida».)*
- No hay productos controlados.

## Fuentes de verdad — un dato se escribe una sola vez
- **Compras:** OC, proveedor, precio y condiciones, factura (número, archivo y cantidad facturada) y toda la consecuencia económica (entrega parcial, nota de crédito, excedente sin facturar, obligación, saldo y cierre de la OC). La lógica OC vs Factura vs Físico vive solo en Compras; el WMS no la copia.
- **WMS:** la Solicitud de Ingreso (lote, vencimiento y cantidad que ingresará, con su historial), el Acta de Recepción, la **cantidad física confirmada (se captura una sola vez, aquí)**, la ubicación, el inventario, el estado sanitario, los movimientos y la trazabilidad.
- **Dirección Técnica:** decisiones sanitarias.
- **Pedidos:** demanda.
- Hoy la cantidad física confirmada pasa a Compras **a mano** (el WMS la resalta para copiarla); la automatización llega después. El WMS nunca escribe en Compras.

## Flujo de ingreso (addendum del 2026-10-08)
La recepción no empieza cuando llega el camión: empieza con la **Solicitud de Ingreso** (LS-FR.05.05).
1. **Solicitud de Ingreso** = mercadería **programada / esperada**: usuario o propietario, proveedor o cliente, tipo, fecha prevista, motivo, producto, registro sanitario, **lote, vencimiento, cantidad**, guía/DUA, observaciones. **No crea stock.** Se muestra como "Por llegar".
   - Compra local: nace de la OC (el sistema prellena proveedor, producto, presentación, saldo, propietario Logissa). Una línea de OC puede dividirse en varias líneas de solicitud, una por lote.
   - Mercadería de cliente: hoy la prepara Sandra o Katia con la guía del cliente; con el portal, el cliente la crea y Sandra o Katia la autorizan.
   - Numeración **SI-AAAA-NNNNN** (por año). Mantiene su número toda su vida.
2. **Llegada y verificación:** la recepción **verifica** lo declarado ("Esto es lo que esperamos. Confirma lo que encontramos"); no se vuelve a escribir lote y vencimiento. Si todo coincide: una confirmación. Si no coincide: se muestra la diferencia ("Esperábamos 50 y encontramos 45") y se **actualiza la Solicitud** antes de seguir.
3. **La Solicitud es editable hasta el cierre del ingreso, siempre con historial** (campo, antes, después, quién, cuándo, motivo). Se conserva la **solicitud inicial** (lo anunciado) y la **final** (lo autorizado). Cambiar un lote declarado por otro es un ajuste explícito con motivo, no un rechazo. Toda diferencia entre inicial y final avisa a Sandra y a Katia.
4. **Acta de Recepción** (LS-FR.03.05): se genera **prellenada desde la Solicitud final**. Agrega lo propio de la recepción: cantidad establecida y recibida, bultos, paletas, verificaciones, tipo de conteo, vehículo, temperatura, horarios, responsables y firmas. Si el conteo definitivo vuelve a diferir, no se cierra: se ajusta la Solicitud (con historial) y se regenera.
5. **Invariante de un ingreso cerrado:** solicitud final = cantidad aceptada = acta (recibida) = suma de lotes = inventario creado. No es la cantidad de la OC ni la de la factura.
6. **Seis cantidades que no se mezclan:** cantidad_oc, solicitud inicial, solicitud final, factura, física confirmada e inventario.
7. **Qué ocurre después:** compra y cliente → Cuarentena → Evaluación Organoléptica → Aprobado o Bajas/Rechazados. **Devolución → Área de Devoluciones (estado «Devoluciones») → Evaluación Organoléptica → Aprobado o Bajas/Rechazados; nunca pasa por Cuarentena.**
8. Si llegan más unidades que el saldo de la OC, el WMS registra lo físico y alerta (EXCEDE_OC) a Katia y a Compras; **no lo resuelve solo**.

## Tipos de ingreso
| Tipo | Se origina en | Documentos | Nace en |
|---|---|---|---|
| Compra local | Solicitud prellenada desde la OC | Guía y factura (la factura vive en Compras) | Cuarentena (A-6 a A-9) |
| Devolución | Solicitud con la guía de devolución | **Factura o boleta original (obligatoria)** + formulario de devolución | **Área de Devoluciones**, estado «Devoluciones» |
| Ingreso de cliente | Solicitud con la guía del cliente | Guía | Cuarentena (A-6 a A-9) |
- Importación y traslado: fuera de alcance (aún no se importa).
- Una OC puede tener **varias solicitudes** (entregas parciales); cada solicitud es un ingreso distinto.
- Unidad: la misma de Compras (unidades). Las cajas master no se cuentan.

## Recepción (REC-01, REC-02)
1. **Recepción es un proceso, no un estado; el stock existe desde la llegada (Gerencia, 2026-11-27; migración 0070).** Al registrar la llegada se indica la posición de **Cuarentena prevista** (A-6 a A-9; por defecto la primera libre; editable hasta que el acta se emite). Al confirmar (verificar) cada línea recibida nace su saldo en la posición de **Recepción** elegida (A-1 a A-5, A-M1) con estado sanitario **Cuarentena** (Recepción admite solo Cuarentena, transitorio); esa es la entrada del Kardex, con la fecha de la recepción física. Corregir o quitar una línea antes de las firmas corrige ese saldo con una reversa vinculada. **El acta no se emite hasta tener las cuatro firmas** (transportista, responsable de conteo, Jefe de Almacén, DT); al emitirse, el stock pasa solo de Recepción a la Cuarentena prevista (movimiento interno referido al acta, sin verificación aparte; no es otra entrada del Kardex) y el ingreso se cierra solo (lotes, expediente, actas organolépticas, alertas): ya no existe el paso «Confirmar el ingreso». Si el acta se anula, la reversa devuelve a Recepción lo que siga en Cuarentena con estado Cuarentena; si DT ya decidió algún lote, la anulación se rechaza. Más de 24 horas en Recepción (`plazo_en_recepcion_horas`) avisa a DT y al Jefe de Almacén. El mapa y los reportes lo muestran «En recepción · A-3 · hace 5 h». La **devolución** no pasa por Recepción ni por Cuarentena: su stock nace al emitirse el acta, en el Área de Devoluciones.
1b. **Línea que no llega (no facturada, pendiente de llegada u otro):** Sandra (o quien recibe: auxiliar, Jefe de Almacén, Jefe de Transporte) baja la cantidad según la guía/factura o la **quita de la solicitud** con motivo (No facturado, Pendiente de llegada, Otro + texto) y fecha estimada opcional. La OC de Compras no se toca. Saldo pendiente de la línea de OC = pedido − (lo mayor entre lo recibido en Compras y lo cerrado en el WMS) − lo comprometido en otras solicitudes abiertas; una línea quitada no compromete nada.
1c. **Lotes de relleno:** en una línea activa no se aceptan «0», «-», «N/A», «S/L», «SL», «NA» ni vacío (dominio y base). Una línea quitada puede quedar sin lote.
2. Vencimiento: se registra la **fecha completa** que muestra el producto físico. Solo si el producto mismo muestra únicamente mes y año, se usa el último día del mes (y se conserva el texto original).
3. Temperatura (rango 15–25 °C) en el Acta de Recepción. Fuera de rango: se recibe y se alerta a Katia.
4. Registro sanitario vencido: alerta inmediata a Katia; el lote no puede aprobarse hasta que ella resuelva.
5. Solicitud de Ingreso: ver "Flujo de ingreso".
6. Acta de Recepción (LS-FR.03.05):
   - Numeración I-AAAAMM-correlativo.
   - Se genera y firma en el sistema. Firman Jefe de Almacén, DT y responsable de conteo con su usuario logueado.
   - El transportista firma en pantalla y se registran su nombre, DNI y placa.
   - Firmada es inmutable: solo se anula con motivo y se emite otra vinculada (el número anulado no se reutiliza).
7. Datos propios de la recepción física (no vienen de la Solicitud): bultos, paletas, placa y marca del vehículo, temperatura, tipo de conteo, hora de inicio y fin, verificaciones del producto.

## Evaluación organoléptica y aprobación
- Acta de Evaluación Organoléptica (LS-FR.55.02): una por producto y lote, también en devoluciones. La llena Sandra; Katia decide y firma en el WMS.
- **Gerencia, 27-nov-2026 (0071):** Sandra (asistente_dt) elabora el acta y la guarda como **«Borrador»** y luego la deja **«Lista para firma de DT»**, sin firmar. Sandra
  **propone** el destino (Aprobado, Devolución o Baja); **Katia decide el destino al firmar y lo puede cambiar** (`wms.firmar_acta_organoleptica`: Aprobado → Aprobado; Devolución o
  Baja → Bajas/Rechazados; el contenido firmado guarda el destino propuesto y el decidido). **Solo Dirección Técnica firma.**
- **Campos del acta (0071):** «N.° de guía/DAM» muestra la guía del proveedor de la solicitud (DAM si es importación); si falta, Sandra o Katia la escriben en el acta. La **OC va
  en su propio campo** (en el formato LS-FR.55.02, fila 9: «N° O/C»). Para Logissa nunca se dice «Propietario»: se muestra el **Proveedor** de la OC (en una devolución, el cliente
  que devuelve); solo si el stock es de un cliente de almacenamiento se muestra **«Cliente: [nombre]»**. El laboratorio/fabricante (el formato lo trae) y el registro sanitario
  con su vencimiento se muestran y, si faltan o hay que corregirlos, Sandra o Katia los editan ahí mismo (es la ficha del producto, con su historial).
- Muestra según la tabla LS-TB.02.02 (parámetro con código y vigencia; reemplaza techo(√n)+1): lotes de menos de 100 unidades y devoluciones, 100 %; simplificada 100–1.000 → 20, 1.001–10.000 → 30, 10.001–100.000 → 80, más de 100.000 → 150; normal (producto o proveedor nuevo) 50, 150, 300, 500; estricta (antecedentes de calidad que marca DT) 100 %. Vuelve completa a su caja: no descuenta stock.
- El acta firmada sustenta la decisión. No existe Acta de Liberación.
- Lo rechazado en Cuarentena nunca vuelve al proveedor.

## Estado sanitario (INV-03)
- Estados: Cuarentena, **Devoluciones** (solo devoluciones: espera su evaluación), Aprobado, Bajas/Rechazados.
- «Devoluciones» es el estado sanitario de lo devuelto mientras espera su evaluación (decisión de Sebas del 2026-10-08; el addendum pedía no crearlo y esa parte queda sustituida). Se mantienen separados origen, ubicación, flujo de calidad y estado sanitario; "no vendible" es todo lo que no está Aprobado.
- **Quién registra el cambio:** Katia, al firmar el Acta de Evaluación Organoléptica en el WMS, registra Aprobado o Bajas/Rechazados. Charlie (Jefe de Almacén) no ejecuta ese cambio; solo mueve físicamente (movimientos internos) cuando corresponde.
- Permitido:
  - Cuarentena → Aprobado
  - Cuarentena → Bajas/Rechazados
  - Devoluciones → Aprobado
  - Devoluciones → Bajas/Rechazados
  - Aprobado → Bajas/Rechazados (Katia + sustento)
- PROHIBIDO SIEMPRE: Aprobado → Cuarentena (y nada vuelve a Cuarentena ni a Devoluciones). Se valida en dominio y en base de datos.
- Estado, condición, ubicación, propietario y origen son datos distintos.
- VERDE/ÁMBAR: el modelo los soporta (solo con Aprobado); la interfaz se construye después.

## Zonas BPA y compatibilidad
Cada posición tiene tipo de área y propietario. El sistema bloquea combinaciones inválidas:
| Tipo de área | Estados admitidos |
|---|---|
| Recepción | Cuarentena, solo transitorio: lo llena la llegada y lo vacía el acta al emitirse (0070); no se mueve a mano ni recibe carga inicial |
| Cuarentena (compartida) | Cuarentena |
| Devoluciones (por propietario) | Devoluciones, solo con origen devolución |
| Aprobados (por propietario) | Aprobado |
| Bajas/Rechazados (por propietario) | Bajas/Rechazados |
| Contramuestra (por propietario) | Pendiente (solo importación) |
| Embalaje, Despacho | Fuera de alcance |
- Salir de Cuarentena hacia un rack: solo si está Aprobado con acta organoléptica firmada, y a una posición del mismo propietario.
- Rechazado: solo hacia Bajas/Rechazados del mismo propietario.

## Movimientos internos (INV-02)
**Ajuste de Sebas (2026-10-09), reemplaza lo anterior: solo DOS personas y sin autorización en el sistema.**
- **Ejecutado por:** quien crea el movimiento en el sistema y mueve físicamente la mercadería. Es **la misma persona**.
- **Verificado por:** otro auxiliar, el Jefe de Almacén o su reemplazo. **Nunca quien ejecutó** (D-15, en dominio, funciones y restricciones de la base; la regla es por persona, no por rol: ni siendo el Jefe verifica lo suyo).
- **Se elimina la autorización previa del Jefe:** la indicación es verbal y no se registra en el sistema. El flujo es **ejecutar → verificar**.
- **Verificación línea por línea.** Las líneas conformes se confirman (en un solo movimiento del libro); una línea con diferencia queda abierta y la resuelve el Jefe o su reemplazo, **por separado**. No se «cuadra» una cantidad.
- **El stock cambia solo al verificar cada línea.** Desde que se ejecuta, las unidades quedan **reservadas** para que nadie más las mueva. Un movimiento abierto reserva sus unidades pero **no bloquea la ubicación**; solo un conteo la bloquea.
- **Disponible para mover** = saldo − unidades reservadas por movimientos abiertos (incluidas las líneas de la misma operación). **Nunca stock negativo:** no se puede mover más que lo disponible.
- **Una operación, varias líneas;** cada línea con su producto, lote, propietario, origen, destino y cantidad. Origen y destino **por defecto** (opcionales) en la cabecera para el caso común; cualquier línea puede cambiarse a cualquier origen o destino. Al elegir el lote se autocompletan vencimiento, propietario y estado.
- **Destinos permitidos:** solo posiciones del propietario de esa línea, más las áreas compartidas, y compatibles con su estado sanitario. Se valida al elegir (con mensaje humano) y otra vez en la base de datos, por línea.
- **Referencia:** cada movimiento tiene un correlativo **MI-AAAA-NNNNN** que se reinicia cada año; se ve en la lista, el detalle, la búsqueda universal y la historia del lote (el Kardex del formato Farmacil lleva solo entradas y salidas, no movimientos internos).
- Anula el movimiento quien lo ejecutó o el Jefe, solo mientras nadie verificó ninguna línea.
- Se guarda: origen, destino, producto, lote, propietario, cantidad, motivo, ejecutor y verificador.
- Corrección = movimiento inverso vinculado al original. Mover no cambia el estado sanitario.

## Inventarios cíclicos (INV-05)
- **Implementado (Batch 3, 0007):** el Jefe programa conteos por ubicación (3 por semana, parámetro `conteos_por_semana`). El contador **no ve** el saldo del sistema (ni lo puede leer por la API). Una ubicación en conteo **no se mueve** hasta cerrarlo. Si hay diferencia, la **segunda persona** cuenta, también a ciegas; si dos conteos coinciden entre sí, se registra la **causa** y el Jefe **propone** un ajuste que **autoriza Dirección Técnica** (distinta de quien propone) y deja su sustento y su fila en el Kardex; sin explicación, se **escala** con evidencia. El conteo se cierra con fecha, alcance, quién contó, diferencia, causa y acción.
- **Kardex:** solo entradas y salidas (ingresos, carga inicial, ajustes y sus reversas), con saldo corrido y saldo inicial al comienzo del rango; los movimientos internos y cambios de estado van en la historia completa del lote.
- **Carga inicial (cambio de sistema, OS-7, D-110):** administración la sube (con vista previa fila por fila; **todo lote lleva código de lote y vencimiento**). El stock de Odoo entra **directo a su estado y ubicación** —Aprobados en su ubicación, Bajas en Bajas, Cuarentena en Cuarentena— **sin acta organoléptica**. El libro mayor y la historia del lote muestran el recorrido: *ingreso por carga inicial en Cuarentena → liberación (o baja) → ubicación final*; el Kardex cuenta solo el ingreso. **Dirección Técnica (Katia) valida con UNA sola confirmación**; ya no hay una decisión aparte sobre el estado del stock inicial (reemplaza a D-09). Un Aprobado exige el registro sanitario cargado y vigente.
- 3 por semana, programados **por rotación** (primero lo que hace más tiempo no se cuenta); una ubicación no se repite dentro de la semana; la ubicación con movimientos por verificar no se puede contar todavía. Un **conteo extra por incidencia** exige decir la incidencia y no cuenta entre los 3. (Implementado en Batch 3b, 0009.)
- Primer conteo ciego.
- Reconteo por otra persona solo si hay diferencia.
- Posición en pausa durante el conteo.
- Causa registrada.
- Ajuste solo con aprobación de Katia, con antes, después, motivo y evidencia.

## Revisión diaria (INV-04)
Recorrido con 4 focos: orden, limpieza, ubicaciones y situaciones anormales. Solo se registran pendientes, con responsable.
- **Implementado (Batch 3b, 0009):** lo hace el Jefe de Almacén o su reemplazo, una por día. No mueve stock, no decide estados y no es una inspección de calidad: todo traslado se hace con un Movimiento (INV-02). El **responsable es obligatorio** y debe ser alguien del equipo. Un foco con pendientes abiertos no queda «sin problemas»; la revisión no se cierra con focos sin revisar. Los pendientes siguen visibles en las revisiones siguientes hasta que su responsable (o el Jefe) los resuelve y el Jefe los verifica. Un pendiente que puede afectar producto avisa a Dirección Técnica.

## Expediente (REC-03)
- La OC (o el N° de acta, si no hay compra) agrupa los documentos.
- El WMS enlaza, no duplica.
- Faltantes con responsable y estado. Sandra cierra.

## Parámetros acordados (2026-10-08)
- **D-29 Kardex:** el código del formato es el parámetro configurable `kardex_codigo_formato` = «LS-FR-KDX (provisional)»; el PDF lo muestra como provisional. Ya no bloquea el Batch 3.
- **D-30 Vencimientos:** umbral de alerta de 90 días, configurable, y alerta también para un lote **ya vencido**. En el Batch 3 el reporte de vencimientos incluye vencidos y por vencer con tramos configurables.
- **D-28b «Aprobado · por trasladar»:** plazo de 24 h configurable antes de alertar.
- **D-11 / D-12 / D-13:** firma electrónica con el usuario registrado; el formato de recepción lleva DNI del transportista y «Ingreso de cliente»; la numeración organoléptica es O-AAAAMM-NNNN.
- **D-36:** el dueño de la cantidad física es el WMS; la copia manual a Compras es temporal (`integracion-wms-compras.md`).

## Salidas — núcleo de stock (S2)
- **Una sola cuenta de lo comprometido:** reservas activas, en tránsito o en staging más las líneas abiertas de «Mover». Disponible = saldo − comprometido; Mover y las salidas usan la misma cuenta.
- **FEFO (modo A, distribución y muestras de Logissa; D-76):** el pedido no trae lote. Se toma lo que haya del lote FEFO válido y se completa, automáticamente, con el siguiente lote FEFO válido, hasta cubrir la línea. Una línea puede tener varias asignaciones (una por lote y celda): cada una aparece con su ubicación en la orden de picking y la GRE muestra cada lote con su cantidad. Lote válido: no vencido, sin retención, fuera de conteo y, solo en distribución, con 60 días de vida útil como mínimo (`vida_util_minima_venta_dias`). Nunca se toma más de lo disponible (el disponible no queda negativo). Si ni sumando los lotes alcanza, no se reserva nada y se alerta de stock insuficiente al Jefe de Transporte antes del picking. El stock de Logissa nunca se considera vencido para muestras.
- **Lote indicado por el cliente (modo B): una línea, un lote** (si necesita dos lotes, usa dos líneas); se respeta el lote pedido; un lote vencido de cliente **ya no sale por una salida** (OS-6, D-99: va a Bajas y sale a destrucción desde Bajas); antes: pesquisa, destrucción o devolución con aprobación de la Dirección Técnica antes del picking.
- **El picking no toca el libro mayor.** La conformidad de otra persona (con `dar_conformidad`) registra el movimiento rack → staging; la salida confirma staging → fuera; el retorno nunca supera lo que salió.
- **Edición de la asignación (D-79, reemplaza D-77 (a) y D-78):** el Jefe de Almacén, el Jefe de Transporte y los auxiliares de almacén reemplazan, agregan o quitan lotes y redistribuyen cantidades de una línea de venta antes del picking (suma = cantidad de la línea). Sin motivo obligatorio ni regla de «vencer después»; el aviso de lote que vence antes no bloquea. Queda, sin pedir nada al usuario, la asignación FEFO original, la anterior, la final, quién y cuándo (motivo opcional). Reporte «Cambios a FEFO»: cuántas veces y por quién se eligió un lote distinto al FEFO, por periodo. El reemplazo en picking se propone por lote.
- Idempotencia por token en cada paso; el Kardex incluye SALIDA y RETORNO.

## Orden de Salida — ajustes de Dirección Técnica (2026-10-17)
El detalle completo está en `respuestas-dt-2026-10.md`. Lo que ya rige (OS-1):
- **Áreas habilitadas:** Recepción, Cuarentena, Aprobados, Contramuestra, Bajas, Devoluciones y Despacho. «Pendiente de conformidad», «Observado», «Retorno reservado» y «Embalaje» se retiran; la mesa K-M2 es parte de Despacho. El picking solo sale de Aprobados; la conformidad deja el stock en Despacho y la salida sale de Despacho.
- **Reserva:** un estado del lote (no un área). El lote sigue Aprobado pero no se asigna ni se pickea. La aplican y la quitan el Jefe de Transporte y Dirección Técnica, con motivo; la historia no se borra.
- **Contramuestra:** solo cuando Logissa es titular del registro sanitario o del certificado de registro (fabricación por encargo, cada lote nuevo). Hoy no aplica a Logissa.
- **Permisos:** Jefe de Almacén y Jefe de Transporte tienen todos los permisos del auxiliar. Kardex: código controlado LS-FR.41.
- **Orden de Salida (OS-2):** `OS-AAAA-NNNNN`, se imprime. Se indica quién picó; la conformidad de **toda la orden** la da otra persona en una tabla (por línea: otro lote, menos cantidad, no encontrado) con el número de bultos; el stock pasa a Despacho. Lima no embala; provincia sí. La ruta se asigna antes que la guía.

## Bajas, vencidos y salidas sin venta (OS-6, 2026-10-17)
- **Dar de baja es un proceso con documento** (D-96): se solicita, Dirección Técnica autoriza y el WMS emite la **Orden de Baja LS-FR.56.01** (PDF con N.° `BJ-AAAA-NNNNN`, fecha, solicitante, y por línea producto, presentación, registro sanitario, lote, vencimiento, cantidad y motivo, con V°/B°). Una Orden emitida no se edita: se anula con motivo y se reemite.
- **Sustento por motivo** (D-97): vencido → la fecha (el sistema propone, DT confirma); deterioro o daño → evaluación tipo acta organoléptica no conforme; alerta o retiro de DIGEMID → la alerta adjunta; observación del proveedor o fabricante → su comunicación adjunta. Sin sustento no se autoriza (aplicación y base).
- **Autorizar** cambia el estado a Bajas/Rechazados en el mismo lugar (un cambio de estado no se revierte); el traslado físico se registra por Movimientos y otra persona lo verifica (D-98).
- **Vencidos** (D-99): no salen por ninguna salida; van a Bajas. Los de clientes de almacenamiento salen a **destrucción cuando el cliente lo indica, solo desde Bajas**; nunca se devuelven ni se venden vencidos. La pesquisa DIGEMID nunca es de vencidos.
- **Devolución al proveedor** (D-100): stock de Logissa, salida normal, solo antes del vencimiento y según la **política de canje (PENDIENTE de Katia, parámetros configurables)**.
- **Salida tipo B** (D-101): motivos venta, pesquisa DIGEMID, muestra y destrucción; no emite guía del WMS (usa la GRE del cliente).

## Integridad
Ningún registro se oculta ni se borra. Toda corrección deja historia (usuario, fecha, motivo).

## Pendientes para Katia (no implementar hasta su respuesta)
1. **(Prioridad)** Compra a Diphasac de stock ya guardado: ¿nace en Cuarentena (supuesto actual) o conserva Aprobado?
2. Destino físico y documental de lo rechazado en Cuarentena y de las devoluciones no conformes.
3. Bloqueo temporal (hold) de un lote Aprobado.
4. Documentos obligatorios por tipo de Baja/Rechazo.
5. Naturaleza de Contramuestra (solo importaciones).
6. Confirmar muestreo techo(√unidades) + 1.
7. Acondicionamiento en la ubicación "Calidad" de Odoo: formalizarlo (ÁMBAR) o eliminarlo. No se migra.

## Guía de remisión y anulación (OS-3)
- La guía de pedidos (tipo A) se **emite con Nubefact** desde la Orden de Salida conformada y **con la ruta ya asignada**; se completa sola y el Jefe de Transporte confirma fecha de inicio y peso bruto (12 kg). Si SUNAT rechaza, no se registra. Una guía **nunca se edita ni se borra**.
- **Tipo B no genera guía**: se despacha con la GRE que sube el cliente.
- **Anulación** (solo Jefe de Transporte, con motivo): caso 1 datos del traslado, caso 2 contenido (la Orden vuelve a conformidad y el stock regresa al rack), caso 3 después de la salida (retorno como devolución y nueva Orden). Sin guía vigente la orden no se carga ni sale. El WMS avisa a Pedidos y **no toca la factura**.
- Las reglas de baja ante SUNAT están **pendientes** de Contabilidad y Nubefact. Nada se emite en producción sin aprobación de Sebas. Ver `docs/wms/nubefact.md` y `docs/wms/contrato-pedidos-guia.md`.
## OS-5 — retornos, liberación y muestreo (migración 0025, sin aplicar)
- **Retornos:** todo lo que salió y vuelve (rechazado o no entregado) entra como recepción tipo devolución: Devoluciones, acta de recepción y acta organoléptica al 100 %, y Aprobado o Bajas. Nunca vuelve más de lo que salió, por lote. Reprogramar = nueva Orden de Salida.
- **Liberación (LS-POE.04.05):** productos de Logissa, Sandra evalúa y Katia dictamina; observación reversible = sigue en Cuarentena. Productos de clientes: libera el DT del cliente; Sandra o Katia registran su dictamen con el documento y confirman el cambio de estado. Rol «DT de cliente» apagado hasta SEC1. Reemplaza el LS-FR.04.
- **Muestreo:** tabla LS-TB.02.02 como parámetro (ver arriba). Decisiones D-93 a D-96.

## Vistas del cliente de almacenamiento (B3, regla acordada el 27-nov-2026, sin construir)
- El cliente de almacenamiento ve en su stock **solo lo Aprobado y ubicado en su área de Aprobados**.
- Lo «Aprobado · por trasladar» (todavía en Cuarentena o Recepción) aparece **solo como informativo** y **no se puede ordenar**.
- Se aplica cuando se construyan las vistas de cliente (B3, con SEC1 en producción, D-68).

## Maestro de transportistas de proveedores (migración 0072, sin aplicar)
- **Qué guarda:** la empresa de transporte (razón social, RUC de 11 dígitos, contacto), sus vehículos (placa y marca), sus conductores (nombre, DNI de 8 dígitos y licencia) y los proveedores de Compras a los que suele atender (por RUC). Nada se borra: se desactiva. Una placa no se repite dentro de una empresa (se compara sin guiones ni espacios) y un DNI tampoco.
- **Quién lo llena:** el Jefe de Transporte (y el Administrador, que cuenta como él). Lo lee todo el personal; el conductor y el usuario de cliente no.
- **En el acta de recepción:** quien registra la firma del transportista elige la empresa (primero las que atienden al proveedor de la solicitud), el vehículo y el conductor, y se autocompletan nombre, DNI y placa. Si falta el vehículo, el conductor o la empresa, lo agrega ahí mismo y queda en el maestro (solo agrega: no edita ni desactiva); una empresa nueva queda asociada al proveedor de la solicitud. Solo se puede mientras el acta no tenga la firma del transportista.
- **La firma no cambia:** se dibuja cada vez, en el mismo orden (transportista → responsable de conteo → Jefe de Almacén → Dirección Técnica). Junto con la firma queda anotado de qué empresa, vehículo y conductor del maestro salió (inmutable, como la firma). Si se cambia a mano el DNI o la placa, esa elección se suelta: lo anotado siempre coincide con lo firmado. Se puede seguir firmando con los datos escritos a mano.

## Traslado a Aprobados y firma guardada (Gerencia, 28-nov-2026; migración 0073, sin aplicar)
- **Traslado:** cuando Dirección Técnica aprueba un lote nace la tarea «Mover a su ubicación definitiva» (una por lote). El Jefe de Almacén recibe el aviso al instante; jefes y auxiliares la ven en «Mis tareas»; a las 24 h el Jefe recibe el recordatorio (D-28b). La pantalla Mover se abre con todo precargado y un destino sugerido en Aprobados del mismo propietario (donde ya está ese lote; si no, ese producto; si no, la primera libre), que se puede cambiar. La ejecuta cualquier auxiliar o jefe y la verifica otra persona; se cierra cuando lo movido se verifica. Mientras tanto se muestra «Aprobado · por trasladar» y no se asigna ni se pica.
- **Firma guardada:** responsable de conteo, Jefe de Almacén y Dirección Técnica firman en la misma pantalla. La primera vez dibujan su firma y queda en su perfil; después la aplican con un clic («Firmar como [nombre]», con confirmación) y la pueden reemplazar. Solo la aplica su dueño con su sesión; queda usuario, hora, huella del documento y huella de la firma. El transportista dibuja cada vez.
- **Inicio:** «Faltan tus firmas» lista, para cada persona, las actas donde le toca por su rol (y para DT, las organolépticas «Lista para firma de DT»), con enlace directo y de la más antigua a la más nueva. Para DT es lo primero de Inicio.
