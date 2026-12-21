import 'server-only'
import { crearClienteServidor, exigirUsuario, perfilActual } from '@logisalud/auth/server'
import { mapaNombresBeneficiarios } from '@/services/beneficiarios'
import {
  calcularFechaVencimientoReal,
  conciliarLineas,
  igvDeBase,
  igvSegun,
  normalizarNumeroFactura,
  redondear,
  validarNoSobrefacturar,
  esOrigenAnulable,
  puedeAnularseObligacion,
  puedeRechazarseObligacion,
  ETIQUETA_ESTADO,
  type EstadoObligacion,
  type LineaConciliacion,
  type BorradorPagoDirecto,
  type LineaFacturacion,
} from '@/domain/obligacion'
import { puedeMarcarseFacturada, separarPorIgv } from '@/domain/orden-compra'
import { ERROR_AUTO_APROBACION, esAutoridadFinal, puedeAnular, puedeDecidirSobre, autoridadYaDecidioPagoDirecto, ERROR_ANULAR_TARDE, ERROR_ANULAR_AJENO } from '@/domain/auto-aprobacion'
import { calcularRxhParaGuardar } from '@/services/retencion-4ta'
import type { MotivoRetencion4ta, TipoComprobante } from '@/domain/retencion-4ta'
import { esContabilidadDecisora } from '@/domain/pendientes-aprobar'
import { avisarAnulacionSinRomper } from '@/services/avisos'
import type { FiltroCuentasPorPagar } from '@/domain/filtros-cuentas-por-pagar'
import { ERROR_EDITAR_TARDE, puedeEditarseObligacion } from '@/domain/edicion'
import type { ProveedorDeFormulario } from '@/domain/valores-pago-directo'
import { formatoMonto } from '@/domain/aviso-email'
import { anioMesStorageLima } from '@/domain/fecha'
import { propuestaVigente } from '@/domain/propuesta'

export type ItemParaObligar = {
  ocItemId: string
  cantidadPedida: number
  cantidadRecibida: number
  cantidadYaFacturada: number
  precioUnitario: number
  producto: { codigo: string; descripcion: string; unidad_medida: string } | null
}

export type RecepcionParaObligar = {
  id: string
  fechaConformidad: string
  storagePathGuia: string | null
  storagePathFactura: string | null
  oc: { id: string; codigo: string; moneda: string; proveedor: { id: string; razon_social: string } | null } | null
  items: ItemParaObligar[]
  yaTieneObligacion: boolean
}

/**
 * Junta lo que Contabilidad necesita para registrar la obligación desde una
 * recepción conforme: los ítems pendientes de facturar (herencia de
 * documentos, regla 4 — la guía y la factura que Charlie subió se leen de
 * acá, nadie se las vuelve a pedir).
 */
export async function obtenerRecepcionParaObligar(recepcionId: string): Promise<RecepcionParaObligar | null> {
  const supabase = crearClienteServidor()

  const { data: recepcion, error } = await supabase
    .schema('almacen')
    .from('recepciones')
    .select('id, oc_id, estado, fecha_conformidad, storage_path_guia_recibida, storage_path_factura_proveedor')
    .eq('id', recepcionId)
    .maybeSingle()

  if (error) throw new Error(`No se pudo leer la recepción: ${error.message}`)
  if (!recepcion || recepcion.estado !== 'conforme' || !recepcion.fecha_conformidad) return null

  const [{ data: oc }, { data: existente }] = await Promise.all([
    supabase
      .schema('compras')
      .from('ordenes_compra')
      .select(`id, codigo, moneda, proveedor:proveedores(id, razon_social),
               ordenes_compra_items(id, producto_id, cantidad_pedida, cantidad_recibida, cantidad_facturada, precio_unitario)`)
      .eq('id', recepcion.oc_id)
      .maybeSingle(),
    supabase
      .schema('cuentas_x_pagar')
      .from('obligaciones')
      .select('id')
      .eq('recepcion_id', recepcionId)
      .maybeSingle(),
  ])

  if (!oc) throw new Error('No se encontró la orden de compra de esta recepción.')

  const items: any[] = (oc as any).ordenes_compra_items ?? []
  const productos = await mapaProductosBasico(items.map((i) => i.producto_id))

  return {
    id: recepcion.id,
    fechaConformidad: recepcion.fecha_conformidad,
    storagePathGuia: recepcion.storage_path_guia_recibida,
    storagePathFactura: recepcion.storage_path_factura_proveedor,
    oc: {
      id: (oc as any).id,
      codigo: (oc as any).codigo,
      moneda: (oc as any).moneda,
      proveedor: Array.isArray((oc as any).proveedor) ? (oc as any).proveedor[0] ?? null : (oc as any).proveedor,
    },
    items: items
      .filter((i) => Number(i.cantidad_facturada) < Number(i.cantidad_recibida))
      .map((i) => ({
        ocItemId: i.id,
        cantidadPedida: Number(i.cantidad_pedida),
        cantidadRecibida: Number(i.cantidad_recibida),
        cantidadYaFacturada: Number(i.cantidad_facturada),
        precioUnitario: Number(i.precio_unitario),
        producto: productos.get(i.producto_id) ?? null,
      })),
    yaTieneObligacion: !!existente,
  }
}

async function mapaProductosBasico(ids: string[]) {
  const supabase = crearClienteServidor()
  if (ids.length === 0) return new Map()
  const { data } = await supabase.schema('catalogo').from('productos').select('id, codigo, descripcion, unidad_medida').in('id', ids)
  return new Map((data ?? []).map((p: any) => [p.id, p]))
}

export type LineaObligacionInput = { ocItemId: string; cantidadFacturada: number; precioFacturado: number }

export type BorradorObligacionCompra = {
  recepcionId: string
  numeroFactura: string
  fechaFactura: string
  tipoCambio: number | null
  tasaDetraccionId: string | null
  montoDetraccion: number | null
  lineas: LineaObligacionInput[]
}

/**
 * Registra la obligación de una compra desde una recepción conforme.
 *
 * Aplica la conciliación de 3 vías (regla 1) para decidir el estado inicial
 * ('registrada' si concilia, 'observada' si no) y calcula
 * `fecha_vencimiento_real` desde `fecha_conformidad` de la recepción, nunca
 * desde la OC ni la factura (regla 3).
 */
