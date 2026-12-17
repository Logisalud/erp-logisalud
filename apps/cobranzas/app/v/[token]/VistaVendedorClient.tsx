'use client';

import { Fragment, useState } from 'react';
import { diasEntre } from '@/lib/fechas';
import { mensajeDescuento, mensajeVencimiento, linkWhatsApp } from '@/lib/whatsapp';
import DetalleLetras, { LetraDetalle } from '@/components/DetalleLetras';

export interface FacturaVista {
  id: string;
  comprobante: string;
  cliente_ruc: string;
  razon_social: string;
  direccion: string | null;
  distrito: string | null;
  provincia: string | null;
  celular: string | null;
  zona: string | null;
  fecha_emision: string;
  fecha_venc: string | null;   // vencimiento efectivo (próxima letra si tiene)
  fecha_vencimiento_real: string | null; // vencimiento del documento (Nubefact), usado para el motor de descuento
  letra_fecha: string | null;  // fecha de la próxima letra pendiente, si aplica
  letras_vencidas: number;     // cuántas de sus letras ya pasaron su fecha sin pagarse (0 si no tiene letras o ninguna está vencida)
  tiene_letras: boolean;
  importe_total: number;
  total_nc: number;
  total_pagado: number;
  saldo_pendiente: number;
  vencido: number;             // suma de buckets 1-30..+90 de esta factura
  pct_descuento: number;       // 0, 0.015 o 0.03
  monto_descuento: number;
  monto_a_pagar_con_descuento: number;
}

/** Nota de crédito aplicada a una factura de la cartera del vendedor. */
export interface NotaCreditoVista {
  comprobante: string;
  fecha_emision: string;
  importe: number;
}

export interface ContadoVista {
  id: string;
  comprobante: string;
  cliente_ruc: string;
  razon_social: string;
  fecha_emision: string;
  importe: number;
}

export interface LetraVista {
  documento_id: string;
  comprobante: string;
  cliente_ruc: string;
  razon_social: string;
  distrito: string | null;
  numero_letra: string;
  importe: number;
  fecha_vencimiento: string;
  estado: 'en_cartera' | 'en_banco' | 'protestada';
}

/**
 * Factura que se vendió a una entidad de factoring y que el CLIENTE todavía
 * no le pagó a esa entidad. Logisalud ya cobró —por eso no aparece en la
 * cartera— pero el vendedor tiene que seguirla igual: si el cliente no le
 * paga al factor, el factor vuelve sobre nosotros. El vencimiento que manda
 * es el del contrato de factoring, no el de la factura.
 */
export interface FactoringVista {
  documento_id: string;
  comprobante: string;
  cliente_ruc: string;
  razon_social: string;
  distrito: string | null;
  entidad: string | null;
  monto: number;
  fecha_vencimiento: string;
}

export interface ItemMesVista {
  id: string;
  comprobante: string;
  cliente_ruc: string;
  razon_social: string;
  distrito: string | null;
  celular: string | null;
  fecha_venc: string;
  saldo_pendiente: number;
  tiene_letras: boolean;
}

const fmt = (n: number) =>
  'S/ ' + new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

const fmtFecha = (s: string | null) => {
  if (!s) return '—';
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
};

function diasParaVencer(fecha: string | null, hoyISO: string): number | null {
  if (!fecha) return null;
  const [y, m, d] = fecha.split('-').map(Number);
  const [hy, hm, hd] = hoyISO.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(hy, hm - 1, hd)) / 86400000);
}

function textoPlazo(dias: number | null): { txt: string; cls: string; color?: string } {
  if (dias === null) return { txt: 'sin fecha', cls: 'text-gray-400' };
  if (dias < 0) {
    const v = Math.abs(dias);
    return { txt: `vencido ${v} ${v === 1 ? 'día' : 'días'}`, cls: 'text-red-600 font-semibold' };
  }
  if (dias === 0) return { txt: 'vence hoy', cls: 'text-amber-600 font-semibold' };
  if (dias <= 7)  return { txt: `en ${dias} ${dias === 1 ? 'día' : 'días'}`, cls: 'text-amber-600 font-semibold' };
  return { txt: `en ${dias} días`, cls: 'font-medium', color: '#4BB168' };
}

function Plazo({ dias }: { dias: number | null }) {
  const p = textoPlazo(dias);
  return <span className={`text-xs ${p.cls}`} style={p.color ? { color: p.color } : undefined}>{p.txt}</span>;
}

