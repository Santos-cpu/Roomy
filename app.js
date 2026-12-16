import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import { getFirestore, doc, setDoc, getDoc, collection, addDoc, query, orderBy, updateDoc, deleteDoc, onSnapshot, limit, getDocs, deleteField, runTransaction } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import { enableIndexedDbPersistence, writeBatch } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyCGWAqi1MKJrlLNiCOIEztMu5qrNGbGtMA",
    authDomain: "piso-app-11882.firebaseapp.com",
    projectId: "piso-app-11882",
    storageBucket: "piso-app-11882.firebasestorage.app",
    messagingSenderId: "897201846594",
    appId: "1:897201846594:web:eb7df0b778ee8350eff0db"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

enableIndexedDbPersistence(db).catch((err) => {
    if (err.code == 'failed-precondition') {
        console.warn('Persistencia: Varias pestañas abiertas.');
    } else if (err.code == 'unimplemented') {
        console.warn('Persistencia: Navegador no compatible.');
    }
});

// CONTRASEÑA POR DEFECTO PARA ENTRAR AL PANEL MAESTRO (puede sobreescribirse en Firestore en grupos/{id}.master_pin)
const MASTER_PIN_DEFAULT = "Mmmm";
// IDENTIFICADOR DE VERSIÓN PARA EL POPUP DE NOVEDADES
const PATCH_VERSION = "v2.0_retro";

const EMOJIS_BASE = ["🦊", "🐼", "🐵", "🐶", "🐱", "🐯", "🐨", "🐸", "🐷", "🐻", "🐰", "🦁", "🐮", "🐙", "🐢", "👽", "🤖", "👻", "🤡", "👾"];
const COLORES_HEX_BASE = ["#ff453a", "#ff9f0a", "#ffd60a", "#32d74b", "#66d4cf", "#0a84ff", "#bf5af2", "#ff375f", "#a2845e", "#86868b"];
const NOMBRES_MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

// Helpers de seguridad para escapar HTML y cadenas dentro de atributos JS/onclick
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeJsAttr(str) {
    return escapeHtml(
        String(str ?? '')
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\'")
            .replace(/\r?\n/g, ' ')
    );
}

// Helper seguro para ejecutar operaciones en batches de máximo 400 (Firestore limita a 500)
async function ejecutarBatchSeguro(operaciones) {
    const CHUNK = 400;
    for (let i = 0; i < operaciones.length; i += CHUNK) {
        const batch = writeBatch(db);
        const trozo = operaciones.slice(i, i + CHUNK);
        trozo.forEach(op => {
            if (op.type === 'update') batch.update(op.ref, op.data);
            else if (op.type === 'delete') batch.delete(op.ref);
            else if (op.type === 'set') batch.set(op.ref, op.data, op.options || {});
        });
        await batch.commit();
    }
}

let participantesGrupo = [];
let creadorGrupo = "";
let idPisoActual = "";
let idPisoEnUnirse = "";
let idPisoEditandoCreacion = null;
let nombreUsuario = "";
let nombresNuevos = [];
let idGastoEditando = null;
let idZonaEditando = null;
let zonasLimpiezaCache = [];
let solicitudesIntercambioCache = [];
let datosGrupoCache = {};
let fechaCalendario = new Date();
let misPisos = JSON.parse(localStorage.getItem('misPisos_v2')) || [];
let ultimoPisoActivo = localStorage.getItem('ultimoPisoActivo');
let unsubGrupo = null;
let unsubGastos = null;
let unsubCompra = null;
let unsubLimpieza = null;
let unsubHistorial = null;
let unsubSolicitudes = null;
let ultimosGastos = [];
let ultimosBalances = {};
let strikesAutomaticos = {};
let ultimosStrikes = {};
let parcheLogRegistradoEnGrupo = false;
let mostrarTodosGastos = false;
let historialGastosOculto = localStorage.getItem('historialGastosOculto') === 'true';
let rankingDebounceTimer = null;
let chartJsCargado = false;
let grupoCargado = false;
let limpiezaCargada = false;
let congelandoEnProgreso = false;

let chartMisGastosObj = null;
let chartPisoGastosObj = null;

// Caché en memoria para la simulación inteligente de turnos
let cacheSimulacionTurnos = {
    firma: "",
    maxTsCalculado: 0,
    porSemana: {}
};

function desuscribirListenersPiso() {
    if (unsubGrupo) { unsubGrupo(); unsubGrupo = null; }
    if (unsubGastos) { unsubGastos(); unsubGastos = null; }
    if (unsubCompra) { unsubCompra(); unsubCompra = null; }
    if (unsubLimpieza) { unsubLimpieza(); unsubLimpieza = null; }
    if (unsubHistorial) { unsubHistorial(); unsubHistorial = null; }
    if (unsubSolicitudes) { unsubSolicitudes(); unsubSolicitudes = null; }
}

function resetearEstadoPisoEnMemoria() {
    participantesGrupo = [];
    creadorGrupo = "";
    zonasLimpiezaCache = [];
    solicitudesIntercambioCache = [];
    datosGrupoCache = {};
    ultimosGastos = [];
    ultimosBalances = {};
    strikesAutomaticos = {};
    ultimosStrikes = {};
    window.avataresGrupo = {};
    window.coloresGrupo = {};
    window.ajustesFaltasGrupo = {};
    grupoCargado = false;
    limpiezaCargada = false;
    congelandoEnProgreso = false;
    cacheSimulacionTurnos = { firma: "", maxTsCalculado: 0, porSemana: {} };
}

// Estado del Asistente de Intercambio de Tareas (4 pasos)
let swapState = {
    paso: 1,
    fechaMes: new Date(),
    tsSemanaOrigen: null,
    idZonaOrigen: null,
    nombreZonaOrigen: "",
    tsSemanaDestino: null,
    idZonaDestino: null,
    nombreZonaDestino: "",
    destinatario: ""
};

// --- CARGA BAJO DEMANDA DE CHART.JS ---
async function asegurarChartJs() {
    if (window.Chart || chartJsCargado) return true;
    return new Promise((resolve) => {
        const script = document.createElement('script');
        script.src = "https://cdn.jsdelivr.net/npm/chart.js";
        script.onload = () => { chartJsCargado = true; resolve(true); };
        script.onerror = () => resolve(false);
        document.head.appendChild(script);
    });
}

// --- SINTETIZADOR 8-BITS (SOLO TAREAS Y BIZUM) + VIBRACIÓN HÁPTICA ---
let sonidoActivo = localStorage.getItem('sonido8Bit') !== 'OFF';
let temaActual = localStorage.getItem('temaRoomy') === 'apple' ? 'apple' : 'retro';
let audioCtx = null;

function aplicarTemaVisual(tema = temaActual) {
    temaActual = tema === 'apple' ? 'apple' : 'retro';
    const esApple = temaActual === 'apple';
    document.body.classList.toggle('tema-apple', esApple);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', esApple ? '#0c0e14' : '#0b0c14');

    const icono = document.getElementById('iconoToggleTema');
    const texto = document.getElementById('textoToggleTema');
    if (icono && texto) {
        icono.innerText = esApple ? '🕹️' : '🍏';
        texto.innerText = esApple ? 'Cambiar a Estilo Retro' : 'Cambiar a Estilo Apple';
    }
}

// Aplicamos el tema guardado nada más cargar el script para evitar parpadeos
aplicarTemaVisual(temaActual);

function actualizarTextoBotonSonido() {
    const icono = document.getElementById('iconoToggleSonido');
    const texto = document.getElementById('textoToggleSonido');
    if (icono && texto) {
        icono.innerText = sonidoActivo ? '🔊' : '🔇';
        texto.innerText = `FX / Vibración: ${sonidoActivo ? 'ON' : 'OFF'}`;
    }
}

window.playRetroSound = function(tipo = 'blip') {
    if (!sonidoActivo) return;

    if (tipo === 'coin_bizum' || tipo === 'powerup') {
        try {
            if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state === 'suspended') audioCtx.resume();
            const now = audioCtx.currentTime;

            if (tipo === 'coin_bizum') {
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = 'square';
                osc.frequency.setValueAtTime(987.77, now);
                osc.frequency.setValueAtTime(1318.51, now + 0.07);
                gain.gain.setValueAtTime(0.06, now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
                osc.connect(gain); gain.connect(audioCtx.destination);
                osc.start(now); osc.stop(now + 0.29);
            } else if (tipo === 'powerup') {
                const notas = [523.25, 659.25, 783.99, 1046.50];
                notas.forEach((freq, idx) => {
                    const osc = audioCtx.createOscillator();
                    const gain = audioCtx.createGain();
                    osc.type = 'square';
                    osc.frequency.setValueAtTime(freq, now + idx * 0.055);
                    gain.gain.setValueAtTime(0.05, now + idx * 0.055);
                    gain.gain.exponentialRampToValueAtTime(0.001, now + (idx + 1) * 0.055 + 0.04);
                    osc.connect(gain); gain.connect(audioCtx.destination);
                    osc.start(now + idx * 0.055);
                    osc.stop(now + (idx + 1) * 0.055 + 0.05);
                });
            }
        } catch (e) {}

        if (navigator.vibrate) navigator.vibrate([25, 40, 25]);
    } else {
        if (navigator.vibrate) {
            navigator.vibrate(tipo === 'hit' ? [20, 30, 20] : 15);
        }
    }
};

// --- VENTANA EMERGENTE RETRO DE NOVEDADES (PATCH NOTES) ---
function comprobarYMostrarNovedades(idPiso) {
    const storageKey = `roomy_patch_${PATCH_VERSION}_${idPiso}`;
    if (localStorage.getItem(storageKey)) return;

    if (document.getElementById('patchNotesOverlay')) return;

    const overlay = document.createElement('div');
    overlay.id = 'patchNotesOverlay';
    overlay.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100%; height: 100%;
        z-index: 10000; background: rgba(0, 0, 0, 0.82);
        display: flex; align-items: center; justify-content: center;
        padding: 16px; box-sizing: border-box;
    `;

    overlay.innerHTML = `
        <div style="background: var(--bg-card); width: 100%; max-width: 370px; max-height: 85vh; border: 3px solid #ffffff; border-radius: 4px; box-shadow: 6px 6px 0px #000000; display: flex; flex-direction: column; overflow: hidden;">
            <div style="background: #090a10; padding: 14px 16px; border-bottom: 2px solid var(--border-color); text-align: center;">
                <div style="font-family: var(--font-pixel); font-size: 0.65em; color: var(--border-highlight); margin-bottom: 6px;">UPDATE // V2.0</div>
                <h3 style="margin: 0; font-family: var(--font-pixel); font-size: 0.9em; color: var(--arcade-yellow);">🕹️ NOVEDADES ROOMY</h3>
            </div>
            
            <div style="padding: 14px 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; font-size: 0.9em; line-height: 1.35; color: var(--text-main);">
                <div style="background: #090a10; border: 1px solid #262b44; border-left: 3px solid var(--arcade-yellow); padding: 10px; border-radius: 4px;">
                    <div style="font-weight: 700; color: var(--arcade-yellow); margin-bottom: 3px;">🎨 Nuevo Diseño & Menú Pausa</div>
                    <div style="color: var(--text-muted); font-size: 0.92em;">Interfaz arcade más limpia. Pulsa en tu nombre (arriba a la derecha) para cambiar tu avatar, color, gestionar inquilinos o copiar el enlace.</div>
                </div>

                <div style="background: #090a10; border: 1px solid #262b44; border-left: 3px solid var(--border-highlight); padding: 10px; border-radius: 4px;">
                    <div style="font-weight: 700; color: var(--border-highlight); margin-bottom: 3px;">📊 Categorías, Plantillas y Stats</div>
                    <div style="color: var(--text-muted); font-size: 0.92em;">Botones rápidos de 1 clic (<i>Wi-Fi, Súper, Cerves</i>), filtro por meses, tocar cualquier gasto para editarlo y gráficos en <b>📊</b>.</div>
                </div>

                <div style="background: #090a10; border: 1px solid #262b44; border-left: 3px solid var(--arcade-red); padding: 10px; border-radius: 4px;">
                    <div style="font-weight: 700; color: var(--arcade-red); margin-bottom: 3px;">🚩 Sistema VAR e Intercambios</div>
                    <div style="color: var(--text-muted); font-size: 0.92em;">Impugna limpiezas falsas con <b>🚩 VAR</b> (2 votos) o solicita intercambiar semanas de limpieza con tus compañeros.</div>
                </div>

                <div style="background: #090a10; border: 1px solid #262b44; border-left: 3px solid var(--arcade-green); padding: 10px; border-radius: 4px;">
                    <div style="font-weight: 700; color: var(--arcade-green); margin-bottom: 3px;">🏆 Niveles XP, Títulos y Wanted</div>
                    <div style="color: var(--text-muted); font-size: 0.92em;">Sube de nivel (<b>LVL</b>) cumpliendo tareas y haciendo Bizums, desbloquea nuevos títulos dinámicos y evita caer en el cartel de <i>Wanted</i>.</div>
                </div>
            </div>

            <div style="padding: 12px 16px; background: #090a10; border-top: 2px solid var(--border-color);">
                <button type="button" id="btnCerrarPatchNotes" style="margin: 0; background: var(--arcade-green); color: #000;">¡ENTENDIDO! (START)</button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    document.getElementById('btnCerrarPatchNotes').onclick = async () => {
        window.playRetroSound('blip');
        localStorage.setItem(storageKey, 'true');
        overlay.remove();

        if (!parcheLogRegistradoEnGrupo) {
            parcheLogRegistradoEnGrupo = true;
            try {
                await updateDoc(doc(db, "grupos", idPiso), {
                    parche_notificado: PATCH_VERSION
                });
                await registrarActividad(
                    `ACTUALIZACIÓN V2.0: Nuevo menú de perfil, gráficos (📊), filtro mensual, niveles XP, sistema 🚩 VAR e intercambio de tareas.`,
                    "🕹️"
                );
            } catch (e) { console.error(e); }
        }
    };
}

// --- SISTEMA DE AVATARES, COLORES Y AJUSTES MANUALES DE FALTAS ---
window.avataresGrupo = {};
window.coloresGrupo = {};
window.ajustesFaltasGrupo = {};

function getAvatar(nombre) {
    return window.avataresGrupo[nombre] || "👾";
}

function getColor(nombre) {
    return window.coloresGrupo[nombre] || "#00e5ff";
}

function obtenerColorLibre() {
    const usados = Object.values(window.coloresGrupo || {});
    const libre = COLORES_HEX_BASE.find(c => !usados.includes(c));
    return libre || COLORES_HEX_BASE[Math.floor(Math.random() * COLORES_HEX_BASE.length)];
}

function obtenerEmojiLibre() {
    const usados = Object.values(window.avataresGrupo || {});
    const libre = EMOJIS_BASE.find(e => !usados.includes(e));
    return libre || EMOJIS_BASE[Math.floor(Math.random() * EMOJIS_BASE.length)];
}

function esUsuarioMaster() {
    if (!nombreUsuario) return false;
    const n = nombreUsuario.trim().toLowerCase();
    return n === 'diego' || nombreUsuario === creadorGrupo;
}

// --- SISTEMA DE HISTORIAL DE ACTIVIDAD Y BADGE DE NOTIFICACIÓN ---
async function registrarActividad(mensaje, icono) {
    if (!idPisoActual) return;
    const ahora = Date.now();
    try {
        await addDoc(collection(db, "grupos", idPisoActual, "historial"), {
            mensaje: mensaje,
            icono: icono,
            fecha: ahora
        });
        await updateDoc(doc(db, "grupos", idPisoActual), {
            ultima_actividad: ahora,
            ultimo_autor_actividad: nombreUsuario
        });
        localStorage.setItem(`visto_hist_${idPisoActual}`, String(ahora));
    } catch (e) { console.error("Error al registrar actividad", e); }
}

function verificarBadgeHistorial(datosGrupo = datosGrupoCache) {
    const badge = document.getElementById('badgeHistorial');
    const contadorSol = document.getElementById('contadorSolicitudesCampana');
    if (!badge || !idPisoActual) return;

    const misSolicitudesPendientes = solicitudesIntercambioCache.filter(
        s => s.destinatario === nombreUsuario && s.estado === 'pendiente'
    ).length;

    if (contadorSol) {
        if (misSolicitudesPendientes > 0) {
            contadorSol.innerText = String(misSolicitudesPendientes);
            contadorSol.classList.remove('hidden');
        } else {
            contadorSol.classList.add('hidden');
        }
    }

    const ultimaAct = datosGrupo.ultima_actividad || 0;
    const ultimoAutor = datosGrupo.ultimo_autor_actividad || "";
    const vistoLocal = Number(localStorage.getItem(`visto_hist_${idPisoActual}`) || 0);

    if (vistoLocal === 0) {
        localStorage.setItem(`visto_hist_${idPisoActual}`, String(ultimaAct || Date.now()));
    }

    const histAbierto = !document.getElementById('vistaHistorial').classList.contains('hidden');
    if (histAbierto) {
        localStorage.setItem(`visto_hist_${idPisoActual}`, String(Date.now()));
    }

    const hayActividadNoVista = !histAbierto && (ultimaAct > vistoLocal) && (ultimoAutor !== nombreUsuario);

    if (misSolicitudesPendientes > 0 || hayActividadNoVista) {
        badge.classList.remove('hidden');
    } else {
        badge.classList.add('hidden');
    }
}

// --- SISTEMA DE MODALES Y SELECTOR VISUAL DE COLORES ---
window.mostrarModal = function({ titulo, mensaje, tipo = 'alert', valorInput = '' }) {
    return new Promise((resolve) => {
        const overlay = document.getElementById('iosModalOverlay');
        const titleEl = document.getElementById('iosModalTitle');
        const msgEl = document.getElementById('iosModalMessage');
        const customEl = document.getElementById('iosModalCustomContent');
        const inputEl = document.getElementById('iosModalInput');
        const btnCancel = document.getElementById('iosModalBtnCancel');
        const btnConfirm = document.getElementById('iosModalBtnConfirm');
        
        titleEl.innerText = titulo;
        msgEl.innerText = mensaje;
        msgEl.classList.remove('hidden');
        customEl.innerHTML = '';
        customEl.classList.add('hidden');
        inputEl.classList.add('hidden');
        btnCancel.classList.add('hidden');
        btnConfirm.classList.remove('hidden');
        inputEl.value = valorInput;
        const esAccesoMaestro = titulo.toLowerCase().includes('acceso maestro');
        inputEl.classList.toggle('input-pass-mask', esAccesoMaestro);
        if (esAccesoMaestro) {
            inputEl.type = 'text';
            inputEl.setAttribute('autocapitalize', 'sentences');
        } else {
            inputEl.removeAttribute('autocapitalize');
            inputEl.type = (titulo.toLowerCase().includes('precio') || titulo.toLowerCase().includes('importe') || titulo.toLowerCase().includes('pin')) ? 'number' : 'text';
        }
        
        if (tipo === 'confirm' || tipo === 'prompt') btnCancel.classList.remove('hidden');
        if (tipo === 'prompt') inputEl.classList.remove('hidden');
        
        overlay.classList.add('active');
        const close = () => {
            inputEl.blur();
            if (document.activeElement && typeof document.activeElement.blur === 'function') {
                document.activeElement.blur();
            }
            overlay.classList.remove('active');
            btnConfirm.onclick = null;
            btnCancel.onclick = null;
            inputEl.onkeydown = null;
        };
        
        btnConfirm.onclick = () => { window.playRetroSound('blip'); close(); if (tipo === 'prompt') resolve(inputEl.value); else resolve(true); };
        btnCancel.onclick = () => { window.playRetroSound('blip'); close(); if (tipo === 'prompt') resolve(null); else resolve(false); };

        if (tipo === 'prompt') {
            setTimeout(() => inputEl.focus(), 60);
            inputEl.onkeydown = (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    btnConfirm.click();
                }
            };
        }
    });
};

window.mostrarSelectorColorModal = function(coloresDisponibles) {
    return new Promise((resolve) => {
        const overlay = document.getElementById('iosModalOverlay');
        const titleEl = document.getElementById('iosModalTitle');
        const msgEl = document.getElementById('iosModalMessage');
        const customEl = document.getElementById('iosModalCustomContent');
        const inputEl = document.getElementById('iosModalInput');
        const btnCancel = document.getElementById('iosModalBtnCancel');
        const btnConfirm = document.getElementById('iosModalBtnConfirm');

        titleEl.innerText = "🎨 ELEGIR COLOR";
        msgEl.innerText = "Toca el color que quieras para tu perfil:";
        msgEl.classList.remove('hidden');
        inputEl.classList.add('hidden');
        btnConfirm.classList.add('hidden');
        btnCancel.classList.remove('hidden');

        let gridHtml = '<div class="color-picker-grid">';
        coloresDisponibles.forEach(c => {
            gridHtml += `
                <button type="button" class="btn-color-option" data-hex="${c.hex}" style="border-color: ${c.hex};">
                    <span class="color-swatch-dot" style="background: ${c.hex};"></span>
                    <span>${c.nombreLimpio}</span>
                </button>`;
        });
        gridHtml += '</div>';

        customEl.innerHTML = gridHtml;
        customEl.classList.remove('hidden');
        overlay.classList.add('active');

        const close = () => {
            overlay.classList.remove('active');
            customEl.innerHTML = '';
            customEl.classList.add('hidden');
            btnConfirm.classList.remove('hidden');
            btnCancel.onclick = null;
        };

        customEl.querySelectorAll('.btn-color-option').forEach(btn => {
            btn.onclick = () => {
                const hex = btn.getAttribute('data-hex');
                window.playRetroSound('blip');
                close();
                resolve(hex);
            };
        });

        btnCancel.onclick = () => {
            window.playRetroSound('blip');
            close();
            resolve(null);
        };
    });
};

window.mostrarAlerta = (t, m) => window.mostrarModal({titulo: t, mensaje: m, tipo: 'alert'});
window.mostrarConfirmacion = (t, m) => window.mostrarModal({titulo: t, mensaje: m, tipo: 'confirm'});
window.mostrarPrompt = (t, m, val) => window.mostrarModal({titulo: t, mensaje: m, tipo: 'prompt', valorInput: val});

// --- NOTIFICACIONES TOAST FLOTANTES (2s, NO BLOQUEANTES) ---
window.mostrarToast = function(mensaje, icono = '✅') {
    const cont = document.getElementById('toastContainer');
    if (!cont) return;
    const toast = document.createElement('div');
    toast.className = 'roomy-toast';
    toast.innerHTML = `<span style="font-size:1.15em;">${escapeHtml(icono)}</span><span>${escapeHtml(mensaje)}</span>`;
    cont.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('visible'));
    setTimeout(() => {
        toast.classList.remove('visible');
        setTimeout(() => toast.remove(), 240);
    }, 2100);
};

// --- MICRO-ANIMACIÓN DE CELEBRACIÓN (CONFETI 8-BIT EN RETRO / PARTÍCULAS SUAVES EN APPLE GLASS) ---
window.lanzarCelebracion = function() {
    const layer = document.createElement('div');
    layer.className = 'confetti-layer';
    const esApple = document.body.classList.contains('tema-apple');
    const colores = esApple
        ? ['#0a84ff', '#30d158', '#ffd60a', '#ff453a', '#5ac8fa', '#bf5af2']
        : ['#ffbe0b', '#00e5ff', '#2ec4b6', '#ff0055', '#fb5607', '#ffffff'];

    const frag = document.createDocumentFragment();
    for (let i = 0; i < 28; i++) {
        const p = document.createElement('div');
        p.className = 'confetti-piece';
        const color = colores[i % colores.length];
        const angulo = (Math.PI * 2 * i) / 28 + (Math.random() * 0.25 - 0.12);
        const radio = 75 + Math.random() * 145;
        const cx = Math.cos(angulo) * radio;
        const cy = Math.sin(angulo) * radio - 35 + Math.random() * 80;
        const crot = (Math.random() > 0.5 ? 1 : -1) * (180 + Math.random() * 360);
        const cdelay = Math.round(Math.random() * 110);

        p.style.background = color;
        p.style.color = color;
        p.style.setProperty('--cx', `${cx.toFixed(0)}px`);
        p.style.setProperty('--cy', `${cy.toFixed(0)}px`);
        p.style.setProperty('--crot', `${crot.toFixed(0)}deg`);
        p.style.setProperty('--cdelay', `${cdelay}ms`);
        frag.appendChild(p);
    }
    layer.appendChild(frag);
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 1150);
};

const pantallaCrear = document.getElementById('pantallaCrear');
const pantallaUnirse = document.getElementById('pantallaUnirse');
const pantallaMisPisos = document.getElementById('pantallaMisPisos');
const pantallaDashboard = document.getElementById('pantallaDashboard');

async function iniciarApp() {
    aplicarTemaVisual(temaActual);
    actualizarTextoBotonSonido();
    actualizarVisibilidadHistorialGastos();
    const urlParams = new URLSearchParams(window.location.search);
    const pisoIdUrl = urlParams.get('id');
    if (pisoIdUrl) { 
        document.body.classList.add('pantalla-centrada'); 
        pantallaUnirse.classList.remove('hidden'); 
        await cargarPantallaUnirse(pisoIdUrl); 
        return; 
    }
    if (ultimoPisoActivo) {
        const pisoGuardado = misPisos.find(p => p.id === ultimoPisoActivo);
        if (pisoGuardado) { 
            document.body.classList.remove('pantalla-centrada'); 
            nombreUsuario = pisoGuardado.nombreUsuario; 
            idPisoActual = pisoGuardado.id; 
            mostrarDashboard(nombreUsuario, idPisoActual); 
            return; 
        }
    }
    if (misPisos.length > 0) { 
        document.body.classList.add('pantalla-centrada'); 
        mostrarPantallaMisPisos(); 
    } else { 
        document.body.classList.add('pantalla-centrada'); 
        pantallaCrear.classList.remove('hidden'); 
    }
}

function mostrarPantallaMisPisos() {
    idPisoEditandoCreacion = null;
    pantallaMisPisos.classList.remove('hidden');
    pantallaCrear.classList.add('hidden');
    pantallaUnirse.classList.add('hidden');
    document.getElementById('btnCancelarCrear').classList.remove('hidden');
    const div = document.getElementById('listaMisPisos');
    div.innerHTML = '';
    
    if (misPisos.length === 0) {
        div.innerHTML = '<p style="color: var(--text-muted); text-align: center; margin-bottom: 20px;">No tienes ningún piso guardado.</p>';
        return;
    }
    
    misPisos.forEach((piso, index) => {
        const fila = document.createElement('div');
        fila.style.cssText = "display: flex; gap: 8px; align-items: stretch; margin-bottom: 12px;";
        
        const btn = document.createElement('button');
        btn.className = 'btn-piso';
        btn.style.margin = "0";
        btn.style.flex = "1";
        btn.innerHTML = `▶ ${piso.nombrePiso} <br><small style="font-weight:600; font-size:0.8em; color: rgba(0,0,0,0.75); display: block; margin-top: 2px;">🕹️ Perfil: ${piso.nombreUsuario}</small>`;
        
        btn.onclick = () => {
            window.playRetroSound('blip');
            document.body.classList.remove('pantalla-centrada');
            pantallaMisPisos.classList.add('hidden');
            localStorage.setItem('ultimoPisoActivo', piso.id);
            nombreUsuario = piso.nombreUsuario;
            idPisoActual = piso.id;
            mostrarDashboard(piso.nombreUsuario, piso.id);
        };
        
        const btnEliminar = document.createElement('button');
        btnEliminar.innerHTML = "🗑️";
        btnEliminar.title = "Borrar piso de mi lista";
        btnEliminar.style.cssText = "background: #1e2238; border: 2px solid #ff0055; width: 50px; border-radius: 4px; cursor: pointer; font-size: 1.1em; display: flex; align-items: center; justify-content: center; margin: 0; flex-shrink: 0; box-shadow: 0 4px 0 #000;";
        
        btnEliminar.onclick = async () => {
            window.playRetroSound('hit');
            const seguro = await window.mostrarConfirmacion("Quitar Piso", `¿Seguro que quieres quitar "${piso.nombrePiso}" de tu lista de pisos guardados?`);
            if (seguro) {
                misPisos.splice(index, 1);
                localStorage.setItem('misPisos_v2', JSON.stringify(misPisos));
                if (localStorage.getItem('ultimoPisoActivo') === piso.id) {
                    localStorage.removeItem('ultimoPisoActivo');
                }
                mostrarPantallaMisPisos();
                if (misPisos.length === 0) {
                    pantallaMisPisos.classList.add('hidden');
                    pantallaCrear.classList.remove('hidden');
                }
            }
        };
        fila.appendChild(btn);
        fila.appendChild(btnEliminar);
        div.appendChild(fila);
    });
}

document.getElementById('btnIrCrearPiso').addEventListener('click', () => { 
    window.playRetroSound('blip'); 
    idPisoEditandoCreacion = null;
    document.getElementById('tituloPantallaCrear').innerText = '✨ NUEVO PISO';
    document.getElementById('btnCrear').innerText = 'CREAR PISO';
    document.getElementById('btnIrUnirsePiso2').classList.remove('hidden');
    document.getElementById('nombrePiso').value = '';
    nombresNuevos = [];
    actualizarListaNuevosNombres();
    pantallaMisPisos.classList.add('hidden'); 
    pantallaCrear.classList.remove('hidden'); 
});

document.getElementById('btnCancelarCrear').addEventListener('click', () => { 
    window.playRetroSound('blip'); 
    if (idPisoEditandoCreacion) {
        pantallaCrear.classList.add('hidden');
        pantallaUnirse.classList.remove('hidden');
        cargarPantallaUnirse(idPisoEditandoCreacion);
    } else {
        pantallaCrear.classList.add('hidden'); 
        pantallaMisPisos.classList.remove('hidden'); 
    }
});

// BOTÓN PARA VOLVER DESDE "ELIGE QUIÉN ERES" A EDITAR LOS NOMBRES DEL PISO RECIÉN CREADO
document.getElementById('btnVolverEditarNombres').addEventListener('click', async () => {
    window.playRetroSound('blip');
    if (!idPisoEnUnirse) return;

    try {
        const docSnap = await getDoc(doc(db, "grupos", idPisoEnUnirse));
        if (docSnap.exists()) {
            const datos = docSnap.data();
            idPisoEditandoCreacion = idPisoEnUnirse;
            document.getElementById('tituloPantallaCrear').innerText = '✏️ EDITAR NOMBRES';
            document.getElementById('nombrePiso').value = datos.nombre_piso || '';
            nombresNuevos = [...(datos.participantes || [])];
            actualizarListaNuevosNombres();
            document.getElementById('btnCrear').innerText = 'GUARDAR Y CONTINUAR';
            document.getElementById('btnIrUnirsePiso2').classList.add('hidden');
            document.getElementById('btnCancelarCrear').classList.remove('hidden');

            pantallaUnirse.classList.add('hidden');
            pantallaCrear.classList.remove('hidden');
        }
    } catch (e) {
        await window.mostrarAlerta("Error", "No se pudieron cargar los datos del piso.");
    }
});

async function procesarEnlaceInvitacion() {
    window.playRetroSound('blip');
    const enlace = await window.mostrarPrompt("Unirse a un piso", "Pega aquí el enlace o código que te han pasado:");
    if (enlace) {
        let idToJoin = enlace.trim();
        if (idToJoin.includes('?id=')) {
            idToJoin = idToJoin.split('?id=')[1].split('&')[0];
        }
        if (idToJoin) {
            document.body.classList.add('pantalla-centrada');
            pantallaMisPisos.classList.add('hidden');
            pantallaCrear.classList.add('hidden');
            pantallaUnirse.classList.remove('hidden');
            await cargarPantallaUnirse(idToJoin);
        }
    }
}
document.getElementById('btnIrUnirsePiso').addEventListener('click', procesarEnlaceInvitacion);
document.getElementById('btnIrUnirsePiso2').addEventListener('click', procesarEnlaceInvitacion);

document.getElementById('btnAñadirNombre').addEventListener('click', () => {
    const input = document.getElementById('inputNuevoNombre');
    const nombre = input.value.trim();
    if (nombre && !nombresNuevos.includes(nombre)) { 
        window.playRetroSound('blip');
        nombresNuevos.push(nombre); 
        actualizarListaNuevosNombres(); 
        input.value = ''; 
        input.focus();
    }
});

document.getElementById('inputNuevoNombre').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('btnAñadirNombre').click();
    }
});

function actualizarListaNuevosNombres() {
    const contenedor = document.getElementById('contenedorNuevosNombres'); 
    let html = '';
    nombresNuevos.forEach((nombre, index) => { 
        html += `<div class="tag-nombre"><span>👾 ${nombre}</span><span style="cursor:pointer;" onclick="quitarNombre(${index})">❌</span></div>`; 
    });
    contenedor.innerHTML = html;
}

window.quitarNombre = function(index) { 
    window.playRetroSound('hit');
    nombresNuevos.splice(index, 1); 
    actualizarListaNuevosNombres(); 
};

