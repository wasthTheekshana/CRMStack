# AES deployment on the DOK server

One stack: `crm-aes-db` (PostgreSQL 15) and `crm-aes-app` (API and web pages in one image).
The shared nginx in `~/dok-stack` proxies to it. No ports are published.

**Do not** run `deploy.sh` or `docker compose` from the repository root for AES. Those use
`main` and the names of the existing CRM stack.

Replace `AES_DOMAIN` and `REPO_URL` before running a command.

## First deployment

1. Point the DNS A record of AES_DOMAIN to 34.93.171.14.

2. Get the code (the `deploy/aes` branch must be pushed first):

```
git clone -b deploy/aes REPO_URL ~/crm-aes-stack
cd ~/crm-aes-stack/deploy-aes
```

3. Create the settings file and fill it in:

```
cp .env.example .env
chmod 600 .env
nano .env
```

Generate each secret separately with `openssl rand -hex 32`.
Keep DB_PASSWORD: changing it later in `.env` does not change it inside the database.

4. Create the data folders:

```
findmnt /mnt/disks/data
sudo mkdir -p /mnt/disks/data/db/crm-aes /mnt/disks/data/documents/crm-aes
sudo chown -R 70:70 /mnt/disks/data/db/crm-aes
sudo chown -R 1000:1000 /mnt/disks/data/documents/crm-aes
```

5. Start:

```
docker compose up -d --build
docker compose ps
docker compose logs --tail=50 crm-aes-app
```

Both must show `healthy`. The log must end with `Backend running on port 4000`.

6. Certificate: if an existing wildcard certificate covers AES_DOMAIN, use that folder.
Otherwise issue one into `~/dok-stack/certbot/conf` the usual way.

7. Nginx: copy both server blocks from `nginx-aes.conf` into `~/dok-stack/nginx/nginx.conf`,
above any wildcard block. Replace AES_DOMAIN and check the certificate path. Back the file
up before editing it:

```
cd ~/dok-stack
cp nginx/nginx.conf nginx/nginx.conf.before-aes
nano nginx/nginx.conf
docker compose exec nginx nginx -t
docker compose exec nginx nginx -s reload
```

## Set up the AES workspace

1. Create the super admin (the password is visible while you type):

```
docker exec -it crm-aes-app node dist/scripts/createSuperAdmin.js
```

2. Open `https://AES_DOMAIN/superadmin/login` and choose **New Tenant**.
   - Subdomain must be exactly `aes` (nginx sends that name).
   - Set **User Limit** to the number of AES users. The default of 3 is too small.
   - Note the temporary admin password that is shown.

3. Open `https://AES_DOMAIN`, sign in as the AES admin and change the password.

4. In the workspace settings choose **Set up job stages**. Check the inquiry source lists.

5. Add the users with their roles. Operation Managers must exist before a job can be logged.

## Backups

`~/scripts/backup-dbs.sh` should pick up `crm-aes-db` by itself. Confirm after the first night:

```
ls -l /mnt/disks/data/backups/db/crm-aes-db/
```

That script copies databases only. Uploaded files are in
`/mnt/disks/data/documents/crm-aes` and need their own backup.

## Update after a push

```
cd ~/crm-aes-stack
git pull origin deploy/aes
cd deploy-aes
docker compose up -d --build crm-aes-app
docker compose ps
cd ~/dok-stack
docker compose exec nginx nginx -s reload
```

## Take it offline

Remove the two AES server blocks, test and reload nginx, then:

```
cd ~/crm-aes-stack/deploy-aes
docker compose down
```

The database and files stay in `/mnt/disks/data`.
