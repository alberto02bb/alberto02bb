# Ritmo 21K

Aplicación web progresiva (**PWA**) en modo oscuro para preparar una **Media Maratón (21.1 km)** con integración bidireccional entre **Huawei Watch GT 6** e **Intervals.icu**, pensada para usarse tanto en iPhone como en ordenador.

- **URL en producción:** https://ritmo21-983272102216.europe-west2.run.app
- **Proyecto GCP / Firebase:** `expanded-fragment-jlhpf` (`europe-west2`)
- **Base de datos Firestore:** `ritmo21-db`
- **Servicio Cloud Run:** `ritmo21`

---

## Arquitectura y mapa de archivos

```text
.
├── server.js                      # Backend Express 5 + Firebase Admin SDK + integración Intervals.icu
├── firestore.rules                # Reglas de seguridad estrictas para Firestore (ritmo21-db)
├── firebase-blueprint.json        # Esquema de datos y colecciones de referencia
├── firebase-applet-config.json    # Configuración pública del SDK web de Firebase (sin secretos privados)
├── .firebaserc                    # Alias del proyecto Firebase por defecto
├── .gcloudignore                  # Archivos excluidos en despliegues a Cloud Run
├── index.html                     # Entrada HTML y metadatos PWA (iOS / tema oscuro)
├── package.json                   # Dependencias y scripts (dev, build, start)
├── tsconfig.json                  # Configuración TypeScript
├── vite.config.ts                 # Configuración Vite
├── eslint.config.js               # Lint de reglas de seguridad Firestore
├── public/
│   ├── manifest.json              # Manifiesto PWA instalable
│   └── icon.svg                   # Icono de la aplicación
└── src/
    ├── main.tsx                   # Punto de arranque React 19
    ├── firebase.ts                # Inicialización Firebase Auth (Google Sign-In) + Firestore + apiFetch
    ├── App.tsx                    # Estado global, listeners realtime, navegación y flujo de generación de planes
    ├── lib/
    │   ├── runningMath.ts         # Motor VDOT, zonas, parser de tiempos 21K, generador de planes y clasificación CrossFit/running
    │   └── demoData.ts            # Datos de demostración y tipos compartidos (ActivityItem, PlannedWorkoutItem, etc.)
    ├── components/
    │   ├── OverviewTab.tsx        # Resumen del último entreno (tiempo activo, pausas, FC, CrossFit/Fuerza)
    │   ├── PaceTab.tsx            # Evolución del ritmo, volumen semanal y tendencias (separando carrera de CrossFit)
    │   ├── CalendarTab.tsx        # Calendario interactivo, editor diario y modal generador de plan 21K
    │   └── SettingsTab.tsx        # Conexión segura con API Key de Intervals.icu, sincronización y guía Huawei Health
    └── styles/
        └── index.css              # Sistema de diseño oscuro (CSS vanilla, tokens y estilos responsive)
```

---

## Decisiones técnicas clave

1. **Sincronización con Huawei Watch GT 6 vía Intervals.icu (`server.js`):**
   - Descarga actividades históricas (ventana de hasta 3 años) y métricas de bienestar (365 días).
   - Detecta registros stub de Strava ocultos por la API y guía al usuario para importar el historial desde **HUAWEI Health → Download Old Data**.
   - Envío de sesiones estructuradas hacia Intervals.icu para que aparezcan en el reloj (`Workout › Outdoor Run › Courses › Custom Courses`). Los pasos de recuperación usan `Z1 Pace` explícito para compatibilidad con Huawei Watch.

2. **Detección real de pausas intermedias (`server.js`):**
   - Analiza streams segundo a segundo (`time,distance,velocity_smooth`) mediante `/activity/{id}/streams.json`.
   - Cachea el resultado con `pauseAnalyzedVersion: 2` en Firestore para evitar recalcular en cada sincronización y mostrar **Tiempo activo**, **Pausas** y **Total**.

3. **Soporte de CrossFit y Fuerza sin contaminar métricas de carrera (`src/lib/runningMath.ts`):**
   - Clasifica las sesiones de carrera (`isRunActivity`) frente a CrossFit/Fuerza (`isCrossfitActivity`) para que las estadísticas de ritmo/km semanales reflejen únicamente running mientras CrossFit se muestra en resumen y calendario.

4. **Motor VDOT y generador de planes 21K (`src/lib/runningMath.ts`, `src/components/CalendarTab.tsx`, `src/App.tsx`):**
   - Soporta 3 metodologías: **Jack Daniels**, **Hal Higdon** y **Pete Pfitzinger**.
   - `parseHalfMarathonTimeSec` admite formatos `1:45:00`, `1:45`, `1h 45m`, `1h45`, `2h` y minutos directos (`105`).
   - Planes desde 7 días hasta > 24 semanas: en horizontes > 24 semanas comienza **esta misma semana** (bloque progresivo inicial de 24 semanas) y coloca también la carrera objetivo en su fecha.
   - Validación explícita con mensajes de error en español dentro del modal, `writeBatch` fragmentado (máx. 350 operaciones/lote) y navegación automática del calendario al mes de la primera sesión creada.

5. **Seguridad y modelo de datos (`firestore.rules`):**
   - `athleteProfiles/{uid}`: lectura/escritura solo por el propietario con validación estricta de rangos (`previousHalfTimeSec` 3600–18000, `vdot` 25–85, `weeklyDays` 3–6, `currentWeeklyKm` 10–150).
   - `plannedWorkouts/{workoutId}`: propiedad inmutable (`ownerId == request.auth.uid`), validación de rangos y campos `syncedToIntervals` / `intervalsEventId` protegidos para gestión del servidor.
   - `syncedActivities/{activityId}` y `wellnessLogs/{logId}`: solo lectura por propietario; escritura exclusiva del servidor (`firebase-admin`).
   - `privateIntegrations/{uid}`: denegada por completo a clientes; almacena las API keys de Intervals.icu únicamente en el backend.

---

## Desarrollo local y verificación

Requisitos: Node.js 22+ (o `bun`).

```bash
# Instalar dependencias
bun install

# Desarrollo frontend (Vite)
bun run dev

# Comprobación de tipos, build de producción y sintaxis del servidor
npx tsc --noEmit && bun run build && node --check server.js

# Arrancar servidor de producción (sirve dist/ y /api/*)
npm start
```

---

## Despliegue en Cloud Run

```bash
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy ritmo21 \
  --project="expanded-fragment-jlhpf" \
  --source . \
  --no-build \
  --base-image=nodejs22 \
  --run-upload \
  --region="europe-west2" \
  --allow-unauthenticated \
  --max=1 \
  --no-cpu-boost \
  --labels=managed-by=antigravity \
  --quiet
```

---

## Seguridad

- Ninguna clave privada ni API key de **Intervals.icu** se almacena en el repositorio.
- Las credenciales de usuario se guardan exclusivamente en el servidor en la colección `privateIntegrations/{uid}` de Firestore, inaccesible desde el cliente.
- `firebase-applet-config.json` contiene únicamente identificadores públicos del cliente web de Firebase protegidos por `firestore.rules` y los dominios autorizados de Firebase Auth.
