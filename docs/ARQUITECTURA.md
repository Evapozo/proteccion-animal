# **Portal de Adopción, Perdidos y Colonias Felinas — Documento de Decisiones y Arquitectura Base**

Este documento establece la línea base técnica, el modelo de datos, la arquitectura de endpoints y los acuerdos de diseño y gobernanza acordados para el desarrollo del sistema integral de gestión animal y colonias felinas.

# **1\. Visión General y Stack Tecnológico Aprobado**

El ecosistema tecnológico ha sido seleccionado priorizando robustez, consistencia transaccional, modularidad en el cliente y desacoplamiento limpio entre componentes:

* **Frontend:** Aplicación de página única (SPA) desarrollada con Angular moderno basado en Standalone Components. Utiliza el modelo reactivo de Signals (`signal`, `computed`, `linkedSignal`, `effect`), comunicación basada en funciones mediante `input()`/`output()` e inyección funcional con `inject()`. La carga de datos se gestiona con `httpResource` y `ResolveFn`, la navegación con carga diferida (`loadComponent`), gestión de formularios mediante Signal Forms con validación estricta y reCAPTCHA en formularios públicos y de autenticación, bloques nativos de control de flujo (`@if`, `@for` con `track`, `@switch`), directivas de atributo (`NgClass` y clases dinámicas), protección perimetral mediante Guards de ruta vinculados al rol y control transversal de acceso en plantilla con la directiva estructural `HasRoleDirective` (`*appHasRole`).  
* **Backend:** API de servicios RESTful implementada sobre el runtime Node.js. Incorpora validación rigurosa de entrada de datos, segregación de lógica de negocio en servicios y una capa de middlewares centralizados para verificación de tokens de sesión y autorización por rol a nivel de servidor.  
* **Base de Datos:** PostgreSQL como motor de persistencia relacional principal. Se descartaron opciones como SQLite (por limitaciones de concurrencia y ausencia de mecanismos avanzados de control transaccional) y MongoDB (para asegurar integridad referencial estricta mediante claves foráneas y consistencia transaccional ACID en flujos concurrentes de adopción).  
* **Mapas y Geolocalización:** Integración de Leaflet combinada con mosaicos cartográficos abiertos provistos por OpenStreetMap (OSM). Permite la visualización espacial georreferenciada de incidentes, interacción para captura de coordenadas exactas y gestión visual diferenciada para reportes de animales perdidos, avistamientos y colonias felinas.  
* **Integración Externa:** Integración con APIs públicas zoológicas (TheCatAPI, TheDogAPI o Dog CEO) orquestada desde servicios dedicados en Angular. El cliente gestiona de forma aislada e interactiva los ciclos de vida de las peticiones, incluyendo indicadores visuales de carga (loading states), timeouts defensivos y control de errores sin comprometer la disponibilidad del flujo principal.

# **2\. Roles y Matriz de Permisos**

El sistema establece tres niveles de autorización jerárquicos y complementarios para asegurar la gobernanza adecuada de las operaciones y la privacidad ciudadana:

| Rol | Denominación y Ámbito | Responsabilidades y Permisos Asignados |
| :---- | :---- | :---- |
| **USER** | Ciudadano / Usuario registrado | Consultar catálogo público de adopciones y mapa interactivo general. Registrar reportes propios de animales extraviados y avistamientos ciudadanos. Enviar solicitudes formales de adopción y verificar el historial y estado de sus propias solicitudes. Gestionar el ciclo de vida de sus propios reportes marcándolos como resueltos o cerrados. Sin acceso a datos sensibles de colonias ni gestión de terceros. |
| **VOLUNTEER** | Voluntario de Bienestar Animal | Consultar listados y fichas de colonias felinas activas o formalmente asignadas, con acceso a detalles de campo protegidos. Registrar y editar notas de seguimiento operacional (registros de alimentación, nuevos avistamientos, control de esterilización y estado sanitario). Sin permisos para crear o dar de baja colonias, gestionar usuarios ni tramitar o alterar solicitudes de adopción. |
| **ADMIN** | Gestor municipal / Administrador | Gestión centralizada de fichas del catálogo de animales y altas/bajas de colonias felinas. Revisión, transición de estados, aprobación final o rechazo de expedientes de adopción. Moderación de contenidos y cambio discrecional de estado en incidentes reportados en el mapa. Control de accesos y administración global del sistema. |

# **3\. Funcionalidades del Núcleo vs. Alcance Futuro**