export async function registrarObligacionDesdeRecepcion(
  borrador: BorradorObligacionCompra
): Promise<{ id: string; conforme: boolean }> {
  const usuario = await exigirUsuario()
  const supabase = crearClienteServidor()

  const { data: recepcion, error: errRec } = await supabase
    .schema('almacen')
    .from('recepciones')
    .select('id, oc_id, estado, fecha_conformidad')
    .eq('id', borrador.recepcionId)
    .maybeSingle()

  if (errRec || !recepcion) throw new Error('No se encontró la recepción.')
  if (recepcion.estado !== 'conforme' || !recepcion.fecha_conformidad) {
    throw new Error('Solo se puede registrar una obligación desde una recepción conforme.')
  }

  const { data: existente } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select('id')
    .eq('recepcion_id', borrador.recepcionId)
    .maybeSingle()
  if (existente) throw new Error('Esta recepción ya tiene una obligación registrada.')

  const { data: oc, error: errOc } = await supabase
    .schema('compras')
    .from('ordenes_compra')
    .select('id, moneda, proveedor_id, condiciones_pago_dias, ordenes_compra_items(id, cantidad_pedida, cantidad_recibida, cantidad_facturada, precio_unitario, exonerado_igv)')
    .eq('id', recepcion.oc_id)
    .maybeSingle()
  if (errOc || !oc) throw new Error('No se encontró la orden de compra de esta recepción.')

  const { data: proveedor, error: errProv } = await supabase
    .schema('compras')
    .from('proveedores')
    .select('id, condicion_pago_dias')
    .eq('id', oc.proveedor_id)
    .maybeSingle()
  if (errProv || !proveedor) throw new Error('No se encontró el proveedor.')

  const condicionPagoDias = oc.condiciones_pago_dias ?? proveedor.condicion_pago_dias
  const fechaVencimientoReal = calcularFechaVencimientoReal(recepcion.fecha_conformidad, condicionPagoDias)

  const itemsMap = new Map((oc.ordenes_compra_items as any[]).map((i) => [i.id, i]))
  if (borrador.lineas.length === 0) throw new Error('Agrega al menos una línea facturada.')

  const lineasConciliacion: LineaConciliacion[] = borrador.lineas.map((l) => {
    const item = itemsMap.get(l.ocItemId)
    if (!item) throw new Error('Una línea no corresponde a esta orden de compra.')
    return {
      ocItemId: l.ocItemId,
      cantidadPedida: Number(item.cantidad_pedida),
      cantidadRecibida: Number(item.cantidad_recibida),
      cantidadFacturada: l.cantidadFacturada,
      precioPactado: Number(item.precio_unitario),
      precioFacturado: l.precioFacturado,
    }
  })
  // Sobrefacturación: tope duro contra lo pedido, sumando lo ya facturado
  // en registros anteriores de esta misma OC — se rechaza antes de tocar
  // la base de datos, nunca se autocorrige (Carta de Simplicidad).
  const lineasFacturacion: LineaFacturacion[] = borrador.lineas.map((l) => {
    const item = itemsMap.get(l.ocItemId)
    return {
      ocItemId: l.ocItemId,
      cantidadPedida: Number(item.cantidad_pedida),
      cantidadYaFacturada: Number(item.cantidad_facturada),
      cantidadNuevaFactura: l.cantidadFacturada,
    }
  })
  const erroresSobrefacturacion = validarNoSobrefacturar(lineasFacturacion)
  if (erroresSobrefacturacion.length > 0) {
    throw new Error(erroresSobrefacturacion.map((e) => e.mensaje).join(' | '))
  }

  const conciliacion = conciliarLineas(lineasConciliacion)
  // Mismo cálculo que la OC y la recepción (`separarPorIgv`): IGV solo sobre
  // lo gravado, y lo exonerado aparte. El régimen de cada línea sale de la
  // línea de la OC — lo pactado —, no de lo que Contabilidad tipee.
  const montosPorLinea = borrador.lineas.map((l) => ({
    monto: redondear(l.cantidadFacturada * l.precioFacturado),
    exoneradoIgv: !!(itemsMap.get(l.ocItemId) as any)?.exonerado_igv,
  }))
  const { gravado: baseImponible, exonerado: montoExonerado, igv } = separarPorIgv(montosPorLinea)

  const estadoInicial: EstadoObligacion = conciliacion.conforme ? 'registrada' : 'observada'

  // Identidad del comprobante: proveedor + número normalizado (mayúsculas,
  // sin espacios al borde) — mismo criterio que el índice único de
  // 0027_uniqueness_factura_normalizada.sql. Se pre-chequea acá para dar un
  // error en lenguaje de negocio; el índice de la base es el resguardo
  // final contra una carrera entre dos registros simultáneos.
  const numeroFacturaNormalizado = normalizarNumeroFactura(borrador.numeroFactura)
  const { data: facturaExistente } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select('id')
    .eq('proveedor_id', oc.proveedor_id)
    .eq('numero_factura', numeroFacturaNormalizado)
    .maybeSingle()
  if (facturaExistente) {
    throw new Error(`Ya existe una obligación registrada con la factura ${numeroFacturaNormalizado} para este proveedor.`)
  }

  const { data: obligacion, error: errIns } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .insert({
      origen: 'compra',
      proveedor_id: oc.proveedor_id,
      oc_id: oc.id,
      recepcion_id: borrador.recepcionId,
      numero_factura: numeroFacturaNormalizado,
      fecha_factura: borrador.fechaFactura,
      moneda: oc.moneda,
      tipo_cambio: borrador.tipoCambio,
      // Base GRAVADA (lo exonerado va aparte, migración 0078). Las compras
      // de mercadería llevan IGV real de un comprobante formal — a
      // diferencia de gasto_directo/reembolso (ver
      // services/solicitudes-gasto.ts), acá se asume 18% sobre lo gravado
      // en vez de pedírselo a Contabilidad campo por campo.
      base_imponible: baseImponible,
      monto_exonerado: montoExonerado,
      igv,
      sin_igv: baseImponible === 0 && montoExonerado > 0,
      tasa_detraccion_id: borrador.tasaDetraccionId,
      monto_detraccion: borrador.montoDetraccion ?? 0,
      estado: estadoInicial,
      fecha_vencimiento_real: fechaVencimientoReal,
      created_by: usuario.id,
      observaciones: conciliacion.conforme ? null : conciliacion.discrepancias.map((d) => d.motivo).join(' | '),
    })
    .select('id')
    .single()

  if (errIns) {
    if (errIns.code === '23505') {
      throw new Error('Ya existe una obligación con ese número de factura para este proveedor.')
    }
    throw new Error(`No se pudo registrar la obligación: ${errIns.message}`)
  }

  const { error: errItems } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones_items')
    .insert(
      borrador.lineas.map((l) => ({
        obligacion_id: obligacion.id,
        oc_item_id: l.ocItemId,
        cantidad_facturada: l.cantidadFacturada,
        precio_facturado: l.precioFacturado,
      }))
    )

  if (errItems) {
    await supabase.schema('cuentas_x_pagar').from('obligaciones').delete().eq('id', obligacion.id)
    throw new Error(`No se pudieron guardar las líneas: ${errItems.message}`)
  }

  for (const l of borrador.lineas) {
    const item = itemsMap.get(l.ocItemId)
    await supabase
      .schema('compras')
      .from('ordenes_compra_items')
      .update({ cantidad_facturada: Number(item.cantidad_facturada) + l.cantidadFacturada })
      .eq('id', l.ocItemId)
  }

  const { data: itemsOC } = await supabase
    .schema('compras')
    .from('ordenes_compra_items')
    .select('cantidad_pedida, cantidad_facturada')
    .eq('oc_id', oc.id)
  const completo = (itemsOC ?? []).every((i) => Number(i.cantidad_facturada) >= Number(i.cantidad_pedida))
  if (puedeMarcarseFacturada(completo)) {
    await supabase.schema('compras').from('ordenes_compra').update({ estado: 'facturada' }).eq('id', oc.id)
  }

  return { id: obligacion.id, conforme: conciliacion.conforme }
}

export type LineaFacturacionCompra = { ocItemId: string; cantidadFacturada: number; precioFacturado: number }

// Sin campos de detracción: origen 'compra' es mercadería/bien, y la
// detracción real (Anexo SUNAT) aplica a servicios — mismo criterio que
// registrarObligacionDesdeRecepcion (flujo viejo) y
// services/facturas-pendientes.ts::BorradorFacturaCompra.
export type InputObligacionMultiRecepcion = {
  ocId: string
  proveedorId: string
  moneda: string
  tipoCambio: number | null
  numeroFactura: string
  fechaFactura: string
  lineas: LineaFacturacionCompra[]
  /** Ya resueltas por el llamador (services/facturas-pendientes.ts): las
   * recepciones conformes de esta OC que esta factura cubre. */
  recepcionIds: string[]
  /** Ya calculada por domain/vencimiento-obligacion.ts desde la fecha de
   * conformidad MÁS TARDÍA de `recepcionIds`. */
  fechaVencimientoReal: string
  /** La parte GRAVADA del monto VERIFICADO (montoConciliado por línea de
   * domain/conciliacion.ts), no necesariamente lo que dice la factura (regla
   * de negocio 5). Lo exonerado va aparte (migración 0078). */
  baseImponible: number
  montoExonerado: number
  /** 18% sobre `baseImponible`, ya calculado por el llamador con
   * `separarPorIgv`. Antes este camino no lo mandaba y la columna caía en su
   * default 0: toda obligación creada por aquí habría salido sin IGV. */
  igv: number
  /** = !conciliacion.tieneExcepciones */
  conforme: boolean
  observaciones: string | null
}

/**
 * Crea la obligación del flujo NUEVO multi-recepción: a diferencia de
 * `registrarObligacionDesdeRecepcion` (flujo viejo, intacto, un
 * `recepcion_id` directo), esta deja `recepcion_id` en null y en cambio
 * inserta una fila en `cuentas_x_pagar.obligacion_recepciones` por cada
 * recepción que la factura cubre (0029_obligacion_recepciones.sql). La
 * orquestación de CUÁNDO llamarla (¿ya hay saldo recibido? ¿qué recepciones
 * cubre?) vive en services/facturas-pendientes.ts, que es quien conoce la
 * cola — esta función solo sabe crear la Obligación (su Aggregate Root, ver
 * sección 1 del documento maestro) a partir de datos ya resueltos.
 */
export async function crearObligacionCompraMultiRecepcion(
  input: InputObligacionMultiRecepcion
): Promise<{ id: string }> {
  const usuario = await exigirUsuario()
  const supabase = crearClienteServidor()

  if (input.lineas.length === 0) throw new Error('Agrega al menos una línea facturada.')
  if (input.recepcionIds.length === 0) throw new Error('No hay ninguna recepción conforme que respalde esta factura todavía.')

  const numeroFacturaNormalizado = normalizarNumeroFactura(input.numeroFactura)
  const { data: facturaExistente } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select('id')
    .eq('proveedor_id', input.proveedorId)
    .eq('numero_factura', numeroFacturaNormalizado)
    .maybeSingle()
  if (facturaExistente) {
    throw new Error(`Ya existe una obligación registrada con la factura ${numeroFacturaNormalizado} para este proveedor.`)
  }

  const { data: obligacion, error: errIns } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .insert({
      origen: 'compra',
      proveedor_id: input.proveedorId,
      oc_id: input.ocId,
      recepcion_id: null,
      numero_factura: numeroFacturaNormalizado,
      fecha_factura: input.fechaFactura,
      moneda: input.moneda,
      tipo_cambio: input.tipoCambio,
      base_imponible: input.baseImponible,
      monto_exonerado: input.montoExonerado,
      igv: input.igv,
      sin_igv: input.baseImponible === 0 && input.montoExonerado > 0,
      estado: input.conforme ? 'registrada' : 'observada',
      fecha_vencimiento_real: input.fechaVencimientoReal,
      created_by: usuario.id,
      observaciones: input.observaciones,
    })
    .select('id')
    .single()

  if (errIns) {
    if (errIns.code === '23505') {
      throw new Error('Ya existe una obligación con ese número de factura para este proveedor.')
    }
    throw new Error(`No se pudo registrar la obligación: ${errIns.message}`)
  }

  const { error: errItems } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones_items')
    .insert(
      input.lineas.map((l) => ({
        obligacion_id: obligacion.id,
        oc_item_id: l.ocItemId,
        cantidad_facturada: l.cantidadFacturada,
        precio_facturado: l.precioFacturado,
      }))
    )
  if (errItems) {
    await supabase.schema('cuentas_x_pagar').from('obligaciones').delete().eq('id', obligacion.id)
    throw new Error(`No se pudieron guardar las líneas: ${errItems.message}`)
  }

  const { error: errPuente } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligacion_recepciones')
    .insert(input.recepcionIds.map((recepcionId) => ({ obligacion_id: obligacion.id, recepcion_id: recepcionId })))
  if (errPuente) {
    await supabase.schema('cuentas_x_pagar').from('obligaciones').delete().eq('id', obligacion.id)
    throw new Error(`No se pudieron vincular las recepciones: ${errPuente.message}`)
  }

  const { data: itemsOC } = await supabase
    .schema('compras')
    .from('ordenes_compra_items')
    .select('id, cantidad_pedida, cantidad_facturada')
    .eq('oc_id', input.ocId)
  const itemsMap = new Map((itemsOC ?? []).map((i) => [i.id, i]))

  for (const l of input.lineas) {
    const item = itemsMap.get(l.ocItemId)
    if (!item) continue
    await supabase
      .schema('compras')
      .from('ordenes_compra_items')
      .update({ cantidad_facturada: Number(item.cantidad_facturada) + l.cantidadFacturada })
      .eq('id', l.ocItemId)
    item.cantidad_facturada = Number(item.cantidad_facturada) + l.cantidadFacturada
  }

  const completo = [...itemsMap.values()].every((i) => Number(i.cantidad_facturada) >= Number(i.cantidad_pedida))
  if (puedeMarcarseFacturada(completo)) {
    await supabase.schema('compras').from('ordenes_compra').update({ estado: 'facturada' }).eq('id', input.ocId)
  }

  return { id: obligacion.id }
}

