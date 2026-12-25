# PROGRESS.md — Protección Animal V2

**Base de evidencia:** ZIP original inspeccionado y capturas de pgAdmin aportadas por la persona usuaria el 25/12/2026. La documentación V2 fue copiada al proyecto según confirma la persona usuaria; comprobar el árbol local al iniciar el próximo paso.

| Paso | Estado real |
|---|---|
| 0.1 | IMPLEMENTADO: documentación V2 copiada según confirmación; actualización de instalación SQL preparada. Revisar decisiones pendientes solo en su paso. |
| 1.1 | IMPLEMENTADO: esqueleto y archivos raíz existentes en ZIP original; confirmar situación local antes de editar. |
| 1.2 | VERIFICADO: inventario V1 revisado, detectados DROP/TRUNCATE; no reutilizar scripts destructivos. |
| 1.2.1 | VERIFICADO (alcance acordado): schema.sql y seed.sql V2 ejecutados en proteccion_animal_dev; seis tablas, recuentos esperados y 8/8 pruebas básicas de integridad; ROLLBACK confirmado. |
| 1.3–1.4 | PENDIENTE: backend base y pruebas |
| 2.1–2.4 | PENDIENTE: API y seguridad |
| 3.1–3.3 | PENDIENTE: frontend base |
| 4.1–4.4 | PENDIENTE: UI, integración y entrega |

**Siguiente acción:** 1.3, una vez copiada esta actualización documental y autorizado el paso por la persona usuaria. Confirmar estructura del repositorio, archivos SQL V2 locales y configuración de conexión a proteccion_animal_dev. No recrear la base, no ejecutar seed, no crear migraciones ni avanzar a 1.4 por iniciativa propia.

## Registro reciente
- 25/12/2026 — 1.2.1: acordado sustituir directamente `backend/src/db/schema.sql` y `backend/src/db/seed.sql`, sin migraciones en esta fase. Base nueva proteccion_animal_dev; conservar la anterior. Captura de consulta de recuentos: users=4, animals=4, adoption_requests=2, map_reports=3, colony_notes=1, adoption_request_history=3.
- 25/12/2026 — pgAdmin: 8/8 pruebas negativas superadas (duplicado email, latitud fuera de rango, colonia sin protección, doble aprobación, nota en aviso no COLONY, edad negativa, solicitud activa duplicada, cambio de tipo de aviso). Mensaje “TODAS LAS PRUEBAS SUPERADAS”, ROLLBACK y ejecución correcta. Evidencia aportada por la persona usuaria, no ejecución local de la IA.
- Pendiente en 1.4 y módulos correspondientes: reproducibilidad y cobertura SQL ampliada en DB _test; ver TESTING SQL. No se han probado aún autenticación, permisos de API, transacciones multi-fila, concurrencia ni login con los hashes. No se han ejecutado build, npm ni Git.

## Cómo actualizar
Estados: PENDIENTE / EN DESARROLLO / IMPLEMENTADO (sin verificación completa) / VERIFICADO / BLOQUEADO.
Mantener tabla compacta y últimas entradas: fecha, paso, archivos, comprobaciones y resultado observado, bloqueo/decisión y siguiente acción. No convertir una afirmación de otra IA en evidencia. Separar fases en filas específicas a medida que se completan.
