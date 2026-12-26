
-- Proteccion Animal - PostgreSQL
-- Ejecutar únicamente sobre una base de datos vacía.

BEGIN;

-- 1. Usuarios
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE
        CHECK (email = LOWER(BTRIM(email)) AND email <> ''),
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL
        CHECK (role IN ('USER', 'VOLUNTEER', 'ADMIN')),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. Animales
CREATE TABLE animals (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    species VARCHAR(50) NOT NULL,
    breed VARCHAR(100) NOT NULL,
    age INT NOT NULL CHECK (age >= 0),
    sex VARCHAR(10) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE'
        CHECK (status IN ('AVAILABLE', 'ADOPTED')),
    description TEXT,
    image_url VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    archived_at TIMESTAMPTZ
);

-- 3. Solicitudes de adopción
CREATE TABLE adoption_requests (
    id SERIAL PRIMARY KEY,
    animal_id INT NOT NULL
        REFERENCES animals(id) ON DELETE RESTRICT,
    user_id INT NOT NULL
        REFERENCES users(id) ON DELETE RESTRICT,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (
            status IN (
                'PENDING',
                'IN_REVIEW',
                'APPROVED',
                'REJECTED',
                'CLOSED'
            )
        ),
    admin_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 4. Avisos del mapa
CREATE TABLE map_reports (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL
        REFERENCES users(id) ON DELETE RESTRICT,
    type VARCHAR(20) NOT NULL
        CHECK (type IN ('LOST', 'SIGHTING', 'COLONY')),
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'RESOLVED')),
    title VARCHAR(200) NOT NULL,
    description TEXT,
    lat NUMERIC(10, 8) NOT NULL
        CHECK (lat BETWEEN -90 AND 90),
    lng NUMERIC(11, 8) NOT NULL
        CHECK (lng BETWEEN -180 AND 180),
    address_label VARCHAR(255),
    is_sensitive_protected BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    archived_at TIMESTAMPTZ,

    CONSTRAINT chk_colony_protected
        CHECK (type <> 'COLONY' OR is_sensitive_protected = TRUE)
);

-- 5. Notas de colonias
CREATE TABLE colony_notes (
    id SERIAL PRIMARY KEY,
    colony_id INT NOT NULL
        REFERENCES map_reports(id) ON DELETE RESTRICT,
    author_id INT NOT NULL
        REFERENCES users(id) ON DELETE RESTRICT,
    note TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 6. Historial de solicitudes de adopción
CREATE TABLE adoption_request_history (
    id SERIAL PRIMARY KEY,
    request_id INT NOT NULL
        REFERENCES adoption_requests(id) ON DELETE RESTRICT,
    actor_id INT
        REFERENCES users(id) ON DELETE RESTRICT,
    previous_status VARCHAR(20)
        CHECK (
            previous_status IN (
                'PENDING', 'IN_REVIEW', 'APPROVED',
                'REJECTED', 'CLOSED'
            )
        ),
    new_status VARCHAR(20) NOT NULL
        CHECK (
            new_status IN (
                'PENDING', 'IN_REVIEW', 'APPROVED',
                'REJECTED', 'CLOSED'
            )
        ),
    reason VARCHAR(20) NOT NULL
        CHECK (
            reason IN (
                'CREATED',
                'TRANSITION',
                'OTHER_APPROVED',
                'ANIMAL_ARCHIVED',
                'MIGRATED'
            )
        ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_history_actor
        CHECK (reason = 'MIGRATED' OR actor_id IS NOT NULL),

    CONSTRAINT chk_history_transition
        CHECK (
            (
                reason = 'CREATED'
                AND previous_status IS NULL
                AND new_status = 'PENDING'
            )
            OR (
                reason = 'TRANSITION'
                AND previous_status IS NOT NULL
                AND (
                    (
                        previous_status = 'PENDING'
                        AND new_status = 'IN_REVIEW'
                    )
                    OR (
                        previous_status = 'IN_REVIEW'
                        AND new_status IN ('APPROVED', 'REJECTED')
                    )
                )
            )
            OR (
                reason IN ('OTHER_APPROVED', 'ANIMAL_ARCHIVED')
                AND previous_status IS NOT NULL
                AND previous_status IN ('PENDING', 'IN_REVIEW')
                AND new_status = 'CLOSED'
            )
            OR (
                reason = 'MIGRATED'
                AND previous_status IS NULL
            )
        )
);

-- Índices de integridad

-- Un animal solo puede tener una solicitud aprobada.
CREATE UNIQUE INDEX uq_adoption_approved
    ON adoption_requests (animal_id)
    WHERE status = 'APPROVED';

-- Un usuario no puede tener dos solicitudes activas
-- para el mismo animal.
CREATE UNIQUE INDEX uq_adoption_active
    ON adoption_requests (animal_id, user_id)
    WHERE status IN ('PENDING', 'IN_REVIEW');

-- Índices para relaciones y consultas frecuentes
CREATE INDEX idx_adoption_animal
    ON adoption_requests (animal_id);

CREATE INDEX idx_adoption_user
    ON adoption_requests (user_id);

CREATE INDEX idx_reports_user
    ON map_reports (user_id);

CREATE INDEX idx_reports_type_status
    ON map_reports (type, status);

CREATE INDEX idx_colony_notes_colony
    ON colony_notes (colony_id);

CREATE INDEX idx_colony_notes_author
    ON colony_notes (author_id);

CREATE INDEX idx_history_request
    ON adoption_request_history (request_id);

CREATE INDEX idx_history_actor
    ON adoption_request_history (actor_id);

-- Impedir notas sobre avisos que no sean colonias.
CREATE FUNCTION validate_colony_note()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM map_reports
        WHERE id = NEW.colony_id
          AND type = 'COLONY'
    ) THEN
        RAISE EXCEPTION
            'Las notas solo pueden asociarse a colonias';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_colony_note
    BEFORE INSERT OR UPDATE OF colony_id
    ON colony_notes
    FOR EACH ROW
    EXECUTE FUNCTION validate_colony_note();

-- Impedir el cambio de tipo de un aviso existente.
CREATE FUNCTION prevent_report_type_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.type IS DISTINCT FROM OLD.type THEN
        RAISE EXCEPTION
            'No se puede modificar el tipo de un aviso';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_prevent_report_type_change
    BEFORE UPDATE OF type
    ON map_reports
    FOR EACH ROW
    EXECUTE FUNCTION prevent_report_type_change();

COMMIT;