Para asegurar una entrega predecible, escalable y enfocada en el valor operacional inmediato, el proyecto delimita estrictamente su alcance:

## **En alcance (Núcleo obligatorio)**

1. **Autenticación y Control de Acceso:** Flujo completo de registro, inicio de sesión seguro, gestión de sesión y Guards de ruta en Angular reforzados mediante middlewares de validación de identidad y rol en el servidor Node.js.  
2. **Catálogo y Solicitudes de Adopción:** Visualización de animales disponibles con filtros avanzados (especie, estado, etc.), vista de detalle de ficha individual y formulario reactivo de solicitud de adopción estructurado con ciclo de vida de estados auditado.  
3. **Mapa Interactivo Georreferenciado:** Integración completa de Leaflet \+ OSM que incluye visualización por capas filtrable por tipología y estado, junto a un formulario de alta de incidencias que admite selección interactiva sobre mapa o geocodificación de dirección.  
4. **Servicio de Consulta de Razas:** Consumo optimizado de APIs externas de razas desde el cliente Angular, implementando manejo desacoplado de estados de carga, fallos de conectividad y fallback a interfaces estándar.

## **Fuera de alcance inicial (Solo si sobra tiempo tras estabilizar el núcleo)**

* **Panel Analítico de Métricas:** Cuadro de mando resumen con contadores dinámicos o visualizaciones gráficas consolidadas por especie, zonas geográficas o estados de reporte.  
* **Generador de Fichas Imprimibles:** Módulo de exportación directa a formato PDF o vistas de maquetación listas para impresión de expedientes de adopción y fichas técnicas municipales.

# **4\. Decisiones de Diseño de Dominio (OD-01 a OD-04)**

Las siguientes decisiones arquitectónicas y de negocio han sido acordadas de manera formal para regir la lógica de la plataforma:

## **OD-01 — Visibilidad y privacidad de la ubicación en el mapa (Aprobada: Opción B)**

* **Contexto:** Los animales extraviados requieren difusión espacial inmediata para movilizar a la comunidad circundante. Por el contrario, la exposición pública del punto exacto de concentración de colonias felinas expone a los animales a riesgos severos de hostigamiento, abandono masivo de camadas o maltrato deliberado.  
* **Opción elegida:** Opción B. Publicación con coordenadas precisas para incidencias de animales perdidos y avistamientos; implementación de esquema de protección, difuminado o restricción de atributos sensibles en colonias felinas dentro de la vista pública.  
* **Reglas operativas:**  
  * Los reportes de tipo `LOST` y `SIGHTING` reflejan coordenadas geográficas exactas y dirección asociada de forma abierta a cualquier usuario.  
  * Las entidades de tipo `COLONY` filtran los datos de geolocalización sensible en respuestas dirigidas a usuarios anónimos o con rol `USER`. La información espacial de precisión y las notas de campo operativas se reservan exclusivamente a usuarios con rol `VOLUNTEER` o `ADMIN`.

## **OD-02 — Flujo de estados y validación de solicitudes de adopción (Aprobada: Opción A reforzada)**

* **Contexto:** Un animal con alto interés puede recibir múltiples candidatos simultáneos. Bloquear preventivamente una ficha de adopción ante la primera solicitud recibida ralentiza el proceso de reubicación y perjudica al animal en caso de desistimiento del adoptante.  
* **Opción elegida:** Opción A reforzada. El animal mantiene su estado `AVAILABLE` inalterado mientras las solicitudes recibidas se evalúen en estado `PENDING` o `IN_REVIEW`.  
* **Reglas operativas:**  
  * Ciclo formal de vida de la solicitud: `PENDING` \-\> `IN_REVIEW` \-\> `APPROVED` / `REJECTED` (y estado terminal derivado `CLOSED`).  
  * El paso de una o varias solicitudes al estado `IN_REVIEW` no altera la visibilidad pública del animal ni bloquea la recepción de nuevas candidaturas.  
  * Cuando el rol `ADMIN` decide aprobar formalmente una solicitud (`APPROVED`), se ejecuta una transacción atómica en PostgreSQL que actualiza de manera simultánea el estado del animal a `ADOPTED` y transiciona de forma automática todas las solicitudes restantes vinculadas a dicho animal al estado `CLOSED`.

## **OD-03 — Alcance de actuación del rol Voluntario en colonias felinas (Aprobada: Opción A)**

