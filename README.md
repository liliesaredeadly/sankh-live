# SANKH Live

Live Bengali and Hindi subtitles for a Sanskrit recitation. Select a prayer and follow along by voice, or use the keyboard to move by line.

Built from scratch for Hojohborolo, Kernel 1.0. The app uses plain JavaScript and browser APIs with no runtime packages.

[Open SANKH Live](https://sankh-live.ayushpaul2612.chatgpt.site)

![QR code for the live demo](docs/sankh-phone.png)

## Try a chant

1. Choose **Vakratunda Mahakaya**, **Gayatri Mantra** or **Mahamrityunjaya Mantra**. Search accepts English, Bengali and Devanagari spellings.
2. Tap **Start listening** and allow microphone access. Say “Surya Koti Samaprabha” with Vakratunda selected. Pause briefly and look for line 02.
3. Say “Nirvighnam Kuru Me Deva” for line 03. Repeating a line keeps it on screen. Choose **All lines** to see the full prayer.
4. Pause or stop to release the microphone. Use the arrows if the hall is noisy.

## How the subtitles work

Each prayer has four Sanskrit cues with a transliteration and prepared Bengali and Hindi meanings. The source link in the reader points to the Sanskrit reference for the selected prayer. The translations are concise paraphrases.

- **Gemini AI** matches the latest recognizable phrase in a three-second audio clip. It can take several seconds to see a result. Faster chanting can skip lines.
- **Browser** uses the browser’s speech service and a phonetic matcher for imperfect transcripts. Browser support varies. Try Chrome on Android if speech recognition is unavailable.
- **Manual controls** work without microphone permission. You can also choose any line in the full text.

This demo recognizes the three prayers in [prayers.js](prayers.js). It cannot translate an arbitrary recording. Unclear audio may leave the last match on screen.

## Local development

Use Node.js 22.14 or later. Run `npm start` and visit [localhost](http://127.0.0.1:4188). To enable Gemini, set `GEMINI_API_KEY` on the server or add it to an untracked local `.env` file. Browser mode and the reader work without a key.

Run `npm test` for the speech, audio and API tests. Run `npm run build` for the worker entry point in `dist/server/index.js`. Serve over HTTPS on phones.

## Privacy and limits

Ask nearby speakers for permission before listening. SANKH sends audio to the selected service and does not store recordings. Browser recognition may use a network service. The Gemini endpoint accepts short WAV clips, restricts requests to the same origin and limits calls per worker instance. Provider quotas still apply.
