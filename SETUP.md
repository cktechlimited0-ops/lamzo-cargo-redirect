# Lemzo Cargo admin setup

This adds a simple admin login to lamzocargo.com. The client and CK can publish posts and trips, delete old ones, change the announcement, site text, hours, phones, and shop photo. Posts, trips, photos, and text changes go live right away. They do not wait for a new deploy.

Do not deploy until CK has reviewed the local build.

## How it works

- The public page loads the latest content from `/api/content` with no-store caching.
- Content is saved as versioned JSON files in Vercel Blob. The API always reads the newest version.
- Uploaded photos are saved in Vercel Blob and get public photo links.
- If the API or Blob is unavailable, the public page still shows the baked-in current copy.
- `content.json` in the repo is only the starting seed and fallback. Day-to-day edits live in Blob, not GitHub.
- Two full-edit logins are supported: the client and CK.

## 1. Add Vercel Blob

In Vercel:

1. Open the `lamzo-cargo-redirect` project.
2. Go to **Storage**.
3. Create a new **Blob** store. Use a public store, because website photos and content need public links.
4. Connect the store to this project for Production. Preview is optional.
5. Confirm Vercel added `BLOB_READ_WRITE_TOKEN` to the project environment variables.

The free Blob tier should be enough for this site. Photos are resized in the dashboard before upload, and the server rejects photos over 3 MB.

## 2. Create the two password hashes

On CK's computer, in this site folder, run:

```bash
node scripts/hash-password.mjs --both
```

It asks for the client password and CK password without printing them. It prints only these lines:

```text
CLIENT_ADMIN_EMAIL=Lemzo041460@gmail.com
CLIENT_ADMIN_PASSWORD_HASH=scrypt$...
CK_ADMIN_EMAIL=cktechlimited0@gmail.com
CK_ADMIN_PASSWORD_HASH=scrypt$...
```

Choose the passwords with the client. Do not put the plain passwords in GitHub, Vercel, chat, or this file.

To change only one password later:

```bash
node scripts/hash-password.mjs --client
node scripts/hash-password.mjs --ck
```

## 3. Add Vercel environment variables

In the Vercel project, go to **Settings → Environment Variables** and add these for Production:

```text
CLIENT_ADMIN_EMAIL=Lemzo041460@gmail.com
CLIENT_ADMIN_PASSWORD_HASH=<generated hash>
CK_ADMIN_EMAIL=cktechlimited0@gmail.com
CK_ADMIN_PASSWORD_HASH=<generated hash>
SESSION_SECRET=<long random value>
BLOB_READ_WRITE_TOKEN=<added by Vercel Blob>
```

Generate `SESSION_SECRET` with:

```bash
openssl rand -hex 32
```

No GitHub token is needed for day-to-day publishing.

## 4. Deploy once

Copy these files into the root of the `cktechlimited0-ops/lamzo-cargo-redirect` repo, keeping the same folders:

```text
index.html
admin.html
content.json
package.json
package-lock.json
vercel.json
api/
lib/
images/
scripts/
SETUP.md
```

Commit and push only after CK approves. Vercel will deploy once. After that, dashboard publishing is instant and does not need another deploy.

## 5. Test before handing it to the client

1. Open `https://lamzocargo.com/admin`.
2. Log in as CK.
3. Publish a test post with a photo. Refresh the home page and confirm it appears right away.
4. Publish a test trip. Refresh and confirm it appears.
5. Delete the test post and test trip.
6. Log out, then log in as the client and confirm the dashboard opens.
7. Change the announcement, save, refresh the home page, then change it back if needed.

## 6. Hand it to the client

Send the client:

- Admin link: `https://lamzocargo.com/admin`
- Email: `Lemzo041460@gmail.com`
- Password: send separately, not in the same message as the link if possible.

Tell him:

- Tap **New Post**, pick a photo, write the text, tap **Publish post**.
- Tap **New Trip**, fill From, To, Date, Note or price, and Phone, then tap **Publish trip**.
- Use **Delete** to remove old posts and trips.
- Changes go live right away.

## Change a password or revoke access

- Change password: run the hash script for that user, replace the matching `*_PASSWORD_HASH` in Vercel, then redeploy the project once so the new environment value is used.
- Revoke the client: remove or change `CLIENT_ADMIN_PASSWORD_HASH`, then redeploy once.
- Log everyone out now: change `SESSION_SECRET`, then redeploy once. Both users must log in again.
- Content and photos stay in Blob during password changes.

## Notes

- The dashboard keeps the newest 20 content versions in Blob for recovery.
- Deleting a post removes it from the website right away. Its photo file may remain unlisted in Blob until a later cleanup.
- If Blob is removed or the token is wrong, the public site falls back to the baked-in copy, but the dashboard cannot publish until Blob is fixed.
