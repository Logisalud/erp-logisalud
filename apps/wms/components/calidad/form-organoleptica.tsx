'use client'

import { MARCA_BORRADOR } from '@/domain/borrador-documento'
import { useMemo, useState, type ReactNode } from 'react'
import { CheckCheck, Download, Fingerprint, Send } from 'lucide-react'
import { firmarOrganolepticaAccion, guardarOrganolepticaAccion } from '@/app/acciones-entradas'
import { FirmarConMiFirma } from '../firma/firmar-con-mi-firma'
import { CambiarNombreProducto } from '../cambiar-nombre-producto'
import { FichaEnActa } from './ficha-en-acta'
import {
  CHECKLIST_ORGANOLEPTICO, ETIQUETA_DECISION, ETIQUETA_RESPUESTA, faltantesParaEnviar, itemsNoConformes, sugerirConclusion, validarDecision,
  type Checklist, type DatosOrganoleptica, type DestinoSugerido, type Respuesta,
} from '@/domain/entradas'
import type { OrganolepticaVista } from '@/domain/entradas-vistas'
import { formatoFecha, formatoFechaHora, textoVencimiento } from '@/domain/fechas'
import { CODIGO_FORMATO } from '@/domain/formatos'
import { ETIQUETA_REGIMEN, explicarRegimen, textoMuestra } from '@/domain/muestreo'
import { ChipEstado } from '../chips'
import { useAccion } from '../usar-accion'
import { Aviso } from '../entradas/aviso'
import { SEGMENTO_CONFORME, SEGMENTO_NO_CONFORME, SEGMENTO_NO_APLICA, SEGMENTO_INACTIVO, PILDORA_ACTIVA, PILDORA_ACTIVA_ROJA, PILDORA_INACTIVA } from '@/components/estilos-opcion'

const RESPUESTAS: Respuesta[] = ['C', 'NC', 'NA']
const TXT: Record<Respuesta, string> = { C: 'Conforme', NC: 'No conforme', NA: 'No aplica' }

export function Segmentado({ nombre, valor, onCambio, deshabilitado }: { nombre: string; valor?: Respuesta; onCambio: (r: Respuesta) => void; deshabilitado: boolean }) {
  return (
    <div role="radiogroup" aria-label={nombre} className="inline-flex shrink-0 overflow-hidden rounded-full border border-gray-300 bg-white">
      {RESPUESTAS.map((r) => {
        const on = valor === r
        const cls = on ? (r === 'C' ? SEGMENTO_CONFORME : r === 'NC' ? SEGMENTO_NO_CONFORME : SEGMENTO_NO_APLICA) : SEGMENTO_INACTIVO
        return (
          <button key={r} type="button" role="radio" aria-checked={on} disabled={deshabilitado} onClick={() => onCambio(r)}
            className={`min-h-11 min-w-12 px-3 text-xs font-semibold transition duration-fast disabled:cursor-not-allowed ${cls} ${r !== 'C' ? 'border-l border-gray-300' : ''}`}>
            <span aria-hidden>{r === 'C' ? '✓ ' : r === 'NC' ? '✕ ' : ''}{r === 'NA' ? 'N.A.' : r === 'C' ? 'Sí' : 'No'}</span><span className="sr-only">{TXT[r]}</span>
          </button>
        )
      })}
    </div>
  )
}

