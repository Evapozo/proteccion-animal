# Reportes, colonias y notas (OD-01/03/04)

Prefijo /api; [API_CONTRACT](../API_CONTRACT.md). Públicos y USER jamás reciben COLONY (ni counts); verificar servidor, no ocultar solo el marcador.

## DTO
- ReportPublicDTO {id,type,status,title,description,lat,lng,address_label,created_at,updated_at}; únicamente LOST/SIGHTING. description/address_label nullable. No user_id, email ni notas. Si sesión USER, añadir is_owner:boolean para acciones propias; no persistir este valor en caché compartida.
- ReportPrivateDTO (VOLUNTEER/ADMIN autorizados) mismos campos + is_sensitive_protected; COLONY solo según alcance. ADMIN añade user_id, archived_at nullable a reportes visibles. No notas embebidas. DTO coordenadas numéricas.
- NoteDTO {id,colony_id,author_id,author_name,note,created_at,updated_at,is_author:boolean}; solo personal autorizado. No correo ni credenciales.

## Reportes
| Método/ruta | Rol | Entrada | Respuesta |
|---|---|---|---|
| GET /map-reports | público | type?,status?,includeArchived?,limit,offset | 200 lista DTO por rol; default OPEN |
| POST /map-reports | USER / ADMIN | {type,title,description?,lat,lng,address_label?} | 201 DTO OPEN |
| PATCH /map-reports/:id/status | autor USER de aviso / ADMIN | {status} | 200 DTO |
| PATCH /map-reports/:id | ADMIN | {title?,description?,lat?,lng?,address_label?} >=1 | 200 DTO |
| DELETE /map-reports/:id | ADMIN | sin body | 204 archivo lógico terminal; repetible |

type LOST/SIGHTING/COLONY; USER solo LOST/SIGHTING, ADMIN todos. type y status filtros enum (estatus OPEN/RESOLVED); pedir COLONY como público/USER devuelve lista vacía y total=0; VOLUNTEER solo OPEN no archivada (otros tipos públicos). Solo ADMIN includeArchived=true. title 1..200, description null o 1..4000, lat/lng finitos numéricos en -90..90/-180..180 y precisión máxima 8 decimales (validar o normalizar explícitamente), address_label null o 1..255. Evitar datos personales/domicilios en avisos; moderación reactiva. No aceptar user_id, type en PATCH, status fuera de ruta, is_sensitive_protected ni fechas. Server fija autor/OPEN/protected según type.
Autor USER solo de LOST/SIGHTING propio; ADMIN puede resolver/reabrir cualquier reporte no archivado; archivado 409 ante cambios. Si recurso privado, 404; si USER intenta crear COLONY, 403; VOLUNTEER no crea reportes. Proteger notas/archivo concurrente (bloquear fila reporte al escribir nota o cambiar estado/archivo, revalidar). Archivo nunca borra notas.

## Notas
| Método/ruta | Rol | Entrada | Respuesta |
|---|---|---|---|
| GET /map-reports/:id/notes | VOLUNTEER en colonia OPEN no archivada / ADMIN | limit,offset | 200 lista NoteDTO |
| POST /map-reports/:id/notes | VOLUNTEER en OPEN no archivada / ADMIN no archivada | {note} | 201 NoteDTO |
| PATCH /map-reports/:id/notes/:noteId | VOLUNTEER autor propio en OPEN no archivada / ADMIN no archivada | {note} | 200 NoteDTO |

note 1..4000; author_id del servidor. Validar tipo COLONY, estado, colonia de noteId, autor y rol; no notas de avisos; 404 si no visible, IDs cruzados o nota ajena; ADMIN escritura archivada 409. ADMIN incluye resueltas/archivadas en lectura. Sin DELETE notas. No devolver notas en errores, logs, caché pública o integraciones.

Ejemplos: USER POST `{"type":"LOST","title":"Perro perdido","lat":40.4,"lng":-3.7}` → 201 OPEN; COLONY → 403; lat=91 → 400. Público GET ?type=COLONY → 200 data=[],total=0. VOLUNTEER editar nota ajena → 404; ADMIN puede editar solo no archivada.
