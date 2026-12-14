# 📡 Monitor de Presencia Wi-Fi para PC (Windows)

Este pequeño script corre en tu PC de casa en segundo plano (sin dependencias externas, solo Node.js) y actualiza automáticamente en Firestore quién está **🏠 En casa** o **✈️ Fuera** para el **👑 Panel Maestro** de Roomy, sin que tus compañeros tengan que abrir la app.

## Configuración en 3 pasos

### 1. Crea tu archivo `config.json`
Duplica `config.example.json` en esta misma carpeta y renómbralo a **`config.json`** *(está en `.gitignore` para que no se suba a Git con tus datos)*.

### 2. Averigua tu `idPiso` y las MACs de los móviles
- **`idPiso`:** en Roomy pulsa **Menú de Pausa → 🔗 Invitar (Copiar URL)**. El código al final (`piso-xxxxxx`) es tu `idPiso`.
- **MACs:** abre una terminal en esta carpeta y ejecuta:
  ```powershell
  node escanear-red.js
  ```
  Te mostrará todas las direcciones MAC conectadas ahora mismo al router. También puedes ver la MAC directamente en los ajustes del Wi-Fi de cada móvil (en iPhone asegúrate de que *Dirección Wi-Fi privada* esté en **Fija** o **Desactivada**, no en *Rotatoria*).
- Ponlas en `config.json` (puedes añadir varias MACs por persona si tienen varios dispositivos o bandas):
  ```json
  {
    "projectId": "piso-app-11882",
    "idPiso": "piso-abc123",
    "intervaloSegundos": 90,
    "minutosCortesiaFuera": 12,
    "dispositivos": {
      "Diego": ["aa-bb-cc-dd-ee-ff"],
      "Sergio": ["11-22-33-44-55-66"]
    }
  }
  ```

### 3. Pruébalo
```powershell
node monitor.js
```
Verás en consola cada 90 segundos qué compañeros están en casa (`🏠`) o fuera (`✈️`) y cómo se actualiza automáticamente el **Panel Maestro** en Roomy.

## 🚀 (Opcional) Arrancarlo automáticamente al encender Windows en segundo plano
1. Pulsa `Win + R`, escribe **`shell:startup`** y pulsa Enter.
2. Crea un **acceso directo** a `iniciar-oculto.vbs` dentro de esa carpeta.
3. A partir de entonces se ejecutará en silencio cada vez que enciendas el PC (sin abrir ventana negra).
