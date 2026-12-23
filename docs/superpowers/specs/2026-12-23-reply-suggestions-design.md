# AI reply suggestions (approved 2026-12-23)

## Intent
Add an AI feature to ChatterX on a free LLM API: a button that offers 3 short replies.

## Behaviour and goals
- A button beside the message box. Nothing is sent to the AI until it is tapped.
- Only the last 10 text messages of the open chat are sent.
- Tapping a suggestion fills the box for editing. It never sends by itself.

## Non-goals
Summaries, a bot chat, reading media, storing AI data, any auto-send.

## Constraints
- Free plan only (Groq). The app stays plain JavaScript with no build step.
- The key lives only in a Vercel environment variable. The user creates and adds it.
- The server function answers only signed-in users.
- Claude cannot push to GitHub; the user uploads the changes.
- Groq does not retain inference data by default, but may log it for reliability
  or abuse (up to 30 days). Recommend enabling Zero Data Retention in Data Controls.

## Approaches
- Reply suggestions (picked): small and useful; sends recent messages to the AI.
- Chat summary: mostly helps active groups.
- AI assistant chat: keeps friends' messages private, most work.

## Left to the builder
Model, prompt, look of the chips, error messages, abuse limits.
