# Guion de pruebas — Devoluciones DEV-01 (fases A y B)

Para probar en la Preview (modo demostración) o en el piloto, paso a paso y por persona. En la demo entras desde
`/wms/login` con la tarjeta de cada persona; las órdenes de ejemplo (`TTT1-00090001`, `TTT1-00090002`, `TTT1-00090003`) y los
casos que salen de ellas llevan la marca «Ejemplo» y no cuentan en el reporte.

Nada sale por correo ni por WhatsApp: los avisos llegan a la bandeja interna (**Control › Avisos de devoluciones**) y los mensajes
para el cliente se copian con un botón. Consultas del cliente: devoluciones@logisalud.com.

| Persona | En la demo | Qué hace |
|---|---|---|
| Marycielo | «Marycielo (gestora de devoluciones)» | Abre los casos, genera el enlace de provincia, programa el recojo, anota los hitos de Green, registra el cambio mano a mano y la baja de guía. **No cuenta:** desde la 0092 cuenta el almacén (Charlie, Christians o un auxiliar) en el acta de recepción de la solicitud de ingreso del caso. |
| Roberto | (mismo rol `gestor_devoluciones`) | Lo mismo que Marycielo; sirve como segunda persona para verificar el conteo. |
| Arlette | «Facturación» | Recibe el aviso del conteo verificado y registra la nota de crédito. |
| Natalia | «Natalia (aprueba devoluciones)» | Aprueba o rechaza (con motivo) lo que la matriz manda a excepción. |
| Sandra | «Asistente de DT» | Elabora el formato LS-POE.57.01 y hace el acta organoléptica al 100 % (lo sanitario no cambia). |
| Katia | «Dirección Técnica» | Firma el formato y el acta; confirma el código del documento (hoy «por confirmar con Katia»). |

---

## 1. Rechazo en la entrega que se aprueba solo (Marycielo)

1. Entra como Marycielo y ve a **Devoluciones › Registrar devolución › Volvió en el camión**.
2. Busca `TTT1-00090001` y elige la orden. Verás el botón **Formato de devolución prellenado (PDF)**: ábrelo y revisa que salga el
   cliente, la guía y los productos con lote y vencimiento, con la cantidad y el motivo en blanco (los llena el chofer con el cliente).
   Revisa el encabezado: Cód. POE, Cód. Formato y «Fecha de vigencia: Desde 01.09.2026 hasta 01.09.2028»; 12 filas por hoja.
3. En el primer producto escribe **2** y el motivo **Error de despacho**. Antes de guardar se ve «Se aprueba sola».
4. Pulsa **Registrar el rechazo**: «Caso DEV-… creado. La matriz lo aprobó sola».
5. Abre el caso: estado **Aprobado**, «Qué sigue: Contar en el Área de Devoluciones». El botón **Formato de devolución (PDF)** trae
   ahora la cantidad y el motivo («Vencido» se imprime «6 Otros (vencido)»).

## 2. Excepción «Fuera de 72 h» y recojo en Lima (Marycielo y Natalia)

1. Como Marycielo, **Nuevo caso**, busca `TTT1-00090002` (entregado hace 5 días). Devuelve **3** por **Error de pedido**.
   La matriz dice «Va a excepción» con la regla **Plazo: Fuera de 72 h**. Abre el caso.
2. Entra como **Natalia**. En **Avisos de devoluciones** está «Devolución DEV-… espera tu aprobación: Fuera de 72 h».
3. Abre el caso y pulsa **Aprobar** (para rechazar tienes que escribir el motivo).
4. Vuelve como Marycielo y abre el caso: «Programar el recojo». Elige la fecha (de hoy en adelante) y pulsa **Programar el recojo**.
   Si el cliente cambia el día, usa **Reprogramar el recojo**.
5. Cuando la mercadería se retire, pulsa **Registrar el retiro** (la fecha no puede ser futura). Recién ahí el caso pasa a
   «Contar en el Área de Devoluciones» y aparece en **Recepción de devoluciones**.

## 3. Conteo y verificación por otra persona; aviso a Arlette