export type ObligacionListada = {
  id: string
  codigo: string
  origen: string
  numero_factura: string | null
  moneda: string
  total: number
  neto_a_pagar: number
  estado: EstadoObligacion
  fecha_vencimiento_real: string | null
  proveedor: { id: string; razon_social: string } | null
  /** Para origen distinto de 'compra'/'servicio': a quién se le paga (empleado, ver public.perfiles). */
  beneficiario: { nombre: string | null } | null
  /**
   * En qué propuesta de pago entró esta obligación, si entró. Antes el
   * listado decía "conforme" y no había forma de saber si ya estaba en un
   * lote, en cuál, ni si ese lote estaba aprobado — así que Tesorería no
   * podía llegar a la pantalla donde se paga sin adivinar.
   *
   * El pago NO se ejecuta desde el listado a propósito: eso saltearía la
   * aprobación del lote (regla de oro, sección 4 del documento maestro).
   * Esto es el camino hacia donde sí se paga, no un atajo que lo evita.
   *
   * Opcional porque `ObligacionDetalle` extiende este tipo y su consulta no
   * los trae: la ficha individual no ofrece pagar, así que no los necesita.
   */
  propuesta?: { id: string; codigo: string; estado: string } | null
  /** Ya tiene un pago aplicado — con `propuesta.estado === 'aprobada'` es lo que define "lista para pagar". */
  yaPagada?: boolean
  /**
   * Frenada esperando la nota de crédito de una recepción del Caso A
   * (migración 0062). Va en el listado y no solo en la ficha porque
   * `observada` sola no distingue "Contabilidad tiene que revisar esto" de
   * "esto está bloqueado hasta que el proveedor emita la NC", y son dos
   * trabajos distintos.
   */
  espera_nota_credito?: boolean
  /** De qué se trata, para no entrar a la ficha. Categoría de Pago Directo
   * más `observaciones`; para el resto de los orígenes, `observaciones`
   * sola, que es donde cada servicio deja su etiqueta legible. */
  concepto?: string | null
  /**
   * Fallback de display para origen prestamo/fraccionamiento_sunat/impuesto:
   * ninguno de esos tiene proveedor ni beneficiario_id (no le pagan a
   * un proveedor del catálogo ni a un empleado), así que
   * services/financiamiento.ts y services/impuestos.ts dejan acá una
   * etiqueta legible (entidad financiera, expediente SUNAT, tipo+periodo)
   * al generar la obligación.
   */
  observaciones: string | null
}

/**
 * `estado` acepta uno o varios: el listado filtra por CATEGORÍA (que agrupa
 * dos o tres estados) además de por estado suelto — ver
 * domain/categorias-estado-obligacion.ts.
 */
export async function listarObligaciones(
  estado?: EstadoObligacion | readonly EstadoObligacion[],
  /** Ya limpia (ver `limpiarBusqueda`). Se resuelve EN LA BASE y no
   *  filtrando las 200 de abajo: si no, una deuda vieja no aparecería. */
  busqueda?: string | null
): Promise<ObligacionListada[]> {
  const supabase = crearClienteServidor()
  const condicionBusqueda = busqueda ? await condicionDeBusqueda(busqueda) : null
  let q = supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select('id, codigo, origen, numero_factura, moneda, total, neto_a_pagar, estado, fecha_vencimiento_real, proveedor_id, proveedor_servicio_id, beneficiario_id, observaciones, categoria_pago_directo_id, espera_nota_credito')
    .order('created_at', { ascending: false })
    .limit(200)

  if (Array.isArray(estado)) {
    if (estado.length === 0) return []
    q = q.in('estado', estado as string[])
  } else if (estado) {
    q = q.eq('estado', estado)
  }
  if (condicionBusqueda) q = q.or(condicionBusqueda)

  const { data, error } = await q
  if (error) throw new Error(`No se pudieron listar las obligaciones: ${error.message}`)

  const ids = (data ?? []).map((o) => o.id)
  const [proveedores, beneficiarios, propuestas, pagadas, categoriasPD] = await Promise.all([
    mapaProveedoresBasico(
      [...new Set((data ?? []).map((o) => o.proveedor_id).filter(Boolean))] as string[],
      [...new Set((data ?? []).map((o) => o.proveedor_servicio_id).filter(Boolean))] as string[]
    ),
    mapaBeneficiarios([...new Set((data ?? []).map((o) => o.beneficiario_id).filter(Boolean))] as string[]),
    mapaPropuestaDeObligacion(ids),
    idsConPagoAplicado(ids),
    mapaCategoriasPagoDirecto((data ?? []).map((o: any) => o.categoria_pago_directo_id)),
  ])
  return (data ?? []).map((o) => ({
    ...o,
    proveedor: proveedores.get(o.proveedor_id ?? o.proveedor_servicio_id ?? '') ?? null,
    beneficiario: o.beneficiario_id ? beneficiarios.get(o.beneficiario_id) ?? null : null,
    propuesta: propuestas.get(o.id) ?? null,
    yaPagada: pagadas.has(o.id),
    concepto: [categoriasPD.get((o as any).categoria_pago_directo_id ?? ''), o.observaciones?.trim()]
      .filter((p): p is string => !!p)
      .join(' — ') || null,
  }))
}

/**
 * La condición `or` de PostgREST para el buscador de Cuentas por Pagar: el
 * código o el N° de factura de la obligación, o un proveedor (de compra o de
 * servicio, por razón social o RUC) o un beneficiario (usuario o persona sin
 * usuario) cuyo nombre coincida. Los nombres viven en otras tablas y otros
 * schemas, así que primero se buscan sus ids.
 */
async function condicionDeBusqueda(busqueda: string): Promise<string> {
  const supabase = crearClienteServidor()
  const patron = `%${busqueda}%`
  // Entre comillas dentro del `or`: así un espacio o un punto ("DIMEXA S.A.")
  // no se confunden con la sintaxis. `limpiarBusqueda` ya sacó las comillas.
  const enOr = `"${patron}"`
  const [compra, servicio, perfiles, personas] = await Promise.all([
    supabase.schema('compras').from('proveedores').select('id')
      .or(`razon_social.ilike.${enOr},ruc.ilike.${enOr}`).limit(200),
    supabase.schema('servicios').from('proveedores_servicio').select('id')
      .or(`razon_social.ilike.${enOr},ruc.ilike.${enOr}`).limit(200),
    supabase.from('perfiles').select('id').ilike('nombre', patron).limit(200),
    supabase.from('personas_sin_usuario').select('id').ilike('nombre', patron).limit(200),
  ])
  const ids = (r: { data: any[] | null }) => (r.data ?? []).map((x) => x.id as string)
  const condiciones = [`codigo.ilike.${enOr}`, `numero_factura.ilike.${enOr}`]
  if (ids(compra).length) condiciones.push(`proveedor_id.in.(${ids(compra).join(',')})`)
  if (ids(servicio).length) condiciones.push(`proveedor_servicio_id.in.(${ids(servicio).join(',')})`)
  const beneficiarios = [...ids(perfiles), ...ids(personas)]
  if (beneficiarios.length) condiciones.push(`beneficiario_id.in.(${beneficiarios.join(',')})`)
  return condiciones.join(',')
}

/**
 * La vista de /cuentas-por-pagar resuelta de punta a punta: filtro de
 * estados + el recorte de "listas para pagar", que no se puede hacer en la
 * consulta porque depende del estado de la PROPUESTA, no del de la
 * obligación.
 *
 * La comparte la pantalla con la ruta de descarga a Excel (Pieza 1): el
 * Excel tiene que traer exactamente las mismas filas que se están viendo,
 * y eso solo se garantiza si las pide por el mismo camino.
 */
export async function listarVistaCuentasPorPagar(
  filtro: FiltroCuentasPorPagar
): Promise<ObligacionListada[]> {
  const todas = await listarObligaciones(filtro.estados, filtro.busqueda)
  return filtro.soloListas
    ? todas.filter((o) => o.propuesta?.estado === 'aprobada' && !o.yaPagada)
    : todas
}

/**
 * La propuesta de pago en la que entró cada obligación. Dos consultas
 * (detalle → propuestas) porque `propuesta_detalle` no trae el código ni el
 * estado del lote, y un embed inverso desde `obligaciones` no existe.
 */
