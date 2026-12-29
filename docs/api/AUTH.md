# Auth, health y usuarios

Prefijo /api. Convenciones en [API_CONTRACT](../API_CONTRACT.md). Ver arquitectura Seguridad y ADR-004/009 para decisiones.

## DTO
`UserDTO = {id:number,name:string,email:string,role:'USER'|'VOLUNTEER'|'ADMIN',active:boolean,created_at:string,updated_at:string}`. Solo para propio usuario o ADMIN; nunca password_hash. `PublicAuthDTO` no existe: registro y login devuelven UserDTO del propio.

| Método y ruta | Rol | Entrada | Respuesta |
|---|---|---|---|
| GET /health | público | ninguna | 200 data {status:"ok"} si SELECT 1; 503 si DB no disponible |
| GET /auth/csrf | público | ninguna | 200 data {status:"ok"}; Set-Cookie de par CSRF ligado a jti válido o pre-sesión |
| POST /auth/register | público + CSRF | {name,email,password,captchaToken} | 201 UserDTO, no login automático; email duplicado 409 |
| POST /auth/login | público + CSRF | {email,password,captchaToken} | 200 UserDTO y Set-Cookie JWT/CSRF rotados; 401 genérico |
| GET /auth/me | autenticado | ninguna | 200 UserDTO o 401 |
| POST /auth/logout | público + CSRF válido | sin body | 204, borra cookies de sesión, CSRF/pre-sesión; repetible inicializando CSRF si necesario |
| GET /users | ADMIN | limit,offset | 200 lista UserDTO |
| PATCH /users/:id | ADMIN | {role?,active?} al menos uno | 200 UserDTO; último ADMIN activo 409 |

## Validación
- name 1..150; email 1..255 normalizado trim/lower, formato email válido. password nueva >=15 caracteres, <=72 bytes UTF-8; aceptar cualquier composición, no trim. Login no aplica mínimo de registro a cuentas históricas, pero rechaza exceso de bytes, vacío y formato inválido; errores de credenciales genéricos. captchaToken string no vacío <=4096, solo transitorio. role enum, active boolean, al menos un campo; negar otros.
- reCAPTCHA Enterprise (checkbox, `CreateAssessment` v1; ADR-014): token ausente/inválido, hostname/createTime/score/acción configurada incorrectos → 400; disponibilidad proveedor o claves ausentes → 503. La acción se comprueba solo si se configura `CAPTCHA_EXPECTED_ACTION` (widgets checkbox con renderizado explícito no admiten actions). Modo tests con servicio inyectado; no bypass productivo.
- Registrar con role=USER/active=true; login hash dummy para inexistentes, bcrypt coste 12 medido. No enumeración por login. Configurar rate limiting IP y cuenta; ver DECISIONES (valores iniciales sujetos a validación).
- JWT: HS256 como algoritmo inicial, secreto aleatorio fuerte dedicado (>=32 bytes), sub ID, iss/aud configurados, jti aleatorio, exp=30 min; sin role confiable en token. Releer cuenta/role/active. Cookies host-only, HttpOnly salvo XSRF-TOKEN, Secure prod, SameSite=Lax, Path=/; no Domain. Nombre sesión inicial pa_session; pre-sesión pa_pre_session, expiración 10 min. No devolver JWT. Borrar usando mismos atributos. Cookie no sustituye autorización.
- CSRF exige pre-sesión firmada o jti JWT válido; XSRF-TOKEN y X-XSRF-TOKEN idénticos y HMAC verificado con secreto independiente; verificar vínculo/expiración/origen esperado; comparar valores sensibles en tiempo constante, no implementar criptografía casera. Token de otra sesión inválido. GET csrf inicializa no-store; en login elimina pre-sesión y rota par. Angular HTTP relativo /api y interceptor XSRF. En logout tras expirar, obtener nuevo par pre-sesión para limpiar sin sesión. Sin refresh.
- Admin: serializar PATCH role/active con bloqueo transaccional (p.ej. advisory global), revalidar actor dentro, comprobar que queda >=1 ADMIN activo; si no 409. Desactivación y cambios de rol surten efecto en peticiones siguientes. Sin borrado físico, reset de password de terceros ni registro privilegiado.

## Ejemplos
POST /auth/register válido:
```json
{"name":"Usuario Demo","email":"persona@example.test","password":"frase-demo-larga-2026","captchaToken":"TOKEN_DE_PRUEBA"}
```
Inválido: incluir `role:"ADMIN"` → 400. Login incorrecto → 401 sin indicar si existe cuenta. PATCH /users/3 con `{"active":false}` que desactiva único ADMIN → 409. /me sin sesión → 401.
