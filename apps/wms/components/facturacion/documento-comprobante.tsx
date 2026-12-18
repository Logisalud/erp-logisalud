import type { ReactNode } from 'react'
import { CheckCircle2, FileText, Hourglass, XCircle } from 'lucide-react'
import { CAUSAS_NOTA_CREDITO, ETIQUETA_ESTADO_COMPROBANTE, ETIQUETA_TIPO_COMPROBANTE, MOTIVOS_NOTA_CREDITO, descripcionConLote, fechaCorta, formatoSoles, type ComprobanteVista, type EstadoComprobante, type LineaComprobante, type TotalesComprobante } from '@/domain/facturacion'
import { CHIP_AVISO, CHIP_NEUTRO, CHIP_OK } from '../estilos-opcion'

const base = 'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium leading-none whitespace-nowrap'

/** Estado del comprobante, siempre con texto + ícono. */
export function ChipEstadoComprobante({ estado }: { estado: EstadoComprobante }) {
  const m = ({
    BORRADOR: { cls: CHIP_NEUTRO, Icono: FileText }, ENVIANDO: { cls: CHIP_AVISO, Icono: Hourglass },
    EMITIDO: { cls: CHIP_OK, Icono: CheckCircle2 }, DESCARTADO: { cls: 'border-gray-200 bg-white text-gray-600', Icono: XCircle },
  } satisfies Record<EstadoComprobante, { cls: string; Icono: typeof XCircle }>)[estado]
  return <span className={`${base} ${m.cls}`} data-testid="chip-estado-comprobante" data-estado={estado}><m.Icono className="h-3.5 w-3.5" aria-hidden />{ETIQUETA_ESTADO_COMPROBANTE[estado]}</span>
}

/** Una celda de la cabecera: rótulo chico arriba, valor abajo (como los campos de cabecera de un documento SAP). */
function Campo({ rotulo, children, ancho }: { rotulo: string; children: ReactNode; ancho?: boolean }) {
  return (
    <div className={ancho ? 'sm:col-span-2' : undefined}>
      <dt className="text-xs font-medium uppercase tracking-wide text-gray-600">{rotulo}</dt>
      <dd className="mt-0.5 text-sm text-gray-900">{children}</dd>
    </div>
  )
}

const soles = (n: number) => `S/ ${formatoSoles(n)}`
const cantidad = (n: number) => n.toLocaleString('es-PE', { maximumFractionDigits: 4 })

/** La tabla de ítems: Ítem · Cant. · UM · Código · Descripción · V/U · P/U · Importe. En el teléfono, filas compactas. */
export interface ColumnaExtra { titulo: string; celda: (l: LineaComprobante) => ReactNode }

