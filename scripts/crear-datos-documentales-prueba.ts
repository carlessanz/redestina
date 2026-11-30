// Datos de prueba del sistema documental: la espigolada del plan, de punta a punta.
//
//   SUPABASE_URL=... SB_SECRET_KEY=... deno run -A scripts/crear-datos-documentales-prueba.ts [--dry-run]
//
// QUÉ CREA, Y POR QUÉ ESE CASO Y NO OTRO. Es exactamente el caso de aceptación de la fase
// 3 (§4 del plan funcional): una espigolada de **1.000 kg de tomate en 29 cajas** en la
// finca de `TEST-PROD-1`, repartida en **lotes de 400, 400 y 200 kg con nota**, con su
// albarán de recepción y un albarán de entrega por lote, uno de ellos confirmado con
// **10 kg rechazados** y su motivo. Recorrer ese caso es lo que demuestra que la cadena
// entera funciona: número de serie → partes congeladas → documento → enlace de
// confirmación → evidencia → propuesta de conciliación.
//
// Y ADEMÁS ES EL FIXTURE DEL ARNÉS. `scripts/comprobar-rls.ts` no puede afirmar «el
// productor ve SUS albaranes» sobre una tabla vacía: con RLS activa, 0 filas es
// indistinguible de «la política me bloquea» (§12.48), así que esas comprobaciones salen
// SALTADAS mientras no haya datos. Lo que crea este script es justo lo que las devuelve a
// verde:
//   · un REC emitido del productor TEST-PROD-1        -> productor ve sus albaranes
//   · tres ENT de entidades TEST-*                    -> receptor ve sus ENT
//   · documentos, enlaces_token y evidencias reales   -> los tres «requiereFixture» del equipo
//   · una oferta de `venda` publicada de TEST-PROD-2  -> el receptor comercial deja de ver
//     un mercado vacío, que era la última saltada estructural del arnés (deuda §12.32)
//   · una **firma subida** por la titular de TEST-PROD-1 sobre un REC (20270510100000)
//                                                     -> el productor ve SU firma y la cola
//                                                        «Signatures per tancar» tiene una
//   · un **cierre de prueba de 2026 ya calculado**     -> los dos productores ven su
//     acumulado anual y sus líneas (fase 4). Hasta la fase 6, TEST-PROD-2 salía bloqueado
//     por datos fiscales; desde la siembra de organizaciones completas ya los tiene (deuda)
//
// TODO LO QUE TOCA LLEVA PREFIJO `TEST-`. No crea ni modifica ninguna organización real, y
// el tipo de caja que activa es uno inventado (`TEST-CAIXA`): las taras de verdad las
// tiene que dar la Fundación (fase 0) y sembrar una inventada en `tipos_caja` falsearía el
// neto de entregas reales.
//
// IDEMPOTENTE. La clave es `espigoladas.ref_externa = 'TEST-ESPIGOLADA-1'`: si ya existe,
// no vuelve a crear nada y sale diciendo qué hay. Para volver a empezar hay que borrar a
// mano (los albaranes emitidos no se borran a propósito: son documentos con número).

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SB_SECRET_KEY");
if (!url || !key) {
  console.error("Faltan SUPABASE_URL o SB_SECRET_KEY en el entorno.");
  Deno.exit(1);
}
const dryRun = Deno.args.includes("--dry-run");

const db = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// ---------------------------------------------------------------------------
// El caso, declarativo
// ---------------------------------------------------------------------------

const REF = "TEST-ESPIGOLADA-1";
const PRODUCTO = "Tomàquet";
const KG_TOTAL = 1000;
const CAJAS = 29;
const TIPO_CAJA = "TEST-CAIXA";      // inventado a propósito (ver cabecera)
const TARA_CAJA = 1.5;               // kg por caja -> 43,5 kg de tara en el REC
const COSTE_KG = 0.85;               // €/kg de referencia del fixture

const LOTES = [
  { entidad: "TEST-ENT-SOCIAL", kg: 400, nota: "Lot per al menjador social — repartiment de dijous" },
  { entidad: "TEST-ENT-OBRADOR", kg: 400, nota: "Lot per a l'obrador — conserva de tomàquet" },
  { entidad: "TEST-ENT-SOCIAL", kg: 200, nota: "Lot petit de reforç — divendres" },
];

// El lote que se confirma con rechazo parcial: 10 kg en mal estado.
const KG_RECHAZADOS = 10;

// El segundo donante del cierre: existe para que el ensayo tenga un caso BLOQUEADO y una
// línea `retroactiva`. Ver `prepararCierre()`.
const PRODUCTO_2 = "Carbassa";
const COSTE_KG_2 = 0.6;
const KG_DONACIO_2 = 120;
const KG_RETRO_2 = 118;

// Datos fiscales de la organización de prueba que SÍ tiene que poder certificar. Son
// inventados a propósito y se leen como tales: el NIF no es válido (el dígito de control
// no cuadra), igual que el CIF `G00000000` de `parametros_documentales`.
const FISCAL_PROD_1 = {
  nif: "B00000000",
  direccion: "Carrer de Prova, 1",
  codigo_postal: "08850",
  poblacion: "Gavà",
};

const ejercicio = new Date().getFullYear();

// ---------------------------------------------------------------------------

function paso(txt: string) {
  console.log(`\n· ${txt}`);
}

async function idOrg(tabla: "productores" | "entidades", codigo: string): Promise<string> {
  const { data, error } = await db.from(tabla).select("id, codigo").eq("codigo", codigo).maybeSingle();
  if (error) throw new Error(`${tabla}/${codigo}: ${error.message}`);
  if (!data) {
    console.error(`No existe ${tabla} con codigo ${codigo}.`);
    console.error("Ejecuta antes: deno run -A scripts/crear-usuarios-prueba.ts");
    Deno.exit(1);
  }
  return data.id as string;
}

/** Lanza si la RPC falla: aquí un error no es un caso a manejar, es un fixture roto. */
async function rpc<T>(nombre: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(nombre, args);
  if (error) throw new Error(`rpc ${nombre}: ${error.message} (${error.code ?? "?"})`);
  return data as T;
}

/**
 * La misma llamada, pero con la SESIÓN de una cuenta de prueba (como el navegador). Hace falta
 * para lo que exige una persona concreta: `registrar_recollida` (la entidad receptora) y
 * `validar_recollida` (un admin), que con la service key responden 42501.
 */
async function rpcCom<T>(etiqueta: string, nombre: string, args: Record<string, unknown>): Promise<T> {
  return await ambSessio(etiqueta, async (cliente) => {
    const { data, error } = await cliente.rpc(nombre, args);
    if (error) throw new Error(`rpc ${nombre} (${etiqueta}): ${error.message} (${error.code ?? "?"})`);
    return data as T;
  });
}

/** Abre la sesión de una cuenta de prueba, ejecuta `fn` con ella y la cierra (solo esta sesión). */
async function ambSessio<T>(etiqueta: string, fn: (cliente: SupabaseClient) => Promise<T>): Promise<T> {
  const publishable = Deno.env.get("VITE_SUPABASE_PUBLISHABLE_KEY");
  if (!publishable) throw new Error("Falta VITE_SUPABASE_PUBLISHABLE_KEY (sale de .env.local)");
  const cuentas: { etiqueta: string; email: string; password: string }[] = JSON.parse(
    await Deno.readTextFile(new URL("./data/cuentas-prueba.json", import.meta.url)),
  );
  const cuenta = cuentas.find((c) => c.etiqueta === etiqueta);
  if (!cuenta) throw new Error(`No está la cuenta «${etiqueta}» en scripts/data/cuentas-prueba.json`);
  const cliente = createClient(url!, publishable, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: errLogin } = await cliente.auth.signInWithPassword({
    email: cuenta.email, password: cuenta.password,
  });
  if (errLogin) throw new Error(`login ${etiqueta}: ${errLogin.message}`);
  try {
    return await fn(cliente);
  } finally {
    // Solo esta sesión: el `signOut()` por defecto cerraría las de la cuenta en el navegador.
    await cliente.auth.signOut({ scope: "local" });
  }
}

