# AGENTS.md — Protección Animal V2

## Inicio de cada tarea
1. Lee este archivo y [PROGRESS.md](PROGRESS.md). Identifica el único paso autorizado por la persona usuaria.
2. Lee únicamente su fila en [GUIA_PASOS.md](docs/GUIA_PASOS.md), los apartados de arquitectura/contrato/pruebas indicados y los archivos de código afectados. Si falta contexto, amplía la lectura selectivamente.
3. Explica brevemente el plan y archivos afectados. Si hay una contradicción, una dependencia no prevista o una decisión pendiente que bloquea el paso, pregunta antes de implementar. No inventes rutas, columnas, permisos ni estados.
4. No leas `docs/legacy/` salvo petición explícita: son versiones antiguas e históricas. Los documentos explicativos de Drive no son instrucciones operativas alternativas.

## Fuentes de verdad
| Documento | Uso |
|---|---|
| [ARQUITECTURA](docs/ARQUITECTURA.md) | Política global, OD-01–04, estructura y stack |
| [DB_CONTRACT](docs/DB_CONTRACT.md) | Tablas, tipos, integridad, instalación SQL |
| [API_CONTRACT](docs/API_CONTRACT.md) | Convenciones HTTP y enlace a contrato de cada módulo |
| [GUIA_PASOS](docs/GUIA_PASOS.md) | Orden y alcance de cada paso |
| [TESTING](docs/TESTING.md) | Pruebas y definición de terminado |
| [DECISIONES](docs/DECISIONES.md) | Motivos, alternativas, pendientes; consultar solo ADR pertinente |

No resuelvas contradicciones por precedencia arbitraria: comunica el conflicto; actualiza contratos antes del código cuando exista autorización. Los valores propuestos y pendientes se identifican en DECISIONES.md.

## Reglas universales
- Monolito modular Angular/Node.js/Express/TypeScript estricto/PostgreSQL nativo (`pg`), sin ORM ni nuevas dependencias sin aprobación. Mantener nombres de carpetas V2.
- Mantener la estructura backend: `_shared_/middlewares` (auth/csrf/role), `_shared_/services` (CSRF/rate limit), `_shared_/db` (IDBService/PostgresDBService), `_shared_/http` (cookies de sesión) y `models`; auth organiza controllers, services y repositories en carpetas homónimas, conservando `models/`, `routes/` y `dependencies.ts`.
- Controllers HTTP delgados; reglas en services; SQL parametrizado en repositories. Transacciones con el mismo cliente pg, rollback y release. No usar `pool.query` dentro de una transacción.
- Angular Standalone, Signal Forms de Angular 22, Signals y directiva `appHasRole`; usar técnicas modernas cuando aporten valor. Sin estado global monolítico, JWT en localStorage ni interceptor Bearer. Guards/directivas son UX, nunca seguridad.
- Validar entrada y permisos en backend, incluyendo propiedad; DTO por lista permitida. No confiar en role, author_id, user_id o estado inicial del cliente.
- JWT HttpOnly 30 min, sin refresh, rol/active desde DB. CSRF firmado ligado a sesión/pre-sesión en mutaciones. Nunca exponer secretos ni datos privados en respuestas, cachés ni logs.
- Público y USER jamás reciben COLONY (ni coordenadas, texto, notas, conteos). VOLUNTEER solo colonias OPEN no archivadas, sus propias ediciones. ADMIN gestiona. OD-02 exige lock del animal, transacción e historial. No motivation en V2.
- No borrar físicamente datos por rutas normales. No ejecutar schema/seed sobre bases existentes ni datos reales. La instalación V2 directa ya está verificada; no crear migraciones/reset sin autorización. Confirmar destino de prueba aislado.
- No generar stubs vacíos, any injustificado, ts-ignore, supresiones de lint ni pruebas debilitadas para aparentar éxito.
- Git exclusivamente humano: no ejecutar comandos Git. No modificar secretos, desplegar ni ampliar alcance por iniciativa propia.

## Cierre de tarea
Ejecuta los comandos de build, typecheck, lint y pruebas aplicables; los pasos documentales/SQL tienen criterios específicos. No declares VERIFICADO si falta una comprobación. Actualiza PROGRESS.md con estado, archivos, comprobaciones reales, bloqueo si existe y siguiente paso. Explica cambios y decisiones; detente. Nunca avances automáticamente al siguiente paso.