// Primer nombre/razón corta para el saludo del mensaje: evita saludos con la
// razón social completa de empresas ("Hola CORPORACION FARMACEUTICA...").
function nombreSaludo(razonSocial: string): string {
  return razonSocial.split(/\s+/).slice(0, 2).join(' ');
}

// Registro ligero, fire-and-forget (igual que RegistrarAcceso): mide qué tanto
// se usan los botones durante el piloto, sin frenar el clic del vendedor.
function registrarEnvioWhatsapp(token: string, documento_id: string, tipo_mensaje: 'descuento' | 'vencimiento') {
  fetch('/api/whatsapp-enviado', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, documento_id, tipo_mensaje }),
    keepalive: true,
  }).catch(() => {});
}

// Botones de WhatsApp: solo se muestran si el vendedor está en el piloto
// (mostrarWhatsapp), hay celular cargado y la factura no tiene letras (esas
// se cobran marcando la letra, por otro canal). El vendedor solo ve el botón
// y decide si lo presiona — no hay envío automático.
function BotonesWhatsApp({ f, hoyISO, token, mostrarWhatsapp }: { f: FacturaVista; hoyISO: string; token: string; mostrarWhatsapp: boolean }) {
  if (!mostrarWhatsapp || !f.celular || f.tiene_letras || !f.fecha_vencimiento_real) return null;

  const diasReal = diasEntre(f.fecha_vencimiento_real, hoyISO);
  if (diasReal === null || diasReal < 0) return null; // vencida: ningún recordatorio de este tipo

  const mostrarDescuento = f.pct_descuento > 0;
  // "Próxima a vencer" = mismo umbral que el motor de descuento usa para dejar
  // de ofrecer descuento (< 7 días): ahí el recordatorio pasa a ser de vencimiento.
  const mostrarVencimiento = !mostrarDescuento && diasReal < 7;
  if (!mostrarDescuento && !mostrarVencimiento) return null;

  const nombre = nombreSaludo(f.razon_social);

  return (
    <div className="flex gap-2 mt-2">
      {mostrarDescuento && (
        <a
          href={linkWhatsApp(f.celular, mensajeDescuento({
            nombreCliente: nombre,
            comprobante: f.comprobante,
            saldoPendiente: f.saldo_pendiente,
            fechaVencimiento: f.fecha_vencimiento_real,
            montoDescuento: f.monto_descuento,
            montoAPagarConDescuento: f.monto_a_pagar_con_descuento,
          }))}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => registrarEnvioWhatsapp(token, f.id, 'descuento')}
          className="flex-1 text-center text-xs font-semibold text-white rounded-lg py-2 px-2.5"
          style={{ background: '#4BB168' }}
        >
          📱 Recordatorio de descuento
        </a>
      )}
      {mostrarVencimiento && (
        <a
          href={linkWhatsApp(f.celular, mensajeVencimiento({
            nombreCliente: nombre,
            comprobante: f.comprobante,
            saldoPendiente: f.saldo_pendiente,
            fechaVencimiento: f.fecha_vencimiento_real,
          }))}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => registrarEnvioWhatsapp(token, f.id, 'vencimiento')}
          className="flex-1 text-center text-xs font-semibold text-white rounded-lg py-2 px-2.5"
          style={{ background: '#6B7280' }}
        >
          📱 Recordatorio de vencimiento
        </a>
      )}
    </div>
  );
}

interface GrupoCliente {
  ruc: string;
  razon_social: string;
  distrito: string | null;
  facturas: FacturaVista[];
  direccion: string | null;
  provincia: string | null;
  saldo: number;
  vencido: number;
  morosidad: number;
}

/**
 * Dónde queda el cliente, para leerlo pegado a la dirección.
 *
 * Se agrega la provincia sólo cuando NO se llama igual que el distrito: para
 * un vendedor de Lima, "BELLAVISTA" solo no dice si es el Bellavista del
 * Callao o el de otra provincia, y "BELLAVISTA · CALLAO" sí. Repetir
 * "HUANCAYO · HUANCAYO" no agrega nada, así que se omite.
 */
function lugarDe(distrito: string | null, provincia: string | null): string | null {
  const d = distrito?.trim();
  const p = provincia?.trim();
  if (!d) return p || null;
  if (!p || p.toUpperCase() === d.toUpperCase()) return d;
  return `${d} · ${p}`;
}

