# **Guía de Ejecución Paso a Paso — Portal de Adopción, Perdidos y Colonias Felinas**

# **Reglas de Oro Antes de Ejecutar Cada Paso**

* Ejecutar **un único paso por turno**, revisando archivos creados antes de pasar al siguiente.  
* Respetar estrictamente la estructura de carpetas oficial (`app_init/`, `modulos/`, `_shared_/`) y los contratos definidos en el documento "Decisiones y Arquitectura Base".  
* Prohibido inventar tablas, columnas, rutas o roles fuera de especificación.  
* Prohibido exponer claves/secretos en el frontend o subir `.env` reales al repositorio.  
* Prohibido que la IA ejecute comandos `git commit`, `git push` o modifique la configuración de Git.  
* Al finalizar cada paso, actualizar obligatoriamente `PROGRESS.md` indicando qué está completado y qué queda pendiente.

# **Fase 1 — Inicialización del Monorepo y Base de Datos PostgreSQL**

## **Paso 1.1 — Estructura raíz y control de progreso**

* **Objetivo:** Crear el repositorio único (monorepo) `portal-mascotas` listo para entregar al profesor con los archivos de gobernanza en raíz y el esqueleto inicial de directorios según las convenciones de clase.  
* **Archivos a crear:** `.gitignore` (ignorando `node_modules/`, `.env`, `.env.*`, `!.env.example`, `.angular/`, `dist/`, `backend/dist/`), `README.md` y `PROGRESS.md` (listado de pasos 1.1 a 4.4 marcados como pendientes).  
* **Criterio de verificación:** Estructura de carpetas raíz limpia sin archivos sensibles ni `node_modules` rastreados.  
* **Prompt exacto para ejecutar:**  
  "Crea los archivos raíz del monorepo `portal-mascotas`: `.gitignore` (ignorando `node_modules/`, `.env`, `.angular/`, `dist/`), `README.md` y `PROGRESS.md` con el listado de pasos 1.1 a 4.4 marcados como pendientes, además de la estructura base de carpetas de `backend/src/` y `frontend/src/` siguiendo la arquitectura oficial. No crees aún código ni ejecutes comandos de Git."

## **Paso 1.2 — Esquema SQL y datos semilla en PostgreSQL**

* **Objetivo:** Definir exactamente las 5 tablas acordadas (`users`, `animals`, `adoption_requests`, `map_reports`, `colony_notes`) y datos iniciales para probar los 3 roles (`USER`, `VOLUNTEER`, `ADMIN`).  
* **Archivos a crear:** `backend/src/db/schema.sql` y `backend/src/db/seed.sql`.  
* **Criterio de verificación:** Ejecutar ambos scripts en PostgreSQL sin errores y comprobar que existen usuarios de prueba (`USER`, `VOLUNTEER`, `ADMIN`), 4 animales en catálogo y 3 reportes en el mapa (uno de cada tipo: `LOST`, `SIGHTING`, `COLONY`).  
* **Prompt exacto para ejecutar:**  
  "Crea `backend/src/db/schema.sql` con las 5 tablas exactas (`users`, `animals`, `adoption_requests`, `map_reports`, `colony_notes`), sus restricciones `CHECK` y claves foráneas, y `backend/src/db/seed.sql` con usuarios de prueba (`USER`, `VOLUNTEER`, `ADMIN`), 4 animales y 3 reportes en el mapa (uno de cada tipo). Actualiza `PROGRESS.md`."

## **Paso 1.3 — Esqueleto base del servidor Express en TypeScript y servicio PostgreSQL**

* **Objetivo:** Inicializar `/backend` en TypeScript (`package.json`, `tsconfig.json`, `.env.example`), el pipeline de Express (`app_init/`) y la abstracción de base de datos (`IDBService.ts` y `PostGressDBService.ts`) con ruta de salud `GET /api/health`.  
* **Archivos a crear:**  
  * `backend/package.json`, `backend/tsconfig.json`, `backend/.env.example`  
  * `backend/src/app_init/server.ts`, `backend/src/app_init/config_pipeline_express/configPipeline.ts`  
  * `backend/src/modulos/_shared_/models/errors.ts`, `Id.ts`, `Fechas.ts`, `Texto.ts`, `ResponseAPI.ts`  
  * `backend/src/modulos/_shared_/controllers/DbServices/IDBService.ts`, `PostGressDBService.ts`  
