import type { Accion, Rol } from './tipos'

export const ETIQUETA_ROL: Record<Rol, string> = {
  direccion_tecnica: 'Dirección Técnica',
  asistente_dt: 'Asistente de Dirección Técnica',
  jefe_almacen: 'Jefe de Almacén',
  auxiliar: 'Auxiliar de almacén',
  auditoria_lectura: 'Auditoría (solo lectura)',
  admin_wms: 'Administrador',
  jefe_transporte: 'Jefe de Transporte',
  conductor: 'Conductor',
  auxiliar_transporte: 'Auxiliar de transporte',
  conformidad_despacho: 'Conformidad de despacho',
  autoriza_salidas_sin_venta: 'Autoriza salidas sin venta',
  usuario_cliente: 'Usuario de cliente',
  dt_cliente: 'DT de cliente',
  facturacion: 'Facturación',
  gestor_devoluciones: 'Gestor de devoluciones',
  aprobador_devoluciones: 'Aprueba devoluciones',
}

/** Espejo de wms.permisos_rol (la base de datos es la que manda; esto solo oculta botones). */
const PERMISOS_AUXILIAR: readonly Accion[] = ['ver', 'ejecutar', 'verificar', 'cambiar_lote_asignado', 'embalar', 'cargar_ruta', 'dar_conformidad']
/** Los jefes tienen TODO lo del auxiliar (DT, 2026-10-17) además de lo suyo. */
const conAuxiliar = (...propias: Accion[]): readonly Accion[] => [...new Set<Accion>([...PERMISOS_AUXILIAR, ...propias])]

const PERMISOS: Record<Rol, readonly Accion[]> = {
  direccion_tecnica: ['inspeccion_unidad', 'ver', 'aprobar', 'ajustar', 'verificar', 'exportar', 'auditar', 'gestionar_documentos_regulatorios', 'imprimir_paquete_documental', 'registrar_documentacion', 'reservar_lote', 'solicitar_baja', 'autorizar_baja', 'registrar_ls_fr', 'originar_retorno', 'registrar_dictamen_cliente', 'marcar_antecedentes_calidad'],
  asistente_dt: ['ver', 'ejecutar', 'exportar', 'registrar_documentacion', 'solicitar_baja', 'registrar_ls_fr', 'originar_retorno', 'registrar_dictamen_cliente'],
  jefe_almacen: conAuxiliar('exportar', 'preparar_salidas', 'solicitar_baja', 'registrar_ls_fr', 'originar_retorno', 'entregar_al_transportista_cliente'),
  auxiliar: PERMISOS_AUXILIAR,
  auditoria_lectura: ['ver', 'exportar', 'auditar'],
  // D-194/D-196: el Administrador (Sebastián y Andrés) tiene todo lo operativo y la configuración, también los documentos regulatorios. NO tiene las decisiones sanitarias
  // (aprobar, ajustar, autorizar_baja, registrar_dictamen_cliente, marcar_antecedentes_calidad, liberar_stock_propietario, validar producto): esas son solo de Dirección Técnica.
  admin_wms: ['inspeccion_unidad', 'ver', 'ejecutar', 'verificar', 'configurar', 'exportar', 'auditar', 'dar_conformidad', 'cambiar_lote_asignado', 'imprimir_paquete_documental', 'autorizar_salida_sin_venta',
    'preparar_salidas', 'confirmar_salida', 'planificar_ruta', 'registrar_documentacion', 'embalar', 'cargar_ruta', 'liberar_unidad', 'reservar_lote', 'anular_guia',
    'solicitar_baja', 'cerrar_ruta', 'registrar_ls_fr', 'originar_retorno', 'crear_orden_venta_manual', 'entregar_al_transportista_cliente', 'gestionar_documentos_regulatorios', 'facturar', 'gestionar_devoluciones', 'aprobar_devoluciones', 'registrar_nota_devolucion'],
  jefe_transporte: conAuxiliar('inspeccion_unidad', 'imprimir_paquete_documental', 'preparar_salidas', 'confirmar_salida', 'registrar_documentacion', 'liberar_unidad', 'reservar_lote', 'anular_guia', 'cerrar_ruta', 'registrar_ls_fr', 'originar_retorno', 'crear_orden_venta_manual', 'entregar_al_transportista_cliente'),
  conductor: ['mis_rutas', 'inspeccion_unidad'], // «Mis rutas» (S9 y S10): solo lo suyo, por funciones que reconocen a la persona; no lee el inventario
  auxiliar_transporte: ['mis_rutas', 'inspeccion_unidad'],
  conformidad_despacho: ['ver', 'dar_conformidad'],
  autoriza_salidas_sin_venta: ['ver', 'autorizar_salida_sin_venta'],
  usuario_cliente: [], // lo suyo (crear órdenes de salida) llega en B2, con validación de propietario en la base
  // OS-5: un único permiso —liberar o rechazar el stock de SU propietario—. DESHABILITADO hasta SEC1: la base no deja crear la cuenta mientras el interruptor
  // `acceso_clientes_habilitado` esté apagado, y no es personal (no lee el inventario).
  dt_cliente: ['liberar_stock_propietario'],
  // 0085: Facturación (Arlette y Marycielo) arma y emite la factura y la nota de crédito desde la pre-guía; lee, no mueve stock
  facturacion: ['ver', 'facturar', 'registrar_nota_devolucion'],
  // DEV-01 (0086): Marycielo, Roberto y Arlette (mismos poderes) gestionan los casos; Natalia ve y aprueba todo. Ninguno decide lo sanitario (sigue en Dirección Técnica).
  gestor_devoluciones: ['ver', 'gestionar_devoluciones'],
  aprobador_devoluciones: ['ver', 'aprobar_devoluciones'],
}

