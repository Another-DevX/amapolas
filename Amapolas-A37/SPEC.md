# Amapolas · Samsung Galaxy A37 · v2

**Objetivo del piloto.** Una emprendedora puede entrar con Google, verificar una venta y apartar dinero de ejemplo sin administrar llaves. Criterio de éxito: repetirlo sin indicaciones humanas y reconocer siempre si está practicando.

![Inicio con Google y los dos modos](flujos/01-loading.svg)

## Portafolio

Amapolas-A37.svg agrupa 10 recorridos y 4 conjuntos de estados. La fila superior representa la cuenta real y la inferior práctica. Son 68 diseños únicos en 136 variantes. Las vistas compartidas se repiten en el tablero para que se entienda cada recorrido. Los importes, QR y datos de ejemplo carecen de valor. Los diseños verdes se muestran para revisión, la demo solo usa práctica.

- Importar el SVG al lienzo de Figma Design o los tableros de flujos/ por separado. Las carpetas real/ y practica/ contienen cada pantalla. Los textos dependen de las fuentes disponibles. No se crean conexiones de Figma ni sincronización automática.
- Abrir Amapolas-A37.html con un navegador sin conexión. Se puede filtrar, ampliar, avanzar y descargar cada variante. Los botones de las ilustraciones no realizan operaciones.
- Editar ui.cjs para componentes, paletas, aviso y flor. Editar views.cjs para estados y flows.cjs para recorridos. Ejecutar node build.cjs con Node 22. Para la validación de render, instalar sharp como dependencia de desarrollo y ejecutar node check.cjs.
- **Un commit por cada tarea completada**, después de verificar el resultado y revisar el diff. Registrar el hash en la tarea. Nunca incluir secretos.

## Solo Android

Usar Galaxy A37 para desarrollo, demo y validación. El lienzo lógico de 390 × 845 respeta la proporción de 1080 × 2340. Adaptar a las dimensiones reales, densidad y barras del sistema con safe-area-context. Botones de al menos 52 dp, texto desde 18 sp, cifras grandes, contraste mínimo de texto 4,5 a 1. Validar con TalkBack, tamaño al 200 %, reducción de movimiento, gesto Atrás y teclado abierto. El teléfono es el único cliente. La laptop puede servir el backend y la inferencia de prueba.

- React Native 0.88, Expo SDK 58, React 19.3, TypeScript estricto, Expo Router, react-native-svg y Reanimated. Fijar lockfile al comprobar compatibilidad. Android Studio, SDK de Android, JDK compatible y ADB. Compilar con npx expo run:android --device y usar npx expo start --dev-client. El retorno OAuth necesita una compilación de desarrollo con esquema registrado.
- React Hook Form y Zod para borradores. TanStack Query para lecturas, React reducer para guía. Fastify y SQLite en el Mac para el piloto. Conexión de depuración USB mediante adb reverse tcp:3000 tcp:3000. En producción usar API autenticada con TLS. No publicar el servidor local ni Ollama.
- Práctica y cuenta real comparten orden, etiquetas y posición, incluida la flor fija. Solo cambian paleta y banda “PRÁCTICA · Sin dinero real”. La banda persiste en recibos, revisión y errores, incluida la lectura con TalkBack. Mantenerla en cualquier exportación de práctica. Nunca activar pagos reales desde enlaces de prueba. Sesiones, cuentas, saldos y emisores segregados. Ante una discrepancia bloquear la operación.

## Google y Stellar

Un único botón Continuar con Google. El selector y el consentimiento pertenecen a Google. Si cancela, la usuaria sigue fuera. El callback válido reanuda su wallet o crea una al entrar por primera vez. Tras un timeout recuperar el alta pendiente antes de reintentar. Ante una cuenta Google distinta no fusionar saldos ni sustituir la wallet vinculada. No usar correo como clave primaria.

**SDK elegido para evaluar.** @turnkey/react-native-wallet-kit con Auth Proxy y solo Google OAuth. Una suborganización de usuario por identidad verificada. Configurar una cuenta Stellar clásica Ed25519 con ADDRESS_FORMAT_XLM. Comprobar que se crea la dirección G esperada, que el usuario puede firmar para Stellar y que un nuevo inicio devuelve la misma dirección. La selección se basa en documentación, falta una prueba de extremo a extremo en Android. El Wallet SDK de Stellar sirve para integrar protocolos de red. Accesly ofrece Google y Stellar en React, sin soporte React Native confirmado para este piloto.

**Claves.** Google acredita identidad y Turnkey administra la semilla de la wallet embebida. No guardar frases semilla en Drive, preferencias, logs, backend ni prompts. Persistir solo IDs de usuario, suborganización y wallet, dirección pública y entorno. Sesión local protegida mediante el almacenamiento seguro del SDK y Android Keystore. Cerrar sesión revoca credenciales locales sin borrar la wallet. El inicio con Google es el único acceso. Si se pierde Google, la recuperación queda condicionada a recuperar esa cuenta. Validar exportación segura, recuperación independiente, políticas de firma y revisión de riesgos antes de aceptar dinero real.