// ---------------------------------------------------------------------------
// Lo que el CIERRE ANUAL necesita (fase 4)
// ---------------------------------------------------------------------------
// Se ejecuta SIEMPRE, exista ya la espigolada o no: es idempotente y hace falta que se
// reaplique al añadir cosas al fixture (mismo criterio que los catálogos y las ofertas).
//
// Tres cosas que el cierre no puede calcular sin ellas:
//
//   1. **Fecha de recogida.** `cierre_base()` filtra por `data_hora_recollida`, y ni el
//      reparto de una espigolada ni `aprovar_resposta()` la escriben. La RPC cae a
//      `conciliada_at`, así que el cierre saldría igual — pero entonces el camino
//      principal no lo probaría nadie. Aquí se rellena.
//   2. **Datos fiscales.** Sin NIF y domicilio, `calcular_cierre()` bloquea al donante y
//      no se puede llegar al certificado. TEST-PROD-1 los recibe aquí; TEST-PROD-2 ya los trae
//      de `sembrar-entitats-ficticies.ts` (fase 6), así que ese caso bloqueado ya no sale.
//   3. **Un donante con conciliación retroactiva.** Es la fuente 2 del plan (las
//      canalizaciones de 2026 que no tienen albarán). Sirve para comprobar lo único que
//      distingue un cierre de prueba de uno real: en prueba entra, en real no.
/** Id del cierre de prueba en curso; lo fija `prepararCierre()` y lo usa el CT (fase 5). */
let cierrePrueba: string | null = null;

async function prepararCierre() {
  paso("Preparación del cierre anual");

  // (0) Buzón del equipo: en modo prueba es el destinatario de TODO. La migración lo deja
  //     null a propósito (§7: ninguna migración lleva un correo real), así que sin esto
  //     `emitir_resumen` falla diciendo que no hay a dónde enviar. `.invalid` es un TLD
  //     reservado: no se puede entregar en ningún sitio, que es lo que se quiere de un
  //     valor de relleno.
  const { data: par } = await db.from("parametros_documentales")
    .select("id, email_equipo").eq("id", 1).maybeSingle();
  if (par && !par.email_equipo) {
    await db.from("parametros_documentales")
      .update({ email_equipo: "equip-proves@example.invalid" }).eq("id", 1);
    console.log("  email_equipo ← equip-proves@example.invalid (RELLENO: cámbialo en Configuració)");
  }

  // (1) Datos fiscales del donante que sí certifica.
  await db.from("productores").update(FISCAL_PROD_1).eq("id", productor);
  console.log(`  TEST-PROD-1: NIF ${FISCAL_PROD_1.nif}, ${FISCAL_PROD_1.codigo_postal} ${FISCAL_PROD_1.poblacion}`);
  // Desde la fase 6 (sembrar-entitats-ficticies.ts) el segundo ofertante nace COMPLETO, con sus
  // datos fiscales: el caso «donante bloqueado por falta de datos fiscales» ya no lo da este
  // fixture (queda anotado como deuda). Aquí solo se informa de lo que hay.
  {
    const { data: p2 } = await db.from("productores").select("nif, domicili_fiscal").eq("id", productor2).maybeSingle();
    console.log(p2?.nif && p2?.domicili_fiscal
      ? "  TEST-PROD-2: amb dades fiscals (sembra de la fase 6; el cas bloquejat per dades fiscals ja no es dona)"
      : "  TEST-PROD-2: SENSE dades fiscals (cas bloquejat)");
  }

  // (2) Coste del segundo producto.
  await rpc("fijar_coste_producto", {
    p_producto: PRODUCTO_2,
    p_coste: COSTE_KG_2,
    p_motivo: `Fixture de proves ${ejercicio} — NO es una referencia real de mercat`,
  });

  // (3) La donación de TEST-PROD-2, conciliada retroactivamente.
  const idDon2 = `E-TEST-RETRO-${ejercicio}`;
  let exc2: string | null = null;
  const { data: ya2 } = await db.from("excedentes")
    .select("id").eq("id_excedente", idDon2).maybeSingle();
  if (ya2) {
    exc2 = ya2.id as string;
  } else {
    const { data, error } = await db.from("excedentes").insert({
      id_excedente: idDon2,
      productor_id: productor2,
      familia: "Horta Fruit",
      producto: PRODUCTO_2,
      variedad: "Violina",
      kg_total: KG_DONACIO_2,
      modalitat: "donacio",
      causa: "Excedent de collita",
      estado: "bloqueada",
      origen: "asistido",
      texto_oferta: "OFERTA DISPONIBLE (fixture de proves — conciliació retroactiva)",
    }).select("id").single();
    if (error) throw new Error(`donació retroactiva: ${error.message}`);
    exc2 = data.id as string;
  }

  const entSocial = await idOrg("entidades", "TEST-ENT-SOCIAL");
  const { data: can2ya } = await db.from("canalizaciones")
    .select("id, estado").eq("excedente_id", exc2).maybeSingle();
  let can2 = can2ya?.id as string | undefined;
  if (!can2) {
    const { data, error } = await db.from("canalizaciones").insert({
      excedente_id: exc2,
      entidad_id: entSocial,
      kg_confirmados: KG_DONACIO_2,
      valorizacion: "donacio",
      estado: "confirmada",
      data_hora_recollida: new Date().toISOString(),
    }).select("id").single();
    if (error) throw new Error(`canalització retroactiva: ${error.message}`);
    can2 = data.id as string;
  }
  if (can2ya?.estado !== "conciliada") {
    await rpc("conciliacion_retroactiva", {
      p_canalizacion: can2,
      p_kg: KG_RETRO_2,
      p_coste: COSTE_KG_2,
      p_motivo: "Fixture: canalització de 2026 sense albarans, conciliada a posteriori",
    });
  }
  console.log(`  ${idDon2}: ${KG_RETRO_2} kg conciliats retroactivament (${COSTE_KG_2} €/kg)`);

  // (4) Fecha de recogida en las canalizaciones de donación que no la tengan.
  const { data: sinFecha } = await db.from("canalizaciones")
    .select("id").eq("valorizacion", "donacio").is("data_hora_recollida", null);
  for (const c of sinFecha ?? []) {
    await db.from("canalizaciones")
      .update({ data_hora_recollida: new Date().toISOString() }).eq("id", c.id);
  }
  if ((sinFecha ?? []).length) {
    console.log(`  data_hora_recollida omplerta en ${(sinFecha ?? []).length} canalitzacions`);
  }

  // (5) Un cierre de prueba YA CALCULADO. Es lo que da sentido a las comprobaciones
  //     `requiereFixture` del arnés: sin una fila en `cierres_donante`, «el productor ve
  //     SU acumulat anual» sale SALTADA, porque 0 filas no distingue «la política me
  //     bloquea» de «no hay nada que ver» (§12.48). Se reutiliza el que ya esté abierto.
  {
    let cierre: string;
    const { data: abierto } = await db.from("cierres_ejercicio")
      .select("id").eq("ejercicio", ejercicio).eq("modo", "prueba").eq("estado", "obert")
      .order("created_at").limit(1).maybeSingle();
    if (abierto) {
      cierre = abierto.id as string;
    } else {
      const nuevo = await rpc<{ id: string }>("abrir_cierre",
        { p_ejercicio: ejercicio, p_modo: "prueba" });
      cierre = nuevo.id;
    }
    const res = await rpc<Record<string, unknown>>("calcular_cierre", { p_cierre: cierre });
    console.log(`  tancament de prova ${cierre}`);
    console.log(`  calculat: ${res.donants} donants, ${res.linies} línies, ` +
      `${res.kg_total} kg, ${res.valor_total} € (${res.bloquejats} bloquejats)`);
    cierrePrueba = cierre;
  }

  const { data: base } = await db.rpc("cierre_base", { p_ejercicio: ejercicio, p_modo: "prueba" });
  const kg = (base ?? []).reduce((a: number, l: { kg_neto: number }) => a + Number(l.kg_neto), 0);
  const valor = (base ?? []).reduce((a: number, l: { valor: number }) => a + Number(l.valor), 0);
  console.log(`  base del tancament de prova ${ejercicio}: ${(base ?? []).length} línies, ` +
    `${kg.toFixed(2)} kg, ${valor.toFixed(2)} €`);
}

