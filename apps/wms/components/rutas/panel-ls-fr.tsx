'use client'

import Link from 'next/link'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Archive, CheckCircle2, Clock, Eye, FileText, Printer, ScanLine, TriangleAlert, Upload } from 'lucide-react'
import { registrarImpresionLsFrAccion, subirEscaneoLsFrAccion } from '@/app/acciones-rutas'
import { motivoNoSeEscanea, tamanoLegible } from '@/domain/cierre-ruta'
import { formatoFecha, formatoFechaHora } from '@/domain/fechas'
import { TEXTO_HOJA_DIGEMID_AL_FINAL, hojaDigemidDisponible, escaneoVigente, type RegistroLsFrVista } from '@/domain/ls-fr-43-03'
import type { PedidoParaPaquete } from '@/domain/documentacion'
import type { RutaVista } from '@/domain/rutas'
import { Aviso } from '../entradas/aviso'
import { useAccion } from '../usar-accion'
import { SelectorPaquete } from './selector-paquete'

const chip = 'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium leading-none whitespace-nowrap'
const CHIP_OK = 'border-green-200 bg-green-50 text-green-800'
const CHIP_AVISO = 'border-amber-300 bg-amber-50 text-amber-900'
const CHIP_NEUTRO = 'border-gray-300 bg-gray-50 text-gray-700'

/** Una fila de estado del formato: ícono + título + lo que pasó (o lo que falta) y, a la derecha, su acción. */
function Paso({ icono, titulo, estado, testid, children }: { icono: ReactNode; titulo: string; estado: ReactNode; testid: string; children?: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-gray-100 pt-4 first:border-t-0 first:pt-0" aria-label={titulo} data-testid={testid}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="text-gray-500" aria-hidden>{icono}</span>
        <h3 className="font-medium text-gray-900">{titulo}</h3>
        {estado}
      </div>
      {children}
    </section>
  )
}

function Campo({ id, etiqueta, ayuda, error, children }: { id: string; etiqueta: string; ayuda?: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="etiqueta">{etiqueta}{ayuda && <span className="font-normal text-gray-600"> {ayuda}</span>}</label>
      {children}
      {error && <p className="mt-1 text-sm text-red-800" role="alert">{error}</p>}
    </div>
  )
}

/**
 * El formato LS-FR.43.03 de la ruta: lo genera el WMS desde la ruta. Aquí se IMPRIME la copia que viaja con el conductor (queda registrado quién y cuándo),
 * y se sube el ESCANEO firmado (conductor y Dirección Técnica; se conserva 5 años). El paso «Cierre de la ruta y temperatura» se quitó de la pantalla por decisión de Sebas
 * (2026-12-11): la ruta queda en «Pendiente de cierre» cuando el transportista termina y no se pide la temperatura aquí.
 */
