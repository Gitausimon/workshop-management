# Free hosting: Styles by Gathoni

## Architecture
- **Database:** Neon PostgreSQL free tier.
- **Backend:** Render free web service via the included Dockerfile.
- **Desktop/Mobile web:** Cloudflare Pages free tier.
- **Attachments:** Cloudflare R2 free tier, configured as S3-compatible storage. Local disk is not shared across hosted instances.
- **Realtime sync:** Socket.IO through the hosted Render HTTPS origin.

## 1. Neon database
1. Create a Neon project and database.
2. Copy the connection string.
3. Run locally once:
   ```bash
   DATABASE_URL="<neon-url>" npm run prisma:deploy --workspace=@workshop/backend
   ```
4. Seed if the database is brand new:
   ```bash
   DATABASE_URL="<neon-url>" npm run prisma:seed --workspace=@workshop/backend
   ```

## 2. Cloudflare R2 attachments
1. Create an R2 bucket.
2. Create an R2 API token with read/write access.
3. Set `S3_ENDPOINT` to the R2 S3 API endpoint.
4. Set `S3_REGION=auto`.
5. Set `S3_BUCKET`, `S3_ACCESS_KEY`, and `S3_SECRET_KEY` in Render.

## 3. Render backend
1. Push this repository to GitHub.
2. In Render, create a **Blueprint** from `render.yaml`, or create a Docker web service.
3. Set:
   - `DATABASE_URL`
   - `CORS_ORIGIN=https://<mobile-pages-domain>,https://<desktop-pages-domain>`
   - R2/S3 variables
   - `JWT_SECRET`
   - `JWT_REFRESH_SECRET`
4. Render deploy should complete the migration with:
   ```bash
   npm run prisma:deploy --workspace=@workshop/backend
   ```
   Run migrations once as a Render deploy/pre-deploy command or locally against Neon.
5. Verify `https://<render-host>/api/v1/health`.

## 4. Cloudflare Pages: mobile PWA
1. Create a Pages project from the repository.
2. Build command: `npm run build --workspace=@workshop/mobile`
3. Build output: `apps/mobile/dist`
4. Environment variables:
   - `VITE_API_URL=https://<render-host>/api/v1`
   - `VITE_SOCKET_URL=https://<render-host>`

The PWA must be served over HTTPS. Connect a custom domain for stable installation and service-worker scope.

## 5. Cloudflare Pages: desktop web
The Electron desktop package can also use the hosted API in packaged builds.

Build command:
```bash
npm run build --workspace=@workshop/desktop
```
Set:
- `VITE_API_URL=https://<render-host>/api/v1`
- `VITE_SOCKET_URL=https://<render-host>`

Build output: `apps/desktop/dist`

To build a Windows installer on Windows:
```bash
npm run package:win --workspace=@workshop/desktop
```

## 6. Free-tier operational limits
- Render free services sleep after inactivity; first sync request may be slow.
- Neon may suspend idle databases; wake-up can take time.
- Cloudflare Pages provides frontend hosting and HTTPS.
- R2 object storage and Neon/Render limits should be monitored as usage grows.
- A custom domain is optional for the public mobile PWA, but HTTPS is required.

## 7. PostgreSQL backup
Before major changes or at least before production migrations:
```bash
pg_dump --format=custom --no-owner --no-acl "<neon-url>" > workshop-backup.dump
```
Restore to a clean database:
```bash
createdb workshop_restore
pg_restore --clean --if-exists --no-owner --no-acl --dbname="<restore-url>" workshop-backup.dump
```
