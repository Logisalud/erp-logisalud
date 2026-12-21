import { notFound } from 'next/navigation'
import { Encabezado } from '@/components/nav'
import { CompletarFactura } from './completar-factura'
import { Money } from '@/components/money'
import Link from 'next/link'
import { perfilActual } from '@logisalud/auth/server'
import { obtenerObligacion } from '@/services/obligaciones'
import { comprobantesDeObligacion } from '@/services/solicitudes-gasto'
import { ETIQUETA_ORIGEN, type OrigenObligacion } from '@/domain/reportes'
import { listarLetrasDeObligacion } from '@/services/financiamiento'
import {
  ETIQUETA_ESTADO, esOrigenAnulable, exigeRespuestaDetraccion, puedeAnularseObligacion,
  puedeRechazarseObligacion, puedeRegistrarsePagoHistorico, siguientePasoPagoDirecto,
  UMBRAL_DETRACCION_PEN,
} from '@/domain/obligacion'
import { esContabilidadDecisora } from '@/domain/pendientes-aprobar'
import { etiquetaEdicion, puedeEditarseObligacion } from '@/domain/edicion'
import type { Moneda } from '@/domain/servicio'
import { ETIQUETA_ESTADO_VENCIMIENTO, puedePagarseEnCuotas } from '@/domain/financiamiento'
import { BotonConformidad } from './conformidad'
import { BotonAnularPagoDirecto, BotonRechazarPagoDirecto } from './acciones-pago-directo'
import { BotonPagoHistorico } from './pago-historico'
import { listarCuentasEmpresa } from '@/services/cuentas-empresa'
import { etiquetaCuentaEmpresa } from '@/domain/cuenta-empresa'
import { BotonReemplazarConstancia } from './reemplazar-constancia'
import { constanciaVencidaAlPagar, explicarRetencion, noSuperaUmbral } from '@/domain/retencion-4ta'
import { BotonCorregirFechaPago } from './corregir-fecha-pago'
import { etiquetaReemplazo, puedeReemplazarConstancia } from '@/domain/reemplazo-constancia'
import { etiquetaCorreccion, puedeCorregirFechaDePago } from '@/domain/correccion-fecha-pago'
import { NotasCredito } from './notas-credito'
import { NotaCreditoDeRecepcion } from './nota-credito-recepcion'
import { puedeRegistrarNotaCreditoDeRecepcion } from '@/domain/nota-credito-recepcion'
import { VerVoucher } from './ver-voucher'
import { verComprobanteGastoAction, verLegajoPagoDirectoAction } from './actions'

export const dynamic = 'force-dynamic'

