# Animales y solicitudes (OD-02)

Prefijo /api; convenciones en [API_CONTRACT](../API_CONTRACT.md). Ver ARCH OD-02 y DB_CONTRACT.

## DTO

- AnimalDTO: {id,name,species,breed,age,sex,status,description,image_url,created_at,updated_at}. description/image_url null posibles. ADMIN añade archived_at (null o fecha).
- RequestDTO USER: {id,animal_id,user_id,status,created_at,updated_at}; ADMIN añade admin_notes (nullable) y applicant {id,name,email}. No hash ni datos ajenos a expediente. El usuario ve su propio estado e historial; la ficha se obtiene por catálogo cuando visible.
- HistoryDTO USER: {id,request_id,previous_status,new_status,reason,created_at}; ADMIN añade actor_id (nullable en MIGRATED). No admin_notes ni identidad del gestor a USER. Status/causas según DB_CONTRACT.

## Catálogo

| Método/ruta         | Rol     | Entrada                                              | Respuesta                                         |
| ------------------- | ------- | ---------------------------------------------------- | ------------------------------------------------- |
| GET /animals        | público | species?,status?,includeArchived?,limit,offset       | 200 lista AnimalDTO; status por defecto AVAILABLE |
| GET /animals/:id    | público | includeArchived?                                     | 200 AnimalDTO o 404                               |
| POST /animals       | ADMIN   | {name,species,breed,age,sex,description?,image_url?} | 201 AnimalDTO AVAILABLE                           |
| PATCH /animals/:id  | ADMIN   | campos POST parciales (>=1)                          | 200 AnimalDTO; archivado 409                      |
| DELETE /animals/:id | ADMIN   | sin body                                             | 204 archivo lógico terminal; repetir archivo 204  |

name 1..100; species 1..50 (ej. Cat/Dog, conservar valores V1), breed 1..100, age entero 0..2147483647 (años), sex 1..10 (ej. Female/Male; sin inventar enum V1). description null o 1..4000; image_url null o URL https válida <=500 (no fetch del backend). Filtro species coincidencia sin distinguir case; status AVAILABLE/ADOPTED. Archivo excluido del público incluso al consultar ID. No aceptar id, status, timestamps ni archived_at como body. No reabrir adopción aprobada.

## Solicitudes

| Método/ruta                         | Rol                        | Entrada                  | Respuesta                                                                             |
| ----------------------------------- | -------------------------- | ------------------------ | ------------------------------------------------------------------------------------- |
| POST /adoption-requests             | USER                       | {animal_id,captchaToken} | 201 RequestDTO PENDING; 409 si ADOPTED/duplicado activo; 404 si inexistente/archivado |
| GET /adoption-requests              | USER propias / ADMIN todas | limit,offset,status?     | 200 lista RequestDTO                                                                  |
| PATCH /adoption-requests/:id/status | ADMIN                      | {status,admin_notes?}    | 200 RequestDTO; 409 transición inválida                                               |
| GET /adoption-requests/:id/history  | titular USER / ADMIN       | limit,offset             | 200 lista HistoryDTO o 404                                                            |

Solicitud: no motivation, user_id del servidor, CAPTCHA validado con contexto `adoption_request`. Máximo 10 intentos por hora y cuenta autenticada, independiente de login/registro; al excederlo responder 429 con Retry-After. Status filtro en enum completo; mutation status solo IN_REVIEW, APPROVED, REJECTED. admin_notes opcional null o 1..4000; ausente no cambia, solo ADMIN, nunca visible USER. PENDING→IN_REVIEW→APPROVED/REJECTED; terminales inmutables. CLOSED solo automático, 400 si cliente envía CLOSED. Rechazar cualquier otro campo. VOLUNTEER/ANÓNIMO no solicitan ni consultan trámites; ADMIN no crea solicitudes.

## Transacciones

1. Para alta, transición o archivo, determinar animal_id (inmutable), iniciar transacción y bloquear fila animal primero, releer estado/archivo, bloquear solicitudes necesarias en orden por id, revalidar permisos. Insertar solicitud y CREATED; editar estado e historial TRANSITION.
2. APPROVED: verificar animal AVAILABLE y solicitud IN_REVIEW; marcar APPROVED, animal ADOPTED; cerrar solo otras PENDING/IN_REVIEW y añadir OTHER_APPROVED por cada cierre. No cambiar REJECTED.
3. Archivo: fijar archived_at, cerrar abiertas con ANIMAL_ARCHIVED; no tocar otras terminales. Repetir archivo no duplica historial.
4. Mismo cliente pg; commit o rollback. Índices parciales respaldan unicidad, errores de conflicto → 409. No aceptar solicitudes tras adoptar o archivar. No simular éxito en cliente.

Ejemplos: POST `{"animal_id":1,"captchaToken":"TOKEN_DE_PRUEBA"}` válido; añadir motivation o user_id → 400. PATCH `{"status":"APPROVED"}` sobre PENDING → 409; tras IN_REVIEW, 200 y otros cierres atómicos. Usuario ajeno historia → 404; voluntario → 403.
