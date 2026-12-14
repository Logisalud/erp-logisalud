import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from './fetchAll';
import { retencionesPorDocumento } from './retenciones';

export { retencionesPorDocumento };

interface CanjeActivoInfo { canjeId: string; montoCanje: number }

/**
 * Clave del par (documento, letra) — la unidad de factoring desde que se
 * pueden factorizar letras. `letraId` nulo significa "la factura entera",
 * que es como funcionó siempre.
 *
 * Una letra puede estar repartida entre varias facturas (`letra_documento`
 * es muchos a muchos) y `v_cobros` calcula su saldo POR FACTURA, así que la
 * letra sola no alcanza como clave: hay que decir de qué factura.
 */
export const claveFactoring = (documentoId: string, letraId: string | null | undefined) =>
  `${documentoId}::${letraId ?? ''}`;

/**
 * Para los documentos dados, el canje a factoring ACTIVO (canje no
 * anulado) con su monto_canje — el valor que se acordó factorizar, que no
 * siempre es el saldo_pendiente completo (retención, % parcial, etc.).
 */
async function canjesActivosPorDocumento(db: SupabaseClient, documentoIds: string[]): Promise<Map<string, CanjeActivoInfo>> {
  if (documentoIds.length === 0) return new Map();

  // `.is('letra_id', null)`: estas funciones hablan del factoring de la
  // FACTURA. Un canje de una letra puntual no debe bloquear la factura
  // entera — tiene sus propias funciones, más abajo.
  const canjeFacturas = await fetchAll<{ documento_id: string; canje_id: string; monto_canje: number }>((from, to) =>
    db.from('factoring_canje_facturas').select('documento_id, canje_id, monto_canje').in('documento_id', documentoIds).is('letra_id', null).order('id').range(from, to)
  );
  if (canjeFacturas.length === 0) return new Map();

  const canjeIds = Array.from(new Set(canjeFacturas.map(c => c.canje_id)));
  const { data: canjes } = await db.from('factoring_canjes').select('id, anulado').in('id', canjeIds);
  const canjesActivos = new Set((canjes ?? []).filter(c => !c.anulado).map(c => c.id));

  const resultado = new Map<string, CanjeActivoInfo>();
  for (const cf of canjeFacturas) {
    if (canjesActivos.has(cf.canje_id)) resultado.set(cf.documento_id, { canjeId: cf.canje_id, montoCanje: Number(cf.monto_canje) || 0 });
  }
  return resultado;
}

/** Documentos con un canje a factoring ACTIVO (canje no anulado), haya tenido ingreso o no. */
export async function documentosEnFactoringActivo(db: SupabaseClient, documentoIds: string[]): Promise<Set<string>> {
  const mapa = await canjesActivosPorDocumento(db, documentoIds);
  return new Set(mapa.keys());
}

/** Documentos que ya tienen un ingreso al banco ACTIVO (ingreso no anulado) — ya se procesaron, aunque les quede saldo (factoring parcial). */
export async function documentosYaIngresados(db: SupabaseClient, documentoIds: string[]): Promise<Set<string>> {
  if (documentoIds.length === 0) return new Set();

  const ingresoFacturas = await fetchAll<{ documento_id: string; ingreso_id: string }>((from, to) =>
    db.from('factoring_ingreso_facturas').select('documento_id, ingreso_id').in('documento_id', documentoIds).is('letra_id', null).order('id').range(from, to)
  );
  if (ingresoFacturas.length === 0) return new Set();

  const ingresoIds = Array.from(new Set(ingresoFacturas.map(f => f.ingreso_id)));
  const { data: ingresos } = await db.from('factoring_ingresos').select('id, anulado').in('id', ingresoIds);
  const ingresosActivos = new Set((ingresos ?? []).filter(i => !i.anulado).map(i => i.id));

  const resultado = new Set<string>();
  for (const f of ingresoFacturas) {
    if (ingresosActivos.has(f.ingreso_id)) resultado.add(f.documento_id);
  }
  return resultado;
}

export interface PendienteDeIngreso { documentoId: string; montoCanje: number }

