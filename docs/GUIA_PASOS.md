# Guía V2 — ejecución selectiva

Lee solo la fila del paso autorizado y las referencias indicadas. Cada fila es un entregable independiente. Los nombres de archivos se crean solo cuando el paso lo requiere. 
**Prompt reutilizable:** «Implementa únicamente el paso [ID] de docs/GUIA_PASOS.md. Sigue AGENTS.md y PROGRESS.md; consulta solo los contratos y pruebas referenciados. Antes de editar, planifica archivos y verifica dependencias. Ejecuta las comprobaciones aplicables, registra hechos y pendientes en PROGRESS.md. No avances ni ejecutes Git. Si una decisión no está cerrada, solicita aclaración». No necesitas pegar en el chat la documentación completa.

## Fase 0/1 — base
| ID | Entregable / archivos | Consulta y criterio de aceptación |
|---|---|---|
| 0.1 | Sincronizar Markdown V2, conservar V1 fuera del flujo activo; README, AGENTS, PROGRESS | Verificar copia y contratos. Revisar decisiones de detalle y estado real. Solo documentación, sin SQL ni TypeScript. |
| 1.1 | Revisar monorepo, .gitignore, README, PROGRESS | Arquitectura Capas. Esqueleto y exclusiones coherentes; sin secretos/archivos vacíos nuevos. |
| 1.2 | Inventario schema.sql y seed.sql V1, solo lectura | DB_CONTRACT / SQL. Detectar DROP/TRUNCATE y confirmar qué se ejecutó realmente; no tocar datos reales. |
| 1.2.1 | backend/src/db/schema.sql y seed.sql V2; instalación directa en base vacía proteccion_animal_dev, conservar base anterior | DB_CONTRACT / TESTING SQL. Seis tablas, recuentos, ocho restricciones y rollback. VERIFICADO según PROGRESS; no repetir ni crear migraciones. |
| 1.3 | backend package.json/lock/tsconfig/.env.example; .nvmrc; app_init/server.ts, creación app y configPipeline.ts; IDBService/PostgresDBService y modelos útiles | Arquitectura Capas/Seguridad, API AUTH health, TESTING Infra. Node/TS compatibles; strict, env validado, DB pool y transacciones, GET health 200/503, no stack, scripts dev/build/start/typecheck; sin negocio. |
| 1.4 | backend Vitest/Supertest, tests unit/integration, ESLint/Prettier, scripts test/test:integration/lint/format | TESTING Infra. DB _test aislada, app importable sin listen, tests reales health y rollback; ampliar cobertura SQL pendiente según TESTING; ejecutar npm ci/build/typecheck/lint/tests. |

## Fase 2 — backend
| ID | Entregable / archivos | Consulta y criterio |
|---|---|---|
| 2.1 | publicZone/auth: AuthController/AuthService/UsersRepository/JwtTokenService/PasswordHasherService, routes/models; _shared_ middlewares auth/role/csrf; env y tests | AUTH, Arquitectura Seguridad, TESTING Auth, ADR-004/009. Registro, login, me, csrf, logout, rate limit/CAPTCHA, cookie y roles, no escalada ni fugas. |
| 2.1.1 | auth: UsersController/UsersService/rutas/DTO, tests/users | AUTH usuarios, TESTING Auth. ADMIN list/patch role/active, último ADMIN protegido incluso concurrencia, no hashes. |
| 2.2.1 | adoptions: AnimalsController/AnimalsService/AnimalsRepository/rutas/modelos/DTO | ADOPTIONS catálogo, DB animals/requests/history, TESTING Adopciones. GET, POST/PATCH/DELETE ADMIN; archivo cierra abiertas y registra historial, acceso archivadas ADMIN, estado no editable. |
| 2.2.2 | adoptions: AdoptionRequestsController/Service/Repository, historial, routes/models | ADOPTIONS, OD-02, TESTING Adopciones. Crear/listar solicitudes propias, transición e historial; locks misma fila animal, dos clientes PostgreSQL reales, rollback, sin motivation. |
| 2.3.1 | catColonies: MapReportsController/Service/Repository, routes/models | MAP reportes, OD-01/04, TESTING Mapa. GET/POST/PATCH/DELETE, privacidad completa, publicación inmediata, moderación/archivo. |
| 2.3.2 | catColonies: ColonyNotesController/Service/Repository, routes/models | MAP notas, OD-03, TESTING Mapa. Lectura, alta y edición propia, rol/autor/colonia/archivo y concurrencia. |
| 2.4 | adaptadores/servicios/rutas geocode y breeds, env/tests | INTEGRATIONS, TESTING Integraciones, ADR-010. Elegir proveedor y verificar condiciones primero; timeout/fallback, caché/límites, sin coordenadas privadas ni claves cliente. |