* **Criterio de verificación:** Arrancar el servidor en `/backend` y recibir respuesta `{ "status": "ok" }` en `GET /api/health` verificando conexión activa con PostgreSQL.  
* **Prompt exacto para ejecutar:**  
  "Inicializa `/backend` en TypeScript con Express, `pg`, `dotenv` y `cors`. Crea `package.json`, `tsconfig.json`, `.env.example`, `src/app_init/server.ts`, `src/app_init/config_pipeline_express/configPipeline.ts`, los modelos compartidos en `src/modulos/_shared_/models/` (`errors.ts`, `Id.ts`, `Fechas.ts`, `Texto.ts`, `ResponseAPI.ts`) y el servicio de base de datos en `src/modulos/_shared_/controllers/DbServices/` (`IDBService.ts` y `PostGressDBService.ts`) con endpoint `GET /api/health`. Actualiza `PROGRESS.md`."

# **Fase 2 — Backend REST (TypeScript): Autenticación, Adopciones y Mapa**

## **Paso 2.1 — Autenticación JWT, Value Objects y Middlewares de Roles**

* **Objetivo:** Implementar registro, login, consulta de perfil y middlewares de validación JWT y control de roles (`USER`, `VOLUNTEER`, `ADMIN`).  
* **Archivos a crear:**  
  * `backend/src/modulos/_shared_/controllers/authMiddleware.ts`, `roleMiddleware.ts`  
  * `backend/src/modulos/zonaPublica/auth/models/Cuenta.ts`, `Email.ts`, `Password.ts`  
  * `backend/src/modulos/zonaPublica/auth/services/JwtTokenService.ts`, `PasswordHasherService.ts`  
  * `backend/src/modulos/zonaPublica/auth/controllers/AuthController.ts`  
* **Endpoints cubiertos:** `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`.  
* **Criterio de verificación:** Registrar un usuario, iniciar sesión obteniendo JWT y validar respuesta de `/api/auth/me` con token válido y error `401` sin token.  
* **Prompt exacto para ejecutar:**  
  "Implementa el módulo de autenticación en TypeScript siguiendo la estructura de clase: crea `authMiddleware.ts` y `roleMiddleware.ts` en `src/modulos/_shared_/controllers/`, los modelos `Cuenta.ts`, `Email.ts`, `Password.ts` en `src/modulos/zonaPublica/auth/models/`, los servicios `JwtTokenService.ts` y `PasswordHasherService.ts` en `services/`, y `AuthController.ts` en `controllers/` para `POST /api/auth/register`, `POST /api/auth/login` y `GET /api/auth/me`. Actualiza `PROGRESS.md`."

## **Paso 2.2 — Endpoints de Catálogo de Adopción y Solicitudes con Transacción (OD-02)**

* **Objetivo:** Implementar lectura filtrada de animales, creación de solicitudes por `USER`, consulta filtrada por rol y aprobación transaccional por `ADMIN`.  
* **Archivos a crear:**  
  * `backend/src/modulos/zonaPublica/adopciones/models/Animal.ts`, `AdoptionRequest.ts`  
  * `backend/src/modulos/zonaPublica/adopciones/controllers/AnimalsController.ts`, `AdoptionRequestsController.ts`  
* **Endpoints cubiertos:** `GET /api/animals`, `GET /api/animals/:id`, `POST /api/adoption-requests`, `GET /api/adoption-requests`, `PATCH /api/adoption-requests/:id/status`.  
* **Regla crítica (OD-02):** Al pasar una solicitud a `APPROVED` (`ADMIN`), ejecutar transacción SQL (`BEGIN ... COMMIT / ROLLBACK`) en `PostGressDBService.ts` para marcar el animal como `ADOPTED` y cerrar (`CLOSED`) las demás solicitudes abiertas de ese mismo animal.  
* **Criterio de verificación:** Probar con dos solicitudes sobre un mismo animal: al aprobar una como `ADMIN`, el animal pasa a `ADOPTED` y la segunda solicitud pasa automáticamente a `CLOSED`.  
* **Prompt exacto para ejecutar:**  
  "Implementa el módulo `src/modulos/zonaPublica/adopciones/` con los modelos `Animal.ts` y `AdoptionRequest.ts` y los controladores `AnimalsController.ts` y `AdoptionRequestsController.ts`. En `PATCH /api/adoption-requests/:id/status` (solo `ADMIN`), ejecuta una transacción SQL (`BEGIN`/`COMMIT`/`ROLLBACK`) cuando el estado sea `APPROVED` para actualizar el animal a `ADOPTED` y cerrar (`CLOSED`) el resto de solicitudes abiertas del mismo animal. Actualiza `PROGRESS.md`."

