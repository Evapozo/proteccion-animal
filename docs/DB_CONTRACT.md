# Contrato de persistencia V2

Leer para 1.2/1.2.1 o la entidad afectada. PostgreSQL nativo. Corresponde a backend/src/db/schema.sql V2; seis tablas de dominio. Nombres snake_case. `id SERIAL PRIMARY KEY` en todas. NOT NULL salvo indicación; fechas `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`, excepto `archived_at` nullable sin default. updated_at se actualiza al mutar, no por el DEFAULT. FK con ON DELETE RESTRICT para preservar referencias.

## Tablas
| Tabla | Columnas aparte de id |
|---|---|
| users | name VARCHAR(150), email VARCHAR(255) normalizado y UNIQUE, password_hash VARCHAR(255), role VARCHAR(20) CHECK USER/VOLUNTEER/ADMIN (sin default SQL; servicio registro fija USER), active BOOLEAN DEFAULT TRUE, created_at, updated_at |
| animals | name VARCHAR(100), species VARCHAR(50), breed VARCHAR(100), age INT CHECK age>=0, sex VARCHAR(10), status VARCHAR(20) DEFAULT AVAILABLE CHECK AVAILABLE/ADOPTED, description TEXT nullable, image_url VARCHAR(500) nullable, created_at, updated_at, archived_at |
| adoption_requests | animal_id INT FK animals, user_id INT FK users, status VARCHAR(20) DEFAULT PENDING CHECK PENDING/IN_REVIEW/APPROVED/REJECTED/CLOSED, admin_notes TEXT nullable, created_at, updated_at. No motivation. |
| map_reports | user_id INT FK users, type VARCHAR(20) CHECK LOST/SIGHTING/COLONY, status VARCHAR(20) DEFAULT OPEN CHECK OPEN/RESOLVED, title VARCHAR(200), description TEXT nullable, lat NUMERIC(10,8) CHECK -90..90, lng NUMERIC(11,8) CHECK -180..180, address_label VARCHAR(255) nullable, is_sensitive_protected BOOLEAN DEFAULT FALSE (CHECK COLONY implica TRUE), created_at, updated_at, archived_at |
| colony_notes | colony_id INT FK map_reports, author_id INT FK users, note TEXT, created_at, updated_at |
| adoption_request_history | request_id INT FK adoption_requests, actor_id INT FK users nullable solo MIGRATED, previous_status VARCHAR(20) nullable, new_status VARCHAR(20) NOT NULL, reason VARCHAR(20) CHECK CREATED/TRANSITION/OTHER_APPROVED/ANIMAL_ARCHIVED/MIGRATED, created_at |

## Integridad e índices
- Normalizar email con trim/lower; CHECK email=lower(btrim(email)) y email no vacío; UNIQUE sobre email normalizado. Servicio normaliza antes de persistir.
- Único parcial `adoption_requests(animal_id) WHERE status='APPROVED'`; único parcial `(animal_id,user_id) WHERE status IN ('PENDING','IN_REVIEW')`.
- Índices FK de solicitudes animal/user, reportes user, notas colony/author, historial request/actor; filtro reportes (type,status); ordenación/listas según consultas. No PostGIS.
- Notas solo sobre COLONY: trigger trg_validate_colony_note (INSERT/UPDATE OF colony_id). Cambio de type de reportes prohibido: trg_prevent_report_type_change y servicio. Para COLONY servidor asigna protected=true; no aceptar valor desde cliente.
- Historial: ambos estados pertenecen al enum de solicitud. CREATED: previous NULL, new PENDING, actor usuario; TRANSITION: previous no NULL, PENDING→IN_REVIEW o IN_REVIEW→APPROVED/REJECTED; OTHER_APPROVED/ANIMAL_ARCHIVED: previous PENDING/IN_REVIEW, new CLOSED; MIGRATED: previous NULL, new estado observado, actor NULL si desconocido. Actor obligatorio en demás causas. Registro append-only a nivel servicio/API; cada cambio en misma transacción.
- Los invariantes multi-fila (disponibilidad, permisos, cierres) requieren servicios transaccionales OD-02, no solo CHECK. Bloqueo fila animal antes de mutar; todas las operaciones usan mismo cliente. Último ADMIN activo: lock transaccional global para cambios de role/active y revalidación actor.

## Instalación directa (1.2.1)
1. Estrategia aprobada: sustituir schema.sql y seed.sql V1 por V2. No crear migraciones intermedias ni reset-dev en esta fase. Conservar la base anterior; no ejecutar V1 destructivo.
2. En base nueva vacía dedicada, ejecutar schema.sql y luego seed.sql (pgAdmin o psql con ON_ERROR_STOP=1). Ambos scripts son transaccionales. El esquema no elimina tablas. El seed exige nombre terminado en _dev/_test y seis tablas vacías; no borra datos. pgcrypto genera hashes bcrypt coste 12; requiere permisos de instalación/uso de extensión.
3. Desarrollo: proteccion_animal_dev ya poblada. No volver a ejecutar los scripts. Pruebas automatizadas futuras: base _test separada, confirmada; preparar esquema antes de seed. Nunca usar seed en producción.
4. Fixtures V2: 2 USER, 1 VOLUNTEER, 1 ADMIN; 4 animales; 3 avisos (uno por tipo, ubicaciones ficticias), 2 solicitudes de Luna (IN_REVIEW y PENDING), 3 eventos de historial y 1 nota. Imágenes NULL; contraseñas demo >=15 caracteres descritas en seed.sql. No exponer hashes.
5. Verificación realizada: recuentos y ocho pruebas negativas con rollback (TESTING / PROGRESS). Si se incorpora una base existente con datos a preservar o cambia el esquema tras guardar datos relevantes, diseñar una migración no destructiva, con copia de seguridad y aprobación; MIGRATED solo si corresponde a datos históricos reales.