async function mapaPropuestaDeObligacion(
  obligacionIds: string[]
): Promise<Map<string, { id: string; codigo: string; estado: string }>> {
  const mapa = new Map<string, { id: string; codigo: string; estado: string }>()
  const ids = [...new Set(obligacionIds)]
  if (ids.length === 0) return mapa
  const supabase = crearClienteServidor()

  const { data: detalle } = await supabase
    .schema('cuentas_x_pagar')
    .from('propuesta_detalle')
    .select('obligacion_id, propuesta_id')
    .in('obligacion_id', ids)
  const filas = (detalle ?? []) as { obligacion_id: string; propuesta_id: string }[]
  if (filas.length === 0) return mapa

  const { data: propuestas } = await supabase
    .schema('cuentas_x_pagar')
    .from('propuestas_pago')
    .select('id, codigo, estado, created_at')
    .in('id', [...new Set(filas.map((f) => f.propuesta_id))])
  const porId = new Map((propuestas ?? []).map((p: any) => [p.id, p]))

  // Una obligación puede figurar en VARIOS lotes: rechazar uno libera la
  // obligación pero le deja su fila de detalle (ver `propuestaVigente`).
  // Antes este bucle pisaba el mapa fila por fila, así que "la propuesta"
  // terminaba siendo la última que devolviera Postgres — sin orden
  // garantizado. Con eso, una obligación ya aprobada podía mostrarse con el
  // lote RECHAZADO y desaparecer del filtro `estado === 'aprobada'` de
  // `listarPagosPorEjecutar`, o aparecer y desaparecer entre dos recargas.
  const porObligacion = new Map<string, any[]>()
  for (const fila of filas) {
    const propuesta = porId.get(fila.propuesta_id)
    if (!propuesta) continue
    porObligacion.set(fila.obligacion_id, [...(porObligacion.get(fila.obligacion_id) ?? []), propuesta])
  }
  for (const [obligacionId, candidatas] of porObligacion) {
    const vigente = propuestaVigente(
      candidatas.map((p) => ({ ...p, createdAt: p.created_at as string | null }))
    )
    // Si TODAS fueron rechazadas no hay lote vivo, pero igual se muestra la
    // más reciente: la obligación volvió a `conforme` y la pantalla tiene
    // que poder decir de dónde viene.
    const elegida = vigente ?? [...candidatas].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
    if (elegida) mapa.set(obligacionId, { id: elegida.id, codigo: elegida.codigo, estado: elegida.estado })
  }
  return mapa
}

export async function mapaCategoriasPagoDirecto(ids: (string | null)[]): Promise<Map<string, string>> {
  const mapa = new Map<string, string>()
  const limpios = [...new Set(ids.filter((id): id is string => !!id))]
  if (limpios.length === 0) return mapa
  const supabase = crearClienteServidor()
  const { data } = await supabase
    .schema('cuentas_x_pagar')
    .from('categorias_pago_directo')
    .select('id, nombre')
    .in('id', limpios)
  for (const c of (data ?? []) as any[]) mapa.set(c.id, c.nombre)
  return mapa
}

async function idsConPagoAplicado(obligacionIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(obligacionIds)]
  if (ids.length === 0) return new Set()
  const supabase = crearClienteServidor()
  const { data } = await supabase
    .schema('cuentas_x_pagar')
    .from('pago_aplicacion')
    .select('obligacion_id')
    .in('obligacion_id', ids)
  return new Set((data ?? []).map((p: any) => p.obligacion_id))
}

/** Origen gasto_directo/reembolso/anticipo: el beneficiario es una persona
 * — usuario o persona sin usuario (0081) —, no un proveedor. */
async function mapaBeneficiarios(ids: string[]) {
  const nombres = await mapaNombresBeneficiarios(ids)
  return new Map([...nombres].map(([id, nombre]) => [id, { nombre }]))
}

/**
 * Una obligación le paga a un proveedor de compras.proveedores
 * (`proveedor_id`) O a uno de servicios.proveedores_servicio
 * (`proveedor_servicio_id`) — Pago Directo puede ser cualquiera de los dos
 * (notaría, seguros, courier son "servicio"). `idsServicio` es opcional
 * para no tocar los llamadores que solo manejan proveedor_id.
 */
/**
 * Proveedores de las DOS tablas. Una obligación puede apuntar a
 * `compras.proveedores` (mercadería y bienes) o a
 * `servicios.proveedores_servicio` (notaría, seguros, courier, alquileres),
 * y hay que mirar las dos: un Pago Directo casi siempre le paga a un
 * proveedor de servicio.
 *
 * Exportado porque services/reportes-cuentas-por-pagar.ts tenía su propia
 * copia que solo consultaba `compras`, y por eso mostraba "sin proveedor ni
 * beneficiario" en TODAS las filas. Un solo lugar que sabe hacer el cruce.
 */
export async function mapaProveedoresBasico(idsCompra: string[], idsServicio: string[] = []) {
  const supabase = crearClienteServidor()
  const [compra, servicio] = await Promise.all([
    idsCompra.length
      ? supabase.schema('compras').from('proveedores').select('id, razon_social').in('id', idsCompra)
      : Promise.resolve({ data: [] as { id: string; razon_social: string }[] }),
    idsServicio.length
      ? supabase.schema('servicios').from('proveedores_servicio').select('id, razon_social').in('id', idsServicio)
      : Promise.resolve({ data: [] as { id: string; razon_social: string }[] }),
  ])
  return new Map(
    [...(compra.data ?? []), ...(servicio.data ?? [])].map((p) => [p.id, { id: p.id, razon_social: p.razon_social }])
  )
}

export type ObligacionDetalle = ObligacionListada & {
  /** Rastro de edición: nombre de quien editó y cuándo (migración 0052). */
  editadoPor: string | null
  editadoEn: string | null
  base_imponible: number
  /** Lo exonerado de IGV (migración 0078). NO es parte de base_imponible. */
  monto_exonerado: number
  /** Factura / boleta / RxH (0084); null en las obligaciones de antes. */
  tipo_comprobante: TipoComprobante | null
  /** 8% de 4ta retenido a un RxH — ya descontado de neto_a_pagar (0084). */
  monto_retencion_4ta: number
  motivo_retencion_4ta: MotivoRetencion4ta | null
  igv: number
  monto_detraccion: number
  fecha_factura: string | null
  observaciones: string | null
  /**
   * Caso A de la recepción de tres columnas: llegó menos de lo facturado, y
   * la obligación queda fuera de propuesta de pago hasta que Contabilidad
   * registre la nota de crédito del proveedor (migración 0062). Es el único
   * freno de este tipo, y la ficha es donde se levanta.
   */
  espera_nota_credito: boolean
  /**
   * Crudo, aparte de `proveedor`: ese resuelve el nombre mirando las DOS
   * tablas de proveedores, y la nota de crédito exige uno de
   * `compras.proveedores` (la FK de compras.notas_credito.proveedor_id).
   */
  proveedor_id: string | null
  recepcion: {
    id: string
    storage_path_guia_recibida: string | null
    storage_path_factura_proveedor: string | null
  } | null
  oc: { id: string; codigo: string } | null
  items: {
    id: string
    cantidad_facturada: number
    precio_facturado: number
    producto: { codigo: string; descripcion: string; unidad_medida: string } | null
  }[]
  notasCredito: { id: string; numero_nc: string | null; monto: number; motivo: string; aplicada: boolean }[]
  categoriaPagoDirecto: { nombre: string } | null
  /** Solo Pago Directo: cotización (si se registró "pendiente de factura") o
   * la factura escaneada (si sí había factura) — ver subirCotizacionPagoDirecto
   * / subirFacturaPagoDirecto. Nunca las dos a la vez. */
  cotizacion_storage_path: string | null
  factura_storage_path: string | null
  pago: {
    numero_voucher: string | null
    storage_path_voucher: string | null
    storage_path_detraccion: string | null
    /** Rastro del reemplazo de constancia (migración 0057). */
    voucher_reemplazado_cual: string | null
    voucher_reemplazado_en: string | null
    voucher_reemplazado_motivo: string | null
    reemplazadoPor: string | null
    /** Lo que hace falta para ofrecer y advertir la corrección de fecha
     *  (migración 0059). `fecha_pago` es la actual; `*_corregida_de` es la
     *  que tenía al nacer, y solo existe si ya se corrigió alguna vez. */
    fecha_pago: string
    moneda: string
    monto_aplicado: number
    fecha_pago_corregida_de: string | null
    fecha_pago_corregida_en: string | null
    fecha_pago_corregida_motivo: string | null
    corregidaPor: string | null
    /** De cuál cuenta propia salió (migración 0075). Null en los pagos
     *  anteriores a esa migración y en el backlog marcado "No sé". */
    cuentaEmpresa: { nombre: string; numeroCuenta: string } | null
  } | null
  /** Solo Pago Directo — ver anularPagoDirecto/rechazarPagoDirecto. */
  anulada_en: string | null
  anulada_motivo: string | null
  rechazada_en: string | null
  rechazo_motivo: string | null
  /**
   * Lo que escribió quien pidió el reembolso o el anticipo, tal cual.
   *
   * Vive en `gastos.solicitudes_gasto.descripcion` y nunca se copió a la
   * obligación: el dato siempre estuvo entero: lo que faltaba era traerlo.
   * Sin esto, Contabilidad veía «Beneficiario: Renato Cruz · S/ 8.50» y
   * tenía que ir al correo para saber de qué gasto se trataba.
   */
  solicitud: { codigo: string; motivo: string | null } | null
}