// ---------------------------------------------------------------------------
// Lo que los CONVENIOS necesitan (fase 2)
// ---------------------------------------------------------------------------
// Dos convenios, y a propósito en estados distintos, porque las dos cosas que hay que
// poder mirar en la pantalla y en el arnés son distintas:
//
//   · TEST-PROD-1 → conveni de donació del generador, firmat y **contrasignat**: es el
//     único estado que desbloquea de verdad `exigir_convenio()`, así que es lo que hace
//     que el bloqueo del corte se pueda probar por los dos lados (con y sin convenio).
//   · TEST-ENT-SOCIAL → conveni d'entitat receptora, enviat y **pendent de firma**: deja
//     un `enlaces_token` vivo de propósito `firma_convenio` y una fila en la bandeja de
//     la campaña. Sin él, «l'equip veu l'estat dels enllaços» seguiría dependiendo de que
//     hubiera pasado antes una espigolada.
//
// ⚠️ EL TOKEN EN CLARO SE IMPRIME. Es la única vez que existe (en la base solo queda su
//    sha256), y aquí se imprime porque es lo que permite abrir `/signar/<token>` a mano
//    para probar la página de firma. Solo pasa con fixtures `TEST-*`: ninguna
//    organización real entra por aquí.
//
// IDEMPOTENTE: si ya hay un convenio vigente (o en curso) de ese modelo, no se toca.
// ---------------------------------------------------------------------------
// Lo que el CERTIFICADO DE TRANSACCIÓN necesita (fase 5)
// ---------------------------------------------------------------------------
// Una venta conciliada **con su albarán de operación**, no una conciliación retroactiva:
// es el camino real del CT (los kilos salen del `OPE`) y es el que conviene ejercitar.
// Recorre el ciclo entero —emitir, entregar, confirmar por enlace, conciliar— igual que
// los ENT de la espigolada.
//
// 🔴 El CT está RETIRADO desde 20270509100400 (05-11-2026): `calcular_cierre_transacciones()`
//    ya no crea filas `tipo = 'transaccio'` (devuelve `{retirat: true}`) y emitir responde
//    `certificat_transaccio_retirat`. La venta del fixture se conserva porque sigue siendo
//    útil: es la «venda» que el diálogo del certificado de donación lista en «Excloses del
//    certificat» (`cierre_exclosos_periodo`) y la compra del certificado de recepción (CR).
//
// IDEMPOTENTE: si la oferta de venta del fixture ya existe, no se rehace nada.
async function prepararTransaccio(cierre: string) {
  paso("Venta conciliada (Excloses del certificat de donació i CR; el CT està retirat)");

  const idCT = `E-TEST-CT-${ejercicio}`;
  const { data: ya } = await db.from("excedentes")
    .select("id").eq("id_excedente", idCT).maybeSingle();

  if (ya) {
    // Si una pasada anterior se quedó a medias (registrada y sin validar), se termina aquí.
    const { data: canYa } = await db.from("canalizaciones")
      .select("id, estado, recollida_registrada_at, recollida_validada_at").eq("excedente_id", ya.id).maybeSingle();
    if (canYa && !canYa.recollida_validada_at && canYa.estado !== "conciliada" && canYa.estado !== "anulada") {
      if (!canYa.recollida_registrada_at) {
        await rpcCom("receptor-comercial", "registrar_recollida", {
          p_canalizacion: canYa.id, p_resultat: "menys", p_kg_reals: 195, p_data: null,
          p_observacions: "Fixture: 5 kg no aptes en arribar",
        });
      }
      await rpcCom("superadmin", "fixar_preu_acordat", { p_canalizacion: canYa.id, p_preu: 0.4, p_acceptat: true });
      await rpcCom("superadmin", "validar_recollida", {
        p_canalizacion: canYa.id, p_kg: null, p_motiu: "Fixture: diferència revisada amb l'entitat",
      });
      console.log("  la venda del fixture estava a mitges: preu acordat i recollida validada");
    } else {
      console.log("  la venda del fixture ja existeix; no es refà");
    }
  } else {
    const entComercial = await idOrg("entidades", "TEST-ENT-COMERCIAL");
    const { data: exc, error: errExc } = await db.from("excedentes").insert({
      id_excedente: idCT,
      productor_id: productor,
      familia: "Horta Fruit",
      producto: "Carbassó",
      variedad: "Verd",
      kg_total: 200,
      num_caixes: 10,
      tipo_caixa: TIPO_CAJA,
      modalitat: "venda",
      preu_minim: 0.4,
      causa: "Calibre no comercial",
      estado: "bloqueada",
      origen: "asistido",
      texto_oferta: "OFERTA DISPONIBLE (fixture de proves — venda per al CT)",
    }).select("id").single();
    if (errExc) throw new Error(`oferta de venda del CT: ${errExc.message}`);

    // La canalización dispara el trigger que crea el OPE en borrador.
    const { data: can, error: errCan } = await db.from("canalizaciones").insert({
      excedente_id: exc.id,
      entidad_id: entComercial,
      kg_confirmados: 200,
      valorizacion: "venda",
      estado: "confirmada",
      data_hora_recollida: new Date().toISOString(),
    }).select("id").single();
    if (errCan) throw new Error(`canalització de venda: ${errCan.message}`);

    // Desde `20270428100000` los albaranes de una recogida solo se emiten cuando un admin
    // valida lo que declaró la receptora: `emitir_albaran` sobre este OPE responde
    // `recollida_no_validada`. Así que se recorre el camino real: la entidad registra 195 kg
    // («menys», con motivo) y el super_admin lo valida. Con eso el OPE se emite, las dos
    // partes quedan confirmadas por declaración y se concilia por 195.
    await rpcCom("receptor-comercial", "registrar_recollida", {
      p_canalizacion: can.id,
      p_resultat: "menys",
      p_kg_reals: 195,
      p_data: null,
      p_observacions: "Fixture: 5 kg no aptes en arribar",
    });
    // Desde la asignación en un acto (20270607100000) una venta no se valida sin el precio
    // acordado y ACEPTADO por el ofertante (`cal_preu_acceptat`): lo fija el super_admin.
    await rpcCom("superadmin", "fixar_preu_acordat", { p_canalizacion: can.id, p_preu: 0.4, p_acceptat: true });
    const val = await rpcCom<{ albara: string | null; conciliat: boolean }>(
      "superadmin", "validar_recollida", {
        p_canalizacion: can.id,
        p_kg: null,
        p_motiu: "Fixture: diferència revisada amb l'entitat",
      });
    console.log(`  ${val.albara ?? "OPE"}  200 kg venuts → 195 kg ${val.conciliat ? "conciliats" : "confirmats"}`);
  }

  // Se sigue llamando para que el fixture funcione igual contra una base anterior a
  // 20270509100400; desde esa migración no escribe nada.
  const res = await rpc<Record<string, unknown>>("calcular_cierre_transacciones", { p_cierre: cierre });
  if (res.retirat) {
    console.log("  certificat de transacció retirat (20270509100400): no es calcula ni s'emet");
  } else {
    console.log(`  transaccions calculades: ${res.generadors} generadors, ${res.linies} línies, ` +
      `${res.kg_total} kg (valor intern ${res.valor_intern} €, ${res.bloquejats} bloquejats)`);
  }
}

