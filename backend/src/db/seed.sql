
-- Proteccion Animal - Datos de prueba
-- Exclusivamente para desarrollo y pruebas.
--
-- Credenciales de prueba:
-- user@proteccion.test      / DemoUsuario2026!
-- user2@proteccion.test     / DemoUsuarioDos2026!
-- volunteer@proteccion.test / DemoVoluntaria2026!
-- admin@proteccion.test     / DemoAdministrador2026!

BEGIN;

-- Protección contra ejecuciones accidentales.
DO $$
BEGIN
    IF current_database() !~ '(_dev|_test)$' THEN
        RAISE EXCEPTION
            'El seed solo puede ejecutarse en una base _dev o _test';
    END IF;

    IF EXISTS (SELECT 1 FROM users)
        OR EXISTS (SELECT 1 FROM animals)
        OR EXISTS (SELECT 1 FROM adoption_requests)
        OR EXISTS (SELECT 1 FROM map_reports)
        OR EXISTS (SELECT 1 FROM colony_notes)
        OR EXISTS (SELECT 1 FROM adoption_request_history)
    THEN
        RAISE EXCEPTION
            'La base de datos debe estar vacía';
    END IF;
END;
$$;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Usuarios
INSERT INTO users (name, email, password_hash, role)
VALUES
    (
        'Usuario Demo',
        'user@proteccion.test',
        crypt('DemoUsuario2026!', gen_salt('bf', 12)),
        'USER'
    ),
    (
        'Segundo Usuario Demo',
        'user2@proteccion.test',
        crypt('DemoUsuarioDos2026!', gen_salt('bf', 12)),
        'USER'
    ),
    (
        'Voluntaria Demo',
        'volunteer@proteccion.test',
        crypt('DemoVoluntaria2026!', gen_salt('bf', 12)),
        'VOLUNTEER'
    ),
    (
        'Administrador Demo',
        'admin@proteccion.test',
        crypt('DemoAdministrador2026!', gen_salt('bf', 12)),
        'ADMIN'
    );

-- 2. Animales
INSERT INTO animals (
    name, species, breed, age, sex, status, description
)
VALUES
    (
        'Luna', 'Cat', 'European Shorthair', 2, 'Female',
        'AVAILABLE', 'Gata sociable y tranquila.'
    ),
    (
        'Toby', 'Dog', 'Mixed Breed', 4, 'Male',
        'AVAILABLE', 'Perro activo y cariñoso.'
    ),
    (
        'Milo', 'Cat', 'Siamese', 1, 'Male',
        'AVAILABLE', 'Gato curioso y juguetón.'
    ),
    (
        'Nala', 'Dog', 'Labrador Retriever', 5, 'Female',
        'AVAILABLE', 'Perra dócil y obediente.'
    );

-- 3. Avisos ficticios
INSERT INTO map_reports (
    user_id,
    type,
    status,
    title,
    description,
    lat,
    lng,
    address_label,
    is_sensitive_protected
)
VALUES
    (
        (SELECT id FROM users
         WHERE email = 'user@proteccion.test'),
        'LOST',
        'OPEN',
        'Perro perdido',
        'Perro pequeño de color marrón con collar azul.',
        40.41677500,
        -3.70379000,
        'Ubicación ficticia de prueba',
        FALSE
    ),
    (
        (SELECT id FROM users
         WHERE email = 'user2@proteccion.test'),
        'SIGHTING',
        'OPEN',
        'Avistamiento de gato',
        'Gato gris aparentemente desorientado.',
        40.41536300,
        -3.70739800,
        'Ubicación ficticia de prueba',
        FALSE
    ),
    (
        (SELECT id FROM users
         WHERE email = 'admin@proteccion.test'),
        'COLONY',
        'OPEN',
        'Colonia felina de prueba',
        'Colonia ficticia para comprobar permisos.',
        40.42344100,
        -3.69212800,
        'Ubicación ficticia de prueba',
        TRUE
    );

-- 4. Solicitudes de adopción
INSERT INTO adoption_requests (animal_id, user_id)
VALUES
    (
        (SELECT id FROM animals
         WHERE name = 'Luna'),
        (SELECT id FROM users
         WHERE email = 'user@proteccion.test')
    ),
    (
        (SELECT id FROM animals
         WHERE name = 'Luna'),
        (SELECT id FROM users
         WHERE email = 'user2@proteccion.test')
    );

-- 5. Historial inicial de las solicitudes
INSERT INTO adoption_request_history (
    request_id,
    actor_id,
    previous_status,
    new_status,
    reason
)
SELECT
    id,
    user_id,
    NULL,
    'PENDING',
    'CREATED'
FROM adoption_requests;

-- Simular que el administrador revisa la primera solicitud.
UPDATE adoption_requests
SET
    status = 'IN_REVIEW',
    updated_at = CURRENT_TIMESTAMP
WHERE user_id = (
    SELECT id FROM users
    WHERE email = 'user@proteccion.test'
);

INSERT INTO adoption_request_history (
    request_id,
    actor_id,
    previous_status,
    new_status,
    reason
)
SELECT
    ar.id,
    (SELECT id FROM users
     WHERE email = 'admin@proteccion.test'),
    'PENDING',
    'IN_REVIEW',
    'TRANSITION'
FROM adoption_requests ar
WHERE ar.user_id = (
    SELECT id FROM users
    WHERE email = 'user@proteccion.test'
);

-- 6. Nota de seguimiento de colonia
INSERT INTO colony_notes (colony_id, author_id, note)
VALUES (
    (SELECT id FROM map_reports WHERE type = 'COLONY'),
    (SELECT id FROM users
     WHERE email = 'volunteer@proteccion.test'),
    'Visita de seguimiento. Sin incidencias detectadas.'
);

COMMIT;