/**
 * Documentos con un canje activo que TODAVÍA no tuvieron su ingreso al
 * banco — son los que de verdad están "esperando" la Parte 2, y los únicos
 * sobre los que /api/pagos debe bloquear un pago normal. Una vez que una
 * factura tuvo su ingreso (aunque haya quedado saldo por un factoring
 * parcial), un pago normal sobre el resto es válido de nuevo.
 */
export async function documentosPendientesDeIngreso(db: SupabaseClient, documentoIds: string[]): Promise<Map<string, number>> {
  const canjesActivos = await canjesActivosPorDocumento(db, documentoIds);
  if (canjesActivos.size === 0) return new Map();
  const yaIngresados = await documentosYaIngresados(db, Array.from(canjesActivos.keys()));

  const resultado = new Map<string, number>();
  for (const [docId, info] of canjesActivos) {
    if (!yaIngresados.has(docId)) resultado.set(docId, info.montoCanje);
  }
  return resultado;
}

/* ------------------------------------------------------------------ *
 * Factoring de letras
 *
 * Mismo circuito que el de facturas, con la clave (documento, letra). Lo
 * que lo hace barato es que `pagos.letra_id` y la rama de letras de
 * `v_cobros` ya existen: el ingreso al banco de una letra factorizada es
 * un pago con `letra_id`, y la letra baja sola.
 * ------------------------------------------------------------------ */

interface CanjeLetraInfo { canjeId: string; montoCanje: number; documentoId: string; letraId: string }

async function canjesActivosDeLetras(db: SupabaseClient, documentoIds: string[]): Promise<Map<string, CanjeLetraInfo>> {
  if (documentoIds.length === 0) return new Map();

  const filas = await fetchAll<{ documento_id: string; letra_id: string; canje_id: string; monto_canje: number }>((from, to) =>
    db.from('factoring_canje_facturas')
      .select('documento_id, letra_id, canje_id, monto_canje')
      .in('documento_id', documentoIds).not('letra_id', 'is', null).order('id').range(from, to)
  );
  if (filas.length === 0) return new Map();

  const canjeIds = Array.from(new Set(filas.map(f => f.canje_id)));
  const { data: canjes } = await db.from('factoring_canjes').select('id, anulado').in('id', canjeIds);
  const activos = new Set((canjes ?? []).filter(c => !c.anulado).map(c => c.id));

  const resultado = new Map<string, CanjeLetraInfo>();
  for (const f of filas) {
    if (!activos.has(f.canje_id)) continue;
    resultado.set(claveFactoring(f.documento_id, f.letra_id), {
      canjeId: f.canje_id, montoCanje: Number(f.monto_canje) || 0,
      documentoId: f.documento_id, letraId: f.letra_id,
    });
  }
  return resultado;
}

/** Pares (documento, letra) con un canje de letra ACTIVO, haya tenido ingreso o no. */
export async function letrasEnFactoringActivo(db: SupabaseClient, documentoIds: string[]): Promise<Set<string>> {
  return new Set((await canjesActivosDeLetras(db, documentoIds)).keys());
}

/** Pares (documento, letra) que ya tuvieron su ingreso al banco ACTIVO. */
export async function letrasYaIngresadas(db: SupabaseClient, documentoIds: string[]): Promise<Set<string>> {
  if (documentoIds.length === 0) return new Set();

  const filas = await fetchAll<{ documento_id: string; letra_id: string; ingreso_id: string }>((from, to) =>
    db.from('factoring_ingreso_facturas')
      .select('documento_id, letra_id, ingreso_id')
      .in('documento_id', documentoIds).not('letra_id', 'is', null).order('id').range(from, to)
  );
  if (filas.length === 0) return new Set();

  const ingresoIds = Array.from(new Set(filas.map(f => f.ingreso_id)));
  const { data: ingresos } = await db.from('factoring_ingresos').select('id, anulado').in('id', ingresoIds);
  const activos = new Set((ingresos ?? []).filter(i => !i.anulado).map(i => i.id));

  const resultado = new Set<string>();
  for (const f of filas) if (activos.has(f.ingreso_id)) resultado.add(claveFactoring(f.documento_id, f.letra_id));
  return resultado;
}

/**
 * Pares (documento, letra) canjeados que TODAVÍA esperan el ingreso al
 * banco. Son los únicos sobre los que /api/pagos debe bloquear un abono
 * normal: el cobro ya no le corresponde al cliente sino al factor.
 */
