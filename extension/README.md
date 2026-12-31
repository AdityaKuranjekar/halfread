# halfread browser extension

Adds a small "Check this" button next to AI replies that say something isn't in your document, and a right-click **Check with halfread** item for selected text on any page.

## Right-click check

Select words on any page, right-click, and choose **Check with halfread**. It opens the halfread search page in a new tab with those words filled in.

The selected words go in the part of the link after `#`, which browsers don't send to the server. No page is read until you use it.

## Install (Load unpacked)

This extension isn't in the Chrome Web Store. To load it locally in Chrome:

1. Open `chrome://extensions`.
2. Turn on **Developer mode** in the top right.
3. Click **Load unpacked**.
4. Choose this `extension` folder.

## What it can read

- The "Check this" button only runs on `chatgpt.com`, `claude.ai`, and `gemini.google.com`.
- On those three sites, it reads AI replies on the page to spot "not found" sentences. It skips your own messages and code blocks.
- On all other pages, nothing runs and no page is read until you select text and click **Check with halfread**.
- It sends nothing anywhere. Your on/off settings for the three sites stay in Chrome storage.
- "Ask it to look again" puts a follow-up question in the chat box. It never sends the message for you.

## Limits

ChatGPT, Claude, and Gemini change their page markup from time to time. Site changes can break button placement or filling the chat box. If the chat box can't be found, the button copies the question so you can paste it in.

A match in your file is a place to check, not proof. No match never proves something is absent.