export function PanelLsFr({ ruta, registro, puedeRegistrar = false, pedidosPaquete }: { ruta: RutaVista; registro: RegistroLsFrVista | null; /** Ya no se usa: el cierre de la ruta con la temperatura salió de la pantalla (2026-12-11). */ puedeCerrar?: boolean; puedeRegistrar?: boolean; pedidosPaquete?: PedidoParaPaquete[] }) {
  const impresion = useAccion()
  const escaneo = useAccion()
  const [cambiandoEscaneo, setCambiandoEscaneo] = useState(false)
  const [historial, setHistorial] = useState(false)
  const [okImpresion, setOkImpresion] = useState<string | null>(null)

  if (!registro) {
    return (
      <section className="rounded-lg border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-700" aria-label="Formato LS-FR.43.03" data-testid="lsfr-pendiente">
        <p className="font-medium text-gray-900">Formato LS-FR.43.03 · Planificación de ruta</p>
        <p className="mt-1">Se crea cuando confirmas la ruta.</p>
      </section>
    )
  }

  const escaneoActual = escaneoVigente(registro)
  const impresiones = registro.impresiones
  const ultima = impresiones[0]
  const cerrada = ruta.estado === 'CERRADA'
  const sinEscaneo = motivoNoSeEscanea(ruta.estado)

  // La ventana se abre en el clic (así el navegador no la bloquea) y se llena cuando la impresión quedó registrada.
  const imprimir = () => {
    const ventana = window.open('', '_blank')
    setOkImpresion(null)
    impresion.ejecutar(() => registrarImpresionLsFrAccion(ruta.id), {
      alExito: (r) => {
        if (ventana) ventana.location.href = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/rutas/${ruta.id}/pdf`
        setOkImpresion(`Impresión registrada (${r.impresiones === 1 ? 'la primera' : `la n.º ${r.impresiones}`}). ${ventana ? 'Se abrió el PDF para imprimir.' : 'Abre el PDF con «Ver el PDF» para imprimirlo.'} Siguiente: entrega la copia al conductor antes de la salida.`)
      },
    })
  }

  const alSubirEscaneo = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    fd.set('rutaId', ruta.id)
    escaneo.ejecutar(() => subirEscaneoLsFrAccion(fd), {
      exito: `Escaneo subido. ${cerrada ? 'El formato quedó archivado.' : 'El formato quedó archivado.'} Se conserva ${registro.conservacionAnios} años.`,
      alExito: () => setCambiandoEscaneo(false),
    })
  }
  const errEscaneo = escaneo.mensaje?.errores ?? {}

  return (
    <section className="space-y-5 rounded-lg border border-gray-200 bg-white p-4 md:p-5" aria-label="Formato LS-FR.43.03" data-testid="lsfr-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-medium text-gray-900">Formato {registro.codigo} · Planificación de ruta</h2>
          <p className="text-sm text-gray-700">Versión {registro.version} · {registro.filas.length} {registro.filas.length === 1 ? 'fila' : 'filas'} en {registro.paginas} {registro.paginas === 1 ? 'página' : 'páginas'} · usuario: <strong className="font-medium">{registro.usuario ?? 'sin dato'}</strong> · lo genera el WMS desde la ruta</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {puedeRegistrar && (
            <button type="button" className="btn-primary" onClick={imprimir} disabled={impresion.pendiente} data-testid="imprimir-lsfr"><Printer className="h-5 w-5" aria-hidden />{impresion.pendiente ? 'Registrando…' : 'Imprimir la copia del conductor'}</button>
          )}
          <Link href={`/rutas/${ruta.id}/vista-transportista`} className="btn-secondary" data-testid="ver-como-transportista"><Eye className="h-5 w-5" aria-hidden />Así la ve el transportista</Link>
          {hojaDigemidDisponible(ruta.estado)
            ? <a href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/rutas/${ruta.id}/pdf?digemid=1`} target="_blank" rel="noopener" className="btn-secondary" data-testid="ver-digemid"><FileText className="h-5 w-5" aria-hidden />Hoja para DIGEMID (solo lo entregado)</a>
            : <span className="inline-flex flex-col" data-testid="digemid-al-final"><button type="button" className="btn-secondary" disabled aria-describedby="digemid-ayuda" data-testid="ver-digemid"><FileText className="h-5 w-5" aria-hidden />Hoja para DIGEMID (solo lo entregado)</button><span id="digemid-ayuda" className="mt-1 max-w-xs text-xs text-gray-600">{TEXTO_HOJA_DIGEMID_AL_FINAL}</span></span>}
          <a href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/rutas/${ruta.id}/pdf`} target="_blank" rel="noopener" className="btn-secondary" data-testid="ver-lsfr"><FileText className="h-5 w-5" aria-hidden />Ver el PDF</a>
          {!pedidosPaquete && <a href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/rutas/${ruta.id}/paquete`} target="_blank" rel="noopener" className="btn-secondary" data-testid="paquete-ruta"><FileText className="h-5 w-5" aria-hidden />Imprimir el paquete documental de la ruta</a>}
        </div>
      </div>
      {pedidosPaquete && pedidosPaquete.length > 0 && <SelectorPaquete rutaId={ruta.id} pedidos={pedidosPaquete} />}
      {registro.conductorReal && (
        <p className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="lsfr-conductor-documentos">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />El formato lleva a {registro.conductor}. El conductor real de la ruta es {registro.conductorReal} y así queda registrado, junto con cada impresión.
        </p>
      )}
      {impresion.mensaje?.tipo === 'error' && <Aviso tipo="error" testid="impresion-error">{impresion.mensaje.texto}</Aviso>}
      {okImpresion && impresion.mensaje?.tipo !== 'error' && <Aviso tipo="ok" testid="impresion-ok">{okImpresion}</Aviso>}

      {/* 1. La copia impresa */}
      <Paso icono={<Printer className="h-5 w-5" />} titulo="Copia impresa" testid="paso-impresion"
        estado={impresiones.length > 0
          ? <span className={`${chip} ${CHIP_OK}`}><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Impresa {impresiones.length === 1 ? 'una vez' : `${impresiones.length} veces`}</span>
          : <span className={`${chip} ${CHIP_AVISO}`}><TriangleAlert className="h-3.5 w-3.5" aria-hidden />Sin imprimir</span>}>
        {impresiones.length > 0
          ? <p className="text-sm text-gray-700" data-testid="impresion-ultima">La última la imprimió {ultima.por} el {formatoFechaHora(ultima.en)}{ultima.antesDeSalir ? ', antes de la salida' : ', después de la salida'}.</p>
          : <p className="text-sm text-gray-700" data-testid="impresion-pendiente">La copia viaja con el conductor: se imprime antes de la salida. Al liberar la unidad te avisamos si todavía no se imprimió.</p>}
      </Paso>

      {/* 2. El escaneo firmado */}
      <Paso icono={<ScanLine className="h-5 w-5" />} titulo="Escaneo del formato firmado" testid="paso-escaneo"
        estado={escaneoActual
          ? <span className={`${chip} ${CHIP_OK}`}><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Subido</span>
          : <span className={`${chip} ${CHIP_NEUTRO}`}><Clock className="h-3.5 w-3.5" aria-hidden />{sinEscaneo ? 'Todavía no se puede subir' : 'Falta subirlo'}</span>}>
        {escaneoActual ? (
          <div className="space-y-2 text-sm text-gray-700">
            <p data-testid="escaneo-actual"><Link href={`/rutas/${ruta.id}/archivo/escaneo`} target="_blank" className="font-medium text-green-800 underline">{escaneoActual.nombre}</Link> · {tamanoLegible(escaneoActual.bytes)} · lo subió {escaneoActual.subidoPor} el {formatoFechaHora(escaneoActual.subidoEn)}</p>
            <p data-testid="escaneo-conservacion"><Archive className="mr-1.5 inline h-4 w-4 text-gray-500" aria-hidden />Se conserva {registro.conservacionAnios} años, en físico y en digital: hasta el {formatoFecha(escaneoActual.conservarHasta)}. Nada se borra.</p>
            {puedeRegistrar && !cambiandoEscaneo && <button type="button" className="btn-secondary btn-sm" onClick={() => setCambiandoEscaneo(true)} data-testid="cambiar-escaneo">Subir un escaneo nuevo</button>}
          </div>
        ) : sinEscaneo ? (
          <p className="text-sm text-gray-700" data-testid="escaneo-aun-no">Se sube desde que la unidad se libera, con las firmas del conductor y de Dirección Técnica. Hoy la ruta está {ruta.estado === 'BORRADOR' ? 'en borrador' : 'planificada'}.</p>
        ) : !puedeRegistrar ? (
          <p className="text-sm text-gray-700" data-testid="escaneo-falta">Falta el escaneo firmado. Lo sube el Jefe de Transporte, el Jefe de Almacén o Dirección Técnica.</p>
        ) : null}
        {puedeRegistrar && !sinEscaneo && (!escaneoActual || cambiandoEscaneo) && (
          <form onSubmit={alSubirEscaneo} className="space-y-3" data-testid="form-escaneo">
            <Campo id="escaneo-archivo" etiqueta="Escaneo firmado" ayuda="(PDF, JPG o PNG, hasta 10 MB)" error={errEscaneo.archivo}>
              <input id="escaneo-archivo" name="archivo" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/*" className="campo" required aria-invalid={!!errEscaneo.archivo} data-testid="escaneo-archivo" />
            </Campo>
            {escaneoActual && (
              <Campo id="escaneo-motivo" etiqueta="¿Por qué lo cambias?" ayuda="(el anterior se conserva)" error={errEscaneo.motivo}>
                <input id="escaneo-motivo" name="motivo" className="campo" autoComplete="off" required data-testid="escaneo-motivo" />
              </Campo>
            )}
            {escaneo.mensaje?.tipo === 'error' && !escaneo.mensaje.errores && <Aviso tipo="error" testid="escaneo-error">{escaneo.mensaje.texto}</Aviso>}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn-primary" disabled={escaneo.pendiente} data-testid="escaneo-subir"><Upload className="h-5 w-5" aria-hidden />{escaneo.pendiente ? 'Subiendo…' : 'Subir el escaneo'}</button>
              {cambiandoEscaneo && <button type="button" className="btn-secondary" onClick={() => setCambiandoEscaneo(false)}>Cancelar</button>}
            </div>
          </form>
        )}
        {escaneo.mensaje?.tipo === 'ok' && <Aviso tipo="ok" testid="escaneo-ok">{escaneo.mensaje.texto}</Aviso>}
        {registro.escaneos.length > 1 && (
          <details className="text-sm text-gray-700" onToggle={(e) => setHistorial((e.target as HTMLDetailsElement).open)} data-testid="escaneo-historial">
            <summary className="min-h-11 cursor-pointer py-2 font-medium text-gray-900">Versiones anteriores ({registro.escaneos.length - 1})</summary>
            {historial && <ul className="space-y-1 pl-1">{registro.escaneos.filter((x) => !x.vigente).map((x) => <li key={x.version}>Versión {x.version}: <Link href={`/rutas/${ruta.id}/archivo/escaneo?v=${x.version}`} target="_blank" className="font-medium text-green-800 underline">{x.nombre}</Link> · {x.subidoPor} · {formatoFechaHora(x.subidoEn)}</li>)}</ul>}
          </details>
        )}
      </Paso>
    </section>
  )
}