export async function letrasPendientesDeIngreso(db: SupabaseClient, documentoIds: string[]): Promise<Map<string, number>> {
  const canjes = await canjesActivosDeLetras(db, documentoIds);
  if (canjes.size === 0) return new Map();
  const ingresadas = await letrasYaIngresadas(db, documentoIds);

  const resultado = new Map<string, number>();
  for (const [clave, info] of canjes) if (!ingresadas.has(clave)) resultado.set(clave, info.montoCanje);
  return resultado;
}

export interface FilaReporteFactoring {
  documento_id: string;
  comprobante: string;
  cliente_ruc: string;
  razon_social: string;
  fecha_vencimiento: string | null;
  monto: number;
  fecha_canje: string;
  dias_en_factoring: number;
}

/** Facturas actualmente esperando el ingreso al banco (Parte 3: reporte). */
export async function construirReporteFactoring(db: SupabaseClient, filtros: { cliente_ruc?: string | null }): Promise<FilaReporteFactoring[]> {
  const canjes = await fetchAll<{ id: string; cliente_ruc: string; fecha_canje: string; anulado: boolean }>((from, to) =>
    db.from('factoring_canjes').select('id, cliente_ruc, fecha_canje, anulado').eq('anulado', false).order('id').range(from, to)
  );
  if (canjes.length === 0) return [];

  const canjeIds = canjes.map(c => c.id);
  const canjeFacturas = await fetchAll<{ canje_id: string; documento_id: string; monto_canje: number }>((from, to) =>
    db.from('factoring_canje_facturas').select('canje_id, documento_id, monto_canje').in('canje_id', canjeIds).order('id').range(from, to)
  );

  const canjePorId = new Map(canjes.map(c => [c.id, c]));
  const documentoIds = Array.from(new Set(canjeFacturas.map(cf => cf.documento_id)));
  if (documentoIds.length === 0) return [];

  const yaIngresados = await documentosYaIngresados(db, documentoIds);

  let query = db
    .from('v_saldos')
    .select('id, comprobante, cliente_ruc, razon_social, fecha_vencimiento')
    .in('id', documentoIds);
  if (filtros.cliente_ruc) query = query.eq('cliente_ruc', filtros.cliente_ruc);

  const facturas = await fetchAll<{ id: string; comprobante: string; cliente_ruc: string; razon_social: string; fecha_vencimiento: string | null }>(
    (from, to) => query.range(from, to)
  );
  const facturaPorId = new Map(facturas.map(f => [f.id, f]));

  const hoy = new Date();
  const filas: FilaReporteFactoring[] = [];
  for (const cf of canjeFacturas) {
    if (yaIngresados.has(cf.documento_id)) continue; // ya se procesó — no es "en factoring" pendiente
    const factura = facturaPorId.get(cf.documento_id);
    if (!factura) continue; // no matchea el filtro de cliente
    const canje = canjePorId.get(cf.canje_id)!;
    const dias = Math.max(0, Math.floor((hoy.getTime() - new Date(canje.fecha_canje).getTime()) / 86400000));
    filas.push({
      documento_id: factura.id,
      comprobante: factura.comprobante,
      cliente_ruc: factura.cliente_ruc,
      razon_social: factura.razon_social,
      fecha_vencimiento: factura.fecha_vencimiento,
      monto: Number(cf.monto_canje) || 0,
      fecha_canje: canje.fecha_canje,
      dias_en_factoring: dias,
    });
  }

  filas.sort((a, b) => (a.fecha_vencimiento ?? '').localeCompare(b.fecha_vencimiento ?? ''));
  return filas;
}

/**
 * Registra la retención que se indicó al armar un canje (a letras o a
 * factoring).
 *
 * La escribe acá y no vía `/api/pagos` porque esa ruta rechaza —con razón—
 * cualquier pago sobre una factura con letras o en factoring: es la guarda
 * que evita que alguien registre ahí el pago del cliente. Esto no es el pago
 * del cliente: es la parte de la factura que el cliente retiene, y la sabe
 * justamente quien está armando el canje.
 *
 * Devuelve un aviso en texto si algo no se pudo registrar. El canje ya está
 * guardado para cuando esto corre: una retención que falla no puede tirar
 * abajo una operación que está bien, pero tampoco puede pasar en silencio.
 */
