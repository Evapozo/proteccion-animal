# Decisiones arquitectónicas (ADR resumido)

Registro de diseño, no estado de implementación. V2 Drive validada por la persona usuaria el 25/12/2026; las concreciones de este paquete son propuestas operativas para revisar al copiar (paso 0.1). No se cambian sin autorización. Documentar decisión nueva: ID, fecha, problema, opción/alternativas, consecuencias y archivos afectados.

| ADR | Decisión y razón | Contrapartida / alternativa |
|---|---|---|
| 001 | Monolito modular, controllers/services/repositories y pg; pruebas desacopladas, transacciones visibles | Más archivos. No hexagonal completa ni ORM. |
| 002 | Angular 22 + Signal Forms estable, Node 24 LTS >=24.15 y TS 6.0.x frontend; mantener Angular moderno | Fijar parches mantenidos y comprobar CLI/TS backend/Node al inicializar; si bloquea, aprobar Reactive Forms tipados uniforme. |
| 003 | HasRoleDirective estructural propia con input() y señales; directiva de atributo opcional | No confundir Guards/DOM con permiso backend. Evita directivas innecesarias. |
| 004 | JWT cookie HttpOnly 30 min sin refresh, rol actual DB, CSRF firmado con jti/pre-sesión; mismo origen | Menos exposición a JS, más pruebas CSRF; token copiado válido hasta expirar si cuenta activa. Logout no revoca; no reactivar cuenta sin entender esta limitación. |
| 005 | PostgreSQL, seis tablas de dominio (historial), índices parciales y lock por animal | Más SQL y pruebas de concurrencia, evita doble aprobación; histórico MIGRATED sin inventar actor/eventos. |
| 006 | COLONY completamente excluida de público/USER | Menos información pública; privacidad superior a difuminado repetible. |
| 007 | VOLUNTEER todas colonias activas sin asignaciones individuales; notas propias | Menos granularidad, menor esfuerzo; limitar roles y acceso. |
| 008 | Pruebas incrementales, lint/strict, criterios verificables | Coste inicial, menos regresión entre IA. |
| 009 | Archivar terminal, desactivar cuentas, último ADMIN protegido y ADMIN gestiona roles; historial distingue causa cierre | Preservar relaciones; definir retención antes de publicar. Sin restauración V2. |
| 010 | Geocode/breeds vía backend, caída no bloquea negocio | Adaptadores/límites/caché; proveedor, claves/condiciones pendientes de aprobación. |
| 011 | Sin motivation en solicitudes V2 | Menos datos y formulario; se reconsidera más adelante si hay necesidad real. |
| 012 | Documentación Drive detallada; repo compacto y contratos por módulo, originales en legacy | No duplicar reglas; el contrato operativo del repo refleja los cambios aprobados. Sincronizar la explicación Drive cuando corresponda. |
| 013 | 25/12/2026: instalación directa de schema.sql V2 + seed.sql sobre nueva DB aislada; sin migraciones ni reset automático. Dos triggers para notas COLONY y tipo inmutable. Aprobado por el usuario. | Menos complejidad inicial; alternativa descartada por ahora: 001+002. No actualizar tablas existentes con schema; incorporar migraciones no destructivas cuando existan datos a conservar. Afecta DB_CONTRACT, GUIA_PASOS, TESTING, PROGRESS, README y AGENTS. |

## Concreciones adoptadas en borrador operativo (revisar en 0.1)
- Nombres snake_case, envelopes data/error y paginación 20/100, errores 404 para recursos privados/archivados no visibles (solicitud de archivado no visible → 404; ADOPTED o duplicate → 409); 409 para transición/archivo de objeto visible. is_owner por sesión; historial USER sin actor_id. ADMIN ve datos mínimos de contacto del candidato. API fields, límites y DTO en contratos por módulo.
- Contraseña 15 caracteres sin MFA, bcrypt <=72 bytes UTF-8 no truncado; coste 12 inicial medible. Bcrypt conservado por compatibilidad y aprendizaje; Argon2id sería alternativa si cambia diseño. Registro duplicado 409 implica posible enumeración de email, compensar con rate limiting y revisar antes de producción; login siempre genérico.
- JWT HS256 con secreto aleatorio dedicado >=32 bytes, names pa_session/pa_pre_session, XSRF-TOKEN, pre-sesión 10 min. Separar secreto CSRF, iss/aud; ningún valor secreto se documenta. Validar origen, compare seguro y flags según ambiente. Usar bibliotecas/crypto estándar; no inventar criptografía.
- Valores iniciales propuestos para configurar y medir en 2.1/2.3/2.4: body JSON 32 KiB; login 5 fallos/15 min por cuenta y 30/15 min IP, registro 5/15 min IP; reportes/solicitudes 10/h por cuenta; geocode 10/min por identidad, breeds 30/min por IP; timeout externo 5 s; caché acotada (razas 1h, geocode no almacenar dirección por defecto). RATE_LIMITED 429 con Retry-After. Ajustar evitando bloqueo abusivo; no asumir protección multi-instancia en memoria. Si un límite bloquea flujos de test, configurar fixtures sin bypass prod.
- API geocode/breeds fija contratos independientes de proveedor y geocode solo ante búsqueda explícita de aviso; colonia manual/clic. Lock reporte en mutación de notas/estado/archivo. En SQL: triggers de notas y tipo según ADR-013; nunca reset productivo.

## Pendientes antes del paso correspondiente
- Antes de 1.3: confirmar árbol local y copia de esta actualización. Revisar otras concreciones pendientes en el paso correspondiente.
- 1.3/3.1: parches exactos, compatibilidad real y lockfiles.
- 2.1: secrets, HTTPS/origen, versión y claves CAPTCHA, valores rate limit y coste bcrypt medidos.
- 2.4: proveedor de geocodificación/razas/tiles, términos, atribución, privacidad y disponibilidad.
- 4.4: política de retención/privacidad, despliegue HTTPS, revisión de dependencias y pruebas reales.

## Fuentes técnicas
[Angular versiones](https://angular.dev/reference/versions), [Angular 22](https://angular.dev/events/v22), [Angular seguridad](https://angular.dev/best-practices/security), [Node LTS](https://nodejs.org/en/about/previous-releases), [pg transacciones](https://node-postgres.com/features/transactions), [OWASP autenticación](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [OWASP almacenamiento](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [OWASP CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