function agrupar(facturas: FacturaVista[]): GrupoCliente[] {
  // Las facturas ya vienen ordenadas por fecha de vencimiento (más próxima primero);
  // el Map preserva ese orden, así los grupos quedan ordenados por su factura más urgente.
  const map = new Map<string, GrupoCliente>();
  for (const f of facturas) {
    let g = map.get(f.cliente_ruc);
    if (!g) {
      g = { ruc: f.cliente_ruc, razon_social: f.razon_social, distrito: f.distrito, direccion: f.direccion, provincia: f.provincia, facturas: [], saldo: 0, vencido: 0, morosidad: 0 };
      map.set(f.cliente_ruc, g);
    }
    g.facturas.push(f);
    g.saldo += f.saldo_pendiente;
    g.vencido += f.vencido;
  }
  for (const g of map.values()) g.morosidad = g.saldo > 0 ? Math.round(g.vencido / g.saldo * 100) : 0;
  return [...map.values()];
}

interface GrupoZona {
  zona: string;
  facturas: FacturaVista[];
  saldo: number;
  vencido: number;
  morosidad: number;
}

// Desglose por zona: solo tiene sentido mostrarlo cuando el vendedor cubre
// más de una (ej. heredó una zona adicional de otro vendedor) — para uno
// con una sola zona sería un duplicado exacto del total general.
function agruparPorZona(facturas: FacturaVista[]): GrupoZona[] {
  const map = new Map<string, GrupoZona>();
  for (const f of facturas) {
    const zona = f.zona ?? 'Sin zona';
    let g = map.get(zona);
    if (!g) { g = { zona, facturas: [], saldo: 0, vencido: 0, morosidad: 0 }; map.set(zona, g); }
    g.facturas.push(f);
    g.saldo += f.saldo_pendiente;
    g.vencido += f.vencido;
  }
  for (const g of map.values()) g.morosidad = g.saldo > 0 ? Math.round(g.vencido / g.saldo * 100) : 0;
  return [...map.values()].sort((a, b) => b.saldo - a.saldo);
}

