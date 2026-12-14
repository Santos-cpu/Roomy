// Monitor automático de presencia en red local para Roomy (Windows, cero dependencias)
// Comprueba periódicamente qué móviles están conectados al router del piso y actualiza Firestore.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');

const CONFIG_PATH = path.join(__dirname, 'config.json');
const LOG_PATH = path.join(__dirname, 'monitor.log');
const PID_PATH = path.join(__dirname, 'monitor.pid');

function registrarLog(msg) {
    console.log(msg);
    try { fs.appendFileSync(LOG_PATH, msg + '\n', 'utf8'); } catch (e) {}
}

try { fs.writeFileSync(LOG_PATH, '', 'utf8'); } catch (e) {}
try { fs.writeFileSync(PID_PATH, String(process.pid), 'utf8'); } catch (e) {}
process.on('uncaughtException', (err) => {
    registrarLog(`❌ Error fatal: ${err.stack || err.message}`);
});
process.on('unhandledRejection', (err) => {
    registrarLog(`❌ Promesa rechazada: ${err && err.stack ? err.stack : err}`);
});

if (!fs.existsSync(CONFIG_PATH)) {
    console.error('❌ No existe config.json.');
    console.error('👉 Copia "config.example.json" como "config.json" y rellena tu idPiso y las MACs de tus compañeros.');
    process.exit(1);
}

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
const PROJECT_ID = config.projectId || 'piso-app-11882';
const ID_PISO = (config.idPiso || '').trim();
const INTERVALO_MS = Math.max(30, Number(config.intervaloSegundos) || 90) * 1000;
const CORTESIA_MS = Math.max(1, Number(config.minutosCortesiaFuera) || 12) * 60 * 1000;
const REFRESCO_FORZADO_MS = 5 * 60 * 1000; // Actualiza timestamp al menos cada 5 min para que "Hace X min" esté fresco

if (!ID_PISO || ID_PISO === 'piso-XXXXXX') {
    console.error('❌ Configura tu "idPiso" real en monitor-presencia/config.json (lo ves al final de tu enlace de invitación).');
    process.exit(1);
}

const dispositivos = {};
Object.entries(config.dispositivos || {}).forEach(([nombre, macs]) => {
    const lista = Array.isArray(macs) ? macs : [macs];
    dispositivos[nombre] = lista
        .map(m => String(m || '').trim().toLowerCase().replace(/:/g, '-'))
        .filter(Boolean);
});

const nombres = Object.keys(dispositivos);
if (nombres.length === 0) {
    console.error('❌ Añade al menos un compañero y su dirección MAC en "dispositivos" dentro de config.json.');
    process.exit(1);
}

const ultimoVistoMs = {};
const ultimoEstadoEnviado = {};
const ultimoEnvioMs = {};

function obtenerPrefijoSubred() {
    const interfaces = os.networkInterfaces();
    const candidatas = [];
    for (const nombre of Object.keys(interfaces)) {
        if (/virtual|vmware|vbox|vethernet|wsl|docker|hyper-v|tailscale|zerotier/i.test(nombre)) continue;
        for (const iface of interfaces[nombre]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                const p = iface.address.split('.');
                if (p[0] === '192' && p[1] === '168' && p[2] === '56') continue;
                if (p[0] === '192' || p[0] === '10' || p[0] === '172') {
                    const esWifi = /wi-?fi|wlan|wireless/i.test(nombre);
                    candidatas.push({ prefijo: `${p[0]}.${p[1]}.${p[2]}`, esWifi });
                }
            }
        }
    }
    candidatas.sort((a, b) => (b.esWifi ? 1 : 0) - (a.esWifi ? 1 : 0));
    return candidatas[0] ? candidatas[0].prefijo : null;
}

function pingIp(ip) {
    return new Promise((resolve) => {
        exec(`ping -n 1 -w 200 ${ip}`, { windowsHide: true }, () => resolve());
    });
}

function leerMacsActivasArp(prefijo) {
    return new Promise((resolve) => {
        exec('arp -a', { windowsHide: true }, (err, stdout) => {
            const macs = new Set();
            if (err || !stdout) return resolve(macs);
            const lineas = stdout.split(/\r?\n/);
            const regex = /^\s*(\d+\.\d+\.\d+\.\d+)\s+([0-9a-fA-F]{2}(?:-[0-9a-fA-F]{2}){5})\s+(\S+)/;
            for (const linea of lineas) {
                const m = linea.match(regex);
                if (m && m[1].startsWith(`${prefijo}.`)) {
                    const mac = m[2].toLowerCase();
                    if (mac !== 'ff-ff-ff-ff-ff-ff' && !mac.startsWith('01-00-5e')) {
                        macs.add(mac);
                    }
                }
            }
            resolve(macs);
        });
    });
}