document.getElementById('btnCrear').addEventListener('click', async () => {
    const inputPendiente = document.getElementById('inputNuevoNombre').value.trim();
    if (inputPendiente && !nombresNuevos.includes(inputPendiente)) {
        nombresNuevos.push(inputPendiente);
        document.getElementById('inputNuevoNombre').value = '';
        actualizarListaNuevosNombres();
    }

    const nombrePiso = document.getElementById('nombrePiso').value.trim(); 
    const boton = document.getElementById('btnCrear');
    if (!nombrePiso || nombresNuevos.length === 0) {
        return await window.mostrarAlerta("Datos incompletos", "Escribe el nombre del piso y añade al menos a un inquilino.");
    }
    
    boton.innerText = "GUARDANDO..."; boton.disabled = true;

    try {
        if (idPisoEditandoCreacion) {
            const docRef = doc(db, "grupos", idPisoEditandoCreacion);
            const docSnap = await getDoc(docRef);
            let avataresActuales = {};
            let coloresActuales = {};
            if (docSnap.exists()) {
                avataresActuales = docSnap.data().avatares || {};
                coloresActuales = docSnap.data().colores || {};
            }

            nombresNuevos.forEach((n, idx) => {
                if (!avataresActuales[n]) avataresActuales[n] = EMOJIS_BASE[idx % EMOJIS_BASE.length];
                if (!coloresActuales[n]) coloresActuales[n] = COLORES_HEX_BASE[idx % COLORES_HEX_BASE.length];
            });

            await updateDoc(docRef, {
                nombre_piso: nombrePiso,
                participantes: nombresNuevos,
                avatares: avataresActuales,
                colores: coloresActuales
            });

            const idDestino = idPisoEditandoCreacion;
            idPisoEditandoCreacion = null;
            window.playRetroSound('blip');
            pantallaCrear.classList.add('hidden');
            pantallaUnirse.classList.remove('hidden');
            await cargarPantallaUnirse(idDestino);
        } else {
            const idUnico = 'piso-' + Math.random().toString(36).substring(2, 8);
            const tablonInicial = { wifi_nombre: "", wifi_pass: "", iban: "", notas: "" };
            
            const shuffledEmojis = [...EMOJIS_BASE].sort(() => 0.5 - Math.random());
            const shuffledColors = [...COLORES_HEX_BASE].sort(() => 0.5 - Math.random());
            
            let avataresNuevos = {};
            let coloresNuevos = {};
            nombresNuevos.forEach((n, idx) => {
                avataresNuevos[n] = shuffledEmojis[idx % shuffledEmojis.length];
                coloresNuevos[n] = shuffledColors[idx % shuffledColors.length];
            });
            
            await setDoc(doc(db, "grupos", idUnico), { 
                id: idUnico, 
                nombre_piso: nombrePiso, 
                creador: nombresNuevos[0], 
                participantes: nombresNuevos, 
                avatares: avataresNuevos,
                colores: coloresNuevos,
                ajustes_faltas: {},
                parche_notificado: PATCH_VERSION,
                ultima_actividad: Date.now(),
                tablon: tablonInicial, 
                fecha_creacion: new Date().toISOString() 
            });

            window.playRetroSound('blip');
            pantallaCrear.classList.add('hidden'); 
            pantallaUnirse.classList.remove('hidden');
            document.getElementById('nombrePiso').value = ""; 
            nombresNuevos = []; 
            actualizarListaNuevosNombres();
            await cargarPantallaUnirse(idUnico);
        }
    } catch (error) { 
        await window.mostrarAlerta("Error", "No se pudo guardar."); 
    } finally { 
        boton.innerText = idPisoEditandoCreacion ? "GUARDAR Y CONTINUAR" : "CREAR PISO"; 
        boton.disabled = false; 
    }
});

async function cargarPantallaUnirse(id) {
    idPisoEnUnirse = id;
    try {
        const docSnap = await getDoc(doc(db, "grupos", id));
        if (docSnap.exists()) {
            const datosPiso = docSnap.data(); 
            document.getElementById('tituloUnirse').innerText = `🕹️ ${datosPiso.nombre_piso}`;
            const listaNombres = document.getElementById('listaNombres'); 
            listaNombres.innerHTML = ''; 
            
            window.avataresGrupo = datosPiso.avatares || {};
            window.coloresGrupo = datosPiso.colores || {};
            
            datosPiso.participantes.forEach(nombre => {
                const btn = document.createElement('button'); 
                btn.innerText = `${getAvatar(nombre)} ${nombre}`; 
                btn.className = 'btn-name';
                btn.style.borderColor = getColor(nombre); 
                btn.onclick = () => { window.playRetroSound('blip'); unirseYGuardar(nombre, id, datosPiso.nombre_piso); }; 
                listaNombres.appendChild(btn);
            });
        } else { document.getElementById('tituloUnirse').innerText = "❌ PISO NO EXISTE"; }
    } catch (error) { document.getElementById('tituloUnirse').innerText = "ERROR DE CONEXIÓN"; }
}

function unirseYGuardar(nombre, id, nombrePiso) {
    misPisos = misPisos.filter(piso => piso.id !== id);
    misPisos.push({ id: id, nombrePiso: nombrePiso, nombreUsuario: nombre });
    localStorage.setItem('misPisos_v2', JSON.stringify(misPisos)); 
    localStorage.setItem('ultimoPisoActivo', id);
    nombreUsuario = nombre; idPisoActual = id;
    pantallaUnirse.classList.add('hidden'); 
    document.body.classList.remove('pantalla-centrada');
    window.history.pushState({}, document.title, window.location.pathname);
    mostrarDashboard(nombre, id);
}

async function mostrarDashboard(nombre, id) {
    resetearEstadoPisoEnMemoria();
    pantallaDashboard.classList.remove('hidden');
    programarModalNovedades();
    if (unsubGrupo) unsubGrupo();

    unsubGrupo = onSnapshot(doc(db, "grupos", id), async (docSnap) => {
        if (docSnap.exists()) {
            const datos = docSnap.data();
            datosGrupoCache = datos;
            window.avataresGrupo = datos.avatares || {};
            window.coloresGrupo = datos.colores || {};
            window.ajustesFaltasGrupo = datos.ajustes_faltas || {};
            creadorGrupo = datos.creador || "";
            participantesGrupo = datos.participantes || [];
            grupoCargado = true;
            parcheLogRegistradoEnGrupo = (datos.parche_notificado === PATCH_VERSION);

            // Si el nombre guardado en localStorage ya no existe (p.ej. otro compañero lo renombró o quitó), pedir elegir perfil
            if (participantesGrupo.length > 0 && !participantesGrupo.includes(nombreUsuario)) {
                desuscribirListenersPiso();
                localStorage.removeItem('ultimoPisoActivo');
                resetearEstadoPisoEnMemoria();
                document.getElementById('pantallaDashboard').classList.add('hidden');
                document.body.classList.add('pantalla-centrada');
                document.getElementById('pantallaUnirse').classList.remove('hidden');
                await cargarPantallaUnirse(id);
                await window.mostrarAlerta("Perfil actualizado", "Tu nombre anterior ya no aparece en este piso (puede que se haya renombrado). Elige tu perfil actual para continuar.");
                return;
            }
            
            document.getElementById('tituloDashboard').innerText = datos.nombre_piso;
            document.getElementById('nombreUsuarioActual').innerHTML = `${getAvatar(nombreUsuario)} <span style="color: ${getColor(nombreUsuario)}; font-weight: bold;">${escapeHtml(nombreUsuario)}</span>`;
            
            const btnMaster = document.getElementById('btnAbrirMaster');
            if (btnMaster) {
                if (esUsuarioMaster()) btnMaster.classList.remove('hidden');
                else btnMaster.classList.add('hidden');
            }

            verificarBadgeHistorial(datos);
            cargarTablon(datos.tablon || { wifi_nombre: "", wifi_pass: "", iban: "", notas: "" });
            actualizarEstadoBotonVacaciones();
            renderBarraPresencia();
            comprobarPresenciaPorIP(false);
            recalcularStrikesTotales();
            calcularBalancesYDeudas(ultimosGastos);
            if (!document.getElementById('vistaInquilinos').classList.contains('hidden')) {
                renderGestionInquilinos();
            }

            comprobarYMostrarNovedades(id);
        }
    });

    cargarListaGastos();
    cargarListaLimpieza();
    cargarListaCompra();
    cargarSolicitudesIntercambio();
}

// --- LÓGICA DEL MENÚ DE PAUSA / PERFIL DESPLEGABLE ---
const menuPerfil = document.getElementById('menuPerfil');
document.getElementById('btnPerfil').addEventListener('click', (e) => {
    e.stopPropagation(); 
    window.playRetroSound('blip');
    menuPerfil.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
    const contenedor = document.getElementById('contenedorMenuPerfil');
    if (contenedor && !contenedor.contains(e.target)) {
        menuPerfil.classList.add('hidden');
    }
});

document.getElementById('btnToggleSonido').addEventListener('click', (e) => {
    e.stopPropagation();
    sonidoActivo = !sonidoActivo;
    localStorage.setItem('sonido8Bit', sonidoActivo ? 'ON' : 'OFF');
    actualizarTextoBotonSonido();
    if (sonidoActivo) window.playRetroSound('blip');
});

document.getElementById('btnToggleTema').addEventListener('click', (e) => {
    e.stopPropagation();
    const menu = document.getElementById('menuPerfil');
    if (menu) menu.classList.add('hidden');
    const nuevoTema = temaActual === 'apple' ? 'retro' : 'apple';
    localStorage.setItem('temaRoomy', nuevoTema);
    aplicarTemaVisual(nuevoTema);
    window.playRetroSound('blip');
});

// --- MODAL ÚNICO DE NOVEDADES DE ACTUALIZACIÓN ---
const VERSION_NOVEDADES = '2026-12-14-v1';
let novedadesTimer = null;

function marcarNovedadesVistas() {
    localStorage.setItem('roomy_novedades_vistas', VERSION_NOVEDADES);
}

function cerrarModalNovedades() {
    marcarNovedadesVistas();
    cerrarOverlayConHistorial('modalNovedades');
}

function programarModalNovedades() {
    if (localStorage.getItem('roomy_novedades_vistas') === VERSION_NOVEDADES) return;
    if (novedadesTimer) clearTimeout(novedadesTimer);
    novedadesTimer = setTimeout(() => {
        novedadesTimer = null;
        if (localStorage.getItem('roomy_novedades_vistas') === VERSION_NOVEDADES) return;
        const dash = document.getElementById('pantallaDashboard');
        if (!dash || dash.classList.contains('hidden')) return;
        const btnApple = document.getElementById('btnProbarAppleNovedades');
        if (btnApple) btnApple.classList.toggle('hidden', temaActual === 'apple');
        abrirOverlayConHistorial('modalNovedades', () => marcarNovedadesVistas());
    }, 500);
}

document.getElementById('btnCerrarNovedadesX')?.addEventListener('click', () => {
    window.playRetroSound('blip');
    cerrarModalNovedades();
});

document.getElementById('btnCerrarNovedadesOk')?.addEventListener('click', () => {
    window.playRetroSound('blip');
    cerrarModalNovedades();
});

document.getElementById('btnProbarAppleNovedades')?.addEventListener('click', () => {
    localStorage.setItem('temaRoomy', 'apple');
    aplicarTemaVisual('apple');
    window.playRetroSound('blip');
    cerrarModalNovedades();
    window.mostrarToast('Estilo Apple activado', '🍏');
});

document.getElementById('modalNovedades')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalNovedades') cerrarModalNovedades();
});

// --- GESTOR UNIFICADO DE VISTAS FLOTANTES Y MODALES (SOPORTE BOTÓN/GESTO ATRÁS DEL MÓVIL EN TODAS LAS VISTAS) ---
const pilaOverlaysAbiertos = [];
let ignorarProximoPopstate = 0;

function abrirOverlayConHistorial(idOverlay, onClose = null) {
    const el = document.getElementById(idOverlay);
    if (!el) return;
    el.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    if (!pilaOverlaysAbiertos.some(item => item.id === idOverlay)) {
        pilaOverlaysAbiertos.push({ id: idOverlay, onClose });
        window.history.pushState({ overlayRoomy: idOverlay }, '');
    }
}

function reemplazarOverlayEnHistorial(idViejo, idNuevo, onCloseNuevo = null) {
    const elViejo = document.getElementById(idViejo);
    if (elViejo) elViejo.classList.add('hidden');
    const idx = pilaOverlaysAbiertos.findIndex(item => item.id === idViejo);
    if (idx !== -1) {
        const [viejo] = pilaOverlaysAbiertos.splice(idx, 1);
        if (typeof viejo.onClose === 'function') viejo.onClose();
    }
    const elNuevo = document.getElementById(idNuevo);
    if (!elNuevo) return;
    elNuevo.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    pilaOverlaysAbiertos.push({ id: idNuevo, onClose: onCloseNuevo });
    if (idx !== -1) {
        window.history.replaceState({ overlayRoomy: idNuevo }, '');
    } else {
        window.history.pushState({ overlayRoomy: idNuevo }, '');
    }
}

function cerrarOverlayConHistorial(idOverlay, { desdePopState = false } = {}) {
    const el = document.getElementById(idOverlay);
    if (el) el.classList.add('hidden');
    const idx = pilaOverlaysAbiertos.findIndex(item => item.id === idOverlay);
    if (idx !== -1) {
        const [item] = pilaOverlaysAbiertos.splice(idx, 1);
        if (typeof item.onClose === 'function') item.onClose();
        if (!desdePopState) {
            ignorarProximoPopstate++;
            window.history.back();
        }
    }
    if (pilaOverlaysAbiertos.length === 0) {
        document.body.style.overflow = 'auto';
    }
}

window.addEventListener('popstate', () => {
    if (ignorarProximoPopstate > 0) {
        ignorarProximoPopstate--;
        return;
    }
    if (pilaOverlaysAbiertos.length > 0) {
        const ultimo = pilaOverlaysAbiertos[pilaOverlaysAbiertos.length - 1];
        cerrarOverlayConHistorial(ultimo.id, { desdePopState: true });
    }
});

document.getElementById('btnAbrirAjustes').addEventListener('click', () => {
    menuPerfil.classList.add('hidden');
    window.playRetroSound('blip');
    window.scrollTo(0, 0);
    abrirOverlayConHistorial('vistaAjustes');
});

document.getElementById('btnCerrarAjustes').addEventListener('click', () => {
    window.playRetroSound('blip');
    cerrarOverlayConHistorial('vistaAjustes');
});

// --- GESTIÓN DE INQUILINOS (AÑADIR, RENOMBRAR Y QUITAR) ---
document.getElementById('btnGestionarInquilinos').addEventListener('click', () => {
    menuPerfil.classList.add('hidden');
    window.playRetroSound('blip');
    renderGestionInquilinos();
    window.scrollTo(0, 0);
    reemplazarOverlayEnHistorial('vistaAjustes', 'vistaInquilinos');
});

document.getElementById('btnCerrarInquilinos').addEventListener('click', () => {
    window.playRetroSound('blip');
    cerrarOverlayConHistorial('vistaInquilinos');
});

function renderGestionInquilinos() {
    const cont = document.getElementById('listaGestionInquilinos');
    if (!cont) return;
    let html = '';

    participantesGrupo.forEach(p => {
        const esYo = p === nombreUsuario;
        const saldo = ultimosBalances[p] || 0;
        const infoSaldo = Math.abs(saldo) > 0.01 ? `Saldo: ${saldo > 0 ? '+' : ''}${saldo.toFixed(2)}€` : 'Cuentas a 0.00€';
        const tel = (datosGrupoCache.telefonos && datosGrupoCache.telefonos[p]) ? datosGrupoCache.telefonos[p] : '';
        const infoTel = tel ? ` · 📞 ${escapeHtml(tel)}` : '';

        html += `
            <div class="manual-split-row">
                <div style="min-width: 0; flex: 1; padding-right: 8px;">
                    <span style="color: ${getColor(p)}; font-weight: 700; font-size: 1.05em;">
                        ${getAvatar(p)} ${escapeHtml(p)} ${esYo ? '<small style="color:var(--arcade-yellow);">(Tú)</small>' : ''}
                    </span>
                    <small style="display: block; color: var(--text-muted); font-size: 0.78em;">${infoSaldo}${infoTel}</small>
                </div>
                <div style="display: flex; align-items: center; gap: 6px;">
                    <button type="button" class="btn-secundario btn-master-ctrl" title="Teléfono WhatsApp" onclick="editarTelefonoInquilino('${escapeJsAttr(p)}')">📞</button>
                    <button type="button" class="btn-secundario btn-master-ctrl" title="Cambiar nombre" onclick="renombrarInquilinoPiso('${escapeJsAttr(p)}')">✏️</button>
                    <button type="button" class="btn-master-ctrl" style="background: var(--arcade-red); color: #fff;" title="Quitar del piso" onclick="eliminarInquilinoPiso('${escapeJsAttr(p)}')">🗑️</button>
                </div>
            </div>`;
    });
    cont.innerHTML = html;
}

document.getElementById('btnGuardarNuevoInquilino').addEventListener('click', async () => {
    const input = document.getElementById('inputAñadirInquilinoPanel');
    const nuevo = input.value.trim();
    if (!nuevo) return;

    if (participantesGrupo.some(p => p.toLowerCase() === nuevo.toLowerCase())) {
        return await window.mostrarAlerta("Nombre duplicado", `Ya existe un inquilino llamado "${nuevo}" en este piso.`);
    }

    const nuevosParticipantes = [...participantesGrupo, nuevo];
    const emojiLibre = obtenerEmojiLibre();
    const colorLibre = obtenerColorLibre();

    try {
        await updateDoc(doc(db, "grupos", idPisoActual), {
            participantes: nuevosParticipantes,
            [`avatares.${nuevo}`]: emojiLibre,
            [`colores.${nuevo}`]: colorLibre
        });
        input.value = '';
        window.playRetroSound('blip');
        registrarActividad(`**${nombreUsuario}** añadió a **${nuevo}** como inquilino del piso.`, "👥");
    } catch (e) {
        await window.mostrarAlerta("Error", "No se pudo añadir al inquilino.");
    }
});

document.getElementById('inputAñadirInquilinoPanel').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('btnGuardarNuevoInquilino').click();
    }
});

window.editarTelefonoInquilino = async function(persona) {
    const actual = (datosGrupoCache.telefonos && datosGrupoCache.telefonos[persona]) ? datosGrupoCache.telefonos[persona] : '';
    const nuevoRaw = await window.mostrarPrompt(
        "📞 Teléfono WhatsApp",
        `Escribe el número de móvil de ${persona} (Ej: 612345678 o +34612345678).\nDéjalo vacío para borrarlo:`,
        actual
    );
    if (nuevoRaw === null) return;
    const limpio = nuevoRaw.replace(/[^\d+]/g, '').trim();
    try {
        await updateDoc(doc(db, "grupos", idPisoActual), {
            [`telefonos.${persona}`]: limpio ? limpio : deleteField()
        });
        window.playRetroSound('blip');
        window.mostrarToast(limpio ? `Teléfono de ${persona} guardado` : `Teléfono de ${persona} borrado`, "📞");
    } catch (e) {
        await window.mostrarAlerta("Error", "No se pudo guardar el teléfono.");
    }
};

window.renombrarInquilinoPiso = async function(nombreViejo) {
    const nuevoNombreRaw = await window.mostrarPrompt("Cambiar Nombre", `Escribe el nuevo nombre para "${nombreViejo}":`, nombreViejo);
    if (!nuevoNombreRaw) return;
    const nuevoNombre = nuevoNombreRaw.trim();
    if (!nuevoNombre || nuevoNombre === nombreViejo) return;

    if (participantesGrupo.some(p => p.toLowerCase() === nuevoNombre.toLowerCase() && p !== nombreViejo)) {
        return await window.mostrarAlerta("Nombre en uso", `Ya hay otra persona llamada "${nuevoNombre}" en el piso.`);
    }

    try {
        const operaciones = [];
        const grupoRef = doc(db, "grupos", idPisoActual);

        const nuevosParticipantes = participantesGrupo.map(p => p === nombreViejo ? nuevoNombre : p);
        const nuevosAvatares = { ...window.avataresGrupo };
        if (nuevosAvatares[nombreViejo]) {
            nuevosAvatares[nuevoNombre] = nuevosAvatares[nombreViejo];
            delete nuevosAvatares[nombreViejo];
        }
        const nuevosColores = { ...window.coloresGrupo };
        if (nuevosColores[nombreViejo]) {
            nuevosColores[nuevoNombre] = nuevosColores[nombreViejo];
            delete nuevosColores[nombreViejo];
        }
        const nuevosAjustesFaltas = { ...window.ajustesFaltasGrupo };
        if (nuevosAjustesFaltas[nombreViejo] !== undefined) {
            nuevosAjustesFaltas[nuevoNombre] = nuevosAjustesFaltas[nombreViejo];
            delete nuevosAjustesFaltas[nombreViejo];
        }
        const nuevasVacacionesActivas = { ...(datosGrupoCache.vacaciones_activas || {}) };
        if (nuevasVacacionesActivas[nombreViejo]) {
            nuevasVacacionesActivas[nuevoNombre] = nuevasVacacionesActivas[nombreViejo];
            delete nuevasVacacionesActivas[nombreViejo];
        }
        Object.keys(nuevasVacacionesActivas).forEach(u => {
            const vac = nuevasVacacionesActivas[u];
            if (vac && Array.isArray(vac.cambios)) {
                vac.cambios = vac.cambios.map(c => ({
                    ...c,
                    sustituto: c.sustituto === nombreViejo ? nuevoNombre : c.sustituto,
                    prevOrigen: c.prevOrigen === nombreViejo ? nuevoNombre : c.prevOrigen,
                    prevDestino: c.prevDestino === nombreViejo ? nuevoNombre : c.prevDestino
                }));
            }
        });

        const nuevosEstadosPresencia = { ...(datosGrupoCache.estados_presencia || {}) };
        if (nuevosEstadosPresencia[nombreViejo]) {
            nuevosEstadosPresencia[nuevoNombre] = nuevosEstadosPresencia[nombreViejo];
            delete nuevosEstadosPresencia[nombreViejo];
        }
        const nuevosTelefonos = { ...(datosGrupoCache.telefonos || {}) };
        if (nuevosTelefonos[nombreViejo]) {
            nuevosTelefonos[nuevoNombre] = nuevosTelefonos[nombreViejo];
            delete nuevosTelefonos[nombreViejo];
        }

        const updateGrupoObj = {
            participantes: nuevosParticipantes,
            avatares: nuevosAvatares,
            colores: nuevosColores,
            ajustes_faltas: nuevosAjustesFaltas,
            vacaciones_activas: nuevasVacacionesActivas,
            estados_presencia: nuevosEstadosPresencia,
            telefonos: nuevosTelefonos
        };
        if (creadorGrupo === nombreViejo) updateGrupoObj.creador = nuevoNombre;
        operaciones.push({ type: 'update', ref: grupoRef, data: updateGrupoObj });

        ultimosGastos.forEach(g => {
            let cambiado = false;
            let nuevoPagador = g.pagador;
            let nuevoReceptor = g.receptor;
            let nuevoConcepto = g.concepto;

            if (g.pagador === nombreViejo) { nuevoPagador = nuevoNombre; cambiado = true; }
            if (g.receptor === nombreViejo) { nuevoReceptor = nuevoNombre; cambiado = true; }
            if (g.concepto === `💸 Bizum de ${nombreViejo}`) { nuevoConcepto = `💸 Bizum de ${nuevoNombre}`; cambiado = true; }

            let nuevosInv = (g.involucrados || []).map(inv => {
                if (typeof inv === 'string') {
                    if (inv === nombreViejo) { cambiado = true; return nuevoNombre; }
                    return inv;
                } else if (inv && inv.nombre === nombreViejo) {
                    cambiado = true;
                    return { ...inv, nombre: nuevoNombre };
                }
                return inv;
            });

            if (cambiado) {
                const gastoRef = doc(db, "grupos", idPisoActual, "gastos", g.id);
                const objGasto = { pagador: nuevoPagador, involucrados: nuevosInv, concepto: nuevoConcepto };
                if (nuevoReceptor !== undefined) objGasto.receptor = nuevoReceptor;
                operaciones.push({ type: 'update', ref: gastoRef, data: objGasto });
            }
        });

        zonasLimpiezaCache.forEach(z => {
            let cambiado = false;
            let nuevosResp = (z.responsables || []).map(r => {
                if (r === nombreViejo) { cambiado = true; return nuevoNombre; }
                return r;
            });

            let nuevasHechas = { ...(z.semanas_hechas || {}) };
            Object.keys(nuevasHechas).forEach(ts => {
                if (nuevasHechas[ts] === nombreViejo) { nuevasHechas[ts] = nuevoNombre; cambiado = true; }
                else if (nuevasHechas[ts] === `${nombreViejo}_Tarde`) { nuevasHechas[ts] = `${nuevoNombre}_Tarde`; cambiado = true; }
            });

            let nuevosVar = { ...(z.var_votos || {}) };
            Object.keys(nuevosVar).forEach(ts => {
                if (Array.isArray(nuevosVar[ts]) && nuevosVar[ts].includes(nombreViejo)) {
                    nuevosVar[ts] = nuevosVar[ts].map(v => v === nombreViejo ? nuevoNombre : v);
                    cambiado = true;
                }
            });

            let nuevasAnclas = { ...(z.anclas_turno || {}) };
            Object.keys(nuevasAnclas).forEach(ts => {
                if (nuevasAnclas[ts] === nombreViejo) {
                    nuevasAnclas[ts] = nuevoNombre;
                    cambiado = true;
                }
            });

            let nuevasPermutas = { ...(z.permutas_semana || {}) };
            Object.keys(nuevasPermutas).forEach(ts => {
                if (nuevasPermutas[ts] === nombreViejo) {
                    nuevasPermutas[ts] = nuevoNombre;
                    cambiado = true;
                }
            });

            let nuevasAsignaciones = { ...(z.asignaciones_semana || {}) };
            Object.keys(nuevasAsignaciones).forEach(ts => {
                if (nuevasAsignaciones[ts] === nombreViejo) {
                    nuevasAsignaciones[ts] = nuevoNombre;
                    cambiado = true;
                }
            });

            if (cambiado) {
                const zonaRef = doc(db, "grupos", idPisoActual, "zonas_limpieza", z.id);
                operaciones.push({
                    type: 'update',
                    ref: zonaRef,
                    data: {
                        responsables: nuevosResp,
                        semanas_hechas: nuevasHechas,
                        var_votos: nuevosVar,
                        anclas_turno: nuevasAnclas,
                        permutas_semana: nuevasPermutas,
                        asignaciones_semana: nuevasAsignaciones
                    }
                });
            }
        });

        // Actualizar también solicitudes de intercambio pendientes
        solicitudesIntercambioCache.forEach(sol => {
            const updSol = {};
            if (sol.solicitante === nombreViejo) updSol.solicitante = nuevoNombre;
            if (sol.destinatario === nombreViejo) updSol.destinatario = nuevoNombre;
            if (Object.keys(updSol).length > 0) {
                operaciones.push({
                    type: 'update',
                    ref: doc(db, "grupos", idPisoActual, "solicitudes_intercambio", sol.id),
                    data: updSol
                });
            }
        });

        // Actualizar también lista de la compra
        const compraSnap = await getDocs(collection(db, "grupos", idPisoActual, "compra"));
        compraSnap.forEach(d => {
            if (d.data().añadidoPor === nombreViejo) {
                operaciones.push({
                    type: 'update',
                    ref: doc(db, "grupos", idPisoActual, "compra", d.id),
                    data: { añadidoPor: nuevoNombre }
                });
            }
        });

        await ejecutarBatchSeguro(operaciones);

        if (nombreUsuario === nombreViejo) {
            nombreUsuario = nuevoNombre;
            let pLocal = misPisos.find(p => p.id === idPisoActual);
            if (pLocal) {
                pLocal.nombreUsuario = nuevoNombre;
                localStorage.setItem('misPisos_v2', JSON.stringify(misPisos));
            }
            document.getElementById('nombreUsuarioActual').innerHTML = `${getAvatar(nombreUsuario)} <span style="color: ${getColor(nombreUsuario)}; font-weight: bold;">${escapeHtml(nombreUsuario)}</span>`;
        }

        window.playRetroSound('blip');
        registrarActividad(`**${nombreUsuario}** cambió el nombre de "${nombreViejo}" a **${nuevoNombre}**.`, "✏️");
    } catch (e) {
        console.error(e);
        await window.mostrarAlerta("Error", "No se pudo renombrar al inquilino.");
    }
};

window.eliminarInquilinoPiso = async function(nombreBorrar) {
    if (participantesGrupo.length <= 1) {
        return await window.mostrarAlerta("Acción no permitida", "No puedes dejar el piso sin ningún inquilino.");
    }

    const saldo = ultimosBalances[nombreBorrar] || 0;
    const avisoSaldo = Math.abs(saldo) > 0.02 
        ? `⚠️ ATENCIÓN: ${nombreBorrar} tiene un saldo pendiente de ${saldo.toFixed(2)}€.\n\n` 
        : '';

    const seguro = await window.mostrarConfirmacion(
        "Quitar Inquilino",
        `${avisoSaldo}¿Seguro que quieres quitar a "${nombreBorrar}" del piso?`
    );
    if (!seguro) return;

    try {
        const operaciones = [];
        const nuevosParticipantes = participantesGrupo.filter(p => p !== nombreBorrar);

        operaciones.push({
            type: 'update',
            ref: doc(db, "grupos", idPisoActual),
            data: { participantes: nuevosParticipantes }
        });

        zonasLimpiezaCache.forEach(z => {
            if ((z.responsables || []).includes(nombreBorrar)) {
                const filtrados = z.responsables.filter(r => r !== nombreBorrar);
                if (filtrados.length > 0) {
                    operaciones.push({
                        type: 'update',
                        ref: doc(db, "grupos", idPisoActual, "zonas_limpieza", z.id),
                        data: { responsables: filtrados }
                    });
                }
            }
        });

        await ejecutarBatchSeguro(operaciones);
        window.playRetroSound('hit');
        registrarActividad(`**${nombreUsuario}** quitó a "${nombreBorrar}" de la lista de inquilinos.`, "👋");

        if (nombreBorrar === nombreUsuario) {
            desuscribirListenersPiso();
            resetearEstadoPisoEnMemoria();
            document.body.style.overflow = 'auto';
            document.getElementById('vistaInquilinos').classList.add('hidden');
            document.getElementById('pantallaDashboard').classList.add('hidden');
            document.body.classList.add('pantalla-centrada');
            document.getElementById('pantallaUnirse').classList.remove('hidden');
            await cargarPantallaUnirse(idPisoActual);
        }
    } catch (e) {
        await window.mostrarAlerta("Error", "No se pudo eliminar al inquilino.");
    }
};

// --- LÓGICA DEL PANEL MAESTRO (CONTROL DE FALTAS, CAMBIO DE TURNOS Y AUDITORÍA) ---
document.getElementById('btnAbrirMaster').addEventListener('click', async () => {
    menuPerfil.classList.add('hidden');
    if (!esUsuarioMaster()) return;

    const pinIntroducido = await window.mostrarPrompt("👑 ACCESO MAESTRO", "Introduce tu PIN secreto de administrador:");
    if (pinIntroducido === null) return;

    const pinEsperado = String(datosGrupoCache.master_pin || MASTER_PIN_DEFAULT);
    if (pinIntroducido.trim() !== pinEsperado) {
        window.playRetroSound('hit');
        return await window.mostrarAlerta("Acceso Denegado", "PIN incorrecto.");
    }

    window.playRetroSound('blip');
    renderPanelMaestro();
    window.scrollTo(0, 0);
    abrirOverlayConHistorial('vistaMaster');
});

document.getElementById('btnCerrarMaster').addEventListener('click', () => {
    window.playRetroSound('blip');
    cerrarOverlayConHistorial('vistaMaster');
});

window.modificarFaltaManual = async function(persona, delta) {
    window.playRetroSound('blip');
    const actualAjuste = window.ajustesFaltasGrupo[persona] || 0;
    const autoBase = strikesAutomaticos[persona] || 0;
    
    if (autoBase + actualAjuste + delta < 0) return;

    const nuevoAjuste = actualAjuste + delta;
    try {
        await updateDoc(doc(db, "grupos", idPisoActual), {
            [`ajustes_faltas.${persona}`]: nuevoAjuste
        });
    } catch (e) {
        await window.mostrarAlerta("Error", "No se pudo actualizar la falta.");
    }
};

window.anularTareaSemanaActual = async function(idZona, nombreZona, responsable) {
    const seguro = await window.mostrarConfirmacion("Anular Tarea", `¿Desmarcar "${nombreZona}" de ${responsable} por no haberla hecho realmente?`);
    if (!seguro) return;

    const tsActual = obtenerLunes(new Date());
    try {
        const updateObj = {
            ...construirBorradoClavesSemana('semanas_hechas', tsActual),
            ...construirBorradoClavesSemana('var_votos', tsActual)
        };
        await updateDoc(doc(db, "grupos", idPisoActual, "zonas_limpieza", idZona), updateObj);
        window.playRetroSound('hit');
        renderPanelMaestro();
    } catch (e) {
        await window.mostrarAlerta("Error", "No se pudo anular la tarea.");
    }
};

