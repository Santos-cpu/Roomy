// Escáner rápido de red local para Windows (sin dependencias externas)
// Uso: node escanear-red.js

const os = require('os');
const dns = require('dns');
const { exec } = require('child_process');

function obtenerSubredLocal() {
    const interfaces = os.networkInterfaces();
    const candidatas = [];
    for (const nombre of Object.keys(interfaces)) {
        if (/virtual|vmware|vbox|vethernet|wsl|docker|hyper-v|tailscale|zerotier/i.test(nombre)) continue;
        for (const iface of interfaces[nombre]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                const partes = iface.address.split('.');
                // Ignoramos subred típica de VirtualBox Host-Only (192.168.56.x)
                if (partes[0] === '192' && partes[1] === '168' && partes[2] === '56') continue;
                if (partes[0] === '192' || partes[0] === '10' || partes[0] === '172') {
                    const esWifi = /wi-?fi|wlan|wireless/i.test(nombre);
                    candidatas.push({ nombre, ipLocal: iface.address, prefijo: `${partes[0]}.${partes[1]}.${partes[2]}`, esWifi });
                }
            }
        }
    }
    candidatas.sort((a, b) => (b.esWifi ? 1 : 0) - (a.esWifi ? 1 : 0));
    return candidatas[0] || null;
}

function resolverNombre(ip) {
    return new Promise((resolve) => {
        dns.reverse(ip, (err, hostnames) => {
            if (!err && hostnames && hostnames.length > 0) return resolve(hostnames[0]);
            resolve('');
        });
    });
}

function pingIp(ip) {
    return new Promise((resolve) => {
        exec(`ping -n 1 -w 220 ${ip}`, { windowsHide: true }, () => resolve());
    });
}

function leerTablaArp() {
    return new Promise((resolve, reject) => {
        exec('arp -a', { windowsHide: true }, (err, stdout) => {
            if (err) return reject(err);
            const resultados = [];
            const lineas = stdout.split(/\r?\n/);
            const regex = /^\s*(\d+\.\d+\.\d+\.\d+)\s+([0-9a-fA-F]{2}(?:-[0-9a-fA-F]{2}){5})\s+(\S+)/;
            for (const linea of lineas) {
                const m = linea.match(regex);
                if (m) {
                    const ip = m[1];
                    const mac = m[2].toLowerCase();
                    const tipo = m[3].toLowerCase();
                    // Filtramos direcciones broadcast y multicast
                    if (mac === 'ff-ff-ff-ff-ff-ff' || mac.startsWith('01-00-5e') || mac.startsWith('33-33-')) continue;
                    resultados.push({ ip, mac, tipo });
                }
            }
            resolve(resultados);
        });
    });
}

async function main() {
    const red = obtenerSubredLocal();
    if (!red) {
        console.error('❌ No se encontró ninguna interfaz de red local IPv4 activa.');
        process.exit(1);
    }

    console.log(`🔍 Tu PC está en ${red.ipLocal}. Escaneando red ${red.prefijo}.1 - ${red.prefijo}.254...`);

    const ips = [];
    for (let i = 1; i <= 254; i++) ips.push(`${red.prefijo}.${i}`);

    // Lanzamos pings en lotes de 45 para no saturar Windows
    const LOTE = 45;
    for (let i = 0; i < ips.length; i += LOTE) {
        await Promise.all(ips.slice(i, i + LOTE).map(pingIp));
    }

    const tabla = await leerTablaArp();
    const filtrados = tabla.filter(d => d.ip.startsWith(`${red.prefijo}.`));
    const conNombres = await Promise.all(filtrados.map(async d => ({ ...d, nombre: await resolverNombre(d.ip) })));

    console.log('\n📋 Dispositivos detectados en tu Wi-Fi/Router:\n');
    console.log('IP LOCAL         | DIRECCIÓN MAC       | NOMBRE (si disponible)');
    console.log('-----------------+---------------------+-----------------------');
    conNombres.forEach(d => {
        console.log(`${d.ip.padEnd(16)} | ${d.mac.padEnd(19)} | ${d.nombre || '-'}`);
    });
    console.log(`\n✅ Total encontrados: ${conNombres.length}`);
    console.log('💡 Copia las MACs de los móviles de tus compañeros en config.json.');
}

main().catch(err => console.error('Error:', err.message));