// ---------------------------------------------------------------------------
// Lo que el PLAN DE PREVENCIÓN necesita (fase 5)
// ---------------------------------------------------------------------------
// Un plan emitido por organización, para que «ve EL SEU pla» del arnés tenga con qué
// probarse por los dos lados (un productor y una entidad). Desde la deuda 175 solo comprueba
// que lo tengan: el plan básico se retiró de la base y no se emite ninguno nuevo.
//
// ⚠️ LAS RESPUESTAS SON UN RELLENO RECONOCIBLE. El cuestionario real es el anexo B del
//    funcional y todavía no existe (ver la cabecera de 20270301100000): `versio_questionari`
//    va a 0 y los identificadores son `pendent-1…3` a propósito, para que nadie los
//    confunda nunca con preguntas de negocio.
//
// IDEMPOTENTE: si la organización ya tiene un plan vigente, no se hace otro (emitir un
// segundo consumiría un número de la serie PLA, que es real: los planes no tienen modo
// prueba).
async function prepararPlans() {
  paso("Planes de prevención (fase 5)");

  const orgs: { tipo: "productor" | "entidad"; id: string; etiqueta: string }[] = [
    { tipo: "productor", id: productor, etiqueta: "TEST-PROD-1" },
    { tipo: "entidad", id: await idOrg("entidades", "TEST-ENT-SOCIAL"), etiqueta: "TEST-ENT-SOCIAL" },
  ];

  for (const org of orgs) {
    const columna = org.tipo === "productor" ? "productor_id" : "entidad_id";
    const { data: vigente } = await db.from("planes_prevencion")
      .select("numero_completo").eq(columna, org.id).eq("vigente", true).maybeSingle();
    if (vigente) {
      console.log(`  ${org.etiqueta}: ja té el pla ${vigente.numero_completo}`);
      continue;
    }

    // Desde la deuda 175 (20270524100000) el plan básico ya no existe en la base: no se puede
    // emitir uno nuevo. Las organizaciones que ya tenían el suyo lo conservan; el plan de
    // ahora es el expediente de prevención, que abre el equipo.
    console.log(`  ${org.etiqueta}: sense pla vigent (el pla bàsic es va retirar: deute 175)`);
  }
}

async function prepararConvenis() {
  paso("Convenios (fase 2)");

  async function ciclo(
    tipoOrg: "productor" | "entidad",
    orgId: string,
    tipo: "col_productor" | "col_receptor",
    etiqueta: string,
    hastaVigent: boolean,
  ) {
    const { data: ya } = await db.from("convenios")
      .select("id, estado, numero_completo")
      .eq("tipo", tipo)
      .eq(tipoOrg === "productor" ? "productor_id" : "entidad_id", orgId)
      .not("estado", "in", "(resolt,substituit)")
      .maybeSingle();
    if (ya) {
      console.log(`  ${etiqueta}: ya existía (${ya.estado}${ya.numero_completo ? ` ${ya.numero_completo}` : ""})`);
      return;
    }

    const conv = await rpc<{ id: string }>("preparar_convenio", {
      p_tipo_org: tipoOrg,
      p_org: orgId,
      p_tipo: tipo,
      p_idioma: "ca",
    });

    const env = await rpc<{ enllac: { id: string; token: string; destinatari: string } }>(
      "enviar_convenio",
      { p_id: conv.id },
    );
    if (!hastaVigent) {
      console.log(`  ${etiqueta}: pendent de firma → /signar/${env.enllac.token}`);
      return;
    }

    // La firma, con la evidencia completa: sin `sha256_texto` y sin la declaración de
    // representación la RPC se niega, y con razón — son las dos cosas que convierten un
    // «va firmar» en un «va firmar AIXÒ, i deia poder fer-ho».
    const texto = `Text del conveni ${tipo} (fixture de proves)`;
    const huella = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto))),
    ).map((b) => b.toString(16).padStart(2, "0")).join("");

    const firmado = await rpc<{ id: string; numero_completo: string }>(
      "firmar_convenio_por_enlace",
      {
        p_enlace: env.enllac.id,
        p_datos: {
          raso_social: etiqueta,
          nif: FISCAL_PROD_1.nif,
          domicili: FISCAL_PROD_1.direccion,
          codi_postal: FISCAL_PROD_1.codigo_postal,
          poblacio: FISCAL_PROD_1.poblacion,
          representant: "Titular de prova",
          carrec: "Administrador",
          email: env.enllac.destinatari,
        },
        p_evidencia: {
          nombre: "Titular de prova",
          cargo: "Administrador",
          // DNI inventado y NO válido (la letra no cuadra), como el CIF G00000000 de
          // `parametros_documentales`. Va solo a `evidencias.documento_identidad`, que
          // está fuera del GRANT de SELECT de `authenticated`.
          documento_identidad: "00000000T",
          declaracion_representacion: true,
          ip: "127.0.0.1",
          user_agent: "crear-datos-documentales-prueba.ts",
          sha256_texto: huella,
        },
      },
    );

    const vigent = await rpc<{ numero_completo: string; estado: string }>(
      "contrafirmar_convenio",
      { p_id: firmado.id },
    );
    console.log(`  ${etiqueta}: ${vigent.numero_completo} ${vigent.estado}`);
  }

  // Desde la fase 6 de los puntos 4-6 las fichas nacen con el Conveni de col·laboració DECLARAT
  // vigent (`sembrar-entitats-ficticies.ts`), así que los dos ciclos encuentran el suyo y no hacen
  // nada. Los modelos `don_gen`/`don_rec` ya no tienen plantilla vigente.
  await ciclo("productor", productor, "col_productor", "TEST-PROD-1 (col·laboració)", true);
  await ciclo("entidad", await idOrg("entidades", "TEST-ENT-SOCIAL"), "col_receptor",
              "TEST-ENT-SOCIAL (col·laboració)", false);

  const { data: camp } = await db.from("v_campanya_convenis")
    .select("tipo_org, tipo, comarca, organitzacions, vigents, pendents_firma, sense_conveni");
  const tot = (camp ?? []).reduce((a, c) => a + Number(c.organitzacions), 0);
  const vig = (camp ?? []).reduce((a, c) => a + Number(c.vigents), 0);
  console.log(`  campanya: ${vig}/${tot} organitzacions amb conveni vigent`);
}

// ---------------------------------------------------------------------------
// Lo que el CIRCUITO DE FIRMA necesita (20270510100000–100200)
// ---------------------------------------------------------------------------
// Una firma SUBIDA por la titular de TEST-PROD-1 sobre uno de sus REC conciliados: queda
// `signat` (vía `pujat`), esperando a que el super_admin la revise. Con eso:
//   · el arnés afirma que el productor ve SU firma en `firmes_document` y que el equipo la
//     ve (los `requiereFixture` de «prepararSignatura»);
//   · la cola «Signatures per tancar» de Aprovacions tiene algo que pintar.
// NO crea ninguna versión de documento (eso pasa al cerrarla): el REC sigue igual. El
// fichero es un PDF mínimo de prueba, subido a la carpeta del documento con la ruta que
// da `ruta_document_signat()` (sufijo aleatorio, `upsert:false`); si el registro falla,
// se borra.
//
// IDEMPOTENTE: si TEST-PROD-1 ya tiene alguna firma viva (signat o tancat), no hace nada.
const PDF_SIGNAT_PROVA = new TextEncoder().encode(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n" +
    "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\n" +
    "trailer<</Root 1 0 R>>\n%%EOF\n",
);

