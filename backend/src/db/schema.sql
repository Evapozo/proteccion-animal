-- Proteccion Animal - PostgreSQL schema
-- Paso 1.2: 5 tablas exactas del contrato (docs/ARQUITECTURA.md)

BEGIN;

DROP TABLE IF EXISTS colony_notes CASCADE;
DROP TABLE IF EXISTS adoption_requests CASCADE;
DROP TABLE IF EXISTS map_reports CASCADE;
DROP TABLE IF EXISTS animals CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- Entidad: users
-- Almacena credenciales, identidad y autorizacion del sistema
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('USER', 'VOLUNTEER', 'ADMIN')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Entidad: animals
-- Ficha descriptiva y estado de disponibilidad para adopcion
CREATE TABLE animals (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    species VARCHAR(50) NOT NULL,
    breed VARCHAR(100) NOT NULL,
    age INT NOT NULL,
    sex VARCHAR(10) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'ADOPTED')),
    description TEXT,
    image_url VARCHAR(500),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Entidad: adoption_requests
-- Expedientes de adopcion tramitados por ciudadanos sobre animales concretos
CREATE TABLE adoption_requests (
    id SERIAL PRIMARY KEY,
    animal_id INT NOT NULL REFERENCES animals(id) ON DELETE RESTRICT,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'CLOSED')),
    admin_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Entidad: map_reports
-- Puntos espaciales de animales perdidos, avistamientos y colonias felinas
CREATE TABLE map_reports (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type VARCHAR(20) NOT NULL CHECK (type IN ('LOST', 'SIGHTING', 'COLONY')),
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED')),
    title VARCHAR(200) NOT NULL,
    description TEXT,
    lat NUMERIC(10, 8) NOT NULL,
    lng NUMERIC(11, 8) NOT NULL,
    address_label VARCHAR(255),
    is_sensitive_protected BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Entidad: colony_notes
-- Bitacora de incidencias y control operativo asociadas a una colonia
CREATE TABLE colony_notes (
    id SERIAL PRIMARY KEY,
    colony_id INT NOT NULL REFERENCES map_reports(id) ON DELETE CASCADE,
    author_id INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    note TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

COMMIT;