## **Paso 2.3 — Endpoints de Mapa Interactivo y Colonias Felinas (OD-01, OD-03, OD-04)**

* **Objetivo:** Implementar listado con privacidad de colonias según rol, publicación inmediata de perdidos/avistamientos, cambio de estado y notas de seguimiento para `VOLUNTEER`/`ADMIN`.  
* **Archivos a crear:**  
  * `backend/src/modulos/zonaOperativa/mapaColonias/models/MapReport.ts`, `ColonyNote.ts`  
  * `backend/src/modulos/zonaOperativa/mapaColonias/controllers/MapReportsController.ts`  
* **Endpoints cubiertos:** `GET /api/map-reports`, `POST /api/map-reports`, `PATCH /api/map-reports/:id/status`, `POST /api/map-reports/:id/notes` (y lectura de notas de colonia para `VOLUNTEER`/`ADMIN`).  
* **Reglas críticas:**  
  * `OD-01`: En `GET /api/map-reports`, si el reporte es `COLONY` y el usuario es público o `USER`, difuminar coordenadas y ocultar detalles sensibles.  
  * `OD-03`: Solo `VOLUNTEER` y `ADMIN` pueden añadir notas de seguimiento; `VOLUNTEER` recibe `403` si intenta crear una colonia.  
  * `OD-04`: `LOST` y `SIGHTING` se publican directamente con estado `OPEN`.  
* **Criterio de verificación:** Verificar que un usuario público/`USER` ve la colonia con ubicación protegida, mientras `VOLUNTEER` y `ADMIN` ven detalles completos y pueden añadir notas.  
* **Prompt exacto para ejecutar:**  
  "Implementa `src/modulos/zonaOperativa/mapaColonias/` con `MapReport.ts`, `ColonyNote.ts` y `MapReportsController.ts` aplicando OD-01 (privacidad/difuminado de colonias para público/`USER`), OD-03 (`VOLUNTEER` solo consulta colonias y añade notas de seguimiento, recibiendo `403` si intenta crear colonias) y OD-04 (publicación inmediata en `OPEN` para `LOST` y `SIGHTING`). Actualiza `PROGRESS.md`."

# **Fase 3 — Frontend Angular: Base, Autenticación y Guards**

## **Paso 3.1 — Creación del proyecto Angular Standalone, Bootstrap 5 y Leaflet**

* **Objetivo:** Generar `/frontend` con Angular Standalone Components, instalar `bootstrap` y `leaflet` (`@types/leaflet`), configurar `angular.json` y crear la estructura `src/app_init/` y `src/modulos/`.  
* **Archivos a crear/modificar:**  
  * `/frontend` generado con Angular CLI (`angular.json`, `package.json`, `tsconfig.json`, `src/main.ts`, `src/styles.css`)  
  * `frontend/src/environments/environment.ts`, `environment.development.ts` (con `apiUrl: 'http://localhost:3000/api'`, sin secretos)  
  * `frontend/src/app_init/app.config.ts`, `frontend/src/app_init/app.routes.ts`  
* **Criterio de verificación:** Arrancar `ng serve` sin errores de compilación ni de estilos de Bootstrap/Leaflet.  
* **Prompt exacto para ejecutar:**  
  "Crea el proyecto Angular con Standalone Components en `/frontend`, instala `bootstrap`, `leaflet` y `@types/leaflet`, configúralos en `angular.json`, crea `environment.ts` y `environment.development.ts` con `apiUrl: 'http://localhost:3000/api'` y organiza la carpeta `src/app_init/` (`app.config.ts` y `app.routes.ts`). Actualiza `PROGRESS.md`."

## **Paso 3.2 — Modelos, Servicios Compartidos, Interceptor y Guards por Zona**

* **Objetivo:** Crear las interfaces TypeScript en `models/`, los servicios de comunicación HTTP y estado global en `_shared_/controllers/services/`, el servicio de autenticación y los Guards de ruta en `app_init/routes/`.  
* **Archivos a crear:**  
  * `frontend/src/modulos/_shared_/models/IResponseAPI.ts`  
  * `frontend/src/modulos/_shared_/controllers/services/api-backend.service.ts`, `state-global.service.ts`  
  * `frontend/src/modulos/auth/models/IUsuario.ts`, `frontend/src/modulos/auth/models/formModels/IFormAuth.ts`  
  * `frontend/src/modulos/auth/controllers/services/auth.service.ts`  
  * `frontend/src/app_init/routes/adopciones/guards/` y `frontend/src/app_init/routes/mapaColonias/guards/` (incluyendo `auth.guard.ts` y `role.guard.ts` \+ interceptor JWT en `app.config.ts`)  