export async function obtenerObligacion(id: string): Promise<ObligacionDetalle | null> {
  const supabase = crearClienteServidor()
  const { data, error } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select(`id, codigo, origen, numero_factura, fecha_factura, moneda, total, neto_a_pagar, base_imponible, monto_exonerado, igv,
             tipo_comprobante, monto_retencion_4ta, motivo_retencion_4ta,
             monto_detraccion, estado, fecha_vencimiento_real, observaciones, espera_nota_credito,
             proveedor_id, proveedor_servicio_id, beneficiario_id, solicitud_gasto_id,
             oc_id, recepcion_id, categoria_pago_directo_id, cotizacion_storage_path, factura_storage_path,
             anulada_en, anulada_motivo, rechazada_en, rechazo_motivo, editado_por, editado_en,
             obligaciones_items(id, oc_item_id, cantidad_facturada, precio_facturado)`)
    .eq('id', id)
    .maybeSingle()

  if (error) throw new Error(`No se pudo leer la obligación: ${error.message}`)
  if (!data) return null

  const editadoPorId = (data as any).editado_por as string | null
  const [proveedores, beneficiarios, oc, recepcion, notasCredito, pago, categoriaPagoDirecto, editor, solicitud] = await Promise.all([
    mapaProveedoresBasico(
      data.proveedor_id ? [data.proveedor_id] : [],
      data.proveedor_servicio_id ? [data.proveedor_servicio_id] : []
    ),
    mapaBeneficiarios(data.beneficiario_id ? [data.beneficiario_id] : []),
    data.oc_id ? obtenerOCBasica(data.oc_id) : Promise.resolve(null),
    data.recepcion_id ? obtenerRecepcionBasica(data.recepcion_id) : Promise.resolve(null),
    listarNotasCredito(id),
    obtenerPagoDeObligacion(id),
    data.categoria_pago_directo_id ? obtenerCategoriaPagoDirectoBasica(data.categoria_pago_directo_id) : Promise.resolve(null),
    editadoPorId ? nombreDePerfil(editadoPorId) : Promise.resolve(null),
    (data as any).solicitud_gasto_id
      ? obtenerSolicitudBasica((data as any).solicitud_gasto_id)
      : Promise.resolve(null),
  ])

  const items: any[] = (data as any).obligaciones_items ?? []
  const productos = await mapaProductosPorOCItem(items.map((i) => i.oc_item_id))

  return {
    editadoPor: editor,
    editadoEn: (data as any).editado_en ?? null,
    id: data.id,
    codigo: data.codigo,
    origen: data.origen,
    numero_factura: data.numero_factura,
    fecha_factura: data.fecha_factura,
    moneda: data.moneda,
    total: Number(data.total),
    neto_a_pagar: Number(data.neto_a_pagar),
    base_imponible: Number(data.base_imponible),
    monto_exonerado: Number((data as any).monto_exonerado ?? 0),
    tipo_comprobante: (data as any).tipo_comprobante ?? null,
    monto_retencion_4ta: Number((data as any).monto_retencion_4ta ?? 0),
    motivo_retencion_4ta: (data as any).motivo_retencion_4ta ?? null,
    igv: Number(data.igv),
    monto_detraccion: Number(data.monto_detraccion),
    estado: data.estado,
    fecha_vencimiento_real: data.fecha_vencimiento_real,
    observaciones: data.observaciones,
    espera_nota_credito: (data as any).espera_nota_credito ?? false,
    proveedor_id: data.proveedor_id ?? null,
    proveedor: proveedores.get(data.proveedor_id ?? data.proveedor_servicio_id ?? '') ?? null,
    beneficiario: data.beneficiario_id ? beneficiarios.get(data.beneficiario_id) ?? null : null,
    oc,
    recepcion,
    items: items.map((i) => ({
      id: i.id,
      cantidad_facturada: Number(i.cantidad_facturada),
      precio_facturado: Number(i.precio_facturado),
      producto: productos.get(i.oc_item_id) ?? null,
    })),
    notasCredito,
    categoriaPagoDirecto,
    cotizacion_storage_path: data.cotizacion_storage_path,
    factura_storage_path: data.factura_storage_path,
    pago,
    anulada_en: (data as any).anulada_en,
    anulada_motivo: (data as any).anulada_motivo,
    rechazada_en: (data as any).rechazada_en,
    rechazo_motivo: (data as any).rechazo_motivo,
    solicitud,
  }
}

/**
 * El código y el motivo de la solicitud que originó la obligación.
 *
 * Es una consulta aparte y no un embed porque `gastos` y `cuentas_x_pagar`
 * son schemas distintos y PostgREST no cruza schemas en un mismo select
 * (misma razón que `mapaProductos()`).
 */
async function obtenerSolicitudBasica(
  id: string
): Promise<{ codigo: string; motivo: string | null } | null> {
  const supabase = crearClienteServidor()
  const { data } = await supabase
    .schema('gastos')
    .from('solicitudes_gasto')
    .select('codigo, descripcion')
    .eq('id', id)
    .maybeSingle()
  if (!data) return null
  const motivo = (data.descripcion ?? '').trim()
  return { codigo: data.codigo as string, motivo: motivo.length > 0 ? motivo : null }
}

async function obtenerCategoriaPagoDirectoBasica(id: string) {
  const supabase = crearClienteServidor()
  const { data } = await supabase
    .schema('cuentas_x_pagar')
    .from('categorias_pago_directo')
    .select('nombre')
    .eq('id', id)
    .maybeSingle()
  return data ?? null
}

/** El voucher que "cierra el ciclo" (Fase 1.9) — vive en cuentas_x_pagar.pagos,
 * enlazado por pago_aplicacion, así que hay que resolverlo con una segunda
 * consulta en vez de embeberlo directo desde obligaciones. */
async function obtenerPagoDeObligacion(obligacionId: string) {
  const supabase = crearClienteServidor()
  const { data: aplicacion } = await supabase
    .schema('cuentas_x_pagar')
    .from('pago_aplicacion')
    .select('pago_id, monto_aplicado')
    .eq('obligacion_id', obligacionId)
    .maybeSingle()
  if (!aplicacion) return null
  const { data: pago } = await supabase
    .schema('cuentas_x_pagar')
    .from('pagos')
    .select(`numero_voucher, storage_path_voucher, storage_path_detraccion,
             voucher_reemplazado_cual, voucher_reemplazado_en, voucher_reemplazado_motivo,
             voucher_reemplazado_por,
             fecha_pago, moneda, cuenta_empresa_id,
             fecha_pago_corregida_de, fecha_pago_corregida_en,
             fecha_pago_corregida_motivo, fecha_pago_corregida_por`)
    .eq('id', aplicacion.pago_id)
    .maybeSingle()
  if (!pago) return null

  // Los nombres de quien reemplazó y de quien corrigió: cross-schema, así
  // que van en consultas aparte (mismo patrón del resto del módulo).
  const reemplazadoPorId = (pago as any).voucher_reemplazado_por as string | null
  const corregidaPorId = (pago as any).fecha_pago_corregida_por as string | null
  const cuentaEmpresaId = (pago as any).cuenta_empresa_id as string | null
  const [nombre, nombreCorrige, cuentaEmpresa] = await Promise.all([
    reemplazadoPorId ? nombreDePerfil(reemplazadoPorId) : Promise.resolve(null),
    corregidaPorId ? nombreDePerfil(corregidaPorId) : Promise.resolve(null),
    cuentaEmpresaId ? cuentaEmpresaDePago(cuentaEmpresaId) : Promise.resolve(null),
  ])
  return {
    ...(pago as any),
    reemplazadoPor: nombre,
    corregidaPor: nombreCorrige,
    cuentaEmpresa,
    // El monto que importa para la advertencia de cambio de mes es el
    // APLICADO a esta obligación, no el total del pago: uno puede cubrir varias.
    monto_aplicado: Number((aplicacion as any).monto_aplicado ?? 0),
  }
}

/**
 * La cuenta propia de un pago, en consulta aparte y no como embed de
 * `pagos`: si el caché de esquema de PostgREST no viera todavía la FK de la
 * migración 0075, un embed haría fallar la consulta ENTERA del pago y la
 * ficha dejaría de mostrarlo. Así, lo peor que pasa es que falte este dato.
 */
async function cuentaEmpresaDePago(id: string): Promise<{ nombre: string; numeroCuenta: string } | null> {
  const supabase = crearClienteServidor()
  const { data } = await supabase
    .schema('cuentas_x_pagar')
    .from('cuentas_bancarias_empresa')
    .select('nombre, numero_cuenta')
    .eq('id', id)
    .maybeSingle()
  return data ? { nombre: (data as any).nombre, numeroCuenta: (data as any).numero_cuenta } : null
}

async function obtenerOCBasica(ocId: string) {
  const supabase = crearClienteServidor()
  const { data } = await supabase.schema('compras').from('ordenes_compra').select('id, codigo').eq('id', ocId).maybeSingle()
  return data ?? null
}

async function obtenerRecepcionBasica(recepcionId: string) {
  const supabase = crearClienteServidor()
  const { data } = await supabase
    .schema('almacen')
    .from('recepciones')
    .select('id, storage_path_guia_recibida, storage_path_factura_proveedor')
    .eq('id', recepcionId)
    .maybeSingle()
  return data ?? null
}

async function mapaProductosPorOCItem(ocItemIds: string[]) {
  const supabase = crearClienteServidor()
  if (ocItemIds.length === 0) return new Map()
  const { data: items } = await supabase.schema('compras').from('ordenes_compra_items').select('id, producto_id').in('id', ocItemIds)
  const productoIdPorItem = new Map((items ?? []).map((i: any) => [i.id, i.producto_id]))
  const productos = await mapaProductosBasico([...new Set(productoIdPorItem.values())] as string[])
  const resultado = new Map<string, any>()
  for (const [ocItemId, productoId] of productoIdPorItem) resultado.set(ocItemId, productos.get(productoId) ?? null)
  return resultado
}