function actualizarSelectoresTurnoMaster() {
    const selZona = document.getElementById('masterSelectZona');
    const selSem = document.getElementById('masterSelectSemana');
    const selResp = document.getElementById('masterSelectResponsable');
    const btnGuardar = document.getElementById('btnMasterGuardarTurno');
    if (!selZona || !selSem || !selResp || !btnGuardar) return;

    if (zonasLimpiezaCache.length === 0) {
        selZona.innerHTML = '<option value="">Sin zonas creadas</option>';
        selSem.innerHTML = '<option value="">-</option>';
        selResp.innerHTML = '<option value="">-</option>';
        btnGuardar.disabled = true;
        return;
    }
    btnGuardar.disabled = false;

    const prevZona = selZona.value;
    let htmlZonas = '';
    zonasLimpiezaCache.forEach(z => {
        const tagTipo = esZonaComunParaTodos(z) ? '🏠 Común' : '🚿 Parcial';
        htmlZonas += `<option value="${z.id}">${z.nombre_zona} (${tagTipo})</option>`;
    });
    selZona.innerHTML = htmlZonas;
    if (zonasLimpiezaCache.some(z => z.id === prevZona)) {
        selZona.value = prevZona;
    }

    poblarSemanasYResponsablesMaster();
}

function poblarSemanasYResponsablesMaster() {
    const selZona = document.getElementById('masterSelectZona');
    const selSem = document.getElementById('masterSelectSemana');
    if (!selZona || !selSem) return;

    const zonaObj = zonasLimpiezaCache.find(z => z.id === selZona.value);
    if (!zonaObj) return;

    const tsHoy = obtenerLunes(new Date());
    const prevSem = Number(selSem.value);
    let htmlSemanas = '';
    let opcionesValidas = [];

    for (let offset = -4; offset <= 8; offset++) {
        const tsLunes = sumarDiasCalendario(tsHoy, offset * 7);
        const freq = zonaObj.frecuencia || 1;
        const tsBase = obtenerLunes(new Date(zonaObj.fecha_base));
        const semDiff = Math.round((tsLunes - tsBase) / 604800000);
        if (semDiff < 0 || semDiff % freq !== 0) continue;

        const dLun = new Date(tsLunes);
        const dDom = new Date(sumarDiasCalendario(tsLunes, 6));
        const strLun = dLun.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
        const strDom = dDom.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
        const etiqueta = offset === 0 
            ? `📍 Esta semana (${strLun} - ${strDom})` 
            : (offset < 0 ? `⏪ Hace ${Math.abs(offset)} sem (${strLun} - ${strDom})` : `⏩ En +${offset} sem (${strLun} - ${strDom})`);

        htmlSemanas += `<option value="${tsLunes}">${etiqueta}</option>`;
        opcionesValidas.push(tsLunes);
    }

    selSem.innerHTML = htmlSemanas;
    if (opcionesValidas.includes(prevSem)) {
        selSem.value = String(prevSem);
    } else if (opcionesValidas.includes(tsHoy)) {
        selSem.value = String(tsHoy);
    }

    actualizarResponsablesMasterSegunSemana();
}

function actualizarResponsablesMasterSegunSemana() {
    const selZona = document.getElementById('masterSelectZona');
    const selSem = document.getElementById('masterSelectSemana');
    const selResp = document.getElementById('masterSelectResponsable');
    if (!selZona || !selSem || !selResp) return;

    const zonaObj = zonasLimpiezaCache.find(z => z.id === selZona.value);
    const tsSemana = Number(selSem.value);
    if (!zonaObj || !tsSemana) return;

    const asigs = calcularAsignacionesParaSemana(new Date(tsSemana));
    const asigZona = asigs.find(a => a.idZona === zonaObj.id);
    const actualAsignado = asigZona ? asigZona.leTocaA : '';

    let htmlResp = '';
    (zonaObj.responsables || []).forEach(p => {
        const marcaActual = (p === actualAsignado) ? ' (Asignado actual)' : '';
        htmlResp += `<option value="${p}" ${p === actualAsignado ? 'selected' : ''}>${getAvatar(p)} ${p}${marcaActual}</option>`;
    });
    selResp.innerHTML = htmlResp;
}

document.getElementById('masterSelectZona').addEventListener('change', () => {
    window.playRetroSound('blip');
    poblarSemanasYResponsablesMaster();
});

document.getElementById('masterSelectSemana').addEventListener('change', () => {
    window.playRetroSound('blip');
    actualizarResponsablesMasterSegunSemana();
});

document.getElementById('btnMasterGuardarTurno').addEventListener('click', async () => {
    const idZona = document.getElementById('masterSelectZona').value;
    const tsSemana = Number(document.getElementById('masterSelectSemana').value);
    const nuevoResp = document.getElementById('masterSelectResponsable').value;

    const zonaObj = zonasLimpiezaCache.find(z => z.id === idZona);
    if (!zonaObj || !tsSemana || !nuevoResp) return;

    const btn = document.getElementById('btnMasterGuardarTurno');
    btn.disabled = true;
    btn.innerText = "APLICANDO...";

    try {
        const tsHoy = obtenerLunes(new Date());
        const claveSemana = formatearClaveSemana(tsSemana);
        const claveHoy = formatearClaveSemana(tsHoy);

        const nuevasAnclas = { ...(zonaObj.anclas_turno || {}) };
        const nuevasPrios = { ...(zonaObj.anclas_prio || {}) };
        const nuevasPermutas = { ...(zonaObj.permutas_semana || {}) };
        const nuevasAsignaciones = { ...(zonaObj.asignaciones_semana || {}) };

        Object.keys(nuevasAnclas).forEach(k => {
            const tk = obtenerTsDesdeClaveSemana(k);
            if (isFinite(tk) && tk >= tsSemana) {
                delete nuevasAnclas[k];
                delete nuevasPrios[k];
            }
        });
        Object.keys(nuevasAsignaciones).forEach(k => {
            const tk = obtenerTsDesdeClaveSemana(k);
            if (isFinite(tk) && tk >= tsSemana) {
                delete nuevasAsignaciones[k];
            }
        });
        Object.keys(nuevasPermutas).forEach(k => {
            const tk = obtenerTsDesdeClaveSemana(k);
            if (isFinite(tk) && formatearClaveSemana(tk) === claveSemana) {
                delete nuevasPermutas[k];
            }
        });

        nuevasAnclas[claveSemana] = nuevoResp;
        nuevasPrios[claveSemana] = Date.now();
        if (claveSemana <= claveHoy) {
            nuevasAsignaciones[claveSemana] = nuevoResp;
        }

        const operaciones = [{
            type: 'update',
            ref: doc(db, "grupos", idPisoActual, "zonas_limpieza", idZona),
            data: {
                anclas_turno: nuevasAnclas,
                anclas_prio: nuevasPrios,
                permutas_semana: nuevasPermutas,
                asignaciones_semana: nuevasAsignaciones
            }
        }];

        // Si se cambia un turno de esta semana, descongelamos las demás zonas de esta semana que aún no estén confirmadas
        // para que el motor pueda reequilibrar y evitar que alguien cargue con dos tareas esta semana.
        if (claveSemana === claveHoy) {
            zonasLimpiezaCache.forEach(otraZ => {
                if (otraZ.id === idZona) return;
                if (obtenerConfirmacionSemana(otraZ, tsSemana)) return;
                if (obtenerAnclaExactaSemana(otraZ, tsSemana)) return;

                const asigOtras = { ...(otraZ.asignaciones_semana || {}) };
                let borrado = false;
                Object.keys(asigOtras).forEach(k => {
                    const tk = obtenerTsDesdeClaveSemana(k);
                    if (isFinite(tk) && formatearClaveSemana(tk) === claveSemana) {
                        delete asigOtras[k];
                        borrado = true;
                    }
                });
                if (borrado) {
                    operaciones.push({
                        type: 'update',
                        ref: doc(db, "grupos", idPisoActual, "zonas_limpieza", otraZ.id),
                        data: { asignaciones_semana: asigOtras }
                    });
                }
            });
        }

        await ejecutarBatchSeguro(operaciones);
        window.playRetroSound('powerup');
        const fechaStr = new Date(tsSemana).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
        await window.mostrarAlerta("Turno Actualizado", `En la semana del ${fechaStr}, "${zonaObj.nombre_zona}" pasa a ${nuevoResp} y las semanas siguientes se han reequilibrado automáticamente.`);
    } catch (e) {
        console.error(e);
        await window.mostrarAlerta("Error", "No se pudo aplicar el cambio de turno.");
    } finally {
        btn.disabled = false;
        btn.innerText = "APLICAR CAMBIO DE TURNO";
    }
});

document.getElementById('btnMasterLimpiarPermutas').addEventListener('click', async () => {
    const tsHoy = obtenerLunes(new Date());
    const operaciones = [];
    let totalPermutas = 0;

    zonasLimpiezaCache.forEach(z => {
        const perm = z.permutas_semana || {};
        const borrados = {};
        let hayEnZona = false;

        Object.keys(perm).forEach(k => {
            const tk = obtenerTsDesdeClaveSemana(k);
            if (isFinite(tk) && tk >= tsHoy) {
                borrados[`permutas_semana.${k}`] = deleteField();
                hayEnZona = true;
                totalPermutas++;
            }
        });

        if (hayEnZona) {
            operaciones.push({
                type: 'update',
                ref: doc(db, "grupos", idPisoActual, "zonas_limpieza", z.id),
                data: borrados
            });
        }
    });

    const tieneVacaciones = datosGrupoCache.vacaciones_activas && Object.keys(datosGrupoCache.vacaciones_activas).length > 0;
    if (totalPermutas === 0 && !tieneVacaciones) {
        return await window.mostrarAlerta("Sin cambios pendientes", "No hay permutas ni vacaciones activas desde esta semana en adelante.");
    }

    const seguro = await window.mostrarConfirmacion(
        "↩️ Restaurar Calendario",
        `Se eliminarán ${totalPermutas} intercambio(s)/vacaciones desde esta semana en adelante para devolver las tareas a su rotación normal (el historial pasado no se toca).\n\n¿Continuar?`
    );
    if (!seguro) return;

    const btn = document.getElementById('btnMasterLimpiarPermutas');
    btn.disabled = true;
    btn.innerText = "RESTAURANDO...";
    try {
        if (tieneVacaciones) {
            operaciones.push({
                type: 'update',
                ref: doc(db, "grupos", idPisoActual),
                data: { vacaciones_activas: deleteField() }
            });
        }
        await ejecutarBatchSeguro(operaciones);
        window.playRetroSound('powerup');
        await window.mostrarAlerta("Calendario restaurado", "Se han restaurado tus tareas y el calendario normal desde esta semana en adelante.");
        renderPanelMaestro();
    } catch (e) {
        console.error(e);
        await window.mostrarAlerta("Error", "No se pudieron restaurar las permutas.");
    } finally {
        btn.disabled = false;
        btn.innerText = "↩️ RESTAURAR PERMUTAS / VACACIONES ACTUALES";
    }
});

function renderSemanasVaciasMaster() {
    const sel = document.getElementById('masterSelectSemanaVacia');
    const lista = document.getElementById('listaSemanasVaciasMaster');
    if (!sel || !lista) return;

    const tsHoy = obtenerLunes(new Date());
    const claveHoy = formatearClaveSemana(tsHoy);
    const seleccionPrevia = sel.value;

    let opts = '';
    for (let i = 0; i < 20; i++) {
        const tsSem = sumarDiasCalendario(tsHoy, i * 7);
        const claveSem = formatearClaveSemana(tsSem);
        const etiqueta = i === 0 ? `Esta semana (${formatearRangoSemana(tsSem)})` : `Del ${formatearRangoSemana(tsSem)}`;
        opts += `<option value="${claveSem}">${etiqueta}</option>`;
    }
    sel.innerHTML = opts;
    if (seleccionPrevia && sel.querySelector(`option[value="${seleccionPrevia}"]`)) {
        sel.value = seleccionPrevia;
    }

    const manuales = obtenerSemanasSinNadieManuales().filter(c => c >= claveHoy);
    const todas = new Map();
    manuales.forEach(c => todas.set(c, 'manual'));

    // También mostramos semanas futuras vacías automáticamente porque todos marcaron vacaciones
    for (let i = 0; i < 26; i++) {
        const claveSem = formatearClaveSemana(sumarDiasCalendario(tsHoy, i * 7));
        if (!todas.has(claveSem)) {
            const info = esSemanaSinNadie(claveSem);
            if (info.vacia) todas.set(claveSem, info.motivo);
        }
    }

    const clavesOrdenadas = Array.from(todas.keys()).sort();
    if (clavesOrdenadas.length === 0) {
        lista.innerHTML = '<p style="color: var(--text-muted); text-align: center; font-size: 0.82em; margin: 0;">No hay ninguna semana marcada sin nadie en el piso.</p>';
        return;
    }

    let html = '';
    clavesOrdenadas.forEach(claveSem => {
        const tsSem = obtenerTsDesdeClaveSemana(claveSem);
        const motivo = todas.get(claveSem);
        const esManual = motivo === 'manual';
        const sub = esManual ? 'Marcada manualmente' : 'Automática (todos de vacaciones)';
        const btnQuitar = esManual
            ? `<button type="button" class="btn-secundario" style="width:auto; margin:0; padding:6px 10px; font-size:9px; color:var(--arcade-red); border-color:var(--arcade-red);" onclick="desmarcarSemanaVaciaMaster('${claveSem}')">✕ QUITAR</button>`
            : `<span style="font-size:0.75em; color:var(--arcade-green); font-weight:700;">AUTO</span>`;
        html += `
            <div class="manual-split-row">
                <div>
                    <div style="font-weight:700; font-size:0.92em; color:var(--border-highlight);">🏖️ ${formatearRangoSemana(tsSem)}</div>
                    <small style="color:var(--text-muted); font-size:0.75em;">${sub}</small>
                </div>
                ${btnQuitar}
            </div>`;
    });
    lista.innerHTML = html;
}

document.getElementById('btnMasterMarcarSemanaVacia')?.addEventListener('click', async () => {
    const sel = document.getElementById('masterSelectSemanaVacia');
    if (!sel || !sel.value) return;
    const claveSem = sel.value;
    const actuales = obtenerSemanasSinNadieManuales();
    if (actuales.includes(claveSem)) {
        window.mostrarToast('Esa semana ya está marcada como vacía', 'ℹ️');
        return;
    }

    const btn = document.getElementById('btnMasterMarcarSemanaVacia');
    btn.disabled = true;
    try {
        const nuevas = [...actuales, claveSem].sort();
        const tsSem = obtenerTsDesdeClaveSemana(claveSem);
        const operaciones = [{
            type: 'update',
            ref: doc(db, "grupos", idPisoActual),
            data: { semanas_sin_nadie: nuevas }
        }];

        // Si había asignaciones congeladas o permutas sin confirmar en esa semana, las limpiamos para dejarla en blanco
        zonasLimpiezaCache.forEach(z => {
            if (obtenerConfirmacionSemana(z, tsSem)) return;
            const borrados = {
                ...construirBorradoClavesSemana('asignaciones_semana', tsSem),
                ...construirBorradoClavesSemana('permutas_semana', tsSem)
            };
            if (Object.keys(borrados).length > 0) {
                operaciones.push({
                    type: 'update',
                    ref: doc(db, "grupos", idPisoActual, "zonas_limpieza", z.id),
                    data: borrados
                });
            }
        });

        await ejecutarBatchSeguro(operaciones);
        window.playRetroSound('blip');
        window.mostrarToast('Semana marcada sin limpieza', '🏖️');
    } catch (e) {
        console.error(e);
        await window.mostrarAlerta("Error", "No se pudo marcar la semana como vacía.");
    } finally {
        btn.disabled = false;
    }
});

window.desmarcarSemanaVaciaMaster = async function(claveSem) {
    try {
        const nuevas = obtenerSemanasSinNadieManuales().filter(c => c !== claveSem);
        await updateDoc(doc(db, "grupos", idPisoActual), {
            semanas_sin_nadie: nuevas.length > 0 ? nuevas : deleteField()
        });
        window.playRetroSound('blip');
        window.mostrarToast('Semana reactivada con limpieza normal', '✅');
    } catch (e) {
        console.error(e);
        await window.mostrarAlerta("Error", "No se pudo reactivar la semana.");
    }
};

function renderPanelMaestro() {
    const contFaltas = document.getElementById('listaControlFaltasMaster');
    const contTareas = document.getElementById('listaAuditoriaTareasMaster');
    if (!contFaltas || !contTareas) return;

    renderSemanasVaciasMaster();

    let htmlFaltas = '';
    participantesGrupo.forEach(p => {
        const total = ultimosStrikes[p] || 0;
        htmlFaltas += `
            <div class="manual-split-row">
                <div>
                    <span style="color: ${getColor(p)}; font-weight: 700; font-size: 1.05em;">${getAvatar(p)} ${escapeHtml(p)}</span>
                    <small style="display: block; color: var(--text-muted); font-size: 0.75em;">Faltas activas: <b style="color: var(--arcade-yellow);">${total}</b></small>
                </div>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <button type="button" class="btn-secundario btn-master-ctrl" onclick="modificarFaltaManual('${escapeJsAttr(p)}', -1)">-1</button>
                    <span style="font-family: var(--font-pixel); font-size: 0.9em; min-width: 26px; text-align: center; color: ${total > 0 ? 'var(--arcade-red)' : 'var(--text-main)'};">${total}</span>
                    <button type="button" class="btn-master-ctrl" style="background: var(--arcade-red); color: #fff;" onclick="modificarFaltaManual('${escapeJsAttr(p)}', 1)">+1</button>
                </div>
            </div>`;
    });
    contFaltas.innerHTML = htmlFaltas;

    actualizarSelectoresTurnoMaster();

    const tsActual = obtenerLunes(new Date());
    const asigs = calcularAsignacionesParaSemana(new Date(tsActual));
    const hechasEstaSemana = asigs.filter(a => obtenerConfirmacionSemana(a.zonaRef, tsActual));

    if (hechasEstaSemana.length === 0) {
        contTareas.innerHTML = '<p style="color: var(--text-muted); text-align: center; font-size: 0.85em; margin: 0;">Nadie ha marcado tareas como completadas esta semana todavía.</p>';
    } else {
        let htmlTareas = '';
        hechasEstaSemana.forEach(a => {
            const confRaw = obtenerConfirmacionSemana(a.zonaRef, tsActual);
            const marcadaPor = String(confRaw || a.leTocaA).replace('_Tarde', '');
            htmlTareas += `
                <div class="manual-split-row">
                    <div>
                        <span style="font-weight: 700; color: var(--text-main);">${escapeHtml(a.nombre_zona)}</span>
                        <small style="display: block; color: var(--arcade-green); font-size: 0.78em;">Marcada por: ${getAvatar(marcadaPor)} ${escapeHtml(marcadaPor)}</small>
                    </div>
                    <button type="button" class="btn-bizum" style="background: var(--arcade-red); color: #fff;" onclick="anularTareaSemanaActual('${escapeJsAttr(a.idZona)}', '${escapeJsAttr(a.nombre_zona)}', '${escapeJsAttr(marcadaPor)}')">❌ ANULAR</button>
                </div>`;
        });
        contTareas.innerHTML = htmlTareas;
    }

    renderBarraPresencia();
}

document.getElementById('btnCambiarUsuarioMenu').addEventListener('click', async () => {
    menuPerfil.classList.add('hidden');
    const seguro = await window.mostrarConfirmacion("Cambiar quién soy", "¿Entraste con el nombre de otro compañero por error? Volverás a la pantalla para elegir quién eres.");
    if (seguro) {
        cerrarOverlayConHistorial('vistaAjustes');
        desuscribirListenersPiso();
        localStorage.removeItem('ultimoPisoActivo');
        resetearEstadoPisoEnMemoria();
        document.getElementById('pantallaDashboard').classList.add('hidden');
        document.body.classList.add('pantalla-centrada');
        document.getElementById('pantallaUnirse').classList.remove('hidden');
        await cargarPantallaUnirse(idPisoActual);
    }
});

document.getElementById('btnCambiarAvatar').addEventListener('click', async () => {
    menuPerfil.classList.add('hidden');
    const nuevoEmoji = await window.mostrarPrompt("Cambiar mi Avatar", "Escribe o pega el emoji para tu perfil (Ej: 👽, 🦊, 👾):");
    
    if (nuevoEmoji && nuevoEmoji.trim().length > 0) {
        const emojiFinal = nuevoEmoji.trim().substring(0, 4); 
        
        try {
            const objUpdate = {};
            objUpdate[`avatares.${nombreUsuario}`] = emojiFinal;
            await updateDoc(doc(db, "grupos", idPisoActual), objUpdate);
            
            window.playRetroSound('blip');
            registrarActividad(`**${nombreUsuario}** ha cambiado su avatar a ${emojiFinal}.`, "😎");
        } catch (error) { 
            await window.mostrarAlerta("Error", "No se pudo cambiar el avatar."); 
        }
    }
});

document.getElementById('btnCambiarColor').addEventListener('click', async () => {
    menuPerfil.classList.add('hidden');
    
    const todosLosColores = [
        { hex: "#ff453a", nombreLimpio: "Rojo" },
        { hex: "#ff9f0a", nombreLimpio: "Naranja" },
        { hex: "#ffd60a", nombreLimpio: "Amarillo" },
        { hex: "#32d74b", nombreLimpio: "Verde" },
        { hex: "#66d4cf", nombreLimpio: "Menta" },
        { hex: "#0a84ff", nombreLimpio: "Azul" },
        { hex: "#bf5af2", nombreLimpio: "Morado" },
        { hex: "#ff375f", nombreLimpio: "Rosa" },
        { hex: "#a2845e", nombreLimpio: "Marrón" },
        { hex: "#86868b", nombreLimpio: "Gris" }
    ];

    const coloresEnUso = participantesGrupo
        .filter(p => p !== nombreUsuario)
        .map(p => window.coloresGrupo[p])
        .filter(c => c);

    const coloresDisponibles = todosLosColores.filter(c => !coloresEnUso.includes(c.hex));

    if (coloresDisponibles.length === 0) {
        return await window.mostrarAlerta("Sin colores", "Ya no quedan colores libres en este piso.");
    }

    const nuevoColor = await window.mostrarSelectorColorModal(coloresDisponibles);
    
    if (nuevoColor) {
        try {
            const objUpdate = {};
            objUpdate[`colores.${nombreUsuario}`] = nuevoColor;
            await updateDoc(doc(db, "grupos", idPisoActual), objUpdate);
            window.playRetroSound('blip');
        } catch (e) {
            await window.mostrarAlerta("Error", "No se pudo cambiar el color.");
        }
    }
});

document.getElementById('btnEditarNombrePiso').addEventListener('click', async () => {
    menuPerfil.classList.add('hidden');
    const n = document.getElementById('tituloDashboard').innerText;
    const nn = await window.mostrarPrompt("Renombrar Piso", "Escribe un nuevo nombre para el piso:", n);
    if (nn && nn.trim() !== "" && nn.trim() !== n) {
        await updateDoc(doc(db, "grupos", idPisoActual), { nombre_piso: nn.trim() });
        document.getElementById('tituloDashboard').innerText = nn.trim();
        let p = misPisos.find(p => p.id === idPisoActual);
        if (p) { p.nombrePiso = nn.trim(); localStorage.setItem('misPisos_v2', JSON.stringify(misPisos)); }
    }
});

document.getElementById('btnCopiarEnlace').addEventListener('click', async () => {
    menuPerfil.classList.add('hidden');
    const enlace = `${window.location.origin}${window.location.pathname}?id=${idPisoActual}`;
    try { 
        await navigator.clipboard.writeText(enlace); 
        window.playRetroSound('blip');
        window.mostrarToast("Enlace de invitación copiado", "🔗");
    } catch (e) { 
        await window.mostrarAlerta("Error al copiar", "Cópialo manualmente: \n\n" + enlace); 
    }
});

let tabTransitionSwapTimer = null;
let tabTransitionCleanupTimer = null;
let tabTransitionRafId = null;

function limpiarAnimacionPestana() {
    if (tabTransitionSwapTimer) { clearTimeout(tabTransitionSwapTimer); tabTransitionSwapTimer = null; }
    if (tabTransitionCleanupTimer) { clearTimeout(tabTransitionCleanupTimer); tabTransitionCleanupTimer = null; }
    if (tabTransitionRafId) { cancelAnimationFrame(tabTransitionRafId); tabTransitionRafId = null; }
    const cont = document.getElementById('vistasPrincipales');
    if (cont) {
        cont.querySelectorAll('.retro-blocks-overlay, .glass-laser-overlay').forEach(el => el.remove());
    }
    ['vistaGastos', 'vistaCompra', 'vistaLimpieza', 'vistaRanking'].forEach(v => {
        const el = document.getElementById(v);
        if (el) el.classList.remove('retro-tab-snap');
    });
}

function activarPestaña(idTab, idVista) {
    const tabDestino = document.getElementById(idTab);
    const vistaDestino = document.getElementById(idVista);
    if (!tabDestino || !vistaDestino) return;

    // Si ya estamos en esa pestaña y no hay transición a medias, no re-animamos
    if (tabDestino.classList.contains('active') && !vistaDestino.classList.contains('hidden')) {
        return;
    }

    window.playRetroSound('blip');
    limpiarAnimacionPestana();

    ['tabGastos', 'tabCompra', 'tabLimpieza', 'tabRanking'].forEach(t => document.getElementById(t).classList.remove('active'));
    tabDestino.classList.add('active');

    const mostrarSoloDestino = () => {
        ['vistaGastos', 'vistaCompra', 'vistaLimpieza', 'vistaRanking'].forEach(v => {
            document.getElementById(v).classList.toggle('hidden', v !== idVista);
        });
    };

    const cont = document.getElementById('vistasPrincipales');
    if (!cont) {
        mostrarSoloDestino();
        return;
    }

    if (document.body.classList.contains('tema-apple')) {
        // ESTILO APPLE LIQUID GLASS: láser rojo grabando la pantalla (100% GPU con cortina + translate3d)
        mostrarSoloDestino();

        const altoVisible = Math.max(280, Math.min(cont.offsetHeight || 440, window.innerHeight));
        const ancho = cont.offsetWidth || 360;

        const overlay = document.createElement('div');
        overlay.className = 'glass-laser-overlay';
        overlay.style.height = `${altoVisible}px`;

        const curtain = document.createElement('div');
        curtain.className = 'glass-laser-curtain';
        overlay.appendChild(curtain);

        const beam = document.createElement('div');
        beam.className = 'glass-laser-beam';
        beam.style.setProperty('--laser-dist', `${altoVisible}px`);
        beam.style.setProperty('--laser-width', `${ancho}px`);
        overlay.appendChild(beam);

        // 6 chispas incandescentes ligeras (sin box-shadow) saltando al paso del láser
        const fragSparks = document.createDocumentFragment();
        const totalSparks = 6;
        for (let i = 0; i < totalSparks; i++) {
            const sp = document.createElement('div');
            sp.className = 'glass-laser-spark';
            const fracY = (i + 0.45) / totalSparks;
            const posX = 14 + ((i * 31) % 72);
            const sx = ((i % 2 === 0 ? 1 : -1) * (12 + (i * 5) % 16)).toFixed(0);
            const sy = (-(12 + (i * 7) % 16)).toFixed(0);
            sp.style.left = `${posX}%`;
            sp.style.top = `${Math.round(fracY * altoVisible)}px`;
            sp.style.setProperty('--delay', `${Math.round(fracY * 260)}ms`);
            sp.style.setProperty('--sx', `${sx}px`);
            sp.style.setProperty('--sy', `${sy}px`);
            fragSparks.appendChild(sp);
        }
        overlay.appendChild(fragSparks);
        cont.appendChild(overlay);

        // Arrancar en el siguiente frame para que el navegador termine de pintar las tarjetas Glass antes del barrido
        tabTransitionRafId = requestAnimationFrame(() => {
            tabTransitionRafId = requestAnimationFrame(() => {
                tabTransitionRafId = null;
                overlay.classList.add('running');
            });
        });

        tabTransitionCleanupTimer = setTimeout(() => {
            limpiarAnimacionPestana();
        }, 480);
    } else {
        // ESTILO RETRO: transición RPG clásico (estilo Pokémon / Game Boy) con 8 franjas alternas
        const overlay = document.createElement('div');
        overlay.className = 'retro-blocks-overlay';
        const frag = document.createDocumentFragment();
        for (let i = 0; i < 8; i++) {
            const stripe = document.createElement('div');
            stripe.className = `retro-stripe ${i % 2 === 0 ? 'from-left' : 'from-right'}`;
            stripe.style.setProperty('--delay', `${i * 10}ms`);
            frag.appendChild(stripe);
        }
        overlay.appendChild(frag);
        cont.appendChild(overlay);

        tabTransitionSwapTimer = setTimeout(() => {
            mostrarSoloDestino();
            void vistaDestino.offsetWidth;
            vistaDestino.classList.add('retro-tab-snap');
        }, 175);

        tabTransitionCleanupTimer = setTimeout(() => {
            limpiarAnimacionPestana();
        }, 440);
    }
}

document.getElementById('tabGastos').addEventListener('click', () => activarPestaña('tabGastos', 'vistaGastos'));
document.getElementById('tabCompra').addEventListener('click', () => activarPestaña('tabCompra', 'vistaCompra'));
document.getElementById('tabLimpieza').addEventListener('click', () => activarPestaña('tabLimpieza', 'vistaLimpieza'));
document.getElementById('tabRanking').addEventListener('click', () => activarPestaña('tabRanking', 'vistaRanking'));

document.getElementById('btnAbrirGraficos').addEventListener('click', async () => { 
    window.playRetroSound('blip'); 
    window.scrollTo(0, 0); 
    abrirOverlayConHistorial('vistaGraficos');
    await asegurarChartJs();
    actualizarGraficos(); 
});
document.getElementById('btnCerrarGraficos').addEventListener('click', () => { window.playRetroSound('blip'); cerrarOverlayConHistorial('vistaGraficos'); });

document.getElementById('btnAbrirTablon').addEventListener('click', () => { window.playRetroSound('blip'); window.scrollTo(0, 0); abrirOverlayConHistorial('vistaTablon'); });
document.getElementById('btnCerrarTablon').addEventListener('click', () => { window.playRetroSound('blip'); cerrarOverlayConHistorial('vistaTablon'); });

// --- CENTRO DE AVISOS (BELL): SECCIÓN HISTORIAL Y SECCIÓN SOLICITUDES ---
function activarSubtabCampana(modo) {
    const btnAct = document.getElementById('subtabActividad');
    const btnSol = document.getElementById('subtabSolicitudes');
    const secAct = document.getElementById('seccionLogsActividad');
    const secSol = document.getElementById('seccionBuzonSolicitudes');
    const btnVaciar = document.getElementById('btnVaciarHistorial');

    if (modo === 'solicitudes') {
        btnAct.classList.remove('active');
        btnSol.classList.add('active');
        secAct.classList.add('hidden');
        secSol.classList.remove('hidden');
        if (btnVaciar) btnVaciar.classList.add('hidden');
        renderBuzonSolicitudes();
    } else {
        btnSol.classList.remove('active');
        btnAct.classList.add('active');
        secSol.classList.add('hidden');
        secAct.classList.remove('hidden');
        if (btnVaciar) btnVaciar.classList.remove('hidden');
        cargarHistorial();
    }
}

document.getElementById('subtabActividad').addEventListener('click', () => {
    window.playRetroSound('blip');
    activarSubtabCampana('actividad');
});

document.getElementById('subtabSolicitudes').addEventListener('click', () => {
    window.playRetroSound('blip');
    activarSubtabCampana('solicitudes');
});

document.getElementById('btnAbrirHistorial').addEventListener('click', () => { 
    window.playRetroSound('blip'); 
    window.scrollTo(0, 0); 
    abrirOverlayConHistorial('vistaHistorial', () => {
        if (unsubHistorial) {
            unsubHistorial();
            unsubHistorial = null;
        }
        verificarBadgeHistorial();
    });
    if (idPisoActual) localStorage.setItem(`visto_hist_${idPisoActual}`, String(Date.now()));

    const misPendientes = solicitudesIntercambioCache.filter(s => s.destinatario === nombreUsuario && s.estado === 'pendiente').length;
    if (misPendientes > 0) {
        activarSubtabCampana('solicitudes');
    } else {
        activarSubtabCampana('actividad');
    }
    verificarBadgeHistorial();
});

document.getElementById('btnCerrarHistorial').addEventListener('click', () => { 
    window.playRetroSound('blip'); 
    cerrarOverlayConHistorial('vistaHistorial');
});

