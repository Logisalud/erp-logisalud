'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { CheckCircle2, CircleHelp, Lightbulb, Loader2, Receipt } from 'lucide-react'
import { registrarNotaAccion } from '@/app/acciones-devoluciones'
import { rankearFacturas, type CasoDevolucion, type FacturaCandidata } from '@/domain/devoluciones'
import { MensajeAviso, fechaCorta, type Aviso } from './comunes'

const si = (v: boolean | null, s: string, n: string, nulo: string) => (v === null ? nulo : v ? s : n)

/**
 * La pista de Mariela para la factura de la nota (solo si el caso no trae guía ni factura): primero del último año, luego con saldo por cobrar, luego con saldo
 * que cubre la nota. Nunca se aplica sola: Arlette la confirma. Si falta el saldo de Cobranzas o el detalle de productos, se dice: es solo una pista.
 */
export function PistaFactura({ caso, candidatas, hoy }: { caso: Pick<CasoDevolucion, 'cliente' | 'lineas' | 'guia' | 'factura'>; candidatas: FacturaCandidata[]; hoy: string }) {
  const [monto, setMonto] = useState('')
  if (caso.factura) return <p className="text-sm text-gray-800" data-testid="factura-del-caso">Factura del caso: <span className="font-medium tabular">{caso.factura.numero}</span></p>
  if (caso.guia) return <p className="text-sm text-gray-800" data-testid="factura-de-la-guia">La factura sale de la guía {caso.guia}: aplica la nota a la factura de esa guía.</p>
  const montoNota = Number(monto.replace(',', '.')) || 0
  const lista = rankearFacturas(caso, candidatas, montoNota, hoy)
  const faltanDatos = lista.some((f) => f.saldo == null || f.conProducto == null) || !montoNota
  return (
    <section className="space-y-2 rounded-lg border border-sky-200 bg-sky-50 p-3" aria-labelledby="titulo-pista" data-testid="pista-factura">
      <h3 id="titulo-pista" className="flex items-center gap-2 font-medium text-sky-950"><Lightbulb className="h-4 w-4" aria-hidden />Pista: ¿a qué factura aplicar la nota?</h3>
      <p className="text-sm text-gray-800">El caso no trae guía ni factura. Se prefiere, en este orden: una factura del último año, con saldo por cobrar y con saldo que cubra la nota. Elige tú: nunca se aplica sola.</p>
      <div className="max-w-xs">
        <label htmlFor="monto-nota" className="etiqueta">Monto de la nota (S/, opcional)</label>
        <input id="monto-nota" inputMode="decimal" className="campo tabular" value={monto} onChange={(e) => setMonto(e.target.value)} data-testid="monto-nota" />
      </div>
      {lista.length === 0 ? <p className="text-sm text-gray-800" data-testid="pista-sin-facturas">No hay facturas de este cliente que admitan la nota.</p> : (
        <ol className="space-y-1 text-sm" data-testid="pista-lista">
          {lista.map((f, i) => (
            <li key={f.numero} className="rounded-md border border-sky-100 bg-white px-3 py-2" data-testid="pista-factura-fila">
              <p className="font-medium tabular text-gray-900">{i === 0 && <span className="mr-1 rounded bg-sky-100 px-1.5 py-0.5 text-xs text-sky-950">Sugerida</span>}{f.numero} · {fechaCorta(f.fecha)}</p>
              <p className="text-xs text-gray-700">{f.enElAnio ? 'Del último año' : 'De hace más de un año'} · {f.saldo == null ? 'saldo por cobrar: falta el dato de Cobranzas' : `saldo S/ ${f.saldo.toFixed(2)}`}
                {' · '}{montoNota && f.saldo != null ? si(f.cubreNota, 'cubre la nota', 'no cubre la nota', '') : 'sin monto de la nota'}{' · '}{si(f.conProducto, 'tiene el producto', 'sin el producto', 'sin detalle de productos')}</p>
            </li>
          ))}
        </ol>
      )}
      {faltanDatos && lista.length > 0 && <p className="flex items-start gap-1 text-xs text-gray-700" data-testid="pista-faltan-datos"><CircleHelp className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />Faltan datos (saldo de Cobranzas, detalle de productos o el monto): tómalo solo como pista.</p>}
    </section>
  )
}

/** Arlette registra la nota de crédito: serie-número, fecha y, cuando se la manda al cliente, la fecha de envío (con eso cierra lo comercial). */
export function FormNota({ caso, hoy }: { caso: Pick<CasoDevolucion, 'id' | 'numero' | 'nota'>; hoy: string }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const [numero, setNumero] = useState(caso.nota?.numero ?? '')
  const [fecha, setFecha] = useState(caso.nota?.fecha ?? hoy)
  const [envio, setEnvio] = useState('')
  const [aviso, setAviso] = useState<Aviso>(null)
  if (caso.nota?.enviadaEn) return <p className="flex items-center gap-2 text-sm text-green-900" data-testid="nota-enviada"><CheckCircle2 className="h-4 w-4" aria-hidden />Nota {caso.nota.numero} del {fechaCorta(caso.nota.fecha)}, enviada el {fechaCorta(caso.nota.enviadaEn)}.</p>
  const guardar = () => start(async () => {
    const r = await registrarNotaAccion(caso.id, { numero, fecha, enviadaEn: envio ? `${envio}T12:00:00-05:00` : null })
    if (r.ok) { setAviso({ tipo: 'ok', texto: envio ? 'Nota registrada y enviada: lo comercial queda cerrado.' : 'Nota registrada. Falta la fecha de envío al cliente.' }); router.refresh() } else setAviso({ tipo: 'error', texto: r.mensaje })
  })
  return (
    <section className="space-y-3" aria-labelledby={`titulo-nota-${caso.id}`} data-testid="form-nota">
      <h3 id={`titulo-nota-${caso.id}`} className="flex items-center gap-2 font-medium text-gray-900"><Receipt className="h-4 w-4" aria-hidden />Nota de crédito de {caso.numero}</h3>
      {caso.nota && <p className="text-sm text-gray-700" data-testid="nota-registrada">Registrada: {caso.nota.numero} del {fechaCorta(caso.nota.fecha)}. Falta la fecha de envío.</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label htmlFor={`nota-numero-${caso.id}`} className="etiqueta">Serie y número</label><input id={`nota-numero-${caso.id}`} className="campo tabular uppercase" placeholder="FC01-123" value={numero} onChange={(e) => setNumero(e.target.value)} data-testid="nota-numero" /></div>
        <div><label htmlFor={`nota-fecha-${caso.id}`} className="etiqueta">Fecha de la nota</label><input id={`nota-fecha-${caso.id}`} type="date" className="campo tabular" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} data-testid="nota-fecha" /></div>
        <div><label htmlFor={`nota-envio-${caso.id}`} className="etiqueta">Fecha de envío al cliente</label><input id={`nota-envio-${caso.id}`} type="date" className="campo tabular" value={envio} min={fecha || undefined} max={hoy} onChange={(e) => setEnvio(e.target.value)} aria-describedby={`ayuda-envio-${caso.id}`} data-testid="nota-envio" />
          <p id={`ayuda-envio-${caso.id}`} className="mt-1 text-xs text-gray-600">Déjala vacía si todavía no la mandas.</p></div>
      </div>
      <MensajeAviso aviso={aviso} />
      <button type="button" className="btn-primary" disabled={pend || !numero.trim() || !fecha} onClick={guardar} data-testid="guardar-nota">{pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Registrar la nota</button>
    </section>
  )
}
