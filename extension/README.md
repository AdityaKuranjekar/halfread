# halfread browser extension

Adds a small "Check this" button next to AI replies that say something isn't in your document.

## Install (Load unpacked)

This extension isn't in the Chrome Web Store. To load it locally in Chrome:

1. Open `chrome://extensions`.
2. Turn on **Developer mode** in the top right.
3. Click **Load unpacked**.
4. Choose this `extension` folder.

## What it can read

- It only runs on `chatgpt.com`, `claude.ai`, and `gemini.google.com`.
- It reads AI replies on the page to spot "not found" sentences. It skips your own messages and code blocks.
- It sends nothing anywhere. Your on/off settings for the three sites stay in Chrome storage.
- "Ask it to look again" puts a follow-up question in the chat box. It never sends the message for you.

## Limits

ChatGPT, Claude, and Gemini change their page markup from time to time. Site changes can break button placement or filling the chat box. If the chat box can't be found, the button copies the question so you can paste it in.

A match in your file is a place to check, not proof. No match never proves something is absent.
