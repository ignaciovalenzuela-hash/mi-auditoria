(async function(){
/* 👇 TODOS TUS IDs CARGADOS 👇 */
const ids=[55853, 55901, 55933, 55854, 55902, 55934, 55855, 55903, 55935, 55856, 55904, 55936, 55857, 55905, 55937, 55858, 55906, 55938, 55980, 55859, 55907, 55939, 55960, 55981, 55860, 55908, 55940, 55961, 55982, 55861, 55909, 55941, 55962, 55983, 55862];
const coloresPastel=['#ffffff', '#f8fafc'];
const UMBRAL_INACTIVIDAD_ESTUDIANTE = 7; // Días sin ingreso para alerta de retención
const UMBRAL_NOTA_BAJA = 4.5;            // Nota igual o inferior para alerta de retención
const PLAZO_DOCENTE_DIAS = 7;            // Plazo máximo de ingreso de notas: 1 semana
const STORAGE_KEY_CORREOS = 'revisor_ecampus_historial_correos_v1';

// Estado global en memoria
window.__DATOS_AUDITORIA__ = [];
window.__MODAL_RET_ACTUAL__ = null;
window.__RENDER_RET_GLOBAL__ = null;

// 🛑 RESGUARDO DE RED
const esperar = ms => new Promise(res => setTimeout(res, ms));

async function fetchSeguro(url, maxReintentos = 3) {
    for (let i = 0; i < maxReintentos; i++) {
        try {
            let controller = new AbortController();
            let timeout = setTimeout(() => controller.abort(), 12000);
            let r = await fetch(url, { signal: controller.signal });
            clearTimeout(timeout);

            if (r.ok) return r;
            if (r.status === 429) await esperar(3000);
        } catch (error) {
            if (i === maxReintentos - 1) return { ok: false, statusText: "Error de red" };
            await esperar(600 * (i + 1));
        }
    }
    return { ok: false };
}

function escHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function mostrarToast(mensaje) {
    let prev = document.getElementById('revisor-toast');
    if (prev) prev.remove();
    let toast = document.createElement('div');
    toast.id = 'revisor-toast';
    toast.textContent = mensaje;
    toast.style = "position:fixed;bottom:20px;right:20px;background:#2c3e50;color:white;padding:12px 18px;border-radius:8px;font-family:sans-serif;font-size:13px;font-weight:bold;box-shadow:0 6px 20px rgba(0,0,0,0.25);z-index:200000;";
    document.body.appendChild(toast);
    setTimeout(() => { if (toast) toast.remove(); }, 3200);
}

function normalizarTexto(t){
    return t ? t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g," ").replace(/\s+/g," ").trim() : "";
}

function formatearNotaCL(num) {
    if (num === null || num === undefined || isNaN(num)) return "-";
    return Number(num).toFixed(1).replace('.', ',');
}

// =========================================================================
// 📅 UTILIDADES DE FECHA SEGURAS (SIN DESFASE POR CAMBIO DE HORA)
// =========================================================================

const MESES_LARGO = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MAPA_MESES = {
    enero: 0, ene: 0,
    febrero: 1, feb: 1,
    marzo: 2, mar: 2,
    abril: 3, abr: 3,
    mayo: 4, may: 4,
    junio: 5, jun: 5,
    julio: 6, jul: 6,
    agosto: 7, ago: 7,
    septiembre: 8, setiembre: 8, sep: 8, sept: 8, set: 8,
    octubre: 9, oct: 9,
    noviembre: 10, nov: 10,
    diciembre: 11, dic: 11
};
const REGEX_MESES = "(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|sept|ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)";

function inicioDeDia(dateObj) {
    if (!dateObj || isNaN(dateObj.getTime())) return null;
    return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), 0, 0, 0, 0);
}

function finDeDia(dateObj) {
    if (!dateObj || isNaN(dateObj.getTime())) return null;
    return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), 23, 59, 59, 999);
}

function sumarDias(dateObj, dias, alFinalDelDia = false) {
    if (!dateObj || isNaN(dateObj.getTime())) return null;
    return alFinalDelDia
        ? new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate() + dias, 23, 59, 59, 999)
        : new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate() + dias, 0, 0, 0, 0);
}

function diffDiasCalendario(fechaA, fechaB) {
    if (!fechaA || !fechaB) return 0;
    let utcA = Date.UTC(fechaA.getFullYear(), fechaA.getMonth(), fechaA.getDate());
    let utcB = Date.UTC(fechaB.getFullYear(), fechaB.getMonth(), fechaB.getDate());
    return Math.round((utcA - utcB) / 86400000);
}

function formatearFechaCorta(dateObj) {
    if (!dateObj || isNaN(dateObj.getTime())) return "";
    let d = String(dateObj.getDate()).padStart(2, '0');
    let m = String(dateObj.getMonth() + 1).padStart(2, '0');
    let y = dateObj.getFullYear();
    return `${d}/${m}/${y}`;
}

function formatearFechaHora(isoStr) {
    if (!isoStr) return "";
    let dt = new Date(isoStr);
    if (isNaN(dt.getTime())) return "";
    let d = String(dt.getDate()).padStart(2, '0');
    let m = String(dt.getMonth() + 1).padStart(2, '0');
    let hh = String(dt.getHours()).padStart(2, '0');
    let mm = String(dt.getMinutes()).padStart(2, '0');
    return `${d}/${m} ${hh}:${mm}`;
}

// Extrae una fecha válida de cualquier texto en español (solo coincide con meses reales o dd/mm)
function extraerInfoFecha(texto, anioDefecto = null) {
    if (!texto || /cierre del curso|no especificada/i.test(texto)) return null;
    let t = texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    let anioBase = anioDefecto || new Date().getFullYear();

    // 1. Formato textual: "18 de agosto de 2026", "18 agosto 2026", "18 ago"
    let reTxt = new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+)?(${REGEX_MESES})\\.?(?:\\s*(?:de\\s+|del\\s+)?(20\\d{2}))?\\b`, 'i');
    let matchTxt = t.match(reTxt);
    if (matchTxt) {
        let dia = parseInt(matchTxt[1], 10);
        let mesIdx = MAPA_MESES[matchTxt[2].toLowerCase()];
        if (mesIdx !== undefined && dia >= 1 && dia <= 31) {
            let tieneAnio = !!matchTxt[3];
            let anio = tieneAnio ? parseInt(matchTxt[3], 10) : anioBase;
            return { fecha: new Date(anio, mesIdx, dia, 0, 0, 0, 0), tieneAnio, textoLimpio: `${dia} de ${MESES_LARGO[mesIdx]}${tieneAnio ? ' de ' + anio : ''}` };
        }
    }

    // 2. Formato numérico: "18/08/2026", "18-08-26", "18/08"
    let matchNum = t.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/);
    if (matchNum) {
        let dia = parseInt(matchNum[1], 10);
        let mes = parseInt(matchNum[2], 10) - 1;
        if (mes >= 0 && mes <= 11 && dia >= 1 && dia <= 31) {
            let tieneAnio = !!matchNum[3];
            let anio = tieneAnio
                ? (matchNum[3].length === 2 ? 2000 + parseInt(matchNum[3], 10) : parseInt(matchNum[3], 10))
                : anioBase;
            return { fecha: new Date(anio, mes, dia, 0, 0, 0, 0), tieneAnio, textoLimpio: `${dia} de ${MESES_LARGO[mes]}${tieneAnio ? ' de ' + anio : ''}` };
        }
    }

    return null;
}

// Extrae rango de fechas si una unidad dice "Del 18 al 31 de agosto" o "18/08 al 31/08" o "18 de agosto al 2 de septiembre"
function extraerRangoFechasTexto(texto) {
    if (!texto) return { inicio: null, termino: null };
    let t = texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, ' ');

    // Caso 1: "del 18 al 31 de agosto (de 2026)"
    let reMismoMes = new RegExp(`\\b(?:del?\\s+)?(\\d{1,2})\\s*(?:al|a|hasta|\\-|–)\\s*(\\d{1,2})\\s*(?:de\\s+)?(${REGEX_MESES})\\.?(?:\\s*(?:de\\s+|del\\s+)?(20\\d{2}))?\\b`, 'i');
    let m1 = t.match(reMismoMes);
    if (m1) {
        let d1 = parseInt(m1[1], 10), d2 = parseInt(m1[2], 10);
        let mesStr = m1[3], anioStr = m1[4] ? ` de ${m1[4]}` : '';
        if (d1 >= 1 && d1 <= 31 && d2 >= 1 && d2 <= 31) {
            return {
                inicio: `${d1} de ${mesStr}${anioStr}`,
                termino: `${d2} de ${mesStr}${anioStr}`
            };
        }
    }

    // Caso 2: dos fechas separadas por "al", "hasta", "-", "–"
    let reDosFechas = new RegExp(`(\\d{1,2}\\s*(?:de\\s+)?${REGEX_MESES}\\.?(?:\\s*(?:de\\s+)?20\\d{2})?|\\d{1,2}[\\/\\-]\\d{1,2}(?:[\\/\\-]\\d{2,4})?)\\s*(?:al|a\\b|hasta|\\-|–)\\s*(?:el\\s+)?(\\d{1,2}\\s*(?:de\\s+)?${REGEX_MESES}\\.?(?:\\s*(?:de\\s+)?20\\d{2})?|\\d{1,2}[\\/\\-]\\d{1,2}(?:[\\/\\-]\\d{2,4})?)`, 'i');
    let m2 = t.match(reDosFechas);
    if (m2) {
        return { inicio: m2[1].trim(), termino: m2[2].trim() };
    }

    return { inicio: null, termino: null };
}

// =========================================================================
// 🗂️ REGISTRO PERSISTENTE DE CORREOS ENVIADOS (localStorage)
// =========================================================================

function cargarHistorialCorreos() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY_CORREOS) || '{}'); }
    catch (e) { return {}; }
}

function guardarHistorialCorreos(mapa) {
    try { localStorage.setItem(STORAGE_KEY_CORREOS, JSON.stringify(mapa)); }
    catch (e) { console.error("No se pudo guardar en localStorage", e); }
}

function claveContactoEstudiante(idCurso, est) {
    let identificador = (est.correo && est.correo.includes('@'))
        ? est.correo.toLowerCase().trim()
        : (est.id ? `uid_${est.id}` : normalizarTexto(est.nombre));
    return `${idCurso}::${identificador}`;
}

function obtenerRegistroContacto(idCurso, est) {
    let mapa = cargarHistorialCorreos();
    return mapa[claveContactoEstudiante(idCurso, est)] || null;
}

function registrarEnvioContacto(idCurso, est, tipo) {
    let mapa = cargarHistorialCorreos();
    let clave = claveContactoEstudiante(idCurso, est);
    let ahoraIso = new Date().toISOString();
    let prev = mapa[clave] || { historial: [] };
    prev.enviado = true;
    prev.ultimoEnvio = ahoraIso;
    prev.ultimoTipo = tipo;
    prev.nombre = est.nombre;
    prev.correo = est.correo;
    prev.historial = Array.isArray(prev.historial) ? prev.historial : [];
    prev.historial.push({ fecha: ahoraIso, tipo });
    mapa[clave] = prev;
    guardarHistorialCorreos(mapa);
    return prev;
}

function eliminarRegistroContacto(idCurso, est) {
    let mapa = cargarHistorialCorreos();
    let clave = claveContactoEstudiante(idCurso, est);
    delete mapa[clave];
    guardarHistorialCorreos(mapa);
}

function etiquetaTipoCorreo(tipo) {
    if (tipo === 'ambos') return 'Ambos';
    if (tipo === 'inactividad') return 'Inactividad';
    if (tipo === 'notas') return 'Notas';
    if (tipo === 'manual') return 'Manual';
    return tipo || '';
}

function actualizarBotonRetencionEnTabla(cursoIdx) {
    let curso = window.__DATOS_AUDITORIA__[cursoIdx];
    if (!curso || !curso.retencion) return;
    let btn = document.getElementById(`btn-ret-curso-${cursoIdx}`);
    let total = curso.retencion.enRiesgo.length;
    let enviados = curso.retencion.enRiesgo.filter(e => {
        let reg = obtenerRegistroContacto(curso.idCurso, e);
        return reg && reg.enviado;
    }).length;
    let pendientes = total - enviados;

    let bgRet = '#27ae60';
    let txtRet = '🛡️ Retención (0)';
    if (total > 0) {
        if (pendientes === 0) {
            bgRet = '#27ae60';
            txtRet = `🛡️ Retención (${total} ✅)`;
        } else {
            bgRet = curso.retencion.countAmbos > 0 ? '#922b21' : '#d35400';
            txtRet = enviados > 0
                ? `🛡️ Ret. (${pendientes} pend./${total})`
                : `🛡️ Retención (${total})`;
        }
    }
    if (btn) {
        btn.style.background = bgRet;
        btn.textContent = txtRet;
    }
    let tabRet = document.getElementById('tabRetencion');
    if (tabRet) {
        let totAll = 0, pendAll = 0;
        window.__DATOS_AUDITORIA__.forEach(c => {
            if (!c.retencion) return;
            c.retencion.enRiesgo.forEach(e => {
                totAll++;
                let r = obtenerRegistroContacto(c.idCurso, e);
                if (!r || !r.enviado) pendAll++;
            });
        });
        tabRet.textContent = `🛡️ Retención Estudiantil (${pendAll} pend. / ${totAll} alertas)`;
    }
}

window.toggleEstadoContactoRetencion = function(cursoIdx, estIdx) {
    let curso = window.__DATOS_AUDITORIA__[cursoIdx];
    if (!curso || !curso.retencion || !curso.retencion.enRiesgo[estIdx]) return;
    let est = curso.retencion.enRiesgo[estIdx];
    let reg = obtenerRegistroContacto(curso.idCurso, est);

    if (reg && reg.enviado) {
        eliminarRegistroContacto(curso.idCurso, est);
        mostrarToast(`↩️ ${est.nombre} marcado como pendiente`);
    } else {
        registrarEnvioContacto(curso.idCurso, est, 'manual');
        mostrarToast(`✅ ${est.nombre} marcado como contactado`);
    }

    actualizarBotonRetencionEnTabla(cursoIdx);
    if (window.__MODAL_RET_ACTUAL__ && window.__MODAL_RET_ACTUAL__.cursoIdx === cursoIdx) {
        window.__MODAL_RET_ACTUAL__.render();
    }
    if (typeof window.__RENDER_RET_GLOBAL__ === 'function') {
        window.__RENDER_RET_GLOBAL__();
    }
};

window.respaldarHistorialCorreos = function() {
    let datos = cargarHistorialCorreos();
    let total = Object.keys(datos).length;
    if (total === 0) {
        alert("Aún no hay correos registrados en el historial.");
        return;
    }
    let blob = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
    let url = URL.createObjectURL(blob);
    let a = document.createElement('a');
    a.href = url;
    a.download = `Historial_Correos_Retencion_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    mostrarToast(`💾 Respaldo descargado (${total} registros)`);
};

window.importarHistorialCorreos = function() {
    let input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = e => {
        let file = e.target.files[0];
        if (!file) return;
        let reader = new FileReader();
        reader.onload = ev => {
            try {
                let importado = JSON.parse(ev.target.result);
                if (typeof importado !== 'object' || importado === null) throw new Error("Formato inválido");
                let actual = cargarHistorialCorreos();
                let combinado = { ...actual, ...importado };
                guardarHistorialCorreos(combinado);
                window.__DATOS_AUDITORIA__.forEach((_, idx) => actualizarBotonRetencionEnTabla(idx));
                if (typeof window.__RENDER_RET_GLOBAL__ === 'function') window.__RENDER_RET_GLOBAL__();
                if (window.__MODAL_RET_ACTUAL__) window.__MODAL_RET_ACTUAL__.render();
                mostrarToast(`📂 Historial cargado (${Object.keys(combinado).length} registros)`);
            } catch (err) {
                alert("El archivo seleccionado no es un respaldo válido de historial.");
            }
        };
        reader.readAsText(file);
    };
    input.click();
};

// =========================================================================
// ⏱️ INACTIVIDAD, ESTRUCTURA DE UNIDADES, FECHAS DE EVALUACIÓN Y PLAZOS
// =========================================================================

function calcularDiasInactividad(txtAcceso) {
    let acc = normalizarTexto(txtAcceso);
    if (!acc) return -1;
    if (acc.includes("nunca")) return 999;
    if (acc.includes("ahora") || acc.includes("segundo") || acc.includes("minuto") || acc.includes("hora")) {
        if (!/(dia|semana|mes|ano)/.test(acc)) return 0;
    }
    let totalDias = 0;
    let mAnio = acc.match(/(\d+)\s*ano/);
    let mMes = acc.match(/(\d+)\s*mes/);
    let mSem = acc.match(/(\d+)\s*semana/);
    let mDia = acc.match(/(\d+)\s*dia/);

    if (mAnio) totalDias += parseInt(mAnio[1], 10) * 365;
    if (mMes) totalDias += parseInt(mMes[1], 10) * 30;
    if (mSem) totalDias += parseInt(mSem[1], 10) * 7;
    if (mDia) totalDias += parseInt(mDia[1], 10);

    if (totalDias === 0 && /(ano|mes|semana)/.test(acc)) {
        if (acc.includes("ano")) return 365;
        if (acc.includes("mes")) return 30;
        if (acc.includes("semana")) return 7;
    }
    return totalDias;
}

// Extrae apertura y cierre/entrega desde un fragmento de texto o nodo de actividad Moodle
function extraerFechasDesdeTextoActividad(textoCrudo) {
    if (!textoCrudo) return { apertura: null, cierre: null };
    let txt = textoCrudo.replace(/\s+/g, ' ').trim();
    let apertura = null, cierre = null;

    // Etiquetas habituales de apertura en Moodle
    let reAp = new RegExp(`(?:apertura|abre|abierto|se\\s+abri[oó]\\s+el|se\\s+abre\\s+el|permitir\\s+entregas\\s+desde|disponible\\s+desde|disponible\\s+a\\s+partir\\s+de)\\s*:?\\s*([^\\n|;]{0,40}?\\b(?:\\d{1,2}\\s*(?:de\\s+)?${REGEX_MESES}\\.?(?:\\s*(?:de\\s+)?20\\d{2})?|\\d{1,2}[\\/\\-]\\d{1,2}(?:[\\/\\-]\\d{2,4})?))`, 'i');
    let mAp = txt.match(reAp);
    if (mAp && mAp[1] && extraerInfoFecha(mAp[1])) {
        apertura = mAp[1].trim();
    }

    // Etiquetas habituales de cierre/entrega en Moodle (prioridad: Fecha de entrega / Vencimiento / Cierre / Fecha límite)
    let patronesCierre = [
        new RegExp(`(?:fecha\\s+de\\s+entrega|vencimiento|vence)\\s*:?\\s*([^\\n|;]{0,40}?\\b(?:\\d{1,2}\\s*(?:de\\s+)?${REGEX_MESES}\\.?(?:\\s*(?:de\\s+)?20\\d{2})?|\\d{1,2}[\\/\\-]\\d{1,2}(?:[\\/\\-]\\d{2,4})?))`, 'i'),
        new RegExp(`(?:cierre|se\\s+cerr[oó]\\s+el|se\\s+cerrar[aá]\\s+el|se\\s+cierra\\s+el|cierra(?:\\s+el)?)\\s*:?\\s*([^\\n|;]{0,40}?\\b(?:\\d{1,2}\\s*(?:de\\s+)?${REGEX_MESES}\\.?(?:\\s*(?:de\\s+)?20\\d{2})?|\\d{1,2}[\\/\\-]\\d{1,2}(?:[\\/\\-]\\d{2,4})?))`, 'i'),
        new RegExp(`(?:fecha\\s+l[ií]mite|disponible\\s+hasta|hasta\\s+el)\\s*:?\\s*([^\\n|;]{0,40}?\\b(?:\\d{1,2}\\s*(?:de\\s+)?${REGEX_MESES}\\.?(?:\\s*(?:de\\s+)?20\\d{2})?|\\d{1,2}[\\/\\-]\\d{1,2}(?:[\\/\\-]\\d{2,4})?))`, 'i')
    ];

    for (let reC of patronesCierre) {
        let mC = txt.match(reC);
        if (mC && mC[1] && extraerInfoFecha(mC[1])) {
            cierre = mC[1].trim();
            break;
        }
    }

    return { apertura, cierre };
}

