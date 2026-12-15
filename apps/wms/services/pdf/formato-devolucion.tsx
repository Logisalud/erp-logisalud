import 'server-only'
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer'
import { ELABORA_FORMATO, FIRMA_FORMATO, LEYENDA_FORMATO, NOTA_CODIGO_FORMATO, paginarFormato, type LineaCaso } from '@/domain/devoluciones'
import { LOGO_LOGISALUD } from '../pdf-logo'

// LS-POE.57.01 «Formato de devoluciones» (A4 vertical). Respeta el formato real: encabezado (logo, título, Cód. POE, Cód. Formato, vigencia), Día/Mes/Año,
// CLIENTE, DIRECCIÓN, GUÍA, FACTURA, tabla de 12 filas por hoja (N.º, descripción, lote, F.V., cantidad, motivo), leyenda de motivos, firmas de transporte y
// del cliente, y el pie de LOGISSA. Con más de 12 productos continúa en otra hoja. «Vencido» se imprime «6 Otros (vencido)». Los códigos salen de wms.parametros
// (por confirmar con Katia). Elabora Sandra; firma Katia.

const VERDE = '#4BB168'
const s = StyleSheet.create({
  pagina: { padding: 26, paddingBottom: 40, fontSize: 9, color: '#111827', fontFamily: 'Helvetica' },
  cab: { flexDirection: 'row', border: '1pt solid #000', height: 62 },
  celda: { padding: 3, borderRight: '0.75pt solid #000', justifyContent: 'center' },
  verde: { backgroundColor: VERDE, fontFamily: 'Helvetica-Bold', fontSize: 8.5, padding: 2, paddingLeft: 4, justifyContent: 'center' },
  th: { fontFamily: 'Helvetica-Bold', fontSize: 8.5, textAlign: 'center', padding: 3, borderRight: '0.75pt solid #000' },
  td: { padding: 3, fontSize: 8.5, borderRight: '0.75pt solid #000', minHeight: 20 },
  pie: { position: 'absolute', bottom: 18, left: 26, right: 26, textAlign: 'center', fontSize: 8, fontFamily: 'Helvetica-BoldOblique' },
})
const W = { n: '6%', desc: '40%', lote: '14%', fv: '12%', cant: '10%', motivo: '18%' }

export interface DatosFormatoDevolucion {
  fecha: string
  cliente: string
  ruc?: string
  direccion?: string
  guia?: string
  factura?: string
  numeroCaso?: string
  lineas: Pick<LineaCaso, 'producto' | 'productoCodigo' | 'lote' | 'vence' | 'aDevolver' | 'motivo' | 'motivoTexto'>[]
  /** Con cantidades y motivos (caso registrado) o en blanco para que el chofer lo llene (rechazo en la entrega). */
  conCantidades: boolean
  codigoPoe: string
  codigoFormato: string
  vigencia: string
}

const Dato = ({ k, v, w }: { k: string; v?: string; w: string }) => (
  <View style={{ flexDirection: 'row', width: w, borderRight: '0.75pt solid #000', borderBottom: '0.75pt solid #000', minHeight: 18 }}>
    <Text style={{ fontFamily: 'Helvetica-Bold', padding: 3, width: 70 }}>{k}</Text><Text style={{ padding: 3, flex: 1 }}>{v ?? ''}</Text>
  </View>
)

