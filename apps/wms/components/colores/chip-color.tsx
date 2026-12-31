import { CircleDashed, Tag } from 'lucide-react'
import { etiquetaColor, type ColorStock } from '@/domain/colores-stock'

const CLASE: Record<ColorStock, string> = {
  AMARILLO: 'border-yellow-500 bg-yellow-200 text-yellow-950',
  ROJO: 'border-red-400 bg-red-100 text-red-950',
  NARANJA: 'border-orange-400 bg-orange-200 text-orange-950',
  AZUL: 'border-blue-400 bg-blue-100 text-blue-950',
  VERDE: 'border-green-500 bg-green-100 text-green-950',
  MORADO: 'border-purple-400 bg-purple-100 text-purple-950',
}

/** El color va siempre con su nombre y un ícono: nunca depende solo del color. */
export function ChipColor({ color }: { color?: ColorStock }) {
  const Icono = color ? Tag : CircleDashed
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium leading-none ${color ? CLASE[color] : 'border-gray-200 bg-gray-50 text-gray-700'}`} data-testid="chip-color">
      <Icono className="h-3.5 w-3.5" aria-hidden />{color ? etiquetaColor(color) : 'Sin color'}
    </span>
  )
}