// Lee apertura y cierre directamente desde la página interna de la actividad (/mod/assign, /mod/quiz, /mod/forum)
function extraerFechasDesdePaginaActividad(doc) {
    let apertura = null, cierre = null;
    if (!doc) return { apertura, cierre };

    let area = doc.querySelector('#region-main, #page-content, .main-content') || doc.body;
    if (!area) return { apertura, cierre };

    // 1. Bloque oficial de Moodle 4.x: [data-region="activity-dates"] / .activity-dates
    let bloquesFecha = area.querySelectorAll('[data-region="activity-dates"], .activity-dates, .quizinfo, .submissionstatustable');
    bloquesFecha.forEach(bl => {
        let res = extraerFechasDesdeTextoActividad(bl.textContent);
        if (!apertura && res.apertura) apertura = res.apertura;
        if (!cierre && res.cierre) cierre = res.cierre;
    });

    // 2. Tablas de resumen de tareas / cuestionarios (<th>Fecha de entrega</th><td>...</td>)
    if (!cierre || !apertura) {
        area.querySelectorAll('table tr').forEach(tr => {
            let th = tr.querySelector('th, td.c0');
            let td = tr.querySelector('td.c1, td:last-child');
            if (!th || !td || th === td) return;
            let label = normalizarTexto(th.textContent);
            let val = td.textContent.replace(/\s+/g, ' ').trim();
            if (!extraerInfoFecha(val)) return;

            if (!cierre && /(fecha de entrega|vencimiento|cierre|fecha limite)/.test(label)) {
                cierre = val;
            }
            if (!apertura && /(apertura|permitir entregas desde|abierto|disponible desde)/.test(label)) {
                apertura = val;
            }
        });
    }

    // 3. Respaldo: texto general del encabezado del módulo
    if (!cierre) {
        let resGeneral = extraerFechasDesdeTextoActividad(area.textContent.slice(0, 2500));
        if (!apertura && resGeneral.apertura) apertura = resGeneral.apertura;
        if (!cierre && resGeneral.cierre) cierre = resGeneral.cierre;
    }

    return { apertura, cierre };
}

// 🔄 Resolución cronológica determinista (sin corrupción por años viejos ni orden de iteración)
function resolverFechasYUnidadesCurso(arregloUnidades, mapaActividadFechas, mapaActividadUnidad) {
    let hoy = new Date();
    let anioHoy = hoy.getFullYear();
    let mesHoy = hoy.getMonth();

    // 1. Recolectar infos crudas de unidades y actividades
    let infosUnidades = [];
    arregloUnidades.forEach(u => {
        u._infoIni = extraerInfoFecha(u.inicio);
        u._infoFinExp = (u.terminoExplicito) ? extraerInfoFecha(u.terminoExplicito) : null;
        if (u._infoIni) infosUnidades.push(u._infoIni);
        if (u._infoFinExp) infosUnidades.push(u._infoFinExp);
    });

    let infosActs = [];
    Object.values(mapaActividadFechas).forEach(fObj => {
        fObj._infoAp = extraerInfoFecha(fObj.apertura);
        fObj._infoCi = extraerInfoFecha(fObj.cierre);
        if (fObj._infoAp) infosActs.push(fObj._infoAp);
        if (fObj._infoCi) infosActs.push(fObj._infoCi);
    });

    // 2. Determinar el año base del curso (priorizando fechas recientes y mayoritarias, nunca años viejos aislados)
    let fuenteAnios = infosUnidades.filter(x => x.tieneAnio);
    if (fuenteAnios.length === 0) fuenteAnios = infosActs.filter(x => x.tieneAnio);

    let todasInfos = [...infosUnidades, ...infosActs];
    let hayFinDeAnio = todasInfos.some(x => x.fecha.getMonth() >= 7);  // Ago-Dic
    let hayInicioDeAnio = todasInfos.some(x => x.fecha.getMonth() <= 2); // Ene-Mar
    let cruzaAnio = hayFinDeAnio && hayInicioDeAnio;

    let anioBase = anioHoy;
    if (fuenteAnios.length > 0) {
        // Filtrar años plausibles (anioHoy - 1 hasta anioHoy + 1) si existen
        let plausibles = fuenteAnios.filter(x => x.fecha.getFullYear() >= anioHoy - 1 && x.fecha.getFullYear() <= anioHoy + 1);
        let muestra = plausibles.length > 0 ? plausibles : fuenteAnios;
        if (cruzaAnio) {
            // El año base de un curso que cruza de dic a ene es el año de los meses Ago-Dic
            let deFinAnio = muestra.filter(x => x.fecha.getMonth() >= 7);
            if (deFinAnio.length > 0) {
                anioBase = Math.max(...deFinAnio.map(x => x.fecha.getFullYear()));
            } else {
                anioBase = Math.max(...muestra.map(x => x.fecha.getFullYear())) - 1;
            }
        } else {
            // Moda (año más frecuente); empate -> el más reciente
            let conteo = {};
            muestra.forEach(x => {
                let y = x.fecha.getFullYear();
                conteo[y] = (conteo[y] || 0) + 1;
            });
            anioBase = parseInt(
                Object.keys(conteo).sort((a, b) => (conteo[b] - conteo[a]) || (Number(b) - Number(a)))[0],
                10
            );
        }
    } else {
        // Ninguna fecha trae año explícito
        if (cruzaAnio) {
            anioBase = (mesHoy <= 2) ? anioHoy - 1 : anioHoy;
        } else if (mesHoy <= 1 && todasInfos.length > 0 && todasInfos.every(x => x.fecha.getMonth() >= 7)) {
            anioBase = anioHoy - 1;
        } else if (mesHoy >= 10 && todasInfos.length > 0 && todasInfos.every(x => x.fecha.getMonth() <= 2)) {
            anioBase = anioHoy + 1;
        } else {
            anioBase = anioHoy;
        }
    }

    const asignarFechaReal = (info) => {
        if (!info) return null;
        if (info.tieneAnio) return inicioDeDia(info.fecha);
        let m = info.fecha.getMonth();
        let anio = (cruzaAnio && m <= 2) ? anioBase + 1 : anioBase;
        return new Date(anio, m, info.fecha.getDate(), 0, 0, 0, 0);
    };

    // 3. Asignar fechas reales a actividades y unidades
    Object.values(mapaActividadFechas).forEach(fObj => {
        fObj.aperturaDate = asignarFechaReal(fObj._infoAp);
        fObj.cierreDate = fObj._infoCi ? finDeDia(asignarFechaReal(fObj._infoCi)) : null;
    });

    arregloUnidades.forEach(u => {
        u.inicioDate = asignarFechaReal(u._infoIni);
        u.terminoDate = u._infoFinExp ? finDeDia(asignarFechaReal(u._infoFinExp)) : null;
    });

    // 4. Si alguna unidad no tiene inicioDate, intentar inferir desde la apertura más temprana de sus actividades
    arregloUnidades.forEach(u => {
        if (!u.inicioDate) {
            let aperturasUnidad = Object.entries(mapaActividadFechas)
                .filter(([actId, f]) => mapaActividadUnidad[actId] === u.numeroUnidad && f.aperturaDate)
                .map(([, f]) => f.aperturaDate)
                .sort((a, b) => a - b);
            if (aperturasUnidad.length > 0) {
                u.inicioDate = aperturasUnidad[0];
                if (!u.inicio) u.inicio = formatearFechaCorta(u.inicioDate);
            }
        }
    });

    // 5. Calcular cadencia real entre unidades consecutivas (días por unidad)
    let brechas = [];
    for (let idx = 0; idx < arregloUnidades.length - 1; idx++) {
        let u1 = arregloUnidades[idx];
        let u2 = arregloUnidades[idx + 1];
        if (u1.inicioDate && u2.inicioDate) {
            let diff = diffDiasCalendario(u2.inicioDate, u1.inicioDate);
            if (diff >= 5 && diff <= 60) {
                let saltoUnidades = Math.max(1, u2.numeroUnidad - u1.numeroUnidad);
                brechas.push(diff / saltoUnidades);
            }
        }
    }
    let cadenciaDias = brechas.length > 0
        ? Math.round(brechas.reduce((a, b) => a + b, 0) / brechas.length)
        : 14;

    // Si Unidad 1 sigue sin inicioDate pero Unidad 2 sí tiene, estimar Unidad 1 restando la cadencia
    if (arregloUnidades.length >= 2 && !arregloUnidades[0].inicioDate && arregloUnidades[1].inicioDate) {
        arregloUnidades[0].inicioDate = sumarDias(arregloUnidades[1].inicioDate, -cadenciaDias, false);
        arregloUnidades[0].inicio = `${formatearFechaCorta(arregloUnidades[0].inicioDate)} (est.)`;
    }

    // 6. Determinar el TÉRMINO real de cada unidad:
    //    - Si tiene terminoExplicito -> se respeta.
    //    - Si existe siguiente unidad con inicioDate -> termina el DÍA ANTERIOR al inicio de la siguiente unidad (23:59).
    //    - Si es la última unidad -> usa la fecha de cierre más tardía de sus actividades coherentes, o inicio + (cadencia - 1 día).
    for (let idx = 0; idx < arregloUnidades.length; idx++) {
        let uActual = arregloUnidades[idx];
        let uSig = arregloUnidades[idx + 1];

        if (uActual.terminoDate) {
            uActual.termino = formatearFechaCorta(uActual.terminoDate);
            continue;
        }

        if (uSig && uSig.inicioDate) {
            // El día anterior al inicio de la siguiente unidad, a las 23:59:59
            uActual.terminoDate = sumarDias(uSig.inicioDate, -1, true);
            uActual.termino = formatearFechaCorta(uActual.terminoDate);
        } else {
            // Última unidad (o siguiente sin fecha): revisar cierres de actividades coherentes dentro de la unidad
            let cierresUnidad = Object.entries(mapaActividadFechas)
                .filter(([actId, f]) => {
                    if (mapaActividadUnidad[actId] !== uActual.numeroUnidad || !f.cierreDate) return false;
                    if (uActual.inicioDate) {
                        let d = diffDiasCalendario(f.cierreDate, uActual.inicioDate);
                        return d >= 0 && d <= 90;
                    }
                    return true;
                })
                .map(([, f]) => f.cierreDate)
                .sort((a, b) => a - b);

            if (cierresUnidad.length > 0) {
                uActual.terminoDate = finDeDia(cierresUnidad[cierresUnidad.length - 1]);
                uActual.termino = formatearFechaCorta(uActual.terminoDate);
            } else if (uActual.inicioDate) {
                // Duración inclusiva: si dura 14 días desde lunes 18, termina domingo 31 (+13 días)
                uActual.terminoDate = sumarDias(uActual.inicioDate, Math.max(6, cadenciaDias - 1), true);
                uActual.termino = `${formatearFechaCorta(uActual.terminoDate)} (est.)`;
            } else {
                uActual.termino = "Cierre del curso";
            }
        }
    }

    return { cadenciaDias, anioBase };
}

function determinarCicloAsignatura(nombreCurso, arregloUnidades, mapaActividadFechas, cadenciaDias) {
    let nom = normalizarTexto(nombreCurso);
    let numUnidades = arregloUnidades ? arregloUnidades.length : 0;

    let fechasInicioUnidad = arregloUnidades.map(u => u.inicioDate).filter(Boolean).sort((a, b) => a - b);
    let fechasTerminoUnidad = arregloUnidades.map(u => u.terminoDate).filter(Boolean).sort((a, b) => a - b);

    let primeraFecha = fechasInicioUnidad[0] || null;
    let ultimaFecha = fechasTerminoUnidad[fechasTerminoUnidad.length - 1] || null;

    if (!primeraFecha || !ultimaFecha) {
        let actFechas = [];
        Object.values(mapaActividadFechas).forEach(f => {
            if (f.aperturaDate) actFechas.push(f.aperturaDate);
            if (f.cierreDate) actFechas.push(f.cierreDate);
        });
        actFechas.sort((a, b) => a - b);
        if (!primeraFecha && actFechas.length > 0) primeraFecha = actFechas[0];
        if (!ultimaFecha && actFechas.length > 0) ultimaFecha = actFechas[actFechas.length - 1];
    }

    let duracionTotalDias = (primeraFecha && ultimaFecha) ? diffDiasCalendario(ultimaFecha, primeraFecha) + 1 : 0;
    let spanUnidadesDias = fechasInicioUnidad.length >= 2
        ? diffDiasCalendario(fechasInicioUnidad[fechasInicioUnidad.length - 1], fechasInicioUnidad[0])
        : 0;

    let semanasEst = duracionTotalDias > 0 ? Math.max(1, Math.round(duracionTotalDias / 7)) : null;
    let detalleBase = [
        numUnidades > 0 ? `${numUnidades} unid.` : null,
        semanasEst ? `~${semanasEst} sem.` : null
    ].filter(Boolean).join(" · ");

    if (/\b(semestral|semestre|anual|taller integrado|practica|seminario|tesis|memoria|proyecto de titulo|16\s*semanas|18\s*semanas|20\s*semanas)\b/i.test(nom)) {
        return { ciclo: "Semestral", detalle: detalleBase || "Por tipo asignatura", duracionDias: duracionTotalDias };
    }

    let esSemestralPorDuracion =
        duracionTotalDias >= 78 ||
        spanUnidadesDias >= 63 ||
        (cadenciaDias >= 21 && numUnidades >= 3) ||
        (numUnidades >= 5 && duracionTotalDias >= 65);

    let esSemestralPorCruceMeses = false;
    if (primeraFecha && ultimaFecha) {
        let mIni = primeraFecha.getMonth();
        let mFin = ultimaFecha.getMonth();
        if ((mIni === 2 || mIni === 3) && (mFin === 5 || mFin === 6) && duracionTotalDias >= 70) esSemestralPorCruceMeses = true;
        if ((mIni === 7 || mIni === 8) && (mFin === 11 || mFin === 0 || mFin === 1)) esSemestralPorCruceMeses = true;
    }

    if (esSemestralPorDuracion || esSemestralPorCruceMeses) {
        return { ciclo: "Semestral", detalle: detalleBase || "Duración extensa", duracionDias: duracionTotalDias };
    }

    if (/\b(2do|segundo)\s*ciclo\b|\bciclo\s*2\b/i.test(nom)) {
        return { ciclo: "2do Ciclo", detalle: detalleBase, duracionDias: duracionTotalDias };
    }
    if (/\b(1er|primer)\s*ciclo\b|\bciclo\s*1\b/i.test(nom)) {
        return { ciclo: "1er Ciclo", detalle: detalleBase, duracionDias: duracionTotalDias };
    }

    if (primeraFecha) {
        let mIni = primeraFecha.getMonth();
        let dIni = primeraFecha.getDate();

        if (mIni === 2 || (mIni === 3 && dIni <= 20)) return { ciclo: "1er Ciclo", detalle: detalleBase, duracionDias: duracionTotalDias };
        if ((mIni === 3 && dIni > 20) || mIni === 4 || mIni === 5 || mIni === 6) return { ciclo: "2do Ciclo", detalle: detalleBase, duracionDias: duracionTotalDias };

        if (mIni === 7 || mIni === 8 || (mIni === 9 && dIni <= 10)) return { ciclo: "1er Ciclo", detalle: detalleBase, duracionDias: duracionTotalDias };
        if ((mIni === 9 && dIni > 10) || mIni === 10 || mIni === 11 || mIni === 0 || mIni === 1) return { ciclo: "2do Ciclo", detalle: detalleBase, duracionDias: duracionTotalDias };
    }

    if (numUnidades >= 5) return { ciclo: "Semestral", detalle: detalleBase, duracionDias: duracionTotalDias };
    return { ciclo: "1er Ciclo", detalle: detalleBase || "Sin fechas", duracionDias: duracionTotalDias };
}

function obtenerNumeroUnidad(textoOriginal) {
    let texto = normalizarTexto(textoOriginal);
    let mExp = texto.match(/\b(?:unidad|modulo|u)\s*(\d+|vi|iv|v|iii|ii|i)\b/);
    if (mExp) {
        let val = mExp[1];
        if (/^\d+$/.test(val)) return parseInt(val, 10);
        const romanos = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6 };
        if (romanos[val]) return romanos[val];
    }
    if (/\bvi\b/.test(texto)) return 6;
    if (/\bv\b/.test(texto)) return 5;
    if (/\biv\b/.test(texto)) return 4;
    if (/\biii\b/.test(texto)) return 3;
    if (/\bii\b/.test(texto)) return 2;
    if (/\bi\b/.test(texto)) return 1;
    let numeros = texto.match(/\b([1-8])\b/);
    if (numeros) return parseInt(numeros[1], 10);
    return null;
}

// 🏷️ Ordenamiento por Tipo de Evaluación: Foros -> Controles -> Evaluaciones/Tareas -> Formativas -> Examen Final
function clasificarTipoEvaluacion(nomNorm, tipoMod) {
    if (tipoMod === 'forum' || /\bforo\b|sala de clase/i.test(nomNorm)) {
        return { orden: 1, etiqueta: 'Foro', colorBg: '#f4ecf7', colorTxt: '#6c3483' };
    }
    if (/\b(examen|evaluacion final|trabajo final|proyecto final|integracion|integrador|evaluacion integradora)\b/i.test(nomNorm)) {
        return { orden: 5, etiqueta: 'Final', colorBg: '#fef5e7', colorTxt: '#b9770e' };
    }
    if (tipoMod === 'quiz' || /\b(control|cuestionario|quiz|test|prueba)\b/i.test(nomNorm)) {
        return { orden: 2, etiqueta: 'Control', colorBg: '#ebf5fb', colorTxt: '#1f618d' };
    }
    if (/formativ/i.test(nomNorm)) {
        return { orden: 4, etiqueta: 'Formativa', colorBg: '#f2f4f4', colorTxt: '#566573' };
    }
    return { orden: 3, etiqueta: 'Evaluación', colorBg: '#e8f8f5', colorTxt: '#117864' };
}

function generarNombreCorto(nom, unidad) {
    let limpio = nom.replace(/\s+/g, ' ').trim();
    let prefijo = unidad ? `U${unidad} · ` : "";
    if (limpio.length > 42) return `${prefijo}${limpio.substring(0, 39)}...`;
    return `${prefijo}${limpio}`;
}

function asignarUnidad(nom, idxCol, totalUnidades, actId, mapaActividadUnidad) {
    if (actId && mapaActividadUnidad[actId] && mapaActividadUnidad[actId] > 0) {
        return mapaActividadUnidad[actId];
    }
    let numNombre = obtenerNumeroUnidad(nom);
    if (numNombre !== null && numNombre > 0 && (!totalUnidades || numNombre <= totalUnidades + 1)) {
        return numNombre;
    }
    if (/final|proyecto\s+final|integraci|examen/i.test(nom)) {
        return totalUnidades || 1;
    }
    return (idxCol !== -1 && totalUnidades > 0 && idxCol < totalUnidades) ? idxCol + 1 : (totalUnidades || 1);
}