* **Criterio de verificación:** Comprobar que el token JWT se envía automáticamente en las cabeceras HTTP y que los Guards bloquean accesos según el rol (`USER`, `VOLUNTEER`, `ADMIN`).  
* **Prompt exacto para ejecutar:**  
  "Crea en `frontend/src/modulos/_shared_/` los servicios `api-backend.service.ts`, `state-global.service.ts` y `IResponseAPI.ts`; en `frontend/src/modulos/auth/` los modelos `IUsuario.ts`, `formModels/IFormAuth.ts` y `auth.service.ts`; y configura en `src/app_init/` el interceptor JWT y los Guards (`auth.guard.ts` y `role.guard.ts`) en `routes/adopciones/guards/` y `routes/mapaColonias/guards/`. Actualiza `PROGRESS.md`."

## **Paso 3.3 — Navbar dinámico y pantallas de Login y Registro**

* **Objetivo:** Construir el componente `navbar` en `_shared_/views/navbar/` adaptado al rol y la vista `login-registro` en `auth/views/login-registro/` (con archivos `.ts`, `.html` y `.css` separados).  
* **Archivos a crear:**  
  * `frontend/src/modulos/_shared_/views/navbar/navbar.ts`, `navbar.html`, `navbar.css`  
  * `frontend/src/modulos/auth/views/login-registro/login-registro.ts`, `login-registro.html`, `login-registro.css`  
  * Actualización de `frontend/src/app_init/app.routes.ts`  
* **Criterio de verificación:** Iniciar sesión con los 3 usuarios semilla (`USER`, `VOLUNTEER`, `ADMIN`) y comprobar que el navbar muestra solo las opciones permitidas para cada rol.  
* **Prompt exacto para ejecutar:**  
  "Crea el componente compartido `navbar` (`navbar.ts`, `navbar.html`, `navbar.css`) en `src/modulos/_shared_/views/navbar/` y el componente `login-registro` (`login-registro.ts`, `login-registro.html`, `login-registro.css`) en `src/modulos/auth/views/login-registro/` usando Reactive Forms y Bootstrap 5 \+ CSS propio, enlazándolos en `src/app_init/app.routes.ts`. Actualiza `PROGRESS.md`."

# **Fase 4 — Frontend Angular: Adopciones, API de Razas, Mapa Leaflet y Panel Admin**

## **Paso 4.1 — Catálogo de Adopción, Detalle, Solicitudes y API Externa de Razas**

* **Objetivo:** Implementar servicios e interfaces de adopciones, consumo de API externa de razas (Dog CEO / TheCatAPI con estados de carga y error) y las vistas de catálogo, detalle con formulario de solicitud (`USER`) y listado *"Mis solicitudes"*.  
* **Archivos a crear:**  
  * `frontend/src/modulos/adopciones/models/IAnimal.ts`, `IAdoptionRequest.ts`  
  * `frontend/src/modulos/adopciones/controllers/services/animals.service.ts`, `adoptions.service.ts`, `breeds.service.ts`  
  * `frontend/src/modulos/adopciones/views/catalogo/catalogo.ts`, `catalogo.html`, `catalogo.css`  
  * `frontend/src/modulos/adopciones/views/animal-detalle/animal-detalle.ts`, `animal-detalle.html`, `animal-detalle.css`  
  * `frontend/src/modulos/adopciones/views/mis-solicitudes/mis-solicitudes.ts`, `mis-solicitudes.html`, `mis-solicitudes.css`  
  * `frontend/src/app_init/routes/adopciones/adopciones.routes.ts`  
* **Criterio de verificación:** Filtrar animales, abrir ficha de detalle con información de raza desde API externa (y verificar mensaje controlado si falla) y enviar una solicitud como `USER`.  
* **Prompt exacto para ejecutar:**  
  "Implementa el módulo `src/modulos/adopciones/`: modelos `IAnimal.ts` e `IAdoptionRequest.ts`, servicios `animals.service.ts`, `adoptions.service.ts` y `breeds.service.ts` (API externa de razas con manejo limpio de carga y errores), vistas `catalogo`, `animal-detalle` (con formulario reactivo de solicitud para `USER`) y `mis-solicitudes` (cada una con `.ts`, `.html` y `.css`), y configura `src/app_init/routes/adopciones/adopciones.routes.ts`. Actualiza `PROGRESS.md`."

