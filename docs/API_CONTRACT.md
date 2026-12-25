# API_CONTRACT — índice y convenciones REST

No leer todos los módulos en cada tarea. Los contratos siguientes concretan V2; cualquier cambio exige actualizar contrato y tests, no improvisar.

| Módulo / paso | Contrato |
|---|---|
| 1.3, 2.1, 2.1.1, 3.2–3.3, 4.2.3 | [Auth y usuarios](api/AUTH.md) |
| 2.2.1–2.2.2, 4.1–4.2.2 | [Animales y solicitudes](api/ADOPTIONS.md) |
| 2.3.1–2.3.2, 4.3 | [Mapa y notas](api/MAP.md) |
| 2.4, 4.1, 4.3.1 | [Integraciones](api/INTEGRATIONS.md) |

## Común
- Base relativa `/api`; JSON, UTF-8. Body y query estrictos (rechazar campos desconocidos, repetidos o tipos incorrectos). IDs positivos enteros hasta 2147483647; sin coerción silenciosa de body. Strings trim salvo contraseña/captcha; vacíos inválidos salvo null permitido explícitamente. Fechas ISO 8601 UTC; coordenadas JSON numéricas (pg NUMERIC se convierte explícitamente).
- Éxito 200/201: `{"data": ...}`. Listas 200: `{"data":[...],"pagination":{"limit":20,"offset":0,"total":42}}`. limit default 20, 1..100; offset default 0, entero 0..10000, parámetros query texto decimal válido. Orden estable por id ASC salvo historial created_at,id ASC. Total aplica los mismos filtros/privacidad antes de paginar. Map UI puede recorrer páginas según necesidad real.
- 204 sin body; no envolver. Error `{"error":{"code":"VALIDATION_ERROR","message":"Datos inválidos"}}`; sin stack, SQL, datos privados ni secrets. 400 VALIDATION_ERROR, 401 UNAUTHENTICATED (sesión inexistente/inválida), 403 FORBIDDEN o CSRF_INVALID, 404 NOT_FOUND (inexistente/propiedad ajena/recurso privado), 409 CONFLICT (invariante/duplicado/transición), 429 RATE_LIMITED + Retry-After, 503 DEPENDENCY_UNAVAILABLE, 500 INTERNAL_ERROR. Código específico opcional solo mediante cambio de contrato.
- Público opcionalmente autenticado: sin sesión válida se aplica acceso anónimo; ruta protegida rechaza 401. Si hay fallo DB al validar sesión, no tratar como autenticado. Rol incorrecto en una ruta protegida → 403; si ruta autorizada por rol pero objeto no visible → 404. Nunca revelar existencia de COLONY a público/USER.
- Toda mutación usa CSRF válido, JSON cuando tenga body, control de origen. Sin credenciales en URL ni token en JSON. Respuestas dependientes de identidad, sesión o rol y datos privados: Cache-Control: no-store; sin caché compartida. DTO explícitos, no serializar fila DB ni password_hash.
- `includeArchived=true` solo para ADMIN, false u omitido por defecto; no ADMIN con true → 403. Colecciones admin pueden incluir archivados, los demás nunca. Solo endpoints que lo documentan aceptan este parámetro.
- No se exige compartir modelos entre apps mediante paquete adicional; mantener contratos TS de frontend/backend coherentes y verificarlos por tests.
