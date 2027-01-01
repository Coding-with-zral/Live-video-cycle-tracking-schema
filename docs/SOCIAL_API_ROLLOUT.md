# CycleTrack real-account release checklist (1 January 2027)

## Current deployed architecture and first usable release
Production before this work was commit 42b4cc77a1e08aad74d7efe539f775cd81de7d4f: static, sandboxed simulator. The Vercel Project Environment Variables screen displayed "No Environment Variables Added." The older Express backend on main has unauthenticated route access, process-global in-memory data, shared platform tokens, simulated Instagram/X/Facebook adapters, incomplete TikTok uploading, and server-side fetch of user-submitted media URLs. Do not add account-wide tokens to it or infer real publication from a simulated response. No private or real customer data was read.

The release/manual-tracking-20270101 branch adds a distinct real public-post tracker: public URLs, manually entered metrics (unknown values are preserved), snapshots and deltas, local-only storage, exports and validated restore, deletion, and provider status. It preserves the synthetic simulator separately. It never posts to social networks, collects credentials, downloads media, uploads videos, reads account data or calls provider APIs. A restrictive CSP blocks network connections. Static preview is suitable only for the noncommercial pilot; verify hosting terms before commercial operation.

## Provider app onboarding, read-only first
Create or identify *Hauzral-owned developer apps*, not personal user access tokens. Use only the provider's secure developer portal; record the client identifiers and encrypted server-side secrets in the eventual backend, never in public JavaScript, GitHub, or chat. The exact environment variable names below are proposed for a new OAuth backend; these are **not implemented live routes**. Existing legacy global token env vars must remain empty. Use different environments and secrets for test and production.

| Provider | Developer account / project | Server configuration (proposed, not live) | First test: only consenting account owner |
| --- | --- | --- | --- |
| YouTube | Google Cloud Console, YouTube Data API v3; Analytics API if necessary, OAuth web client and consent | YOUTUBE_OAUTH_CLIENT_ID, YOUTUBE_OAUTH_CLIENT_SECRET | Read only using youtube.readonly; yt-analytics.readonly for verified Analytics reports; later separate youtube.upload consent |
| TikTok | TikTok for Developers app, Login Kit, Display API; Content Posting API separately | TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET | user.info.basic and video.list once approved; video.publish/video.upload only after appropriate review and explicit consent |
| Instagram | Meta developer app, Instagram API with Instagram Login; eligible professional account | INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET | instagram_business_basic, review current Insights permission before requesting; separate content publishing consent |
| Facebook | Meta developer app, Facebook Login for Business where appropriate, Pages API | FACEBOOK_APP_ID, FACEBOOK_APP_SECRET | pages_show_list, pages_read_engagement and applicable insights permission, select only an authorized Page; later pages_manage_posts |
| X | X Developer Console, OAuth 2.0 Authorization Code + PKCE, review access/billing | X_OAUTH_CLIENT_ID, X_OAUTH_CLIENT_SECRET | users.read, tweet.read and only requested offline.access where needed; later media.write/tweet.write if applicable; no paid access without owner approval |

Google's current documentation says default-quota public/unlisted uploads do not require a compliance audit solely for visibility, but sensitive OAuth scopes still require production verification and API policy compliance. TikTok's Direct Post API restricts unaudited clients to private visibility; app review, creator's available visibility options, explicit consent, verified publishing status, and content disclosure are required. Meta's Advanced Access review is required for relevant third-party user permissions. X uses prepaid/pay-per-use credits; do not enable payment methods or auto-recharge without separate approval.

### Gate before configuring callbacks
Choose one canonical verified HTTPS backend origin on a business-controlled domain. Register exact paths only after the backend implements and tests them: /oauth/youtube/callback, /oauth/tiktok/callback, /oauth/instagram/callback, /oauth/facebook/callback, /oauth/x/callback. Do not register guessed or unimplemented routes. Confirm domain ownership eligibility with provider verification, use separate dev/production OAuth clients and allowlisted test users while in review.

### Backend acceptance checklist
- Verified first-party identity/session on every protected route; per-user and per-organization authorization; durable tenant-keyed datastore and no cross-tenant queries. No anonymous write, read or webhook routes.
- Generate unpredictable one-time OAuth state, bind it to authenticated user, provider, redirect URI and expiration; PKCE S256 wherever supported/required; atomic claim and replay protection.
- Server-side exchange over pinned provider HTTPS endpoints. Encrypt each user's tokens with authenticated encryption and separate deployment key; rotate safely; never transmit raw tokens to the frontend, logs, or an unrelated account. Support expiry/refresh/disconnect/revoke/account deletion.
- Restrict metrics to the authorized user/Page/channel, identify actual provider timestamps and source, record unavailable counts as unavailable, never fall back to simulation. Return rate/quota errors without fabricated data.
- Upload via authorized user-owned files with strict limits and approved provider flows, not arbitrary URL fetch (SSRF). User confirms platform/account/content/caption/visibility for each publish. Poll or validate signed provider webhooks for definitive success; idempotency and duplicate-protection. No real publishing in tests.
- Document data retention/deletion/privacy/OAuth scope and purpose; legal review of privacy policy, provider platform terms and actual hosting location. Provider-required business verification and review are external decisions, not automatic.
- Test local mocks, missing credential failure, OAuth callback replay/session mismatch, token isolation/revocation, invalid media URLs, and provider-specific success/error paths. Test actual sandbox with the owner's explicit authorization before exposing signup, and separately enable live publishing only after provider review and successful real end-to-end verification.

Official reference links:
- https://developers.google.com/youtube/data/guides/authentication
- https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance
- https://developers.google.com/youtube/data/guides/quota_and_compliance_audits
- https://developers.tiktok.com/docs/en/login-kit-web
- https://developers.tiktok.com/docs/en/display-api-get-started
- https://developers.tiktok.com/docs/en/content-posting-api-get-started
- https://developers.facebook.com/docs/instagram-platform/
- https://developers.facebook.com/docs/resp-plat-initiatives/app-review/introduction
- https://developers.facebook.com/docs/insights/get-started
- https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token
- https://docs.x.com/x-api/getting-started/pricing
