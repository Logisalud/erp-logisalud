import "server-only";
import {
  Document,
  Page,
  View,
  Text,
  StyleSheet,
  renderToBuffer,
} from "@react-pdf/renderer";
import { COLOR_VERDE, COLOR_TEAL } from "@/domain/order-email";
import { displayNombreProducto } from "@/domain/products";
import type { StockLoteRow } from "./stock";

/**
 * El stock del almacén, en PDF.
 *
 * Va junto al Excel en el correo de la mañana y no en su lugar: son dos
 * cosas distintas. El Excel es para trabajar —filtrar, ordenar, pegar en
 * un pedido—; el PDF es para MIRAR, y sobre todo para mirarlo en el
 * celular, que es donde el vendedor abre el correo mientras va a visitar.
 * Un .xlsx en un teléfono abre mal o no abre; un PDF abre siempre.
 *
 * `@react-pdf/renderer` y no Puppeteer, igual criterio que
 * `apps/compras/services/pdf-documentos.tsx`: no hay navegador que
 * levantar en una función serverless.
 *
 * Apaisado a propósito. Son siete columnas y el principio activo es largo;
 * en vertical o se parte en tres líneas o hay que achicar la letra hasta
 * que no se lea en un teléfono.
 *
 * Sin tipografías propias y sin logo en imagen: Helvetica viene incluida en
 * el PDF y la marca se resuelve con la palabra LOGISALUD en el verde. Una
 * fuente registrada son cientos de KB que viajan en cada correo y un
 * archivo más que puede faltar en el bundle de producción.
 */

const GRIS = "#6B7280";
const GRIS_TEXTO = "#374151";
const BORDE = "#E5E7EB";

/** Columnas, en porcentaje. Suman 100. */
const ANCHOS = {
  producto: "27%",
  principio: "23%",
  codigo: "10%",
  lote: "12%",
  vence: "9%",
  cantidad: "8%",
  proveedor: "11%",
} as const;

const s = StyleSheet.create({
  page: { paddingTop: 28, paddingBottom: 34, paddingHorizontal: 24, fontSize: 8, fontFamily: "Helvetica" },
  marca: { fontFamily: "Helvetica-Bold", fontSize: 16, color: COLOR_VERDE, letterSpacing: 1 },
  titulo: { fontFamily: "Helvetica-Bold", fontSize: 12, color: "#111827", marginTop: 2 },
  bajada: { fontSize: 8, color: GRIS, marginTop: 2 },
  encabezadoHoja: { borderBottomWidth: 2, borderBottomColor: COLOR_TEAL, paddingBottom: 8, marginBottom: 10 },
  aviso: {
    marginBottom: 10,
    padding: 6,
    backgroundColor: "#FEF3C7",
    borderLeftWidth: 3,
    borderLeftColor: "#D97706",
    fontSize: 8,
    color: "#92400E",
  },
  filaEncabezado: {
    flexDirection: "row",
    backgroundColor: COLOR_VERDE,
    color: "#FFFFFF",
    fontFamily: "Helvetica-Bold",
    fontSize: 7.5,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  fila: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: BORDE,
    paddingVertical: 3,
    paddingHorizontal: 2,
    color: GRIS_TEXTO,
  },
  // Banda alterna por PRODUCTO, no por fila: así los tres lotes de un
  // mismo producto se leen como un bloque. Alternar fila por fila haría
  // lo contrario —partiría el producto por la mitad— en las doce páginas
  // que ocupa el stock entero.
  bandaProducto: { backgroundColor: "#F9FAFB" },
  celda: { paddingRight: 4 },
  // La cantidad va pegada al borde derecho de su columna y el proveedor
  // arranca en el izquierdo del suyo: sin este aire quedan como una sola
  // palabra, que es justo lo que pasaba con "Cantidad Proveedor".
  derecha: { textAlign: "right", paddingRight: 10 },
  producto: { fontFamily: "Helvetica-Bold", color: "#111827" },
  tenue: { color: GRIS },
  pie: {
    position: "absolute",
    bottom: 16,
    left: 24,
    right: 24,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: GRIS,
  },
});

export type StockPdfContexto = {
  /** Cuándo se cargó el stock que se está mostrando. */
  ultimaCarga?: string | null;
  /** Texto del aviso cuando el stock no es de hoy. Sin esto, no hay aviso. */
  aviso?: string | null;
};

const FECHA_LIMA = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima",
  dateStyle: "long",
  timeStyle: "short",
});

function Encabezado({ ultimaCarga }: { ultimaCarga?: string | null }) {
  const cargado = ultimaCarga ? FECHA_LIMA.format(new Date(ultimaCarga)) : "sin registro";
  return (
    <View style={s.encabezadoHoja} fixed>
      <Text style={s.marca}>LOGISALUD</Text>
      <Text style={s.titulo}>Stock disponible</Text>
      <Text style={s.bajada}>Última carga del almacén: {cargado}</Text>
    </View>
  );
}

