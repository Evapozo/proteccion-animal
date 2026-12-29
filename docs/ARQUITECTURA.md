# Arquitectura V2 — contrato operativo

## Alcance y stack
Una protectora. Registro/login/logout, roles, catálogo y solicitudes auditadas, administración de usuarios/animales, mapa LOST/SIGHTING/COLONY, notas y moderación, geocodificación y razas. Sin motivación de solicitud, MFA, refresh tokens, asignación individual de colonias, métricas/PDF, microservicios, ORM ni NgRx. Referencia: Angular 22 (Signal Forms), Node 24 LTS (>=24.15, validar matriz), TS 6.0.x frontend, backend TS compatible; fijar parches mantenidos y lockfiles al inicializar. Bootstrap 5, Leaflet/OSM, Express, pg, bcryptjs, jsonwebtoken, Zod, Helmet, cookies y rate limiting. Vitest/Supertest/Playwright, ESLint/Prettier.

## Capas y estructura
Backend: routes → middleware → controllers → services → repositories → PostgresDBService → PostgreSQL. App separada de listen para pruebas. Controllers no contienen reglas complejas; servicios coordinan autorización/transacciones; repositorios SQL parametrizado. IDBService gestiona pool y withTransaction con un cliente, BEGIN/COMMIT/ROLLBACK y finally release.
- `backend/src/app_init/server.ts`, `config_pipeline_express/configPipeline.ts`; `db/migrations/`.
- `modules/_shared_/middlewares/{authMiddleware.ts,csrfMiddleware.ts,roleMiddleware.ts}`, `services/{CsrfService.ts,RateLimiter.ts}`, `db/{IDBService.ts,PostgresDBService.ts}`, `http/sessionCookies.ts` y `models/` para tipos/errores compartidos.
- `modules/publicZone/auth/`: `controllers/AuthController.ts`, `services/{AuthService.ts,CaptchaService.ts,JwtTokenService.ts,PasswordHasherService.ts}`, `repositories/UsersRepository.ts`, `models/`, `routes/` y `dependencies.ts`. Otros módulos de dominio usan controllers/services/repositories/models/routes según necesidad. No crear archivos vacíos.
Frontend: `frontend/src/app_init/{app.config.ts,app.routes.ts,routes/}`, `environments/`, `modules/{_shared_,auth,adoptions,catColonies}/` con controllers/services, models, views (.ts/.html/.css separados). `session-state.service.ts` solo en _shared_; adoption-state y map-state en sus módulos. Vistas login-register, navbar, catalog, animal-detail, my-requests, admin-animals, admin-requests, admin-users, map-view y subcomponentes si crece.

## Roles y OD
| Rol | Acceso |
|---|---|
| ANÓNIMO | Catálogo y LOST/SIGHTING públicos |
| USER | Lo público, solicitudes propias, crear avisos, resolver/reabrir propios |
| VOLUNTEER | Lo público + colonias OPEN no archivadas, leer/añadir notas y editar propias; no adopciones/usuarios/estructura |
| ADMIN | Lo público, animales, expedientes, usuarios, colonias, reportes y moderación de notas |
Roles explícitos, no herencia automática; autorización de endpoint y objeto en backend.

- **OD-01:** excluir COLONY de todas las respuestas, búsquedas, filtros, conteos y cachés para público/USER. VOLUNTEER solo activas no archivadas; ADMIN incluye resueltas y archivadas según contrato. DTO por allowlist; sin filtraciones indirectas. No usar difuminado.
- **OD-02:** AVAILABLE mientras hay candidaturas abiertas. PENDING → IN_REVIEW → APPROVED/REJECTED; CLOSED terminal automático para abiertas restantes si otra se aprueba o se archiva animal. En todas las altas/transiciones/archivo, bloquear primero fila del animal `SELECT FOR UPDATE`, releer estados/permisos, bloquear solicitudes en orden estable. Un solo cliente pg: aprobar + ADOPTED + cierres + historial; archivar + cierres + historial. Nunca cambiar REJECTED/APPROVED/CLOSED. Conflicto 409; no reabrir adopción.
- **OD-03:** VOLUNTEER no requiere asignación individual; escribe solo en colonia activa y edita únicamente nota propia. ADMIN gestiona notas según contrato.
- **OD-04:** LOST/SIGHTING aparecen OPEN inmediatamente, con coordenadas exactas del incidente y sin domicilios/datos personales innecesarios. Autor USER o ADMIN cambia estado; ADMIN modera/archiva. Tipo, autor y protección son controlados por servidor.

## Seguridad
JWT firmado con algoritmo permitido, iss/aud/sub/jti/exp, 30 min sin refresh; cookie HttpOnly host-only SameSite=Lax Path=/ Secure en producción. Nunca token en JSON, localStorage ni Bearer. Consultar cuenta activa/rol actual en DB; no confiar en rol del JWT. Logout borra cookies; un token robado puede seguir vigente hasta expirar (también si se reactiva una cuenta antes de caducar). HTTPS, mismo origen, proxy /api en dev, no CORS abierto.
CSRF double submit firmado HMAC con secreto independiente, ligado a jti o nonce pre-sesión aleatorio firmado HttpOnly y breve; GET /auth/csrf inicializa; cookie XSRF-TOKEN legible por Angular + X-XSRF-TOKEN, comprobar igualdad, firma, vínculo, expiración y origen en todas las mutaciones, incluso registro/login/logout. Rotar tras login; eliminar pre-sesión. No transmitir a terceros. Cache-Control: no-store para sesión y datos privados/por rol. Limpiar datos sensibles ante logout/cambio de identidad/rol.
Contraseñas nuevas >=15 caracteres, <=72 bytes UTF-8 bcrypt sin truncar; coste 12 sujeto a medición. Login genérico, verificar hash dummy para usuarios inexistentes, rate limit IP/cuenta, sin bloqueo permanente. CAPTCHA servidor en registro/login/adopción, validar contexto/vigencia; test por inyección, nunca bypass prod. Zod estricto, Helmet, límites JSON, errores sin stack, secretos en backend/.env (plantilla backend/.env.example). No log de secretos/notas/coordenadas privadas.
Administrar role/active únicamente ADMIN, proteger último ADMIN activo con serialización de cambios y revalidación de actor. Archivo lógico terminal, sin restaurar. Ver [DB_CONTRACT](DB_CONTRACT.md) y [API_CONTRACT](API_CONTRACT.md).

## Angular
Standalone, inject(), input()/output(), signal privado/asReadonly, computed, linkedSignal si dependiente, effect solo efectos secundarios. loadComponent, ResolveFn cuando se necesite precarga; httpResource para lecturas compatibles y HttpClient mutaciones. Fuente de verdad única; invalidar tras mutaciones; @if, @for con track, @switch. Signal Forms uniforme; alternativa si incompatibilidad aprobada. HasRoleDirective estructural propia (input(), TemplateRef, ViewContainerRef; reactiva, no duplicar vistas). StatusBadgeDirective atributo solo si aporta valor. Guards esperan restauración sesión; 401 limpia sesión/privados, 403 no logout. Accesibilidad, carga/error/vacío, no reintentar escrituras automáticamente.

## Integraciones
Backend proxy de geocode y breeds, destino fijo, timeout, caché limitada, límites, sin claves frontend; degradación sin impedir núcleo. Geocodificación explícita solo avisos, colonias por clic/manual. Leaflet atribución, limpiar mapa/listeners, lista alternativa. No enviar coordenadas privadas a geocode/razas; evaluar privacidad de mosaicos/proveedor antes de publicar. Condiciones de uso pendientes.