function extraerEstructuraCurso(dCurso) {
    let mapaActividadUnidad = {};
    let mapaActividadFechas = {};
    let mapaActividadTipo = {};
    let unidadesMap = {};

    let secciones = Array.from(dCurso.querySelectorAll('#accordionEx1 > .card'));
    if (secciones.length === 0) {
        secciones = Array.from(dCurso.querySelectorAll('.course-content li.section, .course-content > .section, .topics > li.section'));
    }

    let contadorSecuencial = 0;

    secciones.forEach((sec, idxSec) => {
        let headerEl = sec.querySelector('.card-header, .sectionname, h3.sectionname, h3, h4, h5');
        let headerRaw = headerEl ? headerEl.textContent.replace(/\s+/g, ' ').trim() : '';
        let headerNorm = normalizarTexto(headerRaw);

        let esSeccionGeneral = (idxSec === 0 && !/unidad|modulo|\bu\s*1\b/i.test(headerNorm)) ||
            /^(general|bienvenida|informacion|inicio|presentacion|orientacion|recursos generales)\b/i.test(headerNorm);

        let esSeccionUnidad = /unidad|modulo|\bu\s*\d+\b|examen|evaluacion final|cierre/i.test(headerNorm);

        // 1. Buscar fecha o rango de fechas de la sección (disponibilidad + encabezado + resumen)
        let fechaInicioSec = "";
        let fechaTerminoSec = "";

        let availEl = sec.querySelector('.availabilityinfo, .section_availability, [data-region="availabilityinfo"], .isrestricted');
        let summaryEl = sec.querySelector('.summary, .section-summary-activities');
        let textosSeccion = [
            availEl ? availEl.textContent : '',
            headerRaw,
            summaryEl ? summaryEl.textContent.slice(0, 400) : ''
        ].filter(Boolean);

        for (let txtSec of textosSeccion) {
            let rango = extraerRangoFechasTexto(txtSec);
            if (rango.inicio && !fechaInicioSec) fechaInicioSec = rango.inicio;
            if (rango.termino && !fechaTerminoSec) fechaTerminoSec = rango.termino;
        }

        if (!fechaInicioSec && availEl) {
            let resAvail = extraerFechasDesdeTextoActividad(availEl.textContent);
            if (resAvail.apertura) fechaInicioSec = resAvail.apertura;
            if (resAvail.cierre && !fechaTerminoSec) fechaTerminoSec = resAvail.cierre;
            if (!fechaInicioSec) {
                let infoDirecta = extraerInfoFecha(availEl.textContent);
                if (infoDirecta) fechaInicioSec = infoDirecta.textoLimpio;
            }
        }

        if (!fechaInicioSec) {
            let infoHeader = extraerInfoFecha(headerRaw);
            if (infoHeader) fechaInicioSec = infoHeader.textoLimpio;
        }

        let numUnidad = null;
        if (!esSeccionGeneral) {
            let numDetectado = obtenerNumeroUnidad(headerRaw);
            if (numDetectado !== null && esSeccionUnidad) {
                numUnidad = numDetectado;
                if (numUnidad > contadorSecuencial) contadorSecuencial = numUnidad;
            } else if (esSeccionUnidad || fechaInicioSec) {
                contadorSecuencial++;
                numUnidad = contadorSecuencial;
            }
        }

        if (numUnidad !== null) {
            if (!unidadesMap[numUnidad]) {
                unidadesMap[numUnidad] = {
                    numeroUnidad: numUnidad,
                    titulo: headerRaw || `Unidad ${numUnidad}`,
                    inicio: fechaInicioSec || "",
                    terminoExplicito: fechaTerminoSec || "",
                    termino: "",
                    inicioDate: null,
                    terminoDate: null
                };
            } else {
                if (fechaInicioSec && !unidadesMap[numUnidad].inicio) unidadesMap[numUnidad].inicio = fechaInicioSec;
                if (fechaTerminoSec && !unidadesMap[numUnidad].terminoExplicito) unidadesMap[numUnidad].terminoExplicito = fechaTerminoSec;
            }
        }

        // 2. Mapear actividades y sus fechas visibles en la portada del curso
        let nodosAct = sec.querySelectorAll('li.activity, .activity-item, .activity, .modtype_quiz, .modtype_assign, .modtype_forum');
        let linksProcesados = new Set();

        const procesarLink = (a, contenedorEl) => {
            let m = (a.href || "").match(/\/mod\/([a-z0-9_]+)\/.*[?&]id=(\d+)/i);
            if (!m) return;
            let tipoMod = m[1].toLowerCase();
            let actId = m[2];
            if (linksProcesados.has(actId)) return;
            linksProcesados.add(actId);

            mapaActividadTipo[actId] = tipoMod;
            if (numUnidad !== null) mapaActividadUnidad[actId] = numUnidad;

            let contenedorTxt = contenedorEl ? contenedorEl.textContent : "";
            let resAct = extraerFechasDesdeTextoActividad(contenedorTxt);
            let rangoAct = extraerRangoFechasTexto(contenedorTxt);

            let aperturaVal = resAct.apertura || rangoAct.inicio || null;
            let cierreVal = resAct.cierre || rangoAct.termino || null;

            if (aperturaVal || cierreVal) {
                mapaActividadFechas[actId] = {
                    apertura: aperturaVal || mapaActividadFechas[actId]?.apertura || null,
                    cierre: cierreVal || mapaActividadFechas[actId]?.cierre || null,
                    aperturaDate: null,
                    cierreDate: null
                };
            }
        };

        nodosAct.forEach(actEl => {
            let link = actEl.querySelector('a[href*="/mod/"]');
            if (link) procesarLink(link, actEl);
        });
        sec.querySelectorAll('a[href*="/mod/"]').forEach(a => {
            let cont = a.closest('li.activity, .activity-item, .activity, .mod-indent-outer, li') || a.parentElement;
            procesarLink(a, cont);
        });
    });

    let arregloUnidades = Object.values(unidadesMap).sort((a, b) => a.numeroUnidad - b.numeroUnidad);

    return { arregloUnidades, mapaActividadUnidad, mapaActividadFechas, mapaActividadTipo };
}

function parsearNotaCelda(celda) {
    if (!celda) return null;
    let inputEl = celda.querySelector('input[type="text"]');
    let txt = "";
    if (inputEl && inputEl.value) {
        txt = inputEl.value.trim();
    } else {
        let clon = celda.cloneNode(true);
        clon.querySelectorAll('.sr-only, .accesshide, .action-menu, .grade_icons, .dropdown-menu').forEach(el => el.remove());
        txt = (clon.textContent || "").replace(/Acciones de la celda|Análisis de calificaciones|Ver retroalimentación/gi, '').trim();
    }
    if (!txt || txt === '-' || /sin calificar/i.test(txt)) return null;
    let match = txt.match(/(\d+(?:[.,]\d+)?)/);
    if (!match) return null;
    let nota = parseFloat(match[1].replace(',', '.'));
    if (isNaN(nota) || nota < 1.0 || nota > 7.0) return null;
    return nota;
}

// 🚦 Evaluación exacta del plazo docente (máximo 7 días posteriores al término)
function evaluarEstadoPlazoNotas(faltan, rendimiento, fInicio, fTermino, fLimite) {
    let ahora = new Date();
    let hoyInicio = inicioDeDia(ahora);

    if (faltan === 0) {
        return {
            codigo: 'completo',
            atrasada: false,
            etiqueta: '✅ Al día',
            colorTextoFaltan: '#27ae60',
            bgRendimiento: '#e8f8f5',
            colorBtn: '#27ae60'
        };
    }

    if (fInicio && diffDiasCalendario(fInicio, hoyInicio) > 0) {
        return {
            codigo: 'proxima',
            atrasada: false,
            etiqueta: '⏳ Aún no inicia',
            colorTextoFaltan: '#7f8c8d',
            bgRendimiento: '#f8f9f9',
            colorBtn: '#7f8c8d'
        };
    }

    if (fTermino && diffDiasCalendario(fTermino, hoyInicio) >= 0) {
        return {
            codigo: 'en_curso',
            atrasada: false,
            etiqueta: '📘 En curso',
            colorTextoFaltan: '#2980b9',
            bgRendimiento: '#ebf5fb',
            colorBtn: '#3498db'
        };
    }

    if (fLimite) {
        let diasParaVencer = diffDiasCalendario(fLimite, hoyInicio);
        if (diasParaVencer > 0) {
            return {
                codigo: 'en_plazo_docente',
                atrasada: false,
                etiqueta: `🕒 En plazo (${diasParaVencer}d)`,
                colorTextoFaltan: '#b9770e',
                bgRendimiento: '#fef9e7',
                colorBtn: '#d68910'
            };
        }
        if (diasParaVencer === 0) {
            return {
                codigo: 'en_plazo_docente',
                atrasada: false,
                etiqueta: '🕒 Último día plazo',
                colorTextoFaltan: '#b9770e',
                bgRendimiento: '#fef5e7',
                colorBtn: '#d68910'
            };
        }
        // diasParaVencer < 0 => venció la semana de plazo docente
        let diasAtraso = Math.abs(diasParaVencer);
        return {
            codigo: 'vencida',
            atrasada: true,
            etiqueta: `🚨 Vencido (+${diasAtraso}d)`,
            colorTextoFaltan: '#c0392b',
            bgRendimiento: rendimiento < 50 ? '#fadbd8' : (rendimiento < 90 ? '#fdebd0' : '#e8f8f5'),
            colorBtn: '#e74c3c'
        };
    }

    return {
        codigo: 'sin_fecha',
        atrasada: false,
        etiqueta: '⚪ Sin fecha',
        colorTextoFaltan: '#566573',
        bgRendimiento: '#f4f6f7',
        colorBtn: '#5d6d7e'
    };
}

function configurarColorAcceso(pAcceso) {
    let dias = calcularDiasInactividad(pAcceso);
    if (dias >= 7) return '#c0392b';
    if (dias >= 3) return '#e67e22';
    return '#27ae60';
}

// =========================================================================
// 📧 SISTEMA DE CORREOS (DOCENTES Y RETENCIÓN ESTUDIANTIL)
// =========================================================================

window.enviarCorreoSeguro = function(correo, asuntoCod, introCod, detallesCod, explicacionCod, despedidaCod) {
    let asunto = decodeURIComponent(asuntoCod);
    let cuerpoTexto = decodeURIComponent(introCod) + decodeURIComponent(detallesCod) + decodeURIComponent(explicacionCod) + decodeURIComponent(despedidaCod);

    if ((asunto + cuerpoTexto).length > 1800) {
        cuerpoTexto = decodeURIComponent(introCod) + decodeURIComponent(detallesCod) + decodeURIComponent(despedidaCod);
    }
    let urlMailto = `mailto:${correo}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpoTexto)}`;
    window.open(urlMailto, '_self');

    navigator.clipboard.writeText(`Para: ${correo}\nAsunto: ${asunto}\n\n${cuerpoTexto}`).then(() => {
        mostrarToast("📋 Correo docente abierto y copiado al portapapeles");
    }).catch(() => {});
};

