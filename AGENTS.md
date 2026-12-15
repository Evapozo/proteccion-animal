# AGENTS.md — Reglas de Desarrollo para `proteccion-animal`

## 1. Contexto del Proyecto
Repositorio único (monorepo) `proteccion-animal` para el **Portal de Adopción, Perdidos y Colonias Felinas**:
- **Backend (`/backend`):** Node.js + Express en TypeScript, PostgreSQL con driver nativo `pg` (sin ORM), autenticación JWT (`jsonwebtoken` + `bcryptjs`).
- **Frontend (`/frontend`):** Angular (Standalone Components, TypeScript), Bootstrap 5 + CSS propio, Leaflet + OpenStreetMap (OSM), consumo de API externa de razas (Dog CEO / TheCatAPI).
- **Documentación de referencia:** Consulta siempre `docs/ARQUITECTURA.md`, `docs/GUIA_PASOS.md` y `PROGRESS.md` antes de escribir código.

## 2. Reglas de Oro (Obligatorias)
1. **Un solo paso por turno:** Ejecuta únicamente el paso solicitado por el usuario y detente para revisión antes de avanzar al siguiente.
2. **Regla anti-invención:** Respeta estrictamente las 5 tablas (`users`, `animals`, `adoption_requests`, `map_reports`, `colony_notes`), columnas, endpoints REST, roles (`USER`, `VOLUNTEER`, `ADMIN`) y reglas de dominio (`OD-01` a `OD-04`) definidas en `docs/ARQUITECTURA.md`. No inventes rutas, campos ni librerías extra.
3. **Arquitectura oficial de carpetas (estructura actual en inglés):**
   - Backend en `backend/src/` respetando `app_init/`, `db/` y `modules/` (`_shared_/`, `publicZone/`, `operationalZone/`).
     - `modules/publicZone/auth/` (`controllers/`, `services/`, `models/`)
     - `modules/publicZone/adoptions/` (`controllers/`, `models/`)
     - `modules/operationalZone/catColonies/` (`controllers/`, `models/`)
   - Frontend en `frontend/src/` respetando `app_init/` (con `routes/` y `guards/`) y `modules/` (`_shared_/`, `auth/`, `adoptions/`, `catColonies/`), separando `controllers/services/`, `models/` y `views/` (`.ts`, `.html`, `.css`).
     - `frontend/public/images/`
     - `frontend/src/app_init/routes/adoptions/` y `frontend/src/app_init/routes/catColonies/` (con `guards/`)
     - `modules/auth/views/login-register/`
     - `modules/adoptions/views/catalog/`, `modules/adoptions/views/animal-detail/`, `modules/adoptions/views/my-requests/`, `modules/adoptions/views/admin-requests/`
     - `modules/catColonies/views/map-view/`
4. **Seguridad y secretos:** Prohibido incrustar claves, tokens o credenciales en el frontend o en el código fuente. Usa variables de entorno en `.env` (ignorado en Git) y documenta las claves necesarias en `backend/.env.example`.
5. **Control exclusivo de Git por el usuario:** Nunca ejecutes `git commit`, `git push`, `git reset` ni modifiques la configuración o historial de Git.
6. **Actualización de progreso:** Al terminar cada paso, actualiza `PROGRESS.md` indicando qué se ha completado y qué queda pendiente.

## 3. Reglas de Dominio Críticas (`OD-01` a `OD-04`)
- **OD-01 (Privacidad en mapa):** `LOST` y `SIGHTING` muestran ubicación exacta; `COLONY` difumina coordenadas y oculta detalles sensibles para usuarios anónimos o `USER`, reservándolos a `VOLUNTEER` y `ADMIN`.
- **OD-02 (Transacción en adopciones):** El animal permanece `AVAILABLE` durante `PENDING` e `IN_REVIEW`. Al aprobar (`APPROVED`) una solicitud por `ADMIN`, ejecuta una transacción SQL (`BEGIN` / `COMMIT` / `ROLLBACK`) que marque el animal como `ADOPTED` y cierre (`CLOSED`) el resto de solicitudes abiertas del mismo animal.
- **OD-03 (Permisos de `VOLUNTEER`):** Solo consulta colonias activas/asignadas y añade/edita notas de seguimiento (`colony_notes`). Devuelve `403` si intenta crear/borrar colonias o acceder a adopciones/usuarios.
- **OD-04 (Publicación inmediata):** Los reportes `LOST` y `SIGHTING` se crean directamente en estado `OPEN` sin aprobación previa; el autor o `ADMIN` pueden marcarlos como `RESOLVED`.