async function listarNotasCredito(obligacionId: string) {
  const supabase = crearClienteServidor()
  const { data } = await supabase
    .schema('compras')
    .from('notas_credito')
    .select('id, numero_nc, monto, motivo, aplicada')
    .eq('obligacion_id', obligacionId)
    .order('created_at', { ascending: false })
  return data ?? []
}

/**
 * Contabilidad da conformidad — regla 5: una obligación `origen = 'servicio'`
 * no puede pasar a 'conforme' sin una fila en `servicios.conformidad_servicio`
 * con `conforme = true` para su `os_id`, sin importar en qué orden se
 * subieron la factura y la conformidad (ver domain/servicio.ts).
 */
export async function darConformidad(obligacionId: string): Promise<void> {
  const perfil = await perfilActual()
  const puedeDarConformidad = perfil?.area === 'admin' || (perfil?.area === 'contabilidad' && perfil?.rol === 'admin')
  if (!puedeDarConformidad) {
    throw new Error('Solo Contabilidad (rol admin) puede dar conformidad a una obligación.')
  }

  const supabase = crearClienteServidor()
  const { data: obligacion, error } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select('id, estado, origen, os_id, created_by')
    .eq('id', obligacionId)
    .maybeSingle()
  if (error || !obligacion) throw new Error('No se encontró la obligación.')
  if (obligacion.estado !== 'registrada' && obligacion.estado !== 'observada') {
    throw new Error('Solo una obligación registrada u observada puede pasar a conforme.')
  }
  // Nadie da conformidad a lo que cargó él mismo (Pieza H). La autoridad
  // final queda exenta: no hay a quién derivarlo por encima de ella.
  const usuario = await exigirUsuario()
  if (!puedeDecidirSobre(perfil, usuario.id, obligacion.created_by ?? null)) {
    throw new Error(ERROR_AUTO_APROBACION)
  }

  if (obligacion.origen === 'servicio') {
    const { data: conformidad } = await supabase
      .schema('servicios')
      .from('conformidad_servicio')
      .select('id')
      .eq('os_id', obligacion.os_id)
      .eq('conforme', true)
      .maybeSingle()
    if (!conformidad) {
      throw new Error('El área usuaria todavía no dio conformidad de que el servicio se cumplió — no se puede dar conformidad sin eso.')
    }
  }

  const { error: errUpd } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .update({ estado: 'conforme', conformidad_por: usuario.id, conformidad_fecha: new Date().toISOString() })
    .eq('id', obligacionId)
  if (errUpd) throw new Error(`No se pudo dar conformidad: ${errUpd.message}`)
}

export type CategoriaPagoDirecto = { id: string; nombre: string }

export async function listarCategoriasPagoDirecto(): Promise<CategoriaPagoDirecto[]> {
  const supabase = crearClienteServidor()
  const { data, error } = await supabase
    .schema('cuentas_x_pagar')
    .from('categorias_pago_directo')
    .select('id, nombre')
    .eq('activo', true)
    .order('nombre')
  if (error) throw new Error(`No se pudieron listar las categorías de pago directo: ${error.message}`)
  return data ?? []
}

/**
 * "Pago directo" — origen `gasto_directo`: registra una obligación con
 * factura de proveedor sin pasar por Orden de Compra ni Orden de Servicio.
 * A diferencia de registrarObligacionDesdeRecepcion no hay conciliación de
 * 3 vías posible (no hay OC ni recepción contra qué comparar), así que
 * arranca siempre en 'registrada' — Contabilidad revisa y da conformidad a
 * mano, igual que con cualquier otra obligación.
 *
 * `fecha_vencimiento_real` se calcula desde la fecha de FACTURA (no hay
 * fecha de conformidad de recepción acá — la factura es el único hito real)
 * más la condición de pago del proveedor.
 */
/**
 * Las columnas de comprobante/IGV/detracción/retención de un Pago Directo.
 * Para un RxH (0084) el monto del recibo va en la base, sin IGV ni
 * detracción, y el 8% de 4ta se calcula contra la base — la constancia de
 * suspensión nunca viene del formulario. Para factura/boleta, lo de siempre.
 */
async function columnasDeComprobante(borrador: BorradorPagoDirecto, pendienteFactura: boolean) {
  if (borrador.tipoComprobante === 'rxh' && !pendienteFactura) {
    const rxh = await calcularRxhParaGuardar({
      fuente: borrador.proveedorFuente ?? 'compra',
      proveedorId: borrador.proveedorId,
      fechaRecibo: borrador.fechaFactura,
      monto: borrador.baseImponible,
      moneda: borrador.moneda,
      tipoCambio: borrador.tipoCambio,
      retenerIgual: borrador.retenerIgual,
    })
    return {
      tipo_comprobante: 'rxh' as const,
      base_imponible: rxh.monto,
      igv: 0,
      sin_igv: true,
      porcentaje_detraccion: null,
      monto_detraccion: 0,
      monto_retencion_4ta: rxh.retencion,
      motivo_retencion_4ta: rxh.motivo,
    }
  }
  return {
    tipo_comprobante: pendienteFactura ? null : borrador.tipoComprobante ?? 'factura',
    base_imponible: borrador.baseImponible,
    igv: igvSegun(borrador.baseImponible, borrador.sinIgv),
    sin_igv: !!borrador.sinIgv,
    porcentaje_detraccion: borrador.tieneDetraccion ? borrador.porcentajeDetraccion : null,
    monto_detraccion: borrador.tieneDetraccion ? borrador.montoDetraccion ?? 0 : 0,
    monto_retencion_4ta: 0,
    motivo_retencion_4ta: null,
  }
}

export async function registrarPagoDirecto(
  borrador: BorradorPagoDirecto,
): Promise<{ id: string; codigo: string; total: number }> {
  const usuario = await exigirUsuario()
  const supabase = crearClienteServidor()
  const fuente = borrador.proveedorFuente ?? 'compra'

  const { data: proveedor, error: errProv } =
    fuente === 'servicio'
      ? await supabase
          .schema('servicios')
          .from('proveedores_servicio')
          .select('id, razon_social, condicion_pago_dias')
          .eq('id', borrador.proveedorId)
          .maybeSingle()
      : await supabase
          .schema('compras')
          .from('proveedores')
          .select('id, razon_social, condicion_pago_dias')
          .eq('id', borrador.proveedorId)
          .maybeSingle()
  if (errProv || !proveedor) throw new Error('No se encontró el proveedor.')

  // Pieza F: la condición de pago que se eligió en la pantalla manda; el
  // valor del proveedor es solo la propuesta inicial. Se guarda en la fila
  // para que "Completar factura" (Pieza E) calcule el vencimiento con el
  // mismo número, no con el default que el proveedor tenga meses después.
  const condicionPagoDias = borrador.condicionPagoDias ?? proveedor.condicion_pago_dias

  // Pieza E: sin factura todavía no hay de dónde contar los días de crédito;
  // el vencimiento se calcula al completar la factura.
  const fechaVencimientoReal = borrador.pendienteFactura
    ? null
    : calcularFechaVencimientoReal(borrador.fechaFactura, condicionPagoDias)

  const numeroFacturaNormalizado = borrador.pendienteFactura ? null : normalizarNumeroFactura(borrador.numeroFactura)
  if (numeroFacturaNormalizado) {
    let qFacturaExistente = supabase
      .schema('cuentas_x_pagar')
      .from('obligaciones')
      .select('id')
      .eq('numero_factura', numeroFacturaNormalizado)
    qFacturaExistente =
      fuente === 'servicio'
        ? qFacturaExistente.eq('proveedor_servicio_id', borrador.proveedorId)
        : qFacturaExistente.eq('proveedor_id', borrador.proveedorId)
    const { data: facturaExistente } = await qFacturaExistente.maybeSingle()
    if (facturaExistente) {
      throw new Error(`Ya existe una obligación registrada con la factura ${numeroFacturaNormalizado} para este proveedor.`)
    }
  }

  const comprobante = await columnasDeComprobante(borrador, !!borrador.pendienteFactura)

  const { data: obligacion, error: errIns } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .insert({
      origen: 'gasto_directo',
      proveedor_id: fuente === 'compra' ? borrador.proveedorId : null,
      proveedor_servicio_id: fuente === 'servicio' ? borrador.proveedorId : null,
      categoria_pago_directo_id: borrador.categoriaId,
      numero_factura: numeroFacturaNormalizado,
      fecha_factura: borrador.pendienteFactura ? null : borrador.fechaFactura,
      moneda: borrador.moneda,
      tipo_cambio: borrador.tipoCambio,
      // Base, IGV (Pieza B2: antes faltaba y todo Pago Directo quedaba con
      // IGV 0), detracción declarada por quien registra (2026-09-07) y, si
      // es un RxH, la retención de 4ta — ver columnasDeComprobante.
      ...comprobante,
      condicion_pago_dias: condicionPagoDias,
      estado: borrador.pendienteFactura ? 'pendiente_factura' : 'registrada',
      fecha_vencimiento_real: fechaVencimientoReal,
      observaciones: borrador.descripcion,
      created_by: usuario.id,
      creador_correo: usuario.email ?? null,
    })
    .select('id, codigo, total')
    .single()

  if (errIns) {
    if (errIns.code === '23505') {
      throw new Error('Ya existe una obligación con ese número de factura para este proveedor.')
    }
    throw new Error(`No se pudo registrar el pago directo: ${errIns.message}`)
  }

  return { id: obligacion.id, codigo: obligacion.codigo, total: Number(obligacion.total) }
}


async function nombreDePerfil(id: string): Promise<string | null> {
  const supabase = crearClienteServidor()
  const { data } = await supabase.from('perfiles').select('nombre').eq('id', id).maybeSingle()
  return (data as any)?.nombre ?? null
}