window.enviarCorreoRetencion = function(cursoIdx, estIdx, tipo) {
    let curso = window.__DATOS_AUDITORIA__[cursoIdx];
    if (!curso || !curso.retencion || !curso.retencion.enRiesgo[estIdx]) return;
    let est = curso.retencion.enRiesgo[estIdx];

    let listaNotasTxt = est.notasBajas.length > 0
        ? est.notasBajas.map(n => ` - ${n.evalNom}: ${formatearNotaCL(n.nota)}`).join('\n')
        : (est.promedio !== null ? ` - Promedio actual registrado: ${formatearNotaCL(est.promedio)}` : '');

    let asunto = "";
    let cuerpo = "";

    if (tipo === 'ambos') {
        asunto = `Acompañamiento académico y seguimiento - ${curso.nombreCurso}`;
        cuerpo = `Estimado/a ${est.nombre},\n\nJunto con saludar, nos comunicamos desde la Escuela de Psicología debido a que hemos detectado dos situaciones relevantes en la asignatura "${curso.nombreCurso}":\n\n1) Acceso a plataforma: No registra ingreso hace ${est.diasInactivo >= 999 ? 'el inicio del curso (nunca ha ingresado)' : est.acceso}.\n2) Rendimiento académico: Registra calificaciones iguales o inferiores a 4,5:\n${listaNotasTxt}${est.promedio !== null ? `\n   (Promedio actual: ${formatearNotaCL(est.promedio)})` : ''}\n\nQueremos saber cómo se encuentra y si está presentando algún inconveniente técnico, personal o académico en el que podamos apoyarle para retomar con éxito su proceso formativo.\n\nQuedamos muy atentos a su respuesta.\n\nSaludos cordiales.`;
    } else if (tipo === 'inactividad') {
        asunto = `Seguimiento de acceso a plataforma - ${curso.nombreCurso}`;
        cuerpo = `Estimado/a ${est.nombre},\n\nJunto con saludar, nos comunicamos desde la Escuela de Psicología debido a que hemos detectado que no ha ingresado a la plataforma eCampus hace ${est.diasInactivo >= 999 ? 'el inicio del curso (sin registros de acceso)' : est.acceso} en la asignatura "${curso.nombreCurso}".\n\nQueremos saber si necesita algún tipo de orientación, apoyo académico o técnico para poder continuar sin dificultades con sus actividades del curso.\n\nQuedamos atentos a sus comentarios.\n\nSaludos cordiales.`;
    } else {
        asunto = `Apoyo académico por calificaciones - ${curso.nombreCurso}`;
        cuerpo = `Estimado/a ${est.nombre},\n\nJunto con saludar, nos comunicamos desde la Escuela de Psicología en el marco de nuestro acompañamiento estudiantil, ya que en la asignatura "${curso.nombreCurso}" registra calificaciones iguales o inferiores a 4,5:\n\n${listaNotasTxt}${est.promedio !== null ? `\n(Promedio actual: ${formatearNotaCL(est.promedio)})` : ''}\n\nNuestro objetivo es apoyarle a tiempo para mejorar su desempeño. Por favor cuéntenos si tiene dudas con los contenidos, dificultades con las evaluaciones o si requiere coordinar apoyo con la escuela.\n\nQuedamos atentos a su respuesta.\n\nSaludos cordiales.`;
    }

    registrarEnvioContacto(curso.idCurso, est, tipo);
    actualizarBotonRetencionEnTabla(cursoIdx);
    if (window.__MODAL_RET_ACTUAL__ && window.__MODAL_RET_ACTUAL__.cursoIdx === cursoIdx) {
        window.__MODAL_RET_ACTUAL__.render();
    }
    if (typeof window.__RENDER_RET_GLOBAL__ === 'function') {
        window.__RENDER_RET_GLOBAL__();
    }

    let urlMailto = `mailto:${est.correo}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;
    window.open(urlMailto, '_self');

    navigator.clipboard.writeText(`Para: ${est.correo}\nAsunto: ${asunto}\n\n${cuerpo}`).then(() => {
        mostrarToast(`✅ Correo enviado/registrado para ${est.nombre}`);
    }).catch(() => {
        mostrarToast(`✅ Envío registrado para ${est.nombre}`);
    });
};

// =========================================================================
// 🛡️ MODALES Y EXPORTACIÓN DE RETENCIÓN ESTUDIANTIL
// =========================================================================

window.exportarRetencionExcel = function(cursoIdx = null) {
    let filas = [];
    let cursosAProcesar = cursoIdx !== null
        ? [{ curso: window.__DATOS_AUDITORIA__[cursoIdx], idx: cursoIdx }]
        : window.__DATOS_AUDITORIA__.map((curso, idx) => ({ curso, idx }));

    cursosAProcesar.forEach(({ curso }) => {
        if (!curso || !curso.retencion) return;
        curso.retencion.enRiesgo.forEach(est => {
            let motivoTxt = est.motivo === 'ambos' ? 'Inactividad + Notas <= 4,5' : (est.motivo === 'inactividad' ? 'Inactividad (>= 7 días)' : 'Notas <= 4,5');
            let detalleNotas = est.notasBajas.map(n => `${n.evalNom}: ${formatearNotaCL(n.nota)}`).join(' | ') || '-';
            let reg = obtenerRegistroContacto(curso.idCurso, est);
            let estadoEnvio = (reg && reg.enviado) ? 'Enviado' : 'Pendiente';
            let fechaEnvio = (reg && reg.ultimoEnvio) ? formatearFechaHora(reg.ultimoEnvio) : '-';
            let tipoEnvio = (reg && reg.ultimoTipo) ? etiquetaTipoCorreo(reg.ultimoTipo) : '-';

            filas.push(`
                <tr>
                    <td>${escHtml(curso.nombreCurso)}</td>
                    <td>${escHtml(curso.cicloAsignatura)}</td>
                    <td>${escHtml(curso.pNombre)}</td>
                    <td>${escHtml(est.nombre)}</td>
                    <td>${escHtml(est.correo)}</td>
                    <td>${motivoTxt}</td>
                    <td>${escHtml(est.acceso)}</td>
                    <td>${est.promedio !== null ? formatearNotaCL(est.promedio) : '-'}</td>
                    <td>${escHtml(detalleNotas)}</td>
                    <td>${estadoEnvio}</td>
                    <td>${fechaEnvio}</td>
                    <td>${tipoEnvio}</td>
                </tr>
            `);
        });
    });

    if (filas.length === 0) {
        alert("No hay estudiantes en alerta de retención para exportar.");
        return;
    }

    let htmlExcel = `
        <table border="1">
            <thead>
                <tr style="background:#c0392b;color:white;font-weight:bold;">
                    <th>Asignatura</th>
                    <th>Ciclo</th>
                    <th>Docente</th>
                    <th>Estudiante</th>
                    <th>Correo</th>
                    <th>Motivo de Alerta</th>
                    <th>Último Acceso</th>
                    <th>Promedio Actual</th>
                    <th>Evaluaciones <= 4,5</th>
                    <th>Estado Contacto</th>
                    <th>Último Correo</th>
                    <th>Motivo Correo</th>
                </tr>
            </thead>
            <tbody>${filas.join('')}</tbody>
        </table>
    `;
    let blob = new Blob(['\ufeff' + htmlExcel], { type: 'application/vnd.ms-excel' });
    let url = URL.createObjectURL(blob);
    let a = document.createElement('a');
    a.href = url;
    let sufijo = cursoIdx !== null ? `_Curso_${cursoIdx + 1}` : '_Global';
    a.download = `Retencion_Estudiantil${sufijo}_${new Date().toISOString().split('T')[0]}.xls`;
    a.click();
};

function renderBadgeContacto(cursoIdx, estIdx, idCurso, est) {
    let reg = obtenerRegistroContacto(idCurso, est);
    if (reg && reg.enviado) {
        let cant = reg.historial ? reg.historial.length : 1;
        let extra = cant > 1 ? ` (${cant}x)` : '';
        return `
            <div style="background:#d4efdf;color:#1e8449;padding:4px 7px;border-radius:6px;font-size:10px;font-weight:bold;margin-bottom:4px;">
                ✅ Enviado${extra}<br>
                <span style="font-weight:normal;font-size:9.5px;">${formatearFechaHora(reg.ultimoEnvio)} · ${etiquetaTipoCorreo(reg.ultimoTipo)}</span>
            </div>
            <button onclick="window.toggleEstadoContactoRetencion(${cursoIdx}, ${estIdx})" style="background:none;border:1px solid #95a5a6;color:#566573;padding:2px 6px;border-radius:4px;cursor:pointer;font-size:9.5px;">↩️ Desmarcar</button>
        `;
    }
    return `
        <div style="background:#fef5e7;color:#b9770e;padding:4px 7px;border-radius:6px;font-size:10px;font-weight:bold;margin-bottom:4px;">⏳ Pendiente</div>
        <button onclick="window.toggleEstadoContactoRetencion(${cursoIdx}, ${estIdx})" style="background:none;border:1px solid #27ae60;color:#1e8449;padding:2px 6px;border-radius:4px;cursor:pointer;font-size:9.5px;">☑️ Marcar enviado</button>
    `;
}

function renderBotonesCorreoRetencion(cursoIdx, estIdx, est) {
    if (!est.correo || !est.correo.includes('@')) {
        return `<span style="font-size:11px;color:#7f8c8d;">Sin correo</span>`;
    }
    if (est.motivo === 'ambos') {
        return `
            <div style="display:flex;flex-direction:column;gap:4px;">
                <button onclick="window.enviarCorreoRetencion(${cursoIdx}, ${estIdx}, 'ambos')" style="background:#c0392b;color:white;border:none;padding:6px 9px;border-radius:4px;cursor:pointer;font-size:11px;font-weight:bold;">📧 Ambos motivos</button>
                <div style="display:flex;gap:4px;">
                    <button onclick="window.enviarCorreoRetencion(${cursoIdx}, ${estIdx}, 'inactividad')" style="flex:1;background:#8e44ad;color:white;border:none;padding:4px 6px;border-radius:4px;cursor:pointer;font-size:10px;">⏰ Acceso</button>
                    <button onclick="window.enviarCorreoRetencion(${cursoIdx}, ${estIdx}, 'notas')" style="flex:1;background:#d35400;color:white;border:none;padding:4px 6px;border-radius:4px;cursor:pointer;font-size:10px;">📉 Notas</button>
                </div>
            </div>
        `;
    }
    if (est.motivo === 'inactividad') {
        return `<button onclick="window.enviarCorreoRetencion(${cursoIdx}, ${estIdx}, 'inactividad')" style="background:#8e44ad;color:white;border:none;padding:6px 10px;border-radius:4px;cursor:pointer;font-size:11px;font-weight:bold;">📧 Correo Inactividad</button>`;
    }
    return `<button onclick="window.enviarCorreoRetencion(${cursoIdx}, ${estIdx}, 'notas')" style="background:#d35400;color:white;border:none;padding:6px 10px;border-radius:4px;cursor:pointer;font-size:11px;font-weight:bold;">📧 Correo Notas Bajas</button>`;
}

function badgeMotivoRetencion(motivo) {
    if (motivo === 'ambos') return `<span style="background:#fadbd8;color:#922b21;padding:3px 7px;border-radius:12px;font-size:10px;font-weight:bold;display:inline-block;">🚨 Crítico: Acceso + Notas</span>`;
    if (motivo === 'inactividad') return `<span style="background:#ebdef0;color:#6c3483;padding:3px 7px;border-radius:12px;font-size:10px;font-weight:bold;display:inline-block;">⏰ Inactivo (≥7 días)</span>`;
    return `<span style="background:#fdebd0;color:#a04000;padding:3px 7px;border-radius:12px;font-size:10px;font-weight:bold;display:inline-block;">📉 Notas ≤ 4,5</span>`;
}

window.mostrarModalRetencionCurso = function(cursoIdx) {
    let curso = window.__DATOS_AUDITORIA__[cursoIdx];
    if (!curso || !curso.retencion) return;

    let modalPrev = document.getElementById('modal-retencion-curso');
    if (modalPrev) modalPrev.remove();

    let ret = curso.retencion;
    let filtroActual = 'todos';
    let filtroContacto = 'todos';
    let busquedaActual = '';

    let modalDiv = document.createElement('div');
    modalDiv.id = "modal-retencion-curso";
    modalDiv.style = "position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.6);z-index:100000;display:flex;justify-content:center;align-items:center;font-family:sans-serif;";

    modalDiv.innerHTML = `
        <div style="background:white;border-radius:12px;width:94%;max-width:1080px;max-height:90vh;display:flex;flex-direction:column;box-shadow:0 15px 35px rgba(0,0,0,0.3);overflow:hidden;">
            <div style="background:linear-gradient(135deg,#922b21,#c0392b);color:white;padding:16px 22px;display:flex;justify-content:space-between;align-items:center;">
                <div>
                    <h3 style="margin:0;font-size:18px;">🛡️ Alerta de Retención Estudiantil</h3>
                    <div style="font-size:12px;opacity:0.9;margin-top:3px;"><b>Asignatura:</b> ${escHtml(curso.nombreCurso)} (${escHtml(curso.cicloAsignatura)}) · <b>Docente:</b> ${escHtml(curso.pNombre)}</div>
                </div>
                <div style="display:flex;gap:8px;">
                    <button onclick="window.exportarRetencionExcel(${cursoIdx})" style="background:#27ae60;color:white;border:none;padding:7px 12px;border-radius:6px;cursor:pointer;font-size:12px;font-weight:bold;">📥 Excel</button>
                    <button id="cerrar-modal-ret" style="background:rgba(255,255,255,0.2);color:white;border:none;padding:7px 12px;border-radius:6px;cursor:pointer;font-size:12px;font-weight:bold;">✖ Cerrar</button>
                </div>
            </div>

            <div style="padding:14px 22px;background:#f8f9fa;border-bottom:1px solid #e1e8ed;">
                <div id="kpis-modal-ret" style="display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-bottom:12px;"></div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                    <div id="filtros-modal-ret" style="display:flex;gap:6px;flex-wrap:wrap;">
                        <button data-f="todos" style="padding:6px 10px;border-radius:16px;border:1px solid #2c3e50;background:#2c3e50;color:white;font-size:11px;font-weight:bold;cursor:pointer;">Todos (${ret.enRiesgo.length})</button>
                        <button data-f="ambos" style="padding:6px 10px;border-radius:16px;border:1px solid #c0392b;background:white;color:#c0392b;font-size:11px;font-weight:bold;cursor:pointer;">🚨 Ambos (${ret.countAmbos})</button>
                        <button data-f="inactividad" style="padding:6px 10px;border-radius:16px;border:1px solid #8e44ad;background:white;color:#8e44ad;font-size:11px;font-weight:bold;cursor:pointer;">⏰ Sin ingreso ≥7d (${ret.countInactividad + ret.countAmbos})</button>
                        <button data-f="notas" style="padding:6px 10px;border-radius:16px;border:1px solid #d35400;background:white;color:#d35400;font-size:11px;font-weight:bold;cursor:pointer;">📉 Notas ≤4,5 (${ret.countNotas + ret.countAmbos})</button>
                    </div>
                    <div style="display:flex;gap:8px;align-items:center;">
                        <select id="filtro-contacto-modal" style="padding:6px 8px;border:1px solid #bdc3c7;border-radius:6px;font-size:11px;">
                            <option value="todos">📬 Estado: Todos</option>
                            <option value="pendientes">⏳ Pendientes de correo</option>
                            <option value="enviados">✅ Ya contactados</option>
                        </select>
                        <input id="buscar-est-modal" type="text" placeholder="Buscar estudiante o correo..." style="padding:6px 10px;border:1px solid #bdc3c7;border-radius:6px;font-size:12px;width:200px;">
                    </div>
                </div>
            </div>

            <div id="lista-retencion-curso" style="overflow-y:auto;padding:15px 22px;flex-grow:1;background:white;"></div>
        </div>
    `;
    document.body.appendChild(modalDiv);

    document.getElementById('cerrar-modal-ret').onclick = () => {
        window.__MODAL_RET_ACTUAL__ = null;
        modalDiv.remove();
    };

    function renderLista() {
        let enviadosTot = ret.enRiesgo.filter(e => {
            let r = obtenerRegistroContacto(curso.idCurso, e);
            return r && r.enviado;
        }).length;
        let pendientesTot = ret.enRiesgo.length - enviadosTot;

        document.getElementById('kpis-modal-ret').innerHTML = `
            <div style="background:white;padding:9px;border-radius:8px;border-left:4px solid #34495e;">
                <div style="font-size:10px;color:#7f8c8d;font-weight:bold;">TOTAL EN ALERTA</div>
                <div style="font-size:19px;font-weight:bold;color:#2c3e50;">${ret.enRiesgo.length} <span style="font-size:11px;font-weight:normal;color:#7f8c8d;">/ ${ret.totalEstudiantes}</span></div>
            </div>
            <div style="background:white;padding:9px;border-radius:8px;border-left:4px solid #c0392b;">
                <div style="font-size:10px;color:#7f8c8d;font-weight:bold;">CRÍTICO (AMBOS)</div>
                <div style="font-size:19px;font-weight:bold;color:#c0392b;">${ret.countAmbos}</div>
            </div>
            <div style="background:white;padding:9px;border-radius:8px;border-left:4px solid #8e44ad;">
                <div style="font-size:10px;color:#7f8c8d;font-weight:bold;">SOLO INACTIVIDAD</div>
                <div style="font-size:19px;font-weight:bold;color:#8e44ad;">${ret.countInactividad}</div>
            </div>
            <div style="background:white;padding:9px;border-radius:8px;border-left:4px solid #d35400;">
                <div style="font-size:10px;color:#7f8c8d;font-weight:bold;">SOLO NOTAS ≤4,5</div>
                <div style="font-size:19px;font-weight:bold;color:#d35400;">${ret.countNotas}</div>
            </div>
            <div style="background:white;padding:9px;border-radius:8px;border-left:4px solid #27ae60;">
                <div style="font-size:10px;color:#7f8c8d;font-weight:bold;">CONTACTADOS / PEND.</div>
                <div style="font-size:19px;font-weight:bold;color:#27ae60;">${enviadosTot} <span style="font-size:12px;color:#b9770e;">/ ${pendientesTot} pend.</span></div>
            </div>
        `;

        let cont = document.getElementById('lista-retencion-curso');
        let filtrados = ret.enRiesgo
            .map((est, origIdx) => ({ est, origIdx, reg: obtenerRegistroContacto(curso.idCurso, est) }))
            .filter(({ est, reg }) => {
                if (filtroActual === 'ambos' && est.motivo !== 'ambos') return false;
                if (filtroActual === 'inactividad' && !est.inactivo7) return false;
                if (filtroActual === 'notas' && !est.tieneNotasBajas) return false;
                let fueEnviado = !!(reg && reg.enviado);
                if (filtroContacto === 'pendientes' && fueEnviado) return false;
                if (filtroContacto === 'enviados' && !fueEnviado) return false;
                if (busquedaActual) {
                    let q = busquedaActual.toLowerCase();
                    if (!est.nombre.toLowerCase().includes(q) && !est.correo.toLowerCase().includes(q)) return false;
                }
                return true;
            });

        if (filtrados.length === 0) {
            cont.innerHTML = `<div style="text-align:center;padding:30px;color:#27ae60;font-weight:bold;">✅ No hay estudiantes en alerta para este filtro.</div>`;
            return;
        }

        let rowsHtml = filtrados.map(({ est, origIdx, reg }) => {
            let fueEnviado = !!(reg && reg.enviado);
            let notasHtml = est.notasBajas.length > 0
                ? est.notasBajas.map(n => `<div style="font-size:11px;color:#a04000;">• ${escHtml(n.evalNom)}: <b>${formatearNotaCL(n.nota)}</b></div>`).join('')
                : `<span style="font-size:11px;color:#7f8c8d;">Sin notas ≤ 4,5</span>`;

            let promHtml = est.promedio !== null
                ? `<div style="font-size:11px;margin-top:3px;color:${est.promedio <= UMBRAL_NOTA_BAJA ? '#c0392b' : '#2c3e50'};"><b>Prom. actual:</b> ${formatearNotaCL(est.promedio)}</div>`
                : '';

            return `
                <tr style="border-bottom:1px solid #ecf0f1;background:${fueEnviado ? '#f2fbf5' : 'white'};">
                    <td style="padding:10px;">
                        <div style="font-weight:bold;color:#2c3e50;">👤 ${escHtml(est.nombre)}</div>
                        <div style="font-size:11px;color:#2980b9;">${escHtml(est.correo)}</div>
                    </td>
                    <td style="padding:10px;text-align:center;">${badgeMotivoRetencion(est.motivo)}</td>
                    <td style="padding:10px;text-align:center;font-size:12px;font-weight:bold;color:${est.inactivo7 ? '#c0392b' : '#27ae60'};">${escHtml(est.acceso)}</td>
                    <td style="padding:10px;">${notasHtml}${promHtml}</td>
                    <td style="padding:10px;text-align:center;min-width:125px;">${renderBadgeContacto(cursoIdx, origIdx, curso.idCurso, est)}</td>
                    <td style="padding:10px;text-align:center;min-width:140px;">${renderBotonesCorreoRetencion(cursoIdx, origIdx, est)}</td>
                </tr>
            `;
        }).join('');

        cont.innerHTML = `
            <table style="width:100%;border-collapse:collapse;font-size:12px;">
                <thead>
                    <tr style="background:#34495e;color:white;">
                        <th style="padding:9px;text-align:left;">Estudiante</th>
                        <th style="padding:9px;text-align:center;">Alerta</th>
                        <th style="padding:9px;text-align:center;">Último Acceso</th>
                        <th style="padding:9px;text-align:left;">Detalle Notas (≤ 4,5)</th>
                        <th style="padding:9px;text-align:center;">Estado Contacto</th>
                        <th style="padding:9px;text-align:center;">Enviar Correo</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            </table>
        `;
    }

    window.__MODAL_RET_ACTUAL__ = { cursoIdx, render: renderLista };

    modalDiv.querySelectorAll('#filtros-modal-ret button').forEach(btn => {
        btn.addEventListener('click', () => {
            filtroActual = btn.dataset.f;
            modalDiv.querySelectorAll('#filtros-modal-ret button').forEach(b => {
                b.style.background = 'white';
                b.style.color = b.style.borderColor || '#2c3e50';
            });
            btn.style.background = btn.style.borderColor || '#2c3e50';
            btn.style.color = 'white';
            renderLista();
        });
    });

    document.getElementById('filtro-contacto-modal').addEventListener('change', (e) => {
        filtroContacto = e.target.value;
        renderLista();
    });

    document.getElementById('buscar-est-modal').addEventListener('input', (e) => {
        busquedaActual = e.target.value.trim();
        renderLista();
    });

    renderLista();
};

window.mostrarEstudiantesSinNota = function(datosCodificados) {
    let estudiantes = decodeURIComponent(datosCodificados).split('||');
    let listaHtml = estudiantes.map(e => `<li style="margin-bottom:8px; border-bottom:1px solid #eee; padding-bottom:5px;">👤 ${escHtml(e)}</li>`).join('');
    let div = document.createElement('div');
    div.id = "modal-estudiantes-faltantes";
    div.style = "position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:100000;display:flex;justify-content:center;align-items:center;";
    div.innerHTML = `
        <div style="background:white;padding:25px;border-radius:10px;width:400px;max-height:80vh;display:flex;flex-direction:column;box-shadow:0 10px 30px rgba(0,0,0,0.3);font-family:sans-serif;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:15px;">
                <h3 style="margin:0;color:#c0392b;">Estudiantes sin calificar</h3>
                <button onclick="document.getElementById('modal-estudiantes-faltantes').remove()" style="background:none;border:none;font-size:18px;cursor:pointer;color:#7f8c8d;font-weight:bold;">&times;</button>
            </div>
            <div style="overflow-y:auto;flex-grow:1;border:1px solid #ecf0f1;padding:10px;border-radius:6px;background:#f9fbfc;">
                <ul style="list-style:none;padding:0;margin:0;font-size:13px;color:#2c3e50;">${listaHtml}</ul>
            </div>
            <button onclick="document.getElementById('modal-estudiantes-faltantes').remove()" style="margin-top:15px;padding:10px;background:#34495e;color:white;border:none;border-radius:6px;cursor:pointer;font-weight:bold;">Cerrar Ventana</button>
        </div>
    `;
    document.body.appendChild(div);
};

// =========================================================================
// 📊 DASHBOARD GLOBAL
// =========================================================================

window.mostrarDashboardModal = function(datosExtraidos) {
    let modalPrev = document.getElementById('modal-dashboard');
    if (modalPrev) modalPrev.remove();

    let totalCursos = datosExtraidos.length;
    let cursosCompletos = 0;
    let cursosNotasFaltantes = 0;
    let cursosForosPendientes = 0;
    let docentesInactivos = 0;

    let totalEvalConPlazoVencido = 0;
    let evalVencidasAlDia = 0;
    let totalForosEvaluados = 0;
    let forosAtendidos = 0;

    let totalAlertasRetencion = 0;
    let totalRetContactados = 0;

    let ciclosMap = {
        "1er Ciclo": { total: 0, completos: 0, conNotas: 0, conForos: 0, retencion: 0 },
        "2do Ciclo": { total: 0, completos: 0, conNotas: 0, conForos: 0, retencion: 0 },
        "Semestral": { total: 0, completos: 0, conNotas: 0, conForos: 0, retencion: 0 }
    };

    let docentesAtrasadosMap = {};

    datosExtraidos.forEach(curso => {
        let ciclo = curso.cicloAsignatura || "Semestral";
        if (!ciclosMap[ciclo]) ciclosMap[ciclo] = { total: 0, completos: 0, conNotas: 0, conForos: 0, retencion: 0 };
        ciclosMap[ciclo].total++;

        if (curso.retencion) {
            totalAlertasRetencion += curso.retencion.enRiesgo.length;
            ciclosMap[ciclo].retencion += curso.retencion.enRiesgo.length;
            curso.retencion.enRiesgo.forEach(e => {
                let r = obtenerRegistroContacto(curso.idCurso, e);
                if (r && r.enviado) totalRetContactados++;
            });
        }

        let tieneNotasFaltantes = false;
        let tieneForoFaltante = false;
        let notasFaltantesTotalCurso = 0;
        let evalPendientesLista = [];

        curso.items.forEach(item => {
            if (item.estadoPlazo.codigo === 'completo' || item.estadoPlazo.atrasada) {
                totalEvalConPlazoVencido++;
                if (item.faltan === 0) evalVencidasAlDia++;
            }
            if (item.statusForo !== "No aplica" && !item.statusForo.includes('Aún no inicia')) {
                totalForosEvaluados++;
                if (item.statusForo.includes('✅')) forosAtendidos++;
            }
            if (item.estadoPlazo.atrasada) {
                tieneNotasFaltantes = true;
                notasFaltantesTotalCurso += item.faltan;
                evalPendientesLista.push(`${item.colNom} (${item.faltan} sin nota)`);
            }
            if (item.statusForo && item.statusForo.includes('❌ No')) {
                tieneForoFaltante = true;
            }
        });

        let esInactivo = calcularDiasInactividad(curso.pAcceso) >= 7;
        if (esInactivo) docentesInactivos++;
        if (tieneNotasFaltantes) { cursosNotasFaltantes++; ciclosMap[ciclo].conNotas++; }
        if (tieneForoFaltante) { cursosForosPendientes++; ciclosMap[ciclo].conForos++; }

        let esCompleto = !tieneNotasFaltantes && !tieneForoFaltante && !esInactivo;
        if (esCompleto) { cursosCompletos++; ciclosMap[ciclo].completos++; }

        if (tieneNotasFaltantes || tieneForoFaltante || esInactivo) {
            let keyDocente = (curso.pCorreo && curso.pCorreo.includes('@')) ? curso.pCorreo : curso.pNombre;
            if (!docentesAtrasadosMap[keyDocente]) {
                docentesAtrasadosMap[keyDocente] = {
                    nombre: curso.pNombre,
                    correo: curso.pCorreo,
                    acceso: curso.pAcceso,
                    cAcceso: curso.cAcceso,
                    esInactivo: esInactivo,
                    cursos: []
                };
            }
            docentesAtrasadosMap[keyDocente].cursos.push({
                nombreCurso: curso.nombreCurso,
                ciclo: curso.cicloAsignatura,
                notasFaltantes: notasFaltantesTotalCurso,
                evaluaciones: evalPendientesLista,
                faltaForo: tieneForoFaltante,
                celdaAcciones: curso.celdaAcciones
            });
        }
    });

    let pctCumplimiento = totalCursos > 0 ? Math.round((cursosCompletos / totalCursos) * 100) : 0;
    let pctNotasAlDia = totalEvalConPlazoVencido > 0 ? Math.round((evalVencidasAlDia / totalEvalConPlazoVencido) * 100) : 100;
    let pctForosAlDia = totalForosEvaluados > 0 ? Math.round((forosAtendidos / totalForosEvaluados) * 100) : 100;

    let docentesAtrasadosArr = Object.values(docentesAtrasadosMap).map(d => {
        let totalNotas = d.cursos.reduce((sum, c) => sum + c.notasFaltantes, 0);
        let totalForos = d.cursos.filter(c => c.faltaForo).length;
        let score = totalNotas + (totalForos * 5) + (d.esInactivo ? 10 : 0);
        return { ...d, totalNotas, totalForos, score };
    }).sort((a, b) => b.score - a.score);

    let htmlCiclos = Object.keys(ciclosMap).map(cicloKey => {
        let cData = ciclosMap[cicloKey];
        if (cData.total === 0) return '';
        let pctComp = Math.round((cData.completos / cData.total) * 100);
        return `
            <div style="background:#f8f9fa; border:1px solid #e9ecef; border-radius:8px; padding:15px; margin-bottom:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <strong style="font-size:15px; color:#2c3e50;">📌 ${cicloKey}</strong>
                    <span style="font-size:13px; font-weight:bold; color:#27ae60;">${pctComp}% Cumplimiento Docente</span>
                </div>
                <div style="background:#e0e0e0; border-radius:6px; height:12px; width:100%; overflow:hidden; margin-bottom:8px;">
                    <div style="background:linear-gradient(90deg, #27ae60, #2ecc71); width:${pctComp}%; height:100%;"></div>
                </div>
                <div style="display:flex; gap:15px; font-size:12px; color:#555; flex-wrap:wrap;">
                    <span>📚 Cursos Auditados: <b>${cData.total}</b></span>
                    <span style="color:#27ae60;">✅ Al día: <b>${cData.completos}</b></span>
                    <span style="color:#e67e22;">⚠️ Notas vencidas: <b>${cData.conNotas}</b></span>
                    <span style="color:#c0392b;">💬 Faltan Foros: <b>${cData.conForos}</b></span>
                    <span style="color:#922b21;">🛡️ Alertas Retención: <b>${cData.retencion}</b></span>
                </div>
            </div>
        `;
    }).join('');

    let htmlDocentesAtrasados = docentesAtrasadosArr.length > 0 ? docentesAtrasadosArr.map(doc => {
        let detallesCursos = doc.cursos.map(c => {
            let evalsText = c.evaluaciones.length > 0 ? `<br><small style="color:#e67e22;">• ${escHtml(c.evaluaciones.join(', '))}</small>` : '';
            let foroText = c.faltaForo ? `<br><small style="color:#c0392b;">• Falta moderar foro</small>` : '';
            return `<b>${escHtml(c.nombreCurso)}</b> <span style="font-size:10px; color:#7f8c8d;">(${escHtml(c.ciclo)})</span>${evalsText}${foroText}`;
        }).join('<hr style="border:0; border-top:1px dashed #eee; margin:5px 0;">');
        return `
            <tr>
                <td style="padding:10px; border:1px solid #ddd; font-weight:bold;">${escHtml(doc.nombre)}<br><small style="color:#7f8c8d; font-weight:normal;">${escHtml(doc.correo)}</small></td>
                <td style="padding:10px; border:1px solid #ddd; color:${doc.cAcceso}; font-weight:bold; text-align:center;">${escHtml(doc.acceso)}</td>
                <td style="padding:10px; border:1px solid #ddd; font-size:11px;">${detallesCursos}</td>
                <td style="padding:10px; border:1px solid #ddd; text-align:center; font-weight:bold; color:#c0392b;">${doc.totalNotas}</td>
                <td style="padding:10px; border:1px solid #ddd; text-align:center;">${doc.cursos[0]?.celdaAcciones || '-'}</td>
            </tr>
        `;
    }).join('') : `<tr><td colspan="5" style="text-align:center; padding:20px; color:#27ae60; font-weight:bold;">🎉 ¡Sin alertas! Todos los docentes están al día dentro de los plazos.</td></tr>`;

    let modalDiv = document.createElement('div');
    modalDiv.id = "modal-dashboard";
    modalDiv.style = "position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.6); z-index:100000; display:flex; justify-content:center; align-items:center; font-family:sans-serif;";

    modalDiv.innerHTML = `
        <div style="background:white; border-radius:12px; width:94%; max-width:1200px; max-height:92vh; display:flex; flex-direction:column; box-shadow:0 15px 35px rgba(0,0,0,0.3); overflow:hidden;">
            <div style="background:linear-gradient(135deg, #2c3e50, #1a252f); color:white; padding:18px 25px; display:flex; justify-content:space-between; align-items:center;">
                <div>
                    <h2 style="margin:0; font-size:20px; font-weight:bold;">📊 Dashboard de Control, Ciclos y Retención</h2>
                    <p style="margin:4px 0 0 0; font-size:12px; opacity:0.8;">Solo contabiliza atrasos docentes una vez cumplida la semana posterior al cierre de la evaluación / unidad</p>
                </div>
                <button onclick="document.getElementById('modal-dashboard').remove()" style="background:#e74c3c; color:white; border:none; padding:8px 16px; border-radius:6px; cursor:pointer; font-weight:bold; font-size:13px;">❌ Cerrar</button>
            </div>
            <div style="overflow-y:auto; padding:25px; background:#f4f6f9; flex-grow:1;">
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap:12px; margin-bottom:25px;">
                    <div style="background:white; padding:14px; border-radius:10px; border-left:5px solid #2980b9; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                        <span style="font-size:10px; color:#7f8c8d; font-weight:bold; text-transform:uppercase;">Total Asignaturas</span>
                        <div style="font-size:24px; font-weight:bold; color:#2c3e50; margin-top:4px;">${totalCursos}</div>
                    </div>
                    <div style="background:white; padding:14px; border-radius:10px; border-left:5px solid #27ae60; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                        <span style="font-size:10px; color:#7f8c8d; font-weight:bold; text-transform:uppercase;">Cursos al Día</span>
                        <div style="font-size:24px; font-weight:bold; color:#27ae60; margin-top:4px;">${cursosCompletos} (${pctCumplimiento}%)</div>
                    </div>
                    <div style="background:white; padding:14px; border-radius:10px; border-left:5px solid #e67e22; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                        <span style="font-size:10px; color:#7f8c8d; font-weight:bold; text-transform:uppercase;">Notas Vencidas</span>
                        <div style="font-size:24px; font-weight:bold; color:#e67e22; margin-top:4px;">${cursosNotasFaltantes}</div>
                    </div>
                    <div style="background:white; padding:14px; border-radius:10px; border-left:5px solid #c0392b; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                        <span style="font-size:10px; color:#7f8c8d; font-weight:bold; text-transform:uppercase;">Pendiente Foros</span>
                        <div style="font-size:24px; font-weight:bold; color:#c0392b; margin-top:4px;">${cursosForosPendientes}</div>
                    </div>
                    <div style="background:white; padding:14px; border-radius:10px; border-left:5px solid #8e44ad; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                        <span style="font-size:10px; color:#7f8c8d; font-weight:bold; text-transform:uppercase;">Docentes Inactivos</span>
                        <div style="font-size:24px; font-weight:bold; color:#8e44ad; margin-top:4px;">${docentesInactivos}</div>
                    </div>
                    <div style="background:white; padding:14px; border-radius:10px; border-left:5px solid #922b21; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                        <span style="font-size:10px; color:#7f8c8d; font-weight:bold; text-transform:uppercase;">Retención (Contact.)</span>
                        <div style="font-size:24px; font-weight:bold; color:#922b21; margin-top:4px;">${totalAlertasRetencion} <span style="font-size:11px;font-weight:normal;color:#27ae60;">(${totalRetContactados} ✅)</span></div>
                    </div>
                </div>

                <div style="display:grid; grid-template-columns: 1fr 1fr; gap:20px; margin-bottom:25px;">
                    <div style="background:white; padding:18px; border-radius:10px; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                        <h4 style="margin:0 0 10px 0; color:#2c3e50; font-size:14px;">📝 Cumplimiento de Plazo de Calificaciones</h4>
                        <div style="font-size:22px; font-weight:bold; color:#2980b9; margin-bottom:8px;">${pctNotasAlDia}% al Día</div>
                        <div style="background:#e0e0e0; border-radius:6px; height:10px; overflow:hidden;">
                            <div style="background:#2980b9; width:${pctNotasAlDia}%; height:100%;"></div>
                        </div>
                        <p style="font-size:11px; color:#7f8c8d; margin:8px 0 0 0;">${evalVencidasAlDia} de ${totalEvalConPlazoVencido} evaluaciones con plazo docente cumplido están 100% calificadas.</p>
                    </div>
                    <div style="background:white; padding:18px; border-radius:10px; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                        <h4 style="margin:0 0 10px 0; color:#2c3e50; font-size:14px;">💬 Cobertura de Moderación en Foros</h4>
                        <div style="font-size:22px; font-weight:bold; color:#8e44ad; margin-bottom:8px;">${pctForosAlDia}% de Foros Atendidos</div>
                        <div style="background:#e0e0e0; border-radius:6px; height:10px; overflow:hidden;">
                            <div style="background:#8e44ad; width:${pctForosAlDia}%; height:100%;"></div>
                        </div>
                        <p style="font-size:11px; color:#7f8c8d; margin:8px 0 0 0;">${forosAtendidos} de ${totalForosEvaluados} foros ya iniciados registran respuestas del docente.</p>
                    </div>
                </div>

                <div style="background:white; border-radius:10px; padding:20px; margin-bottom:25px; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                    <h3 style="margin:0 0 15px 0; color:#2c3e50; font-size:16px; border-bottom:2px solid #ecf0f1; padding-bottom:8px;">📈 Desglose y Avance por Ciclo Académico</h3>
                    ${htmlCiclos}
                </div>

                <div style="background:white; border-radius:10px; padding:20px; box-shadow:0 2px 8px rgba(0,0,0,0.05);">
                    <h3 style="margin:0 0 15px 0; color:#2c3e50; font-size:16px; border-bottom:2px solid #ecf0f1; padding-bottom:8px;">🚨 Matriz Prioritaria de Intervención Docente</h3>
                    <div style="overflow-x:auto;">
                        <table style="width:100%; border-collapse:collapse; font-size:12px;">
                            <thead>
                                <tr style="background:#2c3e50; color:white;">
                                    <th style="padding:10px; text-align:left;">Docente</th>
                                    <th style="padding:10px; text-align:center;">Último Acceso</th>
                                    <th style="padding:10px; text-align:left;">Asignaturas y Pendientes Vencidos</th>
                                    <th style="padding:10px; text-align:center;">Total Sin Nota (Venc.)</th>
                                    <th style="padding:10px; text-align:center;">Acciones Recomendadas</th>
                                </tr>
                            </thead>
                            <tbody>${htmlDocentesAtrasados}</tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(modalDiv);
};

