# Proteccion Animal

Monorepo del **Portal de Adopcion, Perdidos y Colonias Felinas**.

Proyecto full-stack con:
- **Backend** (`/backend`): Node.js + Express en TypeScript, PostgreSQL (driver `pg`), JWT (`jsonwebtoken` + `bcryptjs`).
- **Frontend** (`/frontend`): Angular (Standalone Components), Bootstrap 5 + CSS propio, Leaflet + OpenStreetMap.
- **Docs**: decisiones y contratos en `docs/ARQUITECTURA.md` y guia de ejecucion en `docs/GUIA_PASOS.md`.

## Estado del proyecto

El avance se controla en [`PROGRESS.md`](./PROGRESS.md). El desarrollo se realiza por pasos incrementales (1.1 a 4.4) siguiendo la arquitectura y reglas definidas en `docs/ARQUITECTURA.md` y `AGENTS.md`.

## Estructura actual del repositorio (carpetas en ingles)

```text
proteccion-animal/
├── .gitignore
├── README.md
├── PROGRESS.md
├── AGENTS.md
├── docs/
│   ├── ARQUITECTURA.md
│   └── GUIA_PASOS.md
├── backend/
│   └── src/
│       ├── app_init/
│       │   ├── server.ts
│       │   └── config_pipeline_express/
│       │       └── configPipeline.ts
│       ├── db/
│       │   ├── schema.sql
│       │   └── seed.sql
│       └── modules/
│           ├── _shared_/
│           │   ├── controllers/
│           │   │   ├── authMiddleware.ts
│           │   │   ├── roleMiddleware.ts
│           │   │   └── DbServices/
│           │   │       ├── IDBService.ts
│           │   │       └── PostGressDBService.ts
│           │   └── models/
│           ├── publicZone/
│           │   ├── auth/
│           │   │   ├── controllers/
│           │   │   ├── services/
│           │   │   └── models/
│           │   └── adoptions/
│           │       ├── controllers/
│           │       └── models/
│           └── operationalZone/
│               └── catColonies/
│                   ├── controllers/
│                   └── models/
└── frontend/
    ├── public/
    │   └── images/
    └── src/
        ├── app_init/
        │   ├── app.config.ts
        │   ├── app.routes.ts
        │   └── routes/
        │       ├── adoptions/
        │       │   └── guards/
        │       └── catColonies/
        │           └── guards/
        ├── environments/
        └── modules/
            ├── _shared_/
            │   ├── controllers/
            │   │   └── services/
            │   ├── models/
            │   └── views/
            │       └── navbar/
            ├── auth/
            │   ├── controllers/
            │   │   └── services/
            │   ├── models/
            │   │   └── formModels/
            │   └── views/
            │       └── login-register/
            ├── adoptions/
            │   ├── controllers/
            │   │   └── services/
            │   ├── models/
            │   └── views/
            │       ├── catalog/
            │       ├── animal-detail/
            │       ├── my-requests/
            │       └── admin-requests/
            └── catColonies/
                ├── controllers/
                │   └── services/
                ├── models/
                └── views/
                    └── map-view/
```

> Nota: en esta fase solo existe el esqueleto de carpetas y documentacion de gobierno. Los archivos de codigo se crearan en los pasos siguientes segun `docs/GUIA_PASOS.md`.

## Requisitos previstos

- Node.js (LTS) y npm
- PostgreSQL
- Angular CLI (para la fase frontend)

## Puesta en marcha

Las instrucciones detalladas de instalacion, configuracion de `.env`, creacion de base de datos y credenciales de prueba se completaran en los pasos de implementacion (Fase 1-4) y se consolidaran en el Paso 4.4.

Referencia rapida (cuando este implementado):
1. Configurar `backend/.env` a partir de `backend/.env.example`.
2. Ejecutar `backend/src/db/schema.sql` y `backend/src/db/seed.sql` en PostgreSQL.
3. Instalar dependencias y arrancar backend (`/backend`).
4. Instalar dependencias y arrancar frontend (`/frontend`).

## Reglas de trabajo

- Un paso por turno, sin inventar rutas/tablas/campos fuera de `docs/ARQUITECTURA.md`.
- Sin secretos en codigo ni `.env` reales en Git.
- Control de Git exclusivo del usuario.
- Actualizar `PROGRESS.md` al finalizar cada paso.
