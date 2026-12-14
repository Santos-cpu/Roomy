# 🕹️ Roomy — Gestión de Pisos Compartidos

**Roomy** es una aplicación web progresiva (**PWA**) en tiempo real diseñada para organizar la convivencia en pisos compartidos: cuentas y Bizums, lista de la compra, turnos de limpieza inteligentes, faltas, sistema VAR, modo vacaciones y ranking RPG entre compañeros.

Funciona directamente desde el navegador o instalada en el móvil como app, sincronizando todos los datos al instante con **Firebase Firestore** y ofreciendo soporte offline básico mediante **Service Worker**.

---

## ✨ Funcionalidades principales

### 💸 Gastos y Cuentas
- **Reparto flexible:** divide gastos a partes iguales entre los seleccionados o introduce importes manuales (el restante se auto-reparte).
- **Acceso rápido:** plantillas de 1 clic (*Wi-Fi, Súper, Cerves*) y categorías (*🏠 Piso, 💡 Facturas, 🍻 Ocio*).
- **Saldos y Bizums optimizados:** calcula automáticamente el balance de cada compañero y sugiere el mínimo número de transferencias para saldar cuentas con el botón `BIZUM`.
- **Historial inteligente:** filtro por mes, plegado/desplegado, edición con un toque y liquidación de historial cuando las cuentas están a `0.00€`.
- **Estadísticas (`📊`):** gráficos interactivos de gastos personales y globales del piso por categoría (Chart.js).

### 🛒 Lista de la Compra
- Inventario compartido en tiempo real indicando quién pidió cada artículo.
- Marca los productos comprados y pulsa **`CONVERTIR EN GASTO`** para pasarlos directamente al formulario de gastos y borrarlos automáticamente de la lista al guardar.

### 🧹 Tareas de Limpieza y Rotación Inteligente
- **Zonas configurables:** crea zonas con frecuencia semanal, quincenal, cada 3 semanas o mensual, y elige qué compañeros participan en cada una.
- **Motor de rotación equitativo:** equilibra el número de limpiezas por zona y evita en lo posible que una misma persona acumule varias tareas en la misma semana. Los turnos cumplidos/en curso se congelan por semana (`YYYY-MM-DD`) para que futuras ediciones nunca alteren el historial.
- **Vista semanal y calendario mensual (`📅 VER MES`):** consulta qué te toca hoy o revisa el cuadrante visual mes a mes.
- **Botón `✈️ AUSENTE`:** en tus tareas pendientes de esta semana, intercambia automáticamente tu turno por el próximo turno más cercano de otro compañero en esa misma zona.
- **🏖️ Modo Vacaciones (con Deshacer):** selecciona un rango de fechas (*Desde / Hasta*), previsualiza qué tareas se moverán para después de tu vuelta y aplícalo en 1 clic. Si cambias de planes, puedes revertirlo en cualquier momento con **`↩️ DESHACER MIS VACACIONES`**.
- **🔄 Intercambiar tareas (Menú de Pausa):** asistente en 4 pasos para proponer un intercambio concreto de semana/zona a otro compañero, que podrá aceptarlo o rechazarlo desde la campana (`🔔`).
- **🚩 Sistema VAR y Cartel *Wanted*:** si alguien marca una tarea sin haberla limpiado, 2 votos de compañeros la anulan y aplican sanción. Las tareas incumplidas se registran automáticamente en el tablón **`🚨 WANTED // FALTAS`**.

### 🏆 Ranking (Hall of Fame)
- Sistema de **niveles (LVL)** y **XP** según limpiezas a tiempo, limpiezas tarde, tickets registrados, Bizums y faltas.
- Títulos dinámicos automáticos (*Don Limpio, El FMI del Piso, Ministro de Energía, Pistolero del Ticket...*).

### 📌 Base Info (Tablón) y 🔔 Centro de Avisos
- **Tablón (`📌`):** guarda red y contraseña Wi-Fi (con **código QR automático** para escanear), IBAN del alquiler/casero con botón de copiar y notas/normas del piso.
- **Centro de Avisos (`🔔`):** registro de actividad reciente del piso y buzón de solicitudes de intercambio.

### 🎨 Dos Temas Visuales + Menú de Pausa
Pulsa en tu nombre (arriba a la derecha) para abrir el **Menú de Pausa**:
- **Selector de tema:** cambia al instante entre **`🕹️ Estilo Retro`** (arcade 8-bit) y **`🍏 Estilo Apple`** (Liquid Glass con transparencias y desenfoque).
- Cambia tu **avatar**, **color**, activa/desactiva **efectos de sonido y vibración**, **edita inquilinos**, **renombra el piso**, **copia el enlace de invitación** o **cambia de perfil/piso**.
- **👑 Panel Maestro (admin):** control manual de faltas, cambio de turno puntual, restauración de permutas/vacaciones activas y auditoría de tareas de la semana.

---

## 📖 Cómo usar la app

1. **Crear un piso:** abre la app, escribe el nombre del piso y añade a todos los compañeros (**incluyéndote a ti mismo**).
2. **Elegir tu perfil:** selecciona tu nombre en la pantalla *¿Quién eres tú?*.
3. **Invitar a tus compañeros:** abre el **Menú de Pausa** → **`🔗 Invitar (Copiar URL)`** y pásales el enlace por WhatsApp; al abrirlo solo tendrán que elegir su nombre.
4. **Día a día:**
   - En **💸 Gastos**, añade compras compartidas y pulsa `BIZUM` cuando saldéis deudas.
   - En **🛒 Compra**, apunta lo que falte y conviértelo en gasto al volver del súper.
   - En **🧹 Tareas**, pulsa `CONFIRMAR` al terminar tu zona, `✈️ AUSENTE` si no estás esa semana o `🏖️ MODO VACACIONES` si te vas varios días.

---

## 📁 Estructura del proyecto

```text
Roomy-main/
├── index.html        # Estructura HTML, vistas, modales y estilos (Retro + Apple Liquid Glass)
├── app.js            # Lógica completa de la app y conexión en tiempo real con Firestore
├── sw.js             # Service Worker (caché Network-First para PWA)
├── manifest.json     # Manifiesto PWA (instalación en móvil)
├── icon-192.png      # Icono PWA 192x192
├── icon-512.png      # Icono PWA 512x512
├── firebase.json     # Configuración de Firebase
└── functions/        # Carpeta de Firebase Functions (notificaciones push desactivadas)
```

---

## 🚀 Cómo probar o desplegar

Al ser una app estática (HTML + JS ES Modules sin build obligatorio):
- **En local:** sirve la carpeta con cualquier servidor estático (por ejemplo, `npx serve .` o la extensión *Live Server* de VS Code). *Nota: los módulos ES y el Service Worker requieren servirse por HTTP/HTTPS, no abriendo `file://` directamente.*
- **En producción:** sube los archivos a **GitHub Pages**, **Firebase Hosting**, **Netlify** o **Vercel** apuntando a la raíz del proyecto.
