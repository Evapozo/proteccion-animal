# Protección Animal

Monorepo para una protectora: adopción, avisos de animales perdidos y avistamientos, colonias felinas y seguimiento de voluntarios.

**Stack previsto:** Angular Standalone + Signal Forms, Bootstrap 5, Leaflet/OSM; Node.js + Express y TypeScript estricto; PostgreSQL con pg. JWT HttpOnly y CSRF en servidor. No hay aplicación ejecutable todavía en el ZIP de partida.

## Documentación
- [AGENTS.md](AGENTS.md): reglas breves para agentes.
- [PROGRESS.md](PROGRESS.md): estado y siguiente paso.
- [Arquitectura](docs/ARQUITECTURA.md) y [guía](docs/GUIA_PASOS.md).
- [Contrato de datos](docs/DB_CONTRACT.md), [API](docs/API_CONTRACT.md), [pruebas](docs/TESTING.md), [decisiones](docs/DECISIONES.md).
- `docs/legacy/`: copias históricas de V1; no son contratos activos.

## Desarrollo
Esquema V2 y datos de prueba verificados en PostgreSQL (base `proteccion_animal_dev`): seis tablas y ocho restricciones comprobadas. Para una instalación nueva, crear primero una base vacía dedicada y ejecutar `backend/src/db/schema.sql`, después `backend/src/db/seed.sql` (solo bases _dev/_test vacías); no volver a ejecutarlos sobre la base ya poblada. No hay migraciones ni reset automático en esta fase. El siguiente paso es 1.3: inicializar backend con versiones compatibles, lockfile y comandos reproducibles.

Todavía no hay instrucciones de arranque de la aplicación verificadas. Las cuentas ficticias se describen en seed.sql; no usarlas fuera de desarrollo/pruebas. No almacenar secretos en Git; usar `backend/.env.example` como plantilla cuando exista. No usar datos de prueba en producción.

Documentación explicativa (la instalación SQL vigente es la del repositorio; las notas anteriores de Drive sobre migraciones han quedado superadas): [Arquitectura V2 en Drive](https://docs.google.com/document/d/1NR07d3p2AgHhCLlabDtP7cItmcr_saEt1uH9aVizYSY/edit) y [Guía V2 en Drive](https://docs.google.com/document/d/17kTqpYCLU5KnzsmyEwQjExTYmBF3pQbOAp82hjOX51U/edit).