async function prepararSignatura() {
  paso("Signatura pujada per la titular de TEST-PROD-1 (circuit de signatura)");

  const { data: ja } = await db.from("firmes_document")
    .select("id, estat, via").eq("tipo_org", "productor").eq("org_id", productor)
    .neq("estat", "rebutjat").limit(1).maybeSingle();
  if (ja) {
    console.log(`  ja hi ha una signatura (${ja.via}, ${ja.estat}): no se'n crea cap altra`);
    return;
  }

  const { data: doc } = await db.from("v_signatura_document")
    .select("documento_id, numero_completo")
    .eq("tipo", "REC").eq("estat", "pendent").eq("tipo_org", "productor").eq("org_id", productor)
    .order("numero_completo").limit(1).maybeSingle();
  if (!doc) {
    console.log("  cap REC de TEST-PROD-1 pendent de signar: no se'n crea cap");
    return;
  }

  const { data: titular } = await db.from("membresias")
    .select("user_id").eq("productor_id", productor).eq("rol_org", "titular").eq("activo", true)
    .limit(1).maybeSingle();
  if (!titular) {
    console.log("  TEST-PROD-1 no té cap titular actiu: no se'n crea cap");
    return;
  }

  const ruta = await rpc<string>("ruta_document_signat", { p_documento: doc.documento_id, p_ext: "pdf" });
  const sha = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", PDF_SIGNAT_PROVA)))
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  const { error: errPujada } = await db.storage.from("documentos")
    .upload(ruta, PDF_SIGNAT_PROVA, { contentType: "application/pdf", upsert: false });
  if (errPujada) throw new Error(`pujada ${ruta}: ${errPujada.message}`);

  try {
    const r = await rpc<{ firma_id: string; estat: string; via: string }>("registrar_document_signat", {
      p_documento: doc.documento_id,
      p_user: titular.user_id,
      p_fitxer: { ruta, sha256: sha, mime: "application/pdf", bytes: PDF_SIGNAT_PROVA.byteLength },
      p_signant: { nom: "Titular de Mas de Prova (fixture)", carrec: "Titular" },
    });
    console.log(`  ${doc.numero_completo}: signatura ${r.via} (${r.estat}), pendent que la tanqui el super_admin`);
  } catch (e) {
    await db.storage.from("documentos").remove([ruta]);
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Lo que la base vaciada ya no trae y el arnés necesita (fase 6 de los puntos 4-6)
// ---------------------------------------------------------------------------
// Hasta el vaciado de `reiniciar_dades_operatives()` (20270611100000), estos checks del arnés se
// sostenían con datos copiados de producción. Ahora los pone el fixture, por los caminos reales:
//   · un DIAGNÓSTICO de TEST-PROD-1 (`desar_excedents_diagnostic`, el equipo) → A1/A3;
//   · un EXPEDIENTE de prevención con número (`obrir_expedient` + `exportar_expedient`) → el equipo lo
//     ve y el bloqueo `expedients` de `bloqueigs_esborrat_fitxa`;
//   · una DONACIÓN de TEST-PROD-2 al Obrador asignada y recogida en un acto (`assignar_directe` +
//     `registrar_recollida_assistida`) → el segundo ofertante tiene su REC y `receptor-carles` su
//     respuesta (asignación directa) y su ENT;
//   · un contacto, un mensaje y un intake de WhatsApp FICTICIOS (número inventado, fuera de la
//     whitelist de Meta: no recibe nada) → la Mensajería y los intakes del equipo. En la
//     aplicación los escribe el webhook con `service_role`, que es la clave que usa este script.
// Idempotente: cada pieza mira antes si ya está.

async function prepararDiagnostic() {
  paso("Diagnòstic de TEST-PROD-1 (A1/A3)");
  const { count } = await db.from("diagnostic_excedents")
    .select("id", { count: "exact", head: true }).eq("productor_id", productor);
  if ((count ?? 0) > 0) {
    console.log("  ja hi ha excedents al diagnòstic: no es toca");
    return;
  }
  const { data: p } = await db.from("productores").select("productes_principals").eq("id", productor).maybeSingle();
  const principal = ((p?.productes_principals ?? []) as string[])[0];
  if (!principal) {
    console.log("  TEST-PROD-1 no té cap producte principal a l'Operativa: no es crea");
    return;
  }
  await rpcCom("superadmin", "desar_excedents_diagnostic", {
    p_productor: productor,
    p_productes: [{
      producte: principal,
      sense_excedent: false,
      causes: [{
        causa: "C1",
        frequencia: "estacional",
        volum_kg: 500,
        gestio_actual: ["donacio", "residu"],
        destins: ["donacio", "venda"],
        accions: [{ desti: "donacio", descripcio: "TEST arnes: conveni amb un banc d'aliments" }],
      }],
    }],
    p_notes: "Diagnòstic de prova (fixture)",
    p_idioma: "ca",
  });
  console.log(`  ${principal} × C1: 500 kg estacionals, una acció de donació`);
}

async function prepararExpedient() {
  paso("Expedient de prevenció amb número de TEST-PROD-1");
  const { data: ja } = await db.from("expedients_prevencion")
    .select("id, numero_completo").eq("productor_id", productor).order("created_at").limit(1).maybeSingle();
  let id = ja?.id as string | undefined;
  if (ja?.numero_completo) {
    console.log(`  ja existeix (${ja.numero_completo})`);
    return;
  }
  if (!id) id = await rpcCom<string>("superadmin", "obrir_expedient", { p_tipo_org: "productor", p_org: productor, p_nivell: "basic" });
  await rpcCom("superadmin", "exportar_expedient", { p_id: id });
  const { data: ex } = await db.from("expedients_prevencion").select("numero_completo").eq("id", id).maybeSingle();
  console.log(`  expedient ${ex?.numero_completo ?? id} (exportat: PLA en modo real)`);
}

async function prepararRecollidaProd2() {
  paso("Donació de TEST-PROD-2 a l'Obrador, assignada i recollida en un acte");
  const idDon = `E-TEST-DONACIO-P2-${ejercicio}`;
  const obrador = await idOrg("entidades", "TEST-ENT-OBRADOR");
  let { data: exc } = await db.from("excedentes").select("id").eq("id_excedente", idDon).maybeSingle();
  if (!exc) {
    const { data: lloc } = await db.from("productor_ubicaciones").select("id")
      .eq("productor_id", productor2).eq("es_principal", true).maybeSingle();
    const { data, error } = await db.from("excedentes").insert({
      id_excedente: idDon,
      productor_id: productor2,
      ubicacion_id: lloc?.id ?? null,
      familia: "Fruita Dolça",
      producto: "Poma",
      variedad: "Golden",
      kg_total: 300,
      modalitat: "donacio",
      causa: "Excedent de collita",
      estado: "publicada",
      origen: "asistido",
      texto_oferta: "OFERTA DISPONIBLE (fixture de proves — recollida en un acte)",
    }).select("id").single();
    if (error) throw new Error(`oferta de donació de TEST-PROD-2: ${error.message}`);
    exc = data;
  }
  const { data: can } = await db.from("canalizaciones").select("id, estado")
    .eq("excedente_id", exc!.id).eq("entidad_id", obrador).neq("estado", "anulada").maybeSingle();
  let canal = can?.id as string | undefined;
  if (!canal) {
    const c = await rpcCom<{ id: string }>("superadmin", "assignar_directe", {
      p_excedente: exc!.id, p_entidad: obrador, p_kg: 120, p_modalitat: "donacio",
    });
    canal = c.id;
  }
  if (can?.estado === "conciliada") {
    console.log(`  ${idDon}: ja recollida i conciliada`);
    return;
  }
  // Antes de recoger, el equipo FIJA el precio a mano (lo que hace la ficha de la operación sobre
  // una canalización aún sin conciliar: `preu_font = 'fixat'`). Deja su rastro en
  // `canalizaciones_preu_hist` (trigger, motivo `canvi_directe`), que la base vaciada ya no traía.
  await ambSessio("superadmin", async (cliente) => {
    const { error } = await cliente.from("canalizaciones").update({ coste_kg: 0.55 }).eq("id", canal!);
    if (error) throw new Error(`preu fixat de la donació de TEST-PROD-2: ${error.message}`);
  });
  const r = await rpcCom<Record<string, unknown>>("superadmin", "registrar_recollida_assistida", {
    p_canalizacion: canal, p_resultat: "coincideix",
  });
  console.log(`  ${idDon}: 120 kg de poma → Obrador; recollida registrada i validada (${JSON.stringify(r).slice(0, 80)}…)`);
}

/**
 * Una regeneración de documentos con los datos de la Fundació (Configuració › Fundació), la que el
 * super_admin hace en modo test. Solo si no hay ninguna: deja su fila en `regeneracions_documents`
 * (con 0 documentos si los datos no han cambiado, que es lo normal en el fixture). En modo test
 * apagado la RPC se niega (`nomes_en_mode_test`) y aquí no se intenta.
 */
async function prepararRegeneracio() {
  paso("Regeneració de documents amb les dades de la Fundació (mode test)");
  const { count } = await db.from("regeneracions_documents").select("id", { count: "exact", head: true });
  if ((count ?? 0) > 0) {
    console.log("  ja n'hi ha alguna: no se'n fa cap altra");
    return;
  }
  const { data: tm } = await db.from("app_settings").select("value").eq("key", "test_mode").maybeSingle();
  if (tm?.value !== "true") {
    console.log("  mode test apagat: no es regenera res");
    return;
  }
  const r = await rpcCom<{ total: number; signats: number }>("superadmin", "regenerar_documents_fundacio", { p_accepto: true });
  console.log(`  ${r.total} documents regenerats, ${r.signats} signats intactes`);
}

async function prepararCobertura() {
  await prepararDiagnostic();
  await prepararExpedient();
  await prepararRecollidaProd2();
  await prepararMissatgeria();
  await prepararRegeneracio();
  await prepararEspigolades();
}

/**
 * Espigolades (20270624100000, fase 4 de diciembre): un proyecto `TEST-ESPIGOLADES` y los datos de
 * UNA espigolada de TEST-PROD-1 (la primera viva: el registro de la jornada del fixture o una del
 * modelo actual), con la entidad TEST-ENT-SOCIAL como acompañante. Devuelve al arnés las lecturas
 * de `projectes_subvencions` y `espigolada_dades` del equipo. Idempotente: el proyecto se busca por
 * su código y `desar_dades_espigolada` deja la fila en el mismo estado cada vez.
 */
async function prepararEspigolades() {
  paso("Espigolades: projecte TEST-ESPIGOLADES i dades d'una espigolada de TEST-PROD-1");
  const { data: esp, error: errE } = await db.from("excedentes")
    .select("id, id_excedente")
    .eq("productor_id", productor).eq("tipus_operacio", "espigolada")
    .not("estado", "in", "(esborrany,cancelada)")
    .order("created_at").limit(1).maybeSingle();
  if (errE) throw new Error(`excedentes (espigolada): ${errE.message}`);
  if (!esp) {
    console.log("  cap espigolada viva de TEST-PROD-1: no es desa res");
    return;
  }
  const { data: ja } = await db.from("projectes_subvencions").select("id").eq("codi", "TEST-ESPIGOLADES").maybeSingle();
  const projecte = await rpc<{ id: string }>("desar_projecte_subvencio", {
    p_id: ja?.id ?? null,
    p_codi: "TEST-ESPIGOLADES",
    p_nom: "Projecte de prova (fixture) — no es una subvencio real",
    p_actiu: true,
  });
  await rpc("desar_dades_espigolada", {
    p_excedente: esp.id,
    p_projecte: projecte.id,
    p_entitat_social: await idOrg("entidades", "TEST-ENT-SOCIAL"),
    p_totals: 12,
    p_nous: 3,
    p_homes: 5,
    p_dones: 6,
    p_observacions: "Dades de prova (fixture)",
  });
  console.log(`  ${esp.id_excedente}: projecte TEST-ESPIGOLADES, 12 participants`);
}

/** Número inventado (34, diez cifras de ceros y un 1): no es de nadie y no está en `meta_test_recipients`. */
const TELEFON_FICTICI = "340000000001";

async function prepararMissatgeria() {
  paso("Missatgeria i intake de WhatsApp ficticis");
  const { error: errC } = await db.from("wa_contacts")
    .upsert({ phone: TELEFON_FICTICI, name: "Contacte de prova (fixture)", opt_in: false }, { onConflict: "phone", ignoreDuplicates: true });
  if (errC) throw new Error(`wa_contacts: ${errC.message}`);
  const wamid = "TEST-FIXTURE-MISSATGE-1";
  const { data: ja } = await db.from("wa_messages").select("id").eq("wa_message_id", wamid).maybeSingle();
  if (!ja) {
    const { error } = await db.from("wa_messages").insert({
      wa_message_id: wamid,
      contact_phone: TELEFON_FICTICI,
      direction: "inbound",
      type: "text",
      body: "Missatge de prova del fixture (ningú no l'ha enviat)",
      status: "received",
    });
    if (error) throw new Error(`wa_messages: ${error.message}`);
  }
  const { data: intake } = await db.from("intake_sessions").select("id").eq("telefono", TELEFON_FICTICI).maybeSingle();
  if (!intake) {
    // `recordatorio_enviado_at` ya puesto: el job de los 10 minutos no le escribe a nadie.
    const { error } = await db.from("intake_sessions").insert({
      telefono: TELEFON_FICTICI,
      productor_id: productor,
      paso_actual: "kg",
      datos_parciales: { producte: "Tomàquet", fixture: true },
      recordatorio_enviado_at: new Date().toISOString(),
    });
    if (error) throw new Error(`intake_sessions: ${error.message}`);
  }
  console.log(`  contacte ${TELEFON_FICTICI}, un missatge entrant i un intake a mitges`);
}

// ---------------------------------------------------------------------------
// 0. Simulación
// ---------------------------------------------------------------------------

if (dryRun) {
  console.log("\n--dry-run: se crearía la espigolada de 1.000 kg de tomate en 29 cajas,");
  console.log(`lotes de ${LOTES.map((l) => l.kg).join("/")} kg, con REC + 3 ENT y una confirmación`);
  console.log(`con ${KG_RECHAZADOS} kg rechazados. Nada escrito.`);
  console.log(`Y la preparación del cierre: dades fiscals de TEST-PROD-1, cost de ${PRODUCTO_2},`);
  console.log(`una donació de ${KG_RETRO_2} kg conciliada retroactivament i les dates de recollida.`);
  console.log("I dos convenis: TEST-PROD-1 vigent (firmat i contrasignat) i TEST-ENT-SOCIAL pendent de firma.");
  console.log("I una signatura pujada per la titular de TEST-PROD-1 sobre un REC (queda per tancar).\n");
  Deno.exit(0);
}

// ---------------------------------------------------------------------------
// 1. Las piezas de catálogo que el caso necesita
// ---------------------------------------------------------------------------

paso("Tipo de caja de prueba y coste por kilo del ejercicio");

await rpc("fijar_tipo_caja", {
  p_codigo: TIPO_CAJA,
  p_nombre: "Caixa de prova (fixture)",
  p_tara: TARA_CAJA,
  p_retornable: true,
  p_activo: true,
});
console.log(`  ${TIPO_CAJA}: tara ${TARA_CAJA} kg/caixa`);

// ⚠️ Desde el 27-09-2026 hay UN coste por producto, sin ejercicio (20270405100200): esto
//    SOBRESCRIBE la referencia de este producto, no añade la de un año. Hoy las dos que
//    toca (Carbassa y Tomàquet) son las del propio fixture, así que no se pierde nada.
await rpc("fijar_coste_producto", {
  p_producto: PRODUCTO,
  p_coste: COSTE_KG,
  p_motivo: `Fixture de proves ${ejercicio} — NO es una referencia real de mercat`,
});
console.log(`  ${PRODUCTO} ${ejercicio}: ${COSTE_KG} €/kg`);

// ---------------------------------------------------------------------------
// 2. La finca
// ---------------------------------------------------------------------------

paso("Ubicación de la finca de TEST-PROD-1");

const productor = await idOrg("productores", "TEST-PROD-1");
const productor2 = await idOrg("productores", "TEST-PROD-2");

let ubicacion: string | null = null;
{
  const { data: existe } = await db.from("productor_ubicaciones")
    .select("id").eq("productor_id", productor).eq("alias", "Finca de Prova").maybeSingle();
  if (existe) {
    ubicacion = existe.id as string;
  } else {
    const { data: muni } = await db.from("municipios")
      .select("codi_ine, nom").eq("nom", "Gavà").maybeSingle();
    const { data, error } = await db.from("productor_ubicaciones").insert({
      productor_id: productor,
      alias: "Finca de Prova",
      municipio: muni?.nom ?? "Gavà",
      municipio_ine: muni?.codi_ine ?? null,
      es_principal: true,
    }).select("id").single();
    if (error) throw new Error(`ubicación: ${error.message}`);
    ubicacion = data.id as string;
  }
  console.log(`  Finca de Prova (Gavà) → ${ubicacion}`);
}

// ---------------------------------------------------------------------------
// 3. Las ofertas publicadas que le faltaban a los receptores
// ---------------------------------------------------------------------------
// No es parte del caso de la espigolada: es la cobertura que le falta al arnés. El
// receptor comercial solo ve ofertas de `venda`, y no había ninguna publicada, así que su
// comprobación de mercado salía SALTADA desde el 31-07-2026 (deuda §12.32/§12.48).
//
// `excedentes` no tiene GRANT de INSERT para nadie que no sea el servidor (§4), y aquí se
// escribe con `SB_SECRET_KEY`, que es exactamente el camino por el que lo crea la Edge
// Function `crear-oferta`.

paso("Ofertas publicadas (cobertura del mercado de los receptores)");

// Una de donación para el receptor social y el transformador, y otra de venta para el
// comercial. Cada receptor solo ve las modalidades compatibles con su `tipo_receptor`
// (matriz `modalitat_receptor_compat`), así que sin una de cada, la mitad de las cuentas
// de prueba abre un mercado vacío y su comprobación del arnés sale SALTADA.
const idDonacio = `E-TEST-DONACIO-${ejercicio}`;
const { data: yaDonacio } = await db.from("excedentes")
  .select("id").eq("id_excedente", idDonacio).maybeSingle();

if (yaDonacio) {
  console.log("  donació: ya existía");
} else {
  const { error } = await db.from("excedentes").insert({
    id_excedente: idDonacio,
    productor_id: productor,
    ubicacion_id: ubicacion,
    familia: "Horta Fruit",
    producto: "Carbassa",
    variedad: "Violina",
    kg_total: 250,
    num_caixes: 10,
    tipo_caixa: TIPO_CAJA,
    modalitat: "donacio",
    causa: "Excedent de collita",
    estado: "publicada",
    origen: "asistido",
    texto_oferta: "OFERTA DISPONIBLE (fixture de proves)",
  });
  if (error) throw new Error(`oferta de donació: ${error.message}`);
  console.log(`  ${idDonacio}: 250 kg de carbassa en donació`);
}

const idVenda = `E-TEST-VENDA-${ejercicio}`;
const { data: yaVenda } = await db.from("excedentes")
  .select("id").eq("id_excedente", idVenda).maybeSingle();

if (yaVenda) {
  console.log("  venda: ya existía");
} else {
  const { error } = await db.from("excedentes").insert({
    id_excedente: idVenda,
    productor_id: productor2,
    familia: "Horta Fruit",
    producto: "Carbassó",
    variedad: "Verd",
    kg_total: 300,
    num_caixes: 12,
    tipo_caixa: TIPO_CAJA,
    modalitat: "venda",
    preu_minim: 0.4,
    causa: "Calibre no comercial",
    estado: "publicada",
    origen: "asistido",
    texto_oferta: "OFERTA DISPONIBLE (fixture de proves)",
  });
  if (error) throw new Error(`oferta de venda: ${error.message}`);
  console.log(`  ${idVenda}: 300 kg de carbassó, 0,40 €/kg mínim`);
}

// ---------------------------------------------------------------------------
// 4. La espigolada y su albarán de recepción
// ---------------------------------------------------------------------------
// ⚠️ La comprobación de idempotencia va AQUÍ y no al principio del script a propósito:
//    todo lo anterior (catálogos, finca) y todo lo de la sección 6 (las ofertas
//    publicadas) es idempotente por su cuenta y **conviene que se reaplique** —así, al
//    añadir un dato nuevo al fixture, basta con volver a ejecutar el script sin tener que
//    borrar la espigolada, que es justamente lo que no se puede borrar—.

const { data: yaExiste } = await db.from("espigoladas")
  .select("id, fecha").eq("ref_externa", REF).maybeSingle();

if (yaExiste) {
  const { data: albs } = await db.from("albaranes")
    .select("tipo, numero_completo, estado").order("created_at");
  console.log(`\n  La espigolada de prueba ya existe (${yaExiste.fecha}); no se rehace.`);
  for (const a of albs ?? []) {
    console.log(`  ${a.tipo.padEnd(4)} ${(a.numero_completo ?? "(esborrany)").padEnd(18)} ${a.estado}`);
  }
  // Lo del cierre y los convenios sí se reaplica: es idempotente y es lo que se añade
  // sobre lo que ya hay.
  await prepararCierre();
  if (cierrePrueba) await prepararTransaccio(cierrePrueba);
  await prepararCertificatPeriode();
  await prepararPlans();
  await prepararConvenis();
  await prepararSignatura();
  await prepararCobertura();
  console.log();
  Deno.exit(0);
}


paso("Espigolada de 1.000 kg de tomate en 29 cajas");

const espigolada = await rpc<{
  espigolada_id: string;
  albara_rec: string;
  registres: { excedente_id: string; producte: string; kg: number }[];
}>("crear_espigolada", {
  p_productor: productor,
  p_ubicacion: ubicacion,
  p_fecha: new Date().toISOString().slice(0, 10),
  p_num_voluntarios: 12,
  p_notas: "Espigolada de prova del sistema documental",
  p_lineas: [{
    producto: PRODUCTO,
    variedad: "Pera",
    causa: "Excedent de collita",
    num_cajas: CAJAS,
    tipo_caja: TIPO_CAJA,
    kg_bruto: KG_TOTAL + CAJAS * TARA_CAJA,
    tara_kg: CAJAS * TARA_CAJA,
    kg: KG_TOTAL,
  }],
  p_ref_externa: REF,
});

console.log(`  espigolada ${espigolada.espigolada_id}`);
console.log(`  registro   ${espigolada.registres[0].excedente_id} (${KG_TOTAL} kg)`);

// El REC se emite con los kilos pesados en la recogida: bruto menos tara.
const rec = await rpc<{ numero_completo: string }>("emitir_albaran", {
  p_id: espigolada.albara_rec,
  p_recogida: {
    fecha_hora: new Date().toISOString(),
    responsable_origen: "Responsable de prova",
    quien_recoge: "Voluntariat d'Espigoladors",
  },
  p_lineas: [{
    producto: PRODUCTO,
    variedad: "Pera",
    familia: "Horta Fruit",
    causa: "Excedent de collita",
    num_cajas: CAJAS,
    tipo_caja: TIPO_CAJA,
    kg_bruto: KG_TOTAL + CAJAS * TARA_CAJA,
    kg_previstos: KG_TOTAL,
  }],
  p_idioma: "ca",
});
console.log(`  albarà de recepció ${rec.numero_completo}`);

// El REC también se entrega y se confirma: quien confirma una recepción es el generador,
// y sin esa confirmación no se puede conciliar (o hay que esperar a que venza el plazo).
// La ficha de TEST-PROD-1 tiene correo, así que sale enlace.
{
  const entregaRec = await rpc<{ enllacos: { id: string }[] }>("marcar_entregado", {
    p_id: espigolada.albara_rec,
  });
  const enlaceRec = entregaRec.enllacos?.[0];
  if (enlaceRec) {
    const { data: lineas } = await db.from("albaran_lineas")
      .select("id, kg_neto").eq("albaran_id", espigolada.albara_rec);
    await rpc("registrar_confirmacion", {
      p_enlace: enlaceRec.id,
      p_payload: {
        kg_confirmados: (lineas ?? []).map((l) => ({ linea_id: l.id, kg: Number(l.kg_neto ?? KG_TOTAL) })),
        rechazo: "cap",
      },
      p_evidencia: {
        nombre: "Titular de Mas de Prova (fixture)",
        cargo: "Titular",
        ip: "127.0.0.1",
        user_agent: "crear-datos-documentales-prueba.ts",
        sha256_texto: "0".repeat(64),
      },
    });
    console.log("  confirmat pel generador");
  }
}

// ---------------------------------------------------------------------------
// 5. El reparto en lotes
// ---------------------------------------------------------------------------

paso(`Reparto en lotes de ${LOTES.map((l) => l.kg).join(", ")} kg`);

const entidades: Record<string, string> = {};
for (const codigo of new Set(LOTES.map((l) => l.entidad))) {
  entidades[codigo] = await idOrg("entidades", codigo);
}

const reparto = await rpc<{ lots: { canalitzacio_id: string; kg: number }[]; avisos: string[] }>(
  "repartir_espigolada",
  {
    p_id: espigolada.espigolada_id,
    p_lotes: LOTES.map((l, i) => ({
      excedente_id: espigolada.registres[0].excedente_id,
      entidad_id: entidades[l.entidad],
      kg: l.kg,
      nota: l.nota,
      codigo_lote: `${REF}-L${i + 1}`,
    })),
  },
);
for (const a of reparto.avisos ?? []) console.log(`  ⚠️  ${a}`);
console.log(`  ${reparto.lots.length} lotes → ${reparto.lots.length} albaranes de entrega en borrador`);

// ---------------------------------------------------------------------------
// 6. Emitir, entregar y confirmar los ENT
// ---------------------------------------------------------------------------

paso("Emisión y confirmación de los albaranes de entrega");

const { data: ents, error: errEnts } = await db.from("albaranes")
  .select("id, tipo, canalizacion_id, estado")
  .eq("tipo", "ENT").eq("estado", "borrador").order("created_at");
if (errEnts) throw new Error(errEnts.message);

let i = 0;
const entsEmitidos: string[] = [];
for (const ent of ents ?? []) {
  const lote = LOTES[i];
  if (!lote) break;
  const cajas = Math.round((lote.kg / KG_TOTAL) * CAJAS);

  const emitido = await rpc<{ numero_completo: string }>("emitir_albaran", {
    p_id: ent.id,
    p_recogida: { fecha_hora: new Date().toISOString(), quien_recoge: lote.entidad },
    p_lineas: [{
      producto: PRODUCTO,
      variedad: "Pera",
      familia: "Horta Fruit",
      num_cajas: cajas,
      tipo_caja: TIPO_CAJA,
      kg_bruto: lote.kg + cajas * TARA_CAJA,
      kg_previstos: lote.kg,
      lote_origen: `${REF}-L${i + 1}`,
    }],
    p_idioma: "ca",
  });

  // Marcar entregado crea el enlace de confirmación. El token en claro solo existe aquí:
  // en la base queda su sha256 (por eso el fixture puede confirmar y una fuga de la tabla
  // no podría).
  const entrega = await rpc<{ enllacos: { id: string; token: string; destinatari: string }[] }>(
    "marcar_entregado",
    { p_id: ent.id },
  );

  const enlace = entrega.enllacos?.[0];
  let sufijo = "sense enllaç (la fitxa no té correu)";

  // Las TRES se confirman, como el caso de aceptación del plan, y **la primera con
  // rechazo parcial**: es la que ejercita el aviso al donante y la discrepancia de la
  // propuesta de conciliación (1.000 kg entrados frente a 990 llegados).
  if (enlace) {
    const rechaza = i === 0;
    const { data: lineas } = await db.from("albaran_lineas")
      .select("id, kg_neto").eq("albaran_id", ent.id);
    await rpc("registrar_confirmacion", {
      p_enlace: enlace.id,
      p_payload: {
        kg_confirmados: (lineas ?? []).map((l) => ({
          linea_id: l.id,
          kg: Number(l.kg_neto ?? lote.kg) - (rechaza ? KG_RECHAZADOS : 0),
        })),
        caixes_retornades: cajas,
        incidencias: rechaza ? [{ descripcion: `${KG_RECHAZADOS} kg en mal estat, retornats` }] : null,
        rechazo: rechaza ? "parcial" : "cap",
        motivo_rechazo: rechaza ? `${KG_RECHAZADOS} kg de tomàquet en mal estat a l'arribada` : null,
      },
      p_evidencia: {
        nombre: `Responsable de ${lote.entidad} (fixture)`,
        cargo: "Coordinació",
        ip: "127.0.0.1",
        user_agent: "crear-datos-documentales-prueba.ts",
        sha256_texto: "0".repeat(64),
      },
    });
    sufijo = rechaza
      ? `confirmat amb rebuig parcial de ${KG_RECHAZADOS} kg`
      : "confirmat sense incidencies";
  }

  entsEmitidos.push(ent.id as string);
  console.log(`  ${emitido.numero_completo}  ${lote.kg} kg → ${lote.entidad}: ${sufijo}`);
  i++;
}

// ---------------------------------------------------------------------------
// 7. Resumen
// ---------------------------------------------------------------------------

paso("Conciliación");

// Los tres ENT están confirmados, así que se concilian sin motivo: los kilos validados
// son los confirmados. (Sin confirmación habría que esperar a que venciera el plazo del
// parámetro —7 días— y dejar motivo; esa regla no se salta ni para el fixture.)
for (const id of entsEmitidos) {
  await rpc("conciliar_albaran", {
    p_id: id, p_kg_validados: null, p_motivo: null, p_destino_final: null,
  });
}
console.log(`  ${entsEmitidos.length} ENT confirmats → conciliats (kg validats = els confirmats)`);

// El REC se concilia por los 1.000 kg que entraron: los kilos que se certifican son los
// del albarán de recepción (D13). La diferencia con lo que llegó a las entidades queda
// registrada con su destino final.
await rpc("conciliar_albaran", {
  p_id: espigolada.albara_rec,
  p_kg_validados: null,
  p_motivo: `Diferència de ${KG_RECHAZADOS} kg rebutjats per l'entitat`,
  p_destino_final: "Alimentació animal",
});
console.log(`  REC conciliat per ${KG_TOTAL} kg, ${KG_RECHAZADOS} kg amb destí final`);

paso("Propuesta de conciliación del albarán de recepción");

const propuesta = await rpc<Record<string, unknown>>("propuesta_conciliacion", {
  p_rec: espigolada.albara_rec,
});
console.log(`  recepció ${propuesta.kg_recepcio} kg · entregues ${propuesta.kg_entregues} kg`);
console.log(`  diferència ${propuesta.diferencia} kg (${propuesta.diferencia_pct} %), ` +
  `tolerància ${propuesta.tolerancia_pct} % → ${propuesta.dins_tolerancia ? "dins" : "FORA"}`);

// ---------------------------------------------------------------------------
// Lo que el CERTIFICADO A DEMANDA necesita (CDP)
// ---------------------------------------------------------------------------
// Un certificado de periodo **calculado y sin emitir**, de TEST-PROD-1, en modo prueba y
// con la ventana del caso real: del 1 de enero **a hoy**. Con eso, las cuatro
// comprobaciones `requiereFixture` del arnés sobre `cierres_periodo` y
// `cierre_periodo_lineas` dejan de salir SALTADAS y pasan a afirmar algo: que el donante
// ve EL SUYO y que el receptor no ve NINGUNO.
//
// ⚠️ NO lo emite, por el mismo motivo que el CT: `emitir_certificado_periodo()` exige que
//    `parametros_documentales.datos_provisionales` sea `false`, y el fixture no toca ese
//    interruptor. Emitir consumiría además un número de la serie `P-CDP`.
//
// La ventana termina HOY y no el 31 de diciembre porque la RPC se niega a certificar un
// periodo que todavía no ha acabado: certificar el futuro es emitir un papel que los
// kilos que faltan por conciliar dejarían desfasado al día siguiente.
//
// IDEMPOTENTE: si ya hay un certificado de periodo de prueba de esta organización y
// ejercicio, no se crea otro (la ventana cambiaría cada día).
async function prepararCertificatPeriode() {
  paso("Certificado de donación a demanda (CDP)");

  const { data: ya } = await db.from("cierres_periodo")
    .select("id, periodo_desde, periodo_hasta, kg_total, valor_total")
    .eq("productor_id", productor).eq("modo", "prueba").eq("ejercicio", ejercicio)
    .limit(1).maybeSingle();

  if (ya) {
    console.log(`  ja hi ha un certificat a demanda de prova (${ya.periodo_desde} → ${ya.periodo_hasta}, ` +
      `${ya.kg_total} kg): no se'n crea cap altre`);
    return;
  }

  // Hoy en hora de Madrid, que es el huso con el que la base decide el año natural.
  // `sv-SE` da exactamente `AAAA-MM-DD`, que es lo que espera un `date` de Postgres.
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });

  const cp = await rpc<Record<string, unknown>>("calcular_certificado_periodo", {
    p_productor: productor,
    p_desde: `${ejercicio}-01-01`,
    p_hasta: hoy,
    p_modo: "prueba",
  });

  const bloqueos = (cp.bloqueos ?? []) as { codigo: string; bloqueja: boolean }[];
  console.log(`  periode ${ejercicio}-01-01 → ${hoy}: ${cp.kg_total} kg, ${cp.valor_total} €`);
  console.log(`  bloquejos: ${bloqueos.length === 0 ? "cap" : bloqueos.map((b) => b.codigo).join(", ")}`);
  console.log("  (no s'emet: les dades de la Fundació encara són provisionals)");
}

await prepararCierre();
if (cierrePrueba) await prepararTransaccio(cierrePrueba);
await prepararCertificatPeriode();
await prepararPlans();
await prepararConvenis();
await prepararSignatura();
await prepararCobertura();

const { count: nDocs } = await db.from("documentos")
  .select("id", { count: "exact", head: true }).eq("objeto_tipo", "albaran");

console.log(`\nListo. ${(ents ?? []).length} albaranes de entrega, 1 de recepción, ${nDocs} documentos.`);
console.log("El arnés ya tiene con qué comprobar los albaranes de un productor y de un receptor.\n");