* **Contexto:** La colaboración operativa en terreno requiere agilidad para asentar novedades diarias sin comprometer la integridad de la base territorial del municipio.  
* **Opción elegida:** Opción A. El rol Voluntario queda estrictamente circunscrito a la lectura de información de campo y la anexión/edición de registros de seguimiento.  
* **Reglas operativas:**  
  * Los usuarios con rol `VOLUNTEER` pueden visualizar las colonias asignadas/activas e interactuar con el historial de notas sanitarias, de censo o de alimentación.  
  * El rol `VOLUNTEER` tiene explícitamente denegada la creación, modificación estructural o baja física de colonias, así como el acceso a la administración de usuarios o expedientes de adopción.  
  * Esta restricción se aplica de manera dual: Guards perimetrales en Angular y validación estricta en middlewares de Node.js antes de alcanzar la capa de datos.

## **OD-04 — Visibilidad inicial de reportes de perdidos y avistamientos en el mapa (Aprobada: Opción A)**

* **Contexto:** En situaciones de pérdida o avistamiento de un animal desorientado o en riesgo, el tiempo de respuesta resulta determinante para el rescate exitoso. Una moderación previa por personal municipal introduciría retrasos incompatibles con la urgencia del suceso.  
* **Opción elegida:** Opción A. Publicación automática e instantánea del reporte en el mapa público en estado abierto.  
* **Reglas operativas:**  
  * Al enviarse un reporte de tipo `LOST` o `SIGHTING`, este adquiere inmediatamente el estado `OPEN` y se proyecta en el mapa sin mediación previa.  
  * El usuario autor del reporte o cualquier usuario con rol `ADMIN` pueden dar por finalizada la incidencia modificando su estado a `RESOLVED`.  
  * El rol `ADMIN` dispone de facultades para editar, reubicar o retirar reportes en caso de incidencias erróneas, duplicadas o improcedentes mediante moderación reactiva.

# **5\. Contrato Base de Datos y Endpoints REST (Núcleo)**

## **5.1 Entidades Principales en PostgreSQL**

El modelo relacional núcleo garantiza integridad referencial, consistencia de tipos y claves foráneas explícitas:

