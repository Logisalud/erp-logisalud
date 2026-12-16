// Tipos del dominio del WMS. Sin dependencias de Next ni de Supabase.

export type Estado = 'CUARENTENA' | 'DEVOLUCIONES' | 'APROBADO' | 'BAJAS_RECHAZADOS'
export const ESTADOS: readonly Estado[] = ['CUARENTENA', 'DEVOLUCIONES', 'APROBADO', 'BAJAS_RECHAZADOS']

export type TipoArea =
  | 'RECEPCION'
  | 'CUARENTENA'
  | 'DEVOLUCIONES'
  | 'APROBADOS'
  | 'BAJAS_RECHAZADOS'
  | 'CONTRAMUESTRA'
  | 'DESPACHO'

export type Origen =
  | 'COMPRA_LOCAL'
  | 'DEVOLUCION'
  | 'INGRESO_CLIENTE'
  | 'CARGA_INICIAL'
  | 'AJUSTE'

export type FormaPosicion = 'RACK' | 'PISO' | 'MESA' | 'SUBRACK'

export type Rol =
  | 'direccion_tecnica'
  | 'asistente_dt'
  | 'jefe_almacen'
  | 'auxiliar'
  | 'auditoria_lectura'
  | 'admin_wms'
  | 'jefe_transporte'
  | 'conductor'
  | 'auxiliar_transporte'
  | 'conformidad_despacho'
  | 'autoriza_salidas_sin_venta'
  | 'usuario_cliente'
  | 'dt_cliente'
  | 'facturacion'
  | 'gestor_devoluciones'
  | 'aprobador_devoluciones'

export type Accion =
  | 'ver'
  | 'ejecutar'
  | 'verificar'
  | 'aprobar'
  | 'ajustar'
  | 'configurar'
  | 'exportar'
  | 'auditar'
  | 'dar_conformidad'
  | 'cambiar_lote_asignado'
  | 'imprimir_paquete_documental'
  | 'gestionar_documentos_regulatorios'
  | 'autorizar_salida_sin_venta'
  | 'preparar_salidas'
  | 'confirmar_salida'
  | 'planificar_ruta'
  | 'registrar_documentacion'
  | 'embalar'
  | 'cargar_ruta'
  | 'liberar_unidad'
  | 'reservar_lote'
  | 'anular_guia'
  | 'solicitar_baja'
  | 'autorizar_baja'
  | 'cerrar_ruta'
  | 'registrar_ls_fr'
  | 'originar_retorno'
  | 'mis_rutas'
  | 'inspeccion_unidad'
  | 'registrar_dictamen_cliente'
  | 'marcar_antecedentes_calidad'
  | 'liberar_stock_propietario'
  | 'crear_orden_venta_manual'
  | 'entregar_al_transportista_cliente'
  | 'facturar'
  | 'gestionar_devoluciones'
  | 'aprobar_devoluciones'
  | 'registrar_nota_devolucion'

export interface Propietario {
  id: string
  codigo: string
  razonSocial: string
  ruc?: string
  esDuenoAlmacen: boolean
}

export interface DocumentoSustento {
  id: string
  codigo: string
  tipo: 'CONTRATO' | 'ADENDA' | 'PLANO' | 'OTRO'
  titulo: string
  vigenteDesde?: string
  archivoRef?: string
  estadoConfirmacion: 'CONFIRMADO' | 'POR_CONFIRMAR'
  nota?: string
}

export interface Posicion {
  id: string
  codigo: string
  rack: string
  posicion: number | null
  nivel: number | null
  subnivel: number | null
  forma: FormaPosicion
  tipoArea: TipoArea
  activa: boolean
  porVerificar: boolean
  notaVerificacion?: string
}

export interface Asignacion {
  id: string
  posicionId: string
  propietarioId: string
  desde: string // YYYY-MM-DD
  hasta?: string // exclusivo
  documentoId?: string
}

export interface Producto {
  id: string
  codigo: string
  descripcion: string
  presentacion?: string
  marca?: string
  principioActivo?: string
  unidadMedida: string
  estado: 'activo' | 'inactivo'
  /** Código de bonificación (BO…) que Compras liga a este producto: es el MISMO producto, con otro código (D-213). */
  codigoBonificacion?: string
  /** Proveedor que Compras le puso al producto (`catalogo.productos.proveedor_id`); sin dato si Compras no lo cargó. */
  proveedorId?: string
  proveedor?: string
}

