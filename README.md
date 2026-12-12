# MarketSurfing — PWA

Aplicación web progresiva que implementa el modelo UML del TP *MarketSurfing — Plataforma Geolocalizada de Comparación y Optimización de Compras* (Ingeniería de Software II).

Todo funciona **dentro del dispositivo** (celular o notebook): cuentas, base de datos y cálculos. No hay servidor ni nube. Los precios incluidos son **de demostración** (simulados con fines académicos).

## Publicar en GitHub Pages (gratis)

1. Creá un repositorio en GitHub (por ejemplo `marketsurfing`) y subí **todo el contenido de esta carpeta** a la raíz (incluido el archivo oculto `.nojekyll`).
2. En el repositorio: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, rama `main`, carpeta `/ (root)` → **Save**.
3. En uno o dos minutos queda en `https://TU_USUARIO.github.io/marketsurfing/`.
4. En el celular abrí esa dirección con Chrome (Android) o Safari (iPhone) y elegí **Instalar app** / **Agregar a pantalla de inicio**.

> La app necesita HTTPS (GitHub Pages lo da) para cifrar, usar el GPS y funcionar sin conexión. También sirve Netlify o cualquier hosting estático.

### En una notebook o PC

Funciona igual que en el celular: abrí la dirección publicada con Chrome, Edge, Firefox o Safari. En Chrome/Edge podés instalarla con el ícono **Instalar** de la barra de direcciones y queda como una aplicación más. En pantallas anchas el menú pasa a una barra lateral.

- Cada navegador y cada equipo tiene su propia base local: las cuentas del celular no aparecen en la notebook. Para llevar tus datos usá **Seguridad y cuenta → Descargar copia de seguridad cifrada** y, en el otro equipo, **Restaurar copia** en la pantalla de ingreso.
- El GPS de una notebook suele ser impreciso: conviene usar la ubicación manual (por ejemplo «Bouchard 2855, Caseros»). Los aportes por voz, texto o cartel necesitan estar dentro de la geocerca de 150 m de la sucursal, así que normalmente se hacen desde el celular.
- Para probarla sin publicarla: `python3 -m http.server 8080` dentro de la carpeta y abrir `http://localhost:8080`.

## Qué incluye (trazabilidad con el TP)

| CU / SF | Pantalla | Notas de implementación |
|---|---|---|
| SF-01 Obtener Ubicación | Control de ubicación (en Precios, Buscar, Reportes) | GPS o dirección (geocodificación); E-1 ubicación no válida; las coordenadas se descartan tras su uso (RNF-03) |
| SF-02 Iniciar Sesión | Ingreso | Contraseña o biometría; 5 intentos fallidos seguidos bloquean 15 min, con aviso de intentos restantes; código de recuperación; identificador seudónimo |
| CU-01 Gestionar Listas | Listas | Pasos 1–7; cada guardado es una versión con fecha y motivo; baja (A-1); restaurar como versión nueva, motivo «restauración» (A-2); selector de marca con equivalentes con precio y «cualquier marca», sin excluidas (A-3); validación (E-1) |
| CU-02 Consultar Precios de un Producto | Precios por producto | Radio por SF-01 o «Todos los comercios» (A-1); orden por precio de hoy (R1–R4); E-1 ubicación; E-2 sin precios: ampliar radio, todos los comercios o «cualquier marca»; respeta exclusiones |
| CU-03 Optimizar Compra | Buscar | Un día (hoy u otro), «Mis días» o toda la semana; un día: mapa y listado; varios días: tabla comercio × día (pantalla ancha) o pestañas por día (celular); repartir en hasta 3 comercios (A-1, E-3); recalcular sin faltantes (A-2); vuelta desde CU-04 (A-3); perfil progresivo (RNF-18) |
| CU-04 Optimizar Marcas | Buscar → detalle → «Ahorrar más…» (EP_AhorroPorMarcas, paso 8) | Ahorro objetivo y modo experto por gamas (A-1 gamas sin calificar); nada aprobado (A-2); sin propuestas (E-1); nunca propone marcas excluidas; una sola versión nueva con motivo «cambio de marca» |
| CU-05 Gestionar Perfil | Más → Mi perfil | Secciones con resumen; agregar, modificar o quitar; guardar con validación (E-1) y confirmación; medios de pago y socios (nunca números), disponibilidad, exclusiones (cadenas, sucursales, marcas, productos de una marca, marca por categoría), gamas; «Colaboración» (A-1) |
| CU-06 Aportar Datos de Mercado | Más → Aportar datos | Voz/texto, foto de cartel, ticket (A-1, sin geocerca) y carga manual (A-2, nivel 2 o Administrador); geocerca de 150 m (E-1); contenido ilegible (E-2); borrador revisable (paso 9); inválido (E-3); fuera de rango confirmado sin puntos (A-3); promociones con su vigencia o 7 días |
| CU-07 Consultar Promociones | Promociones | Calendario cadena × día de medios de pago y promociones de los comercios con todos sus datos; cambiar filtros (A-1); sin resultados (E-1) |
| CU-08 Consultar Reportes | Reportes | Índice por marca; índice de una sucursal o cadena sobre la canasta general o una lista propia; indicadores de la zona (variación por rubro y mapa de promociones); muestra insuficiente (A-1); «Mis compras» (A-2); E-1 ubicación; E-2 sin tickets |
| CU-09 Sincronizar Fuentes | Más → Sincronizar fuentes (Administrador) | Recorrido por fuente; reintentos con espera creciente y fuente desactualizada (E-1); cuarentena de lotes corruptos (E-2); versiones nuevas sin sobrescribir; el Planificador la ejecuta una vez por día |
| CU-10 Administrar Colaboración | Más → Administración (Administrador) | «Cuentas y niveles» (el propio nivel no puede cambiarse, E-1); «Aportes» (A-1): recientes y dudosos, baja con motivo, deja de usarse, descuenta puntos y conserva el registro |

