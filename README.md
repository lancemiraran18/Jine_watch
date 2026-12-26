# JINE setup guide

## Files
    jine/
      index.html      public site (Home, Watch, Downloads)
      admin.html      admin panel, served at /admin
      css/style.css
      js/config.js    your keys (the only file you edit)
      js/common.js    Drive links, storage, clover
      js/player.js    video player
      js/app.js       public pages and search
      js/admin.js     publish, edit, delete
      vercel.json     makes /admin work
    supabase.sql      separate file: paste into Supabase, do not upload

## 1. Supabase (database and login)
1. Sign up at supabase.com and create a **New project**.
2. Open `supabase.sql` (your email is already in it), paste it all into **SQL Editor** and click **Run**.
3. **Authentication > Users > Add user > Create new user**. Use the same email, a strong password, and tick **Auto Confirm User**.
4. In **Authentication > Sign In / Providers**, turn **Allow new users to sign up** off.
5. From **Project Settings**, copy the **Project URL** and the **publishable** (or anon) key into `js/config.js`. Never use the secret or service_role key.

## 2. Google API key
1. At console.cloud.google.com, create a project.
2. **APIs & Services > Library > Google Drive API > Enable**.
3. **APIs & Services > Credentials > Create credentials > API key**.
4. Edit the key. **Application restrictions: Websites**, add `https://YOUR-SITE.vercel.app/*`. **API restrictions**: Google Drive API only. Save.
5. Paste the key into `js/config.js`.

## 3. GitHub
1. At github.com, create a **New repository**.
2. Click **uploading an existing file**. Unzip, open the `jine` folder, select everything *inside* it, drag it in and **Commit**.

## 4. Vercel
1. At vercel.com, **Add New > Project**, then import your repository.
2. Framework Preset: **Other**. Leave build settings empty. Click **Deploy**.
3. Copy your real site address into the Google key's website list (step 2.4). Changes can take a few minutes.

## 5. Publish
1. In Drive, use an MP4 (H.264 video, AAC audio). **Share > General access > Anyone with the link**.
2. Open `https://YOUR-SITE.vercel.app/admin`, sign in, paste the link, **Preview**, then **Publish**. It appears on Home without redeploying.

## Troubleshooting
- **You see Drive's own player, not JINE's:** the API key, its website restriction, or the video codec is wrong. Press F12 and check the Console.
- **"This file is blocked":** check sharing is "Anyone with the link". Drive also pauses files that pass its download limits, so wait up to 24 hours.
- **"Blocked: this account isn't the admin":** the email in `supabase.sql` doesn't match your login. Run the `create function` statement again as `create or replace function` with the right email.
- **No thumbnail:** Drive takes a while to make one. A clover shows until then.
- **Good to know:** Drive is not built for heavy traffic. If JINE gets popular, move videos to a video host or object storage.