export async function registrarRetencionDeCanje(
  db: SupabaseClient,
  retenciones: Array<{ documento_id: string; monto: number }>,
  fecha: string,
  origen: 'letras' | 'factoring',
  registradoPor?: string | null,
): Promise<string | null> {
  const aRegistrar = retenciones.filter(r => Number(r.monto) > 0);
  if (aRegistrar.length === 0) return null;

  const etiqueta = origen === 'letras' ? 'canje a letras' : 'canje a factoring';
  const { error } = await db.from('pagos').insert(
    aRegistrar.map(r => ({
      documento_id: r.documento_id,
      monto: Number(r.monto),
      fecha_pago: fecha,
      referencia: `Retención IGV 3% (${etiqueta})`,
      voucher_path: null,
      tipo: 'retencion',
      registrado_por: registradoPor?.trim() || null,
    })),
  );

  if (error) return `El canje se registró, pero la retención no: ${error.message}`;
  return null;
}

// ──────────────────────── Reporteador de factoring ───────────────────────────

export interface FilaReporteFactoringCompleto {
  documento_id: string;
  canje_id: string;
  comprobante: string;
  cliente_ruc: string;
  razon_social: string;
  entidad: string | null;
  fecha_canje: string;
  /** La que toma la entidad financiera. Vacía en los canjes viejos. */
  fecha_vencimiento: string | null;
  /** La de la factura, para poder comparar las dos. */
  fecha_vencimiento_factura: string | null;
  monto: number;
  retencion: number;
  fecha_ingreso: string | null;
  estado: 'en_factoring' | 'ingresada' | 'anulada';
  dias_en_factoring: number;
  /**
   * El tramo que sigue después de que cobramos: el cliente le paga —o no—
   * a la entidad. No afecta el saldo de la factura (ya está en cero), pero
   * si el cliente no paga, el factor vuelve sobre nosotros.
   */
  pagado_al_factor: boolean;
  fecha_pago_al_factor: string | null;
  /** Días de atraso contra el vencimiento del factoring, si sigue sin pagar. */
  dias_atraso_al_factor: number | null;
  /**
   * El costo de la operación y lo que de verdad entró al banco, PRORRATEADOS
   * entre las facturas del ingreso según lo que se factorizó de cada una.
   *
   * Los gastos y el neto se registran por ingreso, no por factura, y un
   * ingreso puede juntar varias. Repartirlos permite que las columnas sumen
   * y que se pueda ver cuánto costó cada factura; los totales del ingreso se
   * recuperan sumando sus filas.
   */
  comision: number;
  garantia: number;
  otros_gastos: number;
  neto_recibido: number;
}

export interface FiltrosReporteFactoring {
  cliente_ruc?: string | null;
  /**
   * 'todos' | 'en_factoring' | 'ingresada' | 'anulada'.
   *
   * 'todos' significa **todo lo vigente**: deja afuera los canjes anulados.
   * Es a propósito. Una factura que se canjeó, se anuló y se volvió a
   * canjear aparecía DOS veces —una por cada canje— y el reporte parecía
   * tener duplicados: le pasó a la FFF1-2002 y a la FFF1-2488 de BOTICAS
   * PERU. Lo anulado se mira pidiéndolo, con estado = 'anulada'.
   */
  estado?: string | null;
  /** Rango sobre la fecha del canje. */
  desde?: string | null;
  hasta?: string | null;
}

/**
 * Todas las facturas que pasaron por factoring, en el estado en que están
 * hoy.
 *
 * Es el espejo del reporteador de letras, y existe porque el reporte que
 * había mostraba SOLO las que esperan el ingreso al banco: apenas entra la
 * plata desaparecen, así que con las 15 facturas de los 4 canjes ya
 * ingresadas la pantalla estaba vacía y no había forma de mirar para atrás.
 */
