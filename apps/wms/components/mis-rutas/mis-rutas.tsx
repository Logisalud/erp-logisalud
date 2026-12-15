'use client'

import { useRef, useState } from 'react'
import { Camera, CheckCircle2, CircleAlert, MapPin, PackageCheck, PackageX, RefreshCw, RotateCcw, TriangleAlert, Truck, Undo2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { deshacerRechazoParadaAccion, registrarEventoParadaAccion, registrarFotoUnidadAccion } from '@/app/acciones-mis-rutas'
import {
  AVISO_RETORNO_POR_ORIGINAR, AYUDA_DESHACER_RECHAZO, AYUDA_RESULTADO, ETIQUETA_DIFERENCIA_ENTREGA, ETIQUETA_EVENTO, MOTIVOS_RESULTADO, TEXTO_PILOTO_MIS_RUTAS, TIPOS_DIFERENCIA_ENTREGA, etiquetaDeParada, eventosPosibles, motivoNoSePuede, puedeDeshacerRechazo, puedeFotografiarUnidad,
  type EventoParada, type EstadoParadaMia, type ParadaMia, type RutaMia,
} from '@/domain/mis-rutas'
import { Aviso } from '../entradas/aviso'
import { CHIP_AVISO, CHIP_NEUTRO, CHIP_OK } from '../estilos-opcion'

const ROJO = 'border-red-200 bg-red-50 text-red-800'
const ESTADO_ESTILO: Record<EstadoParadaMia, { cls: string; I: typeof CheckCircle2 }> = {
  PENDIENTE: { cls: CHIP_NEUTRO, I: MapPin }, LLEGUE: { cls: CHIP_AVISO, I: MapPin }, ENTREGADO: { cls: CHIP_OK, I: PackageCheck }, NO_ENTREGADO: { cls: ROJO, I: PackageX }, RECHAZADO: { cls: ROJO, I: Undo2 },
}
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' })

type Abierto = EventoParada | 'ENTREGADO_DIFERENCIA'
const BOTON: Record<Abierto, string> = { LLEGUE: 'Llegué', ENTREGADO: 'Entregado completo', ENTREGADO_DIFERENCIA: 'Entregado con diferencia', RECHAZADO: 'Rechazado por el cliente', NO_ENTREGADO: 'No se pudo entregar', INCIDENCIA: 'Anotar incidencia', FOTO_PEDIDO: '', RECHAZO_DESHECHO: '' }

function Parada({ p, puedeMarcar }: { p: ParadaMia; puedeMarcar: boolean }) {
  const router = useRouter()
  const [abierto, setAbierto] = useState<Abierto | null>(null)
  const [pendiente, setPendiente] = useState(false)
  const [error, setError] = useState<{ texto: string; campos?: Record<string, string> } | null>(null)
  const [exito, setExito] = useState<string | null>(null)
  const [elegido, setElegido] = useState('')
  const formulario = useRef<HTMLFormElement>(null)
  const E = ESTADO_ESTILO[p.estado]
  const posibles = eventosPosibles(p.estado, puedeMarcar)
  // «Entregado» se ofrece en dos: completo o con diferencia (es el mismo resultado; cambia la conformidad)
  const botones: Abierto[] = posibles.flatMap((ev): Abierto[] => ev === 'ENTREGADO' ? ['ENTREGADO', 'ENTREGADO_DIFERENCIA'] : [ev])
  const evento = (a: Abierto): EventoParada => a === 'ENTREGADO_DIFERENCIA' ? 'ENTREGADO' : a
  const conDiferencia = abierto === 'ENTREGADO_DIFERENCIA'
  const conMotivo = abierto === 'RECHAZADO' || abierto === 'NO_ENTREGADO'

  async function enviar(a: Abierto, form?: HTMLFormElement | null) {
    const ev = evento(a)
    setPendiente(true); setError(null); setExito(null)
    const datos = form ? new FormData(form) : new FormData()
    datos.set('paradaId', p.id); datos.set('evento', ev)
    if (ev === 'ENTREGADO') datos.set('conforme', a === 'ENTREGADO_DIFERENCIA' ? 'NO' : 'SI')
    if (a === 'RECHAZADO' || a === 'NO_ENTREGADO') datos.set('motivoElegido', elegido)
    try {
      const r = await registrarEventoParadaAccion(datos)
      if (r.ok) {
        setAbierto(null); setElegido('')
        setExito(ev === 'LLEGUE' ? 'Listo: avisamos que llegaste.' : a === 'ENTREGADO' ? 'Entrega registrada.' : a === 'ENTREGADO_DIFERENCIA' ? 'Entrega registrada con la diferencia.' : ev === 'INCIDENCIA' ? 'Incidencia anotada.' : `Registrado: ${ETIQUETA_EVENTO[ev].toLowerCase()}. ${r.retornoPorOriginar ? AVISO_RETORNO_POR_ORIGINAR : ''}`.trim())
        router.refresh()
      } else setError({ texto: r.mensaje, campos: r.errores })
    } catch { setError({ texto: 'No se pudo guardar. Revisa tu señal y vuelve a intentarlo.' }) }
    setPendiente(false)
  }
  const pulsar = (a: Abierto) => {
    const no = motivoNoSePuede(evento(a), p.estado, puedeMarcar)
    if (no) { setError({ texto: no }); return }
    setError(null); setExito(null); setElegido('')
    if (a === 'LLEGUE') void enviar(a); else setAbierto(abierto === a ? null : a)
  }
  const campoError = (k: string) => error?.campos?.[k]
  const [deshaciendo, setDeshaciendo] = useState(false)
  const formDeshacer = useRef<HTMLFormElement>(null)
  const sePuedeDeshacer = puedeDeshacerRechazo(p.estado, puedeMarcar)
  async function deshacer() {
    setPendiente(true); setError(null); setExito(null)
    const datos = new FormData(formDeshacer.current ?? undefined); datos.set('paradaId', p.id)
    try {
      const r = await deshacerRechazoParadaAccion(datos)
      if (r.ok) { setDeshaciendo(false); setExito('Rechazo deshecho: ahora marca la entrega. Le avisamos a Natalia.'); router.refresh() }
      else setError({ texto: r.mensaje, campos: r.errores })
    } catch { setError({ texto: 'No se pudo guardar. Revisa tu señal y vuelve a intentarlo.' }) }
    setPendiente(false)
  }
  const estiloBoton = (a: Abierto) => a === 'ENTREGADO' || a === 'LLEGUE' ? 'btn-primary' : 'btn-secondary'

  return (
    <li className="rounded-lg border border-gray-200 bg-white p-4" data-testid="mi-parada" data-estado={p.estado}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="tabular text-xs font-medium text-gray-600">Parada {p.secuencia}{p.pedidoNumero ? ` · ${p.pedidoNumero}` : ''}</p>
          <h3 className="font-medium text-gray-900">{p.cliente}</h3>
          <p className="text-sm text-gray-700">{[p.direccion, p.distrito].filter(Boolean).join(' · ') || 'Sin dirección'}</p>
          {p.ventanaCita && <p className="text-sm text-gray-600">Horario: {p.ventanaCita}</p>}
          <dl className="mt-1 grid grid-cols-[auto,1fr] gap-x-2 gap-y-0.5 text-sm text-gray-700" data-testid="mi-parada-datos">
            {p.telefono && <><dt className="text-gray-600">Teléfono</dt><dd><a href={`tel:${p.telefono.replace(/[^0-9+]/g, '')}`} className="tabular font-medium text-gray-900 underline" data-testid="mi-parada-telefono">{p.telefono}</a></dd></>}
            {p.condicion && <><dt className="text-gray-600">Condición</dt><dd>{p.condicion}</dd></>}
            <dt className="text-gray-600">Guía</dt><dd className="tabular" data-testid="mi-parada-guia">{p.guia ?? '—'}</dd>
            {p.representante && <><dt className="text-gray-600">Representante</dt><dd>{p.representante}</dd></>}
            {p.formaPago && <><dt className="text-gray-600">Forma de pago</dt><dd>{p.formaPago}</dd></>}
          </dl>
          <p className="tabular text-sm text-gray-600">{p.unidades.toLocaleString('es-PE')} unidades</p>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium leading-none ${E.cls}`} data-testid="mi-parada-estado"><E.I className="h-3.5 w-3.5" aria-hidden />{etiquetaDeParada(p)}</span>
      </div>

      {p.eventos.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-gray-700" data-testid="mi-parada-historial">
          {p.eventos.map((e) => (
            <li key={e.id}><span className="tabular">{hora(e.hora)}</span> · <strong>{e.evento === 'ENTREGADO' && e.conforme === false ? 'Entregado con diferencia' : ETIQUETA_EVENTO[e.evento]}</strong>{e.evento === 'ENTREGADO' ? ` · recibió ${e.recibioNombre} (DNI ${e.recibioDocumento})${e.conforme === false ? ` · ${e.tipoDiferencia ? ETIQUETA_DIFERENCIA_ENTREGA[e.tipoDiferencia].toLowerCase() : 'sin detalle'}${e.detalleDiferencia ? ` («${e.detalleDiferencia}»)` : ''}` : ''}` : e.motivo ? ` · ${e.motivo}` : ''}</li>
          ))}
        </ul>
      )}

      {botones.length > 0 ? (
        <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label={`Qué pasó en ${p.cliente}`}>
          {botones.map((a) => (
            <button key={a} type="button" disabled={pendiente} onClick={() => pulsar(a)} aria-pressed={abierto === a}
              className={`${estiloBoton(a)} !min-h-14 text-base ${a === 'LLEGUE' ? 'col-span-2' : ''}`} data-testid={`parada-${a}`}>{pendiente && a === 'LLEGUE' ? 'Guardando…' : BOTON[a]}</button>
          ))}
        </div>
      ) : !puedeMarcar ? <p className="mt-3 text-sm text-gray-600" data-testid="parada-aun-no">La ruta todavía no salió: aquí marcarás tus entregas cuando esté en ruta.</p> : null}

      {sePuedeDeshacer && !deshaciendo && (
        <button type="button" className="btn-secondary mt-2 !min-h-14 w-full text-base" disabled={pendiente} onClick={() => { setDeshaciendo(true); setAbierto(null); setError(null); setExito(null) }} data-testid="parada-deshacer-rechazo">
          <RotateCcw className="h-5 w-5" aria-hidden />El cliente ya aceptó: deshacer rechazo
        </button>
      )}
      {sePuedeDeshacer && deshaciendo && (
        <form ref={formDeshacer} noValidate className="mt-3 space-y-3 rounded-md border border-gray-200 bg-gray-50 p-3" onSubmit={(e) => { e.preventDefault(); void deshacer() }} data-testid="form-deshacer-rechazo">
          <p className="text-sm text-gray-800">{AYUDA_DESHACER_RECHAZO}</p>
          <div>
            <label className="etiqueta" htmlFor={`dr-${p.id}`}>¿Por qué se deshace?</label>
            <textarea id={`dr-${p.id}`} name="motivo" rows={2} className="campo !min-h-20 py-2" placeholder="Ej.: Natalia habló con el cliente y lo acepta" aria-invalid={!!campoError('motivo')} data-testid="motivo-deshacer" />
            {campoError('motivo') && <p role="alert" className="mt-1 text-sm text-red-800">{campoError('motivo')}</p>}
          </div>
          <div className="flex gap-2">
            <button type="submit" className="btn-primary !min-h-12 flex-1" disabled={pendiente} data-testid="deshacer-confirmar">{pendiente ? 'Guardando…' : 'Deshacer el rechazo'}</button>
            <button type="button" className="btn-secondary !min-h-12" onClick={() => { setDeshaciendo(false); setError(null) }}>Cancelar</button>
          </div>
        </form>
      )}

      {abierto && (
        <form ref={formulario} noValidate className="mt-3 space-y-3 rounded-md border border-gray-200 bg-gray-50 p-3" onSubmit={(e) => { e.preventDefault(); void enviar(abierto, formulario.current) }} data-testid={`form-${evento(abierto)}`}>
          {abierto !== 'INCIDENCIA' && <p className="text-sm font-medium text-gray-900" data-testid="ayuda-resultado">{AYUDA_RESULTADO[abierto as keyof typeof AYUDA_RESULTADO]}</p>}
          {evento(abierto) === 'ENTREGADO' ? (
            <>
              <div>
                <label className="etiqueta" htmlFor={`rn-${p.id}`}>¿Quién recibió? (nombre)</label>
                <input id={`rn-${p.id}`} name="recibioNombre" className="campo" autoComplete="off" aria-invalid={!!campoError('recibioNombre')} data-testid="recibio-nombre" />
                {campoError('recibioNombre') && <p role="alert" className="mt-1 text-sm text-red-800">{campoError('recibioNombre')}</p>}
              </div>
              <div>
                <label className="etiqueta" htmlFor={`rd-${p.id}`}>DNI de quien recibió</label>
                <input id={`rd-${p.id}`} name="recibioDocumento" inputMode="numeric" maxLength={8} pattern="[0-9]{8}" className="campo tabular" autoComplete="off" aria-invalid={!!campoError('recibioDocumento')} data-testid="recibio-dni" />
                {campoError('recibioDocumento') && <p role="alert" className="mt-1 text-sm text-red-800">{campoError('recibioDocumento')}</p>}
              </div>
              {conDiferencia && (
                <div className="space-y-2" data-testid="diferencia-cliente">
                  <div>
                    <label className="etiqueta" htmlFor={`td-${p.id}`}>¿Qué no coincidió?</label>
                    <select id={`td-${p.id}`} name="tipoDiferencia" className="campo" defaultValue="" aria-invalid={!!campoError('tipoDiferencia')} data-testid="tipo-diferencia">
                      <option value="">Elige…</option>
                      {TIPOS_DIFERENCIA_ENTREGA.map((t) => <option key={t} value={t}>{ETIQUETA_DIFERENCIA_ENTREGA[t]}</option>)}
                    </select>
                    {campoError('tipoDiferencia') && <p role="alert" className="mt-1 text-sm text-red-800">{campoError('tipoDiferencia')}</p>}
                  </div>
                  <div>
                    <label className="etiqueta" htmlFor={`dd-${p.id}`}>Detalle (opcional)</label>
                    <input id={`dd-${p.id}`} name="detalleDiferencia" className="campo" autoComplete="off" placeholder="Ej.: faltaron 2 cajas" data-testid="detalle-diferencia" />
                  </div>
                </div>
              )}
            </>
          ) : conMotivo ? (
            <>
              <fieldset data-testid="motivos-parada">
                <legend className="etiqueta">Motivo</legend>
                <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {MOTIVOS_RESULTADO[abierto as 'RECHAZADO' | 'NO_ENTREGADO'].map((m) => (
                    <label key={m} className={`flex min-h-12 cursor-pointer items-center rounded-lg border px-3 text-base ${elegido === m ? 'border-gray-900 bg-white font-medium text-gray-900' : 'border-gray-300 bg-white text-gray-800'}`}>
                      <input type="radio" name="motivoVista" value={m} className="mr-2 h-4 w-4" checked={elegido === m} onChange={() => setElegido(m)} data-testid="motivo-opcion" />{m}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div>
                <label className="etiqueta" htmlFor={`mo-${p.id}`}>{elegido === 'Otro' ? '¿Qué pasó?' : 'Detalle (opcional)'}</label>
                <textarea id={`mo-${p.id}`} name="motivo" rows={2} className="campo !min-h-20 py-2" aria-invalid={!!campoError('motivo')} data-testid="motivo-parada" />
                {campoError('motivo') && <p role="alert" className="mt-1 text-sm text-red-800">{campoError('motivo')}</p>}
                <p className="mt-1 text-xs text-gray-700">{AVISO_RETORNO_POR_ORIGINAR}</p>
              </div>
            </>
          ) : (
            <div>
              <label className="etiqueta" htmlFor={`mo-${p.id}`}>¿Qué pasó? (la parada sigue igual)</label>
              <textarea id={`mo-${p.id}`} name="motivo" rows={3} className="campo !min-h-24 py-2" aria-invalid={!!campoError('motivo')} data-testid="motivo-parada" />
              {campoError('motivo') && <p role="alert" className="mt-1 text-sm text-red-800">{campoError('motivo')}</p>}
            </div>
          )}
          <div className="flex gap-2">
            <button type="submit" className="btn-primary !min-h-12 flex-1" disabled={pendiente} data-testid="parada-confirmar">{pendiente ? 'Guardando…' : `Guardar: ${BOTON[abierto].toLowerCase()}`}</button>
            <button type="button" className="btn-secondary !min-h-12" onClick={() => { setAbierto(null); setError(null) }}>Cancelar</button>
          </div>
        </form>
      )}
      {error && <div className="mt-3"><Aviso tipo="error" testid="parada-error">{error.texto}</Aviso></div>}
      {exito && !error && <div className="mt-3"><Aviso tipo="ok" testid="parada-exito">{exito}</Aviso></div>}
    </li>
  )
}

/** Una sola foto general de la unidad antes de salir de ruta (0080). No bloquea nada; si ya hay una, se puede tomar otra. */
function FotoUnidad({ r }: { r: RutaMia }) {
  const router = useRouter()
  const [pendiente, setPendiente] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [exito, setExito] = useState(false)
  const fotos = r.fotosUnidad ?? []
  const ultima = fotos[fotos.length - 1]
  async function subir(archivo: File | undefined) {
    if (!archivo) return
    setPendiente(true); setError(null); setExito(false)
    const datos = new FormData(); datos.set('rutaId', r.id); datos.set('foto', archivo)
    try {
      const res = await registrarFotoUnidadAccion(datos)
      if (res.ok) { setExito(true); router.refresh() } else setError(res.mensaje)
    } catch { setError('No se pudo subir la foto. Revisa tu señal y vuelve a intentarlo.') }
    setPendiente(false)
  }
  return (
    <div className="mt-3 border-t border-gray-200 pt-3" data-testid="foto-unidad" data-tomada={ultima ? 'si' : 'no'}>
      {ultima
        ? <p className="flex items-center gap-1.5 text-sm text-gray-800" data-testid="foto-unidad-tomada"><CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden />Foto de la unidad tomada a las <span className="tabular">{hora(ultima.hora)}</span></p>
        : <p className="text-sm text-gray-800">Antes de salir, toma una foto general de la unidad cargada. Es la única foto de la ruta.</p>}
      <label className={`btn-secondary mt-2 !min-h-14 w-full cursor-pointer text-base ${pendiente ? 'pointer-events-none opacity-60' : ''}`} htmlFor={`fu-${r.id}`}>
        <Camera className="h-5 w-5" aria-hidden />{pendiente ? 'Subiendo…' : ultima ? 'Tomar otra foto de la unidad' : 'Tomar la foto de la unidad'}
      </label>
      <input id={`fu-${r.id}`} type="file" accept="image/*" capture="environment" className="sr-only" disabled={pendiente} onChange={(e) => { void subir(e.target.files?.[0]); e.target.value = '' }} data-testid="foto-unidad-archivo" />
      {error && <div className="mt-2"><Aviso tipo="error" testid="foto-unidad-error">{error}</Aviso></div>}
      {exito && !error && <div className="mt-2"><Aviso tipo="ok" testid="foto-unidad-exito">Foto de la unidad guardada.</Aviso></div>}
    </div>
  )
}

/** «Mis rutas» en el celular (390 px): las rutas del día de quien conduce o ayuda, paradas en lista de una columna y botones grandes. Vacío, cargando, error y éxito. */
export function MisRutas({ rutas, error }: { rutas: RutaMia[]; error?: string | null }) {
  const router = useRouter()
  return (
    <div className="mx-auto max-w-xl space-y-4" data-testid="mis-rutas">
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Mis rutas</h1>
        <p className="mt-1 text-gray-700">Las rutas de hoy en las que vas como conductor o auxiliar.</p>
      </header>
      <Aviso tipo="atencion" testid="mis-rutas-piloto"><p className="font-medium">PILOTO, no reemplaza el proceso actual</p><p>{TEXTO_PILOTO_MIS_RUTAS}</p></Aviso>

      {error ? (
        <Aviso tipo="error" testid="mis-rutas-error"><p className="font-medium">No pudimos traer tus rutas.</p><p>{error}</p>
          <button type="button" className="btn-secondary mt-2" onClick={() => router.refresh()} data-testid="mis-rutas-reintentar"><RefreshCw className="h-4 w-4" aria-hidden />Volver a intentar</button></Aviso>
      ) : rutas.length === 0 ? (
        <div className="rounded-lg border border-gray-200 bg-white px-6 py-12 text-center" data-testid="mis-rutas-vacio">
          <Truck className="mx-auto h-10 w-10 text-gray-400" aria-hidden />
          <p className="mt-3 font-medium text-gray-900">Hoy no tienes rutas</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-gray-600">Cuando el Jefe de Transporte te asigne una ruta para hoy, aparecerá aquí. Si esperabas una, avísale.</p>
        </div>
      ) : (
        rutas.map((r) => (
          <section key={r.id} className="space-y-3" aria-labelledby={`h-${r.id}`} data-testid="mi-ruta">
            <div className="rounded-lg border border-gray-200 bg-white p-4">
              <h2 id={`h-${r.id}`} className="font-heading text-xl font-medium tracking-wide text-gray-900"><span className="tabular">{r.numero}</span></h2>
              <p className="text-sm text-gray-700">{[r.vehiculo && `Vehículo ${r.vehiculo}`, r.conductor && `Conductor ${r.conductor}`, r.auxiliar && `Auxiliar ${r.auxiliar}`].filter(Boolean).join(' · ')}</p>
              <p className="mt-1 text-sm font-medium text-gray-900" data-testid="mi-ruta-estado">{r.estado === 'EN_RUTA' ? 'En ruta' : r.estado === 'PENDIENTE_CIERRE' ? 'Todas las paradas tienen su resultado: el Jefe de Transporte cerrará la ruta' : r.estado === 'CERRADA' ? 'Ruta cerrada' : 'Liberada: todavía no sale'}</p>
              {r.paradas.length > 0 && <p className="tabular text-sm text-gray-600">{r.paradas.filter((p) => p.estado === 'ENTREGADO' || p.estado === 'NO_ENTREGADO' || p.estado === 'RECHAZADO').length} de {r.paradas.length} paradas con resultado</p>}
              {puedeFotografiarUnidad(r.estado) && <FotoUnidad r={r} />}
            </div>
            {r.paradas.length === 0 ? <p className="flex items-center gap-2 text-sm text-gray-700"><CircleAlert className="h-4 w-4" aria-hidden />Esta ruta no tiene paradas.</p>
              : <ul className="space-y-3">{r.paradas.map((p) => <Parada key={p.id} p={p} puedeMarcar={r.puedeMarcar} />)}</ul>}
          </section>
        ))
      )}
      <p className="flex items-start gap-2 text-xs text-gray-600"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />Todo lo que marques queda con tu nombre y la hora.</p>
    </div>
  )
}
