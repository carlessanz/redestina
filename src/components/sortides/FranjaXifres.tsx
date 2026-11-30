// La franja de cifras de «Entrades i sortides» (punto 6.7): salidas, kilos y, en el Resum, los
// indicadores de la hoja del ARA (entidades productoras, receptoras y espigoladas). Son las
// cifras de TODO lo filtrado, no de la página.
//
// `contenidor` (fase 5, 30-11-2026): las columnas las decide el ANCHO DEL CONTENEDOR (container
// queries de Tailwind v4), no el de la ventana: junto al panel lateral de filtros, a 1280 px, seis
// casillas no caben y las cifras se partían.

import { cn } from '../../lib/utils'

export interface Xifra {
  /** `data-testid` = `es-xifra-<clau>`. */
  clau: string
  etiqueta: string
  valor: string
}

export default function FranjaXifres({ xifres, carregant, contenidor }: { xifres: readonly Xifra[]; carregant?: boolean; contenidor?: boolean }) {
  const dl = (
    <dl className={cn(
      'grid grid-cols-2 gap-2',
      contenidor ? '@md:grid-cols-3' : 'sm:grid-cols-3',
      xifres.length > 3 && (contenidor ? '@4xl:grid-cols-6' : 'lg:grid-cols-6'),
      carregant && 'opacity-60',
    )}
      aria-busy={carregant || undefined}>
      {xifres.map((x) => (
        <div key={x.clau} className="min-w-0 rounded-lg bg-muted/50 p-3" data-testid={`es-xifra-${x.clau}`}>
          <dt className="text-xs text-muted-foreground">{x.etiqueta}</dt>
          <dd className="font-titulos text-xl font-semibold tabular-nums break-words">{x.valor}</dd>
        </div>
      ))}
    </dl>
  )
  return contenidor ? <div className="@container">{dl}</div> : dl
}