export default async function DetalleObligacion({ params }: { params: { id: string } }) {
  const obligacion = await obtenerObligacion(params.id)
  if (!obligacion) notFound()

  const perfil = await perfilActual()
  // Los comprobantes de la solicitud que originó esta obligación. Están en
  // otro Bounded Context (gastos) y por eso no venían en `obtenerObligacion`
  // — pero quien mira la obligación necesita ver el papel que la sustenta.
  const comprobantes = await comprobantesDeObligacion(params.id)
  // "Dar conformidad" es de Contabilidad — de TODA el área desde el
  // 2026-09-19, no solo del rol admin. Se reusa el mismo gate que la bandeja
  // de "Pendientes de aprobar" en vez de repetir el criterio acá: cuando
  // divergían, la bandeja no mostraba la fila o mostraba una sin botón.
  const califica = esContabilidadDecisora(perfil)
  // Caso A de la recepción de tres columnas: llegó menos de lo facturado.
  // Hasta que esté la nota de crédito del proveedor, esta obligación no entra
  // a ninguna propuesta de pago (services/propuestas.ts) — y es lo ÚNICO que
  // hay que decidir acá, así que el resto de las acciones esperan.
  const esperaNotaCredito = obligacion.espera_nota_credito
  const puedeRegistrarNc =
    puedeRegistrarNotaCreditoDeRecepcion(perfil) && !!obligacion.proveedor_id
  const puedeDarConformidad =
    califica &&
    !esperaNotaCredito &&
    (obligacion.estado === 'registrada' || obligacion.estado === 'observada')
  // Pieza E: sin factura real no hay nada que conformar ni pagar — lo único
  // que se puede hacer es completar el comprobante que faltaba.
  const pendienteDeFactura = obligacion.estado === 'pendiente_factura'
  // "Pago en cuotas" (0044): ya no es exclusivo de compras — un servicio o
  // un pago directo a un proveedor también se pueden pactar en cuotas.
  const puedeCanjearPorLetras = puedePagarseEnCuotas(obligacion.origen, obligacion.estado, !!obligacion.proveedor)
  const letras = obligacion.estado === 'canjeada_por_letra' ? await listarLetrasDeObligacion(obligacion.id) : []
  // Desde 0043 anular y rechazar escriben un estado real, así que
  // `puedeAnularseObligacion`/`puedeRechazarseObligacion` ya devuelven
  // false sobre algo ya cortado — no hace falta chequear las columnas.
  // El origen ya no es solo 'gasto_directo': un anticipo y un reembolso
  // convertidos en obligación no tenían NINGUNA salida hacia atrás.
  const origenCortable = esOrigenAnulable(obligacion.origen)
  const nombreRegistro = (ETIQUETA_ORIGEN[obligacion.origen as OrigenObligacion] ?? 'registro').toLowerCase()
  // Editar: cualquiera, pero solo antes de la conformidad de Contabilidad
  // (domain/edicion.ts). Solo Pago Directo — una obligación de compra o
  // servicio se corrige en su OC u OS.
  const puedeEditar =
    obligacion.origen === 'gasto_directo' && puedeEditarseObligacion(obligacion.estado)
  const rastroEdicion = etiquetaEdicion(obligacion.editadoPor, obligacion.editadoEn)
  // Backlog pre-ERP: el pago YA ocurrió, así que se documenta y la
  // obligación pasa directo a "pagada" — sin conformidad ni propuesta, que
  // no deciden nada sobre un desembolso de hace meses. El servicio revalida
  // la categoría contra la base; acá solo se decide si mostrar el botón.
  // Reemplazar la constancia: solo admin, y solo si hay un pago registrado.
  // No cambia ningún dato financiero — ver domain/reemplazo-constancia.ts.
  const puedeReemplazar = puedeReemplazarConstancia(perfil) && !!obligacion.pago
  const rastroReemplazo = obligacion.pago
    ? etiquetaReemplazo(
        obligacion.pago.voucher_reemplazado_cual,
        obligacion.pago.reemplazadoPor,
        obligacion.pago.voucher_reemplazado_en,
        obligacion.pago.voucher_reemplazado_motivo
      )
    : null
  // Corregir la fecha del pago: mismo permiso que reemplazar la constancia
  // (solo admin) y también exige que haya un pago. Va aparte porque cambiar
  // la fecha SÍ mueve plata entre periodos — ver domain/correccion-fecha-pago.ts.
  const puedeCorregirFecha = puedeCorregirFechaDePago(perfil) && !!obligacion.pago
  const rastroCorreccion = obligacion.pago
    ? etiquetaCorreccion(
        obligacion.pago.fecha_pago_corregida_de,
        obligacion.pago.corregidaPor,
        obligacion.pago.fecha_pago_corregida_en,
        obligacion.pago.fecha_pago_corregida_motivo
      )
    : null
  const puedePagoHistorico = puedeRegistrarsePagoHistorico(
    obligacion.estado,
    obligacion.categoriaPagoDirecto?.nombre ?? null
  )
  // Solo se piden si el botón va a aparecer: la inmensa mayoría de las fichas
  // no lo muestran y no tiene sentido una consulta más por cada una.
  const cuentasEmpresa = puedePagoHistorico ? await listarCuentasEmpresa() : []
  const puedeAnular = origenCortable && puedeAnularseObligacion(obligacion.estado)
  // "Rechazar" es la contraparte de "Dar conformidad", así que lo ve quien
  // puede conformar: Contabilidad rol admin (mismo criterio de la Fase 1.7).
  const puedeRechazar = califica && origenCortable && puedeRechazarseObligacion(obligacion.estado)

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <Encabezado titulo={obligacion.codigo} atras={{ href: '/cuentas-por-pagar', texto: 'Cuentas por Pagar' }} />

      {/* Arriba de todo y antes de los datos: es el único motivo por el que
          esta obligación está detenida, y quien la abre necesita verlo sin
          buscarlo. */}
      {esperaNotaCredito ? (
        puedeRegistrarNc ? (
          <div className="mb-4">
            <NotaCreditoDeRecepcion
              obligacionId={obligacion.id}
              codigo={obligacion.codigo}
              total={obligacion.total}
              moneda={obligacion.moneda}
              observaciones={obligacion.observaciones}
            />
          </div>
        ) : (
          <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            En la recepción llegó menos mercadería de la que dice la factura. Esta obligación no
            entra a propuesta de pago hasta que Contabilidad registre la nota de crédito del
            proveedor.
          </p>
        )
      ) : null}

      <section className="card">
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
          <Dato
            termino={obligacion.proveedor ? 'Proveedor' : 'Beneficiario'}
            valor={obligacion.proveedor?.razon_social ?? obligacion.beneficiario?.nombre ?? null}
          />
          <Dato termino="Estado" valor={ETIQUETA_ESTADO[obligacion.estado]} />
          <Dato termino="N° factura" valor={obligacion.numero_factura} />
          <Dato termino="Fecha de factura" valor={obligacion.fecha_factura} />
          <Dato termino="Vencimiento del pago" valor={obligacion.fecha_vencimiento_real} />
          <Dato termino="Origen" valor={obligacion.origen} />
        </dl>
        {rastroEdicion ? <p className="mt-2 text-xs text-gray-500">{rastroEdicion}</p> : null}
        {puedeEditar ? (
          <Link
            href={`/cuentas-por-pagar/${obligacion.id}/editar`}
            className="btn-secondary mt-4 inline-flex"
          >
            Editar
          </Link>
        ) : null}
        {puedePagoHistorico ? (
          <BotonPagoHistorico
            obligacionId={obligacion.id}
            codigo={obligacion.codigo}
            cuentasEmpresa={cuentasEmpresa}
            moneda={obligacion.moneda}
          />
        ) : null}
        {obligacion.estado === 'registrada' && !puedePagoHistorico ? (
          <p className="mt-3 rounded-md border border-sky-200 bg-sky-50 px-3 py-2.5 text-sm text-sky-900">
            {siguientePasoPagoDirecto(obligacion.estado)}. No está atascado.
            {puedeAnular ? ' Mientras Contabilidad no lo revise, todavía se puede anular.' : ''}
          </p>
        ) : null}
        {/*
          El motivo que escribió quien pidió el reembolso o el anticipo.
          Hasta ahora solo viajaba en el correo: en la pantalla Contabilidad
          veía el beneficiario y el monto, y para saber de qué gasto se
          trataba tenía que salir del ERP. El texto va tal cual se escribió
          —con sus saltos de línea— porque suele ser el detalle de varios
          gastos, no una frase.
        */}
        {obligacion.solicitud?.motivo ? (
          <section className="mt-3 rounded-md border border-gray-200 bg-gray-50 px-3 py-2.5">
            <h3 className="font-heading text-sm text-gray-700">
              Motivo ({obligacion.solicitud.codigo})
            </h3>
            <p className="mt-1 whitespace-pre-line text-sm text-gray-900">
              {obligacion.solicitud.motivo}
            </p>
          </section>
        ) : null}
        {obligacion.observaciones ? (
          <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            {obligacion.observaciones}
          </p>
        ) : null}
        {obligacion.anulada_en ? (
          <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
            Anulado: {obligacion.anulada_motivo}
          </p>
        ) : null}
        {obligacion.rechazada_en ? (
          <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
            Rechazado por Contabilidad: {obligacion.rechazo_motivo}
          </p>
        ) : null}
        {obligacion.origen === 'servicio' &&
        !obligacion.monto_detraccion &&
        exigeRespuestaDetraccion(obligacion.total, obligacion.moneda as Moneda) ? (
          <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            El total supera S/ {UMBRAL_DETRACCION_PEN} y no tiene detracción cargada — revisa si
            corresponde (Anexo 3 SUNAT) antes de dar conformidad. (Obligación de antes de que esta
            pregunta fuera obligatoria al registrar.)
          </p>
        ) : null}
        {obligacion.oc ? (
          <p className="mt-2 text-sm text-gray-600">
            Orden de compra: <Link href={`/ordenes-compra/${obligacion.oc.id}`} className="text-logisalud-teal underline">{obligacion.oc.codigo}</Link>
          </p>
        ) : null}
        {obligacion.recepcion ? (
          // Las guías y facturas viven en la recepción, cada una con su archivo
          // (0064, 0088) — y ahí se corrigen. Antes esta línea leía
          // `storage_path_guia_recibida`, sin uso desde 0064: decía "guía —"
          // aunque la guía estuviera.
          <p className="mt-1 text-sm text-gray-600">
            <Link href={`/almacen/recepciones/${obligacion.recepcion.id}`} className="text-logisalud-teal underline">
              Ver guías y facturas de la recepción
            </Link>
          </p>
        ) : null}
        {obligacion.cotizacion_storage_path || obligacion.factura_storage_path ? (
          <p className="mt-2 flex flex-wrap gap-3 text-sm text-gray-600">
            {obligacion.cotizacion_storage_path ? (
              <VerVoucher storagePath={obligacion.cotizacion_storage_path} etiqueta="Ver cotización" accion={verLegajoPagoDirectoAction} />
            ) : null}
            {obligacion.factura_storage_path ? (
              <VerVoucher storagePath={obligacion.factura_storage_path} etiqueta="Ver factura escaneada" accion={verLegajoPagoDirectoAction} />
            ) : null}
          </p>
        ) : null}
        {obligacion.pago ? (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            <span className="text-gray-600">
              {obligacion.pago.numero_voucher ? `Voucher N° ${obligacion.pago.numero_voucher}` : 'Pagada'}
            </span>
            {/* De dónde salió. "sin registrar" en vez de esconderlo: los
                pagos anteriores a la migración 0075 no lo tienen, y que no
                aparezca nada se confundiría con un error de pantalla. */}
            <span className="text-gray-600">
              Pagado desde{' '}
              {obligacion.pago.cuentaEmpresa ? (
                <strong className="font-medium text-gray-800">
                  {etiquetaCuentaEmpresa(obligacion.pago.cuentaEmpresa)}
                </strong>
              ) : (
                <span className="text-gray-400">sin registrar</span>
              )}
            </span>
            {obligacion.pago.storage_path_voucher ? (
              <VerVoucher storagePath={obligacion.pago.storage_path_voucher} etiqueta="Ver voucher" />
            ) : (
              <span className="text-xs text-amber-700">sin voucher adjunto</span>
            )}
            {obligacion.pago.storage_path_detraccion ? (
              <VerVoucher storagePath={obligacion.pago.storage_path_detraccion} etiqueta="Ver detracción" />
            ) : null}
          </div>
        ) : null}
        {/* El rastro va junto a los archivos, no escondido: es lo que
            distingue una corrección de una alteración. */}
        {rastroReemplazo ? (
          <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {rastroReemplazo}
          </p>
        ) : null}
        {/* El rastro de la corrección de fecha va al lado del de la
            constancia, por la misma razón: es lo que distingue una
            corrección de una alteración. */}
        {rastroCorreccion ? (
          <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {rastroCorreccion}
          </p>
        ) : null}
        {puedeReemplazar ? (
          <BotonReemplazarConstancia
            obligacionId={obligacion.id}
            codigo={obligacion.codigo}
            tieneDetraccion={!!obligacion.pago?.storage_path_detraccion}
          />
        ) : null}
        {puedeCorregirFecha && obligacion.pago ? (
          <BotonCorregirFechaPago
            obligacionId={obligacion.id}
            fechaActual={obligacion.pago.fecha_pago}
            monto={obligacion.pago.monto_aplicado}
            moneda={obligacion.pago.moneda}
          />
        ) : null}

        {pendienteDeFactura ? (
          <CompletarFactura obligacionId={obligacion.id} baseCotizada={Number(obligacion.base_imponible)} />
        ) : null}
        {puedeDarConformidad ? <BotonConformidad obligacionId={obligacion.id} /> : null}
        {puedeRechazar ? <BotonRechazarPagoDirecto obligacionId={obligacion.id} registro={nombreRegistro} /> : null}
        {puedeCanjearPorLetras ? (
          <Link href={`/financiamiento/letras/canjear/${obligacion.id}`} className="btn-secondary mt-4 inline-block">
            Pago en cuotas
          </Link>
        ) : null}
        {puedeAnular ? <BotonAnularPagoDirecto obligacionId={obligacion.id} registro={nombreRegistro} /> : null}
      </section>

      {letras.length > 0 ? (
        <section className="card mt-4">
          <h2 className="font-heading text-lg">Cuotas pactadas</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {letras.map((l) => (
              <li key={l.id} className="flex items-center justify-between border-b border-gray-100 py-1.5 last:border-0">
                <span>{l.numero_letra ?? 'sin número'} · vence {l.fecha_vencimiento} · {ETIQUETA_ESTADO_VENCIMIENTO[l.estado] ?? l.estado}</span>
                <Money valor={l.monto} moneda={l.moneda} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card mt-4">
        <h2 className="font-heading text-lg">Líneas facturadas</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-gray-500">
                <th className="pb-2 pr-3 font-medium">Producto</th>
                <th className="pb-2 pr-3 text-right font-medium">Cant. facturada</th>
                <th className="pb-2 pr-3 text-right font-medium">Precio</th>
                <th className="pb-2 text-right font-medium">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {obligacion.items.map((i) => (
                <tr key={i.id} className="border-b border-gray-100 last:border-0">
                  <td className="py-2 pr-3">
                    <span className="font-mono text-xs text-gray-500">{i.producto?.codigo ?? '—'}</span>
                    <br />
                    {i.producto?.descripcion ?? 'producto no legible'}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{i.cantidad_facturada}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{i.precio_facturado.toFixed(4)}</td>
                  <td className="py-2 text-right"><Money valor={i.cantidad_facturada * i.precio_facturado} moneda={obligacion.moneda} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
          <Total termino="Base imponible" valor={obligacion.base_imponible} moneda={obligacion.moneda} />
          {/* Sin esta fila, una obligación con productos exonerados mostraría
              base + IGV que no suman el neto, y parecería un error. */}
          {Number(obligacion.monto_exonerado) > 0 ? (
            <Total termino="Exonerado de IGV" valor={obligacion.monto_exonerado} moneda={obligacion.moneda} />
          ) : null}
          <Total termino="IGV" valor={obligacion.igv} moneda={obligacion.moneda} />
          <Total termino="Detracción" valor={-obligacion.monto_detraccion} moneda={obligacion.moneda} />
          {/* RxH (0084): el 8% no se le paga al profesional — va a SUNAT en el
              consolidado mensual de 4ta. Sin la fila, el neto no cuadraría. */}
          {obligacion.tipo_comprobante === 'rxh' ? (
            <Total termino="Retención 4ta categoría (8%)" valor={-obligacion.monto_retencion_4ta} moneda={obligacion.moneda} />
          ) : null}
          <Total termino="Neto a pagar" valor={obligacion.neto_a_pagar} moneda={obligacion.moneda} destacado />
        </dl>
        {obligacion.tipo_comprobante === 'rxh' && obligacion.motivo_retencion_4ta ? (
          <p className="mt-2 text-xs text-gray-600">
            Recibo por Honorarios.{' '}
            {explicarRetencion(
              obligacion.motivo_retencion_4ta, null,
              obligacion.moneda === 'PEN' && noSuperaUmbral(obligacion.base_imponible, 'PEN'),
            )}
          </p>
        ) : null}
        {constanciaVencidaAlPagar({
          motivo: obligacion.motivo_retencion_4ta,
          fechaRecibo: obligacion.fecha_factura,
          fechaPago: obligacion.pago?.fecha_pago ?? null,
        }) ? (
          <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            ⚠️ No se retuvo por una constancia de suspensión de {obligacion.fecha_factura?.slice(0, 4)}, pero se pagó en{' '}
            {obligacion.pago?.fecha_pago?.slice(0, 4)}, cuando esa constancia ya había vencido. Contabilidad debe revisarlo.
          </p>
        ) : null}
      </section>

      {comprobantes.length > 0 ? (
        <section className="card mt-4">
          <h2 className="font-heading text-lg">
            {comprobantes.length === 1 ? 'Comprobante que sustenta el gasto' : 'Comprobantes que sustentan el gasto'}
          </h2>
          {/* Vive en gastos.solicitud_comprobantes, no en la obligación. Sin
              esta sección los adjuntos existían pero no se veían desde acá, y
              se reportaron como perdidos (2026-09-18). */}
          <ul className="mt-2 space-y-2">
            {comprobantes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-gray-100 pb-2 text-sm last:border-0 last:pb-0">
                <span>
                  {c.tipo_comprobante ? `${c.tipo_comprobante} ` : ''}
                  <span className="font-medium">{c.numero ?? 'sin número'}</span>
                  {c.fase === 'rendicion' ? (
                    <span className="ml-2 text-xs text-gray-500">(de la rendición)</span>
                  ) : null}
                </span>
                <span className="flex items-center gap-3">
                  <Money valor={c.monto} moneda={obligacion.moneda} />
                  {c.storage_path ? (
                    <VerVoucher
                      storagePath={c.storage_path}
                      etiqueta="Ver"
                      accion={verComprobanteGastoAction}
                    />
                  ) : (
                    <span className="text-xs text-amber-700">sin archivo</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card mt-4">
        <h2 className="font-heading text-lg">Notas de crédito</h2>
        {/* Mientras la obligación espera la NC de la recepción, el alta
            genérica queda fuera: registrar una por ahí NO levanta el freno
            (solo lo hace registrarNotaCreditoDeRecepcion), y quedaría una
            obligación con su NC cargada y todavía detenida sin explicación. */}
        <NotasCredito
          obligacionId={obligacion.id}
          moneda={obligacion.moneda}
          notasCredito={obligacion.notasCredito}
          permitirRegistrar={!esperaNotaCredito}
        />
      </section>
    </main>
  )
}

function Dato({ termino, valor }: { termino: string; valor: string | null }) {
  return (
    <div className="flex gap-2">
      <dt className="text-gray-500">{termino}:</dt>
      <dd>{valor || '—'}</dd>
    </div>
  )
}

function Total({
  termino, valor, moneda, destacado,
}: { termino: string; valor: number; moneda: string; destacado?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${destacado ? 'border-t border-gray-200 pt-1 font-semibold' : ''}`}>
      <dt className={destacado ? '' : 'text-gray-500'}>{termino}</dt>
      <dd><Money valor={valor} moneda={moneda} /></dd>
    </div>
  )
}