## Fase 3 — frontend base
| ID | Entregable / archivos | Consulta y criterio |
|---|---|---|
| 3.1 | Angular 22 standalone, package/lock/angular.json/tsconfig, src/main.ts/index.html/styles.css, app_init y environments, proxy /api | Arquitectura Stack/Angular, ADR-002, TESTING Angular. Verificar versiones mantenidas y compatibilidad real, strictTemplates, npm ci/ng build/ng serve, bootstrap/leaflet, tests/lint. Sin secretos. |
| 3.2 | _shared_/models, api-backend.service, session-state.service, has-role.directive; auth.service, guards, app.config y error interceptor | AUTH, Arquitectura Angular/Seguridad, TESTING Angular. /me y CSRF, estados sesión, relativo /api, no Bearer/storage, 401/403, guards esperan, input() reactiva sin vistas duplicadas. |
| 3.3 | navbar y login-register (TS/HTML/CSS), IFormAuth, rutas | AUTH, TESTING Angular/Auth E2E. Signal Forms, CAPTCHA, errores y carga, registro/logins/logout tres roles, accesibilidad y restauración/caducidad. |

## Fase 4 — vistas y entrega
| ID | Entregable / archivos | Consulta y criterio |
|---|---|---|
| 4.1 | adoptions: IAnimal/IAdoptionRequest, animals/adoptions/adoption-state/breeds services, catalog/animal-detail/my-requests, rutas | ADOPTIONS/INTEGRATIONS, TESTING Angular/Adopciones. Filtros, detalle, solicitudes USER AVAILABLE (HasRole + @if), historial sin notas privadas, CAPTCHA, 409/fallback, no motivation. |
| 4.2.1 | admin-animals y servicios/rutas | ADOPTIONS catálogo, TESTING Adopciones. ADMIN alta/edición/archivo con confirmación; incluir archivados, no editar status; público no ve archivo. |
| 4.2.2 | admin-requests y servicios/rutas | ADOPTIONS solicitudes, TESTING Adopciones. Transiciones válidas, notas ADMIN, confirmación y conflicto 409, refrescar animal/expedientes tras respuesta. |
| 4.2.3 | auth/views/admin-users y servicio/ruta | AUTH usuarios, TESTING Auth. Cambios role/active, error último ADMIN, revalidar sesión al cambiar rol propio, no hashes. |
| 4.3.1 | catColonies: IMapReport, map-reports/map-state, geocode, map-view y subcomponentes/rutas | MAP/INTEGRATIONS, TESTING Mapa/Angular. Leaflet filtros/clic/geocode, avisos propios, ADMIN colonias/moderación/archivo, no geocode colonia, atribución, limpieza y alternativa textual. |
| 4.3.2 | IColonyNote, servicio/vista colony-notes | MAP notas, TESTING Mapa. VOLUNTEER/ADMIN autorizados, panel por selección/rol; purgar datos al cambiar sesión, no edición ajena. |
| 4.4 | README, PROGRESS, tests Playwright y auditoría | TESTING Entrega. npm ci/build/typecheck/lint/test ambos, SQL verificado, flujos E2E, secretos, dependencias, HTTPS/CSRF/CAPTCHA, permisos, accesibilidad y límites documentados; sin despliegue no autorizado. |
 
**Puertas:** 0.1 revisado antes de 1.2.1; 1.2.1 verificado antes de 1.3; 1.3–1.4 antes de Fase 2; 2.1 antes de 3.2; endpoints verificados antes de sus vistas. Si se divide un paso, documentar alcance y pedir autorización. Las pruebas no realizadas son pendientes o bloqueos, no éxitos.
