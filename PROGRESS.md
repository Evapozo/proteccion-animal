# PROGRESS.md — Protección Animal V2

**Base de evidencia:** ZIP original inspeccionado y capturas de pgAdmin aportadas por la persona usuaria el 25/12/2026. La documentación V2 fue copiada al proyecto según confirma la persona usuaria; comprobar el árbol local al iniciar el próximo paso.

| Paso | Estado real |
|---|---|
| 0.1 | IMPLEMENTADO: documentación V2 copiada según confirmación; actualización de instalación SQL preparada. Revisar decisiones pendientes solo en su paso. |
| 1.1 | IMPLEMENTADO: esqueleto y archivos raíz existentes en ZIP original; confirmar situación local antes de editar. |
| 1.2 | VERIFICADO: inventario V1 revisado, detectados DROP/TRUNCATE; no reutilizar scripts destructivos. |
| 1.2.1 | VERIFICADO (alcance acordado): schema.sql y seed.sql V2 ejecutados en proteccion_animal_dev; seis tablas, recuentos esperados y 8/8 pruebas básicas de integridad; ROLLBACK confirmado. |
| 1.3 | VERIFICADO: config estricta, pool/transacciones y `/api/health` 200 con `proteccion_animal_dev`; `npm ci`/typecheck/build/dev/start OK. Ver registro 26/12/2026. |
| 1.4 | PENDIENTE: Vitest/Supertest, ESLint/Prettier y DB _test |
| 2.1–2.4 | PENDIENTE: API y seguridad |
| 3.1–3.3 | PENDIENTE: frontend base |
| 4.1–4.4 | PENDIENTE: UI, integración y entrega |

**Siguiente acción:** 1.4 solo con autorización explícita (tests Vitest/Supertest, ESLint/Prettier y DB _test). No recrear la base, no ejecutar schema/seed, no crear migraciones ni avanzar por iniciativa propia.

## Registro reciente
- 26/12/2026 — 1.3 VERIFICADO: persona usuaria configuró `backend/.env` (ignorado por Git; credenciales/secretos nunca mostrados ni registrados). Corrección real durante la verificación: `loadConfig` aplicaba `.strict()` a todo `process.env` y rechazaba variables del SO (`unrecognized_keys`); ahora selecciona solo las 12 claves del contrato y rechaza claves desconocidas exclusivamente en `.env`, sin volcar valores en errores. Comprobaciones reales sobre `proteccion_animal_dev`: `CONFIG_OK`, `GET /api/health` → 200 `{"data":{"status":"ok"}}` con `Cache-Control: no-store` (I02), `withTransaction` commit OK, rollback forzado + reutilización limpia del cliente OK y `close()` ordenado (I04); 503 verificado con inyección de DB fallida sin stack/SQL; `npm ci`, `typecheck`, `build`, `start` y `dev` (tsx) → HEALTH_200. Ejecutado en Node 26.15.1; `.nvmrc` fija 24.24.0 según ADR-002 (parche no probado localmente). Sin ejecutar schema/seed, migraciones ni comandos Git.
- 26/12/2026 — 1.3 IMPLEMENTADO (parcial): Node instalado por la persona usuaria (`v26.15.1`, npm `11.21.3`; PATH de la sesión no reflejó la instalación, se invocó por ruta absoluta). Creados `.nvmrc` (`24.24.0`, última mantenida de Node 24 LTS >=24.15), `backend/package.json`, `backend/package-lock.json`, `backend/tsconfig.json`, `backend/.env.example`, `backend/src/app_init/config.ts`, `server.ts`, `config_pipeline_express/configPipeline.ts`, `modules/_shared_/controllers/DbServices/{IDBService.ts,PostgresDBService.ts}` y `modules/_shared_/models/{ResponseAPI.ts,errors.ts}`. Sin tocar SQL ni módulos de negocio. Comprobaciones reales: `npm ci` (98 paquetes, 0 vulnerabilidades), `npm run typecheck` y `npm run build` OK bajo TS 6.0.3 con strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes; validación de config sin secretos falla listando solo nombres de variables (sin volcar valores); `createApp` importable sin listen y http sobre DB simulada: 200 `{"data":{"status":"ok"}}`, 503 `DEPENDENCY_UNAVAILABLE` sin stack/SQL, 404 `NOT_FOUND`, 400 `VALIDATION_ERROR` en JSON inválido, `Cache-Control: no-store`. Versión local ejecutada: Node 26.15.1 (>=24.15), `.nvmrc` fija 24.24.0 según ADR-002 sin probar locally esa versión exacta. Bloqueo: falta `backend/.env` para verificar I02 200 e I04 con PostgreSQL real. Aviso npm: `esbuild@0.28.2` postinstall no aprobado por `allowScripts`, `tsx` funciona igualmente.
- 25/12/2026 — 1.2.1: acordado sustituir directamente `backend/src/db/schema.sql` y `backend/src/db/seed.sql`, sin migraciones en esta fase. Base nueva proteccion_animal_dev; conservar la anterior. Captura de consulta de recuentos: users=4, animals=4, adoption_requests=2, map_reports=3, colony_notes=1, adoption_request_history=3.
- 25/12/2026 — pgAdmin: 8/8 pruebas negativas superadas (duplicado email, latitud fuera de rango, colonia sin protección, doble aprobación, nota en aviso no COLONY, edad negativa, solicitud activa duplicada, cambio de tipo de aviso). Mensaje “TODAS LAS PRUEBAS SUPERADAS”, ROLLBACK y ejecución correcta. Evidencia aportada por la persona usuaria, no ejecución local de la IA.
- Pendiente en 1.4 y módulos correspondientes: reproducibilidad y cobertura SQL ampliada en DB _test; ver TESTING SQL. No se han probado aún autenticación, permisos de API, transacciones multi-fila, concurrencia ni login con los hashes. No se han ejecutado build, npm ni Git.

## Cómo actualizar
Estados: PENDIENTE / EN DESARROLLO / IMPLEMENTADO (sin verificación completa) / VERIFICADO / BLOQUEADO.
Mantener tabla compacta y últimas entradas: fecha, paso, archivos, comprobaciones y resultado observado, bloqueo/decisión y siguiente acción. No convertir una afirmación de otra IA en evidencia. Separar fases en filas específicas a medida que se completan.