// =========================================================================
// 🖥️ PANEL DE INICIO
// =========================================================================

function iniciarPanelUI(){
    document.body.innerHTML=`<div id="panel-auditoria" style="position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(245,247,250,0.98);z-index:9999;display:flex;justify-content:center;align-items:center;font-family:sans-serif;overflow-y:auto;"><div style="background:white;padding:35px;border-radius:12px;box-shadow:0 10px 25px rgba(0,0,0,0.1);text-align:center;width:480px;border:1px solid #e1e8ed;max-height:95vh;overflow-y:auto;"><h2 style="background:linear-gradient(135deg,#cc609b,#ff89c9);-webkit-background-clip:text;-webkit-text-fill-color:transparent;color:#cc609b;margin:0 0 10px 0;font-size:26px;font-weight:bold;letter-spacing:-0.5px;">Revisor eCampus (Escuela de Psicología)</h2><p style="color:#555;font-size:15px;margin:0 0 20px 0;font-weight:bold;">Auditoría Docente + Retención Estudiantil</p><button id="btnGeneral" style="width:100%;background:#27ae60;color:white;border:none;padding:14px;font-size:15px;font-weight:bold;border-radius:8px;cursor:pointer;margin-bottom:20px;transition:0.2s;">🚀 Revisión General y Retención</button><div style="border-top:2px dashed #e1e8ed;margin:20px 0;"></div><h3 style="color:#7f8c8d;font-size:14px;margin-bottom:12px;text-align:left;font-weight:bold;">🔍 Búsqueda Rápida por Estudiante:</h3><input type="email" id="correoEstudiante" placeholder="Correo exacto del estudiante" style="width:100%;padding:11px;box-sizing:border-box;border:2px solid #bdc3c7;border-radius:8px;font-size:13px;margin-bottom:15px;outline:none;"><button id="btnEstudiante" style="width:100%;background:#2980b9;color:white;border:none;padding:14px;font-size:15px;font-weight:bold;border-radius:8px;cursor:pointer;transition:0.2s;">👤 Buscar en Todas las Aulas</button></div></div>`;
    document.getElementById('btnGeneral').addEventListener('click',()=>ejecutarExtractor(null));
    document.getElementById('btnEstudiante').addEventListener('click',()=>{
        let correo=document.getElementById('correoEstudiante').value.trim().toLowerCase();
        if(!correo||!correo.includes('@')){alert("Por favor, ingrese una dirección válida.");return;}
        ejecutarExtractor(correo);
    });
}

// =========================================================================
// ⚙️ MOTOR DE EXTRACCIÓN PRINCIPAL
// =========================================================================