```
-- Entidad: users
-- Almacena credenciales, identidad y autorización del sistema
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('USER', 'VOLUNTEER', 'ADMIN')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Entidad: animals
-- Ficha descriptiva y estado de disponibilidad para adopción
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
-- Expedientes de adopción tramitados por ciudadanos sobre animales concretos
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
-- Bitácora de incidencias y control operativo asociadas a una colonia
CREATE TABLE colony_notes (
    id SERIAL PRIMARY KEY,
    colony_id INT NOT NULL REFERENCES map_reports(id) ON DELETE CASCADE,
    author_id INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    note TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

## **5.2 Endpoints REST Base (Node.js)**

| Módulo | Método | Endpoint | Acceso (Roles) | Descripción y Parámetros |
| :---- | :---- | :---- | :---- | :---- |
| **Auth** | `POST` | `/api/auth/register` | Público | Alta y registro inicial de usuario con rol por defecto `USER`. |
| **Auth** | `POST` | `/api/auth/login` | Público | Autenticación mediante credenciales; emite token seguro o inicializa sesión. |
| **Auth** | `GET` | `/api/auth/me` | Autenticado | Devuelve los atributos esenciales y rol del usuario de la sesión actual. |
| **Adopciones** | `GET` | `/api/animals` | Público | Consulta listado de animales admitiendo filtros opcionales (`species`, `status`). |
| **Adopciones** | `GET` | `/api/animals/:id` | Público | Devuelve el detalle exhaustivo de la ficha de un animal por su identificador. |
| **Adopciones** | `POST` | `/api/adoption-requests` | `USER` | Registra una nueva solicitud de adopción asociada al usuario autenticado. |
| **Adopciones** | `GET` | `/api/adoption-requests` | Autenticado | Consulta solicitudes. Retorna únicamente las propias para `USER`; retorna todas para `ADMIN`. |
| **Adopciones** | `PATCH` | `/api/adoption-requests/:id/status` | `ADMIN` | Modifica estado de solicitud. En `APPROVED`, ejecuta transacción para marcar animal como `ADOPTED` y cerrar el resto. |
| **Mapa / Colonias** | `GET` | `/api/map-reports` | Público / Roles | Listado de puntos en mapa filtrable por `type` y `status`. Aplica enmascaramiento espacial según rol (OD-01). |
| **Mapa / Colonias** | `POST` | `/api/map-reports` | `USER, ADMIN` | Alta de incidencia. `USER` y `ADMIN` pueden crear `LOST` o `SIGHTING`; únicamente `ADMIN` puede crear `COLONY`. |
| **Mapa / Colonias** | `PATCH` | `/api/map-reports/:id/status` | Autor, ADMIN | Actualiza el estado operativo del reporte (`OPEN` a `RESOLVED` o viceversa). |
| **Mapa / Colonias** | `POST` | `/api/map-reports/:id/notes` | `VOLUNTEER, ADMIN` | Agrega un nuevo registro o anotación de seguimiento sanitario/operacional a la colonia especificada. |

# **6\. Reglas de Seguridad, Control de Versiones y Metodología de Trabajo**

A fin de garantizar un entorno de desarrollo profesional, predecible y blindado frente a brechas operacionales, se establecen los siguientes principios de obligado cumplimiento:

* **Seguridad, Credenciales y Gestión de Secretos:**  
  * Queda estrictamente prohibido incrustar tokens, claves de conexión a la base de datos o firmas secretas directamente en el código fuente de frontend o backend.  
  * Es obligatorio el uso de variables de entorno canalizadas mediante ficheros `.env` en local, los cuales deben estar explícitamente incorporados en el archivo `.gitignore` para impedir su divulgación en repositorios remotos.  
  * Se mantendrá obligatoriamente un archivo documentado `.env.example` en la raíz del repositorio que sirva como plantilla estructurada de las variables requeridas (sin incluir valores productivos ni secretos reales).  
* **Gobernanza del Repositorio y Control de Git:**  
  * Las herramientas de asistencia mediante Inteligencia Artificial tienen terminantemente prohibido generar commits automáticos, interactuar directamente con comandos push/merge o reescribir la configuración o el historial de Git del repositorio.  
  * El desarrollador humano conserva el control, la revisión crítica de cambios (diffing) y la ejecución exclusiva de todas las operaciones de versionado en Git.  
* **Regla Anti-Invención y Progreso Incremental:**  
  * El equipo se ceñirá con exactitud a los modelos relacionales, esquemas de tabla y contratos de API REST documentados en este estándar. Está prohibido crear de manera no coordinada nuevas rutas, cambiar nombres de campos o incorporar librerías auxiliares fuera de especificación.  
  * El desarrollo avanzará en bloques funcionales atómicos, verificables y testeables.  
  * Cada hito o entrega técnica deberá explicitar claramente su avance real mediante dos categorías transparentes: qué componentes están 100% implementados y funcionales, y qué elementos permanecen pendientes según el contrato establecido.

# **7\. Arquitectura de Directorios, Decisiones Técnicas de Implementación y Control de Progreso**

Para alinear el desarrollo con la estructura modular y las convenciones arquitectónicas seguidas en clase, el repositorio único (`proteccion-animal`) se organiza bajo las siguientes directrices:

## **7.1 Organización Monorepo y Árbol de Directorios Oficial**

```
proteccion-animal/
├── .gitignore
├── README.md
├── PROGRESS.md
├── backend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example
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
│           │       ├── errors.ts
│           │       ├── Id.ts
│           │       ├── Fechas.ts
│           │       ├── Texto.ts
│           │       └── ResponseAPI.ts
│           ├── publicZone/
│           │   ├── auth/
│           │   │   ├── controllers/
│           │   │   │   └── AuthController.ts
│           │   │   ├── services/
│           │   │   │   ├── JwtTokenService.ts
│           │   │   │   └── PasswordHasherService.ts
│           │   │   └── models/
│           │       ├── Cuenta.ts
│           │       ├── Email.ts
│           │       └── Password.ts
│           │   └── adoptions/
│           │       ├── controllers/
│           │       │   ├── AnimalsController.ts
│           │       │   └── AdoptionRequestsController.ts
│           │       └── models/
│           │           ├── Animal.ts
│           │           └── AdoptionRequest.ts
│           └── operationalZone/
│               └── catColonies/
│                   ├── controllers/
│                   │   └── MapReportsController.ts
│                   └── models/
│                       ├── MapReport.ts
│                       └── ColonyNote.ts
└── frontend/
    ├── angular.json
    ├── package.json
    ├── tsconfig.json
    ├── tsconfig.app.json
    ├── public/
    │   └── images/
    └── src/
        ├── index.html
        ├── main.ts
        ├── styles.css
        ├── environments/
        │   ├── environment.ts
        │   └── environment.development.ts
        ├── app_init/
        │   ├── app.config.ts
        │   ├── app.routes.ts
        │   └── routes/
        │       ├── adoptions/
        │       │   ├── adoptions.routes.ts
        │       │   └── guards/
        │       └── catColonies/
        │           ├── catColonies.routes.ts
        │           └── guards/
        └── modules/
            ├── _shared_/
            │   ├── controllers/
            │   │   └── services/
            │   │       ├── api-backend.service.ts
            │   │       └── session-state.service.ts
            │   ├── directives/

            │   │   └── has-role.directive.ts
            │   ├── models/
            │   │   └── IResponseAPI.ts
            │   └── views/
            │       └── navbar/
            │           ├── navbar.ts
            │           ├── navbar.html
            │           └── navbar.css
            ├── auth/
            │   ├── controllers/
            │   │   └── services/
            │   │       └── auth.service.ts
            │   ├── models/
            │   │   ├── IUsuario.ts
            │   │   └── formModels/
            │   │       └── IFormAuth.ts
            │   └── views/
            │       └── login-register/
            │           ├── login-register.ts
            │           ├── login-register.html
            │           └── login-register.css
            ├── adoptions/
            │   ├── controllers/
            │   │   └── services/
            │   │       ├── animals.service.ts
            │   │       ├── adoptions.service.ts
            │   │       ├── breeds.service.ts
            │   │       └── adoption-state.service.ts
            │   ├── models/
            │   │   ├── IAnimal.ts
            │   │   └── IAdoptionRequest.ts
            │   └── views/
            │       ├── catalog/
            │       │   ├── catalog.ts
            │       │   ├── catalog.html
            │       │   └── catalog.css
            │       ├── animal-detail/
            │       │   ├── animal-detail.ts
            │       │   ├── animal-detail.html
            │       │   └── animal-detail.css
            │       ├── my-requests/
            │       │   ├── my-requests.ts
            │       │   ├── my-requests.html
            │       │   └── my-requests.css
            │       └── admin-requests/
            │           ├── admin-requests.ts
            │           ├── admin-requests.html
            │           └── admin-requests.css
            └── catColonies/
                ├── controllers/
                │   └── services/
                │       ├── map-reports.service.ts
                │       └── map-state.service.ts
                ├── models/
                │   ├── IMapReport.ts
                │   └── IColonyNote.ts
                └── views/
                    └── map-view/
                        ├── map-view.ts
                        ├── map-view.html
                        └── map-view.css