### Promociones (`js/core/promos.js`)

Modelo y reglas de aplicación idénticos a la sección 4.6 del TP: promociones del comercio (producto, cualquier marca, categoría o toda la tienda; NxM, 2da unidad, % o precio especial; cantidad mínima, máximo de unidades, días, vigencia, programa de socios y otra condición) y de medios de pago (emisor, tipo, red, %, tope por compra/semana/mes, compra mínima, descuento en caja o reintegro). En cada detalle de la búsqueda se informa la promoción aplicada y el motivo por el que no se aplicaron las demás.

### Roles

| Rol | Puede |
|---|---|
| Comprador | Listas, precios por producto, búsqueda, marcas, perfil, promociones, reportes |
| Colaborador nivel 1 | Además: aportar por voz o texto, foto de cartel y ticket (CU-06). Se obtiene aceptándolo en *Mi perfil → Colaboración* |
| Colaborador nivel 2 | Además: carga manual de cadenas, sucursales, productos, precios y promociones (CU-06, A-2). Lo asigna el Administrador (CU-10) |
| Administrador | Todo, más sincronización (CU-09) y administración de la colaboración (CU-10). Es la primera cuenta creada en el dispositivo |

### Ayuda en pantalla

Cada pantalla tiene un botón **?** que explica qué hace y cómo usarla; los campos con **ⓘ** muestran una explicación ampliada, y en la notebook los botones, campos y tarjetas muestran un aviso al pasar el mouse.

Cada pantalla muestra una etiqueta discreta con los pasos de la especificación que implementa (por ejemplo `CU-03 · pasos 1–9 · A-1 · A-2 · A-3`).

### Adaptaciones por ser 100 % local

- **Servicios externos** del modelo: GPS real del teléfono; «Servicio IA (LLM)» → intérprete local de texto (no envía datos); «Cron Daemon» → sincronización automática una vez por día al abrir la app.
- **Administrador**: la primera cuenta creada en el dispositivo.
- **Catálogo de demostración**: unos 100 productos genéricos (≈280 con sus marcas) y unas 200 sucursales en CABA y el conurbano, con 12 meses de historia.
- **Direcciones**: la búsqueda en línea usa Georef (servicio oficial de normalización de direcciones de Argentina) y, si no encuentra, OpenStreetMap. Sin conexión se ofrece una lista de barrios y localidades.
- **Mapas**: calles y barrios de OpenStreetMap (las teselas vistas se guardan para usarlas sin conexión); sin conexión se dibuja un mapa simplificado con distancias.
- **Precios Claros**: el navegador no puede descargar el dataset directamente; se descarga el .zip de SEPA y se importa desde CU-08 filtrando por radio.
- **Presencia simulada** (Seguridad y cuenta → Demostración): permite mostrar CU-06 sin estar en un local; esos reportes no suman puntos.

## Seguridad

- Contraseñas: mínimo 10 caracteres, se rechazan comunes y las que contienen el usuario.
- Cifrado: cada cuenta tiene una clave aleatoria AES-256-GCM que cifra listas, perfil y actividad. Esa clave se guarda envuelta con una clave derivada de la contraseña (PBKDF2-SHA256, 600.000 iteraciones) y con otra derivada del **código de recuperación** (120 bits). Sin contraseña ni código, los datos no se pueden leer.
- Huella/rostro: passkey con la extensión **PRF** (Chrome Android, Safari iOS 18+); la huella desenvuelve la misma clave. Si el equipo no soporta PRF, la opción no se ofrece.
- Bloqueo automático por inactividad (configurable) y al volver de segundo plano; demora creciente tras 5 intentos fallidos.
- Sin `innerHTML` con datos: toda la interfaz se construye con nodos de texto. Content-Security-Policy estricta, sin scripts de terceros, sin referrer.
- Ubicación sólo en memoria (RNF-03); no se guardan historiales de ubicación.
- Copia de seguridad cifrada descargable y eliminación de cuenta.

## OCR real (opcional)

Sin el motor instalado, CU-07 usa un formulario asistido. Para OCR en el teléfono, agregá [Tesseract.js](https://github.com/naptha/tesseract.js) v5 en `vendor/tesseract/`:

```
vendor/tesseract/tesseract.min.js
vendor/tesseract/worker.min.js
vendor/tesseract/core/          (archivos de tesseract.js-core: tesseract-core*.wasm.js)
vendor/tesseract/lang/spa.traineddata.gz
```

Con npm: `npm i tesseract.js @tesseract.js-data/spa` y copiar `node_modules/tesseract.js/dist/{tesseract.min.js,worker.min.js}`, `node_modules/tesseract.js-core/*` a `core/` y `node_modules/@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz` a `lang/`. Se descarga al primer uso y queda guardado para usarse sin conexión.

## Estructura

```
index.html, manifest.webmanifest, sw.js   PWA (sw.js se genera con: node tools/build-sw.mjs)
css/app.css                                estilos (claro/oscuro, letra ajustable)
js/core/      crypto, auth, userdata (cifrado), idb, engine (motor), geo, nlp, ocr
js/data/      catalog (IndexedDB), demo-seed, sepa (lector ZIP/CSV)
js/app/       session, nav, sync, listsvc, backup
js/views/     una vista por caso de uso
js/ui/        DOM seguro, componentes, mapa SVG, gráficos, selectores
```

Después de modificar archivos, regenerá `sw.js` (`node tools/build-sw.mjs`) para que los celulares reciban la nueva versión.