## **Paso 4.2 — Gestión de Animales y Aprobación de Solicitudes para ADMIN (OD-02)**

* **Objetivo:** Incorporar en el módulo de adopciones las vistas protegidas por `roleGuard(['ADMIN'])` para gestionar fichas de animales y revisar/aprobar/rechazar solicitudes viendo el cierre automático del resto al aprobar.  
* **Archivos a crear:**  
  * `frontend/src/modulos/adopciones/views/admin-solicitudes/admin-solicitudes.ts`, `admin-solicitudes.html`, `admin-solicitudes.css`  
  * Actualización de `frontend/src/app_init/routes/adopciones/adopciones.routes.ts`  
* **Criterio de verificación:** Aprobar una solicitud como `ADMIN` y verificar en pantalla que el animal pasa a `ADOPTED` y las demás solicitudes abiertas pasan a `CLOSED`.  
* **Prompt exacto para ejecutar:**  
  "Crea la vista `admin-solicitudes` (`admin-solicitudes.ts`, `admin-solicitudes.html`, `admin-solicitudes.css`) en `src/modulos/adopciones/views/` protegida por `roleGuard(['ADMIN'])` en `adopciones.routes.ts` para revisar, aprobar o rechazar solicitudes (`PENDING` \-\> `IN_REVIEW` \-\> `APPROVED`/`REJECTED`), reflejando el cambio del animal a `ADOPTED` y el cierre (`CLOSED`) del resto de solicitudes al aprobar. Actualiza `PROGRESS.md`."

## **Paso 4.3 — Mapa Interactivo Leaflet \+ OSM, Alta de Reportes y Seguimiento de Colonias**

* **Objetivo:** Implementar el módulo `mapaColonias` con Leaflet \+ OpenStreetMap, filtros por tipo y estado, formulario de reporte capturando coordenadas con clic en el mapa \+ `address_label`, cierre como `RESOLVED` y notas de seguimiento para `VOLUNTEER` y `ADMIN`.  
* **Archivos a crear:**  
  * `frontend/src/modulos/mapaColonias/models/IMapReport.ts`, `IColonyNote.ts`  
  * `frontend/src/modulos/mapaColonias/controllers/services/map-reports.service.ts`  
  * `frontend/src/modulos/mapaColonias/views/mapa-vista/mapa-vista.ts`, `mapa-vista.html`, `mapa-vista.css`  
  * `frontend/src/app_init/routes/mapaColonias/mapaColonias.routes.ts`  
* **Criterio de verificación:** Crear un reporte haciendo clic en el mapa, filtrarlo por tipo/estado, marcarlo como `RESOLVED` y añadir una nota de seguimiento como `VOLUNTEER`.  
* **Prompt exacto para ejecutar:**  
  "Implementa el módulo `src/modulos/mapaColonias/`: modelos `IMapReport.ts` e `IColonyNote.ts`, servicio `map-reports.service.ts`, vista `mapa-vista` (`mapa-vista.ts`, `mapa-vista.html`, `mapa-vista.css`) con Leaflet \+ OpenStreetMap (filtros por tipo y estado, alta mediante clic en mapa \+ `address_label`, cambio de estado a `RESOLVED` y panel de notas visible solo para `VOLUNTEER` y `ADMIN`) y rutas en `src/app_init/routes/mapaColonias/mapaColonias.routes.ts`. Actualiza `PROGRESS.md`."

## **Paso 4.4 — Revisión Final de Integración, Seguridad y Documentación para Entrega**

* **Objetivo:** Auditar que no haya claves/secretos expuestos, verificar todos los flujos de `USER`, `VOLUNTEER` y `ADMIN` end-to-end y completar `README.md` y `PROGRESS.md` para compartir el repositorio con el profesor.  
* **Criterio de verificación:**  
  * Ningún archivo `.env` rastreado en Git; `.env.example` completo.  
  * Compilación limpia tanto de `backend` (`tsc`) como de `frontend` (`ng build`) sin errores.  
  * `README.md` con instrucciones claras de instalación, base de datos y credenciales de prueba.  
* **Prompt exacto para ejecutar:**  
  "Realiza una auditoría final del monorepo `portal-mascotas`: verifica que no existan secretos ni `.env` rastreados, comprueba que todos los archivos de la estructura oficial y del contrato estén completos y actualiza `README.md` y `PROGRESS.md` con las instrucciones de arranque y estado final del proyecto. No ejecutes comandos de Git."