export async function construirReporteFactoringCompleto(
  db: SupabaseClient,
  filtros: FiltrosReporteFactoring,
): Promise<FilaReporteFactoringCompleto[]> {
  let qCanjes = db.from('factoring_canjes').select('id, cliente_ruc, fecha_canje, anulado');
  if (filtros.cliente_ruc) qCanjes = qCanjes.eq('cliente_ruc', filtros.cliente_ruc);
  if (filtros.desde) qCanjes = qCanjes.gte('fecha_canje', filtros.desde);
  if (filtros.hasta) qCanjes = qCanjes.lte('fecha_canje', filtros.hasta);

  const canjes = await fetchAll<{ id: string; cliente_ruc: string; fecha_canje: string; anulado: boolean }>(
    (from, to) => qCanjes.order('fecha_canje', { ascending: false }).order('id').range(from, to)
  );
  if (canjes.length === 0) return [];

  const canjeIds = canjes.map(c => c.id);
  const canjeFacturas = await fetchAll<{
    canje_id: string; documento_id: string; monto_canje: number; fecha_vencimiento: string | null;
    pagado_al_factor: boolean; fecha_pago_al_factor: string | null;
  }>(
    (from, to) => db.from('factoring_canje_facturas')
      .select('canje_id, documento_id, monto_canje, fecha_vencimiento, pagado_al_factor, fecha_pago_al_factor')
      .in('canje_id', canjeIds).order('id').range(from, to)
  );
  const documentoIds = Array.from(new Set(canjeFacturas.map(cf => cf.documento_id)));
  if (documentoIds.length === 0) return [];

  // El ingreso al banco de cada factura: su fecha y su entidad, que es la
  // que de verdad compró la factura.
  const ingresoFacturas = await fetchAll<{ documento_id: string; ingreso_id: string; monto_factorizado: number }>((from, to) =>
    db.from('factoring_ingreso_facturas').select('documento_id, ingreso_id, monto_factorizado').in('documento_id', documentoIds).order('id').range(from, to)
  );
  const ingresoIds = Array.from(new Set(ingresoFacturas.map(f => f.ingreso_id)));
  const { data: ingresos } = ingresoIds.length
    ? await db.from('factoring_ingresos').select('id, entidad, fecha_ingreso, anulado, monto_neto_recibido').in('id', ingresoIds)
    : { data: [] as Array<{ id: string; entidad: string; fecha_ingreso: string; anulado: boolean; monto_neto_recibido: number }> };
  const ingresoPorId = new Map((ingresos ?? []).map(i => [i.id, i]));

  // Los gastos y el neto viven en el INGRESO, no en la factura, y un ingreso
  // puede juntar varias. Se prorratean por lo factorizado de cada una, así
  // las columnas suman y se ve cuánto costó cada factura.
  const { data: gastos } = ingresoIds.length
    ? await db.from('factoring_gastos').select('ingreso_id, tipo, monto').in('ingreso_id', ingresoIds)
    : { data: [] as Array<{ ingreso_id: string; tipo: string; monto: number }> };
  const gastosPorIngreso = new Map<string, { comision: number; garantia: number; otros: number }>();
  for (const g of gastos ?? []) {
    const acc = gastosPorIngreso.get(g.ingreso_id) ?? { comision: 0, garantia: 0, otros: 0 };
    const monto = Number(g.monto) || 0;
    if (g.tipo === 'comision') acc.comision += monto;
    else if (g.tipo === 'garantia') acc.garantia += monto;
    else acc.otros += monto;
    gastosPorIngreso.set(g.ingreso_id, acc);
  }

  const totalFactorizadoPorIngreso = new Map<string, number>();
  for (const f of ingresoFacturas) {
    totalFactorizadoPorIngreso.set(
      f.ingreso_id,
      (totalFactorizadoPorIngreso.get(f.ingreso_id) ?? 0) + (Number(f.monto_factorizado) || 0),
    );
  }

  interface DatosIngreso {
    entidad: string; fecha_ingreso: string;
    comision: number; garantia: number; otros: number; neto: number;
  }
  const ingresoPorDocumento = new Map<string, DatosIngreso>();
  for (const f of ingresoFacturas) {
    const i = ingresoPorId.get(f.ingreso_id);
    if (!i || i.anulado) continue;
    const total = totalFactorizadoPorIngreso.get(f.ingreso_id) ?? 0;
    // Si el total diera 0 (no debería), se reparte en partes iguales antes
    // que dividir por cero y llenar el Excel de NaN.
    const parte = total > 0
      ? (Number(f.monto_factorizado) || 0) / total
      : 1 / Math.max(1, ingresoFacturas.filter(x => x.ingreso_id === f.ingreso_id).length);
    const g = gastosPorIngreso.get(f.ingreso_id) ?? { comision: 0, garantia: 0, otros: 0 };
    const r2 = (v: number) => Math.round(v * 100) / 100;
    ingresoPorDocumento.set(f.documento_id, {
      entidad: i.entidad,
      fecha_ingreso: i.fecha_ingreso,
      comision: r2(g.comision * parte),
      garantia: r2(g.garantia * parte),
      otros: r2(g.otros * parte),
      neto: r2((Number(i.monto_neto_recibido) || 0) * parte),
    });
  }

  const facturas = await fetchAll<{ id: string; comprobante: string; cliente_ruc: string; razon_social: string; fecha_vencimiento: string | null }>(
    (from, to) => db.from('v_saldos')
      .select('id, comprobante, cliente_ruc, razon_social, fecha_vencimiento')
      .in('id', documentoIds).order('id').range(from, to)
  );
  const facturaPorId = new Map(facturas.map(f => [f.id, f]));
  const retencionPorDocumento = await retencionesPorDocumento(db, documentoIds);

  const canjePorId = new Map(canjes.map(c => [c.id, c]));
  const hoy = new Date();
  const filas: FilaReporteFactoringCompleto[] = [];

  for (const cf of canjeFacturas) {
    const factura = facturaPorId.get(cf.documento_id);
    const canje = canjePorId.get(cf.canje_id);
    if (!factura || !canje) continue;

    const ingreso = ingresoPorDocumento.get(cf.documento_id) ?? null;
    const estado: FilaReporteFactoringCompleto['estado'] =
      ingreso ? 'ingresada' : canje.anulado ? 'anulada' : 'en_factoring';
    if (filtros.estado && filtros.estado !== 'todos') {
      if (filtros.estado !== estado) continue;
    } else if (estado === 'anulada') {
      continue;   // 'todos' = todo lo vigente; lo anulado se pide aparte
    }

    // Los días corren hasta que entra la plata; una factura ya ingresada
    // tiene los días que tardó, no los que pasaron desde entonces.
    const hasta = ingreso ? new Date(ingreso.fecha_ingreso) : hoy;
    const dias = Math.max(0, Math.floor((hasta.getTime() - new Date(canje.fecha_canje).getTime()) / 86400000));

    filas.push({
      documento_id: factura.id,
      canje_id: canje.id,
      comprobante: factura.comprobante,
      cliente_ruc: factura.cliente_ruc,
      razon_social: factura.razon_social,
      entidad: ingreso?.entidad ?? null,
      fecha_canje: canje.fecha_canje,
      fecha_vencimiento: cf.fecha_vencimiento,
      fecha_vencimiento_factura: factura.fecha_vencimiento,
      comision: ingreso?.comision ?? 0,
      garantia: ingreso?.garantia ?? 0,
      otros_gastos: ingreso?.otros ?? 0,
      neto_recibido: ingreso?.neto ?? 0,
      pagado_al_factor: !!cf.pagado_al_factor,
      fecha_pago_al_factor: cf.fecha_pago_al_factor,
      // Solo cuenta atraso mientras siga sin pagar y haya contra qué medirlo.
      dias_atraso_al_factor:
        !cf.pagado_al_factor && cf.fecha_vencimiento && estado === 'ingresada'
          ? Math.max(0, Math.floor((hoy.getTime() - new Date(cf.fecha_vencimiento).getTime()) / 86400000))
          : null,
      monto: Number(cf.monto_canje) || 0,
      retencion: retencionPorDocumento.get(cf.documento_id) ?? 0,
      fecha_ingreso: ingreso?.fecha_ingreso ?? null,
      estado,
      dias_en_factoring: dias,
    });
  }

  // Por vencimiento, como el de letras. El de la entidad manda; si no está,
  // el de la factura, que es el que vale en ese canje.
  filas.sort((a, b) =>
    (a.fecha_vencimiento ?? a.fecha_vencimiento_factura ?? '').localeCompare(
      b.fecha_vencimiento ?? b.fecha_vencimiento_factura ?? '')
  );
  return filas;
}