async function ejecutarExtractor(estudianteObjetivo){
    let esBusquedaEstudiante = estudianteObjetivo !== null;
    let datosExtraidos = [];

    document.body.innerHTML=`<div style='position:fixed;top:0;left:0;width:100%;height:100%;background:white;z-index:9999;padding:50px;font-family:sans-serif;text-align:center;'><h2>${esBusquedaEstudiante?'🔍 Buscando estudiante...':'REVISANDO ASIGNATURAS Y RETENCIÓN'}</h2><div style='width:80%;background:#eee;height:20px;margin:20px auto;border-radius:10px;overflow:hidden;'><div id='p' style='width:0%;background:#2980b9;height:100%;transition:0.3s;'></div></div><p id='s'>Mapeando ciclos, unidades, plazos de evaluación y alertas estudiantiles...</p><p id='pct'>0%</p></div>`;

    for(let i=0; i<ids.length; i++){
        try{
            await esperar(250);

            let r = await fetchSeguro(`https://e-campus.uniacc.cl/grade/report/grader/index.php?id=${ids[i]}&perpage=5000&collapsed=0`);
            if(!r.ok) continue;

            let textGrader = await r.text();
            if(textGrader.includes("login/index.php")) {
                alert("⚠️ Su sesión de eCampus ha expirado. Por favor inicie sesión nuevamente.");
                location.reload();
                return;
            }
            if(esBusquedaEstudiante && !textGrader.toLowerCase().includes(estudianteObjetivo)){
                document.getElementById('p').style.width=((i+1)/ids.length*100)+"%";
                document.getElementById('pct').textContent=`${i+1}/${ids.length} Aulas`;
                continue;
            }

            let d = new DOMParser().parseFromString(textGrader,"text/html");
            let nombreCurso = d.querySelector("h1")?.textContent.split('\n')[0].trim() || ("ID " + ids[i]);
            document.getElementById('p').style.width=((i+1)/ids.length*100)+"%";
            document.getElementById('pct').textContent=`${i+1}/${ids.length} Aulas`;
            document.getElementById('s').textContent="Procesando: " + nombreCurso;

            let linkAsignatura = `<a href="https://e-campus.uniacc.cl/course/view.php?id=${ids[i]}" target="_blank" style="color:#2980b9; text-decoration:none;">${escHtml(nombreCurso)}</a>`;

            // 1. PARTICIPANTES
            let pNombre="No asignado", pCorreo="No disponible", pAcceso="Nunca ha ingresado", pId=null;
            let estudiantesPorId = {};
            let estudiantesPorNombre = {};
            let listaEstudiantesCurso = [];

            let rProf = await fetchSeguro(`https://e-campus.uniacc.cl/user/index.php?id=${ids[i]}&perpage=5000`);
            if(rProf.ok){
                let dProf = new DOMParser().parseFromString(await rProf.text(),"text/html");
                let idxAcceso = -1;
                let idxRoles = -1;

                dProf.querySelectorAll('#participants thead th, .userlist table thead th').forEach((th, idx)=>{
                    let textTh = normalizarTexto(th.textContent);
                    if(textTh.includes("acceso") || textTh.includes("ultimo")) idxAcceso = idx;
                    if(textTh.includes("rol")) idxRoles = idx;
                });

                let filasParticipantes = dProf.querySelectorAll('#participants tbody tr, .userlist table tbody tr');
                for(let row of filasParticipantes){
                    let linkNombre = row.querySelector('a[href*="user/view.php"], a[href*="user/profile.php"]');
                    if(!linkNombre) continue;

                    let textoFila = normalizarTexto(row.textContent);
                    let textoRol = (idxRoles !== -1 && row.cells[idxRoles]) ? normalizarTexto(row.cells[idxRoles].textContent) : textoFila;

                    let esProfesor = /(profesor|docente|tutor)/.test(textoRol);
                    let esAdminOStaff = /(gestor|coordinador|administrador|director|ayudante|editor)/.test(textoRol);
                    let esEstudiante = textoRol.includes("estudiante") || textoRol.includes("alumno") || textoRol.includes("student") || (!esProfesor && !esAdminOStaff);

                    let matchId = linkNombre.href.match(/[?&]id=(\d+)/);
                    let uid = matchId ? matchId[1] : null;
                    let matchCorreo = row.innerHTML.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,6}/);
                    let celdaAcceso = (idxAcceso !== -1 && row.cells[idxAcceso]) ? row.cells[idxAcceso] : row.querySelector('.column-lastaccess');
                    let txtAcceso = celdaAcceso ? (celdaAcceso.textContent || "").trim() : "Sin registro";

                    let clonL = linkNombre.cloneNode(true);
                    clonL.querySelectorAll('.userinitials, .initials, .sr-only, .accesshide').forEach(el => el.remove());
                    let rawName = (clonL.textContent || "").replace(/\s+/g, ' ').trim();

                    if(esProfesor){
                        if(pId === null){
                            pId = uid;
                            if(rawName.toLowerCase().startsWith("bp") && rawName.length > 5) rawName = rawName.substring(2).trim();
                            pNombre = rawName;
                            if(matchCorreo) pCorreo = matchCorreo[0];
                            if(txtAcceso !== "") pAcceso = txtAcceso;
                        }
                    } else if (esEstudiante) {
                        let diasInactivo = calcularDiasInactividad(txtAcceso);
                        let estObj = {
                            id: uid,
                            nombre: rawName,
                            correo: matchCorreo ? matchCorreo[0] : "",
                            acceso: txtAcceso || "Sin registro",
                            diasInactivo: diasInactivo,
                            inactivo7: diasInactivo >= UMBRAL_INACTIVIDAD_ESTUDIANTE,
                            todasLasNotas: [],
                            notasBajas: [],
                            promedio: null,
                            tieneNotasBajas: false,
                            motivo: null
                        };
                        listaEstudiantesCurso.push(estObj);
                        if(uid) estudiantesPorId[uid] = estObj;
                        estudiantesPorNombre[normalizarTexto(rawName)] = estObj;
                    }
                }
            }

            // 2. ESTRUCTURA DE UNIDADES Y FECHAS DE PORTADA DEL CURSO
            let rCurso = await fetchSeguro(`https://e-campus.uniacc.cl/course/view.php?id=${ids[i]}`);
            let dCurso = new DOMParser().parseFromString(rCurso.ok ? await rCurso.text() : "", "text/html");
            let { arregloUnidades, mapaActividadUnidad, mapaActividadFechas, mapaActividadTipo } = extraerEstructuraCurso(dCurso);

            // 3. SELECCIÓN DE EVALUACIONES DEL LIBRO DE CALIFICACIONES
            let filaMaestra = Array.from(d.querySelectorAll('table tr')).find(f =>
                (f.textContent || "").includes("Nombre / Apellido") || (f.textContent || "").includes("Dirección de correo")
            );

            if(filaMaestra){
                let colValidas = [];
                const modsEvaluables = new Set(['assign', 'quiz', 'forum', 'workshop', 'lti', 'hvp', 'turnitintooltwo', 'lesson', 'scorm']);

                Array.from(filaMaestra.cells).forEach((celda, idx) => {
                    if (celda.classList.contains('cat') || celda.classList.contains('course') || celda.classList.contains('range')) return;

                    let nom = (celda.textContent || "")
                        .replace(/Vista única|Ascendente|Descendente|Colapsar|Expandir columna/gi, '')
                        .trim().split('\n')[0].trim();
                    let nomNorm = normalizarTexto(nom);
                    if (!nomNorm) return;

                    let esExcluido = /\b(total|promedio|ad|diagnostico|diagnostica|entrada|caracterizacion|encuesta|asistencia|repeticion|nota final|calificacion final|categoria)\b|total del curso|total de la categoria/i.test(nomNorm);
                    if (esExcluido) return;

                    let linkActividad = celda.querySelector('a[href*="mod/"]');
                    let actId = null;
                    let tipoMod = null;
                    if (linkActividad) {
                        let matchMod = linkActividad.href.match(/\/mod\/([a-z0-9_]+)\/.*[?&]id=(\d+)/i);
                        if (matchMod) {
                            tipoMod = matchMod[1].toLowerCase();
                            actId = matchMod[2];
                        } else {
                            let matchId = linkActividad.href.match(/[?&]id=(\d+)/);
                            if (matchId) actId = matchId[1];
                        }
                    }
                    if (!tipoMod && actId && mapaActividadTipo[actId]) tipoMod = mapaActividadTipo[actId];

                    let esForo = tipoMod === 'forum' || /\bforo\b/i.test(nomNorm);
                    if (esForo) {
                        if (/\bad\b|diagnost|entrada|presentac|bienvenid|consult|duda|aviso|novedad|cafeter|social|orientac|tecnic/i.test(nomNorm)) {
                            return;
                        }
                        let esSalaDeClase = /sala de clase/i.test(nomNorm);
                        let numUnidadNombre = obtenerNumeroUnidad(nom);
                        let unidadMapa = actId ? mapaActividadUnidad[actId] : null;
                        let tieneUnidadNombre = /unidad|\bu\d+\b|sumativ|formativ|evaluad/i.test(nomNorm);
                        let esForoValido = esSalaDeClase || (numUnidadNombre !== null && numUnidadNombre > 0) || (unidadMapa !== null && unidadMapa > 0) || tieneUnidadNombre;
                        if (!esForoValido) return;
                    }

                    let esPorMod = tipoMod && modsEvaluables.has(tipoMod);
                    let esPorPalabra = /foro|control|evaluaci|examen|sumativ|formativ|tarea|unidad|prueba|cuestionario|final|proyecto|integraci|taller|trabajo|informe|ensayo|caso|infograf|video|mapa|entrega|actividad|certamen|solemne|analisis|avance|portafolio|sintesis|resena/i.test(nomNorm);

                    if (esPorMod || esPorPalabra) {
                        let unidadAsignada = asignarUnidad(nom, colValidas.length, arregloUnidades.length, actId, mapaActividadUnidad);
                        let tipoInfo = clasificarTipoEvaluacion(nomNorm, tipoMod);
                        if (actId && !mapaActividadUnidad[actId]) mapaActividadUnidad[actId] = unidadAsignada;
                        colValidas.push({
                            idx: idx,
                            nom: nom,
                            nomNorm: nomNorm,
                            urlDirecta: linkActividad ? linkActividad.href : null,
                            actId: actId,
                            tipoMod: tipoMod,
                            esFormativa: /formativ/i.test(nomNorm),
                            unidadAsignada: unidadAsignada,
                            tipoInfo: tipoInfo
                        });
                    }
                });

                let filasDatos = d.querySelectorAll('table tbody tr');

                let unidadesConSumativa = new Set(colValidas.filter(c => !c.esFormativa).map(c => c.unidadAsignada));
                colValidas = colValidas.filter(col => {
                    if (!col.esFormativa) return true;
                    if (!unidadesConSumativa.has(col.unidadAsignada)) return true;
                    for (let row of filasDatos) {
                        if (row.querySelector('a[href*="user/view.php"], a[href*="user/profile.php"]')) {
                            if (parsearNotaCelda(row.cells[col.idx]) !== null) return true;
                        }
                    }
                    return false;
                });

                // 🎯 ORDENAMIENTO POR TIPO DE EVALUACIÓN Y LUEGO POR UNIDAD
                colValidas.sort((a, b) =>
                    (a.tipoInfo.orden - b.tipoInfo.orden) ||
                    (a.unidadAsignada - b.unidadAsignada) ||
                    (a.idx - b.idx)
                );

                // 🔍 CONSULTA PROLIJA DE PLAZOS DENTRO DE CADA EVALUACIÓN (solo si la portada no mostraba cierre)
                let colsSinCierre = colValidas.filter(c =>
                    c.urlDirecta &&
                    c.actId &&
                    c.tipoMod !== 'forum' && // los foros se inspeccionan abajo y reutilizan su HTML
                    !(mapaActividadFechas[c.actId] && mapaActividadFechas[c.actId].cierre)
                );
                // Procesar en lotes pequeños de 3 para mantener velocidad y resguardo de red
                for (let b = 0; b < colsSinCierre.length; b += 3) {
                    let lote = colsSinCierre.slice(b, b + 3);
                    await Promise.all(lote.map(async col => {
                        try {
                            let rAct = await fetchSeguro(col.urlDirecta);
                            if (!rAct.ok) return;
                            let dAct = new DOMParser().parseFromString(await rAct.text(), "text/html");
                            let fechasPag = extraerFechasDesdePaginaActividad(dAct);
                            if (fechasPag.apertura || fechasPag.cierre) {
                                let prev = mapaActividadFechas[col.actId] || {};
                                mapaActividadFechas[col.actId] = {
                                    apertura: prev.apertura || fechasPag.apertura || null,
                                    cierre: prev.cierre || fechasPag.cierre || null,
                                    aperturaDate: null,
                                    cierreDate: null
                                };
                            }
                        } catch (e) {}
                    }));
                    if (b + 3 < colsSinCierre.length) await esperar(120);
                }

                // 4. RESOLVER TODAS LAS FECHAS REALES (UNIDADES + EVALUACIONES) Y CLASIFICAR CICLO
                let { cadenciaDias } = resolverFechasYUnidadesCurso(arregloUnidades, mapaActividadFechas, mapaActividadUnidad);
                let resCiclo = determinarCicloAsignatura(nombreCurso, arregloUnidades, mapaActividadFechas, cadenciaDias);
                let cicloAsignatura = resCiclo.ciclo;
                let detalleCiclo = resCiclo.detalle;

                // Combinar Inicio/Término de Unidad + Plazo propio de Evaluación => Plazo Máximo Docente (+7 días)
                const resolverPlazosColumna = (col, fechasExtraForo = null) => {
                    let uObj = arregloUnidades.find(u => u.numeroUnidad === col.unidadAsignada) || arregloUnidades[col.unidadAsignada - 1];
                    let actFechas = col.actId ? mapaActividadFechas[col.actId] : null;

                    let uInicio = uObj ? uObj.inicioDate : null;
                    let uTermino = uObj ? uObj.terminoDate : null;

                    let eApertura = actFechas ? actFechas.aperturaDate : null;
                    let eCierre = actFechas ? actFechas.cierreDate : null;

                    // Si el foro trajo cierre propio desde su página, convertirlo con el mismo criterio
                    if (!eCierre && fechasExtraForo && fechasExtraForo.cierre) {
                        let inf = extraerInfoFecha(fechasExtraForo.cierre, uInicio ? uInicio.getFullYear() : new Date().getFullYear());
                        if (inf) eCierre = finDeDia(inf.fecha);
                    }
                    if (!eApertura && fechasExtraForo && fechasExtraForo.apertura) {
                        let inf = extraerInfoFecha(fechasExtraForo.apertura, uInicio ? uInicio.getFullYear() : new Date().getFullYear());
                        if (inf) eApertura = inicioDeDia(inf.fecha);
                    }

                    // Validar coherencia de la fecha de evaluación respecto a la unidad (evitar fechas viejas de cursos clonados)
                    const esFechaCoherente = (fechaEval) => {
                        if (!fechaEval) return false;
                        if (uInicio) {
                            let difIni = diffDiasCalendario(fechaEval, uInicio);
                            // Coherente si no está más de 15 días antes de que abra la unidad ni más de 90 días después
                            if (difIni < -15 || difIni > 90) return false;
                        }
                        return true;
                    };

                    if (!esFechaCoherente(eApertura)) eApertura = null;
                    if (!esFechaCoherente(eCierre)) eCierre = null;

                    let fInicio = eApertura || uInicio || null;
                    let fTermino = null;
                    let origenCierre = "";

                    if (eCierre) {
                        fTermino = finDeDia(eCierre);
                        origenCierre = "eval.";
                    } else if (uTermino) {
                        fTermino = finDeDia(uTermino);
                        origenCierre = "unidad";
                    } else if (fInicio) {
                        let durEst = cadenciaDias >= 7 ? cadenciaDias : (cicloAsignatura === "Semestral" ? 28 : 14);
                        fTermino = sumarDias(fInicio, durEst - 1, true);
                        origenCierre = "est.";
                    }

                    // Plazo docente: máximo 7 días calendario posteriores al cierre de la evaluación/unidad
                    let fLimite = fTermino ? sumarDias(fTermino, PLAZO_DOCENTE_DIAS, true) : null;

                    // Formato claro para auditar unidad + cierre considerado + límite docente
                    let lineas = [];
                    if (uInicio || uTermino) {
                        lineas.push(`<b>U${col.unidadAsignada}:</b> ${uInicio ? formatearFechaCorta(uInicio) : '?'} → ${uTermino ? formatearFechaCorta(uTermino) : '?'}`);
                    }
                    if (fTermino) {
                        lineas.push(`<b>Cierre (${origenCierre}):</b> ${formatearFechaCorta(fTermino)}`);
                    } else {
                        lineas.push(`<b>Cierre:</b> No especificado`);
                    }
                    if (fLimite) {
                        lineas.push(`<span style="color:#5d6d7e;font-size:10px;"><b>Plazo docente (+7d):</b> ${formatearFechaCorta(fLimite)}</span>`);
                    }

                    return { fInicio, fTermino, fLimite, fechasStr: lineas.join('<br>') };
                };

                if(esBusquedaEstudiante){
                    let filaEstudiante = Array.from(filasDatos).find(row =>
                        (row.innerHTML.toLowerCase().includes(estudianteObjetivo)) ||
                        (row.textContent || "").toLowerCase().includes(estudianteObjetivo)
                    );
                    if(filaEstudiante && colValidas.length > 0){
                        let cursoObj = { nombreCurso, linkAsignatura, cicloAsignatura, detalleCiclo, pNombre, items: [] };
                        for(let col of colValidas){
                            let notaNum = parsearNotaCelda(filaEstudiante.cells[col.idx]);
                            let notaTexto = notaNum !== null ? formatearNotaCL(notaNum) : "-";

                            let uObjTmp = arregloUnidades.find(u => u.numeroUnidad === col.unidadAsignada) || arregloUnidades[col.unidadAsignada - 1];
                            let statusForo = "No aplica";
                            let fechasForo = null;
                            if(col.tipoMod === 'forum' || /foro/i.test(col.nom)) {
                                let resForo = await verificarEstadoForo(col, ids[i], pNombre, pId, dCurso, uObjTmp?.inicioDate || null);
                                statusForo = resForo.html;
                                fechasForo = resForo.fechas;
                            }

                            let { fechasStr } = resolverPlazosColumna(col, fechasForo);
                            let nombreCorto = generarNombreCorto(col.nom, col.unidadAsignada);
                            cursoObj.items.push({
                                colNom: nombreCorto,
                                tipoInfo: col.tipoInfo,
                                statusForo,
                                notaTexto,
                                fechasStr
                            });
                        }
                        if(cursoObj.items.length > 0) datosExtraidos.push(cursoObj);
                    }
                } else {
                    let filasAImprimir = [];

                    for(let col of colValidas){
                        let faltan = 0, totalAlumnos = 0;
                        let estudiantesSinNota = [];
                        let nombreCorto = generarNombreCorto(col.nom, col.unidadAsignada);

                        filasDatos.forEach(row => {
                            let linkEstudiante = row.querySelector('a[href*="user/view.php"], a[href*="user/profile.php"]');
                            if(!linkEstudiante) return;

                            totalAlumnos++;
                            let nota = parsearNotaCelda(row.cells[col.idx]);

                            let clonEst = linkEstudiante.cloneNode(true);
                            clonEst.querySelectorAll('.userinitials, .initials, .sr-only, .accesshide').forEach(el => el.remove());
                            let nombreEst = (clonEst.textContent || "").replace(/\s+/g, ' ').trim();
                            let matchUid = linkEstudiante.href.match(/[?&]id=(\d+)/);
                            let uidEst = matchUid ? matchUid[1] : null;

                            if(nota === null){
                                faltan++;
                                estudiantesSinNota.push(nombreEst);
                            } else {
                                let estReg = (uidEst && estudiantesPorId[uidEst]) || estudiantesPorNombre[normalizarTexto(nombreEst)];
                                if(!estReg) {
                                    let matchMailFila = row.innerHTML.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,6}/);
                                    estReg = {
                                        id: uidEst,
                                        nombre: nombreEst,
                                        correo: matchMailFila ? matchMailFila[0] : "",
                                        acceso: "Sin registro",
                                        diasInactivo: -1,
                                        inactivo7: false,
                                        todasLasNotas: [],
                                        notasBajas: [],
                                        promedio: null,
                                        tieneNotasBajas: false,
                                        motivo: null
                                    };
                                    listaEstudiantesCurso.push(estReg);
                                    if(uidEst) estudiantesPorId[uidEst] = estReg;
                                    estudiantesPorNombre[normalizarTexto(nombreEst)] = estReg;
                                }
                                estReg.todasLasNotas.push({ evalNom: nombreCorto, nota: nota });
                                if(nota <= UMBRAL_NOTA_BAJA) {
                                    estReg.notasBajas.push({ evalNom: nombreCorto, nota: nota });
                                }
                            }
                        });

                        if(totalAlumnos > 0){
                            let uObjTmp = arregloUnidades.find(u => u.numeroUnidad === col.unidadAsignada) || arregloUnidades[col.unidadAsignada - 1];
                            let statusForo = "No aplica";
                            let fechasForo = null;
                            if(col.tipoMod === 'forum' || /foro/i.test(col.nom)) {
                                let resForo = await verificarEstadoForo(col, ids[i], pNombre, pId, dCurso, uObjTmp?.inicioDate || null);
                                statusForo = resForo.html;
                                fechasForo = resForo.fechas;
                            }

                            let { fInicio, fTermino, fLimite, fechasStr } = resolverPlazosColumna(col, fechasForo);
                            let rendimiento = Math.round((totalAlumnos - faltan) / totalAlumnos * 100);
                            let estadoPlazo = evaluarEstadoPlazoNotas(faltan, rendimiento, fInicio, fTermino, fLimite);

                            filasAImprimir.push({
                                colNom: nombreCorto,
                                tipoInfo: col.tipoInfo,
                                unidad: col.unidadAsignada,
                                statusForo: statusForo,
                                faltan: faltan,
                                totalAlumnos: totalAlumnos,
                                rendimiento: rendimiento,
                                fechasStr: fechasStr,
                                estudiantesSinNota: estudiantesSinNota,
                                fLimite: fLimite,
                                estadoPlazo: estadoPlazo
                            });
                        }
                    }

                    // CONSOLIDAR RETENCIÓN DEL CURSO
                    let enRiesgo = [];
                    let countAmbos = 0, countInactividad = 0, countNotas = 0;

                    listaEstudiantesCurso.forEach(est => {
                        if (est.todasLasNotas.length > 0) {
                            let suma = est.todasLasNotas.reduce((acc, x) => acc + x.nota, 0);
                            est.promedio = Math.round((suma / est.todasLasNotas.length) * 10) / 10;
                        }
                        est.tieneNotasBajas = est.notasBajas.length > 0 || (est.promedio !== null && est.promedio <= UMBRAL_NOTA_BAJA);

                        if (est.inactivo7 && est.tieneNotasBajas) {
                            est.motivo = 'ambos'; countAmbos++; enRiesgo.push(est);
                        } else if (est.inactivo7) {
                            est.motivo = 'inactividad'; countInactividad++; enRiesgo.push(est);
                        } else if (est.tieneNotasBajas) {
                            est.motivo = 'notas'; countNotas++; enRiesgo.push(est);
                        }
                    });

                    const pesoMotivo = { ambos: 3, inactividad: 2, notas: 1 };
                    enRiesgo.sort((a, b) => {
                        if (pesoMotivo[b.motivo] !== pesoMotivo[a.motivo]) return pesoMotivo[b.motivo] - pesoMotivo[a.motivo];
                        if (b.diasInactivo !== a.diasInactivo) return b.diasInactivo - a.diasInactivo;
                        return (a.promedio ?? 7) - (b.promedio ?? 7);
                    });

                    let retencionCurso = {
                        totalEstudiantes: listaEstudiantesCurso.length,
                        enRiesgo,
                        countAmbos,
                        countInactividad,
                        countNotas
                    };

                    if(filasAImprimir.length > 0) {
                        let cursoIdx = datosExtraidos.length;
                        let cAcceso = configurarColorAcceso(pAcceso);
                        let cursoObj = {
                            idCurso: ids[i],
                            nombreCurso,
                            linkAsignatura,
                            cicloAsignatura,
                            detalleCiclo,
                            pNombre,
                            pCorreo,
                            pAcceso,
                            cAcceso,
                            items: filasAImprimir,
                            retencion: retencionCurso
                        };

                        let cursoFaltanNotas = filasAImprimir.some(item => item.estadoPlazo.atrasada);
                        let cursoFaltaForo = filasAImprimir.some(item => item.statusForo.includes('❌ No'));
                        let sinAcceso7Dias = calcularDiasInactividad(pAcceso) >= 7;

                        let textoExplicacionCeros = "En caso de haber revisado todos los trabajos, y que aun falten notas, es porque debe ingresar el 1,0 a aquellos estudiantes que no hayan entregado la evaluación. Esto se puede hacer a través de la rúbrica (marcando todos los puntajes mínimos) o editando el libro de calificaciones e ingresando directamente el 1,0 en aquellas casillas vacías.";

                        let resumenNotasFaltantes = "";
                        let resumenNotasTodoPendiente = "";
                        let tieneNotasParaTodoPendiente = false;

                        filasAImprimir.forEach(item => {
                            if(item.estadoPlazo.atrasada) {
                                let textoLinea = `\n - ${item.colNom}: faltan ${item.faltan} estudiante${item.faltan > 1 ? 's' : ''}`;
                                resumenNotasFaltantes += textoLinea;
                                if(item.tipoInfo.etiqueta !== 'Formativa') {
                                    resumenNotasTodoPendiente += textoLinea;
                                    tieneNotasParaTodoPendiente = true;
                                }
                            }
                        });

                        let arrayBotones = [];

                        let nAlertas = retencionCurso.enRiesgo.length;
                        let nEnviados = retencionCurso.enRiesgo.filter(e => {
                            let reg = obtenerRegistroContacto(ids[i], e);
                            return reg && reg.enviado;
                        }).length;
                        let nPendientes = nAlertas - nEnviados;

                        let bgRet = '#27ae60';
                        let txtRet = '🛡️ Retención (0)';
                        if (nAlertas > 0) {
                            if (nPendientes === 0) {
                                bgRet = '#27ae60';
                                txtRet = `🛡️ Retención (${nAlertas} ✅)`;
                            } else {
                                bgRet = retencionCurso.countAmbos > 0 ? '#922b21' : '#d35400';
                                txtRet = nEnviados > 0
                                    ? `🛡️ Ret. (${nPendientes} pend./${nAlertas})`
                                    : `🛡️ Retención (${nAlertas})`;
                            }
                        }
                        arrayBotones.push(`<button id="btn-ret-curso-${cursoIdx}" onclick="window.mostrarModalRetencionCurso(${cursoIdx})" style="display:inline-block;width:120px;padding:6px;background:${bgRet};color:white;border:none;border-radius:4px;font-size:11px;font-weight:bold;text-align:center;cursor:pointer;">${txtRet}</button>`);
                        arrayBotones.push(`<div style="height:4px; border-bottom:1px dashed #ccc; margin-bottom:4px;"></div>`);

                        let listaPendientesMaestra = [];
                        if(sinAcceso7Dias) listaPendientesMaestra.push("- Regularizar su acceso a la plataforma (registra alerta de inactividad).");
                        if(cursoFaltaForo) listaPendientesMaestra.push("- Participación, respuesta o moderación en los foros de discusión.");
                        if(tieneNotasParaTodoPendiente) listaPendientesMaestra.push("- Ingreso de calificaciones pendientes en el libro de notas (plazo de 7 días cumplido).");

                        let enc = s => encodeURIComponent(s).replace(/'/g, "%27");
                        let safeCorreo = enc(pCorreo);

                        if(listaPendientesMaestra.length > 0 && pCorreo.includes('@')) {
                            let subjTodo = enc(`Recordatorio de Pendientes Urgentes - ${nombreCurso}`);
                            let intro = enc(`Estimado/a ${pNombre},\n\nJunto con saludar, le escribo para comunicarle que la plataforma registra las siguientes actividades pendientes por regularizar en la asignatura ${nombreCurso}:\n\n${listaPendientesMaestra.join('\n')}`);
                            let detalles = enc(tieneNotasParaTodoPendiente ? `\n\nActividades con calificaciones pendientes:${resumenNotasTodoPendiente}` : '');
                            let explicacion = enc(tieneNotasParaTodoPendiente ? `\n\n${textoExplicacionCeros}` : '');
                            let despedida = enc(`\n\nLe recordamos la importancia de mantener estas actividades al día para el correcto seguimiento de nuestros estudiantes.\n\nQuedo atento/a ante cualquier duda o inconveniente técnico.\n\nSaludos cordiales.`);

                            arrayBotones.push(`<button onclick="window.enviarCorreoSeguro('${safeCorreo}', '${subjTodo}', '${intro}', '${detalles}', '${explicacion}', '${despedida}')" style="display:inline-block;width:120px;padding:6px;background:#34495e;color:white;border-radius:4px;font-size:11px;font-weight:bold;text-align:center;border:1px solid #2c3e50;cursor:pointer;">✉️ Todo Pendiente</button>`);
                        }
                        if(cursoFaltanNotas && pCorreo.includes('@')) {
                            let subjNotas = enc(`Pendiente ingreso de calificaciones - ${nombreCurso}`);
                            let intro = enc(`Estimado/a ${pNombre},\n\nJunto con saludar, le escribo para recordarle que existen calificaciones con plazo vencido pendientes por ingresar en la asignatura ${nombreCurso}:`);
                            let detalles = enc(`\n${resumenNotasFaltantes}`);
                            let explicacion = enc(`\n\n${textoExplicacionCeros}`);
                            let despedida = enc(`\n\nQuedo atento/a ante cualquier duda o problema con la plataforma.\n\nSaludos cordiales.`);

                            arrayBotones.push(`<button onclick="window.enviarCorreoSeguro('${safeCorreo}', '${subjNotas}', '${intro}', '${detalles}', '${explicacion}', '${despedida}')" style="display:inline-block;width:120px;padding:6px;background:#e67e22;color:white;border:none;border-radius:4px;font-size:11px;font-weight:bold;text-align:center;cursor:pointer;">✉️ Faltan Notas</button>`);
                        }
                        if(cursoFaltaForo && pCorreo.includes('@')) {
                            let subjForo = enc(`Pendiente participación en foros - ${nombreCurso}`);
                            let intro = enc(`Estimado/a ${pNombre},\n\nJunto con saludar, le escribo para recordarle que se encuentra pendiente su participación/moderación en los foros de la asignatura ${nombreCurso}.`);
                            let despedida = enc(`\n\nQuedo atento/a ante cualquier duda o problema con la plataforma.\n\nSaludos cordiales.`);

                            arrayBotones.push(`<button onclick="window.enviarCorreoSeguro('${safeCorreo}', '${subjForo}', '${intro}', '', '', '${despedida}')" style="display:inline-block;width:120px;padding:6px;background:#c0392b;color:white;border:none;border-radius:4px;font-size:11px;font-weight:bold;text-align:center;cursor:pointer;">✉️ Falta Foro</button>`);
                        }
                        if(sinAcceso7Dias && pCorreo.includes('@')) {
                            let subjAcceso = enc(`Alerta de inactividad - ${nombreCurso}`);
                            let intro = enc(`Estimado/a ${pNombre},\n\nJunto con saludar, le escribo debido a que el sistema registra que no ha ingresado a la plataforma por 7 días o más en la asignatura ${nombreCurso}.\n\nLe recordamos la importancia de mantener una revisión constante para el buen desarrollo del curso.`);
                            let despedida = enc(`\n\nQuedo atento/a ante cualquier inconveniente técnico o personal.\n\nSaludos cordiales.`);

                            arrayBotones.push(`<button onclick="window.enviarCorreoSeguro('${safeCorreo}', '${subjAcceso}', '${intro}', '', '', '${despedida}')" style="display:inline-block;width:120px;padding:6px;background:#8e44ad;color:white;border:none;border-radius:4px;font-size:11px;font-weight:bold;text-align:center;cursor:pointer;">✉️ Sin Acceso</button>`);
                        }

                        cursoObj.celdaAcciones = arrayBotones.join('<div style="height:5px;"></div>');
                        datosExtraidos.push(cursoObj);
                    }
                }
            }
        }catch(e){console.error("Error en aula ID " + ids[i], e);}
    }

    if(datosExtraidos.length === 0){
        document.body.innerHTML=`<div style='padding:40px;text-align:center;font-family:sans-serif;'><h2 style='color:#c0392b;'>⚠️ No se encontraron resultados</h2><button onclick='location.reload()' style='padding:12px 25px;background:#2980b9;color:white;border:none;border-radius:6px;cursor:pointer;'>Volver</button></div>`;
        return;
    }

    window.__DATOS_AUDITORIA__ = datosExtraidos;

    let totalAlertasGlobal = 0;
    let totalPendientesGlobal = 0;
    if (!esBusquedaEstudiante) {
        datosExtraidos.forEach(c => {
            if (!c.retencion) return;
            c.retencion.enRiesgo.forEach(e => {
                totalAlertasGlobal++;
                let reg = obtenerRegistroContacto(c.idCurso, e);
                if (!reg || !reg.enviado) totalPendientesGlobal++;
            });
        });
    }

    let barraPestanas = esBusquedaEstudiante ? '' : `
        <div style="display:flex;gap:8px;margin-bottom:14px;border-bottom:2px solid #dfe6e9;padding-bottom:8px;">
            <button id="tabAuditoria" style="padding:10px 18px;background:#27ae60;color:white;border:none;border-radius:6px 6px 0 0;cursor:pointer;font-weight:bold;font-size:13px;">📋 Auditoría Docente y Evaluaciones</button>
            <button id="tabRetencion" style="padding:10px 18px;background:#ecf0f1;color:#922b21;border:1px solid #d5dbdb;border-radius:6px 6px 0 0;cursor:pointer;font-weight:bold;font-size:13px;">🛡️ Retención Estudiantil (${totalPendientesGlobal} pend. / ${totalAlertasGlobal} alertas)</button>
        </div>
    `;

    let cabeceraSuperior = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; border-bottom:2px solid ${esBusquedaEstudiante?'#2980b9':'#27ae60'}; padding-bottom:10px; flex-wrap:wrap; gap:10px;">
        <h2 style='color:${esBusquedaEstudiante?'#2980b9':'#27ae60'}; margin:0;'>${esBusquedaEstudiante?'👤 Historial: '+escHtml(estudianteObjetivo):'✅ Revisor eCampus — Escuela de Psicología'}</h2>
        <div>
            ${!esBusquedaEstudiante ? `<button id="btnDashboard" style="padding:10px 14px; background:#8e44ad; color:white; border:none; border-radius:6px; cursor:pointer; font-weight:bold; margin-right:8px;">📊 Dashboard</button>` : ''}
            <button id="btnExportar" style="padding:10px 14px; background:#27ae60; color:white; border:none; border-radius:6px; cursor:pointer; font-weight:bold; margin-right:8px;">📥 Exportar Auditoría</button>
            ${!esBusquedaEstudiante ? `<button id="btnExportarRetGlobal" style="padding:10px 14px; background:#c0392b; color:white; border:none; border-radius:6px; cursor:pointer; font-weight:bold; margin-right:8px;">📥 Exportar Retención</button>` : ''}
            <button onclick='location.reload()' style='padding:10px 14px; background:#7f8c8d; color:white; border:none; border-radius:6px; cursor:pointer;'>⬅️ Volver</button>
        </div>
    </div>`;

    let titulosColumnas = esBusquedaEstudiante
        ? ['Asignatura', 'Ciclo', 'Docente', 'Fechas Homologadas', 'Evaluación', 'Nota']
        : ['Asignatura', 'Ciclo', 'Docente', 'Correo', 'Último Acceso', 'Acciones Consolidadas', 'Fechas Homologadas', 'Evaluación (por Tipo)', '¿Docente Participó?', 'Faltan', 'Alumnos', 'Rendimiento / Plazo', 'Detalle'];

    let theadCompleto = `
    <thead style='background:${esBusquedaEstudiante?'#2980b9':'#27ae60'};color:white;position:sticky;top:0;z-index:10;'>
        <tr>${titulosColumnas.map(t => `<th style='padding:10px;border:1px solid #bdc3c7;'>${t}</th>`).join('')}</tr>
        <tr class="fila-filtros" style="background:#eaeded;">
            ${titulosColumnas.map((_, i) => {
                if(!esBusquedaEstudiante && (i === 5 || i === 12)) return `<th style='padding:4px;border:1px solid #bdc3c7;'><input class="filtro-col" disabled type="text" style="width:100%;box-sizing:border-box;font-size:11px;padding:5px;border:1px solid #ccc;border-radius:4px;background:#ddd;cursor:not-allowed;"></th>`;
                return `<th style='padding:4px;border:1px solid #bdc3c7;'><input class="filtro-col" type="text" placeholder="Filtrar..." style="width:100%;box-sizing:border-box;font-size:11px;padding:5px;border:1px solid #ccc;border-radius:4px;outline:none;"></th>`;
            }).join('')}
        </tr>
    </thead>`;

    let contenedorRetencionGlobal = esBusquedaEstudiante ? '' : `
        <div id="vista-retencion" style="display:none;">
            <div id="kpis-retencion-global" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:10px;margin-bottom:14px;"></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;background:#f8f9fa;padding:12px;border-radius:8px;border:1px solid #dfe6e9;align-items:center;">
                <select id="retFiltroCurso" style="padding:7px 10px;border:1px solid #bdc3c7;border-radius:6px;font-size:12px;max-width:260px;">
                    <option value="">📚 Todas las asignaturas</option>
                    ${datosExtraidos.map((c, idx) => `<option value="${idx}">${escHtml(c.nombreCurso)} (${c.retencion.enRiesgo.length})</option>`).join('')}
                </select>
                <select id="retFiltroCiclo" style="padding:7px 10px;border:1px solid #bdc3c7;border-radius:6px;font-size:12px;">
                    <option value="">📌 Todos los ciclos</option>
                    <option value="1er Ciclo">1er Ciclo</option>
                    <option value="2do Ciclo">2do Ciclo</option>
                    <option value="Semestral">Semestral</option>
                </select>
                <select id="retFiltroMotivo" style="padding:7px 10px;border:1px solid #bdc3c7;border-radius:6px;font-size:12px;">
                    <option value="">🚨 Todos los motivos</option>
                    <option value="ambos">🚨 Crítico: Ambos</option>
                    <option value="inactividad">⏰ Inactividad (≥ 7 días)</option>
                    <option value="notas">📉 Notas bajas (≤ 4,5)</option>
                </select>
                <select id="retFiltroContacto" style="padding:7px 10px;border:1px solid #bdc3c7;border-radius:6px;font-size:12px;">
                    <option value="">📬 Estado: Todos</option>
                    <option value="pendientes">⏳ Pendientes de correo</option>
                    <option value="enviados">✅ Ya contactados</option>
                </select>
                <input id="retFiltroTexto" type="text" placeholder="Buscar estudiante, correo o docente..." style="padding:7px 10px;border:1px solid #bdc3c7;border-radius:6px;font-size:12px;flex-grow:1;min-width:190px;">
                <button onclick="window.respaldarHistorialCorreos()" title="Descargar respaldo del registro de envíos" style="padding:7px 10px;background:#34495e;color:white;border:none;border-radius:6px;cursor:pointer;font-size:11px;font-weight:bold;">💾 Respaldar</button>
                <button onclick="window.importarHistorialCorreos()" title="Cargar respaldo del registro de envíos" style="padding:7px 10px;background:#7f8c8d;color:white;border:none;border-radius:6px;cursor:pointer;font-size:11px;font-weight:bold;">📂 Cargar</button>
            </div>
            <div style="overflow-x:auto;max-height:70vh;border:1px solid #bdc3c7;border-radius:6px;">
                <table id="tablaRetencionGlobal" style="border-collapse:collapse;width:100%;font-size:12px;">
                    <thead style="background:#922b21;color:white;position:sticky;top:0;z-index:10;">
                        <tr>
                            <th style="padding:10px;border:1px solid #7b241c;text-align:left;">Asignatura / Ciclo</th>
                            <th style="padding:10px;border:1px solid #7b241c;text-align:left;">Estudiante</th>
                            <th style="padding:10px;border:1px solid #7b241c;text-align:center;">Motivo Alerta</th>
                            <th style="padding:10px;border:1px solid #7b241c;text-align:center;">Último Acceso</th>
                            <th style="padding:10px;border:1px solid #7b241c;text-align:left;">Notas ≤ 4,5 / Promedio</th>
                            <th style="padding:10px;border:1px solid #7b241c;text-align:center;">Estado Contacto</th>
                            <th style="padding:10px;border:1px solid #7b241c;text-align:center;">Enviar Correo</th>
                        </tr>
                    </thead>
                    <tbody></tbody>
                </table>
            </div>
        </div>
    `;

    document.body.innerHTML = `
        <div style='padding:20px; font-family:sans-serif;'>
            ${cabeceraSuperior}
            ${barraPestanas}
            <div id="vista-auditoria" style='overflow-x:auto; max-height:80vh; border:1px solid #bdc3c7; box-shadow:0 5px 15px rgba(0,0,0,0.05);'>
                <table id='tablaAuditoria' style='border-collapse:collapse;width:100%;font-size:12px;'>
                    ${theadCompleto}
                    <tbody></tbody>
                </table>
            </div>
            ${contenedorRetencionGlobal}
        </div>
    `;

    document.querySelectorAll('.filtro-col').forEach(input => input.addEventListener('input', renderTabla));

    const btnDash = document.getElementById('btnDashboard');
    if (btnDash) btnDash.onclick = () => window.mostrarDashboardModal(datosExtraidos);

    const btnExpRet = document.getElementById('btnExportarRetGlobal');
    if (btnExpRet) btnExpRet.onclick = () => window.exportarRetencionExcel(null);

    const btnExp = document.getElementById('btnExportar');
    if (btnExp) {
        btnExp.onclick = () => {
            let table = document.getElementById('tablaAuditoria');
            let htmlTable = table.outerHTML;
            htmlTable = htmlTable.replace(/<input[^>]*>/gi, '');
            htmlTable = htmlTable.replace(/<button[^>]*>.*?<\/button>/gi, '');
            let blob = new Blob(['\ufeff' + htmlTable], { type: 'application/vnd.ms-excel' });
            let url = URL.createObjectURL(blob);
            let a = document.createElement('a');
            a.href = url;
            a.download = `Auditoria_${new Date().toISOString().split('T')[0]}.xls`;
            a.click();
        };
    }

    if (!esBusquedaEstudiante) {
        const tabAud = document.getElementById('tabAuditoria');
        const tabRet = document.getElementById('tabRetencion');
        const vistaAud = document.getElementById('vista-auditoria');
        const vistaRet = document.getElementById('vista-retencion');

        tabAud.onclick = () => {
            vistaAud.style.display = 'block';
            vistaRet.style.display = 'none';
            tabAud.style.background = '#27ae60'; tabAud.style.color = 'white'; tabAud.style.border = 'none';
            tabRet.style.background = '#ecf0f1'; tabRet.style.color = '#922b21'; tabRet.style.border = '1px solid #d5dbdb';
        };
        tabRet.onclick = () => {
            vistaAud.style.display = 'none';
            vistaRet.style.display = 'block';
            tabRet.style.background = '#c0392b'; tabRet.style.color = 'white'; tabRet.style.border = 'none';
            tabAud.style.background = '#ecf0f1'; tabAud.style.color = '#2c3e50'; tabAud.style.border = '1px solid #d5dbdb';
            renderRetencionGlobal();
        };

        ['retFiltroCurso', 'retFiltroCiclo', 'retFiltroMotivo', 'retFiltroContacto', 'retFiltroTexto'].forEach(id => {
            document.getElementById(id).addEventListener(id === 'retFiltroTexto' ? 'input' : 'change', renderRetencionGlobal);
        });

        window.__RENDER_RET_GLOBAL__ = renderRetencionGlobal;
    }

    function renderRetencionGlobal() {
        let fCurso = document.getElementById('retFiltroCurso').value;
        let fCiclo = document.getElementById('retFiltroCiclo').value;
        let fMotivo = document.getElementById('retFiltroMotivo').value;
        let fContacto = document.getElementById('retFiltroContacto').value;
        let fTexto = document.getElementById('retFiltroTexto').value.toLowerCase().trim();

        let totAmbos = 0, totInact = 0, totNotas = 0, totEnviados = 0, totPendientes = 0;
        let filasHtml = [];

        datosExtraidos.forEach((curso, cursoIdx) => {
            if (!curso.retencion) return;
            if (fCurso !== "" && String(cursoIdx) !== fCurso) return;
            if (fCiclo && curso.cicloAsignatura !== fCiclo) return;

            curso.retencion.enRiesgo.forEach((est, estIdx) => {
                if (fMotivo === 'ambos' && est.motivo !== 'ambos') return;
                if (fMotivo === 'inactividad' && !est.inactivo7) return;
                if (fMotivo === 'notas' && !est.tieneNotasBajas) return;

                let reg = obtenerRegistroContacto(curso.idCurso, est);
                let fueEnviado = !!(reg && reg.enviado);
                if (fContacto === 'pendientes' && fueEnviado) return;
                if (fContacto === 'enviados' && !fueEnviado) return;

                if (fTexto) {
                    let matchTxt = est.nombre.toLowerCase().includes(fTexto) ||
                        est.correo.toLowerCase().includes(fTexto) ||
                        curso.nombreCurso.toLowerCase().includes(fTexto) ||
                        curso.pNombre.toLowerCase().includes(fTexto);
                    if (!matchTxt) return;
                }

                if (est.motivo === 'ambos') totAmbos++;
                else if (est.motivo === 'inactividad') totInact++;
                else totNotas++;

                if (fueEnviado) totEnviados++; else totPendientes++;

                let notasDetalle = est.notasBajas.length > 0
                    ? est.notasBajas.map(n => `<div style="font-size:11px;color:#a04000;">• ${escHtml(n.evalNom)}: <b>${formatearNotaCL(n.nota)}</b></div>`).join('')
                    : `<span style="font-size:11px;color:#7f8c8d;">Sin notas ≤ 4,5</span>`;

                let promHtml = est.promedio !== null
                    ? `<div style="font-size:11px;margin-top:3px;color:${est.promedio <= UMBRAL_NOTA_BAJA ? '#c0392b' : '#2c3e50'};"><b>Prom:</b> ${formatearNotaCL(est.promedio)}</div>`
                    : '';

                let bgFila = fueEnviado ? '#f2fbf5' : (est.motivo === 'ambos' ? '#fdf2f2' : 'white');

                filasHtml.push(`
                    <tr style="border-bottom:1px solid #dfe6e9;background:${bgFila};">
                        <td style="padding:9px;border:1px solid #dfe6e9;">
                            <b>${curso.linkAsignatura}</b><br>
                            <span style="font-size:10px;color:#7f8c8d;">${escHtml(curso.cicloAsignatura)} · Doc: ${escHtml(curso.pNombre)}</span>
                        </td>
                        <td style="padding:9px;border:1px solid #dfe6e9;">
                            <div style="font-weight:bold;color:#2c3e50;">👤 ${escHtml(est.nombre)}</div>
                            <div style="font-size:11px;color:#2980b9;">${escHtml(est.correo)}</div>
                        </td>
                        <td style="padding:9px;border:1px solid #dfe6e9;text-align:center;">${badgeMotivoRetencion(est.motivo)}</td>
                        <td style="padding:9px;border:1px solid #dfe6e9;text-align:center;font-weight:bold;color:${est.inactivo7 ? '#c0392b' : '#27ae60'};">${escHtml(est.acceso)}</td>
                        <td style="padding:9px;border:1px solid #dfe6e9;">${notasDetalle}${promHtml}</td>
                        <td style="padding:9px;border:1px solid #dfe6e9;text-align:center;min-width:125px;">${renderBadgeContacto(cursoIdx, estIdx, curso.idCurso, est)}</td>
                        <td style="padding:9px;border:1px solid #dfe6e9;text-align:center;min-width:145px;">${renderBotonesCorreoRetencion(cursoIdx, estIdx, est)}</td>
                    </tr>
                `);
            });
        });

        let totalVis = totAmbos + totInact + totNotas;
        document.getElementById('kpis-retencion-global').innerHTML = `
            <div style="background:white;padding:11px;border-radius:8px;border:1px solid #e1e8ed;border-left:5px solid #2c3e50;">
                <div style="font-size:10px;color:#7f8c8d;font-weight:bold;">TOTAL ALERTAS</div>
                <div style="font-size:21px;font-weight:bold;color:#2c3e50;">${totalVis}</div>
            </div>
            <div style="background:white;padding:11px;border-radius:8px;border:1px solid #e1e8ed;border-left:5px solid #b9770e;">
                <div style="font-size:10px;color:#7f8c8d;font-weight:bold;">⏳ PENDIENTES CORREO</div>
                <div style="font-size:21px;font-weight:bold;color:#b9770e;">${totPendientes}</div>
            </div>
            <div style="background:white;padding:11px;border-radius:8px;border:1px solid #e1e8ed;border-left:5px solid #27ae60;">
                <div style="font-size:10px;color:#7f8c8d;font-weight:bold;">✅ YA CONTACTADOS</div>
                <div style="font-size:21px;font-weight:bold;color:#27ae60;">${totEnviados}</div>
            </div>
            <div style="background:white;padding:11px;border-radius:8px;border:1px solid #e1e8ed;border-left:5px solid #c0392b;">
                <div style="font-size:10px;color:#7f8c8d;font-weight:bold;">CRÍTICO (AMBOS)</div>
                <div style="font-size:21px;font-weight:bold;color:#c0392b;">${totAmbos}</div>
            </div>
            <div style="background:white;padding:11px;border-radius:8px;border:1px solid #e1e8ed;border-left:5px solid #8e44ad;">
                <div style="font-size:10px;color:#7f8c8d;font-weight:bold;">INACTIVIDAD (≥7d)</div>
                <div style="font-size:21px;font-weight:bold;color:#8e44ad;">${totInact}</div>
            </div>
            <div style="background:white;padding:11px;border-radius:8px;border:1px solid #e1e8ed;border-left:5px solid #d35400;">
                <div style="font-size:10px;color:#7f8c8d;font-weight:bold;">NOTAS (≤4,5)</div>
                <div style="font-size:21px;font-weight:bold;color:#d35400;">${totNotas}</div>
            </div>
        `;

        document.querySelector('#tablaRetencionGlobal tbody').innerHTML = filasHtml.length > 0
            ? filasHtml.join('')
            : `<tr><td colspan="7" style="text-align:center;padding:30px;color:#27ae60;font-weight:bold;">🎉 No hay estudiantes en alerta de retención con los filtros actuales.</td></tr>`;
    }

    function renderTabla(){
        let inputs = Array.from(document.querySelectorAll('.filtro-col')).map(el => el.value.toLowerCase().trim());
        let html = "";
        let contador = 0;

        for(let i = 0; i < datosExtraidos.length; i++){
            let curso = datosExtraidos[i];

            let itemsFiltrados = curso.items.filter(item => {
                let evalBuscable = `${item.tipoInfo?.etiqueta || ''} ${item.colNom}`.toLowerCase();
                if(esBusquedaEstudiante) {
                    if(inputs[0] && !curso.nombreCurso.toLowerCase().includes(inputs[0])) return false;
                    if(inputs[1] && !curso.cicloAsignatura.toLowerCase().includes(inputs[1])) return false;
                    if(inputs[2] && !curso.pNombre.toLowerCase().includes(inputs[2])) return false;
                    if(inputs[3] && !item.fechasStr.toLowerCase().includes(inputs[3])) return false;
                    if(inputs[4] && !(evalBuscable + " " + item.statusForo).toLowerCase().includes(inputs[4])) return false;
                    if(inputs[5] && !item.notaTexto.toLowerCase().includes(inputs[5])) return false;
                    return true;
                } else {
                    if(inputs[0] && !curso.nombreCurso.toLowerCase().includes(inputs[0])) return false;
                    if(inputs[1] && !curso.cicloAsignatura.toLowerCase().includes(inputs[1])) return false;
                    if(inputs[2] && !curso.pNombre.toLowerCase().includes(inputs[2])) return false;
                    if(inputs[3] && !curso.pCorreo.toLowerCase().includes(inputs[3])) return false;
                    if(inputs[4] && !curso.pAcceso.toLowerCase().includes(inputs[4])) return false;
                    if(inputs[6] && !item.fechasStr.toLowerCase().includes(inputs[6])) return false;
                    if(inputs[7] && !evalBuscable.includes(inputs[7])) return false;
                    if(inputs[8] && !item.statusForo.toLowerCase().includes(inputs[8])) return false;
                    if(inputs[9] && !item.faltan.toString().includes(inputs[9])) return false;
                    if(inputs[10] && !item.totalAlumnos.toString().includes(inputs[10])) return false;
                    if(inputs[11] && !(`${item.rendimiento}% ${item.estadoPlazo.etiqueta}`).toLowerCase().includes(inputs[11])) return false;
                    return true;
                }
            });

            if(itemsFiltrados.length > 0) {
                let bg = coloresPastel[contador % coloresPastel.length];
                contador++;
                let rs = itemsFiltrados.length;

                let colorBadgeCiclo = curso.cicloAsignatura === 'Semestral' ? '#1f618d' : (curso.cicloAsignatura === '2do Ciclo' ? '#7d3c98' : '#1e8449');
                let celdaCicloHtml = `
                    <span style="display:inline-block;padding:3px 8px;border-radius:10px;background:${colorBadgeCiclo};color:white;font-size:11px;font-weight:bold;">${escHtml(curso.cicloAsignatura)}</span>
                    ${curso.detalleCiclo ? `<div style="font-size:10px;color:#7f8c8d;margin-top:4px;">${escHtml(curso.detalleCiclo)}</div>` : ''}
                `;

                for(let k = 0; k < itemsFiltrados.length; k++){
                    let it = itemsFiltrados[k];
                    let estiloSeparador = k === 0 ? 'border-top: 3.5px solid #95a5a6;' : '';
                    let badgeTipo = it.tipoInfo
                        ? `<span style="display:inline-block;padding:2px 6px;border-radius:4px;background:${it.tipoInfo.colorBg};color:${it.tipoInfo.colorTxt};font-size:10px;font-weight:bold;margin-right:5px;">${escHtml(it.tipoInfo.etiqueta)}</span>`
                        : '';

                    html += `<tr style='background-color:${bg};'>`;
                    if(k === 0) {
                        if(esBusquedaEstudiante) {
                            html += `<td rowspan="${rs}" style='padding:12px;border:1px solid #bdc3c7;${estiloSeparador}font-weight:bold;'>${curso.linkAsignatura}</td>
                                     <td rowspan="${rs}" style='padding:12px;border:1px solid #bdc3c7;${estiloSeparador}text-align:center;'>${celdaCicloHtml}</td>
                                     <td rowspan="${rs}" style='padding:12px;border:1px solid #bdc3c7;${estiloSeparador}font-weight:bold;'>${escHtml(curso.pNombre)}</td>`;
                        } else {
                            html += `<td rowspan="${rs}" style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}font-weight:bold;'>${curso.linkAsignatura}</td>
                                     <td rowspan="${rs}" style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}text-align:center;'>${celdaCicloHtml}</td>
                                     <td rowspan="${rs}" style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}font-weight:bold;'>${escHtml(curso.pNombre)}</td>
                                     <td rowspan="${rs}" style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}color:#2980b9;'>${escHtml(curso.pCorreo)}</td>
                                     <td rowspan="${rs}" style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}color:${curso.cAcceso};font-weight:bold;'>${escHtml(curso.pAcceso)}</td>
                                     <td rowspan="${rs}" style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}text-align:center;vertical-align:middle;'>${curso.celdaAcciones}</td>`;
                        }
                    }
                    if(esBusquedaEstudiante) {
                        html += `<td style='padding:10px;border:1px solid #bdc3c7;${estiloSeparador} font-size:11px;'>${it.fechasStr}</td>
                                 <td style='padding:10px;border:1px solid #bdc3c7;${estiloSeparador}'>${badgeTipo}${escHtml(it.colNom)} ${it.statusForo!=='No aplica'&&!it.statusForo.includes('No')?`(${it.statusForo})`:''}</td>
                                 <td style='padding:10px;border:1px solid #bdc3c7;${estiloSeparador}text-align:center;font-weight:bold;'>${escHtml(it.notaTexto)}</td></tr>`;
                    } else {
                        let ep = it.estadoPlazo;
                        let safeEstudiantes = encodeURIComponent(it.estudiantesSinNota.join('||')).replace(/'/g, "%27");
                        let btnDetalle = it.faltan > 0
                            ? `<button onclick="window.mostrarEstudiantesSinNota('${safeEstudiantes}')" style="padding:4px 8px; background:${ep.colorBtn}; color:white; border:none; border-radius:4px; cursor:pointer; font-size:10px; font-weight:bold;">Ver Alumnos</button>`
                            : `<span style="color:#27ae60;font-size:10px;font-weight:bold;">✅ Completo</span>`;

                        html += `<td style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}font-size:11px;line-height:1.35;'>${it.fechasStr}</td>
                                 <td style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}'>${badgeTipo}${escHtml(it.colNom)}</td>
                                 <td style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}text-align:center;'>${it.statusForo}</td>
                                 <td style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}text-align:center;font-weight:bold;color:${ep.colorTextoFaltan};'>${it.faltan}</td>
                                 <td style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}text-align:center;'>${it.totalAlumnos}</td>
                                 <td style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}text-align:center;background-color:${ep.bgRendimiento};'>
                                     <div style="font-weight:bold;color:${ep.colorTextoFaltan};">${it.rendimiento}%</div>
                                     <div style="font-size:10px;color:${ep.colorTextoFaltan};margin-top:2px;">${ep.etiqueta}</div>
                                 </td>
                                 <td style='padding:8px;border:1px solid #bdc3c7;${estiloSeparador}text-align:center;'>${btnDetalle}</td>
                                 </tr>`;
                    }
                }
            }
        }
        document.querySelector('#tablaAuditoria tbody').innerHTML = html;
        if (!esBusquedaEstudiante) {
            datosExtraidos.forEach((_, idx) => actualizarBotonRetencionEnTabla(idx));
        }
    }

    renderTabla();
}

