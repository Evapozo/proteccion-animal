# Integraciones — contratos independientes del proveedor

Prefijo /api; [API_CONTRACT](../API_CONTRACT.md). No instalar/integrar proveedor hasta verificar términos y aprobar elección (paso 2.4).

| Método/ruta | Rol | Query | Resultado |
|---|---|---|---|
| GET /geocode | USER/ADMIN | q texto trim 3..200 | 200 data: máximo 5 elementos {label:string,lat:number,lng:number} |
| GET /breeds | público | species Cat o Dog, case-insensitive | 200 data: lista {name:string} normalizada, única y ordenada |

Sin paginación: listas externas acotadas (razas máximo 500; si proveedor supera límite, documentar estrategia antes de cambiar contrato). Validar respuesta de proveedor, descartar inválidos, no reenviar respuesta raw ni claves. 400 query inválida, 429 límite/Retry-After, 503 caídas/timeout. 200 data=[] si sin coincidencias. Cliente filtra/muestra fallback local; no impedir creación de adopción ni aviso. Para otras especies, ficha local sin consultar breeds.
- Proxies backend con destino HTTPS fijo, sin URLs arbitrarias del cliente; secretos solo env. timeout inicial 5 s; caché limitada y TTL, sin almacenar consultas de dirección sensibles innecesariamente; rate limit por identidad/IP. No reintentar en cascada.
- geocode por búsqueda explícita (no autocomplete) y únicamente alta LOST/SIGHTING. Nunca enviar colonia a proveedor; ADMIN usa clic/manual para COLONY. La UI no debe mostrar formulario de geocode para colonia.
- Leaflet/OSM: respetar atribución, términos de tiles y privacidad del viewport; revisar proveedor antes de publicar. No afirmar anonimato de navegación del mapa.