document.getElementById('btnVaciarHistorial').addEventListener('click', async () => {
    window.playRetroSound('hit');
    const seguro = await window.mostrarConfirmacion("Vaciar Logs", "¿Seguro que quieres borrar todo el registro de actividad?");
    if (seguro) {
        const btn = document.getElementById('btnVaciarHistorial');
        btn.disabled = true;
        btn.innerText = "...";
        try {
            const q = collection(db, "grupos", idPisoActual, "historial");
            const snap = await getDocs(q);
            
            const operaciones = [];
            snap.forEach(d => {
                operaciones.push({ type: 'delete', ref: doc(db, "grupos", idPisoActual, "historial", d.id) });
            });
            await ejecutarBatchSeguro(operaciones);

            registrarActividad(`**${nombreUsuario}** vació el historial de actividad.`, "🧹");
        } catch (e) {
            await window.mostrarAlerta("Error", "No se pudo vaciar el historial.");
        } finally {
            btn.disabled = false;
            btn.innerText = "VACIAR";
        }
    }
});

function cargarHistorial() {
    if (unsubHistorial) unsubHistorial();
    const lista = document.getElementById('listaHistorial');
    lista.innerHTML = '<p style="color:var(--text-muted); text-align:center;">Cargando actividad...</p>';

    const q = query(collection(db, "grupos", idPisoActual, "historial"), orderBy("fecha", "desc"), limit(60));
    
    unsubHistorial = onSnapshot(q, (snap) => {
        if (snap.empty) {
            lista.innerHTML = '<p style="color:var(--text-muted); text-align:center;">No hay actividad reciente.</p>';
            return;
        }
        let html = '';
        snap.forEach(docSnap => {
            const act = docSnap.data();
            const fechaStr = new Date(act.fecha).toLocaleString([], {day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'});
            
            let mensajeSeguro = escapeHtml(act.mensaje || '');
            let mensajeFormateado = mensajeSeguro.replace(/\*\*(.*?)\*\*/g, (match, nombreExtraido) => {
                return `<span style="color: ${getColor(nombreExtraido)}; font-weight: bold;">${nombreExtraido}</span>`;
            });
            
            html += `
                <div class="item-lista">
                    <div style="font-size: 1.5em; margin-right: 12px;">${escapeHtml(act.icono || '')}</div>
                    <div class="item-info">
                        <span class="item-titulo" style="font-size: 0.95em; display:block; white-space:normal;">${mensajeFormateado}</span>
                        <span class="item-detalle">${fechaStr}</span>
                    </div>
                </div>`;
        });
        lista.innerHTML = html;
    });
}

function esGastoBizum(g) {
    if (g.esBizum === true) return true;
    const c = (g.concepto || '').trim();
    return c === 'Pago por Bizum' || c.startsWith('💸 Bizum de ');
}

function actualizarGraficos() {
    let misData = [0, 0, 0]; 
    let pisoData = [0, 0, 0];
    let totalMio = 0;
    let totalPiso = 0;
    
    ultimosGastos.forEach(g => {
        if (esGastoBizum(g)) return; 
        
        let cat = g.categoria || "🏠 Piso";
        let idx = cat.includes("Facturas") ? 1 : (cat.includes("Ocio") ? 2 : 0);
        
        pisoData[idx] += g.importe;
        totalPiso += g.importe;
        
        let miParte = g.involucrados.find(i => (typeof i === 'string' ? i === nombreUsuario : i.nombre === nombreUsuario));
        if (miParte) {
            let qty = typeof miParte === 'string' ? (g.importe / g.involucrados.length) : miParte.importe;
            misData[idx] += qty;
            totalMio += qty;
        }
    });
    
    if(document.getElementById('totalMisGastos')) document.getElementById('totalMisGastos').innerText = `TOTAL: ${totalMio.toFixed(2)}€`;
    if(document.getElementById('misG-piso')) document.getElementById('misG-piso').innerText = `${misData[0].toFixed(2)}€`;
    if(document.getElementById('misG-facturas')) document.getElementById('misG-facturas').innerText = `${misData[1].toFixed(2)}€`;
    if(document.getElementById('misG-ocio')) document.getElementById('misG-ocio').innerText = `${misData[2].toFixed(2)}€`;
    
    if(document.getElementById('totalPisoGastos')) document.getElementById('totalPisoGastos').innerText = `TOTAL: ${totalPiso.toFixed(2)}€`;
    if(document.getElementById('pisoG-piso')) document.getElementById('pisoG-piso').innerText = `${pisoData[0].toFixed(2)}€`;
    if(document.getElementById('pisoG-facturas')) document.getElementById('pisoG-facturas').innerText = `${pisoData[1].toFixed(2)}€`;
    if(document.getElementById('pisoG-ocio')) document.getElementById('pisoG-ocio').innerText = `${pisoData[2].toFixed(2)}€`;
    
    const ctxMis = document.getElementById('chartMisGastos');
    const ctxPiso = document.getElementById('chartPisoGastos');
    
    if(chartMisGastosObj) chartMisGastosObj.destroy();
    if(chartPisoGastosObj) chartPisoGastosObj.destroy();
    
    const configParams = (data) => ({
        type: 'doughnut',
        data: {
            labels: ['🏠 Piso', '💡 Facturas', '🍻 Ocio'],
            datasets: [{
                data: data,
                backgroundColor: ['#0a84ff', '#ff9f0a', '#bf5af2'],
                borderColor: '#151828',
                borderWidth: 3,
                hoverOffset: 4
            }]
        },
        options: {
            plugins: {
                legend: { display: false }
            }
        }
    });
    
    if (ctxMis && window.Chart) chartMisGastosObj = new Chart(ctxMis, configParams(misData));
    if (ctxPiso && window.Chart) chartPisoGastosObj = new Chart(ctxPiso, configParams(pisoData));
}

// --- MÓDULO GASTOS (MODO ENFOQUE + PLEGAR/DESPLEGAR HISTORIAL + PAGINACIÓN DE 6 ELEMENTOS) ---
function actualizarVisibilidadHistorialGastos() {
    const cuerpo = document.getElementById('cuerpoHistorialGastos');
    const filtro = document.getElementById('filtroMesGastos');
    const btn = document.getElementById('btnToggleVisibilidadGastos');
    if (!cuerpo || !btn) return;

    if (historialGastosOculto) {
        cuerpo.classList.add('hidden');
        if (filtro) filtro.classList.add('hidden');
        btn.innerText = '▼ MOSTRAR';
        btn.style.borderColor = 'var(--border-highlight)';
        btn.style.color = 'var(--border-highlight)';
    } else {
        cuerpo.classList.remove('hidden');
        if (filtro) filtro.classList.remove('hidden');
        btn.innerText = '▲ OCULTAR';
        btn.style.borderColor = 'var(--border-color)';
        btn.style.color = 'var(--text-main)';
    }
}

document.getElementById('btnToggleVisibilidadGastos').addEventListener('click', () => {
    window.playRetroSound('blip');
    historialGastosOculto = !historialGastosOculto;
    localStorage.setItem('historialGastosOculto', String(historialGastosOculto));
    actualizarVisibilidadHistorialGastos();
});

window.usarPlantillaGasto = function(concepto, categoria) {
    window.playRetroSound('blip');
    document.getElementById('conceptoGasto').value = concepto;
    document.getElementById('categoriaGasto').value = categoria;
    document.getElementById('importeGasto').focus();
};

function mostrarModoFormularioGasto(mostrar) {
    if (mostrar) {
        document.getElementById('formGasto').classList.remove('hidden');
        document.getElementById('btnMostrarFormGasto').classList.add('hidden');
        document.getElementById('seccionBalances').classList.add('hidden');
        document.getElementById('listaGastosContenedor').classList.add('hidden');
    } else {
        document.getElementById('formGasto').classList.add('hidden');
        document.getElementById('btnMostrarFormGasto').classList.remove('hidden');
        document.getElementById('seccionBalances').classList.remove('hidden');
        document.getElementById('listaGastosContenedor').classList.remove('hidden');
    }
}

function resetFormGasto() {
    idGastoEditando = null; document.getElementById('tituloFormGasto').innerText = 'NUEVO GASTO';
    document.getElementById('conceptoGasto').value = ''; document.getElementById('importeGasto').value = '';
    document.getElementById('categoriaGasto').value = '🏠 Piso';
    document.getElementById('btnGuardarGasto').innerText = 'GUARDAR'; document.getElementById('btnEliminarGasto').classList.add('hidden');
    document.getElementById('tipoDivisionGasto').value = 'iguales'; 
    window.articulosPendientesDeBorrar = []; 
    prepararFormularioGastos();
}

document.getElementById('btnMostrarFormGasto').addEventListener('click', () => {
    window.playRetroSound('blip');
    resetFormGasto();
    mostrarModoFormularioGasto(true);
});

document.getElementById('btnCancelarGasto').addEventListener('click', () => {
    window.playRetroSound('blip');
    mostrarModoFormularioGasto(false);
    window.articulosPendientesDeBorrar = []; 
});

document.getElementById('tipoDivisionGasto').addEventListener('change', () => prepararFormularioGastos(idGastoEditando ? getGastoObjPorId(idGastoEditando) : null));

function getGastoObjPorId(id) {
    return ultimosGastos.find(g => g.id === id);
}

function prepararFormularioGastos(gastoObj = null) {
    const selectPagador = document.getElementById('pagadorGasto'); const divInvolucrados = document.getElementById('involucradosGasto');
    const tipoDiv = document.getElementById('tipoDivisionGasto').value; const infoManual = document.getElementById('infoDivisionManual');
    
    selectPagador.innerHTML = ''; 
    participantesGrupo.forEach(p => { 
        const opt = document.createElement('option'); opt.value = p; opt.innerText = `${getAvatar(p)} ${p}`; 
        if (gastoObj && gastoObj.pagador === p) {
            opt.selected = true;
        } else if (!gastoObj && p === nombreUsuario) {
            opt.selected = true;
        }
        selectPagador.appendChild(opt); 
    }); 
    
    let htmlInv = '';
    if (tipoDiv === 'iguales') {
        infoManual.classList.add('hidden');
        document.getElementById('importeGasto').oninput = null;
        participantesGrupo.forEach(p => {
            let checked = true;
            if (gastoObj && Array.isArray(gastoObj.involucrados)) checked = typeof gastoObj.involucrados[0] === 'string' ? gastoObj.involucrados.includes(p) : gastoObj.involucrados.some(i => i.nombre === p);
            htmlInv += `<label><input type="checkbox" value="${escapeHtml(p)}" class="gasto-cb" ${checked ? 'checked' : ''}> <span style="color: ${getColor(p)}">${getAvatar(p)} ${escapeHtml(p)}</span></label>`;
        });
        divInvolucrados.innerHTML = htmlInv;
    } else {
        infoManual.classList.remove('hidden');
        participantesGrupo.forEach(p => {
            let val = '';
            if (gastoObj && Array.isArray(gastoObj.involucrados) && typeof gastoObj.involucrados[0] === 'object') { const found = gastoObj.involucrados.find(i => i.nombre === p); if (found) val = found.importe; }
            htmlInv += `<div class="manual-split-row"><span style="color: ${getColor(p)}">${getAvatar(p)} ${escapeHtml(p)}</span><input type="number" class="manual-importe" data-nombre="${escapeHtml(p)}" step="0.01" min="0" placeholder="0.00" value="${val}"></div>`;
        });
        divInvolucrados.innerHTML = htmlInv;
        document.querySelectorAll('.manual-importe').forEach(inp => inp.addEventListener('input', calcularFaltanteManual));
        document.getElementById('importeGasto').oninput = calcularFaltanteManual;
        calcularFaltanteManual();
    }
}

function calcularFaltanteManual() {
    const total = parseFloat(document.getElementById('importeGasto').value) || 0; let sumaParcial = 0;
    document.querySelectorAll('.manual-importe').forEach(inp => { sumaParcial += parseFloat(inp.value) || 0; });
    const info = document.getElementById('infoDivisionManual'); const dif = total - sumaParcial;
    if (dif > 0.001) info.innerHTML = `Faltan por asignar: <b>${dif.toFixed(2)}€</b> (Se auto-rellenará)`;
    else if (dif < -0.001) info.innerHTML = `<span style="color:#ff0055;">Has asignado <b>${Math.abs(dif).toFixed(2)}€</b> de más.</span>`;
    else info.innerHTML = `<span style="color:#2ec4b6;">Cuadrado perfecto ✅</span>`;
}

window.abrirEditarGastoPorId = function(idGasto) {
    const gastoObj = getGastoObjPorId(idGasto);
    if (!gastoObj) return;
    window.playRetroSound('blip');
    idGastoEditando = gastoObj.id; document.getElementById('tituloFormGasto').innerText = 'EDITAR GASTO';
    document.getElementById('conceptoGasto').value = gastoObj.concepto; document.getElementById('importeGasto').value = gastoObj.importe;
    document.getElementById('categoriaGasto').value = gastoObj.categoria || '🏠 Piso';
    
    if (gastoObj.involucrados.length > 0 && typeof gastoObj.involucrados[0] === 'object') { document.getElementById('tipoDivisionGasto').value = 'manual'; } else { document.getElementById('tipoDivisionGasto').value = 'iguales'; }
    prepararFormularioGastos(gastoObj);
    document.getElementById('btnGuardarGasto').innerText = 'ACTUALIZAR'; document.getElementById('btnEliminarGasto').classList.remove('hidden');
    mostrarModoFormularioGasto(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
};

document.getElementById('btnEliminarGasto').addEventListener('click', async () => {
    window.playRetroSound('hit');
    const seguro = await window.mostrarConfirmacion("Eliminar Gasto", "¿Seguro que quieres eliminar este gasto? Afectará a las cuentas.");
    if (!seguro) return;
    const boton = document.getElementById('btnEliminarGasto'); boton.disabled = true;
    try { 
        await deleteDoc(doc(db, "grupos", idPisoActual, "gastos", idGastoEditando)); 
        registrarActividad(`**${nombreUsuario}** eliminó un gasto del historial.`, "🗑️");
        document.getElementById('btnCancelarGasto').click(); 
    } 
    catch (error) { await window.mostrarAlerta("Error", "No se pudo eliminar."); } finally { boton.disabled = false; }
});

document.getElementById('btnGuardarGasto').addEventListener('click', async () => {
    const concepto = document.getElementById('conceptoGasto').value.trim(); const importe = parseFloat(document.getElementById('importeGasto').value);
    const pagador = document.getElementById('pagadorGasto').value; const tipo = document.getElementById('tipoDivisionGasto').value;
    const categoria = document.getElementById('categoriaGasto').value; 
    
    if (!concepto || isNaN(importe) || importe <= 0) return await window.mostrarAlerta("Datos incompletos", "Rellena el concepto y un importe mayor que 0€.");
    
    let involucradosData = [];
    if (tipo === 'iguales') {
        const cbs = document.querySelectorAll('.gasto-cb:checked');
        if(cbs.length === 0) return await window.mostrarAlerta("Aviso", "Selecciona al menos a una persona para dividir.");
        involucradosData = Array.from(cbs).map(cb => cb.value); 
    } else {
        let sumaRellenados = 0; let inputsVacios = [];
        document.querySelectorAll('.manual-importe').forEach(inp => {
            const val = parseFloat(inp.value);
            if (!isNaN(val) && val > 0) { sumaRellenados += val; involucradosData.push({ nombre: inp.getAttribute('data-nombre'), importe: val }); } 
            else { inputsVacios.push(inp.getAttribute('data-nombre')); }
        });
        const restante = importe - sumaRellenados;
        if (restante < -0.01) return await window.mostrarAlerta("Error de cálculo", "Has asignado más dinero del gasto total.");
        if (restante > 0.01) {
            if (inputsVacios.length === 0) return await window.mostrarAlerta("Error", `Faltan ${restante.toFixed(2)}€ por asignar.`);
            const aCadaVacio = restante / inputsVacios.length;
            inputsVacios.forEach(nombre => { involucradosData.push({ nombre: nombre, importe: aCadaVacio }); });
        }
    }
    
    const boton = document.getElementById('btnGuardarGasto'); boton.innerText = "GUARDANDO..."; boton.disabled = true;
    const datosGasto = { concepto: concepto, importe: importe, pagador: pagador, involucrados: involucradosData, categoria: categoria }; 
    try {
        if (idGastoEditando) {
            await updateDoc(doc(db, "grupos", idPisoActual, "gastos", idGastoEditando), datosGasto);
            window.playRetroSound('blip');
            registrarActividad(`**${nombreUsuario}** editó el gasto "${concepto}".`, "✏️");
        } else { 
            datosGasto.fecha = new Date().toISOString(); 
            await addDoc(collection(db, "grupos", idPisoActual, "gastos"), datosGasto); 
            window.playRetroSound('blip');
            registrarActividad(`**${nombreUsuario}** añadió un gasto de ${importe}€ (${concepto}).`, "💸");
            
            if (window.articulosPendientesDeBorrar && window.articulosPendientesDeBorrar.length > 0) {
                const opsCompra = window.articulosPendientesDeBorrar.map(idArticulo => ({
                    type: 'delete',
                    ref: doc(db, "grupos", idPisoActual, "compra", idArticulo)
                }));
                await ejecutarBatchSeguro(opsCompra);
                registrarActividad(`**${nombreUsuario}** convirtió la lista de la compra en un gasto.`, "🛍️");
                window.articulosPendientesDeBorrar = []; 
            }
        }
        document.getElementById('btnCancelarGasto').click(); 
    } catch (error) { await window.mostrarAlerta("Error", "Fallo al guardar."); } finally { boton.disabled = false; }
});

document.getElementById('filtroMesGastos').addEventListener('change', () => {
    window.playRetroSound('blip');
    mostrarTodosGastos = false;
    renderListaGastosFiltrada();
});

document.getElementById('btnToggleMasGastos').addEventListener('click', () => {
    window.playRetroSound('blip');
    mostrarTodosGastos = !mostrarTodosGastos;
    renderListaGastosFiltrada();
});

document.getElementById('btnArchivarGastos').addEventListener('click', async () => {
    if (ultimosGastos.length === 0) return await window.mostrarAlerta("Sin gastos", "El registro ya está vacío.");
    
    const hayDeudas = Object.values(ultimosBalances).some(saldo => Math.abs(saldo) > 0.02);
    if (hayDeudas) {
        window.playRetroSound('hit');
        return await window.mostrarAlerta("Cuentas pendientes", "Aún hay deudas sin saldar. Haz los Bizums pendientes para dejar los saldos a 0.00€ antes de liquidar el historial.");
    }

    const seguro = await window.mostrarConfirmacion("Liquidar Historial", "Todas las cuentas están saldadas (0.00€). ¿Quieres borrar todos los gastos antiguos para empezar un ciclo limpio?");
    if (seguro) {
        const btn = document.getElementById('btnArchivarGastos');
        btn.disabled = true;
        try {
            const operaciones = ultimosGastos.map(g => ({
                type: 'delete',
                ref: doc(db, "grupos", idPisoActual, "gastos", g.id)
            }));
            await ejecutarBatchSeguro(operaciones);
            window.playRetroSound('blip');
            registrarActividad(`**${nombreUsuario}** liquidó el historial de gastos con las cuentas saldadas.`, "🧹");
        } catch (e) {
            await window.mostrarAlerta("Error", "No se pudo liquidar el historial.");
        } finally {
            btn.disabled = false;
        }
    }
});

function actualizarOpcionesFiltroMes() {
    const select = document.getElementById('filtroMesGastos');
    if (!select) return;
    const valorPrevio = select.value;
    const mesesSet = new Set();
    const nombresMesesCorto = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

    ultimosGastos.forEach(g => {
        const d = new Date(g.fecha);
        if (!isNaN(d)) {
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            mesesSet.add(key);
        }
    });

    let htmlOpts = '<option value="todos">📅 Todos</option>';
    Array.from(mesesSet).sort().reverse().forEach(key => {
        const [year, month] = key.split('-');
        const label = `${nombresMesesCorto[parseInt(month, 10) - 1]} ${year}`;
        htmlOpts += `<option value="${key}">${label}</option>`;
    });
    select.innerHTML = htmlOpts;

    if ( Array.from(select.options).some(o => o.value === valorPrevio) ) {
        select.value = valorPrevio;
    } else {
        select.value = 'todos';
    }
}

function renderListaGastosFiltrada() {
    const listaHtml = document.getElementById('listaGastos');
    const btnMas = document.getElementById('btnToggleMasGastos');
    const filtro = document.getElementById('filtroMesGastos') ? document.getElementById('filtroMesGastos').value : 'todos';

    const gastosFiltrados = ultimosGastos.filter(g => {
        if (filtro === 'todos') return true;
        const d = new Date(g.fecha);
        if (isNaN(d)) return true;
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        return key === filtro;
    });

    if (gastosFiltrados.length === 0) {
        listaHtml.innerHTML = '<p style="color:var(--text-muted); text-align:center; margin: 12px 0;">Sin movimientos registrados.</p>';
        if (btnMas) btnMas.classList.add('hidden');
        return;
    }

    const LIMITE_VISIBLE = 6;
    const gastosAMostrar = mostrarTodosGastos ? gastosFiltrados : gastosFiltrados.slice(0, LIMITE_VISIBLE);

    if (btnMas) {
        if (gastosFiltrados.length > LIMITE_VISIBLE) {
            btnMas.classList.remove('hidden');
            btnMas.innerText = mostrarTodosGastos 
                ? `▲ VER MENOS` 
                : `▼ VER TODOS (${gastosFiltrados.length})`;
        } else {
            btnMas.classList.add('hidden');
        }
    }

    let html = '';
    gastosAMostrar.forEach((gasto) => {
        const d = new Date(gasto.fecha);
        const fechaCorta = !isNaN(d) ? d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' }) : '';
        
        if (esGastoBizum(gasto)) {
            let receptor = gasto.receptor || '';
            if (!receptor && Array.isArray(gasto.involucrados) && gasto.involucrados.length > 0) {
                receptor = typeof gasto.involucrados[0] === 'object' ? gasto.involucrados[0].nombre : gasto.involucrados[0];
            }
            
            html += `
                <div class="item-lista gasto-row" onclick="abrirEditarGastoPorId('${escapeJsAttr(gasto.id)}')">
                    <div class="gasto-cat-icon" style="border-color: #32d74b;">💸</div>
                    <div class="item-info">
                        <span class="item-titulo">Pago por Bizum</span>
                        <span class="item-detalle">
                            <span style="color:${getColor(gasto.pagador)}; font-weight: 700;">${escapeHtml(gasto.pagador)}</span> 
                            ➔ 
                            <span style="color:${getColor(receptor)}; font-weight: 700;">${escapeHtml(receptor)}</span> 
                            • ${fechaCorta}
                        </span>
                    </div>
                    <span class="gasto-importe" style="color: #32d74b;">${gasto.importe.toFixed(2)}€</span>
                </div>`;
        } else {
            const esManual = typeof gasto.involucrados[0] === 'object';
            const esTodos = !esManual && gasto.involucrados.length === participantesGrupo.length;
            const infoReparto = esManual ? ' · Manual' : (!esTodos ? ` · ${gasto.involucrados.length}p` : '');
            
            const catStr = gasto.categoria || '🏠 Piso';
            const iconoCat = catStr.split(' ')[0];
            const colorBordeCat = catStr.includes('Facturas') ? '#ff9f0a' : (catStr.includes('Ocio') ? '#bf5af2' : '#0a84ff');
            
            html += `
                <div class="item-lista gasto-row" onclick="abrirEditarGastoPorId('${escapeJsAttr(gasto.id)}')">
                    <div class="gasto-cat-icon" style="border-color: ${colorBordeCat};">${iconoCat}</div>
                    <div class="item-info">
                        <span class="item-titulo">${escapeHtml(gasto.concepto)}</span>
                        <span class="item-detalle">
                            <span style="color:${getColor(gasto.pagador)}; font-weight: 700;">${getAvatar(gasto.pagador)} ${escapeHtml(gasto.pagador)}</span> 
                            • ${fechaCorta}${infoReparto}
                        </span>
                    </div>
                    <span class="gasto-importe">${gasto.importe.toFixed(2)}€</span>
                </div>`;
        }
    });
    listaHtml.innerHTML = html;
}

function cargarListaGastos() {
    if (unsubGastos) unsubGastos();
    const q = query(collection(db, "grupos", idPisoActual, "gastos"), orderBy("fecha", "desc"));
    const listaHtml = document.getElementById('listaGastos');
    
    unsubGastos = onSnapshot(q, (querySnapshot) => {
        ultimosGastos = [];
        if (querySnapshot.empty) {
            actualizarOpcionesFiltroMes();
            listaHtml.innerHTML = '<p style="color:var(--text-muted); text-align:center; margin: 12px 0;">Sin movimientos registrados.</p>';
            const btnMas = document.getElementById('btnToggleMasGastos');
            if (btnMas) btnMas.classList.add('hidden');
            document.getElementById('listaBalances').innerHTML = '<p style="color:var(--text-muted); grid-column: span 2; text-align:center; margin: 6px 0;">Sin actividad</p>';
            document.getElementById('listaDeudas').innerHTML = ''; 
            programarRankingGlobal(); 
            if(document.getElementById('vistaGraficos').classList.contains('hidden') === false) actualizarGraficos();
            return;
        }
        querySnapshot.forEach((docSnap) => {
            const gasto = docSnap.data(); gasto.id = docSnap.id; ultimosGastos.push(gasto); 
        });
        actualizarOpcionesFiltroMes();
        renderListaGastosFiltrada();
        calcularBalancesYDeudas(ultimosGastos);
        if(document.getElementById('vistaGraficos').classList.contains('hidden') === false) actualizarGraficos();
    });
}

function calcularBalancesYDeudas(gastos) {
    ultimosBalances = {};
    participantesGrupo.forEach(p => ultimosBalances[p] = 0);

    // Incluimos también participantes históricos que aparezcan en gastos activos para que las cuentas siempre cuadren a 0.00€
    gastos.forEach(gasto => {
        if (gasto.pagador && ultimosBalances[gasto.pagador] === undefined) ultimosBalances[gasto.pagador] = 0;
        (gasto.involucrados || []).forEach(inv => {
            const nom = typeof inv === 'string' ? inv : (inv && inv.nombre);
            if (nom && ultimosBalances[nom] === undefined) ultimosBalances[nom] = 0;
        });
    });

    gastos.forEach(gasto => {
        if (ultimosBalances[gasto.pagador] !== undefined) ultimosBalances[gasto.pagador] += gasto.importe;
        (gasto.involucrados || []).forEach(inv => {
            if (typeof inv === 'string') { const costePP = gasto.importe / gasto.involucrados.length; if (ultimosBalances[inv] !== undefined) ultimosBalances[inv] -= costePP; } 
            else if (inv && inv.nombre) { if (ultimosBalances[inv.nombre] !== undefined) ultimosBalances[inv.nombre] -= inv.importe; }
        });
    });
    
    let htmlBalances = ''; let deudores = []; let acreedores = [];
    for (let persona in ultimosBalances) {
        let saldo = ultimosBalances[persona];
        const esExInquilino = !participantesGrupo.includes(persona);
        // Si es ex-inquilino con saldo ya a 0, no ensuciamos la cuadrícula visual
        if (esExInquilino && Math.abs(saldo) <= 0.01) continue;

        let colorSaldo = saldo >= -0.01 && saldo <= 0.01 ? '#f0f4ff' : (saldo > 0 ? '#32d74b' : '#ff0055');
        let signo = saldo > 0.01 ? '+' : '';
        htmlBalances += `
            <div class="balance-item">
                <span style="color: ${getColor(persona)}; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${getAvatar(persona)} ${escapeHtml(persona)}${esExInquilino ? ' (Ex)' : ''}</span>
                <span style="color: ${colorSaldo}; font-weight: 700;">${signo}${saldo.toFixed(2)}€</span>
            </div>`;
        if (saldo < -0.01) deudores.push({ nombre: persona, cantidad: Math.abs(saldo) });
        if (saldo > 0.01) acreedores.push({ nombre: persona, cantidad: saldo });
    }
    document.getElementById('listaBalances').innerHTML = htmlBalances;
    deudores.sort((a, b) => b.cantidad - a.cantidad); acreedores.sort((a, b) => b.cantidad - a.cantidad);
    
    let htmlDeudas = ''; let i = 0; let j = 0;
    if (deudores.length === 0) { 
        htmlDeudas = '<div style="background: rgba(50, 215, 75, 0.1); border: 1px solid #32d74b; border-radius: 4px; padding: 7px; text-align: center; color: #32d74b; font-weight: 700; font-size: 0.85em;">✅ CUENTAS SALDADAS</div>'; 
    } else {
        while (i < deudores.length && j < acreedores.length) {
            let deudor = deudores[i]; let acreedor = acreedores[j]; let transfer = Math.min(deudor.cantidad, acreedor.cantidad);
            htmlDeudas += `
                <div class="deuda-item">
                    <span style="min-width:0; overflow:hidden; text-overflow:ellipsis;">
                        <b style="color:${getColor(deudor.nombre)};">${escapeHtml(deudor.nombre)}</b> ➔ 
                        <b style="color:${getColor(acreedor.nombre)};">${escapeHtml(acreedor.nombre)}</b>: 
                        <b style="color:var(--arcade-yellow); margin-left:3px;">${transfer.toFixed(2)}€</b>
                    </span>
                    <div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
                        <button type="button" class="btn-wa-deuda" title="Recordar por WhatsApp" onclick="recordarDeudaWhatsapp('${escapeJsAttr(deudor.nombre)}', '${escapeJsAttr(acreedor.nombre)}', ${transfer})">💬</button>
                        <button type="button" class="btn-bizum" onclick="registrarBizum('${escapeJsAttr(deudor.nombre)}', '${escapeJsAttr(acreedor.nombre)}', ${transfer})">BIZUM</button>
                    </div>
                </div>`;
            deudor.cantidad -= transfer; acreedor.cantidad -= transfer;
            if (deudor.cantidad < 0.01) i++; if (acreedor.cantidad < 0.01) j++;
        }
    }
    document.getElementById('listaDeudas').innerHTML = htmlDeudas;
    programarRankingGlobal();
}

window.recordarDeudaWhatsapp = function(deudor, acreedor, cantidad) {
    window.playRetroSound('blip');
    const importeStr = Number(cantidad).toFixed(2);
    const msg = acreedor === nombreUsuario
        ? `Ey ${deudor}! Recordatorio amistoso de Roomy: me debes ${importeStr}€ de los gastos del piso 💸 Cuando puedas me haces Bizum, ¡gracias!`
        : `Ey ${deudor}! Recordatorio amistoso de Roomy: le debes ${importeStr}€ a ${acreedor} de los gastos del piso 💸`;

    const rawTel = (datosGrupoCache.telefonos && datosGrupoCache.telefonos[deudor]) ? String(datosGrupoCache.telefonos[deudor]) : '';
    let digitos = rawTel.replace(/\D/g, '');
    // Si es un móvil español de 9 dígitos sin prefijo, añadimos 34 automáticamente
    if (digitos.length === 9 && /^[6789]/.test(digitos)) {
        digitos = '34' + digitos;
    }

    const baseUrl = digitos ? `https://wa.me/${digitos}` : `https://wa.me/`;
    window.open(`${baseUrl}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
};

window.registrarBizum = async function(deudor, acreedor, cantidad) {
    const seguro = await window.mostrarConfirmacion("Confirmar Bizum", `¿Confirmas que ${deudor} ha enviado ${cantidad.toFixed(2)}€ a ${acreedor}?`);
    if (!seguro) return;
    try {
        // Comprobamos si con este Bizum quedan todas las cuentas del piso saldadas
        const saldosSimulados = { ...ultimosBalances };
        if (saldosSimulados[deudor] !== undefined) saldosSimulados[deudor] += parseFloat(cantidad);
        if (saldosSimulados[acreedor] !== undefined) saldosSimulados[acreedor] -= parseFloat(cantidad);
        const todoSaldado = Object.values(saldosSimulados).every(s => Math.abs(s) <= 0.02);

        await addDoc(collection(db, "grupos", idPisoActual, "gastos"), {
            concepto: `Pago por Bizum`,
            importe: parseFloat(cantidad),
            pagador: deudor,
            receptor: acreedor,
            esBizum: true,
            involucrados: [{ nombre: acreedor, importe: parseFloat(cantidad) }],
            fecha: new Date().toISOString()
        });
        window.playRetroSound('coin_bizum');
        if (todoSaldado) {
            window.lanzarCelebracion();
            window.mostrarToast("¡Todas las cuentas saldadas a 0.00€!", "🎉");
        } else {
            window.mostrarToast(`Bizum de ${cantidad.toFixed(2)}€ registrado`, "💸");
        }
        registrarActividad(`**${deudor}** ha saldado una cuenta de ${cantidad.toFixed(2)}€ a **${acreedor}**.`, "🤝");
    } catch(e) { await window.mostrarAlerta("Error", "No se pudo registrar el pago."); }
};

// --- MÓDULO LISTA COMPRA ---
window.anadirArticuloRapido = async function(articulo) {
    if (!articulo || !idPisoActual) return;
    window.playRetroSound('blip');
    try {
        await addDoc(collection(db, "grupos", idPisoActual, "compra"), { articulo: articulo, añadidoPor: nombreUsuario, fecha: new Date().toISOString() });
        registrarActividad(`**${nombreUsuario}** añadió "${articulo}" a la lista de la compra.`, "🛒");
        window.mostrarToast(`Añadido: ${articulo}`, "🛒");
    } catch (e) {
        await window.mostrarAlerta("Error", "No se pudo añadir el artículo.");
    }
};
document.getElementById('btnAñadirArticulo').addEventListener('click', async () => {
    const input = document.getElementById('inputNuevoArticulo'); const articulo = input.value.trim();
    if (!articulo) return; input.value = '';
    input.focus();
    window.playRetroSound('blip');
    await addDoc(collection(db, "grupos", idPisoActual, "compra"), { articulo: articulo, añadidoPor: nombreUsuario, fecha: new Date().toISOString() });
    registrarActividad(`**${nombreUsuario}** añadió "${articulo}" a la lista de la compra.`, "🛒");
});

document.getElementById('inputNuevoArticulo').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('btnAñadirArticulo').click();
    }
});

function cargarListaCompra() {
    if (unsubCompra) unsubCompra();
    const q = query(collection(db, "grupos", idPisoActual, "compra"), orderBy("fecha", "asc"));
    const listaHtml = document.getElementById('listaArticulos');
    
    unsubCompra = onSnapshot(q, (querySnapshot) => {
        if (querySnapshot.empty) { listaHtml.innerHTML = '<p style="color:var(--text-muted); text-align:center;">Inventario vacío.</p>'; document.getElementById('btnComprarSeleccionados').disabled = true; return; }
        document.getElementById('btnComprarSeleccionados').disabled = false;
        let html = '';
        querySnapshot.forEach(docSnap => {
            const item = docSnap.data();
            html += `
                <div class="manual-split-row" style="margin-bottom: 6px;">
                    <label style="flex:1; display:flex; align-items:center; gap:10px; cursor:pointer;">
                        <input type="checkbox" class="cb-articulo" value="${escapeHtml(docSnap.id)}" data-nombre="${escapeHtml(item.articulo)}">
                        <span>${escapeHtml(item.articulo)} <small style="color:var(--text-muted); display:block; font-size:0.78em;">Pedido por <span style="color:${getColor(item.añadidoPor)}; font-weight: bold;">${getAvatar(item.añadidoPor)} ${escapeHtml(item.añadidoPor)}</span></small></span>
                    </label>
                    <button type="button" onclick="borrarArticulo('${escapeJsAttr(docSnap.id)}', '${escapeJsAttr(item.articulo)}')" style="background:none; border:none; box-shadow:none; width:auto; margin:0; padding:4px; color:var(--arcade-red); font-size:1.1em;">🗑️</button>
                </div>`;
        });
        listaHtml.innerHTML = html;
    });
}

window.borrarArticulo = async function(id, nombreArticulo) { 
    window.playRetroSound('hit');
    await deleteDoc(doc(db, "grupos", idPisoActual, "compra", id)); 
    registrarActividad(`**${nombreUsuario}** tachó "${nombreArticulo}" de la compra.`, "✔️");
};

document.getElementById('btnComprarSeleccionados').addEventListener('click', async () => {
    const seleccionados = Array.from(document.querySelectorAll('.cb-articulo:checked'));
    if (seleccionados.length === 0) return await window.mostrarAlerta("Atención", "Selecciona al menos un producto.");
    
    const nombresArticulos = seleccionados.map(cb => cb.getAttribute('data-nombre')).join(', ');
    const conceptoStr = nombresArticulos.length > 40 ? nombresArticulos.substring(0, 37) + '...' : nombresArticulos;
    
    resetFormGasto();
    document.getElementById('conceptoGasto').value = "🛒 Compra: " + conceptoStr;
    document.getElementById('categoriaGasto').value = "🏠 Piso";
    window.articulosPendientesDeBorrar = seleccionados.map(cb => cb.value); 
    
    activarPestaña('tabGastos', 'vistaGastos');
    mostrarModoFormularioGasto(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => {
        document.getElementById('importeGasto').focus();
    }, 120);
});

// --- MÓDULO LIMPIEZA: NUEVO MOTOR INTELIGENTE (EQUIDAD 100% + MÍNIMA COINCIDENCIA SEMANAL) ---
function resetFormZona() {
    idZonaEditando = null; document.getElementById('tituloFormZona').innerText = 'NUEVA ZONA';
    document.getElementById('nombreZona').value = ''; document.getElementById('frecuenciaZona').value = '1';
    document.getElementById('btnGuardarZona').innerText = 'GUARDAR'; document.getElementById('btnEliminarZona').classList.add('hidden');
    const div = document.getElementById('responsablesZona');
    let html = '';
    participantesGrupo.forEach(p => html += `<label><input type="checkbox" value="${p}" checked> <span style="color: ${getColor(p)}; font-weight: bold;">${getAvatar(p)} ${p}</span></label>`);
    div.innerHTML = html;
}

document.getElementById('btnMostrarFormZona').addEventListener('click', () => {
    window.playRetroSound('blip');
    resetFormZona(); document.getElementById('formZona').classList.remove('hidden'); document.getElementById('btnMostrarFormZona').classList.add('hidden');
});

document.getElementById('btnCancelarZona').addEventListener('click', () => {
    window.playRetroSound('blip');
    document.getElementById('formZona').classList.add('hidden'); document.getElementById('btnMostrarFormZona').classList.remove('hidden');
});

window.abrirEditarZona = function(idZona) {
    window.playRetroSound('blip');
    const zonaObj = zonasLimpiezaCache.find(z => z.id === idZona); if(!zonaObj) return;
    resetFormZona(); idZonaEditando = zonaObj.id; 
    document.getElementById('tituloFormZona').innerText = 'EDITAR ZONA'; document.getElementById('nombreZona').value = zonaObj.nombre_zona;
    document.getElementById('frecuenciaZona').value = zonaObj.frecuencia || 1;
    document.querySelectorAll('#responsablesZona input[type="checkbox"]').forEach(cb => { cb.checked = zonaObj.responsables.includes(cb.value); });
    document.getElementById('btnGuardarZona').innerText = 'ACTUALIZAR'; document.getElementById('btnEliminarZona').classList.remove('hidden');
    document.getElementById('formZona').classList.remove('hidden'); document.getElementById('btnMostrarFormZona').classList.add('hidden');
    document.getElementById('formZona').scrollIntoView({ behavior: 'smooth' });
};

document.getElementById('btnEliminarZona').addEventListener('click', async () => {
    window.playRetroSound('hit');
    const seguro = await window.mostrarConfirmacion("Eliminar Zona", "¿Borrar esta misión de limpieza definitivamente?");
    if (!seguro) return;
    try { 
        await deleteDoc(doc(db, "grupos", idPisoActual, "zonas_limpieza", idZonaEditando)); 
        registrarActividad(`**${nombreUsuario}** eliminó una zona de limpieza.`, "🗑️");
        document.getElementById('btnCancelarZona').click(); 
    } catch (e) { await window.mostrarAlerta("Error", "No se pudo borrar."); }
});

function obtenerLunes(fecha) {
    let d = new Date(fecha);
    let day = d.getDay();
    let diff = d.getDate() - day + (day === 0 ? -6 : 1);
    d.setDate(diff);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
}

function sumarDiasCalendario(ts, dias) {
    let d = new Date(ts);
    d.setDate(d.getDate() + dias);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
}

// Clave canónica de semana (YYYY-MM-DD del lunes): inmune a husos horarios y cambios de hora (DST)
function formatearClaveSemana(fechaOTs) {
    const ts = obtenerLunes(fechaOTs);
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function obtenerTsDesdeClaveSemana(clave) {
    if (typeof clave === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(clave)) {
        const [y, m, d] = clave.split('-').map(Number);
        return obtenerLunes(new Date(y, m - 1, d, 0, 0, 0, 0));
    }
    const num = Number(clave);
    return isFinite(num) ? obtenerLunes(num) : NaN;
}

// Ordenación determinista de zonas (independiente del idioma del navegador)
function compararNombresZona(a, b) {
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const cmp = norm(a.nombre_zona).localeCompare(norm(b.nombre_zona), 'es');
    if (cmp !== 0) return cmp;
    return String(a.id || '').localeCompare(String(b.id || ''));
}

// Lectura retrocompatible: primero busca por clave YYYY-MM-DD y si no existe busca por timestamps antiguos (±1h)
function obtenerValorMapaSemana(mapa, tsLunes) {
    if (!mapa) return undefined;
    const clave = formatearClaveSemana(tsLunes);
    if (mapa[clave] !== undefined) return mapa[clave];
    if (mapa[tsLunes] !== undefined) return mapa[tsLunes];
    if (mapa[tsLunes - 3600000] !== undefined) return mapa[tsLunes - 3600000];
    if (mapa[tsLunes + 3600000] !== undefined) return mapa[tsLunes + 3600000];
    return undefined;
}

function obtenerConfirmacionSemana(zona, tsLunes) {
    return obtenerValorMapaSemana(zona.semanas_hechas, tsLunes);
}

function obtenerPermutaAisladaSemana(zona, tsLunes) {
    return obtenerValorMapaSemana(zona.permutas_semana, tsLunes);
}

function obtenerAnclaExactaSemana(zona, tsLunes) {
    return obtenerValorMapaSemana(zona.anclas_turno, tsLunes);
}

function obtenerVotosVarSemana(zona, tsLunes) {
    const val = obtenerValorMapaSemana(zona.var_votos, tsLunes);
    return Array.isArray(val) ? [...val] : [];
}

// Construye un objeto de borrado para limpiar tanto la clave YYYY-MM-DD como posibles timestamps antiguos (±1h)
function construirBorradoClavesSemana(campo, tsLunes) {
    const clave = formatearClaveSemana(tsLunes);
    return {
        [`${campo}.${clave}`]: deleteField(),
        [`${campo}.${tsLunes}`]: deleteField(),
        [`${campo}.${tsLunes - 3600000}`]: deleteField(),
        [`${campo}.${tsLunes + 3600000}`]: deleteField()
    };
}

// --- SEMANAS SIN NADIE EN EL PISO (MANUALES EN PANEL MAESTRO O AUTOMÁTICAS POR VACACIONES) ---
function obtenerSemanasSinNadieManuales() {
    const raw = datosGrupoCache.semanas_sin_nadie;
    if (!Array.isArray(raw)) return [];
    const unicas = new Set();
    raw.forEach(k => {
        const ts = obtenerTsDesdeClaveSemana(k);
        if (isFinite(ts)) unicas.add(formatearClaveSemana(ts));
    });
    return Array.from(unicas).sort();
}

function obtenerUsuariosDeVacacionesEnSemana(claveSem) {
    const ausentes = new Set();
    const mapa = datosGrupoCache.vacaciones_activas || {};
    const tsSem = obtenerTsDesdeClaveSemana(claveSem);
    if (!isFinite(tsSem)) return ausentes;

    Object.entries(mapa).forEach(([usuario, vac]) => {
        if (!vac || typeof vac !== 'object') return;
        if (Array.isArray(vac.semanas) && vac.semanas.includes(claveSem)) {
            ausentes.add(usuario);
            return;
        }
        // Compatibilidad con vacaciones guardadas antes de añadir el array "semanas"
        if (vac.desde && vac.hasta) {
            const dDesde = parsearInputFechaLocal(vac.desde);
            const dHasta = parsearInputFechaLocal(vac.hasta);
            if (dDesde && dHasta) {
                const tsIni = obtenerLunes(dDesde);
                const tsFin = obtenerLunes(dHasta);
                if (tsSem >= tsIni && tsSem <= tsFin) {
                    ausentes.add(usuario);
                }
            }
        }
    });
    return ausentes;
}

function esSemanaSinNadie(tsOLunesOClave) {
    const claveSem = typeof tsOLunesOClave === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tsOLunesOClave)
        ? tsOLunesOClave
        : formatearClaveSemana(tsOLunesOClave);
    if (!claveSem || claveSem < CLAVE_CORTE_NUEVA_ROTACION) {
        return { vacia: false, motivo: null };
    }
    if (obtenerSemanasSinNadieManuales().includes(claveSem)) {
        return { vacia: true, motivo: 'manual' };
    }
    if (participantesGrupo.length > 0) {
        const ausentes = obtenerUsuariosDeVacacionesEnSemana(claveSem);
        if (participantesGrupo.every(p => ausentes.has(p))) {
            return { vacia: true, motivo: 'vacaciones' };
        }
    }
    return { vacia: false, motivo: null };
}

function estaZonaSinResponsablesEnSemana(zona, claveSem) {
    const resp = zona && Array.isArray(zona.responsables) ? zona.responsables : [];
    if (resp.length === 0) return false;
    const ausentes = obtenerUsuariosDeVacacionesEnSemana(claveSem);
    return resp.every(p => ausentes.has(p));
}

// Busca el próximo turno disponible de otro compañero para una zona a partir de tsDesdeLunes
function buscarSiguienteTurnoSustituto(idZona, tsDesdeLunes, slotsUsados = null, maxSemanas = 30) {
    const zonaObj = zonasLimpiezaCache.find(z => z.id === idZona);
    if (!zonaObj) return null;

    let tBusq = obtenerLunes(tsDesdeLunes);
    for (let i = 0; i < maxSemanas; i++) {
        const claveBusq = formatearClaveSemana(tBusq);
        const slotKey = `${idZona}|${claveBusq}`;
        if (!esSemanaSinNadie(claveBusq).vacia && (!slotsUsados || !slotsUsados.has(slotKey))) {
            const ausentesBusq = obtenerUsuariosDeVacacionesEnSemana(claveBusq);
            const asigFut = calcularAsignacionesParaSemana(new Date(tBusq)).find(x => x.idZona === idZona);
            if (asigFut && asigFut.leTocaA && asigFut.leTocaA !== nombreUsuario && !ausentesBusq.has(asigFut.leTocaA) && !obtenerConfirmacionSemana(zonaObj, tBusq)) {
                if (slotsUsados) slotsUsados.add(slotKey);
                return { tsDestino: tBusq, claveDestino: claveBusq, sustituto: asigFut.leTocaA };
            }
        }
        tBusq = sumarDiasCalendario(tBusq, 7);
    }
    return null;
}

// Añade al array de operaciones el borrado de solicitudes de intercambio pendientes que choquen con las claves afectadas (Set de "idZona|YYYY-MM-DD")
function agregarBorradoSolicitudesConflictivas(operaciones, clavesAfectadas, idExcluir = null) {
    solicitudesIntercambioCache.forEach(otra => {
        if (otra.id === idExcluir || otra.estado !== 'pendiente') return;
        const kOri = `${otra.idZonaOrigen}|${formatearClaveSemana(otra.tsSemanaOrigen)}`;
        const kDest = `${otra.idZonaDestino}|${formatearClaveSemana(otra.tsSemanaDestino)}`;
        if (clavesAfectadas.has(kOri) || clavesAfectadas.has(kDest)) {
            operaciones.push({
                type: 'delete',
                ref: doc(db, "grupos", idPisoActual, "solicitudes_intercambio", otra.id)
            });
        }
    });
}

function esZonaComunParaTodos(zona) {
    if (!zona || !Array.isArray(zona.responsables) || zona.responsables.length === 0) return false;
    if (participantesGrupo.length > 0) {
        return zona.responsables.length >= participantesGrupo.length &&
               participantesGrupo.every(p => zona.responsables.includes(p));
    }
    const maxResp = Math.max(...zonasLimpiezaCache.map(z => (z.responsables || []).length), 0);
    return maxResp > 1 && zona.responsables.length === maxResp;
}

function obtenerListaCanonica(zona) {
    if (participantesGrupo.length > 0) {
        const filtrados = participantesGrupo.filter(p => (zona.responsables || []).includes(p));
        if (filtrados.length === (zona.responsables || []).length && filtrados.length > 0) {
            return filtrados;
        }
    }
    return [...(zona.responsables || [])];
}

// Fecha de corte (Lunes 16 de Noviembre de 2026):
// - Antes de esta fecha se conserva la rotación clásica intacta para no alterar el historial ni las faltas pasadas.
// - A partir de esta fecha entra en vigor el nuevo motor inteligente de rotación y se congela en Firebase el responsable de cada semana.
const CLAVE_CORTE_NUEVA_ROTACION = "2026-11-16";
const TS_CORTE_NUEVA_ROTACION = obtenerTsDesdeClaveSemana(CLAVE_CORTE_NUEVA_ROTACION);

function obtenerAsignadoCongeladoSemana(zona, tsLunes) {
    return obtenerValorMapaSemana(zona.asignaciones_semana, tsLunes);
}

// Cálculo clásico de turno para semanas anteriores al corte (respeta fecha_base, el desfase entre zonas y el no-choque de la misma semana)
function calcularTurnosClasicosSemana(tsLunes) {
    const res = {};
    const asignadosSemana = [];

    for (let i = 0; i < zonasLimpiezaCache.length; i++) {
        const zona = zonasLimpiezaCache[i];
        const resp = zona.responsables || [];

        // Si estaba congelado en historial, se respeta siempre aunque el usuario ya no esté en responsables
        const congelado = obtenerAsignadoCongeladoSemana(zona, tsLunes);
        if (congelado) {
            res[zona.id] = congelado;
            asignadosSemana.push(congelado);
            continue;
        }

        if (resp.length === 0) continue;

        const anclaExacta = obtenerAnclaExactaSemana(zona, tsLunes);
        if (anclaExacta) {
            res[zona.id] = anclaExacta;
            asignadosSemana.push(anclaExacta);
            continue;
        }

        const freq = zona.frecuencia || 1;
        const tsBase = obtenerLunes(new Date(zona.fecha_base));
        const semDiff = Math.round((tsLunes - tsBase) / 604800000);
        if (semDiff < 0 || semDiff % freq !== 0) continue;

        // Buscar si hubo algún ancla manual en o antes de tsLunes
        let mejorTsAncla = -Infinity;
        let respAncla = null;
        const anclas = zona.anclas_turno || {};
        Object.keys(anclas).forEach(k => {
            const tk = obtenerTsDesdeClaveSemana(k);
            if (isFinite(tk) && tk <= tsLunes && tk >= mejorTsAncla && resp.includes(anclas[k])) {
                mejorTsAncla = tk;
                respAncla = anclas[k];
            }
        });

        let idIdeal;
        if (respAncla !== null && isFinite(mejorTsAncla)) {
            const ciclosDesdeAncla = Math.round((tsLunes - mejorTsAncla) / (604800000 * freq));
            const idxBase = resp.indexOf(respAncla);
            idIdeal = ((idxBase + ciclosDesdeAncla) % resp.length + resp.length) % resp.length;
        } else {
            const periodos = Math.floor(semDiff / freq);
            idIdeal = ((periodos + i) % resp.length + resp.length) % resp.length;
        }

        let toca = resp[idIdeal];
        let libre = false;
        for (let j = 0; j < resp.length; j++) {
            const cand = resp[(idIdeal + j) % resp.length];
            if (!asignadosSemana.includes(cand)) {
                toca = cand;
                asignadosSemana.push(cand);
                libre = true;
                break;
            }
        }
        if (!libre) {
            toca = resp[idIdeal];
            asignadosSemana.push(toca);
        }

        res[zona.id] = toca;
    }

    return res;
}

function obtenerMinTimeZonas() {
    let minTime = Infinity;
    zonasLimpiezaCache.forEach(z => {
        const tb = obtenerLunes(new Date(z.fecha_base));
        if (isFinite(tb) && tb < minTime) minTime = tb;
        Object.keys(z.anclas_turno || {}).forEach(k => {
            const tk = obtenerTsDesdeClaveSemana(k);
            if (isFinite(tk) && tk < minTime) minTime = tk;
        });
    });
    return minTime;
}

// MOTOR DE SIMULACIÓN ACUMULADA:
// Garantiza que dentro de cada zona (común o parcial) todos limpien exactamente el mismo número de veces,
// pero en cada semana elige, de entre los que empatan a menos limpiezas en esa zona, a quien NO tenga ya otra tarea esa semana.
function construirCalendarioRotacionInteligente(tsHastaObjetivo) {
    const tsHoy = obtenerLunes(new Date());
    const claveHoy = formatearClaveSemana(tsHoy);
    const tsMax = Math.max(tsHastaObjetivo, sumarDiasCalendario(tsHoy, 52 * 7));

    const firmaActual = JSON.stringify({
        hoy: claveHoy,
        p: participantesGrupo,
        sn: obtenerSemanasSinNadieManuales(),
        va: datosGrupoCache.vacaciones_activas || {},
        z: zonasLimpiezaCache.map(z => ({
            id: z.id,
            n: z.nombre_zona,
            r: z.responsables,
            f: z.frecuencia,
            fb: z.fecha_base,
            a: z.anclas_turno,
            ap: z.anclas_prio,
            as: z.asignaciones_semana
        }))
    });

    if (cacheSimulacionTurnos.firma === firmaActual && cacheSimulacionTurnos.maxTsCalculado >= tsHastaObjetivo) {
        return cacheSimulacionTurnos.porSemana;
    }

    const porSemana = {};
    if (zonasLimpiezaCache.length === 0) {
        cacheSimulacionTurnos = { firma: firmaActual, maxTsCalculado: tsMax, porSemana };
        return porSemana;
    }

    let minTime = obtenerMinTimeZonas();
    if (!isFinite(minTime)) minTime = tsHoy;

    // Estado histórico acumulado por cada zona para la nueva rotación (a partir de CLAVE_CORTE_NUEVA_ROTACION)
    const estadoZonas = {};
    const ordenComunes = [];
    const ordenParciales = [];

    zonasLimpiezaCache.forEach((z) => {
        const lista = obtenerListaCanonica(z);
        const esComun = esZonaComunParaTodos(z);
        if (esComun) ordenComunes.push(z);
        else ordenParciales.push(z);

        const conteos = {};
        const ultimaSem = {};
        lista.forEach((p, idxP) => {
            conteos[p] = 0;
            // Desfase inicial distinto para cada zona para que en la semana 1 de la nueva rotación arranquen escalonados
            ultimaSem[p] = -1000 + idxP;
        });

        estadoZonas[z.id] = {
            zona: z,
            lista,
            esComun,
            conteos,
            ultimaSem
        };
    });

    // Avanzamos lunes a lunes desde el origen del piso hasta el horizonte requerido
    let t = minTime;
    let numSemanaGlobal = 0;

    while (t <= tsMax) {
        const claveSem = formatearClaveSemana(t);
        porSemana[claveSem] = {};

        // 1) SEMANAS ANTERIORES A LA FECHA DE CORTE (Lunes 16 Nov 2026):
        // Se mantiene intacto lo que había antes sin aplicar el nuevo motor ni reordenar responsables
        if (claveSem < CLAVE_CORTE_NUEVA_ROTACION) {
            porSemana[claveSem] = calcularTurnosClasicosSemana(t);
            t = sumarDiasCalendario(t, 7);
            continue;
        }

        // 2) SEMANAS DESDE LA FECHA DE CORTE EN ADELANTE (NUEVA ROTACIÓN):
        // Si no hay nadie en el piso esa semana (manual o todos de vacaciones), pausamos la rotación sin asignar a nadie
        if (esSemanaSinNadie(claveSem).vacia) {
            t = sumarDiasCalendario(t, 7);
            numSemanaGlobal++;
            continue;
        }

        const ocupadosEnComunes = new Set();
        const cargaTotalSemana = {};
        participantesGrupo.forEach(p => cargaTotalSemana[p] = 0);

        const estaActivaEnSemana = (zona) => {
            if (estaZonaSinResponsablesEnSemana(zona, claveSem) && !obtenerConfirmacionSemana(zona, t)) return false;
            const freq = zona.frecuencia || 1;
            const tsBase = obtenerLunes(new Date(zona.fecha_base));
            const semDiff = Math.round((t - tsBase) / 604800000);
            const anclaEx = obtenerAnclaExactaSemana(zona, t);
            if (anclaEx) return true;
            const congeladoEx = claveSem <= claveHoy ? obtenerAsignadoCongeladoSemana(zona, t) : undefined;
            if (congeladoEx) return true;
            if (semDiff < 0 || semDiff % freq !== 0) return false;
            return (zona.responsables || []).length > 0;
        };

        // 1º. TAREAS COMUNES (Cocina, Salón...):
        // Primero fijamos las que tengan orden directo del Panel Maestro o ya estén congeladas en esta semana
        const comunesActivas = ordenComunes.filter(estaActivaEnSemana);
        const comunesPendientes = [];

        comunesActivas.forEach(z => {
            const st = estadoZonas[z.id];
            const forzado = obtenerAnclaExactaSemana(z, t);
            const congelado = !forzado && claveSem <= claveHoy ? obtenerAsignadoCongeladoSemana(z, t) : undefined;

            if (forzado) {
                if (st.lista.includes(forzado)) {
                    st.conteos[forzado] = (st.conteos[forzado] || 0) + 1;
                    st.ultimaSem[forzado] = numSemanaGlobal;
                }
                porSemana[claveSem][z.id] = forzado;
                ocupadosEnComunes.add(forzado);
                cargaTotalSemana[forzado] = (cargaTotalSemana[forzado] || 0) + 1;
            } else if (congelado) {
                // Respetamos el congelado incluso si el usuario salió después de la zona/piso
                if (st.lista.includes(congelado)) {
                    st.conteos[congelado] = (st.conteos[congelado] || 0) + 1;
                    st.ultimaSem[congelado] = numSemanaGlobal;
                }
                porSemana[claveSem][z.id] = congelado;
                ocupadosEnComunes.add(congelado);
                cargaTotalSemana[congelado] = (cargaTotalSemana[congelado] || 0) + 1;
            } else {
                comunesPendientes.push(z);
            }
        });

        // Ahora asignamos el resto de tareas comunes garantizando equidad 100% y 0 choque entre tareas comunes
        comunesPendientes.forEach((z, idxZ) => {
            const st = estadoZonas[z.id];
            if (st.lista.length === 0) return;
            const minCount = Math.min(...st.lista.map(p => st.conteos[p]));
            let elegibles = st.lista.filter(p => st.conteos[p] === minCount);

            let sinComun = elegibles.filter(p => !ocupadosEnComunes.has(p));
            if (sinComun.length === 0) {
                sinComun = st.lista.filter(p => !ocupadosEnComunes.has(p) && st.conteos[p] <= minCount + 1);
            }
            const pool = sinComun.length > 0 ? sinComun : elegibles;

            pool.sort((a, b) => {
                if (st.conteos[a] !== st.conteos[b]) return st.conteos[a] - st.conteos[b];
                if (st.ultimaSem[a] !== st.ultimaSem[b]) return st.ultimaSem[a] - st.ultimaSem[b];
                const idxA = (st.lista.indexOf(a) - idxZ + st.lista.length) % st.lista.length;
                const idxB = (st.lista.indexOf(b) - idxZ + st.lista.length) % st.lista.length;
                return idxA - idxB;
            });

            const elegido = pool[0];
            st.conteos[elegido]++;
            st.ultimaSem[elegido] = numSemanaGlobal;
            porSemana[claveSem][z.id] = elegido;
            ocupadosEnComunes.add(elegido);
            cargaTotalSemana[elegido] = (cargaTotalSemana[elegido] || 0) + 1;
        });

        // 2º. TAREAS PARCIALES (Baño...):
        const parcialesActivas = ordenParciales.filter(estaActivaEnSemana);

        parcialesActivas.forEach((z, idxP) => {
            const st = estadoZonas[z.id];
            const forzado = obtenerAnclaExactaSemana(z, t);
            const congelado = !forzado && claveSem <= claveHoy ? obtenerAsignadoCongeladoSemana(z, t) : undefined;

            if (forzado) {
                if (st.lista.includes(forzado)) {
                    st.conteos[forzado] = (st.conteos[forzado] || 0) + 1;
                    st.ultimaSem[forzado] = numSemanaGlobal;
                }
                porSemana[claveSem][z.id] = forzado;
                cargaTotalSemana[forzado] = (cargaTotalSemana[forzado] || 0) + 1;
                return;
            }

            if (congelado) {
                if (st.lista.includes(congelado)) {
                    st.conteos[congelado] = (st.conteos[congelado] || 0) + 1;
                    st.ultimaSem[congelado] = numSemanaGlobal;
                }
                porSemana[claveSem][z.id] = congelado;
                cargaTotalSemana[congelado] = (cargaTotalSemana[congelado] || 0) + 1;
                return;
            }

            if (st.lista.length === 0) return;
            const minCount = Math.min(...st.lista.map(p => st.conteos[p]));
            const elegiblesCiclo = st.lista.filter(p => st.conteos[p] === minCount);

            elegiblesCiclo.sort((a, b) => {
                const cargaA = cargaTotalSemana[a] || 0;
                const cargaB = cargaTotalSemana[b] || 0;
                if (cargaA !== cargaB) return cargaA - cargaB;

                if (st.ultimaSem[a] !== st.ultimaSem[b]) return st.ultimaSem[a] - st.ultimaSem[b];

                const idxA = (st.lista.indexOf(a) + idxP) % st.lista.length;
                const idxB = (st.lista.indexOf(b) + idxP) % st.lista.length;
                return idxA - idxB;
            });

            const elegido = elegiblesCiclo[0];
            st.conteos[elegido]++;
            st.ultimaSem[elegido] = numSemanaGlobal;
            porSemana[claveSem][z.id] = elegido;
            cargaTotalSemana[elegido] = (cargaTotalSemana[elegido] || 0) + 1;
        });

        t = sumarDiasCalendario(t, 7);
        numSemanaGlobal++;
    }

    cacheSimulacionTurnos = {
        firma: firmaActual,
        maxTsCalculado: tsMax,
        porSemana
    };
    return porSemana;
}

function calcularAsignacionesParaSemana(fechaLunes, ignorarPermutasAisladas = false) {
    const tsLunes = obtenerLunes(fechaLunes);
    const claveSem = formatearClaveSemana(tsLunes);
    if (esSemanaSinNadie(claveSem).vacia) {
        return [];
    }
    const claveHoy = formatearClaveSemana(new Date());
    const mapaSemanas = construirCalendarioRotacionInteligente(tsLunes);
    const asignadosBaseSemana = mapaSemanas[claveSem] || {};

    let resultado = [];
    zonasLimpiezaCache.forEach(z => {
        let leTocaA = asignadosBaseSemana[z.id];
        if (!leTocaA) return;

        let esPermuta = false;
        if (!ignorarPermutasAisladas) {
            const permutado = obtenerPermutaAisladaSemana(z, tsLunes);
            // En semanas pasadas/actuales respetamos la permuta aunque el usuario saliera después; en futuras solo si sigue en el grupo
            if (permutado && (claveSem <= claveHoy || participantesGrupo.includes(permutado))) {
                leTocaA = permutado;
                esPermuta = true;
            }
        }

        resultado.push({
            idZona: z.id,
            nombre_zona: z.nombre_zona,
            responsables: z.responsables,
            leTocaA: leTocaA,
            zonaRef: z,
            freq: z.frecuencia || 1,
            esPermuta: esPermuta
        });
    });

    return resultado;
}

document.getElementById('btnGuardarZona').addEventListener('click', async () => {
    const nombreZona = document.getElementById('nombreZona').value.trim(); const btn = document.getElementById('btnGuardarZona');
    const freq = parseInt(document.getElementById('frecuenciaZona').value) || 1;
    const cbs = document.querySelectorAll('#responsablesZona input[type="checkbox"]:checked'); const resp = Array.from(cbs).map(cb => cb.value);
    if (!nombreZona || resp.length === 0) return await window.mostrarAlerta("Faltan datos", "Indica el nombre y quién limpia.");
    btn.disabled = true; const datos = { nombre_zona: nombreZona, responsables: resp, frecuencia: freq };
    try {
        if (idZonaEditando) {
            await updateDoc(doc(db, "grupos", idPisoActual, "zonas_limpieza", idZonaEditando), datos);
            window.playRetroSound('blip');
            registrarActividad(`**${nombreUsuario}** modificó la limpieza del ${nombreZona}.`, "✏️");
        } else { 
            datos.fecha_base = new Date(obtenerLunes(new Date())).toISOString(); 
            await addDoc(collection(db, "grupos", idPisoActual, "zonas_limpieza"), datos); 
            window.playRetroSound('blip');
            registrarActividad(`**${nombreUsuario}** creó la tarea de limpieza: ${nombreZona}.`, "🧹");
        }
        document.getElementById('btnCancelarZona').click();
    } catch (e) { await window.mostrarAlerta("Error", "Fallo al guardar."); } finally { btn.disabled = false; }
});

window.marcarLimpieza = async function(idZona, timestamp, esTarde = false, nombreZona = '') {
    let valor = esTarde ? `${nombreUsuario}_Tarde` : nombreUsuario;
    const tsLunes = obtenerLunes(timestamp);
    const claveSem = formatearClaveSemana(tsLunes);
    try { 
        await updateDoc(doc(db, "grupos", idPisoActual, "zonas_limpieza", idZona), { 
            [`semanas_hechas.${claveSem}`]: valor,
            ...construirBorradoClavesSemana('var_votos', tsLunes)
        });
        // Si se confirma tarde y el usuario tenía un ajuste negativo manual (perdón previo),
        // lo compensamos hacia 0 para que no quede como "comodín gratis" para futuras faltas.
        if (esTarde) {
            const actualAjuste = window.ajustesFaltasGrupo[nombreUsuario] || 0;
            if (actualAjuste < 0) {
                await updateDoc(doc(db, "grupos", idPisoActual), {
                    [`ajustes_faltas.${nombreUsuario}`]: Math.min(0, actualAjuste + 1)
                });
            }
        }
        window.playRetroSound('powerup');
        window.lanzarCelebracion();
        window.mostrarToast(`¡Limpieza confirmada: ${nombreZona}!`, esTarde ? "⚠️" : "✨");
        registrarActividad(`**${nombreUsuario}** confirmó la limpieza del ${nombreZona}.`, esTarde ? "⚠️" : "✨");
    } 
    catch (e) { await window.mostrarAlerta("Error", "No se pudo confirmar."); }
};

// --- BOTÓN AUSENTE: INTERCAMBIO AUTOMÁTICO CON EL SIGUIENTE TURNO MÁS PRÓXIMO DE ESA MISMA ZONA ---
window.marcarAusenteSemana = async function(idZona, timestampActual) {
    const zonaObj = zonasLimpiezaCache.find(z => z.id === idZona);
    if (!zonaObj) return;

    const tsActual = obtenerLunes(timestampActual);
    const asigActual = calcularAsignacionesParaSemana(new Date(tsActual)).find(a => a.idZona === idZona);
    if (!asigActual || asigActual.leTocaA !== nombreUsuario) {
        return await window.mostrarAlerta("Turno no disponible", "Esta tarea ya no está asignada a tu nombre esta semana.");
    }
    if (obtenerConfirmacionSemana(zonaObj, tsActual)) {
        return await window.mostrarAlerta("Ya completada", "Esta tarea ya ha sido marcada como hecha.");
    }

    const siguiente = buscarSiguienteTurnoSustituto(idZona, sumarDiasCalendario(tsActual, 7));
    if (!siguiente) {
        return await window.mostrarAlerta("Sin sustituto disponible", `No se encontró ningún turno próximo de otro compañero para "${zonaObj.nombre_zona}".`);
    }

    const { tsDestino: tsSiguiente, claveDestino: claveSiguiente, sustituto } = siguiente;
    const rangoActual = formatearRangoSemana(tsActual);
    const rangoSiguiente = formatearRangoSemana(tsSiguiente);
    const msg = `¿No estás esta semana y quieres intercambiar automáticamente tu turno de "${zonaObj.nombre_zona}"?\n\n• Esta semana (${rangoActual}): limpia ${sustituto}\n• Próximo turno (${rangoSiguiente}): limpias tú (${nombreUsuario})`;

    const seguro = await window.mostrarConfirmacion("✈️ MODO AUSENTE", msg);
    if (!seguro) return;

    try {
        const claveActual = formatearClaveSemana(tsActual);
        const operaciones = [{
            type: 'update',
            ref: doc(db, "grupos", idPisoActual, "zonas_limpieza", idZona),
            data: {
                [`permutas_semana.${claveActual}`]: sustituto,
                [`permutas_semana.${claveSiguiente}`]: nombreUsuario
            }
        }];

        agregarBorradoSolicitudesConflictivas(operaciones, new Set([`${idZona}|${claveActual}`, `${idZona}|${claveSiguiente}`]));

        await ejecutarBatchSeguro(operaciones);
        window.playRetroSound('powerup');
        await registrarActividad(
            `✈️ **${nombreUsuario}** marcó ausencia en "${zonaObj.nombre_zona}" (${rangoActual}) e intercambió automáticamente su turno con **${sustituto}** (${rangoSiguiente}).`,
            "✈️"
        );
        await window.mostrarAlerta("¡Turno intercambiado!", `Esta semana limpiará ${sustituto} y tú harás "${zonaObj.nombre_zona}" la semana del ${rangoSiguiente}.`);
    } catch (e) {
        console.error(e);
        await window.mostrarAlerta("Error", "No se pudo realizar el cambio por ausencia.");
    }
};

// --- FUNCIÓN DEL VAR (IMPUGNAR TAREA ENTRE 2 COMPAÑEROS) ---
window.votarVar = async function(idZona, timestamp, infractor, nombreZona) {
    if (nombreUsuario === infractor) return;

    const zonaObj = zonasLimpiezaCache.find(z => z.id === idZona);
    if (!zonaObj) return;

    const tsLunes = obtenerLunes(timestamp);
    const claveSem = formatearClaveSemana(tsLunes);
    const votosPrevios = obtenerVotosVarSemana(zonaObj, tsLunes);
    if (votosPrevios.includes(nombreUsuario)) {
        return await window.mostrarAlerta("📺 VAR", "Ya has emitido tu voto de VAR en esta tarea.");
    }

    const faltan = 2 - votosPrevios.length;
    const msgConfirm = faltan === 2 
        ? `¿Impugnar la limpieza de "${nombreZona}" de ${infractor}?\n\nFaltaría 1 voto más de otro compañero para anularla y meterle +1 falta por intento de tongo.`
        : `Ya hay 1 voto contra ${infractor} en "${nombreZona}".\n\n¿Confirmas el 2º voto del VAR para anular la tarea y sancionarle con +1 falta por intento de tongo?`;

    const seguro = await window.mostrarConfirmacion("📺 REVISIÓN DEL VAR", msgConfirm);
    if (!seguro) return;

    const zonaRef = doc(db, "grupos", idPisoActual, "zonas_limpieza", idZona);
    const grupoRef = doc(db, "grupos", idPisoActual);

    try {
        const resultadoVar = await runTransaction(db, async (tx) => {
            const zSnap = await tx.get(zonaRef);
            const gSnap = await tx.get(grupoRef);
            if (!zSnap.exists()) return { estado: 'no_existe' };

            const zData = zSnap.data();
            const gData = gSnap.exists() ? gSnap.data() : {};

            // Comprobamos que la tarea sigue marcada como hecha
            if (!obtenerConfirmacionSemana(zData, tsLunes)) {
                return { estado: 'ya_anulada' };
            }

            const votosTx = obtenerVotosVarSemana(zData, tsLunes);
            if (votosTx.includes(nombreUsuario)) {
                return { estado: 'ya_votado' };
            }

            votosTx.push(nombreUsuario);

            if (votosTx.length >= 2) {
                tx.update(zonaRef, {
                    ...construirBorradoClavesSemana('semanas_hechas', tsLunes),
                    ...construirBorradoClavesSemana('var_votos', tsLunes)
                });

                const ajustesTx = gData.ajustes_faltas || {};
                const actualAjuste = ajustesTx[infractor] || 0;
                tx.update(grupoRef, {
                    [`ajustes_faltas.${infractor}`]: actualAjuste + 1
                });
                return { estado: 'anulada', votos: votosTx };
            } else {
                tx.update(zonaRef, {
                    ...construirBorradoClavesSemana('var_votos', tsLunes),
                    [`var_votos.${claveSem}`]: votosTx
                });
                return { estado: 'primer_voto', votos: votosTx };
            }
        });

        if (resultadoVar.estado === 'ya_votado') {
            return await window.mostrarAlerta("📺 VAR", "Ya has emitido tu voto de VAR en esta tarea.");
        }
        if (resultadoVar.estado === 'ya_anulada') {
            return await window.mostrarAlerta("📺 VAR", "Esta tarea ya había sido anulada.");
        }
        if (resultadoVar.estado === 'anulada') {
            window.playRetroSound('hit');
            registrarActividad(`📺 VAR: **${resultadoVar.votos[0]}** y **${resultadoVar.votos[1]}** anularon "${nombreZona}". ¡+1 Falta a **${infractor}** por intento de tongo!`, "🚩");
            await window.mostrarAlerta("📺 SENTENCIA DEL VAR", `¡Tongo confirmado! "${nombreZona}" vuelve a estar pendiente y ${infractor} recibe +1 falta.`);
        } else if (resultadoVar.estado === 'primer_voto') {
            window.playRetroSound('blip');
            registrarActividad(`📺 **${nombreUsuario}** pidió revisión del VAR en "${nombreZona}" (**${infractor}**) [1/2].`, "👀");
        }
    } catch (e) {
        console.error(e);
        await window.mostrarAlerta("Error", "No se pudo registrar el voto del VAR.");
    }
};

window.renderFaltasPolicial = function() {
    const cont = document.getElementById('seccionFaltasPolicial');
    const lista = document.getElementById('listaFaltasPolicial');
    if (!cont || !lista) return;

    let infractores = Object.keys(ultimosStrikes).filter(u => ultimosStrikes[u] > 0);
    infractores.sort((a, b) => ultimosStrikes[b] - ultimosStrikes[a]);
    
    if (infractores.length === 0) {
        cont.classList.add('hidden');
        return;
    }
    
    cont.classList.remove('hidden');
    let html = '';
    
    infractores.forEach(infractor => {
        let faltas = ultimosStrikes[infractor];
        let nivel = faltas >= 3 ? "DEBE RONDA AL PISO" : (faltas === 2 ? "REINCIDENTE" : "PRIMER AVISO");
        let color = faltas >= 3 ? "#ff0055" : (faltas === 2 ? "#fb5607" : "#ffbe0b");
        
        html += `
            <div style="background: #151828; border: 2px solid ${color}; padding: 10px 12px; border-radius: 4px; display: flex; align-items: center; justify-content: space-between;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="font-size: 1.8em;">${getAvatar(infractor)}</div>
                    <div>
                        <div style="font-weight: 700; color: ${getColor(infractor)}; font-size: 1.05em;">${escapeHtml(infractor)}</div>
                        <div style="color: ${color}; font-size: 0.75em; font-weight: 700;">[ ${nivel} ]</div>
                    </div>
                </div>
                <div style="text-align: right; font-family: var(--font-pixel);">
                    <div style="color: ${color}; font-size: 1.1em;">${faltas}x</div>
                    <div style="color: ${color}; font-size: 0.55em; margin-top: 3px;">FALTA${faltas > 1 ? 'S' : ''}</div>
                </div>
            </div>
        `;
    });
    lista.innerHTML = html;
};

// Congela en Firebase a quién le tocó realmente cada tarea desde la fecha de corte (16 Nov 2026) hasta la semana actual,
// para que futuras ediciones de zonas nunca cambien retroactivamente a quién se le pone la falta de esa semana.
async function congelarAsignacionesDesdeCorte() {
    if (!idPisoActual || !grupoCargado || !limpiezaCargada || congelandoEnProgreso) return;
    if (zonasLimpiezaCache.length === 0 || participantesGrupo.length === 0) return;
    const tsHoy = obtenerLunes(new Date());
    const claveHoy = formatearClaveSemana(tsHoy);
    if (claveHoy < CLAVE_CORTE_NUEVA_ROTACION) return;

    congelandoEnProgreso = true;
    try {
        const mapaSemanas = construirCalendarioRotacionInteligente(tsHoy);
        const operaciones = [];

        zonasLimpiezaCache.forEach(z => {
            let updatesZona = {};
            let cambioZona = false;
            let t = TS_CORTE_NUEVA_ROTACION;

            while (t <= tsHoy) {
                const claveSem = formatearClaveSemana(t);
                const yaCongelado = obtenerAsignadoCongeladoSemana(z, t);
                const calculado = (mapaSemanas[claveSem] && mapaSemanas[claveSem][z.id]) ? mapaSemanas[claveSem][z.id] : null;
                if (!yaCongelado && calculado) {
                    updatesZona[`asignaciones_semana.${claveSem}`] = calculado;
                    if (!z.asignaciones_semana) z.asignaciones_semana = {};
                    z.asignaciones_semana[claveSem] = calculado;
                    cambioZona = true;
                }
                t = sumarDiasCalendario(t, 7);
            }

            if (cambioZona) {
                operaciones.push({
                    type: 'update',
                    ref: doc(db, "grupos", idPisoActual, "zonas_limpieza", z.id),
                    data: updatesZona
                });
            }
        });

        if (operaciones.length > 0) {
            await ejecutarBatchSeguro(operaciones);
        }
    } catch (e) {
        console.error("Error al fijar asignaciones de la semana:", e);
    } finally {
        congelandoEnProgreso = false;
    }
}

function recalcularStrikesTotales() {
    if (grupoCargado && limpiezaCargada) {
        congelarAsignacionesDesdeCorte();
    }
    strikesAutomaticos = {};
    ultimosStrikes = {};
    participantesGrupo.forEach(p => {
        strikesAutomaticos[p] = 0;
        ultimosStrikes[p] = 0;
    });

    let minTime = obtenerMinTimeZonas();
    if (zonasLimpiezaCache.length > 0 && isFinite(minTime)) {
        let t = minTime;
        let hoy = obtenerLunes(new Date());
        while (t < hoy) {
            let asigs = calcularAsignacionesParaSemana(new Date(t));
            asigs.forEach(a => {
                let conf = obtenerConfirmacionSemana(a.zonaRef, t);
                if (!conf) {
                    if (strikesAutomaticos[a.leTocaA] !== undefined) {
                        strikesAutomaticos[a.leTocaA]++;
                    }
                }
            });
            t = sumarDiasCalendario(t, 7);
        }
    }

    participantesGrupo.forEach(p => {
        const ajuste = window.ajustesFaltasGrupo[p] || 0;
        ultimosStrikes[p] = Math.max(0, (strikesAutomaticos[p] || 0) + ajuste);
    });

    let morososLimpieza = Object.keys(ultimosStrikes).filter(u => ultimosStrikes[u] >= 3);
    if (morososLimpieza.length > 0) {
        let hoyStr = new Date().toISOString().split('T')[0];
        if (localStorage.getItem('alerta_strikes_dia') !== hoyStr) {
            localStorage.setItem('alerta_strikes_dia', hoyStr);
            setTimeout(() => { window.playRetroSound('hit'); window.mostrarAlerta("⚠️ GAME OVER DE LIMPIEZA", "Los siguientes jugadores acumulan 3 o más misiones fallidas y deben ronda:\n\n" + morososLimpieza.join("\n")); }, 1000);
        }
    }

    renderVistaSemanaActual(); 
    renderCalendarioMensual(); 
    if (typeof window.renderFaltasPolicial === 'function') window.renderFaltasPolicial();
    if (!document.getElementById('vistaMaster').classList.contains('hidden')) renderPanelMaestro();
    programarRankingGlobal();
}

function cargarListaLimpieza() {
    if (unsubLimpieza) unsubLimpieza();
    const q = query(collection(db, "grupos", idPisoActual, "zonas_limpieza"));
    
    unsubLimpieza = onSnapshot(q, (snap) => {
        zonasLimpiezaCache = [];
        if (!snap.empty) {
            snap.forEach(d => { const z = d.data(); z.id = d.id; zonasLimpiezaCache.push(z); });
            zonasLimpiezaCache.sort(compararNombresZona);
        }
        limpiezaCargada = true;
        recalcularStrikesTotales();
    });
}

function renderVistaSemanaActual() {
    const list = document.getElementById('listaLimpieza');
    if (zonasLimpiezaCache.length === 0) return list.innerHTML = '<p style="color:var(--text-muted); text-align:center;">No hay misiones configuradas.</p>';
    
    const tsActual = obtenerLunes(new Date());
    let html = '';

    let minTime = obtenerMinTimeZonas();
    if (zonasLimpiezaCache.length > 0 && isFinite(minTime)) {
        let t = minTime;
        while (t < tsActual) {
            let asigsPasadas = calcularAsignacionesParaSemana(new Date(t));
            asigsPasadas.forEach(a => {
                if (a.leTocaA === nombreUsuario) {
                    let confPasada = obtenerConfirmacionSemana(a.zonaRef, t);
                    if (!confPasada) {
                        html += `
                            <div class="item-lista" style="background-color: rgba(255, 0, 85, 0.12); padding: 10px; border-radius: 4px; border: 2px solid var(--arcade-red); margin-bottom: 8px;">
                                <div class="item-info">
                                    <span class="item-titulo" style="color: var(--arcade-red);">⚠️ ATRASADA: ${escapeHtml(a.nombre_zona)}</span>
                                    <span class="item-detalle">Semana del ${new Date(t).toLocaleDateString()}</span>
                                </div>
                                <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 6px;">
                                    <button type="button" class="btn-bizum" style="background:var(--arcade-red); color:white;" onclick="marcarLimpieza('${escapeJsAttr(a.idZona)}', ${t}, true, '${escapeJsAttr(a.nombre_zona)}')">HECHA TARDE</button>
                                </div>
                            </div>`;
                    }
                }
            });
            t = sumarDiasCalendario(t, 7);
        }
    }

    const infoVaciaActual = esSemanaSinNadie(tsActual);
    const asigs = calcularAsignacionesParaSemana(new Date(tsActual)); 
    if (infoVaciaActual.vacia) {
        const subMotivo = infoVaciaActual.motivo === 'vacaciones'
            ? 'Todos los inquilinos están de vacaciones esta semana.'
            : 'Semana marcada sin nadie en el piso.';
        list.innerHTML = html + `
            <div style="text-align:center; padding: 16px 12px; border: 1px dashed var(--border-highlight); border-radius: 8px; background: rgba(0, 229, 255, 0.05);">
                <div style="font-size: 1.5em; margin-bottom: 4px;">🏖️</div>
                <div style="font-weight: 700; color: var(--border-highlight); margin-bottom: 4px;">Piso vacío · Semana sin limpieza</div>
                <div style="font-size: 0.82em; color: var(--text-muted);">${subMotivo}</div>
            </div>`;
        return;
    }
    if(asigs.length === 0 && html === '') return list.innerHTML = '<p style="color:var(--text-muted); text-align:center;">Semana libre. No toca limpiar nada.</p>';
    
    asigs.forEach(a => {
        const esMi = a.leTocaA === nombreUsuario;
        let conf = obtenerConfirmacionSemana(a.zonaRef, tsActual);
        let estaHecha = !!conf;
        let votosVar = obtenerVotosVarSemana(a.zonaRef, tsActual);
        const tagPermuta = a.esPermuta ? ` <span style="font-size:0.7em; color:var(--border-highlight);">🔄</span>` : '';
        
        let botonHTML = "";
        if (estaHecha) { 
            let varHTML = "";
            if (!esMi) {
                if (votosVar.includes(nombreUsuario)) {
                    varHTML = `<span style="color:var(--arcade-orange); font-family:var(--font-pixel); font-size:0.52em;">🚩 VOTADO (${votosVar.length}/2)</span>`;
                } else {
                    varHTML = `<button type="button" class="btn-bizum" style="background:var(--arcade-red); color:#fff; padding:4px 7px; font-size:7.5px; box-shadow: 0 2px 0 #80002a;" onclick="votarVar('${escapeJsAttr(a.idZona)}', ${tsActual}, '${escapeJsAttr(a.leTocaA)}', '${escapeJsAttr(a.nombre_zona)}')">🚩 VAR (${votosVar.length}/2)</button>`;
                }
            } else if (votosVar.length > 0) {
                varHTML = `<span style="color:var(--arcade-orange); font-family:var(--font-pixel); font-size:0.52em;">👀 EN VAR (${votosVar.length}/2)</span>`;
            }

            botonHTML = `
                <div style="display:flex; flex-direction:column; align-items:flex-end; gap:5px;">
                    <span style="color:var(--arcade-green); font-family:var(--font-pixel); font-size:0.65em;">✅ CLEAR!</span>
                    ${varHTML}
                </div>`; 
        } 
        else if (esMi) { 
            const btnAusente = (a.responsables || []).length > 1
                ? `<button type="button" class="btn-bizum" style="background:var(--bg-panel); color:var(--border-highlight); border-color:var(--border-highlight); box-shadow: 0 3px 0 #004d5a;" onclick="marcarAusenteSemana('${escapeJsAttr(a.idZona)}', ${tsActual})">✈️ AUSENTE</button>`
                : '';
            botonHTML = `
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
                    ${btnAusente}
                    <button type="button" class="btn-bizum" onclick="marcarLimpieza('${escapeJsAttr(a.idZona)}', ${tsActual}, false, '${escapeJsAttr(a.nombre_zona)}')">CONFIRMAR</button>
                </div>`; 
        }
        else { 
            botonHTML = `<span style="color:var(--text-muted); font-size:0.85em;">Pendiente...</span>`; 
        }
        
        html += `
            <div class="item-lista ${esMi && !estaHecha ? 'mi-turno' : ''}">
                <div class="item-info">
                    <span class="item-titulo">${escapeHtml(a.nombre_zona)}${tagPermuta}</span>
                    <span class="item-detalle">Frecuencia: cada ${a.freq == 1 ? 'semana' : a.freq + ' semanas'}</span>
                </div>
                <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 6px;">
                    <div style="font-weight: 700; font-size: 1em; color: ${esMi ? 'var(--arcade-yellow)' : getColor(a.leTocaA)}">${esMi ? '▶ ¡TU TURNO!' : getAvatar(a.leTocaA) + ' ' + escapeHtml(a.leTocaA)}</div>
                    <div style="display:flex; align-items:center; gap: 8px;">
                        ${botonHTML}
                        <button type="button" style="background:none; border:none; box-shadow:none; width:auto; padding:0; cursor:pointer; font-size:1.1em; margin:0;" onclick="window.abrirEditarZona('${escapeJsAttr(a.idZona)}')">✏️</button>
                    </div>
                </div>
            </div>`;
    });
    
    list.innerHTML = html;
}

// Genera el HTML del calendario visual mensual (L a D) con todas las tareas de cada semana igualadas en una fila y centradas
function construirHTMLCalendarioVisual(anio, mes, opciones = {}) {
    const {
        interactivo = false,
        tsSemanaBloqueada = null,
        tsSemanaSeleccionada = null,
        resaltesIntercambio = null
    } = opciones;

    let sem = [];
    let pivot = new Date(obtenerLunes(new Date(anio, mes, 1)));
    while (pivot.getMonth() === mes || (new Date(sumarDiasCalendario(pivot.getTime(), 6))).getMonth() === mes) {
        sem.push(new Date(pivot));
        pivot = new Date(sumarDiasCalendario(pivot.getTime(), 7));
    }

    const hoyLunes = obtenerLunes(new Date());
    let html = `
        <div class="cal-weekdays">
            <span>L</span><span>M</span><span>X</span><span>J</span><span>V</span><span>S</span><span>D</span>
        </div>
    `;

    sem.forEach(lunesDate => {
        const tsLunes = lunesDate.getTime();
        const claveLunes = formatearClaveSemana(tsLunes);
        const esActual = tsLunes === hoyLunes;
        const esPasadaInteractiva = interactivo && tsLunes < hoyLunes;
        const estaBloqueada = esPasadaInteractiva || (tsSemanaBloqueada !== null && tsLunes === tsSemanaBloqueada);
        const estaSeleccionada = tsSemanaSeleccionada !== null && tsLunes === tsSemanaSeleccionada;

        let clasesFila = 'cal-week-row';
        if (esActual) clasesFila += ' cal-week-actual';
        if (interactivo && !estaBloqueada) clasesFila += ' cal-week-clickable';
        if (estaBloqueada) clasesFila += ' cal-week-disabled';
        if (estaSeleccionada) clasesFila += ' cal-week-selected';

        const attrClick = (interactivo && !estaBloqueada) ? `onclick="window.seleccionarSemanaSwap(${tsLunes})"` : '';

        let diasHtml = '<div class="cal-days-grid">';
        for (let dIdx = 0; dIdx < 7; dIdx++) {
            const diaDate = new Date(sumarDiasCalendario(tsLunes, dIdx));
            const esOtroMes = diaDate.getMonth() !== mes;
            diasHtml += `<span class="cal-day-num ${esOtroMes ? 'otro-mes' : ''}">${diaDate.getDate()}</span>`;
        }
        diasHtml += '</div>';

        const asigs = calcularAsignacionesParaSemana(lunesDate);
        let pillsHtml = '<div class="cal-pills-row">';
        const resaltesSemana = resaltesIntercambio && (resaltesIntercambio[claveLunes] || resaltesIntercambio[tsLunes]);

        if (resaltesSemana) {
            resaltesSemana.forEach(r => {
                pillsHtml += `
                    <div class="cal-task-pill" style="border-top-color: ${r.color}; border-color: ${r.color}; background: rgba(255, 190, 11, 0.14);">
                        <span class="cal-pill-zone">🔄 ${r.zona}</span>
                        <span class="cal-pill-user" style="color:${r.color};">${r.usuario}</span>
                    </div>`;
            });
        } else if (esSemanaSinNadie(claveLunes).vacia) {
            pillsHtml += `<div class="cal-task-pill" style="border-top-color:var(--border-highlight); background:rgba(0, 229, 255, 0.07);"><span class="cal-pill-zone" style="color:var(--border-highlight);">🏖️ Piso vacío · Sin limpieza</span></div>`;
        } else if (asigs.length === 0) {
            pillsHtml += `<div class="cal-task-pill" style="border-top-color:#394168;"><span class="cal-pill-zone" style="color:var(--text-muted);">Sin tareas</span></div>`;
        } else {
            asigs.forEach(a => {
                const cUser = getColor(a.leTocaA);
                const iconoSwap = a.esPermuta ? ' 🔄' : '';
                pillsHtml += `
                    <div class="cal-task-pill" style="border-top-color: ${cUser};">
                        <span class="cal-pill-zone">${escapeHtml(a.nombre_zona)}${iconoSwap}</span>
                        <span class="cal-pill-user" style="color:${cUser};">${getAvatar(a.leTocaA)} ${escapeHtml(a.leTocaA)}</span>
                    </div>`;
            });
        }
        pillsHtml += '</div>';

        html += `
            <div class="${clasesFila}" ${attrClick}>
                ${diasHtml}
                ${pillsHtml}
            </div>`;
    });

    if (!resaltesIntercambio && participantesGrupo.length > 0) {
        html += `<div style="display:flex; flex-wrap:wrap; gap:10px; justify-content:center; margin-top:8px; padding-top:6px; border-top:1px dashed #262b44; font-size:0.78em;">`;
        participantesGrupo.forEach(p => {
            html += `<span style="color:${getColor(p)}; font-weight:700;">● ${getAvatar(p)} ${escapeHtml(p)}</span>`;
        });
        html += `</div>`;
    }

    return html;
}

function renderCalendarioMensual() {
    const cont = document.getElementById('contenedorSemanasMes');
    const gridVisual = document.getElementById('gridCalendarioVisual');
    if (zonasLimpiezaCache.length === 0) {
        if (gridVisual) gridVisual.innerHTML = '<p style="color:var(--text-muted); text-align:center; margin:0;">No hay zonas.</p>';
        return cont.innerHTML = '';
    }
    const mes = fechaCalendario.getMonth();
    const anio = fechaCalendario.getFullYear();
    document.getElementById('textoMesAnio').innerText = `${NOMBRES_MESES[mes]} ${anio}`;

    if (gridVisual) {
        gridVisual.innerHTML = construirHTMLCalendarioVisual(anio, mes, { interactivo: false });
    }

    let sem = [];
    let pivot = new Date(obtenerLunes(new Date(anio, mes, 1)));
    while (pivot.getMonth() === mes || (new Date(sumarDiasCalendario(pivot.getTime(), 6))).getMonth() === mes) {
        sem.push(new Date(pivot));
        pivot = new Date(sumarDiasCalendario(pivot.getTime(), 7));
    }
    const hoy = obtenerLunes(new Date());
    let htmlTotal = '';
    sem.forEach(l => {
        const dom = new Date(sumarDiasCalendario(l.getTime(), 6));
        const esHoy = l.getTime() === hoy;
        const asigsSem = calcularAsignacionesParaSemana(l);
        if(asigsSem.length === 0) return;
        
        let html = `<div style="background:#090a10; border:${esHoy ? '2px solid var(--arcade-green)' : '2px solid #262b44'}; border-radius:4px; padding:12px; margin-bottom:12px;"><h5 style="color:var(--border-highlight); border-bottom:1px solid #262b44; padding-bottom:6px; font-size:0.7em; margin-bottom:8px;">🗓️ ${l.getDate()} ${NOMBRES_MESES[l.getMonth()].substring(0,3)} - ${dom.getDate()} ${NOMBRES_MESES[dom.getMonth()].substring(0,3)} ${esHoy ? '<span style="background:var(--arcade-green); color:#000; padding:2px 5px; border-radius:2px; font-size:0.85em; margin-left:4px;">ACTUAL</span>' : ''}</h5>`;
        asigsSem.forEach(a => {
            const esM = a.leTocaA === nombreUsuario; 
            let conf = obtenerConfirmacionSemana(a.zonaRef, l.getTime()); 
            let check = conf ? (String(conf).includes('_Tarde') ? '☑️ ' : '✅ ') : '';
            const tagSwap = a.esPermuta ? ' 🔄' : '';
            html += `<div style="display:flex; justify-content:space-between; margin-bottom:6px; ${esM && !conf ? 'background: rgba(46, 196, 182, 0.12); padding: 4px 8px; border-radius: 2px; border-left: 3px solid var(--arcade-green);' : 'padding: 4px 8px;'}"><span style="font-weight:600;">${escapeHtml(a.nombre_zona)}${tagSwap}</span><span style="color:${esM && !conf ? 'var(--arcade-yellow)' : getColor(a.leTocaA)}; font-weight:700;">${check}${esM ? '¡Te toca!' : getAvatar(a.leTocaA) + ' ' + escapeHtml(a.leTocaA)}</span></div>`;
        });
        htmlTotal += html + `</div>`;
    });
    cont.innerHTML = htmlTotal;
}

document.getElementById('btnToggleCalendario').addEventListener('click', () => {
    window.playRetroSound('blip');
    const c = document.getElementById('calendarioMensual'); const s = document.getElementById('listaLimpieza'); const b = document.getElementById('btnToggleCalendario');
    if (c.classList.contains('hidden')) { c.classList.remove('hidden'); s.classList.add('hidden'); b.innerText = "📅 VER SEMANA"; } else { c.classList.add('hidden'); s.classList.remove('hidden'); b.innerText = "📅 VER MES"; }
});

document.getElementById('btnMesAnterior').addEventListener('click', () => { window.playRetroSound('blip'); fechaCalendario = new Date(fechaCalendario.getFullYear(), fechaCalendario.getMonth() - 1, 1); renderCalendarioMensual(); });
document.getElementById('btnMesSiguiente').addEventListener('click', () => { window.playRetroSound('blip'); fechaCalendario = new Date(fechaCalendario.getFullYear(), fechaCalendario.getMonth() + 1, 1); renderCalendarioMensual(); });

// --- ASISTENTE FLOTANTE DE INTERCAMBIO DE TAREAS EN 4 PASOS ---
function formatearRangoSemana(tsLunes) {
    const dLun = new Date(tsLunes);
    const dDom = new Date(sumarDiasCalendario(tsLunes, 6));
    return `${dLun.getDate()} ${NOMBRES_MESES[dLun.getMonth()].substring(0, 3)} - ${dDom.getDate()} ${NOMBRES_MESES[dDom.getMonth()].substring(0, 3)}`;
}

document.getElementById('btnAbrirIntercambio').addEventListener('click', async () => {
    menuPerfil.classList.add('hidden');
    if (zonasLimpiezaCache.length === 0) {
        return await window.mostrarAlerta("Sin tareas", "Primero debéis crear al menos una zona de limpieza.");
    }
    window.playRetroSound('blip');
    swapState = {
        paso: 1,
        fechaMes: new Date(),
        tsSemanaOrigen: null,
        idZonaOrigen: null,
        nombreZonaOrigen: "",
        tsSemanaDestino: null,
        idZonaDestino: null,
        nombreZonaDestino: "",
        destinatario: ""
    };
    renderPasoAsistenteSwap();
    reemplazarOverlayEnHistorial('vistaAjustes', 'modalIntercambioOverlay');
});

document.getElementById('btnCerrarIntercambio').addEventListener('click', () => {
    window.playRetroSound('blip');
    cerrarOverlayConHistorial('modalIntercambioOverlay');
});

// --- MODO VACACIONES: REUBICAR TODAS LAS TAREAS DE UN RANGO DE FECHAS ---
let cambiosVacacionesPendientes = [];

function parsearInputFechaLocal(strFecha) {
    if (!strFecha || !/^\d{4}-\d{2}-\d{2}$/.test(strFecha)) return null;
    const [y, m, d] = strFecha.split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function formatearFechaInputLocal(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function calcularPlanVacaciones(strDesde, strHasta) {
    const dDesde = parsearInputFechaLocal(strDesde);
    const dHasta = parsearInputFechaLocal(strHasta);
    if (!dDesde || !dHasta) return { error: "Selecciona las fechas de inicio y fin.", cambios: [], sinSustituto: [] };
    if (dHasta < dDesde) return { error: "La fecha 'Hasta' no puede ser anterior a 'Desde'.", cambios: [], sinSustituto: [] };

    const tsHoy = obtenerLunes(new Date());
    const tsInicio = Math.max(tsHoy, obtenerLunes(dDesde));
    const tsFin = obtenerLunes(dHasta);
    if (tsFin < tsHoy) {
        return { error: "Solo puedes programar vacaciones para esta semana o semanas futuras.", cambios: [], sinSustituto: [] };
    }

    const cambios = [];
    const sinSustituto = [];
    const semanasSeleccionadas = [];
    const slotsUsados = new Set();

    let t = tsInicio;
    while (t <= tsFin) {
        const claveOrigen = formatearClaveSemana(t);
        semanasSeleccionadas.push(claveOrigen);

        // Comprobar si al añadir nuestras vacaciones se queda el piso entero vacío esa semana
        const ausentesSem = obtenerUsuariosDeVacacionesEnSemana(claveOrigen);
        ausentesSem.add(nombreUsuario);
        const pisoQuedariaVacio = participantesGrupo.length > 0 && participantesGrupo.every(p => ausentesSem.has(p));

        if (!pisoQuedariaVacio && !esSemanaSinNadie(claveOrigen).vacia) {
            const asigs = calcularAsignacionesParaSemana(new Date(t));
            const misTareas = asigs.filter(a => a.leTocaA === nombreUsuario && !obtenerConfirmacionSemana(a.zonaRef, t));

            misTareas.forEach(a => {
                // Si todos los responsables de esta zona concreta están de vacaciones, queda en blanco sin necesitar sustituto
                const respZona = a.responsables || [];
                if (respZona.length > 0 && respZona.every(p => ausentesSem.has(p))) return;

                // Buscamos el primer turno de otro compañero en esta misma zona a partir de la semana siguiente a volver de vacaciones
                const siguiente = buscarSiguienteTurnoSustituto(a.idZona, sumarDiasCalendario(tsFin, 7), slotsUsados, 30);

                if (siguiente) {
                    cambios.push({
                        idZona: a.idZona,
                        nombreZona: a.nombre_zona,
                        tsOrigen: t,
                        claveOrigen,
                        tsDestino: siguiente.tsDestino,
                        claveDestino: siguiente.claveDestino,
                        sustituto: siguiente.sustituto
                    });
                } else {
                    sinSustituto.push({ nombreZona: a.nombre_zona, tsOrigen: t });
                }
            });
        }

        t = sumarDiasCalendario(t, 7);
    }

    return { error: null, cambios, sinSustituto, semanas: semanasSeleccionadas };
}

let semanasVacacionesPendientes = [];

function actualizarPreviewVacaciones() {
    const inpDesde = document.getElementById('vacacionesDesde');
    const inpHasta = document.getElementById('vacacionesHasta');
    const preview = document.getElementById('vacacionesResumenPreview');
    const btnConf = document.getElementById('btnConfirmarVacaciones');
    if (!inpDesde || !inpHasta || !preview || !btnConf) return;

    const plan = calcularPlanVacaciones(inpDesde.value, inpHasta.value);
    cambiosVacacionesPendientes = plan.cambios || [];
    semanasVacacionesPendientes = plan.semanas || [];

    if (plan.error) {
        preview.innerHTML = `<span style="color:var(--arcade-orange);">⚠️ ${escapeHtml(plan.error)}</span>`;
        btnConf.disabled = true;
        return;
    }

    const semanasVaciasNuevas = semanasVacacionesPendientes.filter(claveSem => {
        const aus = obtenerUsuariosDeVacacionesEnSemana(claveSem);
        aus.add(nombreUsuario);
        return participantesGrupo.length > 0 && participantesGrupo.every(p => aus.has(p));
    });

    if (plan.cambios.length === 0 && plan.sinSustituto.length === 0) {
        if (semanasVaciasNuevas.length > 0) {
            preview.innerHTML = `<span style="color:var(--border-highlight);">🏖️ Como nadie estará en el piso esas semanas, quedarán <b>en blanco sin limpieza</b> automáticamente.</span>`;
        } else {
            preview.innerHTML = `<span style="color:var(--arcade-green);">✅ No tienes tareas pendientes en esas semanas, pero puedes guardar igualmente tus vacaciones para que la app sepa que no estás.</span>`;
        }
        btnConf.disabled = semanasVacacionesPendientes.length === 0;
        return;
    }

    let html = '';
    if (semanasVaciasNuevas.length > 0) {
        html += `<div style="color:var(--border-highlight); font-weight:700; margin-bottom:8px;">🏖️ ${semanasVaciasNuevas.length} semana${semanasVaciasNuevas.length > 1 ? 's' : ''} quedará${semanasVaciasNuevas.length > 1 ? 'n' : ''} en blanco (piso vacío).</div>`;
    }
    if (plan.cambios.length > 0) {
        html += `<div style="color:var(--arcade-yellow); font-weight:700; margin-bottom:6px;">📋 Se reubicarán ${plan.cambios.length} tarea${plan.cambios.length > 1 ? 's' : ''}:</div>`;
        plan.cambios.forEach(c => {
            html += `
                <div style="border-left: 3px solid var(--border-highlight); padding-left: 8px; margin-bottom: 8px;">
                    <div><b>${escapeHtml(c.nombreZona)}</b> (${formatearRangoSemana(c.tsOrigen)})</div>
                    <div style="color:var(--text-muted); font-size:0.92em;">
                        ➔ Limpia <b style="color:${getColor(c.sustituto)};">${getAvatar(c.sustituto)} ${escapeHtml(c.sustituto)}</b> · Tú la harás el <b>${formatearRangoSemana(c.tsDestino)}</b>
                    </div>
                </div>`;
        });
    }
    if (plan.sinSustituto.length > 0) {
        html += `<div style="color:var(--arcade-orange); margin-top:6px;">⚠️ Sin sustituto disponible para: ${plan.sinSustituto.map(s => `${escapeHtml(s.nombreZona)} (${formatearRangoSemana(s.tsOrigen)})`).join(', ')}.</div>`;
    }

    preview.innerHTML = html;
    btnConf.disabled = semanasVacacionesPendientes.length === 0;
}

function obtenerVacacionesActivasUsuario() {
    const mapa = datosGrupoCache.vacaciones_activas || {};
    const vac = mapa[nombreUsuario];
    if (!vac) return null;
    const claveHoy = formatearClaveSemana(new Date());
    const cambiosVigentes = Array.isArray(vac.cambios) && vac.cambios.some(c => (c.claveOrigen >= claveHoy || c.claveDestino >= claveHoy));
    const semanasVigentes = Array.isArray(vac.semanas) && vac.semanas.some(s => s >= claveHoy);
    return (cambiosVigentes || semanasVigentes) ? vac : null;
}

function actualizarEstadoBotonVacaciones() {
    const btn = document.getElementById('btnAbrirVacaciones');
    if (!btn) return;
    const vac = obtenerVacacionesActivasUsuario();
    if (vac) {
        const num = (vac.cambios && vac.cambios.length > 0) ? vac.cambios.length : (vac.semanas ? vac.semanas.length : 1);
        btn.innerText = `🏖️ VACACIONES ACTIVAS (${num})`;
        btn.style.borderColor = 'var(--arcade-yellow)';
        btn.style.color = 'var(--arcade-yellow)';
    } else {
        btn.innerText = '🏖️ MODO VACACIONES';
        btn.style.borderColor = '';
        btn.style.color = '';
    }
}

function renderBannerVacacionesActivasEnModal() {
    const box = document.getElementById('vacacionesActivasBox');
    const det = document.getElementById('vacacionesActivasDetalle');
    if (!box || !det) return;

    const vac = obtenerVacacionesActivasUsuario();
    if (!vac) {
        box.classList.add('hidden');
        det.innerHTML = '';
        return;
    }

    const numCambios = Array.isArray(vac.cambios) ? vac.cambios.length : 0;
    let html = numCambios > 0
        ? `<div style="margin-bottom:6px; color:var(--text-main);">Tienes <b>${numCambios}</b> tarea${numCambios > 1 ? 's' : ''} reubicada${numCambios > 1 ? 's' : ''} (${escapeHtml(vac.desde || '')} a ${escapeHtml(vac.hasta || '')}):</div>`
        : `<div style="margin-bottom:6px; color:var(--text-main);">Tienes vacaciones registradas del <b>${escapeHtml(vac.desde || '')}</b> al <b>${escapeHtml(vac.hasta || '')}</b>.</div>`;
    (vac.cambios || []).forEach(c => {
        html += `<div style="color:var(--text-muted); font-size:0.92em;">• <b>${escapeHtml(c.nombreZona)}</b>: ${formatearRangoSemana(c.tsOrigen)} ⇄ ${formatearRangoSemana(c.tsDestino)} (<span style="color:${getColor(c.sustituto)};">${escapeHtml(c.sustituto)}</span>)</div>`;
    });
    det.innerHTML = html;
    box.classList.remove('hidden');
}

document.getElementById('btnAbrirVacaciones').addEventListener('click', async () => {
    if (zonasLimpiezaCache.length === 0) {
        return await window.mostrarAlerta("Sin tareas", "Primero debéis crear al menos una zona de limpieza.");
    }
    window.playRetroSound('blip');
    const hoy = new Date();
    const enUnaSemana = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 6);
    const inpDesde = document.getElementById('vacacionesDesde');
    const inpHasta = document.getElementById('vacacionesHasta');
    const minStr = formatearFechaInputLocal(new Date(obtenerLunes(hoy)));
    inpDesde.min = minStr;
    inpHasta.min = minStr;
    inpDesde.value = formatearFechaInputLocal(hoy);
    inpHasta.value = formatearFechaInputLocal(enUnaSemana);

    renderBannerVacacionesActivasEnModal();
    actualizarPreviewVacaciones();
    abrirOverlayConHistorial('modalVacacionesOverlay');
});

document.getElementById('btnCerrarVacaciones').addEventListener('click', () => {
    window.playRetroSound('blip');
    cerrarOverlayConHistorial('modalVacacionesOverlay');
});

document.getElementById('vacacionesDesde').addEventListener('change', actualizarPreviewVacaciones);
document.getElementById('vacacionesHasta').addEventListener('change', actualizarPreviewVacaciones);

document.getElementById('btnDeshacerVacaciones').addEventListener('click', async () => {
    const vac = obtenerVacacionesActivasUsuario();
    if (!vac) return;

    const numCambios = Array.isArray(vac.cambios) ? vac.cambios.length : 0;
    const textoConfirm = numCambios > 0
        ? `¿Seguro que quieres deshacer tus vacaciones y restaurar las ${numCambios} tarea${numCambios > 1 ? 's' : ''} a su estado original?`
        : `¿Seguro que quieres quitar tus vacaciones registradas?`;

    const seguro = await window.mostrarConfirmacion("↩️ Deshacer Vacaciones", textoConfirm);
    if (!seguro) return;

    const btn = document.getElementById('btnDeshacerVacaciones');
    btn.disabled = true;
    btn.innerText = "DESHACIENDO...";

    try {
        const updatesPorZona = {};
        let revertidas = 0;
        let omitidasConfirmadas = 0;

        (vac.cambios || []).forEach(c => {
            const zObj = zonasLimpiezaCache.find(z => z.id === c.idZona);
            if (!zObj) return;

            const yaHechaOrigen = !!obtenerConfirmacionSemana(zObj, c.tsOrigen);
            const yaHechaDestino = !!obtenerConfirmacionSemana(zObj, c.tsDestino);
            if (yaHechaOrigen || yaHechaDestino) {
                omitidasConfirmadas++;
                return;
            }

            if (!updatesPorZona[c.idZona]) updatesPorZona[c.idZona] = {};
            updatesPorZona[c.idZona][`permutas_semana.${c.claveOrigen}`] = c.prevOrigen ? c.prevOrigen : deleteField();
            updatesPorZona[c.idZona][`permutas_semana.${c.claveDestino}`] = c.prevDestino ? c.prevDestino : deleteField();
            revertidas++;
        });

        const operaciones = Object.keys(updatesPorZona).map(idZona => ({
            type: 'update',
            ref: doc(db, "grupos", idPisoActual, "zonas_limpieza", idZona),
            data: updatesPorZona[idZona]
        }));

        operaciones.push({
            type: 'update',
            ref: doc(db, "grupos", idPisoActual),
            data: { [`vacaciones_activas.${nombreUsuario}`]: deleteField() }
        });

        await ejecutarBatchSeguro(operaciones);
        window.playRetroSound('hit');

        await registrarActividad(
            `↩️ **${nombreUsuario}** deshizo su Modo Vacaciones y restauró ${revertidas} turno${revertidas !== 1 ? 's' : ''} original${revertidas !== 1 ? 'es' : ''}.`,
            "↩️"
        );

        cerrarOverlayConHistorial('modalVacacionesOverlay');

        const msgExtra = omitidasConfirmadas > 0
            ? `\n\n(${omitidasConfirmadas} tarea${omitidasConfirmadas > 1 ? 's' : ''} no se revirtió porque ya estaba confirmada como limpia.)`
            : '';
        await window.mostrarAlerta("Vacaciones deshechas", `Se han restaurado tus turnos originales (${revertidas} tarea${revertidas !== 1 ? 's' : ''}).${msgExtra}`);
    } catch (e) {
        console.error(e);
        await window.mostrarAlerta("Error", "No se pudieron deshacer las vacaciones.");
    } finally {
        btn.disabled = false;
        btn.innerText = "↩️ DESHACER MIS VACACIONES";
    }
});

document.getElementById('btnConfirmarVacaciones').addEventListener('click', async () => {
    if (!semanasVacacionesPendientes || semanasVacacionesPendientes.length === 0) return;

    const btn = document.getElementById('btnConfirmarVacaciones');
    btn.disabled = true;
    btn.innerText = "APLICANDO...";

    try {
        const updatesPorZona = {};
        const clavesAfectadas = new Set();
        const cambiosGuardados = [];

        (cambiosVacacionesPendientes || []).forEach(c => {
            const zObj = zonasLimpiezaCache.find(z => z.id === c.idZona);
            const prevOrigen = zObj ? (obtenerPermutaAisladaSemana(zObj, c.tsOrigen) || null) : null;
            const prevDestino = zObj ? (obtenerPermutaAisladaSemana(zObj, c.tsDestino) || null) : null;

            if (!updatesPorZona[c.idZona]) updatesPorZona[c.idZona] = {};
            updatesPorZona[c.idZona][`permutas_semana.${c.claveOrigen}`] = c.sustituto;
            updatesPorZona[c.idZona][`permutas_semana.${c.claveDestino}`] = nombreUsuario;
            clavesAfectadas.add(`${c.idZona}|${c.claveOrigen}`);
            clavesAfectadas.add(`${c.idZona}|${c.claveDestino}`);

            cambiosGuardados.push({
                ...c,
                prevOrigen,
                prevDestino
            });
        });

        const operaciones = Object.keys(updatesPorZona).map(idZona => ({
            type: 'update',
            ref: doc(db, "grupos", idPisoActual, "zonas_limpieza", idZona),
            data: updatesPorZona[idZona]
        }));

        // Guardamos el registro de vacaciones activas (semanas + cambios) para detectar piso vacío y poder deshacerlas con 1 clic
        const prevVac = obtenerVacacionesActivasUsuario();
        const cambiosAcumulados = prevVac && Array.isArray(prevVac.cambios) ? [...prevVac.cambios, ...cambiosGuardados] : cambiosGuardados;
        const semanasAcumuladas = Array.from(new Set([
            ...(prevVac && Array.isArray(prevVac.semanas) ? prevVac.semanas : []),
            ...semanasVacacionesPendientes
        ])).sort();
        operaciones.push({
            type: 'update',
            ref: doc(db, "grupos", idPisoActual),
            data: {
                [`vacaciones_activas.${nombreUsuario}`]: {
                    desde: document.getElementById('vacacionesDesde').value,
                    hasta: document.getElementById('vacacionesHasta').value,
                    fecha: Date.now(),
                    semanas: semanasAcumuladas,
                    cambios: cambiosAcumulados
                }
            }
        });

        agregarBorradoSolicitudesConflictivas(operaciones, clavesAfectadas);

        await ejecutarBatchSeguro(operaciones);
        window.playRetroSound('powerup');

        if (cambiosGuardados.length > 0) {
            const resumenTexto = cambiosGuardados
                .map(c => `"${c.nombreZona}" (${formatearRangoSemana(c.tsOrigen)} ⇄ ${formatearRangoSemana(c.tsDestino)} con **${c.sustituto}**)`)
                .join(', ');

            await registrarActividad(
                `🏖️ **${nombreUsuario}** activó Modo Vacaciones y reubicó ${cambiosGuardados.length} tarea${cambiosGuardados.length > 1 ? 's' : ''}: ${resumenTexto}.`,
                "🏖️"
            );
        } else {
            await registrarActividad(
                `🏖️ **${nombreUsuario}** registró sus vacaciones (${document.getElementById('vacacionesDesde').value} a ${document.getElementById('vacacionesHasta').value}).`,
                "🏖️"
            );
        }

        cerrarOverlayConHistorial('modalVacacionesOverlay');
        const msgAlerta = cambiosGuardados.length > 0
            ? `Se han reubicado tus ${cambiosGuardados.length} tarea${cambiosGuardados.length > 1 ? 's' : ''} automáticamente para después de tu vuelta. Puedes deshacerlo en cualquier momento desde el mismo botón.`
            : `Tus vacaciones han quedado registradas. Si ningún compañero está en el piso esas semanas, quedarán automáticamente en blanco sin limpieza.`;
        await window.mostrarAlerta("¡Vacaciones aplicadas!", msgAlerta);
    } catch (e) {
        console.error(e);
        await window.mostrarAlerta("Error", "No se pudieron aplicar los cambios de vacaciones.");
    } finally {
        btn.disabled = false;
        btn.innerText = "APLICAR VACACIONES";
    }
});

document.getElementById('btnSwapMesAnt').addEventListener('click', () => {
    window.playRetroSound('blip');
    swapState.fechaMes = new Date(swapState.fechaMes.getFullYear(), swapState.fechaMes.getMonth() - 1, 1);
    renderCalendarioAsistenteSwap();
});

document.getElementById('btnSwapMesSig').addEventListener('click', () => {
    window.playRetroSound('blip');
    swapState.fechaMes = new Date(swapState.fechaMes.getFullYear(), swapState.fechaMes.getMonth() + 1, 1);
    renderCalendarioAsistenteSwap();
});

function renderCalendarioAsistenteSwap() {
    const mes = swapState.fechaMes.getMonth();
    const anio = swapState.fechaMes.getFullYear();
    document.getElementById('textoSwapMesAnio').innerText = `${NOMBRES_MESES[mes]} ${anio}`;

    const gridEl = document.getElementById('swapGridSemanas');
    gridEl.innerHTML = construirHTMLCalendarioVisual(anio, mes, {
        interactivo: true,
        tsSemanaBloqueada: swapState.paso === 3 ? swapState.tsSemanaOrigen : null,
        tsSemanaSeleccionada: swapState.paso === 1 ? swapState.tsSemanaOrigen : swapState.tsSemanaDestino
    });
}

function renderPasoAsistenteSwap() {
    const ind = document.getElementById('swapPasoIndicador');
    const inst = document.getElementById('swapInstruccionTexto');
    const calBox = document.getElementById('swapCalendarioBox');
    const selBox = document.getElementById('swapSelectorBox');
    const btnAtras = document.getElementById('btnSwapAtras');
    const btnConf = document.getElementById('btnSwapConfirmarPaso');
    const resumenEl = document.getElementById('swapResumenSeleccionPrevia');
    const labelSel = document.getElementById('swapLabelSelect');
    const selectEl = document.getElementById('swapSelectTarea');

    ind.innerText = `PASO ${swapState.paso} DE 4`;

    if (swapState.paso === 1) {
        inst.innerText = "1º. Toca en el calendario la semana donde tienes la tarea que quieres cambiar:";
        calBox.classList.remove('hidden');
        selBox.classList.add('hidden');
        btnAtras.classList.add('hidden');
        btnConf.classList.add('hidden');
        renderCalendarioAsistenteSwap();
    } else if (swapState.paso === 2) {
        inst.innerText = "2º. Elige qué tarea tuya de esa semana quieres intercambiar:";
        calBox.classList.add('hidden');
        selBox.classList.remove('hidden');
        btnAtras.classList.remove('hidden');
        btnConf.classList.remove('hidden');
        btnConf.innerText = "CONFIRMAR SELECCIÓN";

        resumenEl.innerHTML = `📅 <b>Tu semana elegida:</b> ${formatearRangoSemana(swapState.tsSemanaOrigen)}`;
        labelSel.innerText = "Tus tareas asignadas en esa semana:";

        const misTareas = calcularAsignacionesParaSemana(new Date(swapState.tsSemanaOrigen))
            .filter(a => a.leTocaA === nombreUsuario && !obtenerConfirmacionSemana(a.zonaRef, swapState.tsSemanaOrigen));

        let htmlOpts = '';
        misTareas.forEach(t => {
            htmlOpts += `<option value="${escapeHtml(t.idZona)}">${escapeHtml(t.nombre_zona)}</option>`;
        });
        selectEl.innerHTML = htmlOpts;
    } else if (swapState.paso === 3) {
        inst.innerText = "3º. Ahora toca en el calendario la semana por la que te quieres cambiar (tu semana original sale en gris):";
        calBox.classList.remove('hidden');
        selBox.classList.add('hidden');
        btnAtras.classList.remove('hidden');
        btnConf.classList.add('hidden');
        renderCalendarioAsistenteSwap();
    } else if (swapState.paso === 4) {
        inst.innerText = "4º. Elige por qué tarea y compañero de esa semana quieres intercambiar la tuya:";
        calBox.classList.add('hidden');
        selBox.classList.remove('hidden');
        btnAtras.classList.remove('hidden');
        btnConf.classList.remove('hidden');
        btnConf.innerText = "ENVIAR SOLICITUD";

        resumenEl.innerHTML = `
            <div>📤 <b>Cedes:</b> ${escapeHtml(swapState.nombreZonaOrigen)} (${formatearRangoSemana(swapState.tsSemanaOrigen)})</div>
            <div style="margin-top:4px;">📥 <b>Semana destino:</b> ${formatearRangoSemana(swapState.tsSemanaDestino)}</div>
        `;
        labelSel.innerText = "Tareas de tus compañeros en esa semana:";

        const tareasCompis = calcularAsignacionesParaSemana(new Date(swapState.tsSemanaDestino))
            .filter(a => a.leTocaA !== nombreUsuario && !obtenerConfirmacionSemana(a.zonaRef, swapState.tsSemanaDestino));

        let htmlOpts = '';
        tareasCompis.forEach(t => {
            htmlOpts += `<option value="${escapeHtml(t.idZona)}" data-compi="${escapeHtml(t.leTocaA)}" data-zona="${escapeHtml(t.nombre_zona)}">${escapeHtml(t.nombre_zona)} — ${getAvatar(t.leTocaA)} ${escapeHtml(t.leTocaA)}</option>`;
        });
        selectEl.innerHTML = htmlOpts;
    }
}

window.seleccionarSemanaSwap = async function(tsLunes) {
    window.playRetroSound('blip');
    const tsHoy = obtenerLunes(new Date());
    if (tsLunes < tsHoy) {
        return await window.mostrarAlerta("Semana pasada", "Solo puedes intercambiar tareas de esta semana o semanas futuras.");
    }
    if (swapState.paso === 1) {
        const misTareas = calcularAsignacionesParaSemana(new Date(tsLunes))
            .filter(a => a.leTocaA === nombreUsuario && !obtenerConfirmacionSemana(a.zonaRef, tsLunes));

        if (misTareas.length === 0) {
            return await window.mostrarAlerta("Sin tareas disponibles", "En la semana seleccionada no tienes ninguna tarea pendiente de limpieza asignada.");
        }
        swapState.tsSemanaOrigen = tsLunes;
        swapState.paso = 2;
        renderPasoAsistenteSwap();
    } else if (swapState.paso === 3) {
        if (tsLunes === swapState.tsSemanaOrigen) return;
        const tareasCompis = calcularAsignacionesParaSemana(new Date(tsLunes))
            .filter(a => a.leTocaA !== nombreUsuario && !obtenerConfirmacionSemana(a.zonaRef, tsLunes));

        if (tareasCompis.length === 0) {
            return await window.mostrarAlerta("Sin compañeros disponibles", "En esa semana no hay tareas pendientes asignadas a otros compañeros.");
        }
        swapState.tsSemanaDestino = tsLunes;
        swapState.paso = 4;
        renderPasoAsistenteSwap();
    }
};

document.getElementById('btnSwapAtras').addEventListener('click', () => {
    window.playRetroSound('blip');
    if (swapState.paso > 1) {
        swapState.paso -= 1;
        renderPasoAsistenteSwap();
    }
});

document.getElementById('btnSwapConfirmarPaso').addEventListener('click', async () => {
    const selectEl = document.getElementById('swapSelectTarea');
    if (!selectEl.value) return;

    if (swapState.paso === 2) {
        window.playRetroSound('blip');
        const idZ = selectEl.value;
        const zObj = zonasLimpiezaCache.find(z => z.id === idZ);
        swapState.idZonaOrigen = idZ;
        swapState.nombreZonaOrigen = zObj ? zObj.nombre_zona : "Tarea";
        swapState.paso = 3;
        renderPasoAsistenteSwap();
    } else if (swapState.paso === 4) {
        const optSel = selectEl.options[selectEl.selectedIndex];
        swapState.idZonaDestino = selectEl.value;
        swapState.destinatario = optSel ? optSel.getAttribute('data-compi') : '';
        swapState.nombreZonaDestino = optSel ? optSel.getAttribute('data-zona') : 'Tarea';

        const btn = document.getElementById('btnSwapConfirmarPaso');
        btn.disabled = true;
        btn.innerText = "ENVIANDO...";

        try {
            await addDoc(collection(db, "grupos", idPisoActual, "solicitudes_intercambio"), {
                solicitante: nombreUsuario,
                destinatario: swapState.destinatario,
                idZonaOrigen: swapState.idZonaOrigen,
                nombreZonaOrigen: swapState.nombreZonaOrigen,
                tsSemanaOrigen: swapState.tsSemanaOrigen,
                idZonaDestino: swapState.idZonaDestino,
                nombreZonaDestino: swapState.nombreZonaDestino,
                tsSemanaDestino: swapState.tsSemanaDestino,
                estado: 'pendiente',
                fecha: Date.now()
            });

            window.playRetroSound('powerup');
            await registrarActividad(
                `🔄 **${nombreUsuario}** solicitó intercambiar "${swapState.nombreZonaOrigen}" (${formatearRangoSemana(swapState.tsSemanaOrigen)}) con **${swapState.destinatario}** por "${swapState.nombreZonaDestino}" (${formatearRangoSemana(swapState.tsSemanaDestino)}).`,
                "🔄"
            );

            cerrarOverlayConHistorial('modalIntercambioOverlay');
            await window.mostrarAlerta("Solicitud enviada", `Se ha enviado la propuesta a ${swapState.destinatario}. Podrá aceptarla o rechazarla desde el icono de la campana (🔔).`);
        } catch (e) {
            console.error(e);
            await window.mostrarAlerta("Error", "No se pudo enviar la solicitud de intercambio.");
        } finally {
            btn.disabled = false;
        }
    }
});

// --- BUZÓN DE SOLICITUDES DE INTERCAMBIO (EN LA CAMPANA 🔔) ---
function cargarSolicitudesIntercambio() {
    if (unsubSolicitudes) unsubSolicitudes();
    const q = query(collection(db, "grupos", idPisoActual, "solicitudes_intercambio"), orderBy("fecha", "desc"));

    unsubSolicitudes = onSnapshot(q, (snap) => {
        solicitudesIntercambioCache = [];
        snap.forEach(d => {
            const data = d.data();
            data.id = d.id;
            solicitudesIntercambioCache.push(data);
        });
        verificarBadgeHistorial();
        if (!document.getElementById('vistaHistorial').classList.contains('hidden') &&
            !document.getElementById('seccionBuzonSolicitudes').classList.contains('hidden')) {
            renderBuzonSolicitudes();
        }
    });
}

function renderBuzonSolicitudes() {
    const cont = document.getElementById('listaSolicitudesIntercambio');
    if (!cont) return;

    const pendientes = solicitudesIntercambioCache.filter(s => s.estado === 'pendiente');
    if (pendientes.length === 0) {
        cont.innerHTML = '<div class="card"><p style="color:var(--text-muted); text-align:center; margin: 8px 0;">No hay solicitudes de intercambio pendientes.</p></div>';
        return;
    }

    let html = '';
    pendientes.forEach(sol => {
        const esParaMi = sol.destinatario === nombreUsuario;
        const esMia = sol.solicitante === nombreUsuario;
        const tsOrigen = obtenerLunes(sol.tsSemanaOrigen);
        const tsDestino = obtenerLunes(sol.tsSemanaDestino);
        const dMesOrigen = new Date(tsOrigen);
        const dMesDestino = new Date(tsDestino);

        const resaltes = {};
        const claveOrigenPreview = formatearClaveSemana(tsOrigen);
        const claveDestinoPreview = formatearClaveSemana(tsDestino);
        resaltes[claveOrigenPreview] = [
            {
                zona: escapeHtml(sol.nombreZonaOrigen),
                usuario: `➔ ${getAvatar(sol.destinatario)} ${escapeHtml(sol.destinatario)}`,
                color: getColor(sol.destinatario)
            }
        ];
        resaltes[claveDestinoPreview] = [
            {
                zona: escapeHtml(sol.nombreZonaDestino),
                usuario: `➔ ${getAvatar(sol.solicitante)} ${escapeHtml(sol.solicitante)}`,
                color: getColor(sol.solicitante)
            }
        ];

        const mismoMes = dMesOrigen.getFullYear() === dMesDestino.getFullYear() && dMesOrigen.getMonth() === dMesDestino.getMonth();
        let calHTML = construirHTMLCalendarioVisual(dMesOrigen.getFullYear(), dMesOrigen.getMonth(), {
            interactivo: false,
            resaltesIntercambio: resaltes
        });
        let tituloPreview = NOMBRES_MESES[dMesOrigen.getMonth()];

        if (!mismoMes) {
            tituloPreview = `${NOMBRES_MESES[dMesOrigen.getMonth()]} y ${NOMBRES_MESES[dMesDestino.getMonth()]}`;
            calHTML += `
                <div style="font-size:0.72em; color:var(--arcade-yellow); margin:8px 0 4px 0; font-weight:700;">
                    📅 ${NOMBRES_MESES[dMesDestino.getMonth()]} ${dMesDestino.getFullYear()}:
                </div>` +
                construirHTMLCalendarioVisual(dMesDestino.getFullYear(), dMesDestino.getMonth(), {
                    interactivo: false,
                    resaltesIntercambio: resaltes
                });
        }

        let botonesAccion = '';
        if (esParaMi) {
            botonesAccion = `
                <div style="display:flex; gap:8px; margin-top:12px;">
                    <button type="button" style="margin:0; flex:1; background:var(--arcade-green); color:#000;" onclick="responderSolicitudIntercambio('${escapeJsAttr(sol.id)}', true)">✅ ACEPTAR</button>
                    <button type="button" class="btn-rojo-arcade" style="margin:0; flex:1;" onclick="responderSolicitudIntercambio('${escapeJsAttr(sol.id)}', false)">❌ RECHAZAR</button>
                </div>`;
        } else if (esMia) {
            botonesAccion = `
                <div style="margin-top:10px;">
                    <button type="button" class="btn-secundario" style="margin:0; padding:8px; font-size:8.5px;" onclick="responderSolicitudIntercambio('${escapeJsAttr(sol.id)}', false, true)">🗑️ CANCELAR MI SOLICITUD</button>
                </div>`;
        } else {
            botonesAccion = `<p style="font-size:0.78em; color:var(--text-muted); text-align:center; margin:8px 0 0 0;">Esperando respuesta de ${escapeHtml(sol.destinatario)}...</p>`;
        }

        html += `
            <div class="card" style="border-color: ${esParaMi ? 'var(--arcade-yellow)' : 'var(--border-color)'};">
                <div style="font-family:var(--font-pixel); font-size:0.62em; color:var(--arcade-yellow); margin-bottom:8px;">
                    ${esParaMi ? '📥 SOLICITUD PARA TI' : '📤 PROPUESTA EN CURSO'}
                </div>
                <div style="font-size:0.92em; line-height:1.4; margin-bottom:10px;">
                    <b style="color:${getColor(sol.solicitante)};">${getAvatar(sol.solicitante)} ${escapeHtml(sol.solicitante)}</b> propone cambiar su turno de 
                    <b>${escapeHtml(sol.nombreZonaOrigen)}</b> (${formatearRangoSemana(tsOrigen)}) por el turno de 
                    <b>${escapeHtml(sol.nombreZonaDestino)}</b> (${formatearRangoSemana(tsDestino)}) de 
                    <b style="color:${getColor(sol.destinatario)};">${getAvatar(sol.destinatario)} ${escapeHtml(sol.destinatario)}</b>.
                </div>
                <div style="font-size:0.75em; color:var(--border-highlight); margin-bottom:6px; font-weight:700;">
                    📅 Vista previa de los cambios sugeridos (${tituloPreview}):
                </div>
                ${calHTML}
                ${botonesAccion}
            </div>
        `;
    });

    cont.innerHTML = html;
}

window.responderSolicitudIntercambio = async function(idSolicitud, aceptar, esCancelacion = false) {
    const sol = solicitudesIntercambioCache.find(s => s.id === idSolicitud);
    if (!sol) return;

    try {
        if (aceptar) {
            const tsHoy = obtenerLunes(new Date());
            const tsOrigen = obtenerLunes(sol.tsSemanaOrigen);
            const tsDestino = obtenerLunes(sol.tsSemanaDestino);

            if (tsOrigen < tsHoy || tsDestino < tsHoy) {
                await deleteDoc(doc(db, "grupos", idPisoActual, "solicitudes_intercambio", sol.id));
                return await window.mostrarAlerta("Solicitud caducada", "Una de las semanas del intercambio ya ha pasado. Se ha eliminado la solicitud.");
            }

            const asigsOrigen = calcularAsignacionesParaSemana(new Date(tsOrigen));
            const asigsDestino = calcularAsignacionesParaSemana(new Date(tsDestino));
            const aOri = asigsOrigen.find(a => a.idZona === sol.idZonaOrigen);
            const aDest = asigsDestino.find(a => a.idZona === sol.idZonaDestino);

            if (!aOri || !aDest || aOri.leTocaA !== sol.solicitante || aDest.leTocaA !== sol.destinatario) {
                await deleteDoc(doc(db, "grupos", idPisoActual, "solicitudes_intercambio", sol.id));
                return await window.mostrarAlerta("Turnos modificados", "Los turnos de esas semanas cambiaron desde que se envió la solicitud. Se ha cancelado automáticamente.");
            }

            if (obtenerConfirmacionSemana(aOri.zonaRef, tsOrigen) || obtenerConfirmacionSemana(aDest.zonaRef, tsDestino)) {
                await deleteDoc(doc(db, "grupos", idPisoActual, "solicitudes_intercambio", sol.id));
                return await window.mostrarAlerta("Tarea ya completada", "Una de las tareas ya ha sido marcada como completada y no se puede intercambiar.");
            }

            const claveOrigen = formatearClaveSemana(tsOrigen);
            const claveDestino = formatearClaveSemana(tsDestino);
            const operaciones = [];

            const refOrigen = doc(db, "grupos", idPisoActual, "zonas_limpieza", sol.idZonaOrigen);
            const refDestino = doc(db, "grupos", idPisoActual, "zonas_limpieza", sol.idZonaDestino);

            if (sol.idZonaOrigen === sol.idZonaDestino) {
                operaciones.push({
                    type: 'update',
                    ref: refOrigen,
                    data: {
                        [`permutas_semana.${claveOrigen}`]: sol.destinatario,
                        [`permutas_semana.${claveDestino}`]: sol.solicitante
                    }
                });
            } else {
                operaciones.push({
                    type: 'update',
                    ref: refOrigen,
                    data: { [`permutas_semana.${claveOrigen}`]: sol.destinatario }
                });
                operaciones.push({
                    type: 'update',
                    ref: refDestino,
                    data: { [`permutas_semana.${claveDestino}`]: sol.solicitante }
                });
            }

            // Borramos esta solicitud y cualquier otra pendiente que choque con alguno de estos dos turnos
            operaciones.push({
                type: 'delete',
                ref: doc(db, "grupos", idPisoActual, "solicitudes_intercambio", sol.id)
            });

            agregarBorradoSolicitudesConflictivas(
                operaciones,
                new Set([`${sol.idZonaOrigen}|${claveOrigen}`, `${sol.idZonaDestino}|${claveDestino}`]),
                sol.id
            );

            await ejecutarBatchSeguro(operaciones);
            window.playRetroSound('powerup');
            await registrarActividad(
                `🤝 **${sol.destinatario}** aceptó el intercambio con **${sol.solicitante}**: "${sol.nombreZonaOrigen}" (${formatearRangoSemana(tsOrigen)}) ⇄ "${sol.nombreZonaDestino}" (${formatearRangoSemana(tsDestino)}).`,
                "✅"
            );
            await window.mostrarAlerta("¡Intercambio completado!", "Se han actualizado los turnos de esas dos semanas sin alterar el resto del calendario.");
        } else {
            await deleteDoc(doc(db, "grupos", idPisoActual, "solicitudes_intercambio", sol.id));
            window.playRetroSound('hit');
            if (esCancelacion) {
                await registrarActividad(`**${nombreUsuario}** canceló su solicitud de intercambio de tareas.`, "🗑️");
            } else {
                await registrarActividad(`❌ **${nombreUsuario}** rechazó la solicitud de intercambio de **${sol.solicitante}**.`, "❌");
            }
        }
    } catch (e) {
        console.error(e);
        await window.mostrarAlerta("Error", "No se pudo procesar la solicitud.");
    }
};

// --- MÓDULO TABLÓN (INFO) ---
function cargarTablon(tablon) {
    document.getElementById('displayWifiNombre').innerText = tablon.wifi_nombre || "No configurado";
    document.getElementById('displayWifiPass').innerText = tablon.wifi_pass || "Sin contraseña";
    document.getElementById('displayIban').innerText = tablon.iban || "No configurado";
    document.getElementById('displayNotas').innerText = tablon.notas || "Sin notas adicionales.";
    
    document.getElementById('inputWifiNombre').value = tablon.wifi_nombre || "";
    document.getElementById('inputWifiPass').value = tablon.wifi_pass || "";
    document.getElementById('inputIban').value = tablon.iban || "";
    document.getElementById('inputNotasTablon').value = tablon.notas || "";
    
    const qrContainer = document.getElementById('contenedorQR'); const qrImg = document.getElementById('imgWifiQR');
    if (tablon.wifi_nombre && tablon.wifi_pass) {
        const wifiString = `WIFI:S:${tablon.wifi_nombre};T:WPA;P:${tablon.wifi_pass};;`;
        qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(wifiString)}`;
        qrContainer.classList.remove('hidden');
    } else { qrContainer.classList.add('hidden'); }

    const estadoIpEl = document.getElementById('estadoIpWifiTablon');
    const btnLimpiarIp = document.getElementById('btnLimpiarIpsWifi');
    const ips = obtenerListaIpsWifiPiso();
    if (estadoIpEl) {
        estadoIpEl.innerText = ips.length > 0
            ? `📡 Detección automática por Wi-Fi: Activa (${ips.length} IP${ips.length > 1 ? 's' : ''} registrada${ips.length > 1 ? 's' : ''}) ✅`
            : `📡 Detección automática por Wi-Fi: Sin configurar`;
    }
    if (btnLimpiarIp) {
        btnLimpiarIp.classList.toggle('hidden', ips.length === 0);
    }
}

// --- PRESENCIA EN EL PISO (100% AUTOMÁTICA POR IP PÚBLICA DEL WI-FI) ---
let ultimaComprobacionIpMs = 0;

function obtenerListaIpsWifiPiso() {
    const lista = Array.isArray(datosGrupoCache.ips_wifi_piso) ? [...datosGrupoCache.ips_wifi_piso] : [];
    if (datosGrupoCache.ip_wifi_piso && !lista.includes(datosGrupoCache.ip_wifi_piso)) {
        lista.push(datosGrupoCache.ip_wifi_piso);
    }
    return lista.filter(Boolean);
}

async function obtenerIpPublicaActual() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
        const res = await fetch('https://api.ipify.org?format=json', { signal: controller.signal, cache: 'no-store' });
        if (!res.ok) return null;
        const data = await res.json();
        return data && data.ip ? String(data.ip).trim() : null;
    } catch (e) {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function comprobarPresenciaPorIP(forzar = false) {
    const ipsPiso = obtenerListaIpsWifiPiso();
    if (!idPisoActual || !nombreUsuario || ipsPiso.length === 0) return null;
    const ahora = Date.now();
    if (!forzar && (ahora - ultimaComprobacionIpMs) < 180000) return null;

    ultimaComprobacionIpMs = ahora;
    const ipActual = await obtenerIpPublicaActual();
    if (!ipActual) return null;

    const nuevoEstado = ipsPiso.includes(ipActual) ? 'casa' : 'fuera';
    const estados = datosGrupoCache.estados_presencia || {};
    const miEstado = estados[nombreUsuario];

    if (!miEstado || miEstado.estado !== nuevoEstado) {
        try {
            await updateDoc(doc(db, "grupos", idPisoActual), {
                [`estados_presencia.${nombreUsuario}`]: {
                    estado: nuevoEstado,
                    actualizado: Date.now()
                }
            });
        } catch (e) {}
    }
    return nuevoEstado;
}

function formatearHaceTiempo(ts) {
    if (!ts) return 'Sin registros';
    const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    if (diffMin < 1) return 'Ahora mismo';
    if (diffMin < 60) return `Hace ${diffMin} min`;
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return `Hace ${diffH} h`;
    const diffD = Math.floor(diffH / 24);
    return `Hace ${diffD} día${diffD > 1 ? 's' : ''}`;
}

function renderBarraPresencia() {
    const cont = document.getElementById('listaPresenciaMaster');
    if (!cont) return;
    const ipsPiso = obtenerListaIpsWifiPiso();
    const estados = datosGrupoCache.estados_presencia || {};
    if (ipsPiso.length === 0 && Object.keys(estados).length === 0) {
        cont.innerHTML = '<p style="color:var(--text-muted); text-align:center; font-size:0.82em; margin:0;">Registra el Wi-Fi en 📌 Base Info o inicia el monitor del PC para ver la presencia automática.</p>';
        return;
    }

    let html = '';

    participantesGrupo.forEach(p => {
        const esYo = p === nombreUsuario;
        const info = estados[p];
        const tieneDato = !!(info && info.estado);
        const enCasa = tieneDato && info.estado === 'casa';
        const dotColor = !tieneDato ? '#555b7a' : (enCasa ? '#30d158' : '#86868b');
        const textoEst = !tieneDato ? 'Sin datos' : (enCasa ? '🏠 En casa' : '✈️ Fuera');
        const colorEst = !tieneDato ? 'var(--text-muted)' : (enCasa ? 'var(--arcade-green)' : 'var(--text-muted)');
        const hace = info && info.actualizado ? formatearHaceTiempo(info.actualizado) : 'Aún no ha abierto la app';

        html += `
            <div class="manual-split-row">
                <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                    <span class="presencia-dot" style="background:${dotColor};"></span>
                    <div>
                        <span style="color:${getColor(p)}; font-weight:700;">${getAvatar(p)} ${escapeHtml(p)}</span>
                        <small style="display:block; color:var(--text-muted); font-size:0.74em;">${hace}</small>
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap:6px;">
                    <span style="font-size:0.82em; font-weight:700; color:${colorEst};">${textoEst}</span>
                    ${esYo ? `<button type="button" class="btn-secundario" style="width:auto; margin:0; padding:5px 7px; font-size:9px;" title="Recomprobar mi Wi-Fi" onclick="refrescarMiPresenciaWifi()">🔄</button>` : ''}
                </div>
            </div>`;
    });

    cont.innerHTML = html;
}

window.refrescarMiPresenciaWifi = async function() {
    window.playRetroSound('blip');
    window.mostrarToast("Comprobando Wi-Fi del piso...", "📡");
    const est = await comprobarPresenciaPorIP(true);
    if (!est) {
        window.mostrarToast("No se pudo comprobar tu conexión", "⚠️");
        return;
    }
    window.mostrarToast(est === 'casa' ? "Conectado al Wi-Fi: En casa" : "Fuera del Wi-Fi del piso", est === 'casa' ? "🏠" : "✈️");
};

window.registrarWifiPisoActual = async function() {
    if (!idPisoActual) return;
    window.playRetroSound('blip');
    window.mostrarToast("Detectando IP del Wi-Fi actual...", "📶");
    const ip = await obtenerIpPublicaActual();
    if (!ip) {
        return await window.mostrarAlerta("Error de red", "No se pudo detectar la IP actual. Comprueba tu conexión a Internet.");
    }
    try {
        const actuales = obtenerListaIpsWifiPiso();
        const yaEstaba = actuales.includes(ip);
        const nuevasIps = yaEstaba ? actuales : [...actuales, ip];

        await updateDoc(doc(db, "grupos", idPisoActual), {
            ips_wifi_piso: nuevasIps,
            ip_wifi_piso: ip,
            [`estados_presencia.${nombreUsuario}`]: {
                estado: 'casa',
                actualizado: Date.now()
            }
        });
        ultimaComprobacionIpMs = Date.now();
        window.playRetroSound('powerup');
        window.mostrarToast(yaEstaba ? "Este Wi-Fi ya estaba registrado ✅" : `Wi-Fi registrado (${nuevasIps.length} IP${nuevasIps.length > 1 ? 's' : ''}) ✅`, "📡");
    } catch (e) {
        await window.mostrarAlerta("Error", "No se pudo guardar el Wi-Fi del piso.");
    }
};

document.getElementById('btnGuardarIpWifi').addEventListener('click', () => window.registrarWifiPisoActual());

document.getElementById('btnLimpiarIpsWifi').addEventListener('click', async () => {
    const seguro = await window.mostrarConfirmacion("Borrar Wi-Fis registrados", "¿Seguro que quieres borrar las IPs guardadas del Wi-Fi del piso? (Podrás volver a registrar el Wi-Fi actual en cualquier momento).");
    if (!seguro) return;
    try {
        await updateDoc(doc(db, "grupos", idPisoActual), {
            ips_wifi_piso: deleteField(),
            ip_wifi_piso: deleteField()
        });
        window.playRetroSound('hit');
        window.mostrarToast("Wi-Fis registrados eliminados", "🗑️");
    } catch (e) {
        await window.mostrarAlerta("Error", "No se pudieron borrar las IPs.");
    }
});

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && idPisoActual && nombreUsuario) {
        comprobarPresenciaPorIP(false);
    }
});