function formatearFieldPath(campo) {
    return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(campo) ? campo : `\`${campo.replace(/`/g, '\\`')}\``;
}

async function subirEstadosAFirestore(cambios) {
    const keys = Object.keys(cambios);
    if (keys.length === 0) return;

    const params = new URLSearchParams();
    const mapFields = {};

    keys.forEach(nombre => {
        params.append('updateMask.fieldPaths', `estados_presencia.${formatearFieldPath(nombre)}`);
        mapFields[nombre] = {
            mapValue: {
                fields: {
                    estado: { stringValue: cambios[nombre].estado },
                    actualizado: { integerValue: String(cambios[nombre].actualizado) },
                    origen: { stringValue: 'pc' }
                }
            }
        };
    });

    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(PROJECT_ID)}/databases/(default)/documents/grupos/${encodeURIComponent(ID_PISO)}?${params.toString()}`;
    const body = {
        fields: {
            estados_presencia: {
                mapValue: {
                    fields: mapFields
                }
            }
        }
    };

    const res = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });

    if (!res.ok) {
        const txt = await res.text();
        throw new Error(`Firestore HTTP ${res.status}: ${txt}`);
    }
}

async function cicloComprobacion() {
    const prefijo = obtenerPrefijoSubred();
    if (!prefijo) {
        console.log(`[${new Date().toLocaleTimeString()}] ⚠️ Sin conexión de red local.`);
        return;
    }

    const ips = [];
    for (let i = 1; i <= 254; i++) ips.push(`${prefijo}.${i}`);

    const LOTE = 50;
    for (let i = 0; i < ips.length; i += LOTE) {
        await Promise.all(ips.slice(i, i + LOTE).map(pingIp));
    }

    const macsActivas = await leerMacsActivasArp(prefijo);
    const ahora = Date.now();
    const cambiosParaSubir = {};
    const resumen = [];

    for (const nombre of nombres) {
        const susMacs = dispositivos[nombre];
        const estaConectadoAhora = susMacs.some(mac => macsActivas.has(mac));

        if (estaConectadoAhora) {
            ultimoVistoMs[nombre] = ahora;
        }

        const ultimaVez = ultimoVistoMs[nombre] || 0;
        const dentroDeCortesia = ultimaVez > 0 && (ahora - ultimaVez) < CORTESIA_MS;
        const estadoActual = (estaConectadoAhora || dentroDeCortesia) ? 'casa' : 'fuera';

        const cambioDeEstado = ultimoEstadoEnviado[nombre] !== estadoActual;
        const tocaRefresco = !ultimoEnvioMs[nombre] || (ahora - ultimoEnvioMs[nombre]) >= REFRESCO_FORZADO_MS;

        if (cambioDeEstado || tocaRefresco) {
            cambiosParaSubir[nombre] = { estado: estadoActual, actualizado: ahora };
        }

        resumen.push(`${nombre}: ${estadoActual === 'casa' ? '🏠' : '✈️'}`);
    }

    if (Object.keys(cambiosParaSubir).length > 0) {
        try {
            await subirEstadosAFirestore(cambiosParaSubir);
            Object.entries(cambiosParaSubir).forEach(([nombre, val]) => {
                ultimoEstadoEnviado[nombre] = val.estado;
                ultimoEnvioMs[nombre] = val.actualizado;
            });
            registrarLog(`[${new Date().toLocaleTimeString()}] ✅ Sincronizado → ${resumen.join(' | ')}`);
        } catch (err) {
            registrarLog(`[${new Date().toLocaleTimeString()}] ❌ Error subiendo a Firestore: ${err.message}`);
        }
    } else {
        registrarLog(`[${new Date().toLocaleTimeString()}] ⏳ Sin cambios → ${resumen.join(' | ')}`);
    }
}

const SOLO_UNA_VEZ = process.argv.includes('--once');

registrarLog(`🚀 Monitor de presencia Roomy iniciado para el piso "${ID_PISO}" (PID ${process.pid})`);
registrarLog(`👥 Vigilando a: ${nombres.join(', ')} (cada ${INTERVALO_MS / 1000}s · cortesía ${CORTESIA_MS / 60000} min)\n`);

if (SOLO_UNA_VEZ) {
    cicloComprobacion().then(() => process.exit(0));
} else {
    cicloComprobacion();
    setInterval(cicloComprobacion, INTERVALO_MS);
}
