# Amapolas

### A wallet that starts with confidence, not crypto.

An Android financial-learning pilot for women entrepreneurs: collect a payment,
review a transfer, set money aside, and ask for help without leaving the task.
Built with **Stellar Testnet**, **React Native**, and a Spanish-speaking guide
named **Amapola**.

> **Testnet only.** All assets and amounts in this pilot are for demonstration.
> This is not a production financial service.

<p align="center">
  <img src="docs/images/01-inicio.png" alt="Amapolas home with available balance and everyday actions" width="240" />
  <img src="docs/images/03-guia-cobrar.png" alt="Amapola explaining and highlighting how to collect a payment" width="240" />
  <img src="docs/images/19-voz-widget.png" alt="Compact voice companion keeping the app visible" width="240" />
</p>

## Before the wallet, there was a community

In Medellín, Colombia, **Platohedro** works at the intersection of art,
technology, and education. Its principles of *Buen Vivir* and *Buen Conocer*
place collective learning and community life at the center of that work.

**Amapolas**, one of its D-Formación processes, brings women together—many of
them heads of household—to share knowledge, explore their abilities, develop
personal and economic initiatives, and build networks of support. Platohedro
describes it as a space to grow, create, and weave connections between women.

That context frames the question behind this software pilot:

**What would a financial tool look like if learning and asking for help were
part of the experience, rather than obstacles to using it?**

The community process is broader than this app. This repository documents a
technical prototype, not evidence of adoption, financial inclusion outcomes,
or an official endorsement by Platohedro.

