// El alta de una oferta EN NOMBRE DE otra organización, desde el índice del ciclo guiado.
//
// POR QUÉ EXISTE. `FormulariNovaOferta` ya acepta el productor por prop —es lo que permitió
// que el equipo publicara por otro (§6quater)— pero para llegar a él había que entrar en un
// lote que ya existiera. O sea: se podía continuar un ciclo, no empezarlo. Esto es la puerta
// que faltaba, y va en el índice porque es donde alguien va a buscar «un lote nuevo».
//
// ⚠️ **NO hay un segundo formulario de alta.** Es el mismo componente que usa el productor en
//    su panel, con el mismo descriptor servido por `crear-oferta/campos` y la misma llamada.
//    Lo único que cambia es de dónde sale `productorId`: aquí lo elige el equipo.
//
// ⚠️ **El bloqueo por convenio entra por PROP y no se lee aquí dentro**, igual que en el
//    panel: `useConveni` mira las organizaciones de la CUENTA, y la del equipo no tiene
//    ninguna. Leído dentro daría siempre «sin convenio» y dejaría al dinamizador delante de
//    un botón apagado que no le corresponde. Quien conoce el convenio del productor elegido
//    es la escalera del lote, que aún no existe: por eso aquí se publica y el bloqueo, si lo
//    hay, lo dice la base con su `42501` y lo explica la fase 1 del ciclo.
//
// 17-11-2026 (fase A del punto 3): la entidad se elige con UN buscador (`CercadorOpcions`), en
// vez de un campo de búsqueda y un desplegable aparte que había que usar uno detrás del otro.
//
// 30-11-2026 (reunión con la Fundació): tras la productora, «Un producte» / «Diversos productes».
// El multiproducto ya existía, pero su botón salía al final del bloque de la cantidad y nadie lo
// encontraba. Con «Diversos productes» el formulario arranca con las filas de los otros productos
// a la vista (`multiproducte`); el contrato con `crear-oferta` no cambia.

import { useEffect, useMemo, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { useProductorsActius } from '../../hooks/useProductorsActius'
import FormulariNovaOferta from '../FormulariNovaOferta'
import CercadorOpcions from '../CercadorOpcions'
import type { ResultatNovaOferta } from '../FormulariNovaOferta'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'

interface Props {
  obert: boolean
  onTancar: () => void
  /** La oferta recién creada: quien monta el diálogo decide a dónde lleva. */
  onCreada: (r: ResultatNovaOferta) => void
  /**
   * Tras «Desa com a esborrany» (fase C del punto 3): quien monta el diálogo decide a dónde
   * lleva. Sin él, el diálogo se cierra.
   */
  onEsborranyDesat?: (id: string) => void
}

export default function DialegNovaOfertaAssistida({ obert, onTancar, onCreada, onEsborranyDesat }: Props) {
  const { t } = useT()
  // La lista de productoras activas, compartida con «Registrar operació realitzada».
  const { productors, carregant } = useProductorsActius(obert)
  const [triat, setTriat] = useState('')
  // Uno o varios productos: por defecto, uno (el alta de siempre).
  const [diversos, setDiversos] = useState(false)

  useEffect(() => {
    if (!obert) { setTriat(''); setDiversos(false) }
  }, [obert])

  const tipus = [
    { diversos: false, id: 'un', titol: t('canalz.nova_un'), desc: t('canalz.nova_un_d') },
    { diversos: true, id: 'diversos', titol: t('canalz.nova_diversos'), desc: t('canalz.nova_diversos_d') },
  ]

  // Por nombre (y la población de detalle, en la que también se busca), sin acentos.
  const opcions = useMemo(
    () => productors.map((p) => ({ valor: p.id, text: p.nom, detall: p.poblacio ?? undefined })),
    [productors],
  )

  return (
    <Dialog open={obert} onOpenChange={(v) => { if (!v) onTancar() }}>
      {/* 80 × 88, y sin cerrar al pinchar fuera: el cuestionario tiene catorce campos y un
          clic despistado a media alta sería caro. Mismo criterio que los otros asistidos. */}
      <DialogContent
        className="flex h-[88dvh] w-[80vw] max-w-none flex-col gap-4 p-6 sm:max-w-none"
        showCloseButton
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        {/* En el móvil la cabecera se comía media pantalla (título centrado en tres líneas y la
            explicación en cinco) y al formulario le quedaba una tira: a la izquierda y la
            explicación solo para el lector de pantalla (18-11-2026). */}
        <DialogHeader className="shrink-0 pr-8 text-left">
          <DialogTitle className="text-left">{t('canalz.nova_title')}</DialogTitle>
          <DialogDescription className="max-sm:sr-only">{t('canalz.nova_hint')}</DialogDescription>
        </DialogHeader>

        {/* `overflow-x-hidden`: el pie fijo del formulario lleva `-mx-4` para ocupar el ancho
            de la página, y aquí no hay ese margen, así que sobresalía 16 px (medido a 375). */}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          {/* Primero de quién es. Sin productor no hay descriptor que pedir: los catálogos
              de `crear-oferta/campos` dependen de sus ubicaciones. */}
          <div className="max-w-xl">
            <Label htmlFor="dnoa-productor" className="mb-1.5 block leading-snug">
              {t('canalz.c_productor')}
            </Label>
            <CercadorOpcions
              id="dnoa-productor"
              name="productor"
              opcions={opcions}
              valor={triat || null}
              onChange={setTriat}
              placeholder={t('canalz.nova_cerca')}
              disabled={carregant}
            />
          </div>

          {carregant && (
            <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />{t('c.loading')}
            </p>
          )}

          {!carregant && !triat && (
            <p className="mt-4 text-sm text-muted-foreground">{t('canalz.nova_tria')}</p>
          )}

          {/* Uno o varios productos, a la vista antes de empezar (30-11-2026). */}
          {triat && (
            <div className="mt-4 max-w-xl">
              <p id="dnoa-tipus-l" className="mb-1.5 text-sm font-medium leading-snug">{t('canalz.nova_tipus')}</p>
              <div role="radiogroup" aria-labelledby="dnoa-tipus-l" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {tipus.map((o) => {
                  const on = diversos === o.diversos
                  return (
                    <Button key={o.id} type="button" role="radio" aria-checked={on}
                      variant={on ? 'default' : 'outline'} data-testid={`dnoa-tipus-${o.id}`}
                      className="h-auto min-h-11 flex-col items-start gap-0.5 whitespace-normal py-2 text-left"
                      onClick={() => setDiversos(o.diversos)}>
                      <span className="flex items-center gap-1.5 font-semibold">
                        {on && <Check className="size-4" aria-hidden />}{o.titol}
                      </span>
                      <span className={on ? 'text-xs font-normal text-primary-foreground/80' : 'text-xs font-normal text-muted-foreground'}>
                        {o.desc}
                      </span>
                    </Button>
                  )
                })}
              </div>
            </div>
          )}

          {triat && (
            <div className="mt-4">
              {/* `key` por productor: al cambiar de organización hay que volver a pedir el
                  descriptor y empezar de cero. Sin ella, React reutilizaría el formulario
                  con las respuestas de la anterior dentro. */}
              <FormulariNovaOferta
                key={triat}
                productorId={triat}
                esEquip
                multiproducte={diversos}
                onCreada={onCreada}
                onEsborranyDesat={(id) => (onEsborranyDesat ? onEsborranyDesat(id) : onTancar())}
                onCancel={onTancar}
              />
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
