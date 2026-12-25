-- Proteccion Animal - Seed data (Paso 1.2)
-- Datos de prueba: 3 usuarios (USER, VOLUNTEER, ADMIN), 4 animales, 3 reportes (LOST, SIGHTING, COLONY)
-- Requiere la extension pgcrypto para generar hashes bcrypt compatibles con bcryptjs.
-- Credenciales de prueba (plaintext, solo para entorno local):
--   user@proteccion.test      / User1234!      (USER)
--   volunteer@proteccion.test / Volunteer1234! (VOLUNTEER)
--   admin@proteccion.test     / Admin1234!     (ADMIN)

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

TRUNCATE TABLE colony_notes, adoption_requests, map_reports, animals, users RESTART IDENTITY CASCADE;

-- Usuarios de prueba
INSERT INTO users (name, email, password_hash, role) VALUES
    ('Usuario Demo', 'user@proteccion.test', crypt('User1234!', gen_salt('bf')), 'USER'),
    ('Voluntaria Demo', 'volunteer@proteccion.test', crypt('Volunteer1234!', gen_salt('bf')), 'VOLUNTEER'),
    ('Admin Demo', 'admin@proteccion.test', crypt('Admin1234!', gen_salt('bf')), 'ADMIN');

-- Animales en catalogo (4)
INSERT INTO animals (name, species, breed, age, sex, status, description, image_url) VALUES
    ('Luna', 'Cat', 'European Shorthair', 2, 'Female', 'AVAILABLE', 'Gata sociable y tranquila, acostumbrada a convivencia en interior.', 'https://images.unsplash.com/photo-1513245543132-31f507417b26'),
    ('Toby', 'Dog', 'Mixed Breed', 4, 'Male', 'AVAILABLE', 'Perro activo y carinoso, ideal para familia con espacio para paseos diarios.', 'https://images.unsplash.com/photo-1543466835-00a7907e9de1'),
    ('Milo', 'Cat', 'Siamese', 1, 'Male', 'AVAILABLE', 'Cachorro curioso, jugueton y muy sociable con personas.', 'https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba'),
    ('Nala', 'Dog', 'Labrador Retriever', 5, 'Female', 'AVAILABLE', 'Perra docil y obediente, acostumbrada a convivir con ninos.', 'https://images.unsplash.com/photo-1552053831-71594a27632d');

-- Reportes en mapa (3: LOST, SIGHTING, COLONY)
-- LOST y SIGHTING se publican en estado OPEN (OD-04). COLONY protegida (OD-01).
INSERT INTO map_reports (user_id, type, status, title, description, lat, lng, address_label, is_sensitive_protected) VALUES
    (
        (SELECT id FROM users WHERE email = 'user@proteccion.test'),
        'LOST',
        'OPEN',
        'Perro perdido en parque central',
        'Se perdio un perro pequeno de color marron con collar azul. Responde al nombre de Coco.',
        40.41677500,
        -3.70379000,
        'Parque Central, Madrid',
        FALSE
    ),
    (
        (SELECT id FROM users WHERE email = 'user@proteccion.test'),
        'SIGHTING',
        'OPEN',
        'Avistamiento de gato asustado',
        'Gato gris visto bajo bancos, parece desorientado y con collar rojo.',
        40.41536300,
        -3.70739800,
        'Plaza Mayor, Madrid',
        FALSE
    ),
    (
        (SELECT id FROM users WHERE email = 'admin@proteccion.test'),
        'COLONY',
        'OPEN',
        'Colonia felina Barrio Norte',
        'Colonia estable con varios gatos; requiere seguimiento de alimentacion y control veterinario.',
        40.42344100,
        -3.69212800,
        'Zona Barrio Norte, Madrid',
        TRUE
    );

COMMIT;