**Configuración externa.** Crear un proyecto de Google Cloud con OAuth y usuarios de prueba. Configurar los redirects exactos del panel Turnkey, origen, esquema de app y audiencias. Configurar organización Turnkey, Auth Proxy e ID de cliente web Google. Solo identificadores públicos en EXPO_PUBLIC_*. Mantener secretos solo en infraestructura de confianza. Comprobar consumo antes de exceder el plan gratuito. No se han creado cuentas ni solicitado credenciales.

## Transacciones

![Cobro de una venta](flujos/02-charge.svg)

Con @stellar/stellar-sdk construir XDR en API y verificar independientemente los campos en la app. Crear la dirección no activa la cuenta. Financiar en Testnet mediante Friendbot, preparar la línea de confianza AMAP de emisor fijo y emitir saldo de ejemplo. Un AMAP representa un peso ficticio. Nada de Mainnet en el piloto. Una operación real necesitaría activo, emisor, tasa y costo verificables.

POST /charges crea referencia única. GET /charges/:id devuelve estado. Para la demo de un solo teléfono el operador dispara por separado el pago de prueba en el backend. La guía no tiene acceso. Guardar hash, XDR y clave idempotente antes de transmitir. Consultar getTransaction tras sendTransaction. Nunca marcar éxito por una captura, PENDING o NOT_FOUND. Comprobar destino, referencia, activo, emisor y monto. Deduplicar por hash e índice. Si se interrumpe, recuperar el mismo intento. Nunca reenviar por timeout.

![Enviar plata](flujos/03-recipient.svg)

Antes de firmar, cotejar destino, red, memo, activo, monto, costos y secuencia con la intención revisada. Una modificación invalida la revisión. Solo la usuaria puede confirmar. Requerir autorización vinculada al dispositivo para uso con fondos reales. Reservas de apartados contables en SQLite, sin bloqueo on-chain. Disponible = saldo confirmado menos apartados y reservas pendientes.

## Asistencia y efectivo

![Guía por voz](flujos/07-help.svg)

La flor permanece en el centro inferior sobre el área segura y el teclado, excepto durante vistas externas protegidas. Hasta tres opciones locales según la vista, más hablar y escribir. El cursor subraya o señala un objetivo identificado por ID durante 350–550 ms sin capturar pulsaciones. Si se reduce el movimiento, usar contorno estático. En ambos modos puede explicar y completar campos permitidos a petición explícita. Permitir corregir, deshacer o descartar. Preguntar ante importes dudosos u homónimos. Nunca señalar Confirmar, enviar, firmar, cambiar de entorno, manejar login o solicitar credenciales.

Captura con expo-audio, lectura con expo-speech y guiones locales. Para preguntas libres, clip temporal de hasta 15 segundos, FFmpeg a PCM mono de 16 kHz, whisper.cpp base multilingüe y Ollama qwen3.5:9b en el Mac. Eliminar audio al terminar. Validar JSON con Zod, ignorar respuestas tardías. Si el servidor falla conservar guiones locales y entrada manual. Sin API de IA pagada obligatoria.

MoneyGram solo simulado. Sin registro ni solicitudes. MockRamp simula cotización, costo, vencimiento, verificación externa, recepción y entrega con importes ficticios. No pedir documentos. No anunciar disponibilidad en Colombia.

## Pruebas que bloquean el piloto

1. Primera entrada, cancelación, reintento, cierre de sesión y reingreso con la misma dirección. Verificar que el backend no puede firmar como usuaria.
2. Probar venta de $15.000, importe menor, red interrumpida y reanudación sin duplicar. Con $84.000, apartar $6.000 deja $78.000 disponibles.
3. Comprobar en cada par de vistas que solo cambian colores y aviso. La guía conserva posición y jamás confirma. Si alguien confunde práctica con fondos reales, ajustar el aviso antes de seguir.

## Documentación

- [Samsung A37](https://www.samsung.com/co/business/smartphones/galaxy-a/galaxy-a37-5g-sm-a376blvkltc/)
- [Turnkey en React Native y Google OAuth](https://docs.turnkey.com/sdks/react-native/getting-started) · [Cuentas XLM](https://docs.turnkey.com/features/wallets) · [Tarifas](https://www.turnkey.com/pricing)
- [Stellar Wallet SDK](https://developers.stellar.org/docs/build/apps/wallet) · [Redes y Friendbot](https://developers.stellar.org/docs/networks) · [Accesly](https://accesly.vercel.app/docs/quickstart)
- [Expo y OAuth](https://docs.expo.dev/guides/authentication/) · [Build local](https://docs.expo.dev/guides/local-app-development/)