function FormatoPdf({ d }: { d: DatosFormatoDevolucion }) {
  const hojas = paginarFormato(d.lineas, d.conCantidades)
  const [anio, mes, dia] = d.fecha.slice(0, 10).split('-')
  return (
    <Document title={`${d.codigoFormato} ${d.numeroCaso ?? d.guia ?? ''}`.trim()} author="WMS LOGISALUD" subject="Formato de devoluciones">
      {hojas.map((h) => (
        <Page key={h.hoja} size="A4" style={s.pagina}>
          <View style={s.cab}>
            <View style={[s.celda, { width: 130, alignItems: 'center' }]}><Image src={LOGO_LOGISALUD} style={{ height: 28, objectFit: 'contain' }} /></View>
            <View style={[s.celda, { flex: 1, alignItems: 'center' }]}><Text style={{ fontSize: 14, fontFamily: 'Helvetica-Bold' }}>FORMATO DE DEVOLUCIONES</Text></View>
            <View style={{ width: 210 }}>
              <View style={{ flexDirection: 'row', flex: 1, borderBottom: '0.75pt solid #000' }}><Text style={[s.verde, { width: 76, height: '100%' }]}>Cód. POE</Text><Text style={{ padding: 2, paddingLeft: 6, fontFamily: 'Helvetica-Bold', alignSelf: 'center' }}>{d.codigoPoe}</Text></View>
              <View style={{ flexDirection: 'row', flex: 1, borderBottom: '0.75pt solid #000' }}><Text style={[s.verde, { width: 76, height: '100%' }]}>Cód. Formato</Text><Text style={{ padding: 2, paddingLeft: 6, fontFamily: 'Helvetica-Bold', alignSelf: 'center' }}>{d.codigoFormato}</Text></View>
              <View style={{ flex: 1 }}><Text style={[s.verde, { flex: 1, textAlign: 'center', fontSize: 7.5 }]}>Fecha de vigencia: {d.vigencia}</Text></View>
            </View>
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
            <Text>Día: {dia}   Mes: {mes}   Año: {anio}</Text>
            <Text>{d.numeroCaso ? `Caso ${d.numeroCaso} · ` : ''}Hoja {h.hoja} de {h.de}</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4, borderLeft: '0.75pt solid #000', borderTop: '0.75pt solid #000' }}>
            <Dato k="CLIENTE:" v={d.ruc ? `${d.cliente} · RUC ${d.ruc}` : d.cliente} w="100%" />
            <Dato k="DIRECCIÓN:" v={d.direccion} w="100%" />
            <Dato k="GUÍA:" v={d.guia} w="50%" /><Dato k="FACTURA:" v={d.factura} w="50%" />
          </View>

          <View style={{ border: '1pt solid #000', marginTop: 8 }}>
            <View style={{ flexDirection: 'row', backgroundColor: '#E5E7EB', borderBottom: '0.75pt solid #000' }}>
              <Text style={[s.th, { width: W.n }]}>Nº</Text><Text style={[s.th, { width: W.desc }]}>Descripción del producto</Text><Text style={[s.th, { width: W.lote }]}>N.º Lote</Text>
              <Text style={[s.th, { width: W.fv }]}>F.V.</Text><Text style={[s.th, { width: W.cant }]}>Cantidad</Text><Text style={[s.th, { width: W.motivo, borderRight: 0 }]}>Motivo (*)</Text>
            </View>
            {h.filas.map((f) => (
              <View key={f.n} style={{ flexDirection: 'row', borderBottom: '0.5pt solid #000' }} wrap={false}>
                <Text style={[s.td, { width: W.n, textAlign: 'center' }]}>{f.n}</Text><Text style={[s.td, { width: W.desc }]}>{f.descripcion}</Text><Text style={[s.td, { width: W.lote }]}>{f.lote}</Text>
                <Text style={[s.td, { width: W.fv }]}>{f.vence}</Text><Text style={[s.td, { width: W.cant, textAlign: 'right' }]}>{f.cantidad}</Text><Text style={[s.td, { width: W.motivo, borderRight: 0 }]}>{f.motivo}</Text>
              </View>
            ))}
          </View>

          <View style={{ marginTop: 6 }}>
            <Text style={{ fontFamily: 'Helvetica-Bold' }}>Motivo (*)</Text>
            <Text style={{ fontSize: 8 }}>{LEYENDA_FORMATO.join('   ')}</Text>
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-around', marginTop: 46 }}>
            <View style={{ width: '38%', borderTop: '0.75pt solid #000', paddingTop: 3, alignItems: 'center' }}><Text style={{ fontFamily: 'Helvetica-Bold' }}>FIRMA TRANSPORTE</Text></View>
            <View style={{ width: '38%', borderTop: '0.75pt solid #000', paddingTop: 3, alignItems: 'center' }}><Text style={{ fontFamily: 'Helvetica-Bold' }}>FIRMA Y SELLO DE CLIENTE</Text></View>
          </View>
          <Text style={{ marginTop: 14, fontSize: 7, color: '#4B5563' }}>Elaborado por: {ELABORA_FORMATO} · Aprobado por: {FIRMA_FORMATO} · Código del documento {NOTA_CODIGO_FORMATO}.</Text>
          <Text style={s.pie} fixed>Este documento no puede ser reproducido ni fotocopiado sin autorización de LOGISSA S.A.C.</Text>
        </Page>
      ))}
    </Document>
  )
}

export const renderFormatoDevolucion = (d: DatosFormatoDevolucion) => renderToBuffer(<FormatoPdf d={d} />)