document.getElementById('btnEditarTablon').addEventListener('click', () => { window.playRetroSound('blip'); document.getElementById('tablonDisplay').classList.add('hidden'); document.getElementById('tablonForm').classList.remove('hidden'); });
document.getElementById('btnCancelarTablon').addEventListener('click', () => { window.playRetroSound('blip'); document.getElementById('tablonForm').classList.add('hidden'); document.getElementById('tablonDisplay').classList.remove('hidden'); });

document.getElementById('btnGuardarTablon').addEventListener('click', async () => {
    const nTablon = { wifi_nombre: document.getElementById('inputWifiNombre').value.trim(), wifi_pass: document.getElementById('inputWifiPass').value.trim(), iban: document.getElementById('inputIban').value.trim(), notas: document.getElementById('inputNotasTablon').value.trim() };
    try {
        document.getElementById('btnGuardarTablon').innerText = "GUARDANDO...";
        await updateDoc(doc(db, "grupos", idPisoActual), { tablon: nTablon });
        window.playRetroSound('blip');
        cargarTablon(nTablon); document.getElementById('btnCancelarTablon').click();
    } catch (e) { await window.mostrarAlerta("Error", "No se pudo guardar la Info."); } finally { document.getElementById('btnGuardarTablon').innerText = "GUARDAR"; }
});

