<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Site content persists in Lovable Cloud: public reads use RLS, while writes require a server-verified admin role.
- Admin authorization is stored in a separate user_roles table; never infer admin access from profile fields or browser state.
- Spots merge static demo data with `spots` table rows (DB wins by id); full spot JSON lives in `spots.data` so the admin editor can change every field.
- Spot saves distinguish creation from editing: creation uses INSERT and rejects reserved demo IDs; duplicate database IDs must never overwrite existing routes.
- The public spot edit affordance verifies access through an authenticated server function; it is not an authorization boundary.
- Official spot video validation mirrors the private bucket size limit and accepts browser-playable formats; keep its limit aligned with approved storage settings.
- Route classifications share one browser-safe enum and validator; store the optional classification in spot JSON so legacy records remain editable without schema changes.
- User notes/photos go to `spot_submissions` as pending and appear publicly only after admin approval; photos live in a private bucket, served via signed URLs (`sp:` prefix).
- Courses persist ordered lesson metadata in `learning_courses`; video files use a private bucket with published-course read policies and signed playback URLs so drafts stay private.
- Member directories expose only display name, email and activity dates through an authenticated admin-verified server function; privileged auth access is dynamically imported after authorization.
- Editors may create and update spots and upload official spot photos only; administrators alone assign editor roles and access products, courses, submissions and member data.
- Spots have a `published` flag: RLS hides drafts from the public and lets admins/editors read them; editor screens and draft spot pages load via authenticated server functions.
- Inline image references live in spot JSON by text field and word offset; reconcile edits and trimming, and only open images still attached to the spot, so plain text and existing records remain safe and compatible.
