# PROGRESS.md — Portal de Adopcion, Perdidos y Colonias Felinas

Seguimiento incremental del proyecto. Se actualiza al finalizar cada paso.

## Convencion de estado
- `[x]` Completado
- `[ ]` Pendiente

## Pasos

### Fase 1 — Inicializacion del monorepo y base de datos PostgreSQL
- [x] **1.1 — Estructura raiz y control de progreso**
  - Completado: creados `.gitignore`, `README.md` y `PROGRESS.md` en la raiz.
  - Completado: creado el esqueleto de carpetas oficial y adaptados los nombres de carpetas a ingles segun la estructura actual del repositorio.
  - Estructura actual (backend): `backend/src/app_init/config_pipeline_express/`, `backend/src/db/`, `backend/src/modules/_shared_/controllers/DbServices/`, `backend/src/modules/_shared_/models/`, `backend/src/modules/publicZone/auth/{controllers,services,models}/`, `backend/src/modules/publicZone/adoptions/{controllers,models}/`, `backend/src/modules/operationalZone/catColonies/{controllers,models}/`.
  - Estructura actual (frontend): `frontend/public/images/`, `frontend/src/environments/`, `frontend/src/app_init/routes/adoptions/guards/`, `frontend/src/app_init/routes/catColonies/guards/`, `frontend/src/modules/_shared_/{controllers/services,models,views/navbar}/`, `frontend/src/modules/auth/{controllers/services,models/formModels,views/login-register}/`, `frontend/src/modules/adoptions/{controllers/services,models,views/{catalog,animal-detail,my-requests,admin-requests}}/`, `frontend/src/modules/catColonies/{controllers/services,models,views/map-view}/`.
  - Pendiente dentro del paso: ninguno.
- [ ] **1.2 — Esquema SQL y datos semilla en PostgreSQL**
  - Pendiente: crear `backend/src/db/schema.sql` (5 tablas exactas con CHECK/FK) y `backend/src/db/seed.sql` (usuarios USER/VOLUNTEER/ADMIN, 4 animales, 3 reportes LOST/SIGHTING/COLONY) y verificar ejecucion en PostgreSQL.
- [ ] **1.3 — Esqueleto base del servidor Express en TypeScript y servicio PostgreSQL**
  - Pendiente: inicializar backend TS (`package.json`, `tsconfig.json`, `.env.example`), pipeline Express (`server.ts`, `configPipeline.ts`), modelos compartidos, `IDBService.ts`/`PostGressDBService.ts` y endpoint `GET /api/health`.

### Fase 2 — Backend REST (TypeScript): Autenticacion, Adopciones y Mapa
- [ ] **2.1 — Autenticacion JWT, Value Objects y Middlewares de Roles**
  - Pendiente: implementar `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, middlewares auth/roles y modelos/servicios de auth.
- [ ] **2.2 — Endpoints de Catalogo de Adopcion y Solicitudes con Transaccion (OD-02)**
  - Pendiente: implementar endpoints de animales/solicitudes y transaccion SQL en aprobacion (`APPROVED` -> animal `ADOPTED` + resto `CLOSED`).
- [ ] **2.3 — Endpoints de Mapa Interactivo y Colonias Felinas (OD-01, OD-03, OD-04)**
  - Pendiente: implementar endpoints de `map_reports`/notas con privacidad de colonias, permisos de voluntario y publicacion inmediata de LOST/SIGHTING.

### Fase 3 — Frontend Angular: Base, Autenticacion y Guards
- [ ] **3.1 — Creacion del proyecto Angular Standalone, Bootstrap 5 y Leaflet**
  - Pendiente: generar frontend Angular standalone, instalar/configurar Bootstrap y Leaflet, crear `app_init` y `environments`.
- [ ] **3.2 — Modelos, Servicios Compartidos, Interceptor y Guards por Zona**
  - Pendiente: crear servicios compartidos/auth, interceptor JWT y guards por rol/ruta.
- [ ] **3.3 — Navbar dinamico y pantallas de Login y Registro**
  - Pendiente: crear navbar compartido y vista login-register con Reactive Forms y rutas.

### Fase 4 — Frontend Angular: Adopciones, API de Razas, Mapa Leaflet y Panel Admin
- [ ] **4.1 — Catalogo de Adopcion, Detalle, Solicitudes y API Externa de Razas**
  - Pendiente: vistas/servicios de adoptions + consumo API externa de razas con manejo de carga/errores.
- [ ] **4.2 — Gestion de Animales y Aprobacion de Solicitudes para ADMIN (OD-02)**
  - Pendiente: vista admin-requests protegida por rol y reflejo de transicion OD-02.
- [ ] **4.3 — Mapa Interactivo Leaflet + OSM, Alta de Reportes y Seguimiento de Colonias**
  - Pendiente: vista map-view con filtros, alta por clic en mapa, cambio a RESOLVED y notas para VOLUNTEER/ADMIN.
- [ ] **4.4 — Revision Final de Integracion, Seguridad y Documentacion para Entrega**
  - Pendiente: auditoria final (sin secretos/.env rastreados), verificacion end-to-end, compilaciones limpias y documentacion final.

## Notas
- No se ha creado codigo de backend/frontend en este paso (solo estructura y documentacion).
- No se han ejecutado comandos de Git.
