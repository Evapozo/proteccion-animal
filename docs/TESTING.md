# Pruebas y Definition of Done V2

Consultar solo la sección del paso. Vitest (unitarios), Supertest sobre app Express sin listen, PostgreSQL real aislado para constraints/concurrencia, Angular tests con herramientas compatibles, Playwright para E2E. No usar mocks como prueba de transacciones ni datos reales.

## DoD
TypeScript strict (sin any/supresiones injustificadas), tests positivos y negativos, lint, build/typecheck. Usar scripts documentados; backend previsto `npm run build`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:integration`; frontend equivalentes y `npm run test:e2e` al configurarse. En pasos documentales/SQL aplicar comprobación pertinente. Antes de reset, confirmar DB dedicada _test, distinta de dev/prod, esquema/usuario de pruebas. Tests sin secretos reales; inyectar verifier CAPTCHA/proveedor simulado solo tests. Registrar comando, salida/exit code, fallo y limitación; no habilitar bypass productivo.

## SQL (1.2 / 1.2.1)
- S01 instalación inicial: schema.sql sobre base vacía _dev/_test dedicada, después seed.sql. Confirmar seis tablas y recuentos: users 4, animals 4, adoption_requests 2, map_reports 3, colony_notes 1, adoption_request_history 3. **Verificado en proteccion_animal_dev mediante captura del usuario.**
- S02 pruebas básicas: UPDATE inválidos dentro de bloques con excepciones esperadas y ROLLBACK final. **Verificadas 8/8 en pgAdmin:** email duplicado, lat 91, COLONY desprotegida, dos APPROVED para Luna, nota en LOST, edad -1, dos solicitudes activas del mismo usuario/animal, cambio LOST→SIGHTING. No persistir los cambios.
- S03 cobertura ampliada pendiente para 1.4 en DB _test: instalación reproducible; seed rechaza DB sin sufijo permitido y DB no vacía, sin pérdida; comprobar FK huérfana, RESTRICT, email sin normalizar/vacío, lng fuera de rango, role/status/type inválidos, reglas del historial (actor y transición), contenido de fixtures y hashes compatibles. No tocar dev ni prod para estas pruebas; validar antes el destino aislado.
- S04 pruebas de servicio posteriores: actualizar updated_at, archivar sin borrado, historial append-only y coherente con solicitud, transacción y concurrencia; ver Auth/Adopciones/Mapa. La restricción SQL no sustituye permisos ni reglas multi-fila.
- Registrar evidencia sin volcar hashes. No repetir schema/seed sobre proteccion_animal_dev ya poblada. No existe sistema de migraciones/reset automático en esta fase.
 
## Infra (1.3–1.4)
- I01 config válida arranca; credenciales/secretos ausentes fallan sin volcarlos. I02 /health 200 DB accesible, 503 caída. I03 app importable sin listen; errores genéricos, JSON limitado. I04 pool withTransaction: commit, rollback inyectado y release mismo cliente; no pool.query intra-transacción; cierre ordenado. I05 instalación reproducible npm ci y scripts.

## Auth y usuarios (2.1, 2.1.1)
- A01 registro válido USER; extra role/active rechazados, normalización, email duplicado 409, contraseña corta y >72 bytes rechazadas, CAPTCHA inválido/servicio caído. No auto-login.
- A02 login válido cookie HttpOnly, SameSite, path, Secure prod, exp 30min; no JWT JSON; credenciales erróneas genéricas, user inexistente, hash incorrecto, 429 por IP/cuenta, sin credenciales/tokens en log.
- A03 /me sin cookie, JWT mal firmado/caducado/iss/aud/algoritmo incorrectos → 401. Cambio rol o desactivar cuenta afecta siguiente solicitud. No password_hash; no-store. A04 logout limpia cookies, repetible con CSRF válido, sesión expirada fuerza login; documentar no revocación del JWT copiado.
- A05 CSRF: falta header/cookie, desigualdad, HMAC inválida, vínculo a otra sesión, pre-sesión caducada y origen incorrecto → rechazo; login/registro/logout también protegidos, rotación e invalidación pre-sesión. Mutación sin cookie auth rechaza. CORS/origen externo no permite credenciales.
- A06 GET/PATCH users ADMIN, USER/VOLUNTEER 403, anónimo 401, solo role/active aceptados, último ADMIN 409. Dos ADMIN se degradan/desactivan simultáneamente con clientes reales: queda al menos uno y actor revalidado. No hash ni datos ajenos.

## Adopciones (2.2.1 / 2.2.2)
- D01 catálogo default AVAILABLE, filtros status/species/paginación y detalle; no archivados salvo ADMIN includeArchived=true; CRUD lógico y validación de campos, no cambio status/id desde edición; roles incorrectos. D02 solicitud válida PENDING e historial CREATED; USER propio; no motivation/user_id, CAPTCHA inválido, animal ADOPTED 409, inexistente/archivado 404, activo duplicado 409.
- D03 titular ve solo propias, otro ID 404, VOLUNTEER/ADMIN no solicitan; ADMIN ve expedientes/necesarios datos; USER sin admin_notes/actor gestor. D04 transiciones permitidas; PENDING→APPROVED 409, CLOSED por cliente 400, terminales no cambian.
- D05 aprobar una IN_REVIEW: única APPROVED, animal ADOPTED, cerrar únicamente otras abiertas, historial correcto (incluidos motivos); REJECTED permanece. Archivo: cierres abiertos ANIMAL_ARCHIVED, no terminales, repetir no duplica.
- D06 concurrencia con dos conexiones reales y barrera de sincronización: dos aprobaciones, alta vs aprobación, alta vs archivo, cambio estado vs aprobación, dos solicitudes mismo USER; verificar DB final e historia. No confiar solo en Promise.all sin solapamiento real. Inyectar fallo entre operaciones → rollback completo (D07).

## Mapa y colonias (2.3.1 / 2.3.2)
- M01 GET público/USER no COLONY incluso type, status, total, JSON, errores, caché. VOLUNTEER solo OPEN no archivada; ADMIN resueltas y archivadas si autorizado. Cambiar rol no reutiliza respuesta privada. No identificar autor en DTO público.
- M02 USER/ADMIN crean LOST/SIGHTING OPEN, tipo inválido/coordenadas inválidas 400, FIELD user_id/status/protected rechazado; USER COLONY 403; VOLUNTEER creación 403. M03 propietario USER cambia estado de aviso propio, otro 404, ADMIN modera y archiva; tipo/autor no editable. No borrar notas, no modificar reportes archivados.
- M04 notas: roles y autor, notaId cruzado 404, nota ajena 404, COLONY obligatoria, VOLUNTEER solo OPEN no archivada; ADMIN lectura archivada, escritura archivada 409; no leaks a USER/público. M05 concurrencia archivo/resolución vs nota: lock reporte y revalidación; no editar cuando ya no autorizado. M06 límites de publicación, moderación e invalidación cache.

## Integraciones (2.4)
- X01 validación q/species y rol; datos normalizados, vacíos, proveedor timeout/503/429, límite y destino fijo, sin claves expuestas ni URL libre. X02 no coordenadas privadas a geocode/razas; caída no impide clic/manual ni adopción. Mock de proveedor, no depender de red en CI; revisión términos antes de producción.

## Angular (3.x / 4.x)
- F01 strictTemplates/build, API /api relativo y proxy, ausencia de JWT/storage/Bearer. F02 sesión loading/auth/anonymous/error, /me restauración, 401 limpia privados, 403 no logout, guards esperan y UrlTree, logout/pérdida role purga caches. XSRF solo origen esperado.
- F03 HasRole reacciona a role/logout y cambios de input, no duplica vistas. Signal Forms: validación, mensajes accesibles, paste/autofill, botón carga, CAPTCHA y errores; no enviar campos extra.
- F04 catálogo filtro/detalle/carga/vacío/error, peticiones y 409, UI formulario solo USER/AVAILABLE, historial sin datos internos; fallo razas no bloquea. F05 roles admin, confirmar estado/archivo, no éxito falso, actualizar desde API tras mutación, último ADMIN error.
- F06 Leaflet init/destroy/listeners, selección por clic y geocode solo avisos, atribución, teclado/lista alternativa, permisos y limpieza sesión. F07 notas según selección autorizada, autor propio, no renderizar privados tras logout, 403/404 manejados.

## Entrega (4.4)
Playwright con DB _test reiniciada: registro/login/logout, roles y recarga/expiración, catálogo y dos candidaturas/aprobación/cierre, edición y archivo, mapa público vs privado, notas voluntario y administración usuario; verificar autorización API directa además de DOM. No usar passwords reales. Audit de dependencias y secretos, HTTPS/flags prod, CAPTCHA configurado, CSRF, DB permisos mínimos, política de geocode/tiles, retención y logs, accesibilidad/móvil. README reproducible desde cero; reportar pruebas no ejecutadas e incidencias. No afirmar despliegue/seguridad absoluta.