// =========================================================================
// 🎯 REVISIÓN DE FOROS (Y EXTRACCIÓN DE FECHAS PROPIAS DEL FORO)
// =========================================================================

async function verificarEstadoForo(col, idCurso, pNombre, pId, dCursoPreload, fInicioObj) {
    let hoyInicio = inicioDeDia(new Date());
    let aunNoInicia = fInicioObj && diffDiasCalendario(fInicioObj, hoyInicio) > 0;
    let urlForoObjetivo = col.urlDirecta && (col.urlDirecta.includes("mod/forum/view.php") || col.urlDirecta.includes("mod/forum/discuss.php")) ? col.urlDirecta : null;

    if (!urlForoObjetivo || !urlForoObjetivo.includes("forum")) {
        try {
            let numsCol = col.unidadAsignada ? [String(col.unidadAsignada)] : (normalizarTexto(col.nom).match(/\d+/g) || []);
            let dCurso = dCursoPreload;
            let secciones = dCurso.querySelectorAll('#accordionEx1 > .card, .course-content .section');
            let forosCandidatos = [];
            secciones.forEach(seccion => {
                let header = seccion.querySelector('.card-header h5, .card-header, .sectionname');
                let tituloSeccion = header ? normalizarTexto(header.textContent) : '';
                let numsSeccion = tituloSeccion.match(/\d+/g) || [];
                let numeroCoincide = true;
                if (numsCol.length > 0 && numsSeccion.length > 0) numeroCoincide = numsCol.some(n => numsSeccion.includes(n));
                if (numeroCoincide) {
                    let enlacesForo = seccion.querySelectorAll('a[href*="/mod/forum/view.php"], a[href*="/mod/forum/discuss.php"]');
                    enlacesForo.forEach(enlace => {
                        let tituloForo = normalizarTexto(enlace.textContent);
                        let esForoInvalido = /\bad\b|diagnost|entrada|duda|aviso|presenta|cafeter|tecnic|consult/i.test(tituloForo);
                        let esForoValido = /sala de clase|unidad|\bu\d+\b|sumativ|formativ|evaluad/i.test(tituloForo);
                        if (!esForoInvalido && esForoValido) {
                            forosCandidatos.push({
                                href: enlace.href,
                                esSalaDeClases: tituloForo.includes("sala de clase") || tituloForo.includes("evaluado")
                            });
                        }
                    });
                }
            });
            let mejorCandidato = forosCandidatos.find(f => f.esSalaDeClases);
            if (mejorCandidato) urlForoObjetivo = mejorCandidato.href;
            else if (forosCandidatos.length > 0) urlForoObjetivo = forosCandidatos[0].href;
        } catch(e) { console.error("Error al rastrear unidad", e); }
    }

    if (!urlForoObjetivo) {
        return {
            html: aunNoInicia
                ? "<span style='color:#f39c12;font-weight:bold;'>🟡 Aún no inicia</span>"
                : "<span style='color:#c0392b;font-weight:bold;'>❌ No hay foro</span>",
            fechas: null
        };
    }
    let linkDebug = `<br><a href="${urlForoObjetivo}" target="_blank" style="font-size:10px;color:#3498db;text-decoration:none;">🔗 Ver foro</a>`;

    try {
        let rForo = await fetchSeguro(urlForoObjetivo);
        if (!rForo.ok) {
            return {
                html: aunNoInicia
                    ? `<span style='color:#f39c12;font-weight:bold;'>🟡 Aún no inicia</span>${linkDebug}`
                    : "<span style='color:#7f8c8d;'>⚠️ Error</span>",
                fechas: null
            };
        }

        let dForo = new DOMParser().parseFromString(await rForo.text(), "text/html");
        let fechasForo = extraerFechasDesdePaginaActividad(dForo);

        let profeEncontrado = false;
        let estudiantes = new Set();

        function analizarContenidoForo(doc) {
            let areaPrincipal = doc.querySelector('#region-main, #content, .main-content, #page-content') || doc.body;
            let userLinks = areaPrincipal.querySelectorAll('a[href*="user/view.php"], a[href*="user/profile.php"]');

            userLinks.forEach(a => {
                let href = a.href || "";
                let matchId = href.match(/[?&]id=(\d+)/);
                let uid = matchId ? matchId[1] : null;

                if (uid && pId && String(uid) === String(pId)) {
                    profeEncontrado = true;
                } else {
                    let clon = a.cloneNode(true);
                    clon.querySelectorAll('.userinitials, .initials, .sr-only, .accesshide').forEach(el => el.remove());
                    let nombre = clon.textContent.replace(/\s+/g, ' ').trim();

                    if (nombre && nombre.length > 2 && !nombre.toLowerCase().includes('profesor') && !nombre.toLowerCase().includes('docente')) {
                        estudiantes.add(nombre);
                    }
                }
            });
        }

        analizarContenidoForo(dForo);
        let areaMain = dForo.querySelector('#region-main, #content, .main-content, #page-content') || dForo.body;
        let linksDebates = Array.from(areaMain.querySelectorAll('a[href*="discuss.php?d="]')).map(a => a.href.split('#')[0]);
        let linksUnicos = [...new Set(linksDebates)].slice(0, 6);

        for (let link of linksUnicos) {
            if (profeEncontrado) break;
            try {
                let rDeb = await fetchSeguro(link);
                if (!rDeb.ok) continue;
                let docDeb = new DOMParser().parseFromString(await rDeb.text(), "text/html");
                analizarContenidoForo(docDeb);
                await esperar(200);
            } catch(e) {}
        }

        if (profeEncontrado) return { html: `<span style='color:#27ae60;font-weight:bold;'>✅ Sí</span>${linkDebug}`, fechas: fechasForo };
        if (aunNoInicia) return { html: `<span style='color:#f39c12;font-weight:bold;'>🟡 Aún no inicia</span>${linkDebug}`, fechas: fechasForo };

        let arrEstudiantes = Array.from(estudiantes);
        if (arrEstudiantes.length === 0) {
            return { html: `<span style='color:#c0392b;font-weight:bold;'>❌ No hay foro</span><br><small style='font-size:10px;color:#888;'>Sin discusiones</small>${linkDebug}`, fechas: fechasForo };
        }

        let muestra = arrEstudiantes.slice(0, 2).join(', ');
        if (arrEstudiantes.length > 2) muestra += '...';
        return { html: `<span style='color:#c0392b;font-weight:bold;'>❌ No hay foro</span><br><small style='font-size:10px;color:#888;'>Alumnos: ${escHtml(muestra)}</small>${linkDebug}`, fechas: fechasForo };

    } catch(e) {
        return {
            html: aunNoInicia
                ? `<span style='color:#f39c12;font-weight:bold;'>🟡 Aún no inicia</span>`
                : "<span style='color:#7f8c8d;'>⚠️ Error</span>",
            fechas: null
        };
    }
}

iniciarPanelUI();
})();
