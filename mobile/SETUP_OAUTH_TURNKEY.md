# Configuración externa: Google OAuth + Turnkey Auth Proxy (Piloto Android)

Este documento describe la configuración externa necesaria para conectar **Amapolas** (`com.amapolas.pilot`) con Google OAuth y Turnkey Auth Proxy usando una wallet embebida Stellar clásica Ed25519 (`ADDRESS_FORMAT_XLM`).

> **Regla de seguridad:** En la app móvil solo se permiten identificadores públicos con prefijo `EXPO_PUBLIC_*`. Nunca incluir secretos, llaves privadas ni frases semilla en la app, en logs, en Drive, en prompts ni en el repositorio.

## 1. Google Cloud Console (OAuth)
1. Crear un proyecto en Google Cloud Console y configurar la pantalla de consentimiento OAuth (en modo pruebas) agregando las cuentas de prueba del piloto.
2. Crear un **ID de cliente Web** (para validar el `id_token` en Turnkey) y configurar los redirects exactos que indique el panel de Turnkey.
3. Verificar que el esquema de la app coincida con `app.json`:
   - `scheme`: `amapolas`
   - `android.package`: `com.amapolas.pilot`
4. El retorno OAuth en Android requiere compilación de desarrollo (`npx expo run:android --device` y `npx expo start --dev-client`).

## 2. Turnkey (Organización + Auth Proxy + XLM)
1. Crear una organización en Turnkey y habilitar **Auth Proxy** con **Google OAuth** como único proveedor.
2. Configurar la creación de una suborganización por identidad verificada (`sub` de Google; nunca usar correo como clave primaria).
3. Configurar la cuenta Stellar clásica:
   - Curva: `CURVE_ED25519`
   - Formato: `ADDRESS_FORMAT_XLM` (dirección pública `G...`)
4. Verificar en pruebas extremo a extremo en Android (Galaxy A37):
   - Primera entrada crea dirección `G...`.
   - Cancelación mantiene a la usuaria fuera.
   - Timeout recupera el alta pendiente sin duplicar.
   - Cierre de sesión revoca credenciales locales sin borrar la wallet.
   - Reingreso con la misma cuenta devuelve exactamente la misma dirección `G...`.
   - Cuenta Google distinta es rechazada sin fusionar saldos ni sustituir la wallet vinculada.

## 3. Variables públicas permitidas en la app (`.env` local, sin commitear)
```bash
EXPO_PUBLIC_API_URL=http://127.0.0.1:3000
EXPO_PUBLIC_TURNKEY_ORG_ID=<tu-turnkey-org-id-publico>
EXPO_PUBLIC_TURNKEY_AUTH_PROXY_URL=<tu-auth-proxy-url>
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<tu-google-web-client-id>
```

Si estas variables no están definidas durante la demo local del piloto, `src/auth/turnkeyWallet.ts` utiliza un fallback determinista respaldado por Android Keystore (`expo-secure-store`) exclusivamente para Stellar **Testnet** (sin persistir ni registrar frases semilla).

## 4. Lista de verificación de riesgos antes de dinero real (Pre-Mainnet)
- [ ] Exportación segura y recuperación independiente validadas (si se pierde Google, la recuperación no debe dejar fondos bloqueados sin plan documentado).
- [ ] Políticas de firma en Turnkey auditadas (límites, activos permitidos, autorización vinculada al dispositivo).
- [ ] Backend autenticado con TLS en infraestructura de confianza (nunca servidor local ni Ollama expuesto).
- [ ] Activo, emisor, tasa y costos verificables en Mainnet.
- [ ] Prueba de usuario confirmando que nadie confunde el modo práctica con dinero real.
- [ ] Revisión de consumo y límites del plan gratuito de Turnkey y Google Cloud.