/**
 * Lo que necesita la pantalla de EDICIÓN de un Pago Directo: campos que la
 * ficha no muestra (tipo de cambio, condición de pago, % de detracción) y
 * por eso `obtenerObligacion` no trae.
 *
 * Va aparte y no ensanchando el detalle porque son necesidades distintas:
 * la ficha muestra, el formulario reconstruye. Mezclarlas haría que toda
 * pantalla que lee una obligación cargue columnas que no usa.
 */
export async function obtenerPagoDirectoParaEditar(id: string): Promise<{
  fila: any
  proveedor: ProveedorDeFormulario | null
} | null> {
  const supabase = crearClienteServidor()
  const { data, error } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select(`id, codigo, origen, estado, categoria_pago_directo_id, observaciones, moneda,
             tipo_cambio, base_imponible, sin_igv, condicion_pago_dias, numero_factura,
             fecha_factura, porcentaje_detraccion, monto_detraccion,
             tipo_comprobante, motivo_retencion_4ta,
             proveedor_id, proveedor_servicio_id`)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer la obligación: ${error.message}`)
  if (!data) return null

  const fuente: 'compra' | 'servicio' = (data as any).proveedor_servicio_id ? 'servicio' : 'compra'
  const proveedorId = ((data as any).proveedor_id ?? (data as any).proveedor_servicio_id) as string | null

  let proveedor: ProveedorDeFormulario | null = null
  if (proveedorId) {
    const { data: p } =
      fuente === 'servicio'
        ? await supabase.schema('servicios').from('proveedores_servicio')
            .select('id, razon_social, condicion_pago_dias, moneda_principal').eq('id', proveedorId).maybeSingle()
        : await supabase.schema('compras').from('proveedores')
            .select('id, razon_social, condicion_pago_dias, moneda_principal').eq('id', proveedorId).maybeSingle()
    if (p) {
      proveedor = {
        id: (p as any).id,
        nombre: (p as any).razon_social,
        condicionPagoDias: (p as any).condicion_pago_dias ?? 30,
        moneda: (p as any).moneda_principal ?? 'PEN',
        fuente,
      }
    }
  }

  return { fila: data, proveedor }
}

/**
 * Editar un Pago Directo antes de que Contabilidad le dé conformidad o lo
 * rechace — ver la regla completa en domain/edicion.ts.
 *
 * Qué NO se toca acá, a propósito:
 *  - El `origen`: un Pago Directo no se convierte en otra cosa.
 *  - El ESTADO. En particular, "pendiente de factura" no se apaga ni se
 *    prende editando: pasar de cotización a factura real es
 *    `completarFacturaPagoDirecto`, que además recalcula el vencimiento.
 *    Si editar pudiera hacerlo, habría dos caminos para lo mismo y uno de
 *    los dos se olvidaría de recalcular.
 *  - Los adjuntos, que viven en su propio formulario.
 *
 * `total` y `neto_a_pagar` son columnas generadas sobre (base + igv), así
 * que se recalculan solas — por eso acá se escribe `igv` y nunca el total.
 */
export async function editarPagoDirecto(
  id: string,
  borrador: BorradorPagoDirecto
): Promise<{ montoAntes: number; montoDespues: number; codigo: string }> {
  const usuario = await exigirUsuario()
  const supabase = crearClienteServidor()

  const { data: actual, error } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select('id, codigo, origen, estado, total, condicion_pago_dias, creador_correo')
    .eq('id', id)
    .maybeSingle()
  if (error || !actual) throw new Error('No se encontró la obligación.')
  if (actual.origen !== 'gasto_directo') {
    throw new Error('Solo un Pago Directo se edita desde aquí.')
  }
  if (!puedeEditarseObligacion(actual.estado as EstadoObligacion)) throw new Error(ERROR_EDITAR_TARDE)

  const fuente = borrador.proveedorFuente ?? 'compra'
  const condicionPagoDias = borrador.condicionPagoDias ?? actual.condicion_pago_dias
  const pendienteFactura = actual.estado === 'pendiente_factura'

  // Con factura real, cambiar la fecha o la condición cambia el vencimiento:
  // recalcularlo acá es lo que evita que el dato quede viejo y contradiga a
  // la factura que se está corrigiendo.
  const fechaVencimientoReal = pendienteFactura
    ? null
    : calcularFechaVencimientoReal(borrador.fechaFactura, condicionPagoDias)

  const numeroFacturaNormalizado = pendienteFactura
    ? null
    : normalizarNumeroFactura(borrador.numeroFactura)

  const comprobante = await columnasDeComprobante(borrador, pendienteFactura)
  const { error: errUpd } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .update({
      proveedor_id: fuente === 'compra' ? borrador.proveedorId : null,
      proveedor_servicio_id: fuente === 'servicio' ? borrador.proveedorId : null,
      categoria_pago_directo_id: borrador.categoriaId,
      numero_factura: numeroFacturaNormalizado,
      fecha_factura: pendienteFactura ? null : borrador.fechaFactura,
      moneda: borrador.moneda,
      tipo_cambio: borrador.tipoCambio,
      ...comprobante,
      condicion_pago_dias: condicionPagoDias,
      fecha_vencimiento_real: fechaVencimientoReal,
      observaciones: borrador.descripcion,
      editado_por: usuario.id,
      editado_en: new Date().toISOString(),
    })
    .eq('id', id)
  if (errUpd) {
    if (errUpd.code === '23505') {
      throw new Error('Ya existe otra obligación con ese número de factura para este proveedor.')
    }
    throw new Error(`No se pudo guardar la edición: ${errUpd.message}`)
  }

  return {
    montoAntes: Number(actual.total),
    montoDespues: comprobante.base_imponible + comprobante.igv,
    codigo: actual.codigo,
  }
}

/**
 * Pieza E: llegó la factura que faltaba. Completa los datos reales, calcula
 * el vencimiento con la condición de pago que se guardó al registrar, y pasa
 * la obligación a `registrada` para que siga el embudo normal (conformidad →
 * propuesta → pago).
 */
export async function completarFacturaPagoDirecto(input: {
  obligacionId: string
  numeroFactura: string
  fechaFactura: string
  baseImponible: number
  /** Ver `igvSegun`: lo declara quien completa, mirando la factura real. */
  sinIgv?: boolean
}): Promise<void> {
  const supabase = crearClienteServidor()

  const { data: obligacion, error } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select('id, estado, proveedor_id, condicion_pago_dias')
    .eq('id', input.obligacionId)
    .maybeSingle()
  if (error || !obligacion) throw new Error('No se encontró la obligación.')
  if (obligacion.estado !== 'pendiente_factura') {
    throw new Error('Esta obligación ya tiene su factura registrada.')
  }

  const numeroFacturaNormalizado = normalizarNumeroFactura(input.numeroFactura)
  const { data: facturaExistente } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select('id')
    .eq('proveedor_id', obligacion.proveedor_id)
    .eq('numero_factura', numeroFacturaNormalizado)
    .maybeSingle()
  if (facturaExistente) {
    throw new Error(`Ya existe una obligación registrada con la factura ${numeroFacturaNormalizado} para este proveedor.`)
  }

  const { error: errUpd } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .update({
      numero_factura: numeroFacturaNormalizado,
      fecha_factura: input.fechaFactura,
      base_imponible: input.baseImponible,
      // La factura real manda: si llega gravada, deja de ser "sin IGV"
      // aunque la cotización se hubiera cargado así (y al revés).
      igv: igvSegun(input.baseImponible, input.sinIgv),
      sin_igv: !!input.sinIgv,
      estado: 'registrada',
      fecha_vencimiento_real: calcularFechaVencimientoReal(input.fechaFactura, obligacion.condicion_pago_dias ?? 0),
    })
    .eq('id', input.obligacionId)
  if (errUpd) throw new Error(`No se pudo completar la factura: ${errUpd.message}`)
}

/**
 * Sube la cotización que sustenta un Pago Directo registrado sin factura
 * (Pieza E) — mismo bucket y mismo patrón de path que el resto de los
 * documentos de compras (`legajos-compras`, `<YYYY>/<MM>/<codigo>/…`).
 * Best-effort: la obligación ya está creada cuando esto corre.
 */
export async function subirCotizacionPagoDirecto(obligacionId: string, codigo: string, archivo: File): Promise<boolean> {
  if (!archivo || archivo.size === 0) return false
  const supabase = crearClienteServidor()
  const nombreLimpio = archivo.name.replace(/[^a-zA-Z0-9._-]/g, '_')
  const path = `${anioMesStorageLima()}/${codigo}/cotizacion-${Date.now()}-${nombreLimpio}`

  const { error } = await supabase.storage.from('legajos-compras').upload(path, archivo, { contentType: archivo.type || undefined })
  if (error) return false

  const { error: errUpd } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .update({ cotizacion_storage_path: path })
    .eq('id', obligacionId)
  return !errUpd
}

/**
 * Sube el escaneo/PDF de la factura real de un Pago Directo (cuando SÍ hay
 * factura — lo opuesto de `subirCotizacionPagoDirecto`, que es para cuando
 * todavía no la emitieron). Mismo bucket y mismo patrón de path. Best-effort,
 * igual que el resto de los adjuntos del módulo.
 */
export async function subirFacturaPagoDirecto(obligacionId: string, codigo: string, archivo: File): Promise<boolean> {
  if (!archivo || archivo.size === 0) return false
  const supabase = crearClienteServidor()
  const nombreLimpio = archivo.name.replace(/[^a-zA-Z0-9._-]/g, '_')
  const path = `${anioMesStorageLima()}/${codigo}/factura-${Date.now()}-${nombreLimpio}`

  const { error } = await supabase.storage.from('legajos-compras').upload(path, archivo, { contentType: archivo.type || undefined })
  if (error) return false

  const { error: errUpd } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .update({ factura_storage_path: path })
    .eq('id', obligacionId)
  return !errUpd
}

/** Firma un link temporal (60s) para ver la cotización o la factura escaneada
 * de un Pago Directo — mismo bucket `legajos-compras` para las dos. */
export async function obtenerUrlLegajoPagoDirecto(storagePath: string): Promise<string> {
  const supabase = crearClienteServidor()
  const { data, error } = await supabase.storage.from('legajos-compras').createSignedUrl(storagePath, 60)
  if (error || !data) throw new Error(`No se pudo generar el enlace del archivo: ${error?.message ?? ''}`)
  return data.signedUrl
}

/**
 * Los dos finales de línea de un Pago Directo, que comparten todo salvo el
 * verbo (ver domain/obligacion.ts y la migración 0043):
 *
 *  - `anular`: quien lo cargó se equivocó y el registro no debió existir.
 *  - `rechazar`: Contabilidad lo revisó y lo devuelve — la contraparte
 *    negativa de "Dar conformidad".
 *
 * Desde 0043 los dos escriben un `estado` real ('anulada' / 'rechazada')
 * además de sus columnas de auditoría. Eso es lo que los saca solos de
 * `darConformidad` y de los candidatos a propuesta de pago: antes, con la
 * anulación solo en columnas laterales, la fila seguía en 'registrada' y
 * seguía siendo elegible para conformarse y pagarse.
 */
/** Cómo se nombra cada origen cortable en los mensajes de la pantalla. */
const NOMBRE_POR_ORIGEN: Record<string, string> = {
  gasto_directo: 'un Pago Directo',
  anticipo: 'un anticipo',
  reembolso: 'un reembolso',
}

const ETIQUETA_ORIGEN_CORTE: Record<string, string> = {
  gasto_directo: 'Pago directo',
  anticipo: 'Anticipo',
  reembolso: 'Reembolso',
}

/** El aviso por correo ya distingue los tres (ver domain/aviso-email.ts). */
const TIPO_AVISO_POR_ORIGEN: Record<string, 'pago_directo' | 'anticipo' | 'reembolso'> = {
  gasto_directo: 'pago_directo',
  anticipo: 'anticipo',
  reembolso: 'reembolso',
}

type CorteDePagoDirecto = {
  estado: Extract<EstadoObligacion, 'anulada' | 'rechazada'>
  /** Cómo se llama la acción en los mensajes de error de la pantalla. */
  sustantivo: 'anulación' | 'rechazo'
  puedeCortarse: (estado: EstadoObligacion) => boolean
  columnas: (usuarioId: string, motivo: string, ahora: string) => Record<string, unknown>
}

const CORTES: Record<'anular' | 'rechazar', CorteDePagoDirecto> = {
  anular: {
    estado: 'anulada',
    sustantivo: 'anulación',
    puedeCortarse: puedeAnularseObligacion,
    columnas: (usuarioId, motivo, ahora) => ({
      anulada_motivo: motivo,
      anulada_por: usuarioId,
      anulada_en: ahora,
    }),
  },
  rechazar: {
    estado: 'rechazada',
    sustantivo: 'rechazo',
    puedeCortarse: puedeRechazarseObligacion,
    columnas: (usuarioId, motivo, ahora) => ({
      rechazo_motivo: motivo,
      rechazada_por: usuarioId,
      rechazada_en: ahora,
    }),
  },
}

async function cortarPagoDirecto(id: string, motivo: string, accion: 'anular' | 'rechazar'): Promise<void> {
  const corte = CORTES[accion]
  if (!motivo.trim()) throw new Error(`El motivo ${accion === 'anular' ? 'de la anulación' : 'del rechazo'} es obligatorio.`)
  const usuario = await exigirUsuario()
  const perfil = await perfilActual()
  const supabase = crearClienteServidor()

  const { data: obligacion, error } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select('id, codigo, origen, estado, moneda, total, creador_correo, categoria_pago_directo_id, created_by')
    .eq('id', id)
    .maybeSingle()
  if (error || !obligacion) throw new Error('No se encontró la obligación.')
  // Antes decía `!== 'gasto_directo'`, herencia de cuando esta función solo
  // servía a Pago Directo. Un anticipo y un reembolso llegan por el mismo
  // camino (nacen 'registrada', los revisa Contabilidad) y no tienen otra
  // salida hacia atrás — ver ORIGENES_ANULABLES en domain/obligacion.ts.
  if (!esOrigenAnulable(obligacion.origen)) {
    throw new Error(
      `Un registro de origen "${obligacion.origen}" no se ${accion === 'anular' ? 'anula' : 'rechaza'} desde aquí — se hace desde el documento que lo originó.`
    )
  }
  const nombreRegistro = NOMBRE_POR_ORIGEN[obligacion.origen] ?? 'el registro'
  if (!corte.puedeCortarse(obligacion.estado as EstadoObligacion)) {
    throw new Error(
      `Ya no se puede ${accion}: está "${ETIQUETA_ESTADO[obligacion.estado as EstadoObligacion]}".`
    )
  }

  // Pieza G/H. Rechazar es una decisión de la autoridad y solo ella la
  // toma. Anular lo puede hacer también quien lo creó, pero únicamente
  // mientras Contabilidad no le haya dado conformidad todavía.
  if (accion === 'rechazar') {
    // Contabilidad entera, no solo rol admin (2026-09-19, mismo cambio que
    // abrió la conformidad a Beatriz). El chequeo de auto-aprobación de
    // abajo NO se relaja: sigue apoyado en `esAutoridadFinal`, así que
    // Beatriz puede rechazar lo ajeno pero no lo suyo.
    if (!esContabilidadDecisora(perfil)) {
      throw new Error(`Solo Contabilidad puede rechazar ${nombreRegistro}.`)
    }
    if (!puedeDecidirSobre(perfil, usuario.id, (obligacion as any).created_by ?? null)) {
      throw new Error(ERROR_AUTO_APROBACION)
    }
  } else if (
    !puedeAnular(
      esAutoridadFinal(perfil),
      usuario.id,
      (obligacion as any).created_by ?? null,
      autoridadYaDecidioPagoDirecto(obligacion.estado as string)
    )
  ) {
    throw new Error(
      (obligacion as any).created_by === usuario.id ? ERROR_ANULAR_TARDE : ERROR_ANULAR_AJENO
    )
  }

  const ahora = new Date().toISOString()
  const { error: errUpd } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .update({ estado: corte.estado, ...corte.columnas(usuario.id, motivo.trim(), ahora) })
    .eq('id', id)
  if (errUpd) throw new Error(`No se pudo registrar ${accion === 'anular' ? 'la anulación' : 'el rechazo'}: ${errUpd.message}`)

  const categoria = obligacion.categoria_pago_directo_id
    ? await obtenerCategoriaPagoDirectoBasica(obligacion.categoria_pago_directo_id)
    : null

  await avisarAnulacionSinRomper({
    accion: accion === 'anular' ? 'anulacion' : 'rechazo',
    tipo: TIPO_AVISO_POR_ORIGEN[obligacion.origen] ?? 'pago_directo',
    codigo: obligacion.codigo,
    monto: Number(obligacion.total),
    moneda: obligacion.moneda,
    referencia: categoria?.nombre ?? ETIQUETA_ORIGEN_CORTE[obligacion.origen] ?? 'Pago directo',
    motivo: motivo.trim(),
    anuladoPor: perfil?.nombre ?? usuario.email ?? 'alguien del ERP',
    filas: [{ etiqueta: 'Monto', valor: formatoMonto(Number(obligacion.total), obligacion.moneda) }],
    ruta: `/cuentas-por-pagar/${id}`,
    creadorCorreo: obligacion.creador_correo ?? null,
  })
}

/** Anular un Pago Directo por error de captura (Pieza D/K, sesión 2026-09-09). */
export async function anularPagoDirecto(id: string, motivo: string): Promise<void> {
  await cortarPagoDirecto(id, motivo, 'anular')
}

/** Contabilidad rechaza un Pago Directo al revisarlo — contraparte de `darConformidad`. */
export async function rechazarPagoDirecto(id: string, motivo: string): Promise<void> {
  await cortarPagoDirecto(id, motivo, 'rechazar')
}

/** Para la ficha de la OC: si ya se registró una factura, de acá sale el link a la obligación.
 * Devuelve la más reciente — se mantiene por compatibilidad con el flujo viejo
 * (una OC con una sola factura). Para el caso multi-recepción usar
 * `listarObligacionesPorOC`. */
export async function obtenerObligacionPorOC(ocId: string): Promise<{ id: string; codigo: string; estado: EstadoObligacion } | null> {
  const supabase = crearClienteServidor()
  const { data } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select('id, codigo, estado')
    .eq('oc_id', ocId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data ?? null
}

/** Una OC puede tener VARIAS obligaciones (una por factura parcial) —
 * usada en la ficha de la OC para listarlas todas, no solo la última. */
export async function listarObligacionesPorOC(
  ocId: string
): Promise<{ id: string; codigo: string; estado: EstadoObligacion; numero_factura: string | null; neto_a_pagar: number }[]> {
  const supabase = crearClienteServidor()
  const { data, error } = await supabase
    .schema('cuentas_x_pagar')
    .from('obligaciones')
    .select('id, codigo, estado, numero_factura, neto_a_pagar')
    .eq('oc_id', ocId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(`No se pudieron listar las obligaciones de la orden: ${error.message}`)
  return (data ?? []).map((o) => ({ ...o, neto_a_pagar: Number(o.neto_a_pagar) }))
}