1. Como el auxiliar de almacén (casos abiertos antes de la 0092), ve a **Recepción de devoluciones** desde la ficha del caso y elige el caso de la prueba 1 (o uno nuevo).
2. Cuenta por línea: cantidad recibida y estado exterior. Pulsa **Registrar el conteo**. Verás «Tú hiciste este conteo: lo verifica otra persona».
3. Entra como **Roberto** (en la demo, como **Auxiliar de almacén**) y abre el mismo caso en Recepción: pulsa **Verificar el conteo**.
4. Entra como **Arlette** (Facturación): en **Avisos de devoluciones** está «conteo verificado. Ya puedes emitir la nota de crédito por lo recibido».
5. En **Notas de crédito por emitir**, Arlette anota serie-número, fecha y fecha de envío. Con el envío se cierra lo comercial.
6. Si pasan más de **2 días hábiles** desde la verificación sin enviar la nota, al abrir la lista de casos se avisa una vez a Natalia y
   a Marycielo («Nota demorada») y el caso lleva la marca **Nota demorada**.

## 4. Provincia: el cliente llena el enlace en su celular (Marycielo y el cliente)

1. Como Marycielo, **Nuevo caso**, busca `TTT1-00090001`, marca **Provincia** y deja marcado «El cliente llena el enlace».
   Pulsa **Abrir el caso y esperar al cliente**.
2. En el caso («Esperando al cliente») pulsa **Generar el enlace**. Se muestra **una sola vez**: usa **Copiar enlace** o
   **Copiar mensaje** (trae el enlace, la fecha en que vence —7 días— y devoluciones@logisalud.com). Si el cliente lo pierde, genera
   uno nuevo: el anterior deja de servir.
3. En un celular (sin sesión), abre el enlace. Escribe un RUC equivocado: responde «No encontramos una devolución con esos datos, o el
   enlace ya venció» (lo mismo que un enlace vencido). Tras 5 intentos fallidos pide esperar unos minutos.
4. Escribe el RUC correcto (`20100000029`). Marca la cantidad de lo que devuelves (no más de lo recibido); revisa el lote y el
   vencimiento (con calendario), elige el motivo, deja tu nombre y celular (9 dígitos), la dirección, el distrito y la provincia del
   recojo, acepta las condiciones y pulsa **Enviar mi devolución**.
5. De vuelta en el WMS, el caso está **Aprobado** (o **Por aprobar** si fue a excepción) con el contacto y la dirección; a Marycielo
   le llegó «el cliente llenó el enlace».
6. Hitos de Green, en orden, con fecha y N.° de ticket: **Solicitud a Green → Recojo en el cliente → Llegada a la agencia de Lima →
   Entrega en Lurín**. Sin la entrega en Lurín no se cuenta. La ficha muestra el plazo de Green y el interno por separado.

## 5. Rechazo total y baja de guía (Marycielo)

1. **Rechazo en la entrega**, `TTT1-00090003`: rechaza las **4** unidades por **Producto deteriorado**. Se avisa «Rechazo total».
2. Guarda y abre el caso: «Dar de baja la guía». Da de baja la guía en el panel de Nubefact (el WMS no lo hace) y anota la fecha
   (no futura) con **Registrar la baja**. Recién entonces se cuenta.

## 6. Canje (Marycielo y Natalia)

1. Abre un caso con resolución **Canje**: siempre va a excepción; Natalia lo aprueba.
2. Se cuenta y otra persona verifica: el aviso le llega a Marycielo (no a Facturación).
3. En el caso, **Registrar el canje**: producto recogido, producto entregado y su documento. Lo comercial se cierra sin nota de crédito.

## 7. Calidad y formato (Sandra y Katia)

1. Sandra revisa el **Formato de devolución (PDF)** de un caso: datos del cliente, guía, factura, 12 líneas por hoja (si hay más,
   continúa en otra hoja), leyenda de motivos y las firmas «FIRMA TRANSPORTE» y «FIRMA Y SELLO DE CLIENTE». Al pie:
   «Elaborado por: Sandra · Aprobado por: Katia».
2. Katia confirma el código del documento (el parámetro `devolucion_formato_codigo` está «por confirmar con Katia»).
3. Lo sanitario sigue igual: acta organoléptica al 100 % de Sandra, firma de Katia y «Mover a su ubicación definitiva».

## 8. Reporte (Natalia o cualquiera que vea devoluciones)

En **Reportes › Indicadores**, sección **Devoluciones** (del periodo elegido, sin los «Ejemplo»): casos por estado y por motivo,
aprobados por la matriz y excepciones (aprobadas, rechazadas, por aprobar), «Fuera de 72 h», días del conteo verificado a la nota de
crédito, días de recojo en Lima y provincia, y notas demoradas. Sin metas ni semáforos.