```

## **7.2 Decisiones Técnicas de Implementación Cerradas**

* **Enfoque funcional de 1 protectora:** Plataforma de gestión integral de una protectora de animales (catálogo propio de adopción, colonias felinas gestionadas por voluntarios/admin y recepción/difusión local de avisos ciudadanos de animales perdidos y avistamientos en el mapa).  
* **Backend (Node.js \+ Express en TypeScript):** Código fuente escrito en TypeScript bajo `backend/src/` y compilado a `backend/dist/` (ignorado en Git). Inicialización en `app_init/server.ts` y `config_pipeline_express/configPipeline.ts`. Módulos organizados en `backend/src/modules/` (con `_shared_/`, `publicZone/` y `operationalZone/`). Acceso a PostgreSQL mediante el driver nativo `pg` encapsulado en `modules/_shared_/controllers/DbServices/PostGressDBService.ts` implementando `IDBService.ts`, manteniendo consultas SQL parametrizadas y transacciones explícitas (`BEGIN`, `COMMIT`, `ROLLBACK`) para los flujos atómicos de OD-02. Uso de `jsonwebtoken` (`JwtTokenService.ts`), `bcryptjs` (`PasswordHasherService.ts`) y modelos de dominio/Value Objects (`Email.ts`, `Password.ts`, `Id.ts`, `Fechas.ts`, `Texto.ts`, `ResponseAPI.ts`, `errors.ts`).  
* **Frontend (Angular Standalone siguiendo convenciones de clase):** Configuración centralizada en `src/app_init/` (`app.config.ts`, `app.routes.ts` y rutas por módulo en `app_init/routes/adoptions/` y `app_init/routes/catColonies/` con sus `guards/`). Recursos públicos bajo `public/images/`. Módulos funcionales organizados bajo `src/modules/` (`_shared_/`, `auth/`, `adoptions/` y `catColonies/`) con separación explícita en `controllers/services/`, `models/` (incluyendo `formModels/`) y `views/` (componentes en `login-register/`, `catalog/`, `animal-detail/`, `my-requests/`, `admin-requests/` y `map-view/` con archivos `.ts`, `.html` y `.css` separados). Maquetación combinando Bootstrap 5 y CSS propio.  
* **Gestión de estado modular (Slices en Angular):** Prohibido concentrar todo el estado en un único `state-global.service.ts` monolítico; el estado reactivo se divide en servicios especializados por dominio (`session-state.service.ts`, `adoption-state.service.ts` y `map-state.service.ts`).  
* **Directivas estructurales para control de acceso y optimización del DOM:** Se implementará una única directiva estructural personalizada (`HasRoleDirective` con selector `*appHasRole` en `modules/_shared_/directives/has-role.directive.ts`) mediante inyección de `TemplateRef` y `ViewContainerRef` coordinada con `session-state.service.ts`, orientada exclusivamente a la autorización y control de acceso por rol (`USER`, `VOLUNTEER`, `ADMIN`) para incrustar la plantilla (`createEmbeddedView`) o retirarla del DOM (`clear()`) sin generar nodos residuales. Para evitar sobreingeniería y código innecesario, cualquier otra condición local de interfaz o flujo de interacción (como comprobar la disponibilidad de un animal `AVAILABLE`, la selección activa de elementos en listas o mapa, la apertura interactiva de formularios tras clic en el mapa o el control de estados de carga y error) se resolverá de forma exclusiva mediante el bloque de control `@if` nativo de Angular, quedando terminantemente prohibido crear directivas estructurales personalizadas adicionales para casuísticas puntuales.  
* **Cartografía y Geolocalización:** Despliegue de Leaflet con OpenStreetMap (OSM) sin dependencia de API keys externas, capturando coordenadas `lat`/`lng` mediante clic interactivo en el mapa junto con el campo `address_label`.  
* **Seguimiento y Control en PROGRESS.md:** Se mantiene en la raíz el archivo `PROGRESS.md` actualizado tras cada paso con tareas completadas y pendientes para asegurar trazabilidad frente al profesor y cumplir la regla anti-invención.

## **7.3 Estándares de Angular Moderno y Teoría Aplicada (para Agentes de IA)**

* **Estado y reactividad modular:** Usar `signal()` para estado mutable en los slices (`session-state.service.ts`, `adoption-state.service.ts`, `map-state.service.ts`), exponerlo con `.asReadonly()`, usar `computed()` para valores derivados, `linkedSignal()` para filtros dependientes entre sí (p. ej., especie \-\> raza/estado) y `effect()` únicamente para efectos secundarios reales (como sincronización con `localStorage`).  
* **Comunicación e inyección de dependencias:** Usar siempre `input()` y `output()` \+ `emit()` para comunicación padre-hijo, e `inject()` en lugar de inyección por constructor en componentes, servicios, guards y resolvers.  
* **Rutas, precarga y peticiones HTTP:** Usar `loadComponent` para carga diferida de rutas, `ResolveFn` cuando la vista requiera datos precargados antes de activarse (p. ej., detalle de animal o panel por rol), y `httpResource` para consultas reactivas vinculadas a señales.  
* **Formularios y seguridad:** Usar Signal Forms (`form()`, validadores tipados, `FormField` / `FormRoot`) y `viewChild()` cuando se necesite referenciar nodos del DOM (como el contenedor de reCAPTCHA). Integrar reCAPTCHA en `login-register` y en formularios públicos sensibles (solicitud de adopción).  
* **Plantillas, control de flujo y directivas:** Usar siempre `@if`, `@for` (obligatoriamente con `track` por ID) y `@switch`. Usar `NgClass` o clases dinámicas (`[class.xxx]`) para estados visuales (`AVAILABLE`, `ADOPTED`, `OPEN`, `RESOLVED`). Mantener `*appHasRole` (`HasRoleDirective`) exclusivamente para autorización transversal por rol y `@if` nativo para condiciones locales de UI.  
* **Higiene de código y entornos:** Prohibido crear archivos vacíos, stubs sin implementar o servicios sin lógica. Prohibido dejar bloques de código comentado, imports sin uso o `console.log`. Importar siempre desde `environment.ts` (nunca importar `environment.development.ts` directamente en los servicios).