/** Datos regulatorios (D-37): los edita Dirección Técnica (Katia o Sandra) sin segunda validación; cada cambio queda en el historial. */
export interface Regulatorio {
  productoId: string
  registroSanitario?: string
  rsVence?: string
  formaPresentacion?: string
  concentracion?: string
  fabricante?: string
  condicionAlmacenamiento?: string
  /** Piloto F3: lo marca Dirección Técnica; con el formato organoléptico vigente (versión 2 o más) se oculta el material del envase. */
  sinMaterialEnvase?: boolean
  creadoPor?: string
  /** D-196: un producto que da de alta o edita el Administrador queda PENDIENTE hasta que Dirección Técnica lo valida; sin dato, se toma como validado. */
  estadoValidacion?: 'PENDIENTE' | 'VALIDADO' | 'OBSERVADO'
}

/** Un cambio de un dato regulatorio: campo, valor anterior y nuevo, quién, cuándo y por qué. */
export interface CambioRegulatorio {
  id: string
  productoId: string
  campo: CampoRegulatorio
  antes?: string
  despues?: string
  usuario: string
  ts: string
  motivo: string
}

export type CampoRegulatorio = 'registro_sanitario' | 'rs_vence' | 'forma_presentacion' | 'concentracion' | 'fabricante' | 'condicion_almacenamiento' | 'sin_material_envase' | CampoCatalogo

/** D-38: presentación y principio activo viven solo en catalogo.productos; Compras los llena al crear y después solo Dirección Técnica los edita. */
export type CampoCatalogo = 'presentacion' | 'principio_activo'
export const CAMPOS_CATALOGO: readonly { campo: CampoCatalogo; clave: 'presentacion' | 'principioActivo'; etiqueta: string }[] = [
  { campo: 'presentacion', clave: 'presentacion', etiqueta: 'Presentación' },
  { campo: 'principio_activo', clave: 'principioActivo', etiqueta: 'Principio activo' },
]

/** Etiqueta de cualquier campo editable del historial (regulatorio o del catálogo). */
export const etiquetaCampo = (campo: string): string =>
  campo === 'sin_material_envase' ? 'Sin material de envase' : CAMPOS_REGULATORIOS.find((x) => x.campo === campo)?.etiqueta ?? CAMPOS_CATALOGO.find((x) => x.campo === campo)?.etiqueta ?? campo

export const CAMPOS_REGULATORIOS: readonly { campo: CampoRegulatorio; clave: keyof Omit<Regulatorio, 'productoId' | 'creadoPor' | 'sinMaterialEnvase'>; etiqueta: string }[] = [
  { campo: 'registro_sanitario', clave: 'registroSanitario', etiqueta: 'Registro sanitario' },
  { campo: 'rs_vence', clave: 'rsVence', etiqueta: 'Vencimiento del registro' },
  { campo: 'forma_presentacion', clave: 'formaPresentacion', etiqueta: 'Forma farmacéutica' },
  { campo: 'concentracion', clave: 'concentracion', etiqueta: 'Concentración' },
  { campo: 'fabricante', clave: 'fabricante', etiqueta: 'Fabricante' },
  { campo: 'condicion_almacenamiento', clave: 'condicionAlmacenamiento', etiqueta: 'Condición de almacenamiento' },
]

export interface Lote {
  id: string
  productoId: string
  codigo: string
  vence?: string
  /** Lo que escribió la persona si el producto solo muestra mes y año («06/2028»); sin dato, la fecha era completa. */
  venceTexto?: string
  propietarioId: string
}

/** Celda de stock: unidades de un lote, en una posición, con un estado y una procedencia. */
export interface Saldo {
  posicionId: string
  productoId: string
  loteId: string
  propietarioId: string
  estado: Estado
  procedenciaId: string
  cantidad: number
  /** Desde cuándo están ahí estas unidades (última entrada a la celda). Sirve para la antigüedad en Recepción (0070). */
  desde?: string
}

export interface EventoAuditoria {
  id: number
  ts: string
  actor: string
  evento: string
  entidad: string
  entidadId?: string
  motivo?: string
  detalle?: string
}