Sources: [Amapolas at Platohedro](https://platohedro.org/d-formacion/amapolas)
and [Platohedro](https://platohedro.org/).

## A small sale. A little more confidence.

Imagine an entrepreneur finishing an order worth $15,000. She wants to know
whether the customer has paid, keep some money for materials, and understand
what remains available.

She should not need to understand a trustline before she can understand a sale.
She should not need someone standing next to her every time she uses the app.
And asking for help should never mean handing over control of her money.

This is an illustrative journey, not a participant testimonial. It shapes the
pilot's core experience:

1. **Start with familiar actions.** Collect, send, set aside, and view movements.
2. **Ask in the moment.** Open the flower for contextual explanations, voice,
   or a written question.
3. **Practice without pressure.** Follow a five-step tour, clearly marked
   **“PRÁCTICA · Sin dinero real”**.
4. **Stay in control.** Review amounts and recipients yourself. Amapola explains
   and helps with permitted drafts; she does not confirm or sign payments.

The pilot's intended success criterion is simple: complete the journey again
without human instructions, while recognizing when it is practice.

## Walk through the app

### Watch the three-minute demo

[![Watch Amapolas: problem, learning journey, and support during transactions](docs/poster.jpg)](docs/video.mp4)

[Watch the demo](docs/video.mp4) ·

Narrated in Spanish by Amapola's ElevenLabs voice, with both supplied
physical-phone recordings. One minute for the problem, one for learning, and
one for support during transactions.

### Collect a sale

Enter an amount, generate a QR code, and wait for payment verification.
A QR code or a screenshot is not proof that money arrived.

<p align="center">
  <img src="docs/images/11-cobrar.png" alt="Entering a collection amount of 15,000" width="240" />
  <img src="docs/images/12-cobro-qr.png" alt="Generated collection QR, still waiting for payment" width="240" />
  <img src="docs/images/17-movimientos.png" alt="Transaction history showing initial Testnet funding" width="240" />
</p>

### Learn with Amapola

Contextual shortcuts explain the current screen. Visual cues point to the
relevant control. Voice and text let the user ask in her own words.

The guide uses **Lina**, an ElevenLabs Colombian Spanish voice with a Paisa
accent. Default explanations and practice instructions use 29 pre-recorded
ElevenLabs clips; dynamic replies use the ElevenLabs API. If audio is
unavailable, the written response remains—there is no automatic switch to
another speech provider.

The voice companion is a collapsible, animated capsule rather than a
screen-covering recording sheet. It keeps the current task visible, with a
breathing flower and activity waves that respect reduced-motion settings.
Contextual reminders appear during collections and transfers; users can open
them for help or dismiss them. These reminders are educational, not fraud detection.

<p align="center">
  <img src="docs/images/02-guia-amapola.png" alt="Contextual guide with quick questions, voice, text, and practice" width="240" />
  <img src="docs/images/05-ayuda-contextual.png" alt="Help specific to collecting a payment" width="240" />
  <img src="docs/images/04-continuar-guia.png" alt="Choice to continue with Amapola or stop after navigation" width="240" />
</p>

### Practice, then choose your next step

The five-step tour covers balance, collections, transfers, pockets, and
history. Purple styling and the persistent practice banner distinguish it
from the regular interface. Users can advance, go back, stay on a screen,
or leave the tour.

<p align="center">
  <img src="docs/images/06-practica-inicio.png" alt="Practice step one: understanding available balance" width="240" />
  <img src="docs/images/07-practica-cobrar.png" alt="Practice step two: a highlighted collection amount" width="240" />
  <img src="docs/images/10-practica-movimientos.png" alt="Practice step five: understanding movements" width="240" />
</p>

### Make room for the next order

Pockets represent money earmarked for materials or goals. They are accounting
reservations, not separate on-chain vaults:

**Available balance = confirmed balance − pockets − pending reservations.**

<p align="center">
  <img src="docs/images/13-enviar-contactos.png" alt="Choosing a recipient from demo contacts" width="220" />
  <img src="docs/images/14-enviar-monto.png" alt="Draft transfer amount before review" width="220" />
  <img src="docs/images/16-crear-apartado.png" alt="Naming a pocket for materials" width="220" />
</p>

All images are direct Android emulator captures, not design mockups.
The interface is currently in Spanish. See the
[complete screenshot index](docs/images/README.md).

## What runs underneath

```text
Android app
  ├── Google / Turnkey wallet integration
  ├── Review and signing flow
  └── Amapola: contextual help, voice, text, practice
         │
         │ Local API over USB port forwarding
         ▼
Fastify + SQLite
  ├── Collections, transfers, history, pocket reservations
  ├── Stellar Testnet / Horizon / fee-bump sponsorship
  └── Voice pipeline: whisper.cpp → assistant → ElevenLabs
```

| Layer | Technology |
| --- | --- |
| Mobile | Expo SDK 58, React Native 0.88, React 19, Expo Router, TypeScript |
| Interface | Reanimated, SVG, safe-area support, large controls |
| Data and validation | TanStack Query, React Hook Form, Zod |
| Backend | Fastify, SQLite, Node.js |
| Network | Stellar SDK, Testnet assets, sponsored transaction fees |
| Wallet integration | Google OAuth and Turnkey; external configuration required |
| Speech input | Expo Audio, FFmpeg, whisper.cpp |
| Assistance | Ollama-backed responses and local contextual scripts |
| Speech output | Pre-recorded and dynamically generated ElevenLabs audio |

New demo wallets receive **84,000 AMAP** and **100.00 demo USDC** on Testnet.
One AMAP represents one fictional peso for the pilot. Demo USDC is a
Testnet-issued asset, not redeemable production USDC.

## Boundaries that matter

- **No Mainnet or real funds.** Even the regular green interface belongs to
  this Testnet pilot.
- **The assistant is not a payment authority.** It cannot confirm transfers,
  sign transactions, handle login, or ask for credentials.
- **Review before signing.** Transaction intent and network details must match
  the user's reviewed operation.
- **Network evidence, not screenshots.** Collections must be checked against
  transaction data; pending is not success.
- **Pockets stay off-chain.** They reserve part of the balance in the app's
  accounting model.
- **Cash-in/cash-out is simulated.** The MoneyGram-style flow is not a live
  integration or a claim of service availability in Colombia.
- **Development authentication is not production authentication.** Google and
  Turnkey need external setup; a device-backed Testnet fallback exists for
  local development.
- **Keep secrets server-side.** Never put API keys, wallet secrets, or seed
  phrases in public Expo variables, screenshots, logs, or commits.

Production use requires additional authentication, infrastructure, recovery,
security review, and user validation.

## Run the Android pilot

### Requirements

- Node.js 22 with `node:sqlite` support; npm.
- Android SDK, ADB, a compatible JDK, and an Android phone with USB debugging.
- Internet access for Stellar Testnet and dynamic ElevenLabs speech.
- For spoken questions: FFmpeg, whisper.cpp, and a multilingual Whisper model.
- For local assistant inference: Ollama and the configured model
  (default: `qwen3.5:9b`).

### 1. Start the backend

```bash
cd backend
npm ci
```

Create an untracked `backend/.env` with your own configuration:

```dotenv
ELEVENLABS_API_KEY=your_server_side_key
ELEVENLABS_VOICE_ID=yfUfwZTRubVrsUZWqzwp
ELEVENLABS_MODEL_ID=eleven_v4
OPERATOR_SECRET=your_local_operator_secret
# Override these paths if needed:
# WHISPER_BIN=/path/to/whisper-cli
# WHISPER_MODEL=/path/to/ggml-base.bin
```

Then run:

```bash
npm start
```

The API binds to `127.0.0.1:3000`. Keep the backend and inference services local.
Do not enable offline Stellar mocking for an on-chain demo.

### 2. Connect your phone

Unlock the phone, enable USB debugging, and accept the computer's authorization
prompt. From the repository root:

```bash
adb devices -l
adb -s YOUR_DEVICE_SERIAL reverse tcp:3000 tcp:3000
adb -s YOUR_DEVICE_SERIAL reverse tcp:8081 tcp:8081
```

Use the phone's serial explicitly if an emulator is also connected.

### 3. Build and launch the app

```bash
cd mobile
npm ci
npm run android
```

Select your physical Android device. If Metro is not already running:

```bash
npm start -- --port 8081
```

The app needs a development build, not just Expo Go. The local API URL defaults
to `http://127.0.0.1:3000` through ADB forwarding. Configure Google OAuth and
Turnkey before testing that login path; see the existing
[integration setup guide](mobile/SETUP_OAUTH_TURNKEY.md) (Spanish).

### Verify the project

Run in each package:

```bash
cd backend
npm test
npm run typecheck
npm run tts:prerecord:check
```

```bash
cd mobile
npm test
npm run typecheck
```

To regenerate the default guide clips after changing the voice:

```bash
cd backend
npm run tts:prerecord -- --force
```

Generation uses ElevenLabs API credits. Commit the resulting MP3s and manifest
together so pre-recorded and dynamic speech use the same voice.

## Repository map

```text
mobile/                       Android app, wallet integration, and guide
backend/                      API, accounting, Stellar, and voice services
backend/assets/guide-audio/   ElevenLabs clips and voice manifest
docs/images/                  App screenshots for documentation
SPEC.md                       Original pilot specification (Spanish)
```

## The next chapter

A [three-minute demo and its narration](docs/video/README.md) are ready:
one minute on the problem, one on the learning journey, and one on assistance
during transactions, edited from physical-phone recordings.

The next milestone is not another animation or token. It is a person completing
a sale, understanding the result, and choosing what to do next without needing
someone else to take the phone.

Physical-device testing, participant feedback, wallet recovery validation,
and production security work remain essential before moving beyond the pilot.

**Technology should make room for autonomy. That is what this prototype is
trying to practice, too.**