/**
 * Roles que cuentan como personal (espejo de wms.es_usuario(): lista cerrada). El usuario de cliente y los roles de campo
 * (conductor, auxiliar de transporte) NO leen el inventario; sus pantallas y políticas llegan en B3 y S9.
 */
export const ROLES_DE_PERSONAL: readonly Rol[] = [
  'direccion_tecnica', 'asistente_dt', 'jefe_almacen', 'auxiliar', 'auditoria_lectura', 'admin_wms',
  'jefe_transporte', 'conformidad_despacho', 'autoriza_salidas_sin_venta', 'facturacion',
  'gestor_devoluciones', 'aprobador_devoluciones',
]
export const esPersonal = (roles: readonly Rol[]) => roles.some((r) => ROLES_DE_PERSONAL.includes(r))

export function puede(roles: readonly Rol[], accion: Accion): boolean {
  return roles.some((r) => PERMISOS[r]?.includes(accion))
}

/** Quién da de alta un producto y quién lo valida (Sandra crea, Katia valida). */
export const puedeCrearProducto = (roles: readonly Rol[]) =>
  roles.includes('asistente_dt') || roles.includes('direccion_tecnica') || roles.includes('admin_wms')
/** D-196: validar un producto (que se puedan aprobar sus lotes) es una decisión sanitaria: solo Dirección Técnica y su asistente. El Administrador da de alta y edita, pero no valida. */
export const puedeValidarProducto = (roles: readonly Rol[]) => roles.includes('direccion_tecnica') || roles.includes('asistente_dt')
/** D-37: Katia (direccion_tecnica) y Sandra (asistente_dt) tienen la misma autoridad sobre los datos regulatorios. */
/** D-196: el Administrador también edita (el producto queda por validar por Dirección Técnica). */
export const puedeEditarRegulatorio = (roles: readonly Rol[]) => roles.includes('direccion_tecnica') || roles.includes('asistente_dt') || roles.includes('admin_wms')

export function rolesDesdeTexto(valor: string | undefined | null): Rol[] {
  if (!valor) return []
  return valor
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is Rol => s in ETIQUETA_ROL)
}

/** Las decisiones sanitarias: solo las firma Dirección Técnica (o su asistente donde ya estaba). El Administrador nunca las tiene (D-194). */
export const ACCIONES_SANITARIAS: readonly Accion[] = ['aprobar', 'ajustar', 'autorizar_baja', 'registrar_dictamen_cliente', 'marcar_antecedentes_calidad', 'liberar_stock_propietario']

/**
 * D-194: espejo de `wms.tiene_rol` (0034). Para las funciones que preguntan por rol, el Administrador cuenta como Jefe de Almacén, Jefe de Transporte y auxiliar
 * (lo operativo); nunca como Dirección Técnica ni como su asistente. Se aplica una sola vez, al armar la sesión; `rolesAsignados` conserva los reales para mostrarlos.
 */
export function rolesEfectivos(roles: readonly Rol[], opciones: { piloto?: boolean } = {}): Rol[] {
  if (!roles.includes('admin_wms')) return [...roles]
  // 0074 (Sebas, 2-dic-2026): solo en el piloto, el Administrador también cuenta como Dirección Técnica y su asistente. Sus firmas de DT quedan marcadas.
  const extra: Rol[] = opciones.piloto ? ['direccion_tecnica', 'asistente_dt'] : []
  return [...new Set<Rol>([...roles, 'jefe_almacen', 'jefe_transporte', 'auxiliar', ...extra])]
}

/** La marca de una firma de Dirección Técnica que pone el Administrador en el piloto (espejo de `wms.trg_firma_dt_en_lugar`, 0074). */
export const MARCA_EN_LUGAR_DE_DT = '(Administrador, en lugar de Dirección Técnica · piloto)'
export function nombreFirmaDt(nombre: string, roles: readonly Rol[]): string {
  if (!roles.includes('admin_wms') || nombre.includes('en lugar de Dirección Técnica')) return nombre
  const base = nombre.trim() === '' || nombre.trim() === 'Dirección Técnica' ? 'Administrador' : nombre.trim()
  return `${base} ${MARCA_EN_LUGAR_DE_DT}`
}