document.getElementById('btnCopiarIban').addEventListener('click', async () => {
    const iban = document.getElementById('displayIban').innerText; if(iban === "No configurado") return;
    try { await navigator.clipboard.writeText(iban); window.playRetroSound('blip'); window.mostrarToast("IBAN copiado al portapapeles", "📋"); } catch (e) { await window.mostrarAlerta("Copia manual", iban); }
});

document.getElementById('btnCopiarWifi').addEventListener('click', async () => {
    const pass = document.getElementById('displayWifiPass').innerText; if(pass === "-" || pass === "Sin contraseña") return;
    try { await navigator.clipboard.writeText(pass); window.playRetroSound('blip'); window.mostrarToast("Contraseña Wi-Fi copiada", "📶"); } catch (e) { await window.mostrarAlerta("Contraseña", pass); }
});

// --- MÓDULO RANKING + NIVELES RPG CON DEBOUNCE ---
function programarRankingGlobal() {
    if (rankingDebounceTimer) clearTimeout(rankingDebounceTimer);
    rankingDebounceTimer = setTimeout(() => {
        generarRankingGlobal();
    }, 50);
}

function generarHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash) + str.charCodeAt(i);
        hash |= 0; 
    }
    return Math.abs(hash);
}

function generarRankingGlobal() {
    if (participantesGrupo.length === 0) return;
    const cont = document.getElementById('contenidoRanking');
    
    let stats = {};
    participantesGrupo.forEach(p => {
        stats[p] = {
            nombre: p,
            saldo: ultimosBalances[p] || 0,
            pagado: 0,
            numTickets: 0,
            numBizums: 0,
            gastoOcio: 0,
            gastoFacturas: 0,
            gastoPiso: 0,
            limpiezasATiempo: 0,
            limpiezasTarde: 0,
            strikes: ultimosStrikes[p] || 0,
            xp: 0,
            lvl: 1
        };
    });

    ultimosGastos.forEach(g => {
        if (esGastoBizum(g)) {
            if (stats[g.pagador]) stats[g.pagador].numBizums += 1;
            return;
        }
        if (stats[g.pagador]) {
            stats[g.pagador].pagado += g.importe;
            stats[g.pagador].numTickets += 1;
            let cat = g.categoria || "🏠 Piso";
            if (cat.includes("Ocio")) stats[g.pagador].gastoOcio += g.importe;
            else if (cat.includes("Facturas")) stats[g.pagador].gastoFacturas += g.importe;
            else stats[g.pagador].gastoPiso += g.importe;
        }
    });

    zonasLimpiezaCache.forEach(z => {
        let hechas = z.semanas_hechas || {};
        Object.values(hechas).forEach(val => {
            let strVal = String(val);
            if (strVal.includes('_Tarde')) {
                let nombre = strVal.replace('_Tarde', '');
                if (stats[nombre]) stats[nombre].limpiezasTarde += 1;
            } else if (stats[strVal]) {
                stats[strVal].limpiezasATiempo += 1;
            }
        });
    });

    Object.values(stats).forEach(u => {
        let xpBruto = (u.limpiezasATiempo * 50) + (u.limpiezasTarde * 15) + (u.numTickets * 15) + (u.numBizums * 20) - (u.strikes * 30);
        u.xp = Math.max(0, xpBruto);
        u.lvl = Math.floor(u.xp / 100) + 1;
    });

    let usuarios = Object.values(stats);
    let asignaciones = {};
    let yaAsignados = new Set();

    const asignarTitulo = (userObj, titulo, desc, color, emoji) => {
        asignaciones[userObj.nombre] = { nombre: userObj.nombre, titulo, desc, color, emoji };
        yaAsignados.add(userObj.nombre);
    };

    // 1. TÍTULOS POR DEUDAS Y SALDOS EXTREMOS
    let porSaldo = [...usuarios].sort((a, b) => b.saldo - a.saldo);
    let maxAcreedor = porSaldo.find(u => u.saldo > 0.5 && !yaAsignados.has(u.nombre));
    if (maxAcreedor) {
        if (maxAcreedor.saldo >= 40) {
            asignarTitulo(maxAcreedor, "El FMI del Piso", "Rescatando la economía de esta casa a golpe de talonario.", "#00e5ff", "🏦");
        } else {
            asignarTitulo(maxAcreedor, "El Sugar Daddy", "El banco central del piso. Todos le deben.", "#2ec4b6", "🤑");
        }
    }

    let maxDeudor = [...porSaldo].reverse().find(u => u.saldo < -0.5 && !yaAsignados.has(u.nombre));
    if (maxDeudor) {
        if (maxDeudor.saldo <= -40) {
            asignarTitulo(maxDeudor, "El Agujero Negro", "Absorbe el presupuesto del piso sin devolver nada.", "#ff0055", "🕳️");
        } else {
            asignarTitulo(maxDeudor, "Peligro Financiero", "Cobradores del frac en camino.", "#ff0055", "💸");
        }
    }

    // 2. TÍTULOS POR MÉRITOS DE LIMPIEZA
    let porLimpieza = [...usuarios].sort((a, b) => b.limpiezasATiempo - a.limpiezasATiempo);
    let mejorLimpiador = porLimpieza.find(u => u.limpiezasATiempo >= 2 && u.strikes === 0 && !yaAsignados.has(u.nombre));
    if (mejorLimpiador) {
        asignarTitulo(mejorLimpiador, "Don Limpio", "El terror de las bacterias. Cumple sus misiones sin fallar.", "#00e5ff", "✨");
    }

    // 3. TÍTULOS POR CATEGORÍA DE GASTO
    let porOcio = [...usuarios].sort((a, b) => b.gastoOcio - a.gastoOcio);
    let reyOcio = porOcio.find(u => u.gastoOcio > 10 && !yaAsignados.has(u.nombre));
    if (reyOcio) {
        asignarTitulo(reyOcio, "El Promotor de Fiestas", "Si hay cervezas, cenas o planes, su tarjeta sale primero.", "#bf5af2", "🍻");
    }

    let porFacturas = [...usuarios].sort((a, b) => b.gastoFacturas - a.gastoFacturas);
    let reyFacturas = porFacturas.find(u => u.gastoFacturas > 10 && !yaAsignados.has(u.nombre));
    if (reyFacturas) {
        asignarTitulo(reyFacturas, "Ministro de Energía", "Mantiene la luz, el agua y el Wi-Fi vivos en esta base.", "#ff9f0a", "⚡");
    }

    let porGastoPiso = [...usuarios].sort((a, b) => b.gastoPiso - a.gastoPiso);
    let intendente = porGastoPiso.find(u => u.gastoPiso > 10 && !yaAsignados.has(u.nombre));
    if (intendente) {
        asignarTitulo(intendente, "El Intendente", "Proveedor oficial de suministros y supervivencia del hogar.", "#32d74b", "🧻");
    }

    // 4. TÍTULOS POR VOLUMEN DE PAGOS Y TICKETS
    let porPagado = [...usuarios].sort((a, b) => b.pagado - a.pagado);
    let inversor = porPagado.find(u => u.pagado > 0 && !yaAsignados.has(u.nombre));
    if (inversor) {
        asignarTitulo(inversor, "El Inversor", "Siempre paga primero. Dueño de todo.", "#00e5ff", "📈");
    }

    let porTickets = [...usuarios].sort((a, b) => b.numTickets - a.numTickets);
    let pistolero = porTickets.find(u => u.numTickets >= 2 && !yaAsignados.has(u.nombre));
    if (pistolero) {
        asignarTitulo(pistolero, "Pistolero del Ticket", "El más rápido sacando la cartera en cualquier compra.", "#ffbe0b", "🤠");
    }

    // 5. TÍTULOS POR ESTADO ESPECÍFICO
    usuarios.forEach(u => {
        if (yaAsignados.has(u.nombre)) return;
        if (u.limpiezasTarde > 0) {
            asignarTitulo(u, "El 'Más Vale Tarde'", "Limpia fuera de plazo, pero al menos termina cumpliendo.", "#ffbe0b", "⏳");
        } else if (Math.abs(u.saldo) <= 0.01 && u.pagado > 0) {
            asignarTitulo(u, "El Suizo", "Neutralidad pura. Ni debe ni le deben.", "#86868b", "🇨🇭");
        } else if (u.pagado === 0 && u.limpiezasATiempo === 0 && u.strikes === 0 && ultimosGastos.length > 2) {
            asignarTitulo(u, "El Fantasma", "Cero actividad. ¿Sigue viviendo aquí?", "#86868b", "👻");
        }
    });

    // 6. POOL GENERAL
    let titulosExtra = [
        { t: "El 'Mañana te hago Bizum'", d: "Le cuesta soltar la pasta.", c: '#ff9f0a', e: "🐢" },
        { t: "El Santo Patrón", d: "Cuentas saneadas al 100%. Un ejemplo.", c: '#32d74b', e: "😇" },
        { t: "El Suizo", d: "Neutralidad pura. Ni debe ni le deben.", c: '#86868b', e: "🇨🇭" },
        { t: "El Contable", d: "Calcula todo al céntimo exacto.", c: '#0a84ff', e: "🧑‍💻" },
        { t: "El Sibarita", d: "Se ha gastado su parte en cosas caras.", c: '#bf5af2', e: "🍷" },
        { t: "El Fantasma", d: "Cero actividad. ¿Sigue viviendo aquí?", c: '#86868b', e: "👻" },
        { t: "El Inquilino Estándar", d: "Cumple su función vital sin ruido.", c: '#86868b', e: "🧍" },
        { t: "El Protegido", d: "Siempre hay alguien que le paga las cosas.", c: '#ff453a', e: "🧸" },
        { t: "El Ninja", d: "Entra y sale de casa sin que nadie lo escuche.", c: '#86868b', e: "🥷" },
        { t: "El Okupa del Salón", d: "El sofá ya tiene la forma de su espalda.", c: '#ff9f0a', e: "🛋️" },
        { t: "El DJ de Ducha", d: "Conciertos diarios con el bote de champú.", c: '#0a84ff', e: "🎤" },
        { t: "El Coleccionista", d: "Acumula tazas y vasos de toda la casa en su cuarto.", c: '#ff453a', e: "☕" },
        { t: "El Sommelier", d: "Experto catador de cervezas de marca blanca.", c: '#ffd60a', e: "🍻" },
        { t: "El Nómada", d: "Pasa más tiempo fuera que en su propia casa.", c: '#32d74b', e: "🏕️" },
        { t: "El Búho Nocturno", d: "Su día empieza cuando los demás cenan.", c: '#5e5ce6', e: "🦉" },
        { t: "El Rey del Delivery", d: "El repartidor de Glovo ya es uno más de la familia.", c: '#ff9f0a', e: "🍔" },
        { t: "El Termostato", d: "Tiene frío en verano y calor en invierno.", c: '#64d2ff', e: "🌡️" },
        { t: "El Tetris de Basura", d: "Experto en apilar cosas para no bajar la bolsa.", c: '#ff453a', e: "🗑️" },
        { t: "El Creador de Mitos", d: "Las leyendas dicen que una vez limpió por gusto.", c: '#bf5af2', e: "🦄" },
        { t: "El Manitas", d: "Arregla las cosas con cinta americana y fe.", c: '#86868b', e: "🛠️" },
        { t: "El Ladrón de Cables", d: "Tus cargadores siempre acaban mágicamente en su cuarto.", c: '#ff453a', e: "🔌" },
        { t: "El Reloj Suizo", d: "Sus horarios de comidas no se alteran ni con un meteorito.", c: '#32d74b', e: "⏱️" },
        { t: "El Tupperman", d: "Sobrevive exclusivamente de la comida de su madre.", c: '#ff9f0a', e: "🍱" },
        { t: "El Hacker", d: "El único con el poder y conocimiento para reiniciar el router.", c: '#32d74b', e: "💻" },
        { t: "El Monje Zen", d: "Inmune al drama y a las discusiones del piso.", c: '#bf5af2', e: "🧘" },
        { t: "El Chef de Air Fryer", d: "Hace desde torreznos hasta postres en la freidora de aire.", c: '#ff9f0a', e: "🍟" },
        { t: "El Gamer de Guardia", d: "Su PS5 hace más horas extra que un reloj.", c: '#0a84ff', e: "🎮" },
        { t: "El Superviviente", d: "Se iría de vivac al monte antes que fregar los platos.", c: '#32d74b', e: "🏕️" },
        { t: "El Cerdo del Piso", d: "Sabe que el polvo no pica.", c: '#ff453a', e: "🐷" },
        { t: "Peligro Biológico", d: "Evita la escoba a toda costa.", c: '#ff9f0a', e: "☣️" },
        { t: "El Remolón", d: "Limpiar hoy no, mañana.", c: '#ffd60a', e: "👀" },
        { t: "Cazador de Ofertas", d: "No compra nada si no lleva la pegatina de descuento.", c: '#ffd60a', e: "🏷️" },
        { t: "Alquimista de Nevera", d: "Mezcla tres sobras distintas y lo llama alta cocina.", c: '#2ec4b6', e: "🧪" },
        { t: "Guardián del Mando", d: "Quien controla el mando de la tele, controla el salón.", c: '#00e5ff', e: "📺" },
        { t: "El 'Yo Fregué Ayer'", d: "Su habilidad especial para esquivar el estropajo.", c: '#ff9f0a', e: "🧽" },
        { t: "Maestro del Tupper", d: "Juega al Tetris en la nevera para meter una olla más.", c: '#66d4cf', e: "🧊" },
        { t: "El NPC del Pasillo", d: "Aparece en la cocina justo cuando tú vas a cocinar.", c: '#8b95c9', e: "🚶" },
        { t: "El Final Boss", d: "Nivel máximo de supervivencia en pisos compartidos.", c: '#ff0055', e: "👾" }
    ];

    usuarios.forEach(u => {
        if (!yaAsignados.has(u.nombre)) {
            let semilla = u.nombre + u.saldo.toFixed(2) + u.pagado.toFixed(2) + u.strikes + u.numTickets;
            let indice = generarHash(semilla) % titulosExtra.length;
            
            let extra = titulosExtra.splice(indice, 1)[0] || { t: "Jugador Estándar", d: "Sin datos destacables.", c: '#8b95c9', e: "👾" };
            asignarTitulo(u, extra.t, extra.d, extra.c, extra.e);
        }
    });
    
    let html = "";
    let usuariosOrdenados = [...usuarios].sort((a, b) => b.xp - a.xp);

    // Celebración si el usuario actual acaba de subir de nivel
    const miStat = stats[nombreUsuario];
    if (miStat && idPisoActual) {
        const keyLvl = `roomy_lvl_${idPisoActual}_${nombreUsuario}`;
        const prevLvl = Number(localStorage.getItem(keyLvl) || 0);
        if (prevLvl > 0 && miStat.lvl > prevLvl) {
            window.lanzarCelebracion();
            window.mostrarToast(`¡Subiste a LVL ${miStat.lvl}!`, "🏆");
        }
        localStorage.setItem(keyLvl, String(miStat.lvl));
    }

    usuariosOrdenados.forEach(u => {
        let a = asignaciones[u.nombre];
        if (!a) return;
        let xpProgreso = u.xp % 100;
        let warningBadge = ultimosStrikes[a.nombre] > 0 ? `<span style="font-family: var(--font-pixel); font-size: 0.45em; display: inline-block; background: #ff0055; color: #fff; padding: 3px 6px; border-radius: 2px; vertical-align: middle; margin-left: 4px;">🚨 ${ultimosStrikes[a.nombre]} FALTA${ultimosStrikes[a.nombre]>1?'S':''}</span>` : '';
        let lvlBadge = `<span style="font-family: var(--font-pixel); font-size: 0.48em; display: inline-block; background: #1e2238; color: var(--arcade-yellow); border: 1px solid var(--arcade-yellow); padding: 2px 5px; border-radius: 2px; vertical-align: middle; margin-left: 6px;">LVL ${u.lvl}</span>`;
        
        html += `
            <div style="background: #090a10; border-radius: 4px; padding: 12px 14px; margin-bottom: 10px; display: flex; align-items: center; border: 2px solid #262b44; border-left: 5px solid ${getColor(a.nombre)};">
                <div style="flex: 1; padding-right: 10px;">
                    <div style="font-family: var(--font-pixel); font-size: 0.62em; color: ${a.color}; text-transform: uppercase; margin-bottom: 4px;">${a.titulo}</div>
                    <div style="font-size: 1.15em; font-weight: 700; color: #f0f4ff; margin: 2px 0;">
                        <span style="color:${getColor(a.nombre)}">${getAvatar(a.nombre)}</span> ${escapeHtml(a.nombre)} ${lvlBadge} ${warningBadge}
                    </div>
                    <div style="font-size: 0.85em; color: var(--text-muted); line-height: 1.3;">${a.desc}</div>
                    <div class="xp-bar-container">
                        <div class="xp-bar-fill" style="width: ${xpProgreso}%;"></div>
                    </div>
                    <div style="display:flex; justify-content:space-between; font-family:var(--font-pixel); font-size:0.48em; color:var(--text-muted); margin-top:4px;">
                        <span>XP TOTAL: ${u.xp}</span>
                        <span>${xpProgreso}/100 XP</span>
                    </div>
                </div>
                <div style="font-size: 2.3em; margin-left: auto;">${a.emoji}</div>
            </div>`;
    });
    cont.innerHTML = html;
}

if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(()=>{}); });

document.getElementById('btnVolverMenu').addEventListener('click', () => { 
    window.playRetroSound('blip');
    desuscribirListenersPiso();
    resetearEstadoPisoEnMemoria();
    localStorage.removeItem('ultimoPisoActivo'); 
    window.location.reload(); 
});

iniciarApp();