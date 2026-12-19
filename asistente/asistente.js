/* ==========================================================================
   Asistente virtual INEGI · "Entrevistador(a) virtual"
   --------------------------------------------------------------------------
   - Funciona 100 % sin conexión: entiende preguntas en español con reglas,
     consulta los datos ya cargados en el tablero (window.PobApp) y
     controla la navegación (filtros, pestañas, descargas, recorrido guiado).
   - Configuración opcional: window.ASIS_CFG = { nombre, rol, genero,
     avatarCara, avatarCuerpo, respaldoLLM }  (ver agregar_asistente.R)
   - Punto de extensión: si defines ASIS_CFG.respaldoLLM = async (texto, ctx)
     => "html", se usa cuando las reglas no entienden la pregunta.
   ========================================================================== */
(function () {
  "use strict";

  const CFG = Object.assign({
    nombre: "Ana",
    rol: "Entrevistadora virtual del INEGI",
    genero: "f",
    avatarCara: "",
    avatarCuerpo: "",
    respaldoLLM: null
  }, window.ASIS_CFG || {});
  const SOY = CFG.genero === "m" ? "listo" : "lista";
  const SEGUR = CFG.genero === "m" ? "seguro" : "segura";

  // ------------------------------------------------------------------------
  // Base de conocimiento editable (conceptos del tablero)
  // ------------------------------------------------------------------------
  const KB = {
    cv: {
      re: /\b(cv|coeficiente de variacion|coeficientes de variacion)\b/,
      tab: "precision",
      txt: "<p>El <b>coeficiente de variación (CV)</b> mide la precisión relativa de una estimación:</p>" +
           "<p><b>CV = desviación estándar ÷ estimación × 100</b></p>" +
           "<p>Entre más bajo, más precisa es la cifra. Criterio de referencia:</p>" +
           "<ul><li><b>Menor a 15 %</b>: precisión alta</li><li><b>15 % a 30 %</b>: precisión moderada</li><li><b>30 % o más</b>: precisión baja, úsese con cautela</li></ul>"
    },
    ic: {
      re: /\b(intervalo\w*|ic|confianza|limite inferior|limite superior)\b/,
      tab: "precision",
      txt: "<p>El <b>intervalo de confianza al 90 %</b> es el rango en el que, con 90 % de confianza, se encuentra el valor real de la población.</p>" +
           "<p>En este tablero se calcula con una aproximación <b>log-normal</b> a partir de la estimación y su desviación estándar, por eso puede no ser simétrico.</p>" +
           "<p>Puedes mostrarlo u ocultarlo con la casilla de intervalos en el panel de Filtros.</p>"
    },
    sd: {
      re: /\b(desviacion estandar|sd|error estandar)\b/,
      tab: "precision",
      txt: "<p>La <b>desviación estándar (sd)</b> indica cuánto podría variar la estimación por la incertidumbre del método. Se expresa en número de personas y es la base para calcular el CV y los intervalos de confianza.</p>"
    },
    quinq: {
      re: /\b(quinquen\w*|grupo\w* de edad|grupos quinquenales)\b/,
      txt: "<p>Los <b>grupos quinquenales</b> agrupan a la población en rangos de 5 años de edad: 0 a 4, 5 a 9, … hasta <b>75 años y más</b> (16 grupos), además del <b>Total</b>.</p>" +
           "<p>En Filtros puedes elegir uno o varios, o usar los atajos <b>0–14</b>, <b>15–64</b> y <b>65+</b>.</p>"
    },
    piramide: {
      re: /\b(piramide\w*)\b/,
      tab: "piramide",
      txt: "<p>La <b>pirámide de población</b> muestra a hombres (un lado) y mujeres (otro lado) por grupo de edad. Una base ancha indica población joven; una parte superior ancha, población envejecida.</p>"
    },
    tmac: {
      re: /\b(tmac|tasa media|tasa de crecimiento|tasa anual)\b/,
      tab: "serie",
      txt: "<p>La <b>tasa media anual de crecimiento (TMAC)</b> resume el ritmo de cambio promedio por año:</p>" +
           "<p><b>TMAC = ((P<sub>final</sub> ÷ P<sub>inicial</sub>)<sup>1/n</sup> − 1) × 100</b></p><p>donde <i>n</i> es el número de años del periodo.</p>"
    },
    nuevos: {
      re: /\b(municipios? nuevos?|nuevos municipios|de reciente creacion|creacion)\b/,
      txt: "<p>Algunos municipios se crearon después de 2011 (por ejemplo, San Quintín en Baja California). Para ellos la serie inicia en su año de creación; el tablero muestra un aviso cuando eliges uno.</p>"
    },
    fuente: {
      re: /\b(fuente|metodologia|de donde (salen|vienen)|como se (calcul|estim|obtuv)\w*|estimacion\w*|origen de los datos)\b/,
      txt: "<p>El tablero presenta <b>estimaciones de población 2011–2026</b> por sexo, entidad, municipio y grupo quinquenal de edad, cada una con su <b>desviación estándar</b>, <b>CV</b> e <b>intervalo de confianza al 90 %</b>.</p>" +
           "<p>Para el detalle metodológico consulta la nota técnica del proyecto o el sitio del INEGI.</p>"
    }
  };

  // Alias de entidades y ciudades conocidas (se validan contra el catálogo)
  const ALIAS_ENT = {
    "02": ["baja california norte", "bc"], "03": ["bcs"], "05": ["coahuila"],
    "09": ["cdmx", "ciudad de mexico", "df", "distrito federal"],
    "15": ["estado de mexico", "edomex", "edo mex", "edo de mexico"],
    "16": ["michoacan"], "19": ["nl"], "22": ["queretaro de arteaga"], "23": ["qroo", "q roo"],
    "24": ["slp"], "30": ["veracruz"]
  };
  const ALIAS_CIUDAD = [
    ["ciudad juarez", "08", "juarez"], ["cd juarez", "08", "juarez"],
    ["cancun", "23", "benito juarez"], ["playa del carmen", "23", "solidaridad"],
    ["acapulco", "12", "acapulco de juarez"], ["ecatepec", "15", "ecatepec de morelos"],
    ["neza", "15", "nezahualcoyotl"], ["naucalpan", "15", "naucalpan de juarez"],
    ["tlalnepantla", "15", "tlalnepantla de baz"], ["tuxtla", "07", "tuxtla gutierrez"],
    ["san cristobal", "07", "san cristobal de las casas"], ["ciudad victoria", "28", "victoria"],
    ["ciudad del carmen", "04", "carmen"], ["ciudad obregon", "26", "cajeme"],
    ["los mochis", "25", "ahome"], ["oaxaca de juarez", "20", "oaxaca de juarez"],
    ["ciudad oaxaca", "20", "oaxaca de juarez"], ["ciudad de oaxaca", "20", "oaxaca de juarez"],
    ["ciudad de puebla", "21", "puebla"], ["ciudad de queretaro", "22", "queretaro"],
    ["ciudad de chihuahua", "08", "chihuahua"], ["ciudad de durango", "10", "durango"],
    ["ciudad de aguascalientes", "01", "aguascalientes"], ["ciudad de zacatecas", "32", "zacatecas"]
  ];

  // ------------------------------------------------------------------------
  // Utilidades
  // ------------------------------------------------------------------------
  const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9+ ]/g, " ").replace(/\s+/g, " ").trim();
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nf0 = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat("es-MX", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const fmt = x => Number.isFinite(x) ? nf0.format(Math.round(x)) : "—";
  const f1 = x => Number.isFinite(x) ? nf1.format(x) : "—";
  const pct = x => Number.isFinite(x) ? (x >= 0 ? "+" : "−") + nf1.format(Math.abs(x)) + " %" : "—";
  const $ = id => document.getElementById(id);

  let A = null;           // API expuesta por el tablero (window.PobApp)
  let IDX = null;         // índices de búsqueda
  const Q_JOVEN = [1, 2, 3], Q_ACTIVA = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13], Q_MAYOR = [14, 15, 16];
  const Q_16 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

  // Contexto conversacional (para preguntas de seguimiento: "¿y en 2015?")
  const CTX = { lugar: null, sexo: "Total", q: { q: [0], lbl: "Todas las edades" }, anio: null, intent: null };

  // ------------------------------------------------------------------------
  // Índices de lugares
  // ------------------------------------------------------------------------
  const entClave = i => A.ENT_BY_IDX[i][0] + "000";
  const entIdxDe = c => A.MUN_BY_CLAVE.get(c).entIdx;

  function construirIndices() {
    const ents = [], muns = [], alias = [];
    A.ENT_BY_IDX.forEach((e, i) => {
      const nombres = new Set(ALIAS_ENT[e[0]] || []);
      if (e[0] !== "15") nombres.add(norm(e[1]));   // "México" solo con "estado de México"
      nombres.forEach(n => ents.push({ tipo: "ent", entIdx: i, n }));
    });
    const porNombreEnt = new Map();
    for (const [clave, m] of A.MUN_BY_CLAVE) {
      if (m.cveMun === "000") continue;
      const n = norm(m.nomMunRaw);
      porNombreEnt.set(A.ENT_BY_IDX[m.entIdx][0] + "|" + n, clave);
      if (n.length < 3) continue;
      muns.push({ tipo: "mun", clave, entIdx: m.entIdx, n });
    }
    for (const [al, cve, nom] of ALIAS_CIUDAD) {
      const clave = porNombreEnt.get(cve + "|" + nom);
      if (clave) alias.push({ tipo: "mun", clave, entIdx: entIdxDe(clave), n: al });
    }
    const nac = ["mexico", "nacional", "nivel nacional", "pais", "todo el pais", "republica", "republica mexicana", "todo mexico"]
      .map(n => ({ tipo: "nac", n }));
    IDX = { ents, muns, alias, nac };
  }

  // Devuelve menciones de lugar en el texto: {clave} | {nac:true} | {ambiguo:[claves], nombre}
  function buscarLugares(t) {
    const T = " " + t + " ";
    const hits = [];
    const scan = list => {
      for (const it of list) {
        const pat = " " + it.n + " ";
        let k = T.indexOf(pat);
        while (k !== -1) {
          hits.push(Object.assign({ ini: k + 1, fin: k + pat.length - 1 }, it));
          k = T.indexOf(pat, k + 1);
        }
      }
    };
    scan(IDX.ents); scan(IDX.muns); scan(IDX.alias); scan(IDX.nac);

    const grupos = new Map();
    for (const h of hits) {
      const key = h.ini + ":" + h.fin;
      if (!grupos.has(key)) grupos.set(key, { ini: h.ini, fin: h.fin, items: [] });
      grupos.get(key).items.push(h);
    }
    const orden = [...grupos.values()].sort((a, b) => (b.fin - b.ini) - (a.fin - a.ini));
    const ok = [];
    for (const g of orden) if (!ok.some(o => o.ini < g.fin && g.ini < o.fin)) ok.push(g);
    ok.sort((a, b) => a.ini - b.ini);

    const quiereMun = /\b(municipio|municipal|alcaldia)\b/.test(t);
    const claves = (t.match(/\b\d{5}\b/g) || []).filter(c => A.MUN_BY_CLAVE.has(c));
    const res = claves.map(c => ({ clave: c, ini: T.indexOf(" " + c + " ") + 1, fin: T.indexOf(" " + c + " ") + 6 }));

    for (const g of ok) {
      const ents = g.items.filter(i => i.tipo === "ent");
      const muns = g.items.filter(i => i.tipo === "mun");
      const nac = g.items.find(i => i.tipo === "nac");
      if (muns.some(m => claves.includes(m.clave))) continue;               // ya resuelto por clave
      if (nac && !ents.length && !muns.length) { res.push({ nac: true, ini: g.ini, fin: g.fin }); continue; }
      if (ents.length && (!muns.length || !quiereMun)) {
        const e = ents[0];
        const alt = muns.find(m => m.entIdx === e.entIdx);
        res.push({ clave: entClave(e.entIdx), entIdx: e.entIdx, esEnt: true, altMun: alt ? alt.clave : null, munsGrupo: muns, ini: g.ini, fin: g.fin });
        continue;
      }
      res.push({ cands: [...new Set(muns.map(m => m.clave))], nombre: T.slice(g.ini, g.fin), ini: g.ini, fin: g.fin });
    }

    // Entidad usada como calificador: "Benito Juárez, Quintana Roo"
    const esCalif = (r, e) => e.ini >= r.fin && /^\s*(?:(?:en|de|del|el|estado|edo)\s+)*$/.test(T.slice(r.fin, e.ini));
    // Municipio homónimo de un estado seguido de su entidad: "Hidalgo, Coahuila"
    for (const r of res) {
      if (!r.esEnt || r.usado || !r.munsGrupo || !r.munsGrupo.length) continue;
      const e = res.find(o => o !== r && o.esEnt && !o.usado && esCalif(r, o));
      const m = e && r.munsGrupo.find(x => x.entIdx === e.entIdx);
      if (m) { Object.assign(r, { clave: m.clave, entIdx: m.entIdx, esEnt: false, altMun: null }); e.usado = true; }
    }
    const entsM = res.filter(r => r.esEnt && !r.usado);
    for (const r of res) {
      if (!r.cands) continue;
      let cands = r.cands;
      const q = entsM.find(e => esCalif(r, e));
      if (q) {
        const f = cands.filter(c => entIdxDe(c) === q.entIdx);
        if (f.length) { cands = f; q.usado = true; }
      } else if (cands.length > 1) {
        const set = new Set(entsM.map(e => e.entIdx));
        const f = cands.filter(c => set.has(entIdxDe(c)));
        if (f.length) cands = f;
      }
      if (cands.length === 1) r.clave = cands[0]; else r.ambiguo = cands;
      delete r.cands;
    }
    return res.filter(r => !r.usado).sort((a, b) => a.ini - b.ini);
  }

  // ------------------------------------------------------------------------
  // Parámetros: años, sexo, edades, pestaña
  // ------------------------------------------------------------------------
  function parseAnios(t) {
    return (t.match(/\b(19|20)\d{2}\b/g) || []).map(Number);
  }
  function parseSexo(t) {
    const m = /\b(mujer|mujeres|femenin\w*|sexo femenino)\b/.test(t);
    const h = /\b(hombre|hombres|masculin\w*|varon|varones)\b/.test(t);
    if ((m && h) || /\b(por sexo|ambos sexos por separado|relacion hombres|indice de masculinidad|razon de sexo|hombres y mujeres|mujeres y hombres)\b/.test(t)) return "Ambos";
    if (m) return "Mujeres";
    if (h) return "Hombres";
    if (/\b(ambos sexos|total de personas|sin distinguir sexo)\b/.test(t)) return "Total";
    return null;
  }
  function etiquetaQ(qs) {
    if (qs.length === 1 && qs[0] === 0) return "Todas las edades";
    const ini = 5 * (qs[0] - 1), last = qs[qs.length - 1];
    if (last === 16) return ini === 0 ? "Todas las edades (16 grupos)" : `${ini} años y más`;
    return `${ini} a ${5 * (last - 1) + 4} años`;
  }
  function quinqRango(a, b) {
    const sel = [];
    for (let i = 1; i <= 16; i++) {
      const s = 5 * (i - 1), e = i === 16 ? 200 : s + 4;
      if (s >= a && e <= b) sel.push(i);
    }
    if (!sel.length) for (let i = 1; i <= 16; i++) {
      const s = 5 * (i - 1), e = i === 16 ? 200 : s + 4;
      if (s <= b && e >= a) sel.push(i);
    }
    return sel;
  }
  function parseQuinq(t) {
    if (/\b(adult\w* mayor\w*|tercera edad|personas mayores|vejez|ancian\w*|mayores de 65|65 (y|o) mas)\b|65 ?\+/.test(t)) return { q: Q_MAYOR, lbl: "65 años y más" };
    if (/\b(ninos|ninas|ninez|infan\w*|menores de 15|0 a 14)\b/.test(t)) return { q: Q_JOVEN, lbl: "0 a 14 años" };
    if (/\b(edad (de trabajar|productiva|laboral|activa)|poblacion (activa|en edad de trabajar)|15 a 64)\b/.test(t)) return { q: Q_ACTIVA, lbl: "15 a 64 años" };
    if (/\b(jovenes|juventud)\b/.test(t)) return { q: [4, 5, 6], lbl: "15 a 29 años" };
    let m = t.match(/\b(?:de|entre)?\s*(\d{1,2})\s*(?:a|y|al)\s*(\d{1,2})\s*anos?\b/);
    if (m) { const q = quinqRango(+m[1], +m[2]); if (q.length) return { q, lbl: etiquetaQ(q) }; }
    m = t.match(/\b(\d{1,2})\s*anos?\s*(?:y|o)\s*mas\b/) || t.match(/\bmayores de (\d{1,2})( anos)?\b/);
    if (m) { const q = quinqRango(+m[1], 200); if (q.length) return { q, lbl: etiquetaQ(q) }; }
    if (/\b(todas las edades|toda la poblacion|poblacion total|edad total)\b/.test(t)) return { q: [0], lbl: "Todas las edades" };
    if (/\b(por edad|por grupos de edad|todos los grupos|todos los quinquenios)\b/.test(t)) return { q: Q_16, lbl: "Todas las edades (16 grupos)" };
    return null;
  }
  function parseTab(t) {
    if (/\b(piramide\w*|estructura (por|de) edad\w*|distribucion por edad|envejec\w*)\b/.test(t)) return "piramide";
    if (/\b(precis\w*|exact\w*|incertidumbre|coeficiente de variacion|cv|intervalo\w*|confiabilidad|error estandar|desviacion estandar)\b/.test(t)) return "precision";
    if (/\b(tabla|datos crudos|descarg\w*|exporta\w*|excel|csv|xlsx)\b/.test(t)) return "tabla";
    if (/\b(serie|grafica|evolucion|tendencia|historic\w*|linea de tiempo)\b/.test(t)) return "serie";
    return null;
  }

  // ------------------------------------------------------------------------
  // Cálculos sobre los datos del tablero
  // ------------------------------------------------------------------------
  function nombreLugar(l, corto) {
    if (!l || l.nac) return "Nacional (suma de entidades)";
    const m = A.MUN_BY_CLAVE.get(l.clave), e = A.ENT_BY_IDX[m.entIdx][1];
    if (m.cveMun === "000") return e;
    return corto ? m.nomMunRaw : `${m.nomMunRaw}, ${e}`;
  }
  function rango(l) {
    if (l.nac) return [A.META.anio_min, A.META.anio_max];
    const m = A.MUN_BY_CLAVE.get(l.clave); return [m.minAnio, m.maxAnio];
  }
  function est(l, qs, anio, sexo) {
    if (l.nac) {
      let pob = 0;
      for (const e of A.ENT_BY_IDX) {
        const m = A.MUN_BY_CLAVE.get(e[0] + "000");
        for (const q of qs) pob += A.leerRegistro(m, q, anio, sexo).pob;
      }
      return { pob };
    }
    const m = A.MUN_BY_CLAVE.get(l.clave);
    if (anio < m.minAnio || anio > m.maxAnio) return { fuera: true, pob: NaN };
    if (qs.length === 1) {
      const r = A.leerRegistro(m, qs[0], anio, sexo);
      return { pob: r.pob, inf: r.inf, sup: r.sup, cv: r.cv, sd: r.sd };
    }
    let pob = 0;
    for (const q of qs) pob += A.leerRegistro(m, q, anio, sexo).pob;
    return { pob };
  }
  const precision = cv => !Number.isFinite(cv) ? "" : cv < 15 ? "precisión alta" : cv < 30 ? "precisión moderada" : "precisión baja";

  // ------------------------------------------------------------------------
  // Control del tablero
  // ------------------------------------------------------------------------
  function resaltar(sel) {
    const el = typeof sel === "string" ? document.querySelector(sel) : sel;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.remove("asis-highlight"); void el.offsetWidth;
    el.classList.add("asis-highlight");
    setTimeout(() => el.classList.remove("asis-highlight"), 3600);
  }
  function aplicar(o) {
    const st = A.state;
    if (o.clave) {
      const m = A.MUN_BY_CLAVE.get(o.clave);
      st.entIdx = m.entIdx; st.munClave = o.clave;
      const e = A.ENT_BY_IDX[m.entIdx];
      const inp = $("entidad-input"); if (inp) inp.value = e[0] + " - " + e[1];
      A.syncMunicipioInput(); A.syncAnioPiramide();
    }
    if (o.sexo) {
      st.sexo = o.sexo;
      document.querySelectorAll("input[name=sexo]").forEach(r => { r.checked = r.value === o.sexo; });
    }
    if (o.q) { st.quinqIdx = [...o.q]; A.renderQuinqChips(); }
    if (o.anioIni != null || o.anioFin != null) {
      if (o.anioIni != null) st.anioIni = o.anioIni;
      if (o.anioFin != null) st.anioFin = o.anioFin;
      if (st.anioIni > st.anioFin) st.anioIni = st.anioFin;
      $("anio-ini").value = st.anioIni; $("anio-fin").value = st.anioFin;
    }
    if (o.desglosar != null) {
      st.desglosarHM = o.desglosar;
      const c = $("chk-desglosar-hm"); if (c) c.checked = o.desglosar;
      if (o.desglosar && st.tipoGraf !== "linea") {
        st.tipoGraf = "linea";
        document.querySelectorAll("input[name=tipo_graf]").forEach(r => { r.checked = r.value === "linea"; });
      }
    }
    if (o.anioPiramide) {
      const m = A.MUN_BY_CLAVE.get(st.munClave);
      if (o.anioPiramide >= m.minAnio && o.anioPiramide <= m.maxAnio) { st.anioPiramide = o.anioPiramide; $("anio-piramide").value = o.anioPiramide; }
    }
    const btn = o.tab && document.querySelector(`.tab-btn[data-tab="${o.tab}"]`);
    if (btn && o.tab !== st.tabActiva) btn.click(); else A.actualizarTodo();
    setTimeout(() => resaltar(o.resaltar || (o.tab ? "#pane-" + o.tab : ".kpi-grid")), 120);
  }

  // ------------------------------------------------------------------------
  // Interfaz de chat
  // ------------------------------------------------------------------------
  const ICON = {
    send: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11z"/></svg>',
    vol: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z"/></svg>'
  };
  const SUGERENCIAS = [
    "¿Cuántos habitantes tiene Jalisco en 2026?",
    "Pirámide de Oaxaca 2020",
    "Municipios más poblados de Nuevo León",
    "¿Cuánto creció Quintana Roo desde 2011?",
    "Compara Tijuana y Mexicali",
    "Adultos mayores en Yucatán",
    "Hombres y mujeres en Puebla",
    "¿Qué es el CV?",
    "Hazme un recorrido",
    "Descargar los datos en Excel"
  ];
  let UI = {}, vozOn = false, abierto = false;

  function avatarHTML(cls) {
    return CFG.avatarCara
      ? `<img class="${cls}" src="${CFG.avatarCara}" alt="">`
      : `<svg class="${cls}" viewBox="0 0 40 40"><circle cx="20" cy="20" r="20" fill="#003057"/><text x="20" y="26" font-size="16" text-anchor="middle" fill="#fff" font-family="Arial">${esc(CFG.nombre[0])}</text></svg>`;
  }

  function construirUI() {
    const root = document.createElement("div");
    root.id = "asis-root";
    root.innerHTML = `
      <div id="asis-teaser" role="button" tabindex="0">
        <button id="asis-teaser-x" aria-label="Cerrar aviso">×</button>
        ¡Hola! Soy <b>${esc(CFG.nombre)}</b>, ${esc(CFG.rol.charAt(0).toLowerCase() + CFG.rol.slice(1))}. ¿Te ayudo a encontrar la información de población?
      </div>
      <button id="asis-fab" aria-label="Abrir asistente virtual">${avatarHTML("")}<span class="asis-dot"></span></button>
      <section id="asis-panel" role="dialog" aria-label="Asistente virtual del INEGI">
        <div class="asis-head">
          ${avatarHTML("")}
          <div class="asis-head-txt"><strong>${esc(CFG.nombre)}</strong><span>${esc(CFG.rol)}</span><br><em>En línea · sin conexión a internet</em></div>
          <button class="asis-hbtn" id="asis-reset" title="Nueva conversación" aria-label="Nueva conversación">${ICON.reset}</button>
          <button class="asis-hbtn" id="asis-voz" title="Leer respuestas en voz alta" aria-label="Leer respuestas en voz alta" aria-pressed="false">${ICON.vol}</button>
          <button class="asis-hbtn" id="asis-close" title="Cerrar" aria-label="Cerrar asistente">${ICON.x}</button>
        </div>
        <div id="asis-msgs" aria-live="polite"></div>
        <div id="asis-chips"></div>
        <form id="asis-form" autocomplete="off">
          <button type="button" class="asis-ibtn sec" id="asis-mic" title="Dictar por voz" aria-label="Dictar por voz">${ICON.mic}</button>
          <input id="asis-input" type="text" placeholder="Escribe tu pregunta…" aria-label="Escribe tu pregunta">
          <button type="submit" class="asis-ibtn" title="Enviar" aria-label="Enviar">${ICON.send}</button>
        </form>
        <div class="asis-foot">Respuestas calculadas con los datos de este tablero · INEGI</div>
      </section>`;
    document.body.appendChild(root);
    UI = { root, msgs: $("asis-msgs"), chips: $("asis-chips"), input: $("asis-input"), teaser: $("asis-teaser") };

    $("asis-fab").addEventListener("click", abrir);
    UI.teaser.addEventListener("click", e => { if (e.target.id === "asis-teaser-x") { e.stopPropagation(); UI.teaser.classList.remove("show"); return; } abrir(); });
    $("asis-close").addEventListener("click", cerrar);
    $("asis-reset").addEventListener("click", () => { UI.msgs.innerHTML = ""; Object.assign(CTX, { lugar: null, sexo: "Total", q: { q: [0], lbl: "Todas las edades" }, anio: null, intent: null }); bienvenida(); });
    $("asis-voz").addEventListener("click", e => {
      vozOn = !vozOn; e.currentTarget.classList.toggle("on", vozOn); e.currentTarget.setAttribute("aria-pressed", vozOn);
      if (!vozOn && window.speechSynthesis) speechSynthesis.cancel();
    });
    $("asis-form").addEventListener("submit", e => {
      e.preventDefault();
      const v = UI.input.value.trim(); if (!v) return;
      UI.input.value = ""; enviar(v);
    });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && abierto) cerrar(); });
    initMic();
    setTimeout(() => { if (!abierto) UI.teaser.classList.add("show"); }, 2200);
    setTimeout(() => UI.teaser.classList.remove("show"), 14000);
  }

  function abrir() {
    abierto = true; UI.root.classList.add("asis-open"); UI.teaser.classList.remove("show");
    if (!UI.msgs.children.length) bienvenida();
    setTimeout(() => UI.input.focus(), 60);
  }
  function cerrar() { abierto = false; UI.root.classList.remove("asis-open"); if (window.speechSynthesis) speechSynthesis.cancel(); }

  function bienvenida() {
    const w = document.createElement("div");
    w.className = "asis-welcome";
    w.innerHTML = (CFG.avatarCuerpo ? `<img src="${CFG.avatarCuerpo}" alt="${esc(CFG.nombre)}">` : "") +
      `<h3>¡Hola! Soy ${esc(CFG.nombre)} 👋</h3><p>${esc(CFG.rol)}</p>`;
    UI.msgs.appendChild(w);
    bot(`<p>Estoy ${SOY} para ayudarte a <b>consultar la población 2011–2026</b> de cualquier entidad o municipio, por sexo y grupo de edad.</p>` +
        `<p>Pregúntame como se lo dirías a una persona; yo busco el dato y <b>muevo el tablero por ti</b>.</p>`,
      [{ t: "Hazme un recorrido", q: "Hazme un recorrido" }, { t: "¿Qué puedo preguntarte?", q: "ayuda" }]);
    chips(SUGERENCIAS);
  }

  function chips(list) {
    UI.chips.innerHTML = "";
    list.forEach(s => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "asis-chip"; b.textContent = s;
      b.addEventListener("click", () => enviar(s));
      UI.chips.appendChild(b);
    });
  }

  function fila(tipo, html) {
    const r = document.createElement("div");
    r.className = "asis-row " + tipo;
    r.innerHTML = (tipo === "bot" ? avatarHTML("asis-mini") : "") + `<div class="asis-bubble">${html}</div>`;
    UI.msgs.appendChild(r);
    UI.msgs.scrollTop = UI.msgs.scrollHeight;
    return r;
  }
  function user(txt) { fila("user", esc(txt)); }

  function bot(html, acciones) {
    const r = fila("bot", html);
    if (acciones && acciones.length) {
      const d = document.createElement("div");
      d.className = "asis-acts";
      acciones.forEach(a => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "asis-act"; b.textContent = a.t;
        b.addEventListener("click", () => { if (a.fn) a.fn(); else enviar(a.q, a.t); });
        d.appendChild(b);
      });
      r.querySelector(".asis-bubble").appendChild(d);
    }
    UI.msgs.scrollTop = UI.msgs.scrollHeight;
    if (vozOn) hablar(r.querySelector(".asis-bubble").innerText);
  }

  function enviar(texto, etiqueta) {
    user(etiqueta || texto);
    const t = fila("bot", '<span class="asis-typing"><i></i><i></i><i></i></span>');
    setTimeout(async () => {
      t.remove();
      try { await procesar(texto); }
      catch (err) { console.error(err); bot("<p>Ups, algo salió mal al consultar los datos. ¿Puedes intentarlo de otra forma?</p>"); }
    }, 380 + Math.random() * 300);
  }

  // ---------- Voz ----------
  function hablar(txt) {
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(txt.replace(/[•·]/g, ",").slice(0, 600));
    u.lang = "es-MX"; u.rate = 1.02;
    const voces = speechSynthesis.getVoices();
    const v = voces.find(v => /es-MX/i.test(v.lang)) || voces.find(v => /^es/i.test(v.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  function initMic() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const btn = $("asis-mic");
    if (!SR) { btn.style.display = "none"; return; }
    let rec = null;
    btn.addEventListener("click", () => {
      if (rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = "es-MX"; rec.interimResults = false;
      btn.classList.add("rec");
      rec.onresult = e => { const s = e.results[0][0].transcript; if (s) enviar(s); };
      rec.onerror = () => bot("<p>No pude usar el micrófono. Revisa los permisos del navegador (el dictado puede requerir internet).</p>");
      rec.onend = () => { btn.classList.remove("rec"); rec = null; };
      rec.start();
    });
  }

  // ------------------------------------------------------------------------
  // Recorrido guiado
  // ------------------------------------------------------------------------
  const TOUR = [
    { sel: "#sidebar", txt: "<b>1/5 · Filtros.</b> Aquí eliges el <b>sexo</b>, la <b>entidad</b>, el <b>municipio</b>, los <b>grupos de edad</b> y el <b>periodo</b>. Todo el tablero se actualiza al instante." },
    { sel: "#ctx-title", txt: "<b>2/5 · Contexto.</b> Este encabezado te recuerda qué estás viendo: lugar, sexo, edades y periodo." },
    { sel: ".kpi-grid", txt: "<b>3/5 · Indicadores clave.</b> Población del último año elegido, cambio en el periodo, precisión (CV) y composición por sexo." },
    { sel: ".tabs-nav", txt: "<b>4/5 · Pestañas.</b> <b>Serie temporal</b>, <b>Pirámide</b>, <b>Precisión</b> y <b>Tabla y descarga</b> (CSV o Excel)." },
    { sel: "#btn-inegi-font", txt: "<b>5/5 · Accesibilidad.</b> Con <b>+A</b> aumentas el tamaño del texto. Y recuerda: puedes preguntarme lo que quieras aquí abajo 😊" }
  ];
  function paso(i) {
    const s = TOUR[i];
    if (s.sel === "#sidebar") { const sb = $("sidebar"); if (sb) sb.classList.remove("collapsed"); }
    resaltar(s.sel);
    bot(`<p>${s.txt}</p>`, i < TOUR.length - 1
      ? [{ t: "Siguiente ›", fn: () => paso(i + 1) }, { t: "Terminar", fn: () => bot("<p>¡Listo! Pregúntame lo que necesites.</p>") }]
      : [{ t: "¿Qué puedo preguntarte?", q: "ayuda" }]);
  }

  // ------------------------------------------------------------------------
  // Motor de intenciones
  // ------------------------------------------------------------------------
  const RE = {
    saludo: /^(hola|holi|buen(os|as)? (dias|tardes|noches)|buenas|hey|que tal|saludos)\b/,
    ayuda: /\b(ayuda|que puedes hacer|que sabes|como funciona|como te uso|que te puedo preguntar|que puedo preguntar\w*|instrucciones|opciones)\b/,
    gracias: /\b(gracias|muy amable|excelente|perfecto|genial)\b/,
    tour: /\b(recorrido|tour|guiame|guia|ensename|como (uso|navego|se usa) (el|la|este|esta)|explicame (el|la|este|esta) (pagina|tablero|sitio))\b/,
    queEs: /\b(que es|que son|que significa\w*|significado|explica\w*|definicion|como se (interpreta|calcula|lee)|para que sirve\w*)\b/,
    filtros: /\b(filtros|panel lateral|menu lateral|barra lateral)\b/,
    letra: /\b(letra|texto|fuente) (mas )?(grande|chica|pequena)\b|\b(aumenta|agranda)\w* (la )?(letra|texto)\b|\bzoom\b/,
    reinicio: /\b(reinicia\w*|restablece\w*|limpia todo|empezar de nuevo|valores iniciales|desde cero)\b/,
    descarga: /\b(descarg\w*|exporta\w*|bajar (los )?datos)\b|\b(excel|csv|xlsx)\b/,
    ranking: /\b(mas|menos) (poblad\w*|habitantes|gente|grandes?|chic\w*|pequen\w*)\b|\b(mayor|menor) (poblacion|numero de habitantes)\b|\branking\b|\btop\b|\bprincipales\b/,
    compara: /\b(compar\w*|versus|vs|contra|diferencia entre|frente a)\b/,
    crece: /\b(crec\w*|aument\w*|disminu\w*|decrec\w*|cambi\w*|variacion|tasa|evolucion|increment\w*|redujo|reduccion|perdio|gano)\b/,
    valor: /\b(cuant\w*|poblacion|habitantes|personas|gente|viven|residentes|numero de)\b/
  };

  async function procesar(texto) {
    const t = norm(texto);
    if (!t) return;
    const nPal = t.split(" ").length;

    if (RE.saludo.test(t) && nPal <= 4) return bot(`<p>¡Hola! 😊 ¿Qué lugar te interesa consultar? Puedes decirme una entidad, un municipio o su clave de 5 dígitos.</p>`);
    if (RE.gracias.test(t) && nPal <= 5) return bot("<p>¡Con mucho gusto! Aquí sigo por si necesitas otro dato. 🙌</p>");
    if (RE.tour.test(t)) return paso(0);
    if (RE.ayuda.test(t)) return ayuda();

    const lugares = buscarLugares(t);
    const anios = parseAnios(t);
    const sexo = parseSexo(t);
    const q = parseQuinq(t);
    const tab = parseTab(t);

    // Conceptos ("¿qué es el CV?")
    if (RE.queEs.test(t) && !lugares.length) {
      for (const k in KB) if (KB[k].re.test(t)) {
        const kb = KB[k];
        return bot(kb.txt, kb.tab ? [{ t: "Ver en el tablero", fn: () => { aplicar({ tab: kb.tab }); bot("<p>Listo, abrí la pestaña correspondiente. 👉</p>"); } }] : null);
      }
    }
    // Acciones de interfaz
    if (RE.reinicio.test(t)) {
      aplicar({ clave: "01000", sexo: "Total", q: [0], anioIni: A.META.anio_min, anioFin: A.META.anio_max, tab: "serie", desglosar: false });
      Object.assign(CTX, { lugar: null, sexo: "Total", q: { q: [0], lbl: "Todas las edades" }, anio: null, intent: null });
      return bot("<p>Restablecí el tablero a sus valores iniciales.</p>");
    }
    if (RE.filtros.test(t) && !lugares.length) {
      const sb = $("sidebar"); const ocultar = /\b(oculta|cierra|esconde|quita)\w*/.test(t);
      if (sb) { sb.classList.toggle("collapsed", ocultar); if (!ocultar) resaltar(sb); }
      return bot(ocultar ? "<p>Oculté el panel de filtros para darte más espacio.</p>" : "<p>Aquí está el panel de <b>Filtros</b>: sexo, entidad, municipio, grupos de edad y periodo.</p>");
    }
    if (RE.letra.test(t)) { $("btn-inegi-font").click(); resaltar("#btn-inegi-font"); return bot("<p>Cambié el tamaño del texto. Cada clic en <b>+A</b> lo aumenta; al tercero regresa al tamaño normal.</p>"); }

    // Años fuera de rango
    const malos = anios.filter(y => y < A.META.anio_min || y > A.META.anio_max);
    if (malos.length) return bot(`<p>Solo tengo estimaciones de <b>${A.META.anio_min} a ${A.META.anio_max}</b>. ¿Quieres que te muestre ${A.META.anio_max}?</p>`,
      [{ t: `Sí, ${A.META.anio_max}`, q: texto.replace(/\b(19|20)\d{2}\b/g, "") + " " + A.META.anio_max }]);

    // Municipio ambiguo
    const amb = lugares.find(l => l.ambiguo);
    if (amb) {
      const ops = amb.ambiguo.slice(0, 12).map(c => ({ t: `${A.MUN_BY_CLAVE.get(c).nomMunRaw} (${A.ENT_BY_IDX[entIdxDe(c)][1]})`, q: `${texto} ${c}` }));
      return bot(`<p>Encontré <b>${amb.ambiguo.length}</b> municipios con ese nombre. ¿Cuál te interesa?</p>`, ops);
    }

    // Contexto conversacional
    const esSeguimiento = /^(y|tambien|ahora|entonces)\b/.test(t) || /\b(ese|esa|mismo|misma|ahi|alli)\b/.test(t);
    const lugarCtx = CTX.lugar || { clave: A.state.munClave };
    const L = lugares.length ? lugares[0] : lugarCtx;
    const S = sexo || (esSeguimiento ? CTX.sexo : "Total") || "Total";
    const Q = q || (esSeguimiento ? CTX.q : { q: [0], lbl: "Todas las edades" });
    const usarCtxAnio = esSeguimiento || (!lugares.length && anios.length === 0 && (!!sexo || !!q));
    const nuevoSinPalabras = !RE.ranking.test(t) && !RE.compara.test(t) && !RE.crece.test(t) && !tab && !RE.valor.test(t) && !RE.descarga.test(t);

    let intent = null;
    if (RE.descarga.test(t)) intent = "descarga";
    else if (RE.ranking.test(t)) intent = "ranking";
    else if (lugares.length >= 2 && (RE.compara.test(t) || / y | con /.test(" " + t + " "))) intent = "compara";
    else if (sexo === "Ambos") intent = "sexo";
    else if (RE.crece.test(t) && tab !== "piramide") intent = "crece";
    else if (tab === "piramide") intent = "piramide";
    else if (tab === "precision") intent = "precision";
    else if (tab === "tabla") intent = "tabla";
    else if (tab === "serie" && !lugares.length && !anios.length) intent = "serie";
    else if (lugares.length || anios.length || sexo || q || RE.valor.test(t)) {
      intent = (nuevoSinPalabras && !q && !sexo && esSeguimiento && CTX.intent && ["crece", "piramide", "precision", "sexo"].includes(CTX.intent)) ? CTX.intent : "valor";
    }

    if (!intent) return noEntendi(texto);

    // Actualiza contexto
    if (lugares.length) CTX.lugar = lugares[0];
    if (sexo && sexo !== "Ambos") CTX.sexo = sexo;
    else if (!esSeguimiento) CTX.sexo = "Total";
    if (q) CTX.q = q;
    else if (!esSeguimiento) CTX.q = { q: [0], lbl: "Todas las edades" };
    CTX.intent = intent;

    switch (intent) {
      case "descarga": return descargar(t);
      case "ranking": return ranking(t, lugares, anios, S === "Ambos" ? "Total" : S, Q, usarCtxAnio);
      case "compara": return comparar(lugares, anios, S === "Ambos" ? "Total" : S, Q, usarCtxAnio);
      case "sexo": return porSexo(L, anios, Q, usarCtxAnio);
      case "crece": return crecimiento(L, anios, S === "Ambos" ? "Total" : S, Q);
      case "piramide": return piramide(L, anios, usarCtxAnio);
      case "precision": return precisionResp(L, anios, S === "Ambos" ? "Total" : S, Q, usarCtxAnio);
      case "tabla": aplicar({ tab: "tabla" }); return bot("<p>Abrí <b>Tabla y descarga</b>. Puedes buscar, ordenar por columna y descargar la selección en <b>CSV</b> o <b>Excel</b>.</p>",
        [{ t: "Descargar Excel", q: "descargar excel" }, { t: "Descargar CSV", q: "descargar csv" }]);
      case "serie": aplicar({ tab: "serie" }); return bot("<p>Abrí la <b>Serie temporal</b>. Si eliges <i>Total</i> en sexo, puedes activar el comparativo Hombres vs Mujeres.</p>");
      default: return valor(L, anios, S === "Ambos" ? "Total" : S, Q, usarCtxAnio);
    }
  }

  function ayuda() {
    bot("<p>Puedo ayudarte con:</p><ul>" +
      "<li>📊 <b>Datos</b>: “¿Cuántas mujeres hay en Mérida en 2020?”</li>" +
      "<li>📈 <b>Cambios</b>: “¿Cuánto creció Querétaro de 2015 a 2025?”</li>" +
      "<li>⚖️ <b>Comparaciones</b>: “Compara Puebla, Tlaxcala y Morelos”</li>" +
      "<li>🏆 <b>Rankings</b>: “Los 10 municipios más poblados de Jalisco”</li>" +
      "<li>👵 <b>Grupos de edad</b>: “Adultos mayores en CDMX”, “de 20 a 24 años”</li>" +
      "<li>🔺 <b>Pirámide</b>: “Pirámide de Chiapas 2015”</li>" +
      "<li>🎯 <b>Precisión</b>: “¿Qué tan preciso es el dato de Tulum?”</li>" +
      "<li>🧭 <b>Navegar</b>: “Ir a la tabla”, “Descargar Excel”, “Hazme un recorrido”</li>" +
      "<li>📚 <b>Conceptos</b>: “¿Qué es el CV?”, “¿Qué es un intervalo de confianza?”</li></ul>" +
      "<p><small>Después puedes seguir con preguntas cortas como “¿y en 2015?” o “¿y las mujeres?”.</small></p>");
  }

  function noEntendi(texto) {
    if (typeof CFG.respaldoLLM === "function") {
      return Promise.resolve(CFG.respaldoLLM(texto, { CTX, state: A.state })).then(html => bot(html || "<p>No encontré una respuesta.</p>"));
    }
    bot(`<p>Mmm, no estoy ${SEGUR} de haber entendido. 🤔 Intenta mencionar un <b>lugar</b>, un <b>año</b> o lo que quieres ver. Por ejemplo:</p>`,
      [{ t: "Población de Sonora en 2024", q: "Población de Sonora en 2024" },
       { t: "Pirámide de Guanajuato", q: "Pirámide de Guanajuato" },
       { t: "¿Qué puedo preguntarte?", q: "ayuda" }]);
  }

  // ---------- Respuestas ----------
  function anioDe(l, anios, usarCtx) {
    const [a0, a1] = rango(l);
    let y = anios.length ? anios[anios.length - 1] : ((usarCtx && CTX.anio) ? CTX.anio : A.META.anio_max);
    CTX.anio = y;
    return { y: Math.min(Math.max(y, a0), a1), ajustado: y < a0 || y > a1, a0, a1 };
  }
  const avisoNac = "<p><small>ℹ️ El tablero muestra entidades y municipios; el total nacional lo calculé sumando las 32 entidades (sin intervalo de confianza).</small></p>";
  const avisoRango = (l, a0) => `<p><small>ℹ️ ${esc(nombreLugar(l))} tiene datos desde <b>${a0}</b> (municipio de creación reciente).</small></p>`;

  function valor(l, anios, sexo, Q, usarCtx) {
    const { y, ajustado, a0 } = anioDe(l, anios, usarCtx);
    const r = est(l, Q.q, y, sexo);
    let html = `<p><span class="asis-tag">${esc(nombreLugar(l))}</span><span class="asis-tag">${y}</span><span class="asis-tag">${esc(sexo === "Total" ? "Ambos sexos" : sexo)}</span><span class="asis-tag">${esc(Q.lbl)}</span></p>`;
    html += `<span class="asis-big">${fmt(r.pob)} personas</span>`;
    if (Number.isFinite(r.inf)) html += `<p><small>IC 90 %: ${fmt(r.inf)} – ${fmt(r.sup)} · CV ${f1(r.cv)} % (${precision(r.cv)})</small></p>`;
    if (sexo === "Total") {
      const m = est(l, Q.q, y, "Mujeres").pob, h = est(l, Q.q, y, "Hombres").pob;
      if (Number.isFinite(m) && Number.isFinite(h) && m + h > 0) html += `<p>👩 Mujeres: <b>${fmt(m)}</b> (${f1(100 * m / (m + h))} %) · 👨 Hombres: <b>${fmt(h)}</b></p>`;
    }
    if (!(Q.q.length === 1 && Q.q[0] === 0)) {
      const tot = est(l, [0], y, sexo).pob;
      if (tot > 0) html += `<p>Representa el <b>${f1(100 * r.pob / tot)} %</b> de la población total del lugar.</p>`;
    }
    if (ajustado) html += avisoRango(l, a0);
    if (l.nac) html += avisoNac;
    else {
      aplicar({ clave: l.clave, sexo, q: Q.q, anioFin: y });
      html += "<p><small>✅ Actualicé el tablero con esta selección.</small></p>";
    }
    const acts = [
      { t: "Ver su evolución", q: `crecimiento ${nombreLugar(l)}` },
      { t: "Ver pirámide", q: `piramide ${nombreLugar(l)} ${y}` },
      { t: "Hombres y mujeres", q: `hombres y mujeres ${nombreLugar(l)} ${y}` }
    ];
    if (l.altMun) acts.push({ t: `Ver el municipio ${A.MUN_BY_CLAVE.get(l.altMun).nomMunRaw}`, q: `${l.altMun} ${y}` });
    bot(html, l.nac ? acts.slice(0, 1) : acts);
  }

  function crecimiento(l, anios, sexo, Q) {
    const [a0, a1] = rango(l);
    let i = anios.length >= 2 ? Math.min(...anios) : anios.length === 1 ? anios[0] : a0;
    let f = anios.length >= 2 ? Math.max(...anios) : a1;
    i = Math.max(i, a0); f = Math.min(f, a1);
    if (i >= f) { i = a0; f = a1; }
    const pi = est(l, Q.q, i, sexo).pob, pf = est(l, Q.q, f, sexo).pob;
    const abs = pf - pi, rel = pi > 0 ? 100 * abs / pi : NaN, tmac = (pi > 0 && pf > 0) ? 100 * (Math.pow(pf / pi, 1 / (f - i)) - 1) : NaN;
    const verbo = abs >= 0 ? "aumentó" : "disminuyó";
    let html = `<p><span class="asis-tag">${esc(nombreLugar(l))}</span><span class="asis-tag">${i}–${f}</span><span class="asis-tag">${esc(sexo === "Total" ? "Ambos sexos" : sexo)}</span><span class="asis-tag">${esc(Q.lbl)}</span></p>`;
    html += `<p>La población ${verbo} de <b>${fmt(pi)}</b> a <b>${fmt(pf)}</b> personas.</p>`;
    html += `<table class="asis-tbl"><tr><td>Cambio absoluto</td><td class="n"><b>${abs >= 0 ? "+" : "−"}${fmt(Math.abs(abs))}</b></td></tr>` +
            `<tr><td>Cambio relativo</td><td class="n"><b>${pct(rel)}</b></td></tr>` +
            `<tr><td>Tasa media anual (TMAC)</td><td class="n"><b>${pct(tmac)}</b></td></tr></table>`;
    if (l.nac) html += avisoNac;
    else { aplicar({ clave: l.clave, sexo, q: Q.q, anioIni: i, anioFin: f, tab: "serie" }); html += "<p><small>✅ Te muestro la serie temporal en el tablero.</small></p>"; }
    bot(html, [{ t: "¿Qué es la TMAC?", q: "que es la tmac" }, { t: "Ver por sexo", q: `hombres y mujeres ${nombreLugar(l)} ${f}` }]);
  }

  function comparar(lugares, anios, sexo, Q, usarCtx) {
    const ls = lugares.filter(l => l.clave || l.nac).slice(0, 6);
    const y = anios.length ? anios[anios.length - 1] : ((usarCtx && CTX.anio) ? CTX.anio : A.META.anio_max);
    CTX.anio = y;
    const filas = ls.map(l => ({ l, r: est(l, Q.q, y, sexo) })).filter(x => Number.isFinite(x.r.pob)).sort((a, b) => b.r.pob - a.r.pob);
    if (!filas.length) return bot("<p>No encontré datos para ese año en los lugares indicados.</p>");
    const max = filas[0].r.pob;
    let html = `<p><span class="asis-tag">${y}</span><span class="asis-tag">${esc(sexo === "Total" ? "Ambos sexos" : sexo)}</span><span class="asis-tag">${esc(Q.lbl)}</span></p><table class="asis-tbl"><tr><th>Lugar</th><th class="n">Población</th></tr>`;
    for (const x of filas) html += `<tr><td>${esc(nombreLugar(x.l, true))}<div class="asis-bar" style="width:${Math.max(2, 100 * x.r.pob / max)}%"></div></td><td class="n">${fmt(x.r.pob)}</td></tr>`;
    html += "</table>";
    if (filas.length >= 2) {
      const a = filas[0], b = filas[1];
      html += `<p><b>${esc(nombreLugar(a.l, true))}</b> tiene <b>${fmt(a.r.pob - b.r.pob)}</b> personas más que ${esc(nombreLugar(b.l, true))} (${f1(a.r.pob / b.r.pob)} veces).</p>`;
    }
    const primero = filas.find(x => !x.l.nac);
    if (primero) { aplicar({ clave: primero.l.clave, sexo, q: Q.q, anioFin: y }); html += `<p><small>✅ En el tablero dejé seleccionado ${esc(nombreLugar(primero.l, true))}.</small></p>`; }
    bot(html, filas.filter(x => !x.l.nac).map(x => ({ t: `Ver ${nombreLugar(x.l, true)}`, q: `${x.l.clave} ${y}` })));
  }

  function porSexo(l, anios, Q, usarCtx) {
    const { y, ajustado, a0 } = anioDe(l, anios, usarCtx);
    const m = est(l, Q.q, y, "Mujeres").pob, h = est(l, Q.q, y, "Hombres").pob;
    const tot = m + h, im = m > 0 ? 100 * h / m : NaN;
    let html = `<p><span class="asis-tag">${esc(nombreLugar(l))}</span><span class="asis-tag">${y}</span><span class="asis-tag">${esc(Q.lbl)}</span></p>` +
      `<table class="asis-tbl"><tr><td>👩 Mujeres</td><td class="n"><b>${fmt(m)}</b></td><td class="n">${tot > 0 ? f1(100 * m / tot) + " %" : "—"}</td></tr>` +
      `<tr><td>👨 Hombres</td><td class="n"><b>${fmt(h)}</b></td><td class="n">${tot > 0 ? f1(100 * h / tot) + " %" : "—"}</td></tr></table>` +
      `<p>Hay <b>${f1(im)} hombres por cada 100 mujeres</b> (índice de masculinidad).</p>`;
    if (ajustado) html += avisoRango(l, a0);
    if (l.nac) html += avisoNac;
    else { aplicar({ clave: l.clave, sexo: "Total", q: Q.q, anioFin: y, tab: "serie", desglosar: true }); html += "<p><small>✅ Activé el comparativo Hombres vs Mujeres en la serie temporal.</small></p>"; }
    bot(html, l.nac ? null : [{ t: "Ver pirámide", q: `piramide ${nombreLugar(l)} ${y}` }]);
  }

  function piramide(l, anios, usarCtx) {
    if (l.nac) return bot("<p>La pirámide del tablero se muestra por entidad o municipio. ¿De qué lugar quieres verla?</p>");
    const { y, ajustado, a0 } = anioDe(l, anios, usarCtx);
    const g = qs => est(l, qs, y, "Total").pob;
    const j = g(Q_JOVEN), a = g(Q_ACTIVA), m = g(Q_MAYOR), tot = j + a + m;
    let html = `<p><span class="asis-tag">${esc(nombreLugar(l))}</span><span class="asis-tag">${y}</span></p>` +
      `<table class="asis-tbl"><tr><th>Grupo</th><th class="n">Personas</th><th class="n">%</th></tr>` +
      `<tr><td>0 a 14 años</td><td class="n">${fmt(j)}</td><td class="n">${tot > 0 ? f1(100 * j / tot) : "—"}</td></tr>` +
      `<tr><td>15 a 64 años</td><td class="n">${fmt(a)}</td><td class="n">${tot > 0 ? f1(100 * a / tot) : "—"}</td></tr>` +
      `<tr><td>65 años y más</td><td class="n">${fmt(m)}</td><td class="n">${tot > 0 ? f1(100 * m / tot) : "—"}</td></tr></table>` +
      `<p>Índice de envejecimiento: <b>${j > 0 ? f1(100 * m / j) : "—"}</b> personas mayores por cada 100 niñas y niños.<br>Razón de dependencia: <b>${a > 0 ? f1(100 * (j + m) / a) : "—"}</b> por cada 100 en edad de trabajar.</p>`;
    if (ajustado) html += avisoRango(l, a0);
    aplicar({ clave: l.clave, tab: "piramide", anioPiramide: y });
    html += "<p><small>✅ Abrí la pirámide en el tablero.</small></p>";
    bot(html, [{ t: "¿Cómo leo una pirámide?", q: "que es una piramide" }, { t: "Adultos mayores", q: `adultos mayores ${nombreLugar(l)} ${y}` }]);
  }

  function precisionResp(l, anios, sexo, Q, usarCtx) {
    if (l.nac) return bot("<p>La precisión se muestra por entidad o municipio. ¿De qué lugar te interesa?</p>");
    const { y } = anioDe(l, anios, usarCtx);
    const qs = Q.q.length === 1 ? Q.q : [0];
    const r = est(l, qs, y, sexo);
    let html = `<p><span class="asis-tag">${esc(nombreLugar(l))}</span><span class="asis-tag">${y}</span><span class="asis-tag">${esc(sexo === "Total" ? "Ambos sexos" : sexo)}</span><span class="asis-tag">${esc(etiquetaQ(qs))}</span></p>` +
      `<table class="asis-tbl"><tr><td>Estimación</td><td class="n"><b>${fmt(r.pob)}</b></td></tr>` +
      `<tr><td>Desviación estándar</td><td class="n">${fmt(r.sd)}</td></tr>` +
      `<tr><td>Coeficiente de variación</td><td class="n"><b>${f1(r.cv)} %</b></td></tr>` +
      `<tr><td>IC 90 %</td><td class="n">${fmt(r.inf)} – ${fmt(r.sup)}</td></tr></table>` +
      `<p>Es una estimación de <b>${precision(r.cv)}</b>.</p>`;
    aplicar({ clave: l.clave, sexo, q: Q.q, anioFin: y, tab: "precision" });
    bot(html, [{ t: "¿Qué es el CV?", q: "que es el cv" }, { t: "¿Qué es el intervalo?", q: "que es un intervalo de confianza" }]);
  }

  function ranking(t, lugares, anios, sexo, Q, usarCtx) {
    const y = anios.length ? anios[anios.length - 1] : ((usarCtx && CTX.anio) ? CTX.anio : A.META.anio_max);
    CTX.anio = y;
    const asc = /\b(menos|menor|chic\w*|pequen\w*)\b/.test(t);
    let n = 5; const mn = t.match(/\b(?:top\s*)?(\d{1,2})\s*(municipios|entidades|estados|lugares|alcaldias)?\b/);
    if (mn && +mn[1] >= 2 && +mn[1] <= 30 && (mn[2] || /top/.test(mn[0]))) n = +mn[1];
    const ent = lugares.find(l => l.esEnt);
    const porMun = !!ent || /\b(municipio\w*|alcaldia\w*)\b/.test(t);
    let univ = [];
    if (porMun) {
      const ents = ent ? [ent.entIdx] : A.ENT_BY_IDX.map((_, i) => i);
      for (const ei of ents) for (const m of A.MUN_BY_ENT[ei]) if (m.cveMun !== "000" && y >= m.minAnio && y <= m.maxAnio) univ.push({ clave: m.clave });
    } else univ = A.ENT_BY_IDX.map((e) => ({ clave: e[0] + "000" }));
    const filas = univ.map(l => ({ l, p: est(l, Q.q, y, sexo).pob })).filter(x => Number.isFinite(x.p)).sort((a, b) => asc ? a.p - b.p : b.p - a.p).slice(0, n);
    const ambito = porMun ? (ent ? `municipios de ${A.ENT_BY_IDX[ent.entIdx][1]}` : "municipios del país") : "entidades";
    const max = Math.max(...filas.map(x => x.p));
    let html = `<p>Los <b>${filas.length} ${ambito}</b> ${asc ? "menos" : "más"} poblados en <b>${y}</b>${sexo !== "Total" ? " (" + sexo.toLowerCase() + ")" : ""}${Q.q[0] !== 0 ? ", " + esc(Q.lbl) : ""}:</p><table class="asis-tbl">`;
    filas.forEach((x, i) => { html += `<tr><td>${i + 1}. ${esc(nombreLugar(x.l, porMun && !!ent))}<div class="asis-bar" style="width:${Math.max(2, 100 * x.p / max)}%"></div></td><td class="n">${fmt(x.p)}</td></tr>`; });
    html += "</table>";
    bot(html, filas.slice(0, 3).map(x => ({ t: `Ver ${nombreLugar(x.l, true)}`, q: `${x.l.clave} ${y}` })));
  }

  function descargar(t) {
    aplicar({ tab: "tabla" });
    const xlsx = /\b(excel|xlsx)\b/.test(t), csv = /\bcsv\b/.test(t);
    if (!xlsx && !csv) return bot("<p>Abrí <b>Tabla y descarga</b>. ¿En qué formato quieres los datos de la selección actual?</p>",
      [{ t: "Excel (.xlsx)", q: "descargar excel" }, { t: "CSV", q: "descargar csv" }]);
    setTimeout(() => { const b = $(xlsx ? "btn-xlsx" : "btn-csv"); if (b) { resaltar(b); b.click(); } }, 350);
    bot(`<p>Descargando la selección actual en <b>${xlsx ? "Excel" : "CSV"}</b>… 📥</p><p><small>Contiene: ${esc(document.getElementById("ctx-title")?.textContent || "selección actual")}.</small></p>`);
  }

  // ------------------------------------------------------------------------
  // Arranque: espera a que el tablero termine de decodificar los datos
  // ------------------------------------------------------------------------
  function esperar() {
    if (window.PobApp && window.PobApp.isReady()) {
      A = window.PobApp;
      construirIndices();
      construirUI();
      window.Asistente = { enviar, procesar, abrir, buscarLugares: t => buscarLugares(norm(t)) };  // útil para pruebas
      return;
    }
    setTimeout(esperar, 250);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", esperar);
  else esperar();
})();
