import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, CheckCircle2, History } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { hoyLima } from '@/lib/hoy-lima'
import { repositorio } from '@/services/repositorio-actual'
import {
  ETIQUETA_AMBITO, ETIQUETA_ESTADO_EXTERIOR, ETIQUETA_ORIGEN, motivoPorCodigo, puedeContarDevolucion, puedeVerDevoluciones, siguienteDelCaso,
} from '@/domain/devoluciones'
import { ChipEjemplo, ChipEstadoCaso, ChipFuera72h, fechaCorta, fechaHora } from '@/components/devoluciones/comunes'
import { PasoSiguiente } from '@/components/devoluciones/acciones-caso'
import { ResultadoMatriz } from '@/components/devoluciones/form-caso'

export const metadata = { title: 'Caso de devolución — WMS LOGISALUD' }

const NOMBRE_EVENTO: Record<string, string> = {
  CREADO: 'Caso abierto', APROBADO_AUTOMATICO: 'Aprobado por la matriz', EXCEPCION: 'A excepción', EXCEPCION_APROBADA: 'Excepción aprobada', RECHAZADO: 'Rechazado',
  TAREA_BAJA_GUIA: 'Tarea: dar de baja la guía', BAJA_GUIA: 'Guía dada de baja', CONTADO: 'Contado', VERIFICADO: 'Conteo verificado', NOTA_REGISTRADA: 'Nota de crédito registrada', NOTA_ENVIADA: 'Nota de crédito enviada',
}

export default async function FichaCaso({ params }: { params: { id: string } }) {
  const ctx = await exigirContexto()
  if (!puedeVerDevoluciones(ctx.roles) && !puedeContarDevolucion(ctx.roles)) redirect('/')
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  const [c, motivos] = await Promise.all([repositorio().casoDevolucion(params.id, actor), repositorio().motivosDevolucion()])
  if (!c) notFound()
  const sig = siguienteDelCaso(c, ctx.roles, ctx.usuario.id)
  const baja = c.tareas.find((t) => t.tipo === 'BAJA_GUIA')
  const contado = c.lineas.some((l) => l.recibida != null)

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link href="/devoluciones" className="inline-flex items-center gap-1 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Casos de devolución</Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-gray-600">{ETIQUETA_ORIGEN[c.origen]} · {ETIQUETA_AMBITO[c.ambito]}</p>
          <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900 tabular" data-testid="caso-titulo">{c.numero}</h1>
          <p className="text-gray-900">{c.cliente.nombre} <span className="text-sm tabular text-gray-600">· RUC {c.cliente.ruc}</span></p>
          <p className="text-sm text-gray-700">
            {c.pedidoNumero ? `Pedido ${c.pedidoNumero} · ` : ''}{c.guia ? `Guía ${c.guia}` : 'Sin guía'}
            {c.salidaId && c.salidaNumero && <> · <Link href={`/salidas/${c.salidaId}`} className="underline-offset-2 hover:underline">{c.salidaNumero}</Link></>}
            {c.entregadoEn ? ` · entregado el ${fechaCorta(c.entregadoEn)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <ChipEstadoCaso estado={c.estado} />
          {c.evaluacion?.fuera72h && <ChipFuera72h horas={c.evaluacion.parametros.horasPlazo} />}
          {c.ejemplo && <ChipEjemplo />}
        </div>
      </header>

      <PasoSiguiente caso={c} sig={sig} hoy={hoyLima()} puedoContar={puedeContarDevolucion(ctx.roles)} />

      {baja?.cerradaEn && <p className="flex items-center gap-2 text-sm text-gray-800" data-testid="baja-registrada"><CheckCircle2 className="h-4 w-4 text-green-700" aria-hidden />Guía {c.guia} dada de baja el {fechaCorta(baja.fechaBaja)}{baja.cerradaPor ? ` (${baja.cerradaPor})` : ''}.</p>}

      <section className="space-y-2" aria-labelledby="titulo-lineas-caso">
        <h2 id="titulo-lineas-caso" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">Productos</h2>
        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <table className="w-full min-w-[48rem] text-left text-sm" data-testid="tabla-lineas-caso">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-700">
              <tr>
                <th scope="col" className="px-3 py-2">Producto y lote</th><th scope="col" className="px-3 py-2 text-right">Despachado</th><th scope="col" className="px-3 py-2 text-right">{c.origen === 'RECHAZO_ENTREGA' ? 'Rechaza' : 'Devuelve'}</th>
                {contado && <><th scope="col" className="px-3 py-2 text-right">Recibido</th><th scope="col" className="px-3 py-2">Exterior</th></>}<th scope="col" className="px-3 py-2">Motivo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {c.lineas.map((l) => (
                <tr key={l.id} data-testid="linea-del-caso">
                  <td className="px-3 py-2">{l.productoCodigo} · {l.producto}<span className="block text-xs text-gray-600">Lote {l.lote}{l.vence ? ` · vence ${fechaCorta(l.vence)}` : ''}</span></td>
                  <td className="px-3 py-2 text-right tabular">{l.despachada ?? '—'}</td>
                  <td className="px-3 py-2 text-right tabular">{l.aDevolver}</td>
                  {contado && <><td className="px-3 py-2 text-right tabular">{l.recibida ?? '—'}</td><td className="px-3 py-2">{l.estadoExterior ? ETIQUETA_ESTADO_EXTERIOR[l.estadoExterior] : '—'}</td></>}
                  <td className="px-3 py-2">{motivoPorCodigo(l.motivo, motivos)?.nombre ?? l.motivo}{l.motivoTexto ? `: ${l.motivoTexto}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {c.evaluacion && (
        <section className="space-y-2" aria-labelledby="titulo-matriz">
          <h2 id="titulo-matriz" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">Matriz de aprobación</h2>
          <ResultadoMatriz reglas={c.evaluacion.reglas} resultado={c.evaluacion.resultado} testid="matriz-del-caso" />
          {c.decision && c.decision.resultado !== 'AUTOMATICA' && (
            <p className="text-sm text-gray-800" data-testid="decision">{c.decision.resultado === 'EXCEPCION_APROBADA' ? 'Excepción aprobada' : 'Rechazado'}{c.decision.por ? ` por ${c.decision.por.nombre}` : ''} el {fechaHora(c.decision.en)}{c.decision.motivo ? `: ${c.decision.motivo}` : '.'}</p>
          )}
        </section>
      )}

      {c.nota && (
        <p className="text-sm text-gray-800" data-testid="nota-del-caso">Nota de crédito {c.nota.numero} del {fechaCorta(c.nota.fecha)}{c.nota.enviadaEn ? `, enviada el ${fechaCorta(c.nota.enviadaEn)}` : ', falta enviarla al cliente'}.</p>
      )}

      <section className="space-y-2" aria-labelledby="titulo-historial">
        <h2 id="titulo-historial" className="flex items-center gap-2 font-heading text-lg font-semibold uppercase tracking-wide text-gray-900"><History className="h-5 w-5" aria-hidden />Dónde va</h2>
        <ol className="space-y-2 border-l-2 border-gray-200 pl-4" data-testid="historial-caso">
          {c.eventos.map((e, i) => (
            <li key={`${e.tipo}-${i}`} className="text-sm" data-testid="evento-caso">
              <p className="font-medium text-gray-900">{NOMBRE_EVENTO[e.tipo] ?? e.tipo}</p>
              <p className="text-xs text-gray-600">{fechaHora(e.en)}{e.por ? ` · ${e.por}` : ''}</p>
              {e.detalle && <p className="text-gray-800">{e.detalle}</p>}
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