/** El V/U, y si se cambió a mano, el de lista debajo (queda a la vista en la factura y en la nota). */
function ValorUnitario({ l }: { l: LineaComprobante }) {
  return (
    <>
      {l.valorUnitario.toLocaleString('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 4 })}
      {l.valorLista !== undefined && l.valorLista !== l.valorUnitario && (
        <span className="block text-xs font-normal text-amber-800" title={l.motivoPrecio} data-testid="precio-cambiado">lista {l.valorLista.toLocaleString('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 4 })}</span>
      )}
    </>
  )
}

export function TablaItems({ lineas, extra }: { lineas: readonly LineaComprobante[]; extra?: ColumnaExtra | readonly ColumnaExtra[] }) {
  const extras: readonly ColumnaExtra[] = !extra ? [] : Array.isArray(extra) ? extra : [extra as ColumnaExtra]
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[52rem] text-left text-sm" data-testid="tabla-items">
          <thead className="border-y border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-700">
            <tr>
              <th scope="col" className="w-12 px-3 py-2 text-right">Ítem</th>
              <th scope="col" className="w-20 px-3 py-2 text-right">Cant.</th>
              <th scope="col" className="w-14 px-3 py-2">UM</th>
              <th scope="col" className="w-28 px-3 py-2">Código</th>
              <th scope="col" className="px-3 py-2">Descripción</th>
              <th scope="col" className="w-24 px-3 py-2 text-right">V/U</th>
              <th scope="col" className="w-24 px-3 py-2 text-right">P/U</th>
              <th scope="col" className="w-28 px-3 py-2 text-right">Importe</th>
              {extras.map((x) => <th key={x.titulo} scope="col" className="w-32 px-3 py-2 text-right">{x.titulo}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {lineas.map((l) => (
              <tr key={l.item} data-testid="fila-item" className="align-top">
                <td className="px-3 py-2 text-right tabular text-gray-600">{l.item}</td>
                <td className="px-3 py-2 text-right tabular">{cantidad(l.cantidad)}</td>
                <td className="px-3 py-2 text-gray-700">{l.unidad}</td>
                <td className="px-3 py-2 tabular text-gray-900">{l.productoCodigo}</td>
                <td className="px-3 py-2 text-gray-900">{descripcionConLote(l.descripcion, l.lote, l.vence)}{l.bonificacion && <span className="ml-2 text-xs text-gray-600">· bonificación (gratuita)</span>}</td>
                <td className="px-3 py-2 text-right tabular"><ValorUnitario l={l} /></td>
                <td className="px-3 py-2 text-right tabular">{l.precioUnitario.toLocaleString('es-PE', { minimumFractionDigits: 3, maximumFractionDigits: 4 })}</td>
                <td className="px-3 py-2 text-right tabular font-medium">{formatoSoles(l.bonificacion ? 0 : l.total)}</td>
                {extras.map((x) => <td key={x.titulo} className="px-3 py-2 text-right">{x.celda(l)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-gray-100 border-y border-gray-200 md:hidden" data-testid="items-telefono">
        {lineas.map((l) => (
          <li key={l.item} className="space-y-1 px-1 py-3">
            <p className="text-sm text-gray-900"><span className="tabular text-gray-600">{l.item}.</span> {descripcionConLote(l.descripcion, l.lote, l.vence)}</p>
            <p className="flex flex-wrap justify-between gap-2 text-sm tabular text-gray-700"><span>{l.productoCodigo} · {cantidad(l.cantidad)} {l.unidad} × {l.precioUnitario.toFixed(3)}{l.valorLista !== undefined && l.valorLista !== l.valorUnitario && <span className="text-amber-800" data-testid="precio-cambiado"> · V/U cambiado (lista {l.valorLista.toFixed(3)})</span>}</span><span className="font-medium text-gray-900">{soles(l.bonificacion ? 0 : l.total)}</span></p>
            {extras.map((x) => <div key={x.titulo} className="flex items-center justify-between gap-2 text-sm"><span className="text-gray-600">{x.titulo}</span>{x.celda(l)}</div>)}
          </li>
        ))}
      </ul>
    </>
  )
}

export function BloqueTotales({ t }: { t: TotalesComprobante }) {
  const fila = (rotulo: string, valor: number, fuerte = false) => (
    <div className={`flex justify-between gap-6 py-1 ${fuerte ? 'border-t border-gray-300 pt-2 text-base font-semibold text-gray-900' : 'text-sm text-gray-700'}`}>
      <dt>{rotulo}</dt><dd className="tabular">{soles(valor)}</dd>
    </div>
  )
  return (
    <dl className="ml-auto w-full max-w-xs" data-testid="totales">
      {t.gravada > 0 && fila('Gravada', t.gravada)}
      {t.inafecta > 0 && fila('Inafecta', t.inafecta)}
      {fila('IGV 18 %', t.igv)}
      {t.gratuita > 0 && fila('Gratuita', t.gratuita)}
      {fila('Total', t.total, true)}
    </dl>
  )
}

type Documento = Pick<ComprobanteVista, 'tipo' | 'cliente' | 'fechaEmision' | 'fechaVencimiento' | 'formaPago' | 'diasCredito' | 'guia' | 'pedidoNumero' | 'vendedorCodigo' | 'observaciones' | 'lineas' | 'totales'> &
  Partial<Pick<ComprobanteVista, 'salidaNumero' | 'referenciaNumero' | 'referenciaFecha' | 'sinPedido' | 'motivo' | 'causa' | 'sustento'>>

/** El comprobante como documento: cabecera en rejilla, ítems en tabla y totales a la derecha. Sin adornos: lo que se va a emitir. */
export function DocumentoComprobante({ d, extra }: { d: Documento; extra?: ColumnaExtra | readonly ColumnaExtra[] }) {
  return (
    <section className="rounded-lg border border-gray-200 bg-white" data-testid="documento-comprobante" aria-label={ETIQUETA_TIPO_COMPROBANTE[d.tipo]}>
      <dl className="grid gap-x-6 gap-y-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Campo rotulo="Cliente" ancho>{d.cliente.nombre}</Campo>
        <Campo rotulo="RUC"><span className="tabular">{d.cliente.documento}</span></Campo>
        <Campo rotulo="Moneda">Soles</Campo>
        <Campo rotulo="Dirección fiscal" ancho>{d.cliente.direccion}</Campo>
        <Campo rotulo="Emisión"><span className="tabular">{fechaCorta(d.fechaEmision)}</span></Campo>
        <Campo rotulo="Vencimiento"><span className="tabular">{fechaCorta(d.fechaVencimiento)}</span></Campo>
        <Campo rotulo="Forma de pago">{d.formaPago === 'CREDITO' ? `Crédito ${d.diasCredito} días` : 'Contado'}</Campo>
        <Campo rotulo="Guía de remisión"><span className="tabular">{d.guia ?? '—'}</span></Campo>
        <Campo rotulo="Pedido"><span className="tabular">{d.pedidoNumero ?? '—'}</span>{d.salidaNumero && <span className="block text-xs text-gray-600">{d.salidaNumero}</span>}{d.sinPedido && d.tipo === 'FACTURA' && <span className="block text-xs text-gray-600" data-testid="sin-orden">Sin orden del WMS (no mueve stock)</span>}</Campo>
        <Campo rotulo="COD RP"><span className="tabular">{d.vendedorCodigo ?? '—'}</span></Campo>
        {d.tipo === 'NOTA_CREDITO' && <>
          <Campo rotulo="Documento relacionado"><span className="tabular">Factura {d.referenciaNumero}</span>{d.referenciaFecha && <span className="block text-xs tabular text-gray-600">del {fechaCorta(d.referenciaFecha)}{d.sinPedido ? ' · fuera del WMS' : ''}</span>}</Campo>
          <Campo rotulo="Motivo SUNAT">{d.motivo ? `${d.motivo} · ${MOTIVOS_NOTA_CREDITO[d.motivo]}` : '—'}</Campo>
          <Campo rotulo="Por qué se hizo"><span data-testid="causa-nota">{d.causa ? CAUSAS_NOTA_CREDITO[d.causa] : 'Sin causa (antes de la lista)'}</span></Campo>
          <Campo rotulo="Sustento" ancho>{d.sustento}</Campo>
        </>}
      </dl>
      <TablaItems lineas={d.lineas} extra={extra} />
      <div className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="text-sm text-gray-700">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-600">Observaciones</p>
          <p className="mt-0.5 whitespace-pre-line" data-testid="observaciones">{d.observaciones || '—'}</p>
        </div>
        <BloqueTotales t={d.totales} />
      </div>
    </section>
  )
}
