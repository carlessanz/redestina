// Paridad de los dos diccionarios de la interfaz.
//
// POR QUÉ ESTA ES LA SUITE MÁS IMPORTANTE DEL LOTE: `t()` resuelve
// `DICTS[lang][key] ?? DICTS.ca[key] ?? key`, o sea que una clave que falte en castellano
// **no rompe nada**: se sirve el catalán y la pantalla sigue funcionando. Nadie se entera
// hasta que alguien que trabaja en castellano mira esa pantalla concreta. Y cuando falta en
// los dos, lo que se pinta es el identificador crudo — eso fue lo que en la fase 4 dejó
// cuatro entradas de menú enseñando `nav.algo` en producción, con el build en verde.
//
// `tsc` no puede cazarlo (los diccionarios son `Record<string, string>`, no una unión de
// claves) y ningún test de comportamiento pasa por las 850 claves. Así que la única red
// posible es esta comparación, y por eso `i18n.tsx` exporta `DICTS`.
//
// Las tres cosas que se comprueban son las tres formas distintas en que esto se rompe:
//   1. una clave existe en un idioma y no en el otro  → texto en el idioma equivocado
//   2. un valor está vacío                            → hueco en blanco en la pantalla
//   3. los marcadores {x} no coinciden                → la interpolación se pierde EN SILENCIO
//      (`t('x', {n: 3})` sobre un texto sin `{n}` no avisa: devuelve el texto tal cual)

import { describe, it, expect } from 'vitest'
import { DICTS } from '../src/lib/i18n'

const ca = DICTS.ca
const es = DICTS.es

/** Marcadores `{algo}` de un texto, ordenados y sin repetidos. */
function marcadores(texto: string): string[] {
  const encontrados = texto.match(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g) ?? []
  return [...new Set(encontrados)].sort()
}

describe('los dos diccionarios existen y no están vacíos', () => {
  it('ca y es tienen claves', () => {
    expect(Object.keys(ca).length).toBeGreaterThan(100)
    expect(Object.keys(es).length).toBeGreaterThan(100)
  })
})

describe('paridad de claves entre català i castellà', () => {
  // Las dos direcciones por separado: el informe tiene que decir QUÉ falta y DÓNDE, no
  // solo que los dos juegos difieren.
  it('ninguna clave del català falta en castellà', () => {
    const faltan = Object.keys(ca).filter((k) => !(k in es)).sort()
    expect(faltan, `claves sin traducir al castellano: ${faltan.join(', ')}`).toEqual([])
  })

  it('ninguna clave del castellà sobra (falta en català)', () => {
    // Esta dirección importa igual aunque `t()` no la note: el catalán es el idioma por
    // defecto, así que una clave que solo exista en castellano es texto muerto — o peor,
    // una pantalla que en catalán enseña su identificador.
    const faltan = Object.keys(es).filter((k) => !(k in ca)).sort()
    expect(faltan, `claves que solo existen en castellano: ${faltan.join(', ')}`).toEqual([])
  })

  it('los dos diccionarios tienen exactamente el mismo número de claves', () => {
    expect(Object.keys(es).length).toBe(Object.keys(ca).length)
  })
})

describe('ningún valor vacío', () => {
  it.each(['ca', 'es'] as const)('%s no tiene textos en blanco', (lang) => {
    const vacias = Object.entries(DICTS[lang])
      .filter(([, v]) => v.trim() === '')
      .map(([k]) => k)
      .sort()
    expect(vacias, `claves con texto vacío en ${lang}: ${vacias.join(', ')}`).toEqual([])
  })

  it.each(['ca', 'es'] as const)('%s no tiene valores que no sean texto', (lang) => {
    const raras = Object.entries(DICTS[lang])
      .filter(([, v]) => typeof v !== 'string')
      .map(([k]) => k)
    expect(raras).toEqual([])
  })
})

