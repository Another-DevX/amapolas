# Amapolas demo video

## Three-minute structure

| Time | Chapter | Content |
| --- | --- | --- |
| 00:00–01:00 | The problem | Karen's sale, uncertainty, payment screenshots, and community context |
| 01:00–02:00 | Learning journey | Real app footage: balance, collection, recipient, pockets, history |
| 02:00–03:00 | Support during transactions | Contextual reminders, voice widget, transfer review and receipt |

The narration is in Spanish, using the same Colombian **Lina / ElevenLabs**
voice as the application. Each of the nine scenes lasts 20 seconds.

- Recording guide audio: [`narracion-3min.mp3`](narracion-3min.mp3)
- **Final video:** [`amapolas-demo-3min.mp4`](amapolas-demo-3min.mp4)
- Optional Spanish captions: [`amapolas-demo-3min.srt`](amapolas-demo-3min.srt)
- Spanish script and phone recording checklist: [`GUION.md`](GUION.md)
- Editable narration and scene plan: `storyboard.json`

The final export is **180 seconds, 1280 × 720, 30 fps, H.264 / AAC**, using the
two physical-phone recordings supplied by the project owner. Original footage
is not modified or committed. See [source and edit notes](EDIT.md).

[![Watch the Amapolas demo](poster.jpg)](amapolas-demo-3min.mp4)

Karen is a fictional demonstration persona, not a participant testimonial.
The recorded application uses an existing pilot wallet; it does not show a
Google login or claim to be Karen's personal account.

All transaction amounts are on Stellar Testnet. A pending collection QR is
not proof of payment. Contextual advice is educational: the assistant does
not detect fraud, guarantee transaction safety, confirm, or sign for the user.

## Demo registration

A separate disposable `Karen (demo)` fixture was registered and funded on
Testnet:

- Public address: `GAKS3TU5WBLYQHHJFW7SJJM7JEOFJWHIJ7LXQEBDNXOYKCA3X5DLNIWN`
- Initial demo balance: 84,000 AMAP and 100.00 demo USDC.
- This is **not** a Google account or a recoverable personal wallet.
- Its one-time signer was used only by the local fixture-generation CLI and
  was not persisted. Treat this fixture as read-only.

The script `backend/scripts/create-karen-demo.ts` creates a new random fixture
each time it runs. It does not modify an existing phone wallet.

## Rebuild

1. Start the backend and Metro, and connect the Android phone.
2. Generate the narration with the configured ElevenLabs API key:

   ```bash
   cd backend
   npx tsx scripts/narrate-demo-video.ts
   ```

3. Record the learning journey on the physical phone as described in `GUION.md`.
   Save a copy as `demo-captures/video/phone-learning-original.mp4`. The optional emulator
   capture script is retained for reproducibility, but phone footage is preferred:

   ```bash
   python3 scripts/capture-learning-demo.py
   ```

4. Prepare the physical-phone interaction footage:

   ```bash
   python3 scripts/prepare-phone-footage.py --support /path/to/IMG_1498.MOV
   python3 scripts/assemble-demo-narration.py
   ```

5. Run `scripts/render-demo-video.py` with a Python environment containing
   Pillow, plus FFmpeg and FFprobe on PATH. The current renderer uses macOS
   Georgia and Arial fonts.

Intermediate recordings and narration live in `demo-captures/video/`.
They are not required to play the final MP4.

Narration generation uses ElevenLabs credits. Remove an individual cached
MP3 from the intermediate audio directory before regenerating a changed line.

## Context sources

- [Platohedro's Amapolas community process](https://platohedro.org/d-formacion/amapolas)
- [Platohedro](https://platohedro.org/)