export default function VistaVendedorClient({
  facturas, hoyISO, total, totalNc, totalPagado, totalImporte, contado, contadoTotal, letras, letrasDetalle, notasCredito, factoring, cobranzaMes, token, mostrarWhatsapp,
}: {
  facturas: FacturaVista[];
  hoyISO: string;
  total: number;
  totalNc: number;
  totalPagado: number;
  totalImporte: number;
  contado: ContadoVista[];
  contadoTotal: number;
  letras: LetraVista[];
  /** Todas las letras de cada factura (pagadas incluidas), por documento_id. */
  letrasDetalle: Record<string, LetraDetalle[]>;
  /** Notas de crédito aplicadas a cada factura, por documento_id. */
  notasCredito: Record<string, NotaCreditoVista[]>;
  /** Facturas en factoring que el cliente todavía no le pagó a la entidad. */
  factoring: FactoringVista[];
  cobranzaMes: ItemMesVista[];
  token: string;
  mostrarWhatsapp: boolean;
}) {
  const [vista, setVista] = useState<'tarjetas' | 'tabla' | 'contado' | 'letras' | 'factoring' | 'mes' | 'zona'>('tarjetas');
  // Qué tarjetas tienen el detalle de letras abierto. Arranca vacío: la
  // tarjeta tiene que seguir cabiendo en una pantalla de celular.
  const [expandidas, setExpandidas] = useState<Set<string>>(new Set());
  const toggleExpandir = (id: string) =>
    setExpandidas(prev => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id); else s.add(id);
      return s;
    });
  // Igual para el detalle de notas de crédito: estado aparte, así abrir las
  // NC no despliega las letras de la misma tarjeta ni al revés.
  const [ncAbiertas, setNcAbiertas] = useState<Set<string>>(new Set());
  const toggleNc = (id: string) =>
    setNcAbiertas(prev => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id); else s.add(id);
      return s;
    });

  const grupos = facturas.length ? agrupar(facturas) : [];
  const totalVencido = facturas.reduce((s, f) => s + f.vencido, 0);
  const hayFacturasConLetras = facturas.some(f => f.tiene_letras);
  const zonasUnicas = new Set(facturas.map(f => f.zona).filter((z): z is string => !!z));
  const hayVariasZonas = zonasUnicas.size > 1;
  const gruposZona = hayVariasZonas ? agruparPorZona(facturas) : [];

  const carteraAlDia = (
    <div className="max-w-2xl mx-auto bg-white rounded-xl border border-gray-200 p-8 mt-3 text-center">
      <p className="text-3xl mb-2">🎉</p>
      <p className="font-oswald text-lg text-gray-700">¡Cartera al día!</p>
      <p className="text-gray-500 text-sm mt-1">No tienes clientes con deuda pendiente.</p>
    </div>
  );

  const opciones: { key: 'tarjetas' | 'tabla' | 'contado' | 'letras' | 'factoring' | 'mes' | 'zona'; label: string }[] = [
    { key: 'tarjetas', label: 'Tarjetas' },
    { key: 'tabla', label: 'Tabla' },
    { key: 'contado', label: `Contado${contado.length ? ` (${contado.length})` : ''}` },
    { key: 'letras', label: `Letras${letras.length ? ` (${letras.length})` : ''}` },
    ...(factoring.length ? [{ key: 'factoring' as const, label: `Factoring (${factoring.length})` }] : []),
    { key: 'mes', label: `Este mes${cobranzaMes.length ? ` (${cobranzaMes.length})` : ''}` },
    ...(hayVariasZonas ? [{ key: 'zona' as const, label: 'Por Zona' }] : []),
  ];

  return (
    <>
      {/* Toggle: cobranza (Tarjetas/Tabla) + Contado (informativo) */}
      <div className="max-w-2xl mx-auto mt-4 print:hidden">
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm">
          {opciones.map(o => (
            <button
              key={o.key}
              onClick={() => setVista(o.key)}
              className={`px-4 py-1.5 rounded-md font-medium transition ${
                vista === o.key ? 'text-white' : 'text-gray-500 hover:text-gray-700'
              }`}
              style={vista === o.key ? { background: 'linear-gradient(135deg, #4BB168 0%, #4ABCC2 100%)' } : undefined}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      {hayFacturasConLetras && (vista === 'tarjetas' || vista === 'tabla') && (
        <p className="max-w-2xl mx-auto mt-2 text-[11px] text-gray-400 print:hidden">
          💡 Las facturas canjeadas por letra usan la fecha de cada letra, no la fecha original de la factura.
          Solo las letras ya vencidas sin pagar cuentan como mora — las que aún no llegan a su fecha, no.
        </p>
      )}

      {vista === 'tarjetas' && (facturas.length === 0 ? carteraAlDia : (
        <div className="max-w-2xl mx-auto mt-3 space-y-2">
          {facturas.map(f => {
            const dias = diasParaVencer(f.fecha_venc, hoyISO);
            const abierta = expandidas.has(f.id);
            const ncs = notasCredito[f.id] ?? [];
            const ncAbierta = ncAbiertas.has(f.id);
            const totalNcFactura = ncs.reduce((s, n) => s + n.importe, 0);
            return (
              <div key={f.id} className="bg-white rounded-xl border border-gray-200 px-3.5 py-2.5 print:border-gray-300 print:break-inside-avoid">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-gray-800 text-sm font-semibold truncate">{f.razon_social}</p>
                  <p className="font-oswald text-base text-gray-800 shrink-0">{fmt(f.saldo_pendiente)}</p>
                </div>
                <p className="text-gray-400 text-[11px] mt-0.5">
                  RUC {f.cliente_ruc}
                  {!f.direccion && lugarDe(f.distrito, f.provincia) && (
                    <span className="text-gray-500"> · {lugarDe(f.distrito, f.provincia)}</span>
                  )}
                </p>
                {/*
                  Dirección y distrito juntos, en su propia línea y sin
                  truncar: el vendedor los usa para ir a cobrar, y una
                  dirección cortada a la mitad ("AV. LOS PROCERES N° 4…") no
                  lleva a ningún lado. El distrito va acá y no al lado del RUC
                  porque es parte de la dirección: "Av. Los Virreyes Mza B" sin
                  distrito no dice si es Jesús María o el Callao. Cuando no hay
                  dirección, el distrito sube a la línea del RUC para no perderse.
                */}
                {f.direccion && (
                  <p className="text-gray-500 text-[11px] mt-0.5 leading-snug">
                    {f.direccion}
                    {lugarDe(f.distrito, f.provincia) && (
                      <span className="text-gray-400"> · {lugarDe(f.distrito, f.provincia)}</span>
                    )}
                  </p>
                )}
                <div className="flex items-baseline justify-between gap-3 mt-0.5">
                  <p className="text-gray-400 text-xs font-mono shrink-0">{f.comprobante}</p>
                  {f.tiene_letras ? (
                    // El resumen de letras es el botón: es lo que el vendedor
                    // quiere abrir, y así el área táctil es toda la línea y no
                    // una flechita de 12px.
                    <button
                      type="button"
                      onClick={() => toggleExpandir(f.id)}
                      aria-expanded={abierta}
                      className="text-xs text-right flex items-baseline gap-1.5 print:hidden"
                    >
                      {f.letras_vencidas > 0 ? (
                        <span className="text-red-600 font-semibold">
                          ⚠ {f.letras_vencidas} {f.letras_vencidas === 1 ? 'letra vencida' : 'letras vencidas'}
                        </span>
                      ) : (
                        <span style={{ color: '#4ABCC2' }}>Próxima letra: {fmtFecha(f.fecha_venc)}</span>
                      )}
                      <span className="font-bold shrink-0" style={{ color: '#4ABCC2' }}>{abierta ? '▼' : '▶'}</span>
                    </button>
                  ) : (
                    <p className="text-xs text-right">
                      <span className="text-gray-400">Vence {fmtFecha(f.fecha_venc)}</span>
                      <span className="mx-1 text-gray-300">·</span>
                      <Plazo dias={dias} />
                    </p>
                  )}
                  {/* En papel no hay nada que desplegar: el resumen se imprime igual. */}
                  {f.tiene_letras && (
                    <p className="text-xs text-right hidden print:block">
                      {f.letras_vencidas > 0
                        ? `${f.letras_vencidas} ${f.letras_vencidas === 1 ? 'letra vencida' : 'letras vencidas'}`
                        : `Próxima letra: ${fmtFecha(f.fecha_venc)}`}
                    </p>
                  )}
                </div>
                {abierta && (
                  <div className="mt-2 -mx-3.5 px-3.5 pt-2.5 pb-1 bg-teal-50/40 border-t border-teal-100">
                    <DetalleLetras
                      letras={letrasDetalle[f.id] ?? []}
                      comprobante={f.comprobante}
                      hoyISO={hoyISO}
                    />
                  </div>
                )}
                {/*
                  Notas de crédito: el saldo de arriba ya viene rebajado, pero
                  sin esto el vendedor no sabe por qué una factura de S/ 168
                  cobra S/ 23,99 ni qué NC mencionarle al cliente. Toda la
                  línea es el botón, como el resumen de letras.
                */}
                {ncs.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => toggleNc(f.id)}
                      aria-expanded={ncAbierta}
                      className="w-full mt-1 text-xs flex items-baseline justify-between gap-3 print:hidden"
                    >
                      <span className="text-green-600">
                        {ncs.length === 1 ? 'Nota de crédito aplicada' : `${ncs.length} notas de crédito aplicadas`}
                      </span>
                      <span className="flex items-baseline gap-1.5 shrink-0">
                        <span className="text-green-600 font-semibold tabular-nums">− {fmt(totalNcFactura)}</span>
                        <span className="font-bold text-green-600">{ncAbierta ? '▼' : '▶'}</span>
                      </span>
                    </button>
                    {/* En papel no hay nada que desplegar: se imprime siempre. */}
                    <div className={`mt-1.5 -mx-3.5 px-3.5 py-2 bg-green-50/60 border-t border-green-100 ${ncAbierta ? '' : 'hidden print:block'}`}>
                      <p className="text-[11px] text-gray-500 mb-1">
                        Factura {f.comprobante} por {fmt(f.importe_total)}
                      </p>
                      <ul className="space-y-0.5">
                        {ncs.map(n => (
                          <li key={n.comprobante} className="flex items-baseline justify-between gap-3 text-xs">
                            <span className="text-gray-700">
                              <span className="font-mono">{n.comprobante}</span>
                              <span className="text-gray-400"> · {fmtFecha(n.fecha_emision)}</span>
                            </span>
                            <span className="text-green-600 tabular-nums shrink-0">− {fmt(n.importe)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </>
                )}
                <BotonesWhatsApp f={f} hoyISO={hoyISO} token={token} mostrarWhatsapp={mostrarWhatsapp} />
              </div>
            );
          })}
        </div>
      ))}

      {vista === 'tabla' && (facturas.length === 0 ? carteraAlDia : (
        <div className="mt-3">
          <style>{'@media print{@page{size:landscape;margin:8mm}}'}</style>
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white print:border-gray-300 print:overflow-visible">
            <table className="w-full min-w-[920px] print:min-w-0 text-xs">
              <thead>
                <tr className="text-[11px] uppercase tracking-wide text-gray-500 bg-gray-50 print:bg-gray-100">
                  <th className="px-3 py-2.5 text-left font-semibold">Comprobante</th>
                  <th className="px-3 py-2.5 text-left font-semibold">Emisión</th>
                  <th className="px-3 py-2.5 text-left font-semibold">Vencimiento</th>
                  <th className="px-3 py-2.5 text-left font-semibold">Plazo</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Importe</th>
                  <th className="px-3 py-2.5 text-right font-semibold text-green-600">N. Crédito</th>
                  <th className="px-3 py-2.5 text-right font-semibold text-blue-500">Pagado</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Saldo</th>
                  <th className="px-3 py-2.5 text-right font-semibold text-red-600">Vencido</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {grupos.map(g => (
                  <Fragment key={g.ruc}>
                    <tr className="bg-teal-50/40 print:bg-gray-50 print:break-inside-avoid">
                      <td colSpan={9} className="px-3 py-2">
                        <div className="flex items-baseline justify-between gap-3 flex-wrap">
                          <div className="min-w-0">
                            <span className="font-semibold text-gray-800">{g.razon_social}</span>
                            <span className="text-gray-400 text-[11px] ml-2">
                              RUC {g.ruc}
                              {!g.direccion && lugarDe(g.distrito, g.provincia) && (
                                <> · {lugarDe(g.distrito, g.provincia)}</>
                              )}
                            </span>
                            {/* Dirección y distrito juntos: es a dónde hay que ir a cobrar. */}
                            {g.direccion && (
                              <p className="text-gray-500 text-[11px] mt-0.5 leading-snug">
                                {g.direccion}
                                {lugarDe(g.distrito, g.provincia) && (
                                  <span className="text-gray-400"> · {lugarDe(g.distrito, g.provincia)}</span>
                                )}
                              </p>
                            )}
                          </div>
                          <span className={`text-[11px] font-semibold shrink-0 ${g.morosidad >= 30 ? 'text-red-600' : 'text-gray-500'}`}>
                            Morosidad {g.morosidad}% · saldo {fmt(g.saldo)}
                          </span>
                        </div>
                      </td>
                    </tr>
                    {g.facturas.map(f => {
                      const dias = diasParaVencer(f.fecha_venc, hoyISO);
                      const p = textoPlazo(dias);
                      return (
                        <tr key={f.id} className="hover:bg-gray-50 print:break-inside-avoid">
                          <td className="px-3 py-2 font-mono text-gray-700 whitespace-nowrap">
                            {f.comprobante}
                            {f.tiene_letras && <span className="ml-1.5 font-sans" style={{ color: '#4ABCC2' }}>letra</span>}
                          </td>
                          <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{fmtFecha(f.fecha_emision)}</td>
                          <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{fmtFecha(f.fecha_venc)}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {f.tiene_letras ? (
                              f.letras_vencidas > 0 ? (
                                <span className="text-red-600 font-semibold">
                                  ⚠ {f.letras_vencidas} {f.letras_vencidas === 1 ? 'vencida' : 'vencidas'}
                                </span>
                              ) : (
                                <span style={{ color: '#4ABCC2' }}>próx. letra</span>
                              )
                            ) : (
                              <span className={p.cls} style={p.color ? { color: p.color } : undefined}>{p.txt}</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-gray-600 whitespace-nowrap">{fmt(f.importe_total)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-green-600 whitespace-nowrap">{f.total_nc > 0 ? fmt(f.total_nc) : '—'}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-blue-500 whitespace-nowrap">{f.total_pagado > 0 ? fmt(f.total_pagado) : '—'}</td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold text-gray-800 whitespace-nowrap">{fmt(f.saldo_pendiente)}</td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold text-red-600 whitespace-nowrap">{f.vencido > 0.005 ? fmt(f.vencido) : '—'}</td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-gray-200 bg-gray-50 print:bg-gray-100 font-semibold text-gray-800">
                  <td className="px-3 py-2.5" colSpan={4}>TOTAL GENERAL · {facturas.length} {facturas.length === 1 ? 'documento' : 'documentos'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{fmt(totalImporte)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-green-600">{fmt(totalNc)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-blue-500">{fmt(totalPagado)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums" style={{ color: '#4BB168' }}>{fmt(total)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-red-600">{fmt(totalVencido)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ))}

      {vista === 'contado' && (
        <div className="max-w-2xl mx-auto mt-3">
          {/* Encabezado informativo: total de ventas al contado saldadas */}
          <div className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-wider" style={{ color: '#4ABCC2' }}>Ventas al contado · informativo</p>
              <p className="text-gray-500 text-xs mt-0.5">Facturas CONTADO ya saldadas — no es deuda por cobrar.</p>
            </div>
            <div className="text-right shrink-0">
              <p className="font-oswald text-xl" style={{ color: '#4BB168' }}>{fmt(contadoTotal)}</p>
              <p className="text-[11px] text-gray-400">{contado.length} {contado.length === 1 ? 'factura' : 'facturas'}</p>
            </div>
          </div>

          {contado.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 p-8 mt-2 text-center">
              <p className="text-gray-500 text-sm">Sin ventas al contado registradas.</p>
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              {contado.map(c => (
                <div key={c.id} className="bg-white rounded-xl border border-gray-200 px-3.5 py-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-gray-800 text-sm font-semibold truncate">{c.razon_social}</p>
                    <p className="font-oswald text-base text-gray-800 shrink-0">{fmt(c.importe)}</p>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 mt-0.5">
                    <p className="text-gray-400 text-xs font-mono">{c.comprobante} · RUC {c.cliente_ruc}</p>
                    <p className="text-xs text-gray-400">{fmtFecha(c.fecha_emision)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {vista === 'letras' && (
        <div className="max-w-2xl mx-auto mt-3">
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <p className="text-[11px] uppercase tracking-wider" style={{ color: '#4ABCC2' }}>Letras por cobrar</p>
            <p className="text-gray-500 text-xs mt-0.5">
              Facturas canjeadas por letra(s) — el cobro sigue estas fechas, no el vencimiento original de la factura.
            </p>
          </div>

          {letras.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 p-8 mt-2 text-center">
              <p className="text-gray-500 text-sm">No tienes letras pendientes.</p>
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              {letras.map(l => {
                const dias = diasParaVencer(l.fecha_vencimiento, hoyISO);
                const p = textoPlazo(dias);
                return (
                  <div key={`${l.documento_id}-${l.numero_letra}`} className="bg-white rounded-xl border border-gray-200 px-3.5 py-2.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-gray-800 text-sm font-semibold truncate">{l.razon_social}</p>
                      <p className="font-oswald text-base text-gray-800 shrink-0">{fmt(l.importe)}</p>
                    </div>
                    <p className="text-gray-400 text-[11px] mt-0.5">
                      RUC {l.cliente_ruc}{l.distrito && <span className="text-gray-500"> · {l.distrito}</span>}
                    </p>
                    <div className="flex items-baseline justify-between gap-3 mt-0.5">
                      <p className="text-gray-400 text-xs font-mono">
                        {l.comprobante} · letra {l.numero_letra}
                        {l.estado === 'en_banco'    && <span className="ml-1.5 font-sans" style={{ color: '#4ABCC2' }}>en banco</span>}
                        {l.estado === 'protestada'  && <span className="ml-1.5 font-sans text-red-600 font-semibold">protestada</span>}
                      </p>
                      <p className="text-xs text-right">
                        <span className="text-gray-400">Vence {fmtFecha(l.fecha_vencimiento)}</span>
                        <span className="mx-1 text-gray-300">·</span>
                        <Plazo dias={dias} />
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {vista === 'factoring' && (
        <div className="max-w-2xl mx-auto mt-3">
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <p className="text-[11px] uppercase tracking-wider" style={{ color: '#4ABCC2' }}>Facturas en factoring</p>
            <p className="text-gray-500 text-xs mt-0.5">
              Estas facturas ya las cobramos de la entidad financiera, así que no están en tu
              cartera. Pero el cliente todavía <strong>no le pagó a la entidad</strong> — y si no
              paga, la factura nos vuelve. La fecha que manda es la del factoring, no la de la
              factura.
            </p>
          </div>

          <div className="mt-2 space-y-2">
            {factoring.map(f => {
              const dias = diasParaVencer(f.fecha_vencimiento, hoyISO);
              return (
                <div key={f.documento_id} className="bg-white rounded-xl border border-gray-200 px-3.5 py-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-gray-800 text-sm font-semibold truncate">{f.razon_social}</p>
                    <p className="font-oswald text-base text-gray-800 shrink-0">{fmt(f.monto)}</p>
                  </div>
                  <p className="text-gray-400 text-[11px] mt-0.5">
                    RUC {f.cliente_ruc}{f.distrito && <span className="text-gray-500"> · {f.distrito}</span>}
                  </p>
                  <div className="flex items-baseline justify-between gap-3 mt-0.5">
                    <p className="text-gray-400 text-xs font-mono">
                      {f.comprobante}
                      {/* La palabra "factoring" va siempre, igual que una letra
                          dice "protestada" o "en banco": el nombre de la
                          entidad solo no le dice al vendedor en qué situación
                          está la factura. */}
                      <span className="ml-1.5 font-sans font-semibold" style={{ color: '#4ABCC2' }}>factoring</span>
                      {f.entidad && <span className="ml-1 font-sans text-gray-400">· {f.entidad}</span>}
                    </p>
                    <p className="text-xs text-right">
                      <span className="text-gray-400">Vence {fmtFecha(f.fecha_vencimiento)}</span>
                      <span className="mx-1 text-gray-300">·</span>
                      <Plazo dias={dias} />
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {vista === 'mes' && (
        <div className="max-w-2xl mx-auto mt-3">
          <div className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-wider" style={{ color: '#4ABCC2' }}>Cobranza del mes</p>
              <p className="text-gray-500 text-xs mt-0.5">A quién ir a cobrar este mes — vencen (o su próxima letra vence) dentro del mes actual.</p>
            </div>
            <div className="text-right shrink-0">
              <p className="font-oswald text-xl" style={{ color: '#4BB168' }}>{fmt(cobranzaMes.reduce((s, i) => s + i.saldo_pendiente, 0))}</p>
              <p className="text-[11px] text-gray-400">{cobranzaMes.length} {cobranzaMes.length === 1 ? 'documento' : 'documentos'}</p>
            </div>
          </div>

          {cobranzaMes.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 p-8 mt-2 text-center">
              <p className="text-gray-500 text-sm">No tienes cobranza pendiente que venza este mes.</p>
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              {cobranzaMes.map(i => {
                const dias = diasParaVencer(i.fecha_venc, hoyISO);
                const p = textoPlazo(dias);
                return (
                  <div key={i.id} className="bg-white rounded-xl border border-gray-200 px-3.5 py-2.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-gray-800 text-sm font-semibold truncate">{i.razon_social}</p>
                      <p className="font-oswald text-base text-gray-800 shrink-0">{fmt(i.saldo_pendiente)}</p>
                    </div>
                    <p className="text-gray-400 text-[11px] mt-0.5">
                      RUC {i.cliente_ruc}{i.distrito && <span className="text-gray-500"> · {i.distrito}</span>}
                    </p>
                    <div className="flex items-baseline justify-between gap-3 mt-0.5">
                      <p className="text-gray-400 text-xs font-mono">
                        {i.comprobante}
                        {i.tiene_letras && <span className="ml-1.5 font-sans" style={{ color: '#4ABCC2' }}>letra</span>}
                      </p>
                      <p className="text-xs text-right">
                        <span className="text-gray-400">Vence {fmtFecha(i.fecha_venc)}</span>
                        <span className="mx-1 text-gray-300">·</span>
                        <Plazo dias={dias} />
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {vista === 'zona' && (
        <div className="max-w-2xl mx-auto mt-3">
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <p className="text-[11px] uppercase tracking-wider" style={{ color: '#4ABCC2' }}>Por zona</p>
            <p className="text-gray-500 text-xs mt-0.5">Comparación de tu cartera entre las zonas que cubres.</p>
          </div>
          <div className="mt-2 space-y-2">
            {gruposZona.map(g => (
              <div key={g.zona} className="bg-white rounded-xl border border-gray-200 px-3.5 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-gray-800 text-sm font-semibold">{g.zona}</p>
                  <p className="font-oswald text-lg text-gray-800">{fmt(g.saldo)}</p>
                </div>
                <div className="flex items-baseline justify-between gap-3 mt-1">
                  <p className="text-xs text-gray-400">
                    {g.facturas.length} {g.facturas.length === 1 ? 'documento' : 'documentos'}
                  </p>
                  <p className={`text-xs font-semibold ${g.morosidad >= 30 ? 'text-red-600' : 'text-gray-500'}`}>
                    Morosidad {g.morosidad}% · vencido {fmt(g.vencido)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
