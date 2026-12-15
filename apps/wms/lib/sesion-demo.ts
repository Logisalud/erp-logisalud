import type { Rol } from '@/domain/tipos'
import { ETIQUETA_ROL } from '@/domain/permisos'

/** Cookie de la "sesión" de demostración: solo guarda qué persona de prueba se está probando. */
export const COOKIE_ROL_DEMO = 'wms_demo_rol'

/**
 * Una persona de prueba: un usuario puede tener varios roles y su CARGO se muestra aparte de sus permisos (D-81).
 * La clave de las personas que ya existían es el nombre de su rol (así siguen sus ids `demo:<clave>`).
 */
export interface PersonaDemo {
  clave: string
  nombre: string
  cargo: string
  roles: Rol[]
  descripcion: string
}

export const PERSONAS_DEMO: PersonaDemo[] = [
  { clave: 'direccion_tecnica', nombre: 'Dirección Técnica (demo)', cargo: 'Dirección Técnica', roles: ['direccion_tecnica'], descripcion: 'Valida productos y decide los estados sanitarios.' },
  { clave: 'asistente_dt', nombre: 'Asistente de Dirección Técnica (demo)', cargo: 'Asistente de Dirección Técnica', roles: ['asistente_dt', 'conformidad_despacho'], descripcion: 'Como Sandra: da de alta productos, carga su registro sanitario y da la conformidad de los despachos (rol Conformidad de despacho).' },
  { clave: 'jefe_almacen', nombre: 'Jefe de Almacén (demo)', cargo: 'Jefe de Almacén', roles: ['jefe_almacen', 'jefe_transporte'], descripcion: 'Como Charlie: ve el almacén, mueve, verifica y también planifica las salidas (roles Jefe de Almacén y Jefe de Transporte).' },
  { clave: 'jefe_transporte', nombre: 'Jefe de Transporte (demo)', cargo: 'Jefe de Transporte', roles: ['jefe_transporte', 'jefe_almacen'], descripcion: 'Como Roberto: planifica las salidas y la bandeja de pedidos, y también opera el almacén (roles Jefe de Transporte y Jefe de Almacén).' },
  { clave: 'reemplazante_jefe', nombre: 'Reemplazante del Jefe (demo)', cargo: 'Reemplazante del Jefe de Almacén', roles: ['jefe_almacen'], descripcion: 'Como Jasury: rol Jefe de Almacén con todos sus permisos. Sirve para probar que nadie verifica lo que hizo otra persona con el mismo rol.' },
  { clave: 'auxiliar', nombre: 'Auxiliar de almacén (demo)', cargo: 'Auxiliar de almacén', roles: ['auxiliar'], descripcion: 'Prepara, mueve y cuenta; consulta ubicaciones y stock desde el celular.' },
  { clave: 'autoriza_salidas_sin_venta', nombre: 'Autoriza salidas sin venta (demo)', cargo: 'Autoriza salidas sin venta', roles: ['autoriza_salidas_sin_venta'], descripcion: 'Autoriza las muestras de Logissa: es el único rol que puede crear una salida de muestra.' },
  { clave: 'admin_wms', nombre: 'Sebastián (Administrador, demo)', cargo: 'Administrador', roles: ['admin_wms'], descripcion: 'Como Sebastián o Andrés: todo lo operativo y la configuración (usuarios, roles, parámetros, maestros, documentos), incluida la firma de actas como Jefe de Almacén. No firma decisiones sanitarias: aprobar, dar de baja, autorizar ajustes y validar productos son solo de Dirección Técnica.' },
  { clave: 'conductor', nombre: 'Luis Quispe (conductor, demo)', cargo: 'Conductor', roles: ['conductor'], descripcion: 'Ve sus rutas del día en el celular y marca llegué, entregado, no entregado, rechazado e incidencia.' },
  { clave: 'auxiliar_transporte', nombre: 'Ana Ríos (auxiliar de transporte, demo)', cargo: 'Auxiliar de transporte', roles: ['auxiliar_transporte'], descripcion: 'Va en la ruta con el conductor y marca las entregas desde el celular.' },
  { clave: 'facturacion', nombre: 'Facturación (demo)', cargo: 'Facturación', roles: ['facturacion'], descripcion: 'Como Arlette o Marycielo: factura cada orden desde su pre-guía con los precios del pedido y crea las notas de crédito.' },
  { clave: 'gestor_devoluciones', nombre: 'Marycielo (gestora de devoluciones, demo)', cargo: 'Gestora de devoluciones', roles: ['gestor_devoluciones'], descripcion: 'Abre los casos de devolución (rechazo en la entrega o recojo posterior), decide las excepciones, cuenta lo que vuelve y da de baja la guía en un rechazo total.' },
  { clave: 'aprobador_devoluciones', nombre: 'Natalia (aprueba devoluciones, demo)', cargo: 'Aprueba devoluciones', roles: ['aprobador_devoluciones'], descripcion: 'Ve todos los casos de devolución y aprueba o rechaza, con motivo, los que la matriz manda a excepción.' },
  { clave: 'auditoria_lectura', nombre: 'Auditoría (demo)', cargo: 'Auditoría', roles: ['auditoria_lectura'], descripcion: 'Lee la auditoría: quién, qué, cuándo y por qué.' },
]

export function personaDemoDesdeCookie(valor: string | undefined): PersonaDemo | null {
  return PERSONAS_DEMO.find((p) => p.clave === valor) ?? null
}

/** Nombre de una persona de demostración a partir de su id (`demo:<clave>`); cualquier otro id se devuelve tal cual. */
export function nombrePersonaDemo(id: string): string {
  if (!id.startsWith('demo:')) return id
  const clave = id.slice(5)
  return PERSONAS_DEMO.find((p) => p.clave === clave)?.nombre ?? `${ETIQUETA_ROL[clave as Rol] ?? clave} (demo)`
}