describe('los marcadores {x} coinciden en los dos idiomas', () => {
  // El caso que justifica esto: si `ca` dice «{n} files exportades» y la traducción
  // castellana se escribe «filas exportadas» sin el `{n}`, `t('tan.exported_182', {n: 12})`
  // devuelve la frase sin el número y **no da ningún error**. El dato desaparece.
  it('cada clave común usa los mismos marcadores en ca y en es', () => {
    const comunes = Object.keys(ca).filter((k) => k in es)
    const divergentes = comunes
      .map((k) => ({ k, ca: marcadores(ca[k]), es: marcadores(es[k]) }))
      .filter(({ ca: a, es: b }) => a.join(',') !== b.join(','))
      .map(({ k, ca: a, es: b }) => `${k} (ca: ${a.join(' ') || '—'} / es: ${b.join(' ') || '—'})`)
    expect(divergentes, `marcadores descompensados:\n  ${divergentes.join('\n  ')}`).toEqual([])
  })
})

describe('higiene de las claves', () => {
  // Las claves llevan prefijo de pantalla (`nav.`, `set.`, `tan.`…). Una clave sin punto
  // suele ser un literal colado por error en el sitio de la clave.
  it('todas las claves llevan prefijo de sección', () => {
    const sinPrefijo = Object.keys(ca).filter((k) => !k.includes('.'))
    expect(sinPrefijo).toEqual([])
  })

  it('ninguna clave tiene espacios en blanco alrededor', () => {
    const sucias = [...Object.keys(ca), ...Object.keys(es)].filter((k) => k !== k.trim())
    expect(sucias).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// La convención de singular (`<clau>_1`)
// ---------------------------------------------------------------------------
// `t()` sirve `<clau>_1` cuando el parámetro `n` vale 1, y si no existe usa el plural de
// siempre. Es opt-in, así que lo que puede romperse no es que falte una variante —eso solo
// devuelve el comportamiento anterior— sino que la variante MIENTA: que exista en un idioma
// y no en el otro (se leería en catalán una frase castellana), que su clave base no exista
// (texto muerto que nadie verá nunca), o que introduzca un marcador que quien llama no pasa,
// porque un `{x}` sin valor se imprime crudo en la pantalla.
describe('la convención de singular', () => {
  const variantes = Object.keys(ca).filter((k) => k.endsWith('_1') && ca[`${k.slice(0, -2)}`] !== undefined)

  it('hay variantes que comprobar', () => {
    expect(variantes.length).toBeGreaterThan(0)
  })

  it('cada variante existe en los dos idiomas', () => {
    for (const k of variantes) expect(es[k], `falta ${k} en castellà`).toBeDefined()
  })

  it('ninguna variante introduce un marcador que su plural no tenga', () => {
    for (const k of variantes) {
      const base = k.slice(0, -2)
      for (const idioma of [ca, es]) {
        const sobran = marcadores(idioma[k]).filter((m) => !marcadores(idioma[base]).includes(m))
        expect(sobran, `${k} usa ${sobran.join(', ')}, que ${base} no pasa`).toEqual([])
      }
    }
  })
})

// ---------------------------------------------------------------------------
// Las claves que se COMPONEN a partir de un valor de la base
// ---------------------------------------------------------------------------
// `cobertura.test.ts` recorre los literales `t('…')` del código, así que no ve una clave
// montada con una plantilla: `t(`od.ch_${fila.canal}`)`. Y ahí es justo donde el
// diccionario se queda corto en silencio, porque la lista de valores no vive en el código
// sino en un CHECK de Postgres: el día que una migración añade un valor, la pantalla
// empieza a pintar el identificador crudo y el build sigue en verde.
//
// Pasó de verdad: `oferta_respuestas.canal` ganó `asistido` en `20270328100300` y durante
// meses la cola de aprobaciones enseñó `od.ch_asistido` en las dos lenguas, que además es
// el canal MÁS frecuente porque el modelo de la fase inicial es asistido (§1bis).
//
// Cada entrada de aquí es un vocabulario cerrado de la base. Al ampliar uno de esos CHECK
// hay que ampliar también esta lista: es el único sitio donde el diccionario y el dominio
// se comparan.
describe('las claves compuestas cubren todo el vocabulario de la base', () => {
  const COMPUESTAS: { que: string; prefijo: string; valores: string[] }[] = [
    // El reparto por modalidad de «El meu impacte» (fase 10, `ImpacteBloc`).
    { que: 'modalidades del impacto', prefijo: 'imp.mod_', valores: ['donacio', 'venda', 'maquila'] },
    // La recogida conjunta de una solicitud multiproducto (fase 6c): el `resultat` de cada línea de
    // `registrar_recollida_multiple` (`DialegRecollidaMultiproducte`).
    { que: 'registrar_recollida_multiple resultat', prefijo: 'smp.r_', valores: ['coincideix', 'inferior', 'superior', 'no_recollit'] },
    // Envases con retorno (fase 3 de diciembre, 20270623100000): el `estat` de `envasos_seguiment()`
    // y el CHECK de `excedentes.envasos_propietari` (`lib/envasos.ts`).
    { que: 'envasos_seguiment().estat', prefijo: 'env.estat_', valores: ['pendent', 'parcial', 'retornat', 'sense_recompte'] },
    { que: 'excedentes.envasos_propietari', prefijo: 'env.prop_', valores: ['ofertant', 'fundacio'] },
    // El estado de la cuenta de una entitat (plan 1, 1D): `estat_acces_org()`.
    { que: 'estat_acces_org().estat', prefijo: 'acc.estat_', valores: ['sense', 'pendent', 'enviat', 'actiu', 'desactivat'] },
    // Las notas internas (plan 1, 1F): el CHECK de `notes_internes.canal`, en la ficha y en el listado.
    // «Envia per correu» del albarán (04-11-2026): lo que responde `enviar-albara`.
    { que: 'enviar-albara resultat', prefijo: 'alb.env_r_', valores: ['enviat', 'enviat_sense_adjunt', 'simulat', 'desactivat', 'no_test_user', 'fora_llista_test', 'error'] },
    { que: 'enviar-albara code', prefijo: 'alb.env_e_', valores: ['albara_no_emes', 'sense_fitxer', 'sense_destinatari', 'enviat_fa_poc', 'error'] },
    // El equipo (09-11-2026): el rol de `usuario_roles` y los códigos de `canviar_rol_equip()`.
    // Desde el 25-11-2026 (proceso 0.1) solo dos; el `tecnic` de la historia va por `eq.rol_retirat_`.
    { que: 'usuario_roles.rol', prefijo: 'eq.rol_', valores: ['super_admin', 'admin'] },
    { que: 'equip_rols_hist (roles retirados, clauRol)', prefijo: 'eq.rol_retirat_', valores: ['tecnic'] },
    { que: 'RPC del equip codi', prefijo: 'eq.e_', valores: ['rol_invalid', 'no_et_pots_canviar', 'usuari_inexistent', 'no_es_de_lequip', 'ultim_super_admin', 'no_et_pots_tocar', 'cal_desti', 'desti_igual', 'desti_no_equip', 'telefon_invalid', 'nom_massa_llarg', 'compte_equip', 'te_membresies', 'error', 'compte_existent', 'compte_inexistent', 'correu_invalid', 'nom_buit', 'correu_fallit'] },
    { que: 'equip_rols_hist.accio', prefijo: 'eq.h_', valores: ['alta', 'rol','activa', 'desactiva', 'edita', 'esborra', 'traspas'] },
    { que: 'equip_auditoria().accio (mou_accions)', prefijo: 'eq.h_', valores: ['mou_accions'] },
    { que: 'equip_traspassos.motiu', prefijo: 'eq.motiu_', valores: ['traspas', 'desactiva', 'esborra'] },
    { que: 'GRUPS_ACCIO (lib/equip)', prefijo: 'eq.g_', valores: ['albarans', 'canalitzacions', 'certificats', 'consentiments', 'convenis', 'costos', 'diagnostic', 'documents', 'enllacos', 'espigolades', 'ofertes', 'signatures', 'prevencio', 'configuracio', 'fitxes', 'accessos', 'notes', 'altres'] },
    // El certificado de donación (05-11-2026): el ámbito (`clauAbast`) y el tipo de la
    // entidad no social de una exclusión (`clauTipus`). Los motivos los vigila su propio test.
    { que: 'certificat de donació · abast', prefijo: 'cdon.abast_', valores: ['oferta', 'periode', 'exercici'] },
    // Precios de referencia por mes (punto 3, D1, 20270531100000; `lib/preus.ts` y `components/preus/`).
    { que: 'preus_referencia.font', prefijo: 'preu.font_', valores: ['gencat', 'mercabarna', 'manual'] },
    { que: 'preus_referencia.font (corta)', prefijo: 'preu.font_', valores: ['gencat_curt', 'mercabarna_curt', 'manual_curt', 'gencat_long', 'mercabarna_long', 'gencat_desc', 'mercabarna_desc'] },
    // Los albaranes de una recogida (fase 3 de los puntos 4-6): `AlbaransRecollida` y `OfferDetail`.
    { que: 'albaranes.tipo de una recogida', prefijo: 'arec.tipus_', valores: ['ENT', 'REC', 'OPE'] },
    { que: 'mes (1-12)', prefijo: 'preu.mes_', valores: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'] },
    { que: 'mes corto (1-12)', prefijo: 'preu.mes_curt_', valores: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'] },
    { que: 'preus_carregues.estat', prefijo: 'preu.estat_', valores: ['pendent', 'validada', 'descartada'] },
    { que: 'preus_carregues.origen', prefijo: 'preu.origen_', valores: ['job', 'manual'] },
    { que: 'preus_fonts_estat.darrer_resultat', prefijo: 'preu.res_', valores: ['nou', 'sense_canvis', 'duplicat', 'error'] },
    // Qué significa cada estado y resultado, y por qué un mes no tiene precio (18-11-2026).
    { que: 'preus_carregues.estat (explicación)', prefijo: 'preu.estat_', valores: ['pendent_desc', 'validada_desc', 'descartada_desc'] },
    { que: 'darrer_resultat (explicación)', prefijo: 'preu.res_', valores: ['nou_desc', 'sense_canvis_desc', 'duplicat_desc', 'error_desc'] },
    { que: 'motiuSensePreu()', prefijo: 'preu.motiu_', valores: ['manual', 'mercabarna_mes_obert', 'mercabarna_sense_dies', 'gencat_sense_dades'] },
    { que: 'preus-fonts resultat', prefijo: 'preu.update_', valores: ['nou', 'sense_canvis', 'duplicat', 'desactivat'] },
    {
      que: 'RPC de preus · codis (lib/preus CODIS)',
      prefijo: 'preu.err_',
      valores: ['mes_futur', 'mes_invalid', 'motiu_obligatori', 'preu_invalid', 'font_invalida', 'producte_inexistent',
        'producte_existent', 'familia_desconeguda', 'nom_invalid', 'nom_font_buit', 'carrega_validada',
        'carrega_inexistent', 'url_invalida', 'periode_invalid', 'periode_massa_llarg', 'permis', 'generic', 'font'],
    },
    // Lo que impide borrar una ficha: los `codi` de `bloqueigs_esborrat_fitxa()` (desde
    // 20270508100000 también las ofertas), compuestos en `useEsborrarFitxa.tsx`.
    { que: 'bloqueigs_esborrat_fitxa().codi', prefijo: 'rec.block_', valores: ['ofertes', 'ofertes_rebudes', 'albarans', 'tancaments', 'linies_tancament', 'convenis', 'plans', 'expedients', 'documents'] },
    // El circuito de firma (05-11-2026, `lib/signatures.ts`): el estado por perspectiva
    // (`clauEstatSignatura`), quién firma (`firmes_document.part`), la vía y el filtro de
    // la bandeja de Documents.
    { que: 'clauEstatSignatura()', prefijo: 'sgn.st_', valores: ['pendent_usuari', 'pendent_equip', 'signat_usuari', 'signat_equip', 'tancat'] },
    { que: 'firmes_document.part', prefijo: 'sgn.qui_', valores: ['donant', 'receptor', 'organitzacio'] },
    { que: 'firmes_document.via', prefijo: 'sgn.via_', valores: ['canvas', 'pujat', 'correu'] },
    { que: 'Documents › Signatures · filtro', prefijo: 'doc.f_sig_', valores: ['pendent', 'signat', 'tancat'] },
    { que: 'Documents › Signatures · vacío', prefijo: 'doc.empty_sig_', valores: ['pendent', 'signat', 'tancat'] },
    { que: 'documentos.subtipo (bandeja y albarán)', prefijo: 'doc.sub_', valores: ['emes', 'conciliat', 'firmat', 'contrafirmat', 'provisional', 'definitiu', 'signat'] },
    { que: 'documentos.subtipo (convenio)', prefijo: 'conv.sub_', valores: ['firmat', 'contrafirmat', 'signat'] },
    { que: 'firmes_document.tipo_doc', prefijo: 'doc.tipus_', valores: ['CD', 'CR', 'REC', 'ENT', 'CONV'] },
    // El importador de entidades (06-11-2026, 20270511100000): lo que devuelven
    // `previsualitzar_importacio_entitats()` e `importar_entitats()`, compuesto en
    // `ImportaEntitats.tsx`. Los avisos y errores de fila (`ie.c_*`), las columnas (`ie.h_*`,
    // `ie.col_*`) y los campos los vigila también `tests/importEntitats.test.ts` desde sus listas.
    { que: 'importació · estat', prefijo: 'ie.est_', valores: ['nova', 'existent', 'dubtosa', 'error'] },
    { que: 'importació · accio_prevista', prefijo: 'ie.prev_', valores: ['crear', 'actualitzar', 'afegir_paper', 'sense_canvis', 'ometre', 'error'] },
    { que: 'importació · accio', prefijo: 'ie.acc_', valores: ['creada', 'actualitzada', 'paper_afegit', 'sense_canvis', 'omesa', 'error'] },
    { que: 'importació · resum', prefijo: 'ie.res_', valores: ['creades', 'actualitzades', 'paper_afegit', 'sense_canvis', 'omeses', 'errors'] },
    { que: 'importació · candidats[].motius', prefijo: 'ie.mot_', valores: ['correu', 'telefon', 'nom'] },
    { que: 'importació · columna ignorada', prefijo: 'ie.motiu_', valores: ['desconeguda', 'a_proposit', 'repetida'] },
    { que: 'importació · errors de lot (22023)', prefijo: 'ie.lot_', valores: ['dades_invalides', 'massa_files', 'fila_invalida', 'fila_repetida', 'sense_files'] },
    { que: 'importació · lectura del fitxer', prefijo: 'ie.err_', valores: ['massa_gran', 'buit', 'format', 'xls', 'lectura'] },
    {
      que: 'importació · avisos i errors de fila',
      prefijo: 'ie.c_',
      valores: [
        'cal_paper', 'paper_desconegut', 'cal_nom_comercial', 'repetit_al_fitxer', 'decisio_no_candidata', 'decisio_invalida',
        'error_bd', 'sense_nif', 'nif_invalid', 'nif_diferent_germana', 'correu_invalid', 'correu2_invalid', 'telefon_invalid',
        'telefon2_invalid', 'correu_en_us', 'telefon_en_us', 'correu2_a_nota', 'tipus_empresa_desconegut',
        'tipus_activitat_desconegut', 'modalitat_desconeguda', 'sense_tipus_receptor', 'tipus_receptor_desconegut',
        'codi_postal_invalid', 'municipi_ine_desconegut', 'municipi_no_trobat', 'area_desconeguda', 'area_no_coincideix',
        'ref_externa_en_us', 'semblant_a_fila',
        // B4 (20270519100000): «ID Redestina» y «Data d'alta a l'organització».
        'id_redestina_invalid', 'id_redestina_inexistent', 'id_nif_contradictoris', 'data_alta_invalida', 'data_alta_nomes_any',
      ],
    },
    {
      // B4 (20270519100000): `canvis[].camp`; `data_alta` y `area_geografica` también salen como campo.
      que: 'importació · canvis[].camp (importacio_camp)',
      prefijo: 'ie.camp_',
      valores: [
        'nom_comercial', 'razon_social', 'nif', 'tipus_empresa', 'tipus_activitat', 'persona_contacte', 'email', 'email2',
        'telefon', 'telefon2', 'direccion', 'codigo_postal', 'municipi', 'area_geografica', 'tipo_receptor',
        'modalitats_interes', 'data_alta', 'nota',
      ],
    },
    { que: 'importació · informe CSV', prefijo: 'ie.inf_', valores: ['fila', 'nom', 'nif', 'accio', 'organitzacio', 'camps', 'canvis', 'avisos', 'errors', 'conveni'] },
    { que: 'importació · identificada_per', prefijo: 'ie.per_', valores: ['id', 'nif', 'airtable', 'ref', 'decisio'] },
    { que: 'notes_internes.canal', prefijo: 'ni.canal_', valores: ['telefon', 'whatsapp', 'email', 'visita', 'reunio', 'altres'] },
    // Proceso 1.2 (20270616100000): `prospeccio` nueva; `seguiment` heredado, que se sigue rotulando.
    { que: 'notes_internes.tipus', prefijo: 'ni.tipus_', valores: ['prospeccio', 'captacio', 'operativa', 'incidencia', 'documentacio', 'altres', 'seguiment'] },
    { que: 'estatSeguiment() (salvo «previst», que no se rotula)', prefijo: 'ni.seg_', valores: ['vencut', 'avui', 'fet'] },
    { que: 'seguimentDe() del listado Entitats', prefijo: 'el.seg_', valores: ['vencut', 'avui', 'pendent', 'cap'] },
    // El expediente de prevención (fase 11): los CHECK de sus tablas, compuestos en la vista.
    { que: 'expedients_prevencion.estat', prefijo: 'exp.estat_', valores: ['obert', 'en_seguiment', 'verificat', 'tancat'] },
    { que: 'pla_visites.tipus', prefijo: 'exp.visita_', valores: ['diagnosi', 'seguiment', 'verificacio', 'altres'] },
    { que: 'pla_accions.estat', prefijo: 'exp.accio_', valores: ['pendent', 'en_curs', 'feta', 'descartada'] },
    { que: 'pla_quantificacio.categoria', prefijo: 'exp.cat_', valores: ['perdua', 'excedent', 'residu'] },
    // Los excedentes del diagnóstico (A3, 20270522100000): los CHECK de `diagnostic_excedents`
    // y `diagnostic_accions`, compuestos en `_shared/excedentsLlegible.ts` (pantalla y PDF).
    { que: 'diagnostic_excedents.frequencia', prefijo: 'dexc.freq_', valores: ['puntual', 'estacional', 'mensual', 'setmanal', 'varies_setmana'] },
    { que: 'diagnostic_excedents.gestio_actual', prefijo: 'dexc.gestio_', valores: ['venda_alternativa', 'donacio', 'transformacio', 'altres_aprofitaments', 'residu', 'altres'] },
    { que: 'diagnostic_accions.estat', prefijo: 'dexc.estat_', valores: ['pendent', 'en_curs', 'feta', 'descartada'] },
    // Los códigos de `diagnostic_falten_productor()` (el tipo, antes de `:`), compuestos en
    // `textFalta()` de `lib/excedentsDiagnostic.ts` (resumen y formulario del diagnóstico).
    { que: 'diagnostic_falten_productor()', prefijo: 'dexc.falta_', valores: ['operativa_productes', 'operativa_principals', 'operativa_lloc', 'excedents', 'dades'] },
    // La naturalesa (A5, 20270523100000): CHECK de `organizaciones.naturalesa`, compuesto en el
    // selector, el perfil de recepción, la plantilla y la exportación.
    { que: 'organizaciones.naturalesa', prefijo: 'nat.', valores: ['entitat_social', 'empresa'] },
    { que: 'organizaciones.naturalesa (perfil)', prefijo: 'nat.perfil_', valores: ['entitat_social', 'empresa'] },
    {
      // CHECK de `avisos.tipus` (ampliado en 20270416100000 y 20270417100100). Se compone en
      // `CampanaAvisos.tsx` (`avis.t_${tipus}`): el caso `od.ch_asistido` exacto —un tipo nuevo
      // en la base que la campana pintaría como clave cruda—.
      que: 'avisos.tipus',
      prefijo: 'avis.t_',
      valores: [
        'oferta_validada', 'oferta_rebutjada', 'sortida_trobada', 'interes_aprovat',
        'interes_rebutjat', 'oferta_sense_desti', 'recollida_canviada', 'kg_assignats_canviats',
        'recollida_confirmada', 'oferta_modificada', 'oferta_enviada', 'certificat_per_revisar',
        // 20270426100000: a la hora de recogida se pide al receptor que la registre.
        'recollida_per_registrar',
        // 17-10-2026: un admin devuelve el registro de la recogida al receptor.
        'recollida_retornada',
        // 05-11-2026 (circuito de firma): la firma de un documento quedó cerrada.
        'document_signat',
        // Puntos 4-6: el equipo anula una asignación (fase 2) y propone cambios a un interés (fase 5).
        'assignacio_anulada', 'canvis_proposats',
      ],
    },
    {
      // El estado de la recogida que calcula `operacio_detall()` (20270417100000). Se compone
      // en `FitxaOperacio.tsx`.
      que: 'operacio_detall.estat_recollida',
      prefijo: 'op.estat_',
      // `registrada` (17-10-2026): declarada por el receptor, pendiente de validar por el equipo.
      valores: ['pendent', 'programada', 'registrada', 'entregada', 'confirmada', 'conciliada'],
    },
    {
      // CHECK de `oferta_respuestas.aprovacio` (`proposada` desde 20270610100000). Se compone en
      // `OfferDetail.tsx` (el badge del equipo junto a cada respuesta).
      que: 'oferta_respuestas.aprovacio',
      prefijo: 'od.ap_',
      valores: ['pendent', 'aprovada', 'rebutjada', 'proposada'],
    },
    {
      // CHECK de `canalizaciones.recollida_origen` (20270610100100). Se compone en `OfferDetail.tsx`
      // y en la cola «Recollides per validar» de `Aprovacions.tsx`.
      que: 'canalizaciones.recollida_origen',
      prefijo: 'rrec.origen_',
      valores: ['entitat_receptora', 'equip'],
    },
    {
      // Los campos de una propuesta de cambios (`canvisProposta()`, `CanvisProposta.tsx`).
      que: 'propostaCanvis · CampProposta',
      prefijo: 'prop.camp_',
      valores: ['kg', 'modalitat', 'recollida'],
    },
    {
      // CHECK de `oferta_respuestas.canal`. Se compone en `Aprovacions.tsx` y `OfferDetail.tsx`.
      que: 'oferta_respuestas.canal',
      prefijo: 'od.ch_',
      valores: ['whatsapp', 'email', 'panel', 'asistido', 'manual'],
    },
    {
      // CHECK de `documentos_externos.tipo` (ampliado en `20270329100000`). Se compone en
      // `DocumentacioOrganitzacio.tsx` y `DocumentsDeLEquip.tsx`, que listan lo que llega
      // de fuera sin saber de antemano qué tipo trae cada fila.
      que: 'documentos_externos.tipo',
      prefijo: 'orgdoc.t_',
      valores: [
        'albaran_productor', 'factura', 'foto_incidencia',
        'conveni_signat', 'certificat_previ', 'pla_previ', 'evidencia', 'altre',
      ],
    },
    {
      // CHECK de `excedentes.format_entrega` (20270401100000). Se compone en el detalle del
      // Mercat del receptor.
      que: 'excedentes.format_entrega',
      prefijo: 'mk.fmt_',
      valores: ['caixes', 'palet', 'envasos_propis', 'altres'],
    },
    {
      // CHECK de `entidades.tipo_receptor`. Se compone en la ficha de la organización
      // (`PerfilOrganitzacio.tsx`): el nombre del tipo y el título de su perfil.
      que: 'entidades.tipo_receptor (nombre)',
      prefijo: 'org.tr_',
      valores: ['social', 'animal', 'transformador', 'comercial'],
    },
    {
      // CHECK de `productores/entidades.estat_crm` (20270518100000, Plan 2 B1). Se compone en
      // `BlocRols.tsx`, la cabecera de `EntitatDetall.tsx`, `Entitats.tsx` y `Aprovacions.tsx`.
      que: 'estat_crm (badge)',
      prefijo: 'ef.estat_',
      valores: ['potencial', 'en_desenvolupament', 'actiu', 'inactiu'],
    },
    {
      // El mismo estado en el filtro «Estat» de «Entitats» (`textDim`).
      que: 'estat_crm (filtre)',
      prefijo: 'fl.v_',
      valores: ['potencial', 'en_desenvolupament', 'actiu', 'inactiu'],
    },
    {
      // CHECK de `productores/entidades.regim_iva` (20270517100000). Se compone en la ficha
      // (`campsFitxa.ts`, `etiquetaOpcio: 'org.iva_'`).
      que: 'regim_iva',
      prefijo: 'org.iva_',
      valores: ['general', 'reagp', 'simplificat', 'exempt', 'altres'],
    },
    {
      que: 'entidades.tipo_receptor (perfil)',
      prefijo: 'org.sec_perfil_',
      valores: ['social', 'animal', 'transformador', 'comercial'],
    },
    {
      // CHECK de `cierres_donante.estado`. Se compone en `productor/Documents.tsx`: el badge
      // del año (`mydoc.st_`) y el «qué toca» (`mydoc.next_`), dichos para el donante.
      que: 'cierres_donante.estado (badge del donante)',
      prefijo: 'mydoc.st_',
      valores: [
        'calculat', 'resum_enviat', 'factura_pendent', 'factura_rebuda', 'coincident',
        'discrepancia', 'certificat_emes', 'enviat', 'declarat',
      ],
    },
    {
      // Los mismos estados, en la pantalla del EQUIPO (`TancamentDetall.tsx`, `CertificatsFitxa`):
      // el badge de cada donante, y `substituit` de los certificados de intervalo y de oferta.
      que: 'cierres_donante.estado (badge del equipo)',
      prefijo: 'tan.ds_',
      valores: [
        'calculat', 'resum_enviat', 'factura_pendent', 'factura_rebuda', 'coincident',
        'discrepancia', 'certificat_emes', 'enviat', 'declarat', 'substituit',
      ],
    },
    {
      // Los `codigo` de `bloqueos` que escribe `calcular_cierre()` (CD) —y escribía el CT,
      // retirado el 05-11-2026: sus filas emitidas los conservan—. Se componen en
      // `components/equip/Bloquejos.tsx`. Al añadir un bloqueo nuevo en SQL, añadirlo aquí.
      que: 'cierres_donante.bloqueos[].codigo',
      prefijo: 'tan.bl_',
      valores: [
        'sense_conciliar', 'sense_cost', 'dades_fiscals', 'sense_rec',
        'certificat_desactualitzat', 'sense_ope', 'sense_nif',
        // D2 (20270601100000): `trg_cierre_preus` lo pone en CD y en los de intervalo/oferta.
        'preus_provisionals',
      ],
    },
    {
      // Los `codi` de los saltados de la emisión en bloque: `emitir_certificados_cierre()`.
      // Se componen en `TancamentDetall.tsx`.
      que: 'emisión en bloque · saltats[].codi',
      prefijo: 'tan.skip_',
      valores: ['bloquejat', 'sense_kg', 'error', 'sense_revisio'],
    },
    {
      // Las franjas del filtro «última recepció» del ranking (fase 6): `FRANGES_RECEPCIO`.
      que: 'rankingEntitats.FRANGES_RECEPCIO',
      prefijo: 'od.fr_',
      valores: ['3m', '12m', 'mai'],
    },
    {
      // Los tramos del filtro «kg habituals» del ranking (fase 1 del feedback del 08-10): `FRANGES_KG`.
      que: 'rankingEntitats.FRANGES_KG',
      prefijo: 'od.kh_',
      valores: ['fins_100', '100_500', '500_1000', 'mes_1000'],
    },
    {
      // `convenios.tipo` (CHECK de 20270420100000): el de col·laboració y los tres anteriores.
      que: 'convenios.tipo',
      prefijo: 'sig.model_',
      valores: ['col_productor', 'col_receptor', 'don_gen', 'don_rec', 'com'],
    },
    {
      // Fase 4 de la revisión del 08-10-2026: `cierres_donante.revisio_estat`.
      que: 'cierres_donante.revisio_estat',
      prefijo: 'tan.rev_',
      valores: ['pendent_revisio', 'aprovat_ofertant', 'aprovat_equip'],
    },
    {
      que: 'cierres_donante.estado (qué toca)',
      prefijo: 'mydoc.next_',
      valores: [
        'calculat', 'resum_enviat', 'factura_pendent', 'factura_rebuda', 'coincident',
        'discrepancia', 'certificat_emes', 'enviat', 'declarat',
      ],
    },
  ]

  for (const { que, prefijo, valores } of COMPUESTAS) {
    it(`${que} → ${prefijo}* en los dos idiomas`, () => {
      for (const v of valores) {
        expect(ca[`${prefijo}${v}`], `falta ${prefijo}${v} en català`).toBeDefined()
        expect(es[`${prefijo}${v}`], `falta ${prefijo}${v} en castellà`).toBeDefined()
      }
    })
  }
})