function FilaEncabezado() {
  return (
    <View style={s.filaEncabezado} fixed>
      <Text style={[s.celda, { width: ANCHOS.producto }]}>Producto</Text>
      <Text style={[s.celda, { width: ANCHOS.principio }]}>Principio activo</Text>
      <Text style={[s.celda, { width: ANCHOS.codigo }]}>Código</Text>
      <Text style={[s.celda, { width: ANCHOS.lote }]}>Lote</Text>
      <Text style={[s.celda, { width: ANCHOS.vence }]}>Vence</Text>
      <Text style={[s.celda, s.derecha, { width: ANCHOS.cantidad }]}>Cantidad</Text>
      <Text style={[s.celda, { width: ANCHOS.proveedor }]}>Proveedor</Text>
    </View>
  );
}

const MILES = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 0 });

/**
 * Una fila por lote, igual que la pantalla y que el Excel.
 *
 * Lo único que cambia es que en el segundo lote de un mismo producto el
 * nombre, el principio activo y el código van en blanco: el ojo ve los
 * lotes de un producto como un bloque en vez de leer tres veces el mismo
 * nombre. Es un recurso visual, no un dato que falte — el Excel sí repite
 * todo en cada fila, porque ahí las filas se filtran y se ordenan sueltas
 * y una celda vacía se volvería un agujero.
 */
function FilaLote({
  fila,
  repite,
  banda,
}: {
  fila: StockLoteRow;
  repite: boolean;
  banda: boolean;
}) {
  return (
    <View style={banda ? [s.fila, s.bandaProducto] : s.fila} wrap={false}>
      <Text style={[s.celda, s.producto, { width: ANCHOS.producto }]}>
        {repite ? "" : displayNombreProducto(fila.descripcion, fila.codigo)}
      </Text>
      <Text style={[s.celda, s.tenue, { width: ANCHOS.principio }]}>
        {repite ? "" : (fila.principioActivo ?? "")}
      </Text>
      <Text style={[s.celda, s.tenue, { width: ANCHOS.codigo }]}>{repite ? "" : fila.codigo}</Text>
      <Text style={[s.celda, { width: ANCHOS.lote }]}>{fila.lote}</Text>
      <Text style={[s.celda, { width: ANCHOS.vence }]}>{fila.fechaVencimiento ?? "—"}</Text>
      <Text style={[s.celda, s.derecha, { width: ANCHOS.cantidad }]}>{MILES.format(fila.cantidad)}</Text>
      <Text style={[s.celda, s.tenue, { width: ANCHOS.proveedor }]}>{repite ? "" : (fila.proveedor ?? "")}</Text>
    </View>
  );
}

export function StockPdf({
  filas,
  contexto,
}: {
  filas: StockLoteRow[];
  contexto: StockPdfContexto;
}) {
  const productos = new Set(filas.map((f) => f.codigo)).size;
  const unidades = filas.reduce((acc, f) => acc + f.cantidad, 0);

  return (
    <Document title="Stock disponible — LOGISALUD" author="LOGISALUD Pedidos">
      <Page size="A4" orientation="landscape" style={s.page}>
        <Encabezado ultimaCarga={contexto.ultimaCarga} />
        {contexto.aviso ? <Text style={s.aviso}>{contexto.aviso}</Text> : null}
        <Text style={[s.bajada, { marginBottom: 6 }]}>
          {productos} producto{productos === 1 ? "" : "s"} · {filas.length} lote
          {filas.length === 1 ? "" : "s"} · {MILES.format(unidades)} unidades
        </Text>
        <FilaEncabezado />
        {(() => {
          let grupo = 0;
          return filas.map((fila, i) => {
            const repite = i > 0 && filas[i - 1].codigo === fila.codigo;
            if (!repite && i > 0) grupo += 1;
            return (
              <FilaLote key={fila.id} fila={fila} repite={repite} banda={grupo % 2 === 1} />
            );
          });
        })()}
        <View style={s.pie} fixed>
          <Text>LOGISALUD · Stock disponible</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} de ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

/** stock-2026-11-30.pdf */
export function buildStockPdfFilename(ahora: Date = new Date()): string {
  const fecha = Number.isNaN(ahora.getTime())
    ? "sin-fecha"
    : new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Lima",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(ahora);
  return `stock-${fecha}.pdf`;
}

export async function buildStockPdf(
  filas: StockLoteRow[],
  contexto: StockPdfContexto = {},
): Promise<Buffer> {
  return renderToBuffer(<StockPdf filas={filas} contexto={contexto} />);
}