export function FormOrganoleptica({ acta, puedeEditar, puedeDecidir, hoy, base, liberacion, puedeRenombrar = false, puedeEditarFicha = false, miFirma }: { acta: OrganolepticaVista; puedeEditar: boolean; puedeDecidir: boolean; hoy: string; base: string; liberacion?: ReactNode; puedeRenombrar?: boolean; puedeEditarFicha?: boolean; miFirma?: { nombre: string; tiene: boolean; huella?: string; prefijo: string } }) {
  const [conFirma, setConFirma] = useState(miFirma?.tiene ?? true)
  const { pendiente, mensaje, ejecutar } = useAccion()
  const bloqueada = acta.estado === 'FIRMADA'
  const editable = puedeEditar && !bloqueada
  const [checklist, setChecklist] = useState<Checklist>(acta.datos.checklist)
  const [cert, setCert] = useState<boolean | null>(acta.datos.certAnalisis)
  const [obs, setObs] = useState(acta.datos.observacion ?? '')
  const [destino, setDestino] = useState(acta.datos.destinoSugerido)
  const [conclusion, setConclusion] = useState(acta.datos.conclusion)
  const [concluyoSolo, setConcluyoSolo] = useState(acta.datos.conclusion == null)
  const [obsDt, setObsDt] = useState('')
  const [guiaDam, setGuiaDam] = useState(acta.guiaDam ?? '')
  // Katia decide el destino al firmar: parte del que propuso Sandra y lo puede cambiar (Devolución o Baja si rechaza).
  const [destinoRechazo, setDestinoRechazo] = useState<Exclude<DestinoSugerido, 'APROBADO'>>(acta.datos.destinoSugerido === 'DEVOLUCION' ? 'DEVOLUCION' : 'BAJA')

  const datos: DatosOrganoleptica = { certAnalisis: cert, checklist, observacion: obs, destinoSugerido: destino, conclusion }
  const faltan = useMemo(() => faltantesParaEnviar(datos), [checklist, cert, destino, conclusion]) // eslint-disable-line react-hooks/exhaustive-deps
  const noConformes = itemsNoConformes(checklist)
  const rsVencido = !!acta.rsVence && acta.rsVence < hoy
  const rotaAprobar = validarDecision('APROBADO', conclusion, acta.rsBloquea === false ? undefined : acta.rsVence, hoy, true, acta.productoCompleto !== false)

  function responder(id: string, r: Respuesta) {
    const nuevo = { ...checklist, [id]: r }
    setChecklist(nuevo)
    if (concluyoSolo) setConclusion(sugerirConclusion(nuevo))
  }
  function marcarConformes() {
    const nuevo = { ...checklist }
    for (const g of CHECKLIST_ORGANOLEPTICO) for (const i of g.items) if (!nuevo[i.id]) nuevo[i.id] = 'C'
    setChecklist(nuevo)
    if (concluyoSolo) setConclusion(sugerirConclusion(nuevo))
  }
  const guardar = (enviar: boolean) => ejecutar(() => guardarOrganolepticaAccion(acta.id, { certAnalisis: cert, checklist, observacion: obs, destinoSugerido: destino, conclusion, ...(acta.guiaProveedor ? {} : { guiaDam }) }, enviar),
    { exito: enviar ? 'Lista para firma de DT. Katia decide el destino y firma.' : 'Borrador guardado.' })
  const firmar = (d: DestinoSugerido) => ejecutar(() => firmarOrganolepticaAccion(acta.id, d, obsDt || undefined),
    { exito: d === 'APROBADO' ? 'Acta firmada: el lote quedó Aprobado.' : 'Acta firmada: el lote pasó a Bajas/Rechazados.' })
  const etiquetaDestino: Record<DestinoSugerido, string> = { APROBADO: 'Aprobado', DEVOLUCION: 'Devolución', BAJA: 'Baja' }
  const contraparte = acta.esDeCliente ? { k: 'Cliente', v: acta.propietario ? `Cliente: ${acta.propietario}` : undefined }
    : acta.ingresoTipo === 'DEVOLUCION' ? { k: 'Cliente que devuelve', v: acta.proveedor } : { k: 'Proveedor', v: acta.proveedor }
  const fichaEditable = puedeEditarFicha && !bloqueada


  return (
    <div className="space-y-6">
      <section className="card" aria-labelledby="datos-producto">
        <h2 id="datos-producto" className="font-heading text-lg font-medium uppercase tracking-wide text-gray-800">I. El producto</h2>
        <dl className="mt-2 grid gap-x-8 divide-y divide-gray-100 text-sm sm:grid-cols-2 sm:divide-y-0">
          <div className="py-2 sm:col-span-2" data-testid="dato-producto">
            <div className="flex justify-between gap-3"><dt className="text-gray-600">Producto</dt><dd className="text-right font-medium text-gray-900" data-testid="nombre-producto">{acta.producto || '—'}</dd></div>
            {puedeRenombrar && !bloqueada && <div className="text-right"><CambiarNombreProducto key={acta.producto} productoId={acta.productoId} nombre={acta.producto} /></div>}
          </div>
          {([
            ['Nombre genérico', acta.principioActivo, 'dato-generico'], ['Lote', acta.lote, 'dato-lote'], ['Vence', acta.vence ? textoVencimiento(acta.vence, acta.venceTexto) : undefined, 'dato-vence'],
            ['O/C', acta.ocCodigo, 'dato-oc'], [contraparte.k, contraparte.v, 'dato-contraparte'],
            ['Registro sanitario', acta.registroSanitario, 'dato-rs'], ['Vence el registro', acta.rsVence ? formatoFecha(acta.rsVence) : undefined, 'dato-rs-vence'],
            ['Laboratorio / fabricante', acta.fabricante, 'dato-fabricante'], ['Forma de presentación', acta.formaPresentacion, 'dato-forma'],
            ['Cantidad del lote', `${acta.cantidadLote.toLocaleString('es-PE')} unidades`, 'dato-cantidad'],
          ] as const).map(([k, v, t]) => <div key={t} className="flex justify-between gap-3 py-2" data-testid={t}><dt className="text-gray-600">{k}</dt><dd className="text-right text-gray-900">{v || '—'}</dd></div>)}
          <div className="flex flex-wrap items-center justify-between gap-3 py-2 sm:col-span-2" data-testid="dato-guia">
            <dt className="text-gray-600"><label htmlFor="guia-dam">N.° de guía/DAM</label></dt>
            <dd className="text-right text-gray-900">{acta.guiaProveedor ? acta.guiaProveedor
              : editable ? <input id="guia-dam" className="campo !min-h-10 w-56 max-w-full" value={guiaDam} onChange={(e) => setGuiaDam(e.target.value)} placeholder="La solicitud no la trae: escríbela" autoComplete="off" data-testid="guia-dam" />
              : (acta.guiaDam || '—')}</dd>
          </div>
        </dl>
        {acta.faltanFicha && acta.faltanFicha.length > 0 && !bloqueada && <div className="mt-3"><Aviso tipo="atencion" testid="falta-ficha">{acta.productoCompleto ? 'Puedes aprobar, pero falta completar en la ficha:' : 'Para aprobar falta en la ficha:'} <strong>{acta.faltanFicha.join(', ')}</strong>.{fichaEditable ? ' Complétalo aquí mismo.' : ''}</Aviso></div>}
        {fichaEditable && <FichaEnActa key={`${acta.registroSanitario}-${acta.rsVence}-${acta.fabricante}`} productoId={acta.productoId} registroSanitario={acta.registroSanitario} rsVence={acta.rsVence} fabricante={acta.fabricante} abiertoAlInicio={(acta.faltanFicha?.length ?? 0) > 0} />}
        <p className="mt-2 text-xs text-gray-600" data-testid="version-formato">Formato {CODIGO_FORMATO.ACTA_ORGANOLEPTICA} · versión {acta.formatoVersion ?? 1}</p>
        <p className="mt-3 rounded-md bg-teal-50 p-3 text-sm text-teal-950" data-testid="muestra"><strong>{textoMuestra(acta.cantidadMuestra, acta.regimenMuestreo, acta.tablaMuestreo, acta.cantidadLote)}</strong>{acta.regimenMuestreo ? ` ${explicarRegimen(acta.regimenMuestreo)}` : ''} La muestra vuelve completa a su caja: no descuenta stock.</p>
        {acta.regimenMuestreo && <p className="mt-1 text-xs text-gray-600" data-testid="regimen-muestreo">{ETIQUETA_REGIMEN[acta.regimenMuestreo]} · tabla {acta.tablaMuestreo}. La tabla es un parámetro: Dirección Técnica la cambia sin tocar el sistema.</p>}
        {rsVencido && <div className="mt-3"><Aviso tipo={acta.rsBloquea === false ? 'atencion' : 'error'} testid="aviso-rs-vencido"><strong>El registro sanitario está vencido.</strong> {acta.rsBloquea === false ? 'Puedes aprobar el lote, pero confirma el vencimiento del registro y corrige la ficha.' : 'Este lote se puede rechazar, pero no aprobar, hasta que Dirección Técnica resuelva el registro.'}</Aviso></div>}
      </section>

      {!bloqueada && editable && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-700">Para cada punto marca <strong>Sí</strong> (conforme), <strong>No</strong> (no conforme) o <strong>N.A.</strong></p>
          <button type="button" className="btn-secondary btn-sm" onClick={marcarConformes} data-testid="marcar-conformes"><CheckCheck className="h-4 w-4" aria-hidden />Marcar lo que falta como conforme</button>
        </div>
      )}

      {CHECKLIST_ORGANOLEPTICO.map((g) => (
        <section key={g.id} className="card" aria-labelledby={`g-${g.id}`} data-testid={`grupo-${g.id}`}>
          <h2 id={`g-${g.id}`} className="font-heading text-lg font-medium uppercase tracking-wide text-gray-800">{g.titulo}</h2>
          <ul className="mt-2 divide-y divide-gray-100">
            {g.items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
                <span className="min-w-0 flex-1 text-sm text-gray-900">{i.texto}</span>
                {editable ? <Segmentado nombre={i.texto} valor={checklist[i.id]} onCambio={(r) => responder(i.id, r)} deshabilitado={false} />
                  : <span className="text-sm font-medium text-gray-900">{checklist[i.id] ? ETIQUETA_RESPUESTA[checklist[i.id]] : '—'}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section className="card space-y-5" aria-labelledby="cierre">
        <h2 id="cierre" className="font-heading text-lg font-medium uppercase tracking-wide text-gray-800">Cierre del acta</h2>
        <fieldset>
          <legend className="etiqueta">Trae certificado de análisis o protocolo analítico</legend>
          <div role="radiogroup" className="flex gap-2">{[true, false].map((v) => <button key={String(v)} type="button" role="radio" aria-checked={cert === v} disabled={!editable} onClick={() => setCert(v)} className={`min-h-11 min-w-20 rounded-full border px-4 text-sm font-medium ${cert === v ? PILDORA_ACTIVA : PILDORA_INACTIVA} disabled:cursor-not-allowed`}>{v ? 'Sí' : 'No'}</button>)}</div>
        </fieldset>
        <div><label htmlFor="obs-org" className="etiqueta">Observación</label><textarea id="obs-org" rows={2} className="campo py-2" value={obs} disabled={!editable} onChange={(e) => setObs(e.target.value)} /></div>
        <fieldset>
          <legend className="etiqueta">Destino que propones (Dirección Técnica lo decide al firmar)</legend>
          <div role="radiogroup" className="flex flex-wrap gap-2">{([['APROBADO', 'Aprobado'], ['DEVOLUCION', 'Devolución'], ['BAJA', 'Baja']] as const).map(([v, t]) => <button key={v} type="button" role="radio" aria-checked={destino === v} disabled={!editable} onClick={() => setDestino(v)} className={`min-h-11 rounded-full border px-4 text-sm font-medium ${destino === v ? PILDORA_ACTIVA : PILDORA_INACTIVA} disabled:cursor-not-allowed`}>{t}</button>)}</div>
        </fieldset>
        <fieldset>
          <legend className="etiqueta">Conclusión</legend>
          <div role="radiogroup" className="flex flex-wrap gap-2">{([['CONFORME', 'Conforme'], ['NO_CONFORME', 'No conforme']] as const).map(([v, t]) => <button key={v} type="button" role="radio" aria-checked={conclusion === v} disabled={!editable} onClick={() => { setConclusion(v); setConcluyoSolo(false) }} data-testid={`conclusion-${v}`} className={`min-h-11 rounded-full border px-4 text-sm font-medium ${conclusion === v ? (v === 'CONFORME' ? PILDORA_ACTIVA : PILDORA_ACTIVA_ROJA) : PILDORA_INACTIVA} disabled:cursor-not-allowed`}>{t}</button>)}</div>
          {noConformes.length > 0 && editable && <p className="mt-2 text-sm text-red-800">Marcaste como no conforme: {noConformes.slice(0, 3).join('; ')}{noConformes.length > 3 ? ` y ${noConformes.length - 3} más` : ''}.</p>}
        </fieldset>
        {acta.estado !== 'FIRMADA' && editable && (
          <div className="space-y-3 border-t border-gray-200 pt-4">
            {faltan.length > 0 && <Aviso tipo="info" testid="faltan-enviar"><p className="font-medium">Para dejarla lista para firma de DT falta:</p><ul className="mt-1 list-disc pl-5">{faltan.map((f) => <li key={f}>{f}</li>)}</ul></Aviso>}
            <div className="flex flex-wrap gap-3">
              <button type="button" className="btn-secondary" disabled={pendiente} onClick={() => guardar(false)} data-testid="guardar-borrador">Guardar borrador</button>
              {acta.estado === 'BORRADOR' && <button type="button" className="btn-primary" disabled={pendiente || faltan.length > 0} onClick={() => guardar(true)} data-testid="enviar-dt"><Send className="h-5 w-5" aria-hidden />Dejar lista para firma de DT</button>}
              {acta.estado === 'PENDIENTE_DT' && <span className="inline-flex items-center text-sm text-amber-900" data-testid="lista-para-firma">Lista para firma de DT: Katia decide el destino y firma. Puedes seguir corrigiéndola.</span>}
            </div>
          </div>
        )}
      </section>

      {acta.estado === 'PENDIENTE_DT' && puedeDecidir && !acta.esDeCliente && (
        <section className="card border-2 border-logisalud-teal" aria-labelledby="decision" data-testid="panel-decision">
          <h2 id="decision" className="font-heading text-lg font-medium uppercase tracking-wide text-gray-800">Decisión de Dirección Técnica</h2>
          <p className="mt-1 text-sm text-gray-700">Tú decides el destino y firmas. Al firmar, las {acta.cantidadLote.toLocaleString('es-PE')} unidades de este lote cambian de estado en su lugar y quedan por trasladar. Aprobado nunca vuelve a Cuarentena.</p>
          <p className="mt-2 text-sm text-gray-900" data-testid="destino-propuesto">Sandra propuso: <strong>{acta.datos.destinoSugerido ? etiquetaDestino[acta.datos.destinoSugerido] : '—'}</strong>. Puedes cambiarlo.</p>
          <div className="mt-3"><label htmlFor="obs-dt" className="etiqueta">Observación (obligatoria si rechazas)</label><input id="obs-dt" className="campo" value={obsDt} onChange={(e) => setObsDt(e.target.value)} autoComplete="off" /></div>
          {!rotaAprobar.ok && <div className="mt-3"><Aviso tipo="atencion" testid="motivo-no-aprobar">{rotaAprobar.mensaje}{acta.faltanFicha?.length ? ' Puedes completarlo arriba, en «I. El producto», y luego firmar.' : ''}</Aviso></div>}
          {/* 0073: Dirección Técnica firma con su firma guardada (la primera vez la dibuja aquí) */}
          {miFirma && <FirmarConMiFirma nombre={miFirma.nombre} tieneFirma={miFirma.tiene} huella={miFirma.huella} prefijo={miFirma.prefijo} alCambiarGuardada={setConFirma} />}
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" className="btn-primary" disabled={pendiente || !rotaAprobar.ok || !conFirma} onClick={() => firmar('APROBADO')} data-testid="aprobar">Aprobar y firmar</button>
          </div>
          <fieldset className="mt-4 border-t border-gray-200 pt-4">
            <legend className="etiqueta">Si no se aprueba, destino</legend>
            <div role="radiogroup" className="flex flex-wrap gap-2">{(['DEVOLUCION', 'BAJA'] as const).map((d) => <button key={d} type="button" role="radio" aria-checked={destinoRechazo === d} onClick={() => setDestinoRechazo(d)} data-testid={`destino-final-${d}`} className={`min-h-11 rounded-full border px-4 text-sm font-medium ${destinoRechazo === d ? PILDORA_ACTIVA_ROJA : PILDORA_INACTIVA}`}>{etiquetaDestino[d]}</button>)}</div>
            <button type="button" className="btn-secondary mt-3" disabled={pendiente || !conFirma} onClick={() => firmar(destinoRechazo)} data-testid="rechazar">Enviar a Bajas/Rechazados ({etiquetaDestino[destinoRechazo]}) y firmar</button>
          </fieldset>
        </section>
      )}

      {liberacion}

      {bloqueada && acta.decision && (
        <section className="card" aria-labelledby="resultado" data-testid="resultado-acta">
          <h2 id="resultado" className="font-heading text-lg font-medium uppercase tracking-wide text-gray-800">Acta firmada</h2>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-gray-900">Decisión: <ChipEstado estado={acta.decision} /> <span className="text-sm text-gray-600">{ETIQUETA_DECISION[acta.decision]} · {acta.decididoPor} · {formatoFechaHora(acta.decididoEn)}</span></p>
          {acta.destinoFinal && <p className="mt-1 text-sm text-gray-700" data-testid="destino-final">Destino decidido: <strong>{etiquetaDestino[acta.destinoFinal]}</strong>{acta.datos.destinoSugerido && acta.datos.destinoSugerido !== acta.destinoFinal ? ` (Sandra había propuesto ${etiquetaDestino[acta.datos.destinoSugerido]})` : ''}</p>}
          {acta.observacionDt && <p className="mt-1 text-sm text-gray-700">Observación: {acta.observacionDt}</p>}
          <p className="mt-2 flex items-center gap-1.5 text-xs text-gray-600"><Fingerprint className="h-3.5 w-3.5" aria-hidden />Huella <code className="tabular">{acta.hash?.slice(0, 12)}…</code></p>
          <p className="mt-3 text-xs text-gray-600">Un acta firmada no se edita ni se anula: lo que decidió ya cambió el estado del lote. Si hace falta corregirlo, se hace un nuevo cambio de estado hacia Bajas/Rechazados con su sustento.</p>
        </section>
      )}

      <section className="flex flex-wrap items-center gap-2" aria-label="Descargar el acta">
        <a className="btn-secondary btn-sm" href={`${base}/pdf`} target="_blank" rel="noopener" data-testid="pdf-organoleptica"><Download className="h-4 w-4" aria-hidden />Ver el PDF</a>
        <a className="btn-secondary btn-sm" href={`${base}/xlsx`} download data-testid="xlsx-organoleptica"><Download className="h-4 w-4" aria-hidden />Descargar Excel</a>
        {!bloqueada && <span className="text-xs text-gray-600" data-testid="aviso-borrador-organoleptica">Mientras no esté firmada, el PDF y el Excel salen marcados «{MARCA_BORRADOR}».</span>}
      </section>

      {mensaje && <Aviso tipo={mensaje.tipo === 'ok' ? 'ok' : 'error'}>{mensaje.texto}</Aviso>}
    </div>
  )
}
