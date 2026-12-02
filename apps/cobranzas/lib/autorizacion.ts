/**
 * Quién puede hacer qué en Cobranzas.
 *
 * Las listas viven acá, no repetidas en cada Route Handler: si mañana
 * Contabilidad deja de poder borrar, se cambia en un solo lugar y no queda
 * una ruta con la lista vieja.
 *
 * `admin` no aparece en ninguna lista porque `exigirArea()` ya la deja pasar
 * siempre — repetirla acá invitaría a olvidarla en la próxima lista.
 *
 * Criterio (ver docs/autorizacion-cobranzas.md):
 *
 * - LECTURA incluye gerencia: mira la cartera, no la toca.
 * - ESCRITURA la saca: gerencia no registra pagos ni edita letras.
 * - IMPORTACION es más chica todavía — un importador reescribe cientos de
 *   filas de documentos o de cartera de una sola vez; tesorería registra
 *   pagos uno por uno, no hace cargas masivas.
 * - BORRADO era solo admin (ago-2026) y desde nov-2026 incluye tesorería:
 *   ver el comentario de la constante.
 */

export const AREAS_LECTURA = ['contabilidad', 'tesoreria', 'gerencia'] as const

export const AREAS_ESCRITURA = ['contabilidad', 'tesoreria'] as const

export const AREAS_IMPORTACION = ['contabilidad'] as const

/**
 * Subir el extracto del banco (.xlsx del BCP) para conciliar.
 *
 * Estaba en `AREAS_IMPORTACION`, y ahí el criterio no le calzaba. Ese
 * criterio dice: «un importador reescribe cientos de filas de documentos o
 * de cartera de una sola vez». El extracto NO hace eso — solo escribe
 * `movimientos_banco_import`, que son las filas del banco tal como
 * vinieron. No toca `documentos`, ni `clientes`, ni `pagos`, ni ningún
 * saldo. Si el archivo viene mal, lo que queda mal son los movimientos a
 * conciliar, no la cartera.
 *
 * Y es la materia prima del trabajo diario de tesorería: conciliar sin
 * poder subir el extracto es la mitad de la tarea. Tenerlo que pedir todos
 * los días convierte el trabajo propio en un trámite — el mismo argumento
 * que amplió `AREAS_BORRADO` en nov-2026.
 *
 * Los importadores pesados (documentos de Nubefact y cartera) siguen en
 * `AREAS_IMPORTACION`, solo contabilidad: esos sí reescriben la cartera.
 *
 * Pedido del usuario (2026-12-02): Milagritos Minaya, hoy la única persona
 * de tesorería, no podía subir el extracto.
 */
export const AREAS_EXTRACTO_BANCARIO = ['contabilidad', 'tesoreria'] as const

/**
 * Borrar: admin y tesorería (nov-2026).
 *
 * Cubre borrar un PAGO o una LETRA y anular un canje o un ingreso de
 * factoring. Las cuatro cosas le devuelven saldo pendiente a una factura —
 * el ingreso de factoring, a varias de una vez.
 *
 * Hasta ago-2026 era solo admin, con un argumento bueno: "un pago mal
 * cargado se corrige con PATCH; borrarlo lo saca del historial". Lo que
 * cambió no es el argumento sino quién hace el trabajo: tesorería carga los
 * pagos, los canjes y los ingresos todo el día, así que es quien produce
 * los duplicados y quien los detecta. Tenerlos que pedir por WhatsApp a un
 * admin convierte un error de tipeo en un trámite, y mientras tanto la
 * factura figura pagada de más. Decisión explícita del usuario
 * (2026-11-25), tomada sabiendo que esto incluye letras y factoring.
 *
 * La objeción del historial se resolvió donde más dolía: borrar un pago
 * deja la fila completa en `public.pagos_eliminados`, con quién lo borró y
 * cuándo. Lo que NO se amplió es `AREAS_INCOBRABLE`, que sigue en admin.
 */
export const AREAS_BORRADO = ['tesoreria'] as const

/**
 * Asignación de cartera y links de vendedor (grupo F).
 *
 * La propuesta original (docs/autorizacion-cobranzas.md) dejaba esto en
 * `gerencia` solamente: es una decisión comercial, no contable. Se amplió a
 * tesorería acá porque hoy no hay ningún registro de quién usa estas dos
 * pantallas (no hay login desde antes de este cambio, y nadie audita
 * accesos), así que no hay forma de confirmar si Milagritos las usa antes de
 * aplicar el guard. Incluirla es el lado seguro: nadie de los 4 perfiles
 * reales pierde nada hoy. Si más adelante se confirma que tesorería no lo
 * necesita, sacarla es un cambio de una línea acá, no un guard nuevo.
 */
export const AREAS_ASIGNACION = ['gerencia', 'tesoreria'] as const

/**
 * Dar de baja una factura por incobrable (y revertirla).
 *
 * Solo admin, igual que el borrado y por la misma razón: sacar S/ 12.000 de
 * la cartera con un clic no puede estar al alcance de cualquiera. El resto
 * de las áreas la ve marcada —con su motivo— pero no puede marcarla.
 */
export const AREAS_INCOBRABLE = [] as const
