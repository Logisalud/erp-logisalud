/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Las listas de precios de proveedor (.xlsx) pueden superar el
    // límite por defecto de 1mb para Server Actions.
    serverActions: {
      bodySizeLimit: "10mb",
    },
    // El PDF del stock (services/stock-pdf.tsx) se pinta con las fuentes
    // estándar de PDF. `@react-pdf/font` las carga con un
    // `import 'pdfkit/standard-fonts/Helvetica'` que el campo `exports` del
    // paquete resuelve a `js/standard-fonts/Helvetica.cjs`. El rastreo de
    // archivos de Next NO sigue ese salto, así que el archivo existe en
    // local y no en el lambda: "Cannot find module
    // /var/task/node_modules/pdfkit/js/standard-fonts/Helvetica.cjs".
    //
    // El síntoma no se queda en el PDF. El require fallido llega como
    // Unhandled Rejection y se lleva puesta la instancia entera junto con
    // la petición que estuviera en vuelo — en `apps/compras` fueron 920
    // caídas en 34 rutas que no generaban ningún PDF. Por eso esto no es
    // un detalle del correo de stock: sin el include, una ruta que nadie
    // asocia al PDF se cae de rebote.
    //
    // Se incluye el directorio completo y no sólo Helvetica*: el fallback
    // de @react-pdf importa las 14 fuentes estándar al arrancar, así que
    // con una que falte vuelve el mismo crash. Son ~200 kB.
    //
    // Los dos prefijos cubren el `node_modules` de la app y el izado a la
    // raíz del monorepo (npm workspaces), que es donde está acá.
    outputFileTracingIncludes: {
      "/**/*": [
        "./node_modules/pdfkit/package.json",
        "./node_modules/pdfkit/js/pdfkit.node.mjs",
        "./node_modules/pdfkit/js/standard-fonts/**",
        "./node_modules/pdfkit/js/data/**",
        "../../node_modules/pdfkit/package.json",
        "../../node_modules/pdfkit/js/pdfkit.node.mjs",
        "../../node_modules/pdfkit/js/standard-fonts/**",
        "../../node_modules/pdfkit/js/data/**",
      ],
    },
  },
};

export default nextConfig;
