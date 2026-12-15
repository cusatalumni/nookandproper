# Pinterest app-review demo assets

`nook-and-proper-pinterest-upgrade-draft.mp4` is a 46.8-second, 1280×720 H.264 draft with English voiceover. Its final slate explicitly marks the missing real Pinterest consent-screen capture; **do not upload this draft to Pinterest as the final review video**.

After the OAuth routes are deployed:

1. Open `https://nookandproper.vercel.app/api/pinterest/connect` and complete the admin-only start form.
2. Screen-record the actual Pinterest permission/consent page, with any personal account details hidden.
3. Stop recording before Pinterest redirects to `/api/pinterest/callback`. That callback displays the refresh token for setup; never record or share it.
4. Provide the short consent-screen clip so it can replace the draft slate in the narrated video.

The narration audio is in `pinterest-auth-voiceover.wav`. The placeholder slate image is `pinterest-oauth-placeholder.png`.
